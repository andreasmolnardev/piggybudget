package app

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

const (
	mcpAuthCodeTTL    = 5 * time.Minute
	mcpAccessTokenTTL = 1 * time.Hour
)

var mcpSupportedScopes = []string{"read", "write", "delete"}

type mcpGrant struct {
	TokenID    string
	User       *core.Record
	ClientID   string
	ClientName string
	CanRead    bool
	CanWrite   bool
	CanDelete  bool
	AccountIDs []string
	AccountSet map[string]bool
}

func (g *mcpGrant) allowsAccount(accountID string) bool {
	return accountID != "" && g.AccountSet[accountID]
}

func (g *mcpGrant) scopes() []string {
	scopes := make([]string, 0, 3)
	if g.CanRead {
		scopes = append(scopes, "read")
	}
	if g.CanWrite {
		scopes = append(scopes, "write")
	}
	if g.CanDelete {
		scopes = append(scopes, "delete")
	}
	return scopes
}

func registerMCPOAuthRoutes(e *core.ServeEvent, config Config) {
	// RFC 9728 Protected Resource Metadata
	protectedMeta := func(event *core.RequestEvent) error {
		baseURL := oauthBaseURL(event.Request, config)
		return event.JSON(http.StatusOK, map[string]any{
			"resource":                 baseURL + "/mcp",
			"authorization_servers":    []string{baseURL},
			"bearer_methods_supported": []string{"header"},
			"scopes_supported":         mcpSupportedScopes,
		})
	}
	e.Router.GET("/.well-known/oauth-protected-resource", protectedMeta)
	e.Router.GET("/.well-known/oauth-protected-resource/mcp", protectedMeta)

	// RFC 8414 Authorization Server Metadata
	e.Router.GET("/.well-known/oauth-authorization-server", func(event *core.RequestEvent) error {
		baseURL := oauthBaseURL(event.Request, config)
		return event.JSON(http.StatusOK, map[string]any{
			"issuer":                                baseURL,
			"authorization_endpoint":                baseURL + "/oauth/authorize",
			"token_endpoint":                        baseURL + "/api/oauth/token",
			"registration_endpoint":                 baseURL + "/api/oauth/register",
			"revocation_endpoint":                   baseURL + "/api/oauth/revoke",
			"response_types_supported":              []string{"code"},
			"grant_types_supported":                 []string{"authorization_code", "refresh_token"},
			"code_challenge_methods_supported":      []string{"S256"},
			"token_endpoint_auth_methods_supported": []string{"none", "client_secret_post"},
			"scopes_supported":                      mcpSupportedScopes,
		})
	})

	// RFC 7591 Dynamic Client Registration
	e.Router.POST("/api/oauth/register", registerOAuthClientRoute)

	// Consent UI API (requires signed-in PocketBase user)
	e.Router.GET("/api/oauth/authorize/context", oauthAuthorizeContextRoute)
	e.Router.POST("/api/oauth/authorize", oauthAuthorizeApproveRoute)

	// OAuth 2.1 token & revocation endpoints
	e.Router.POST("/api/oauth/token", oauthTokenRoute)
	e.Router.POST("/api/oauth/revoke", oauthRevokeRoute)

	// Authenticated user's connected MCP apps management
	e.Router.GET("/api/oauth/tokens", listMCPOAuthTokensRoute)
	e.Router.DELETE("/api/oauth/tokens/{id}", revokeMCPOAuthTokenByIDRoute)
}

func oauthBaseURL(r *http.Request, config Config) string {
	if config.PublicURL != "" {
		return strings.TrimRight(config.PublicURL, "/")
	}
	scheme := "http"
	if proto := strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")); proto != "" {
		scheme = strings.Split(proto, ",")[0]
		scheme = strings.TrimSpace(scheme)
	} else if r.TLS != nil {
		scheme = "https"
	}
	host := r.Host
	if fwdHost := strings.TrimSpace(r.Header.Get("X-Forwarded-Host")); fwdHost != "" {
		host = strings.Split(fwdHost, ",")[0]
		host = strings.TrimSpace(host)
	}
	return fmt.Sprintf("%s://%s", scheme, host)
}

func hashOAuthSecret(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}

func newOAuthTokenValue(prefix string) (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("generate oauth secret: %w", err)
	}
	return prefix + base64.RawURLEncoding.EncodeToString(raw), nil
}

