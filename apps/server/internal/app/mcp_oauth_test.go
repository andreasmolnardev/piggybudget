package app

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

func pkceChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func newMCPOAuthTestRouter(t *testing.T, testApp *tests.TestApp) http.Handler {
	t.Helper()
	if err := EnsureCollections(testApp); err != nil {
		t.Fatal(err)
	}
	if err := EnsureMCPOAuthCollections(testApp); err != nil {
		t.Fatal(err)
	}
	router, err := apis.NewRouter(testApp)
	if err != nil {
		t.Fatal(err)
	}
	event := &core.ServeEvent{
		App:    testApp,
		Router: router,
	}
	config := Config{PublicURL: "https://piggy.example.com"}
	registerMCPOAuthRoutes(event, config)
	registerMCPRoutes(event, config)
	mux, err := router.BuildMux()
	if err != nil {
		t.Fatal(err)
	}
	return mux
}

func doJSONRequest(t *testing.T, handler http.Handler, method, target, bearer string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, target, &buf)
	req.Header.Set("Content-Type", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func doFormRequest(t *testing.T, handler http.Handler, target string, values url.Values) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, target, strings.NewReader(values.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func mcpCallToolRPC(t *testing.T, handler http.Handler, bearer, name string, args map[string]any) map[string]any {
	t.Helper()
	rec := doJSONRequest(t, handler, http.MethodPost, "/mcp", bearer, map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "tools/call",
		"params": map[string]any{
			"name":      name,
			"arguments": args,
		},
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("mcp tools/call %s status = %d, body = %s", name, rec.Code, rec.Body.String())
	}
	var rpcResp struct {
		Result map[string]any `json:"result"`
		Error  any            `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &rpcResp); err != nil {
		t.Fatalf("decode rpc response: %v", err)
	}
	if rpcResp.Error != nil {
		t.Fatalf("unexpected rpc error for %s: %v", name, rpcResp.Error)
	}
	return rpcResp.Result
}

func TestMCPOAuthFullFlowAndScoping(t *testing.T) {
	testApp, err := tests.NewTestApp()
	if err != nil {
		t.Fatal(err)
	}
	defer testApp.Cleanup()

	handler := newMCPOAuthTestRouter(t, testApp)

	user := testUser(t, testApp, "mcp-user@example.com")
	otherUser := testUser(t, testApp, "mcp-other@example.com")
	userToken, err := user.NewAuthToken()
	if err != nil {
		t.Fatal(err)
	}

	checking := financeTestRecord(t, testApp, "accounts", map[string]any{
		"owner": user.Id, "name": "Checking", "currency": "USD", "opening_balance": 1000,
	})
	savings := financeTestRecord(t, testApp, "accounts", map[string]any{
		"owner": user.Id, "name": "Savings", "currency": "USD", "opening_balance": 5000,
	})
	otherAccount := financeTestRecord(t, testApp, "accounts", map[string]any{
		"owner": otherUser.Id, "name": "Other", "currency": "USD", "opening_balance": 999,
	})
	txChecking := financeTestRecord(t, testApp, "transactions", map[string]any{
		"owner": user.Id, "account": checking.Id, "date": "2026-12-01 00:00:00.000Z", "amount": -25, "payee": "Coffee",
	})
	txSavings := financeTestRecord(t, testApp, "transactions", map[string]any{
		"owner": user.Id, "account": savings.Id, "date": "2026-12-01 00:00:00.000Z", "amount": 200, "payee": "Interest",
	})

	// 1. Metadata discovery
	resMeta := doJSONRequest(t, handler, http.MethodGet, "/.well-known/oauth-protected-resource", "", nil)
	if resMeta.Code != http.StatusOK || !strings.Contains(resMeta.Body.String(), "https://piggy.example.com/mcp") {
		t.Fatalf("protected resource metadata unexpected: %d %s", resMeta.Code, resMeta.Body.String())
	}
	asMeta := doJSONRequest(t, handler, http.MethodGet, "/.well-known/oauth-authorization-server", "", nil)
	if asMeta.Code != http.StatusOK || !strings.Contains(asMeta.Body.String(), "/oauth/authorize") {
		t.Fatalf("auth server metadata unexpected: %d %s", asMeta.Code, asMeta.Body.String())
	}

	// 2. Unauthenticated /mcp returns 401 with WWW-Authenticate discovery header
	unauth := doJSONRequest(t, handler, http.MethodPost, "/mcp", "", map[string]any{"jsonrpc": "2.0", "id": 1, "method": "ping"})
	if unauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", unauth.Code)
	}
	if !strings.Contains(unauth.Header().Get("WWW-Authenticate"), "oauth-protected-resource") {
		t.Fatalf("missing WWW-Authenticate resource_metadata header: %q", unauth.Header().Get("WWW-Authenticate"))
	}

	// 3. Dynamic client registration (reject bad URI, accept valid URI)
	badReg := doJSONRequest(t, handler, http.MethodPost, "/api/oauth/register", "", map[string]any{
		"client_name":   "Bad",
		"redirect_uris": []string{"javascript:alert(1)"},
	})
	if badReg.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for javascript redirect URI, got %d", badReg.Code)
	}

	reg := doJSONRequest(t, handler, http.MethodPost, "/api/oauth/register", "", map[string]any{
		"client_name":   "Test Assistant",
		"redirect_uris": []string{"http://localhost:9999/callback"},
	})
	if reg.Code != http.StatusCreated {
		t.Fatalf("register failed: %d %s", reg.Code, reg.Body.String())
	}
	var regResp struct {
		ClientID string `json:"client_id"`
	}
	if err := json.Unmarshal(reg.Body.Bytes(), &regResp); err != nil {
		t.Fatal(err)
	}

	// 4. Consent context returns user's accounts
	ctxResp := doJSONRequest(
		t,
		handler,
		http.MethodGet,
		"/api/oauth/authorize/context?client_id="+url.QueryEscape(regResp.ClientID)+"&redirect_uri="+url.QueryEscape("http://localhost:9999/callback"),
		userToken,
		nil,
	)
	if ctxResp.Code != http.StatusOK {
		t.Fatalf("authorize context failed: %d %s", ctxResp.Code, ctxResp.Body.String())
	}
	if !strings.Contains(ctxResp.Body.String(), "Checking") || !strings.Contains(ctxResp.Body.String(), "Savings") {
		t.Fatalf("expected user accounts in context, got %s", ctxResp.Body.String())
	}
	if strings.Contains(ctxResp.Body.String(), "Other") {
		t.Fatalf("leaked other user account in context: %s", ctxResp.Body.String())
	}

	verifier := "test-pkce-verifier-string-1234567890"
	challenge := pkceChallenge(verifier)

	// Reject approving another user's account
	crossApprove := doJSONRequest(t, handler, http.MethodPost, "/api/oauth/authorize", userToken, map[string]any{
		"client_id":             regResp.ClientID,
		"redirect_uri":          "http://localhost:9999/callback",
		"code_challenge":        challenge,
		"code_challenge_method": "S256",
		"can_read":              true,
		"account_ids":           []string{otherAccount.Id},
	})
	if crossApprove.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for cross-user account approval, got %d", crossApprove.Code)
	}

	// Reject empty permissions
	emptyPerms := doJSONRequest(t, handler, http.MethodPost, "/api/oauth/authorize", userToken, map[string]any{
		"client_id":             regResp.ClientID,
		"redirect_uri":          "http://localhost:9999/callback",
		"code_challenge":        challenge,
		"code_challenge_method": "S256",
		"account_ids":           []string{checking.Id},
	})
	if emptyPerms.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for empty permissions, got %d", emptyPerms.Code)
	}

	// 5. Approve read+write on Checking only (NOT Savings, NO delete)
	approve := doJSONRequest(t, handler, http.MethodPost, "/api/oauth/authorize", userToken, map[string]any{
		"client_id":             regResp.ClientID,
		"redirect_uri":          "http://localhost:9999/callback",
		"code_challenge":        challenge,
		"code_challenge_method": "S256",
		"state":                 "xyz",
		"can_read":              true,
		"can_write":             true,
		"can_delete":            false,
		"account_ids":           []string{checking.Id},
	})
	if approve.Code != http.StatusOK {
		t.Fatalf("approve failed: %d %s", approve.Code, approve.Body.String())
	}
	var approveResp struct {
		RedirectURL string `json:"redirect_url"`
	}
	if err := json.Unmarshal(approve.Body.Bytes(), &approveResp); err != nil {
		t.Fatal(err)
	}
	parsedRedirect, err := url.Parse(approveResp.RedirectURL)
	if err != nil {
		t.Fatal(err)
	}
	authCode := parsedRedirect.Query().Get("code")
	if authCode == "" || parsedRedirect.Query().Get("state") != "xyz" {
		t.Fatalf("unexpected redirect URL: %s", approveResp.RedirectURL)
	}

	// 6. Reject bad PKCE verifier
	badToken := doFormRequest(t, handler, "/api/oauth/token", url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {authCode},
		"client_id":     {regResp.ClientID},
		"redirect_uri":  {"http://localhost:9999/callback"},
		"code_verifier": {"wrong-verifier"},
	})
	if badToken.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for wrong PKCE verifier, got %d", badToken.Code)
	}

	// Exchange valid code
	tokResp := doFormRequest(t, handler, "/api/oauth/token", url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {authCode},
		"client_id":     {regResp.ClientID},
		"redirect_uri":  {"http://localhost:9999/callback"},
		"code_verifier": {verifier},
	})
	if tokResp.Code != http.StatusOK {
		t.Fatalf("token exchange failed: %d %s", tokResp.Code, tokResp.Body.String())
	}
	var tokens struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
		Scope        string `json:"scope"`
	}
	if err := json.Unmarshal(tokResp.Body.Bytes(), &tokens); err != nil {
		t.Fatal(err)
	}
	if tokens.Scope != "read write" {
		t.Fatalf("unexpected scope: %q", tokens.Scope)
	}

	// Replayed code must fail
	replay := doFormRequest(t, handler, "/api/oauth/token", url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {authCode},
		"client_id":     {regResp.ClientID},
		"redirect_uri":  {"http://localhost:9999/callback"},
		"code_verifier": {verifier},
	})
	if replay.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for replayed code, got %d", replay.Code)
	}

	// 7. MCP tools/list exposes read + write tools, NOT delete_transaction
	toolsResp := doJSONRequest(t, handler, http.MethodPost, "/mcp", tokens.AccessToken, map[string]any{
		"jsonrpc": "2.0", "id": 1, "method": "tools/list",
	})
	if toolsResp.Code != http.StatusOK {
		t.Fatalf("tools/list failed: %d %s", toolsResp.Code, toolsResp.Body.String())
	}
	bodyStr := toolsResp.Body.String()
	if !strings.Contains(bodyStr, "list_accounts") || !strings.Contains(bodyStr, "create_transaction") {
		t.Fatalf("expected read/write tools in tools/list: %s", bodyStr)
	}
	if strings.Contains(bodyStr, "delete_transaction") {
		t.Fatalf("delete_transaction must not be advertised without delete permission: %s", bodyStr)
	}

	// 8. list_accounts returns Checking only
	accountsResult := mcpCallToolRPC(t, handler, tokens.AccessToken, "list_accounts", nil)
	accountsJSON, _ := json.Marshal(accountsResult)
	if !strings.Contains(string(accountsJSON), "Checking") || strings.Contains(string(accountsJSON), "Savings") {
		t.Fatalf("list_accounts leaked unauthorized account: %s", string(accountsJSON))
	}

	// 9. list_transactions returns Coffee only (not Interest on Savings)
	txsResult := mcpCallToolRPC(t, handler, tokens.AccessToken, "list_transactions", nil)
	txsJSON, _ := json.Marshal(txsResult)
	if !strings.Contains(string(txsJSON), "Coffee") || strings.Contains(string(txsJSON), "Interest") {
		t.Fatalf("list_transactions leaked unauthorized account tx: %s", string(txsJSON))
	}

	// 10. Accessing Savings transaction directly fails
	deniedTx := mcpCallToolRPC(t, handler, tokens.AccessToken, "get_transaction", map[string]any{
		"transaction_id": txSavings.Id,
	})
	if deniedTx["isError"] != true {
		t.Fatalf("expected isError for unauthorized transaction read, got %v", deniedTx)
	}

	// 11. Creating transaction on Checking succeeds; on Savings fails
	createdTx := mcpCallToolRPC(t, handler, tokens.AccessToken, "create_transaction", map[string]any{
		"account_id": checking.Id,
		"date":       "2026-12-10",
		"amount":     -12.5,
		"type":       "expense",
		"payee":      "Lunch",
	})
	if createdTx["isError"] == true {
		t.Fatalf("expected create_transaction on Checking to succeed, got %v", createdTx)
	}
	deniedCreate := mcpCallToolRPC(t, handler, tokens.AccessToken, "create_transaction", map[string]any{
		"account_id": savings.Id,
		"date":       "2026-12-10",
		"amount":     -10,
		"type":       "expense",
		"payee":      "Blocked",
	})
	if deniedCreate["isError"] != true {
		t.Fatalf("expected create_transaction on Savings to fail, got %v", deniedCreate)
	}

	// 12. Deleting transaction fails without delete permission
	deniedDelete := mcpCallToolRPC(t, handler, tokens.AccessToken, "delete_transaction", map[string]any{
		"transaction_id": txChecking.Id,
	})
	if deniedDelete["isError"] != true {
		t.Fatalf("expected delete_transaction to fail without delete permission, got %v", deniedDelete)
	}

	// 13. Refresh token rotates and preserves scope
	refreshedResp := doFormRequest(t, handler, "/api/oauth/token", url.Values{
		"grant_type":    {"refresh_token"},
		"refresh_token": {tokens.RefreshToken},
		"client_id":     {regResp.ClientID},
	})
	if refreshedResp.Code != http.StatusOK {
		t.Fatalf("refresh failed: %d %s", refreshedResp.Code, refreshedResp.Body.String())
	}
	var refreshedTokens struct {
		AccessToken string `json:"access_token"`
		Scope       string `json:"scope"`
	}
	if err := json.Unmarshal(refreshedResp.Body.Bytes(), &refreshedTokens); err != nil {
		t.Fatal(err)
	}
	if refreshedTokens.Scope != "read write" || refreshedTokens.AccessToken == tokens.AccessToken {
		t.Fatalf("unexpected refreshed tokens: %+v", refreshedTokens)
	}

	// 14. Revoke token blocks further /mcp calls
	revoke := doFormRequest(t, handler, "/api/oauth/revoke", url.Values{"token": {refreshedTokens.AccessToken}})
	if revoke.Code != http.StatusOK {
		t.Fatalf("revoke failed: %d", revoke.Code)
	}
	afterRevoke := doJSONRequest(t, handler, http.MethodPost, "/mcp", refreshedTokens.AccessToken, map[string]any{
		"jsonrpc": "2.0", "id": 1, "method": "ping",
	})
	if afterRevoke.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after revoke, got %d", afterRevoke.Code)
	}
}