func verifyPKCES256(verifier, challenge string) bool {
	if verifier == "" || challenge == "" {
		return false
	}
	sum := sha256.Sum256([]byte(verifier))
	computed := base64.RawURLEncoding.EncodeToString(sum[:])
	return subtle.ConstantTimeCompare([]byte(computed), []byte(challenge)) == 1
}

func validateRedirectURI(raw string) bool {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme == "" || parsed.Fragment != "" {
		return false
	}
	if strings.Contains(raw, "*") {
		return false
	}
	scheme := strings.ToLower(parsed.Scheme)
	switch scheme {
	case "https":
		return parsed.Host != ""
	case "http":
		host := strings.ToLower(parsed.Hostname())
		return host == "localhost" || host == "127.0.0.1" || host == "::1"
	case "javascript", "data", "vbscript", "file":
		return false
	default:
		// Allow native/desktop app custom URI schemes (e.g. cursor://, claude://)
		return true
	}
}

func jsonStringSlice(record *core.Record, field string) []string {
	raw := record.GetString(field)
	if raw == "" {
		return []string{}
	}
	var out []string
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		return []string{}
	}
	return out
}

func containsString(slice []string, target string) bool {
	for _, item := range slice {
		if item == target {
			return true
		}
	}
	return false
}

func uniqueSortedStrings(items []string) []string {
	seen := make(map[string]bool, len(items))
	result := make([]string, 0, len(items))
	for _, item := range items {
		trimmed := strings.TrimSpace(item)
		if trimmed == "" || seen[trimmed] {
			continue
		}
		seen[trimmed] = true
		result = append(result, trimmed)
	}
	sort.Strings(result)
	return result
}

func findOAuthClient(app core.App, clientID string) (*core.Record, error) {
	if strings.TrimSpace(clientID) == "" {
		return nil, fmt.Errorf("missing client_id")
	}
	records, err := app.FindRecordsByFilter(
		mcpOAuthClientsCollection,
		"client_id = {:client_id}",
		"",
		1,
		0,
		dbx.Params{"client_id": clientID},
	)
	if err != nil || len(records) == 0 {
		return nil, fmt.Errorf("client not found")
	}
	return records[0], nil
}

func registerOAuthClientRoute(event *core.RequestEvent) error {
	var input struct {
		ClientName              string   `json:"client_name"`
		RedirectURIs            []string `json:"redirect_uris"`
		TokenEndpointAuthMethod string   `json:"token_endpoint_auth_method"`
		GrantTypes              []string `json:"grant_types"`
		ResponseTypes           []string `json:"response_types"`
	}
	if err := event.BindBody(&input); err != nil {
		return event.JSON(http.StatusBadRequest, map[string]any{
			"error":             "invalid_client_metadata",
			"error_description": "invalid JSON request body",
		})
	}
	if len(input.RedirectURIs) == 0 {
		return event.JSON(http.StatusBadRequest, map[string]any{
			"error":             "invalid_redirect_uri",
			"error_description": "redirect_uris is required",
		})
	}
	cleanURIs := make([]string, 0, len(input.RedirectURIs))
	for _, uri := range input.RedirectURIs {
		trimmed := strings.TrimSpace(uri)
		if !validateRedirectURI(trimmed) {
			return event.JSON(http.StatusBadRequest, map[string]any{
				"error":             "invalid_redirect_uri",
				"error_description": "redirect URI must use https, loopback http, or a custom app scheme",
			})
		}
		cleanURIs = append(cleanURIs, trimmed)
	}

	authMethod := strings.TrimSpace(input.TokenEndpointAuthMethod)
	if authMethod == "" {
		authMethod = "none"
	}
	if authMethod != "none" && authMethod != "client_secret_post" {
		return event.JSON(http.StatusBadRequest, map[string]any{
			"error":             "invalid_client_metadata",
			"error_description": "token_endpoint_auth_method must be none or client_secret_post",
		})
	}

	clientID, err := newOAuthTokenValue("pb_client_")
	if err != nil {
		return event.InternalServerError("could not generate client id", err)
	}
	clientName := strings.TrimSpace(input.ClientName)
	if clientName == "" {
		clientName = "MCP Client"
	}

	var clientSecret string
	var secretHash string
	if authMethod == "client_secret_post" {
		clientSecret, err = newOAuthTokenValue("pb_secret_")
		if err != nil {
			return event.InternalServerError("could not generate client secret", err)
		}
		secretHash = hashOAuthSecret(clientSecret)
	}

	collection, err := event.App.FindCollectionByNameOrId(mcpOAuthClientsCollection)
	if err != nil {
		return event.InternalServerError("could not load oauth clients collection", err)
	}
	record := core.NewRecord(collection)
	record.Set("client_id", clientID)
	record.Set("client_name", clientName)
	record.Set("redirect_uris", cleanURIs)
	record.Set("token_endpoint_auth_method", authMethod)
	record.Set("client_secret_hash", secretHash)
	if event.Auth != nil {
		record.Set("created_by", event.Auth.Id)
	}
	if err := event.App.Save(record); err != nil {
		return event.InternalServerError("could not save oauth client", err)
	}

	response := map[string]any{
		"client_id":                  clientID,
		"client_name":                clientName,
		"redirect_uris":              cleanURIs,
		"token_endpoint_auth_method": authMethod,
		"grant_types":                []string{"authorization_code", "refresh_token"},
		"response_types":             []string{"code"},
		"client_id_issued_at":        time.Now().UTC().Unix(),
	}
	if clientSecret != "" {
		response["client_secret"] = clientSecret
		response["client_secret_expires_at"] = 0
	}
	return event.JSON(http.StatusCreated, response)
}

func oauthAuthorizeContextRoute(event *core.RequestEvent) error {
	user, err := CurrentUser(event)
	if err != nil {
		return err
	}
	clientID := strings.TrimSpace(event.Request.URL.Query().Get("client_id"))
	redirectURI := strings.TrimSpace(event.Request.URL.Query().Get("redirect_uri"))

	client, err := findOAuthClient(event.App, clientID)
	if err != nil {
		return event.BadRequestError("unknown OAuth client", nil)
	}
	if !containsString(jsonStringSlice(client, "redirect_uris"), redirectURI) {
		return event.BadRequestError("redirect_uri is not registered for this client", nil)
	}

	records, err := event.App.FindRecordsByFilter(
		"accounts",
		"owner = {:owner}",
		"-is_default,name",
		0,
		0,
		dbx.Params{"owner": user.Id},
	)
	if err != nil {
		return event.InternalServerError("could not load accounts", err)
	}
	accounts := make([]map[string]any, 0, len(records))
	for _, account := range records {
		if account.GetBool("archived") {
			continue
		}
		summary, err := accountSummary(event.App, account, user.Id)
		balance := account.GetFloat("opening_balance")
		if err == nil {
			if computed, ok := summary["balance"].(float64); ok {
				balance = computed
			}
		}
		accounts = append(accounts, map[string]any{
			"id":       account.Id,
			"name":     account.GetString("name"),
			"type":     account.GetString("type"),
			"currency": account.GetString("currency"),
			"balance":  balance,
		})
	}

	return event.JSON(http.StatusOK, map[string]any{
		"client": map[string]any{
			"client_id":   client.GetString("client_id"),
			"client_name": client.GetString("client_name"),
		},
		"redirect_uri": redirectURI,
		"accounts":     accounts,
	})
}

func oauthAuthorizeApproveRoute(event *core.RequestEvent) error {
	user, err := CurrentUser(event)
	if err != nil {
		return err
	}
	var input struct {
		ClientID            string   `json:"client_id"`
		RedirectURI         string   `json:"redirect_uri"`
		CodeChallenge       string   `json:"code_challenge"`
		CodeChallengeMethod string   `json:"code_challenge_method"`
		State               string   `json:"state"`
		CanRead             bool     `json:"can_read"`
		CanWrite            bool     `json:"can_write"`
		CanDelete           bool     `json:"can_delete"`
		AccountIDs          []string `json:"account_ids"`
	}
	if err := event.BindBody(&input); err != nil {
		return event.BadRequestError("invalid request body", err)
	}

	client, err := findOAuthClient(event.App, strings.TrimSpace(input.ClientID))
	if err != nil {
		return event.BadRequestError("unknown OAuth client", nil)
	}
	redirectURI := strings.TrimSpace(input.RedirectURI)
	if !containsString(jsonStringSlice(client, "redirect_uris"), redirectURI) {
		return event.BadRequestError("redirect_uri is not registered for this client", nil)
	}
	if input.CodeChallenge == "" || !strings.EqualFold(strings.TrimSpace(input.CodeChallengeMethod), "S256") {
		return event.BadRequestError("PKCE S256 code_challenge is required", nil)
	}
	if !input.CanRead && !input.CanWrite && !input.CanDelete {
		return event.BadRequestError("select at least one permission level", nil)
	}
	accountIDs := uniqueSortedStrings(input.AccountIDs)
	if len(accountIDs) == 0 {
		return event.BadRequestError("select at least one bank account", nil)
	}
	for _, accountID := range accountIDs {
		account, err := event.App.FindRecordById("accounts", accountID)
		if err != nil || account.GetString("owner") != user.Id {
			return event.BadRequestError("selected account not found", nil)
		}
	}

	code, err := newOAuthTokenValue("pb_code_")
	if err != nil {
		return event.InternalServerError("could not generate authorization code", err)
	}
	collection, err := event.App.FindCollectionByNameOrId(mcpOAuthCodesCollection)
	if err != nil {
		return event.InternalServerError("could not load oauth codes collection", err)
	}
	record := core.NewRecord(collection)
	record.Set("code_hash", hashOAuthSecret(code))
	record.Set("client_id", client.GetString("client_id"))
	record.Set("user", user.Id)
	record.Set("redirect_uri", redirectURI)
	record.Set("code_challenge", strings.TrimSpace(input.CodeChallenge))
	record.Set("code_challenge_method", "S256")
	record.Set("can_read", input.CanRead)
	record.Set("can_write", input.CanWrite)
	record.Set("can_delete", input.CanDelete)
	record.Set("account_ids", accountIDs)
	record.Set("expires_at", time.Now().UTC().Add(mcpAuthCodeTTL))
	record.Set("used", false)
	if err := event.App.Save(record); err != nil {
		return event.InternalServerError("could not save authorization code", err)
	}

	target, err := url.Parse(redirectURI)
	if err != nil {
		return event.BadRequestError("invalid redirect_uri", err)
	}
	query := target.Query()
	query.Set("code", code)
	if input.State != "" {
		query.Set("state", input.State)
	}
	target.RawQuery = query.Encode()

	return event.JSON(http.StatusOK, map[string]any{"redirect_url": target.String()})
}

func readOAuthParams(event *core.RequestEvent) (url.Values, error) {
	contentType := strings.ToLower(event.Request.Header.Get("Content-Type"))
	if strings.Contains(contentType, "application/json") {
		var raw map[string]any
		if err := json.NewDecoder(event.Request.Body).Decode(&raw); err != nil {
			return nil, err
		}
		values := url.Values{}
		for key, value := range raw {
			values.Set(key, fmt.Sprint(value))
		}
		return values, nil
	}
	if err := event.Request.ParseForm(); err != nil {
		return nil, err
	}
	return event.Request.PostForm, nil
}

func verifyClientSecret(client *core.Record, supplied string) bool {
	if client.GetString("token_endpoint_auth_method") != "client_secret_post" {
		return true
	}
	expectedHash := client.GetString("client_secret_hash")
	if expectedHash == "" || supplied == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(hashOAuthSecret(supplied)), []byte(expectedHash)) == 1
}

func oauthTokenRoute(event *core.RequestEvent) error {
	params, err := readOAuthParams(event)
	if err != nil {
		return event.JSON(http.StatusBadRequest, map[string]any{
			"error":             "invalid_request",
			"error_description": "could not parse token request",
		})
	}
	grantType := params.Get("grant_type")
	switch grantType {
	case "authorization_code":
		return handleAuthCodeGrant(event, params)
	case "refresh_token":
		return handleRefreshTokenGrant(event, params)
	default:
		return event.JSON(http.StatusBadRequest, map[string]any{
			"error":             "unsupported_grant_type",
			"error_description": "grant_type must be authorization_code or refresh_token",
		})
	}
}

func handleAuthCodeGrant(event *core.RequestEvent, params url.Values) error {
	code := strings.TrimSpace(params.Get("code"))
	clientID := strings.TrimSpace(params.Get("client_id"))
	redirectURI := strings.TrimSpace(params.Get("redirect_uri"))
	codeVerifier := strings.TrimSpace(params.Get("code_verifier"))
	clientSecret := params.Get("client_secret")

	if code == "" || clientID == "" || redirectURI == "" || codeVerifier == "" {
		return event.JSON(http.StatusBadRequest, map[string]any{
			"error":             "invalid_request",
			"error_description": "code, client_id, redirect_uri, and code_verifier are required",
		})
	}

	client, err := findOAuthClient(event.App, clientID)
	if err != nil {
		return event.JSON(http.StatusUnauthorized, map[string]any{"error": "invalid_client"})
	}
	if !verifyClientSecret(client, clientSecret) {
		return event.JSON(http.StatusUnauthorized, map[string]any{"error": "invalid_client"})
	}

	var grantedUser, clientName string
	var canRead, canWrite, canDelete bool
	var accountIDs []string
	var grantErr error
	err = event.App.RunInTransaction(func(tx core.App) error {
		codes, err := tx.FindRecordsByFilter(
			mcpOAuthCodesCollection,
			"code_hash = {:hash}",
			"",
			1,
			0,
			dbx.Params{"hash": hashOAuthSecret(code)},
		)
		if err != nil || len(codes) == 0 {
			grantErr = fmt.Errorf("invalid_grant")
			return grantErr
		}
		codeRecord := codes[0]
		if codeRecord.GetBool("used") || time.Now().UTC().After(codeRecord.GetDateTime("expires_at").Time()) {
			grantErr = fmt.Errorf("invalid_grant")
			return grantErr
		}
		if codeRecord.GetString("client_id") != clientID || codeRecord.GetString("redirect_uri") != redirectURI {
			grantErr = fmt.Errorf("invalid_grant")
			return grantErr
		}
		if !verifyPKCES256(codeVerifier, codeRecord.GetString("code_challenge")) {
			grantErr = fmt.Errorf("invalid_pkce")
			return grantErr
		}
		res, err := tx.DB().NewQuery("UPDATE " + mcpOAuthCodesCollection + " SET used = 1 WHERE id = {:id} AND used = 0").
			Bind(dbx.Params{"id": codeRecord.Id}).
			Execute()
		if err != nil {
			return err
		}
		if affected, _ := res.RowsAffected(); affected != 1 {
			grantErr = fmt.Errorf("invalid_grant")
			return grantErr
		}
		grantedUser = codeRecord.GetString("user")
		clientName = client.GetString("client_name")
		canRead = codeRecord.GetBool("can_read")
		canWrite = codeRecord.GetBool("can_write")
		canDelete = codeRecord.GetBool("can_delete")
		accountIDs = jsonStringSlice(codeRecord, "account_ids")
		return nil
	})
	if grantErr != nil {
		if grantErr.Error() == "invalid_pkce" {
			return event.JSON(http.StatusBadRequest, map[string]any{
				"error":             "invalid_grant",
				"error_description": "invalid PKCE code_verifier",
			})
		}
		return event.JSON(http.StatusBadRequest, map[string]any{"error": "invalid_grant"})
	}
	if err != nil {
		return event.InternalServerError("could not consume authorization code", err)
	}

	return issueMCPTokenResponse(
		event,
		grantedUser,
		clientID,
		clientName,
		canRead,
		canWrite,
		canDelete,
		accountIDs,
		nil,
	)
}

func handleRefreshTokenGrant(event *core.RequestEvent, params url.Values) error {
	refreshToken := strings.TrimSpace(params.Get("refresh_token"))
	clientID := strings.TrimSpace(params.Get("client_id"))
	clientSecret := params.Get("client_secret")
	if refreshToken == "" {
		return event.JSON(http.StatusBadRequest, map[string]any{"error": "invalid_request"})
	}

	oldHash := hashOAuthSecret(refreshToken)
	accessToken, err := newOAuthTokenValue("pb_mcp_")
	if err != nil {
		return event.InternalServerError("could not generate access token", err)
	}
	newRefreshToken, err := newOAuthTokenValue("pb_ref_")
	if err != nil {
		return event.InternalServerError("could not generate refresh token", err)
	}
	var scopes []string
	var grantErr error
	err = event.App.RunInTransaction(func(tx core.App) error {
		records, err := tx.FindRecordsByFilter(
			mcpOAuthTokensCollection,
			"refresh_token_hash = {:hash}",
			"",
			1,
			0,
			dbx.Params{"hash": oldHash},
		)
		if err != nil || len(records) == 0 {
			grantErr = fmt.Errorf("invalid_grant")
			return grantErr
		}
		existing := records[0]
		if existing.GetBool("revoked") {
			grantErr = fmt.Errorf("invalid_grant")
			return grantErr
		}
		if clientID != "" && existing.GetString("client_id") != clientID {
			grantErr = fmt.Errorf("invalid_grant")
			return grantErr
		}
		client, err := findOAuthClient(tx, existing.GetString("client_id"))
		if err != nil || !verifyClientSecret(client, clientSecret) {
			grantErr = fmt.Errorf("invalid_client")
			return grantErr
		}
		res, err := tx.DB().NewQuery(
			"UPDATE " + mcpOAuthTokensCollection +
				" SET token_hash = {:token_hash}, refresh_token_hash = {:new_refresh_hash}, expires_at = {:expires_at} " +
				"WHERE id = {:id} AND refresh_token_hash = {:old_hash} AND revoked = 0",
		).Bind(dbx.Params{
			"id":               existing.Id,
			"old_hash":         oldHash,
			"token_hash":       hashOAuthSecret(accessToken),
			"new_refresh_hash": hashOAuthSecret(newRefreshToken),
			"expires_at":       time.Now().UTC().Add(mcpAccessTokenTTL).Format("2006-01-02 15:04:05.000Z"),
		}).Execute()
		if err != nil {
			return err
		}
		if affected, _ := res.RowsAffected(); affected != 1 {
			grantErr = fmt.Errorf("invalid_grant")
			return grantErr
		}
		scopes = make([]string, 0, 3)
		if existing.GetBool("can_read") {
			scopes = append(scopes, "read")
		}
		if existing.GetBool("can_write") {
			scopes = append(scopes, "write")
		}
		if existing.GetBool("can_delete") {
			scopes = append(scopes, "delete")
		}
		return nil
	})
	if grantErr != nil {
		if grantErr.Error() == "invalid_client" {
			return event.JSON(http.StatusUnauthorized, map[string]any{"error": "invalid_client"})
		}
		return event.JSON(http.StatusBadRequest, map[string]any{"error": "invalid_grant"})
	}
	if err != nil {
		return event.InternalServerError("could not rotate oauth token", err)
	}
	return event.JSON(http.StatusOK, map[string]any{
		"access_token":  accessToken,
		"token_type":    "Bearer",
		"expires_in":    int(mcpAccessTokenTTL.Seconds()),
		"refresh_token": newRefreshToken,
		"scope":         strings.Join(scopes, " "),
	})
}

func issueMCPTokenResponse(
	event *core.RequestEvent,
	userID, clientID, clientName string,
	canRead, canWrite, canDelete bool,
	accountIDs []string,
	rotateRecord *core.Record,
) error {
	accessToken, err := newOAuthTokenValue("pb_mcp_")
	if err != nil {
		return event.InternalServerError("could not generate access token", err)
	}
	refreshToken, err := newOAuthTokenValue("pb_ref_")
	if err != nil {
		return event.InternalServerError("could not generate refresh token", err)
	}

	record := rotateRecord
	if record == nil {
		collection, err := event.App.FindCollectionByNameOrId(mcpOAuthTokensCollection)
		if err != nil {
			return event.InternalServerError("could not load oauth tokens collection", err)
		}
		record = core.NewRecord(collection)
	}
	record.Set("token_hash", hashOAuthSecret(accessToken))
	record.Set("refresh_token_hash", hashOAuthSecret(refreshToken))
	record.Set("client_id", clientID)
	record.Set("client_name", clientName)
	record.Set("user", userID)
	record.Set("can_read", canRead)
	record.Set("can_write", canWrite)
	record.Set("can_delete", canDelete)
	record.Set("account_ids", accountIDs)
	record.Set("expires_at", time.Now().UTC().Add(mcpAccessTokenTTL))
	record.Set("revoked", false)
	if err := event.App.Save(record); err != nil {
		return event.InternalServerError("could not save oauth token", err)
	}

	scopes := make([]string, 0, 3)
	if canRead {
		scopes = append(scopes, "read")
	}
	if canWrite {
		scopes = append(scopes, "write")
	}
	if canDelete {
		scopes = append(scopes, "delete")
	}
	return event.JSON(http.StatusOK, map[string]any{
		"access_token":  accessToken,
		"token_type":    "Bearer",
		"expires_in":    int(mcpAccessTokenTTL.Seconds()),
		"refresh_token": refreshToken,
		"scope":         strings.Join(scopes, " "),
	})
}

func oauthRevokeRoute(event *core.RequestEvent) error {
	params, err := readOAuthParams(event)
	if err != nil {
		return event.JSON(http.StatusOK, map[string]any{})
	}
	token := strings.TrimSpace(params.Get("token"))
	if token == "" {
		return event.JSON(http.StatusOK, map[string]any{})
	}
	hash := hashOAuthSecret(token)
	records, err := event.App.FindRecordsByFilter(
		mcpOAuthTokensCollection,
		"token_hash = {:hash} || refresh_token_hash = {:hash}",
		"",
		1,
		0,
		dbx.Params{"hash": hash},
	)
	if err == nil && len(records) > 0 {
		records[0].Set("revoked", true)
		_ = event.App.Save(records[0])
	}
	return event.JSON(http.StatusOK, map[string]any{})
}

func authenticateMCPBearer(app core.App, r *http.Request) (*mcpGrant, error) {
	scheme, rawToken, ok := strings.Cut(strings.TrimSpace(r.Header.Get("Authorization")), " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") || strings.TrimSpace(rawToken) == "" {
		return nil, fmt.Errorf("missing bearer token")
	}
	hash := hashOAuthSecret(strings.TrimSpace(rawToken))
	records, err := app.FindRecordsByFilter(
		mcpOAuthTokensCollection,
		"token_hash = {:hash}",
		"",
		1,
		0,
		dbx.Params{"hash": hash},
	)
	if err != nil || len(records) == 0 {
		return nil, fmt.Errorf("invalid token")
	}
	record := records[0]
	if record.GetBool("revoked") || time.Now().UTC().After(record.GetDateTime("expires_at").Time()) {
		return nil, fmt.Errorf("token expired or revoked")
	}
	user, err := app.FindRecordById("users", record.GetString("user"))
	if err != nil || user.GetBool("disabled") {
		return nil, fmt.Errorf("user disabled")
	}

	accountIDs := jsonStringSlice(record, "account_ids")
	accountSet := make(map[string]bool, len(accountIDs))
	for _, id := range accountIDs {
		accountSet[id] = true
	}

	record.Set("last_used_at", time.Now().UTC())
	_ = app.Save(record)

	return &mcpGrant{
		TokenID:    record.Id,
		User:       user,
		ClientID:   record.GetString("client_id"),
		ClientName: record.GetString("client_name"),
		CanRead:    record.GetBool("can_read"),
		CanWrite:   record.GetBool("can_write"),
		CanDelete:  record.GetBool("can_delete"),
		AccountIDs: accountIDs,
		AccountSet: accountSet,
	}, nil
}

func listMCPOAuthTokensRoute(event *core.RequestEvent) error {
	user, err := CurrentUser(event)
	if err != nil {
		return err
	}
	records, err := event.App.FindRecordsByFilter(
		mcpOAuthTokensCollection,
		"user = {:user} && revoked = false",
		"-created",
		0,
		0,
		dbx.Params{"user": user.Id},
	)
	if err != nil {
		return event.InternalServerError("could not load connected apps", err)
	}
	result := make([]map[string]any, 0, len(records))
	for _, record := range records {
		result = append(result, map[string]any{
			"id":          record.Id,
			"client_id":   record.GetString("client_id"),
			"client_name": record.GetString("client_name"),
			"can_read":    record.GetBool("can_read"),
			"can_write":   record.GetBool("can_write"),
			"can_delete":  record.GetBool("can_delete"),
			"account_ids": jsonStringSlice(record, "account_ids"),
			"expires_at":  record.GetDateTime("expires_at"),
			"last_used_at": record.GetDateTime("last_used_at"),
			"created":     record.GetDateTime("created"),
		})
	}
	return event.JSON(http.StatusOK, result)
}

func revokeMCPOAuthTokenByIDRoute(event *core.RequestEvent) error {
	user, err := CurrentUser(event)
	if err != nil {
		return err
	}
	record, err := event.App.FindRecordById(mcpOAuthTokensCollection, event.Request.PathValue("id"))
	if err != nil || record.GetString("user") != user.Id {
		return event.NotFoundError("connection not found", nil)
	}
	record.Set("revoked", true)
	if err := event.App.Save(record); err != nil {
		return event.InternalServerError("could not revoke connection", err)
	}
	return event.NoContent(http.StatusNoContent)
}
