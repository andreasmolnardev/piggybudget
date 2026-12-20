package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

type mcpRPCRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      any             `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type mcpRPCResponse struct {
	JSONRPC string       `json:"jsonrpc"`
	ID      any          `json:"id"`
	Result  any          `json:"result,omitempty"`
	Error   *mcpRPCError `json:"error,omitempty"`
}

type mcpRPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type mcpToolDef struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
}

func registerMCPRoutes(e *core.ServeEvent, config Config) {
	e.Router.POST("/mcp", func(event *core.RequestEvent) error {
		return handleMCPRequest(event, config)
	})
	e.Router.GET("/mcp", func(event *core.RequestEvent) error {
		return event.JSON(http.StatusMethodNotAllowed, map[string]string{
			"error": "SSE stream not supported; use POST /mcp",
		})
	})
	e.Router.DELETE("/mcp", func(event *core.RequestEvent) error {
		return event.NoContent(http.StatusNoContent)
	})
}

func handleMCPRequest(event *core.RequestEvent, config Config) error {
	grant, err := authenticateMCPBearer(event.App, event.Request)
	if err != nil {
		baseURL := oauthBaseURL(event.Request, config)
		event.Response.Header().Set(
			"WWW-Authenticate",
			fmt.Sprintf(`Bearer resource_metadata="%s/.well-known/oauth-protected-resource"`, baseURL),
		)
		return event.JSON(http.StatusUnauthorized, map[string]any{
			"error":             "invalid_token",
			"error_description": err.Error(),
		})
	}

	var req mcpRPCRequest
	if err := json.NewDecoder(event.Request.Body).Decode(&req); err != nil {
		return event.JSON(http.StatusOK, mcpRPCResponse{
			JSONRPC: "2.0",
			ID:      nil,
			Error:   &mcpRPCError{Code: -32700, Message: "parse error"},
		})
	}

	// Notifications have no ID and receive 202 Accepted with no body.
	if req.ID == nil && strings.HasPrefix(req.Method, "notifications/") {
		return event.NoContent(http.StatusAccepted)
	}

	var result any
	var rpcErr *mcpRPCError

	switch req.Method {
	case "initialize":
		result = map[string]any{
			"protocolVersion": "2025-03-26",
			"capabilities": map[string]any{
				"tools": map[string]any{"listChanged": false},
			},
			"serverInfo": map[string]any{
				"name":    "piggybudget",
				"version": "1.0.0",
			},
		}
	case "ping":
		result = map[string]any{}
	case "tools/list":
		result = map[string]any{"tools": mcpToolsForGrant(grant)}
	case "tools/call":
		var params struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &params); err != nil {
			rpcErr = &mcpRPCError{Code: -32602, Message: "invalid params"}
			break
		}
		result = callMCPTool(event, grant, params.Name, params.Arguments)
	default:
		rpcErr = &mcpRPCError{Code: -32601, Message: "method not found: " + req.Method}
	}

	return event.JSON(http.StatusOK, mcpRPCResponse{
		JSONRPC: "2.0",
		ID:      req.ID,
		Result:  result,
		Error:   rpcErr,
	})
}

func mcpToolsForGrant(grant *mcpGrant) []mcpToolDef {
	tools := make([]mcpToolDef, 0, 7)
	if grant.CanRead {
		tools = append(tools,
			mcpToolDef{
				Name:        "list_accounts",
				Description: "List authorized bank accounts and their computed balances.",
				InputSchema: map[string]any{"type": "object", "properties": map[string]any{}},
			},
			mcpToolDef{
				Name:        "get_account_summary",
				Description: "Get balance and reconciliation summary for an authorized account.",
				InputSchema: map[string]any{
					"type": "object",
					"properties": map[string]any{
						"account_id": map[string]any{"type": "string", "description": "Account ID"},
					},
					"required": []string{"account_id"},
				},
			},
			mcpToolDef{
				Name:        "list_transactions",
				Description: "List transactions for authorized bank accounts.",
				InputSchema: map[string]any{
					"type": "object",
					"properties": map[string]any{
						"account_id": map[string]any{"type": "string", "description": "Optional account ID filter"},
						"start_date": map[string]any{"type": "string", "description": "Optional YYYY-MM-DD start date"},
						"end_date":   map[string]any{"type": "string", "description": "Optional YYYY-MM-DD end date"},
						"limit":      map[string]any{"type": "integer", "description": "Maximum rows to return (default 50, max 200)"},
					},
				},
			},
			mcpToolDef{
				Name:        "get_transaction",
				Description: "Fetch a single transaction belonging to an authorized account.",
				InputSchema: map[string]any{
					"type": "object",
					"properties": map[string]any{
						"transaction_id": map[string]any{"type": "string", "description": "Transaction ID"},
					},
					"required": []string{"transaction_id"},
				},
			},
		)
	}
	if grant.CanWrite {
		tools = append(tools,
			mcpToolDef{
				Name:        "create_transaction",
				Description: "Create a transaction on an authorized bank account.",
				InputSchema: map[string]any{
					"type": "object",
					"properties": map[string]any{
						"account_id":  map[string]any{"type": "string"},
						"date":        map[string]any{"type": "string", "description": "YYYY-MM-DD"},
						"amount":      map[string]any{"type": "number", "description": "Negative for expense, positive for income"},
						"type":        map[string]any{"type": "string", "enum": []string{"expense", "income"}},
						"payee":       map[string]any{"type": "string"},
						"description": map[string]any{"type": "string"},
						"category":    map[string]any{"type": "string"},
						"notes":       map[string]any{"type": "string"},
						"cleared":     map[string]any{"type": "boolean"},
						"is_draft":    map[string]any{"type": "boolean"},
					},
					"required": []string{"account_id", "date", "amount"},
				},
			},
			mcpToolDef{
				Name:        "update_transaction",
				Description: "Update an existing transaction on an authorized bank account.",
				InputSchema: map[string]any{
					"type": "object",
					"properties": map[string]any{
						"transaction_id": map[string]any{"type": "string"},
						"account_id":     map[string]any{"type": "string"},
						"date":           map[string]any{"type": "string"},
						"amount":         map[string]any{"type": "number"},
						"type":           map[string]any{"type": "string", "enum": []string{"expense", "income"}},
						"payee":          map[string]any{"type": "string"},
						"description":    map[string]any{"type": "string"},
						"category":       map[string]any{"type": "string"},
						"notes":          map[string]any{"type": "string"},
						"cleared":        map[string]any{"type": "boolean"},
						"is_draft":       map[string]any{"type": "boolean"},
					},
					"required": []string{"transaction_id"},
				},
			},
		)
	}
	if grant.CanDelete {
		tools = append(tools, mcpToolDef{
			Name:        "delete_transaction",
			Description: "Delete a transaction on an authorized bank account.",
			InputSchema: map[string]any{
				"type": "object",
				"properties": map[string]any{
					"transaction_id": map[string]any{"type": "string"},
				},
				"required": []string{"transaction_id"},
			},
		})
	}
	return tools
}

func mcpTextResult(data any) map[string]any {
	payload, _ := json.MarshalIndent(data, "", "  ")
	return map[string]any{
		"content": []map[string]any{
			{"type": "text", "text": string(payload)},
		},
	}
}

func mcpErrorResult(message string) map[string]any {
	return map[string]any{
		"isError": true,
		"content": []map[string]any{
			{"type": "text", "text": message},
		},
	}
}

func callMCPTool(event *core.RequestEvent, grant *mcpGrant, name string, args map[string]any) map[string]any {
	if args == nil {
		args = map[string]any{}
	}
	switch name {
	case "list_accounts":
		if !grant.CanRead {
			return mcpErrorResult("missing read permission")
		}
		return mcpListAccounts(event.App, grant)
	case "get_account_summary":
		if !grant.CanRead {
			return mcpErrorResult("missing read permission")
		}
		return mcpGetAccountSummary(event.App, grant, stringValue(args["account_id"]))
	case "list_transactions":
		if !grant.CanRead {
			return mcpErrorResult("missing read permission")
		}
		return mcpListTransactions(event.App, grant, args)
	case "get_transaction":
		if !grant.CanRead {
			return mcpErrorResult("missing read permission")
		}
		return mcpGetTransaction(event.App, grant, stringValue(args["transaction_id"]))
	case "create_transaction":
		if !grant.CanWrite {
			return mcpErrorResult("missing write permission")
		}
		return mcpCreateTransaction(event, grant, args)
	case "update_transaction":
		if !grant.CanWrite {
			return mcpErrorResult("missing write permission")
		}
		return mcpUpdateTransaction(event, grant, args)
	case "delete_transaction":
		if !grant.CanDelete {
			return mcpErrorResult("missing delete permission")
		}
		return mcpDeleteTransaction(event, grant, stringValue(args["transaction_id"]))
	default:
		return mcpErrorResult("unknown tool: " + name)
	}
}

func mcpListAccounts(app core.App, grant *mcpGrant) map[string]any {
	result := make([]map[string]any, 0, len(grant.AccountIDs))
	for _, accountID := range grant.AccountIDs {
		account, err := app.FindRecordById("accounts", accountID)
		if err != nil || account.GetString("owner") != grant.User.Id {
			continue
		}
		response, err := financeRecordResponse(app, "accounts", account, grant.User.Id)
		if err != nil {
			continue
		}
		result = append(result, response)
	}
	return mcpTextResult(map[string]any{"accounts": result})
}

func mcpGetAccountSummary(app core.App, grant *mcpGrant, accountID string) map[string]any {
	if !grant.allowsAccount(accountID) {
		return mcpErrorResult("account not authorized for this token")
	}
	account, err := app.FindRecordById("accounts", accountID)
	if err != nil || account.GetString("owner") != grant.User.Id {
		return mcpErrorResult("account not found")
	}
	summary, err := accountSummary(app, account, grant.User.Id)
	if err != nil {
		return mcpErrorResult("could not compute account summary")
	}
	return mcpTextResult(summary)
}

func mcpListTransactions(app core.App, grant *mcpGrant, args map[string]any) map[string]any {
	filterAccount := stringValue(args["account_id"])
	if filterAccount != "" && !grant.allowsAccount(filterAccount) {
		return mcpErrorResult("account not authorized for this token")
	}
	limit := 50
	if rawLimit, ok := args["limit"].(float64); ok && rawLimit > 0 {
		limit = int(rawLimit)
		if limit > 200 {
			limit = 200
		}
	}

	filterParts := []string{"owner = {:owner}"}
	params := dbx.Params{"owner": grant.User.Id}
	if filterAccount != "" {
		filterParts = append(filterParts, "account = {:account}")
		params["account"] = filterAccount
	}
	if startDate := stringValue(args["start_date"]); startDate != "" {
		filterParts = append(filterParts, "date >= {:start_date}")
		params["start_date"] = startDate + " 00:00:00.000Z"
	}
	if endDate := stringValue(args["end_date"]); endDate != "" {
		filterParts = append(filterParts, "date <= {:end_date}")
		params["end_date"] = endDate + " 23:59:59.999Z"
	}

	records, err := app.FindRecordsByFilter(
		"transactions",
		strings.Join(filterParts, " && "),
		"-date,-id",
		0,
		0,
		params,
	)
	if err != nil {
		return mcpErrorResult("could not load transactions")
	}
	result := make([]map[string]any, 0, limit)
	for _, record := range records {
		if !grant.allowsAccount(record.GetString("account")) {
			continue
		}
		result = append(result, record.PublicExport())
		if len(result) >= limit {
			break
		}
	}
	return mcpTextResult(map[string]any{"transactions": result})
}

func mcpGetTransaction(app core.App, grant *mcpGrant, txID string) map[string]any {
	record, err := app.FindRecordById("transactions", txID)
	if err != nil || record.GetString("owner") != grant.User.Id {
		return mcpErrorResult("transaction not found")
	}
	if !grant.allowsAccount(record.GetString("account")) {
		return mcpErrorResult("account not authorized for this token")
	}
	return mcpTextResult(record.PublicExport())
}

func mcpCreateTransaction(event *core.RequestEvent, grant *mcpGrant, args map[string]any) map[string]any {
	accountID := stringValue(args["account_id"])
	if !grant.allowsAccount(accountID) {
		return mcpErrorResult("account not authorized for this token")
	}
	account, err := event.App.FindRecordById("accounts", accountID)
	if err != nil || account.GetString("owner") != grant.User.Id {
		return mcpErrorResult("account not found")
	}
	if txType := stringValue(args["type"]); txType == "transfer" {
		return mcpErrorResult("transfers are not supported by create_transaction")
	}

	collection, err := event.App.FindCollectionByNameOrId("transactions")
	if err != nil {
		return mcpErrorResult("could not load transactions collection")
	}
	record := core.NewRecord(collection)
	record.Set("owner", grant.User.Id)
	input := map[string]any{"account": accountID}
	for _, key := range []string{"date", "amount", "type", "payee", "description", "category", "notes", "cleared", "is_draft"} {
		if value, exists := args[key]; exists {
			input[key] = value
		}
	}
	applyFinanceInput(record, "transactions", input)
	if err := validateTransactionWrite(event.App, record, grant.User.Id); err != nil {
		return mcpErrorResult(err.Error())
	}
	if err := event.App.Save(record); err != nil {
		return mcpErrorResult("could not save transaction: " + err.Error())
	}
	if !record.GetBool("is_draft") {
		_ = createBudgetOverrunNotifications(event.App, grant.User.Id, record)
		_ = createAccountLowBalanceNotifications(event.App, grant.User.Id)
	}
	logDomainMutation(event, grant.User.Id, "create", "transactions", record.Id, map[string]any{"via": "mcp", "client_id": grant.ClientID})
	return mcpTextResult(record.PublicExport())
}

func mcpUpdateTransaction(event *core.RequestEvent, grant *mcpGrant, args map[string]any) map[string]any {
	txID := stringValue(args["transaction_id"])
	record, err := event.App.FindRecordById("transactions", txID)
	if err != nil || record.GetString("owner") != grant.User.Id {
		return mcpErrorResult("transaction not found")
	}
	if !grant.allowsAccount(record.GetString("account")) {
		return mcpErrorResult("account not authorized for this token")
	}
	if record.GetString("transfer_id") != "" {
		return mcpErrorResult("transfer transactions cannot be edited individually")
	}
	if newAccountID := stringValue(args["account_id"]); newAccountID != "" {
		if !grant.allowsAccount(newAccountID) {
			return mcpErrorResult("target account not authorized for this token")
		}
		account, err := event.App.FindRecordById("accounts", newAccountID)
		if err != nil || account.GetString("owner") != grant.User.Id {
			return mcpErrorResult("target account not found")
		}
	}

	input := map[string]any{}
	if newAccountID := stringValue(args["account_id"]); newAccountID != "" {
		input["account"] = newAccountID
	}
	for _, key := range []string{"date", "amount", "type", "payee", "description", "category", "notes", "cleared", "is_draft"} {
		if value, exists := args[key]; exists {
			input[key] = value
		}
	}
	applyFinanceInput(record, "transactions", input)
	record.Set("owner", grant.User.Id)
	if err := validateTransactionWrite(event.App, record, grant.User.Id); err != nil {
		return mcpErrorResult(err.Error())
	}
	if err := event.App.Save(record); err != nil {
		return mcpErrorResult("could not update transaction: " + err.Error())
	}
	if !record.GetBool("is_draft") {
		_ = createBudgetOverrunNotifications(event.App, grant.User.Id, record)
		_ = createAccountLowBalanceNotifications(event.App, grant.User.Id)
	}
	logDomainMutation(event, grant.User.Id, "update", "transactions", record.Id, map[string]any{"via": "mcp", "client_id": grant.ClientID})
	return mcpTextResult(record.PublicExport())
}

func mcpDeleteTransaction(event *core.RequestEvent, grant *mcpGrant, txID string) map[string]any {
	record, err := event.App.FindRecordById("transactions", txID)
	if err != nil || record.GetString("owner") != grant.User.Id {
		return mcpErrorResult("transaction not found")
	}
	if !grant.allowsAccount(record.GetString("account")) {
		return mcpErrorResult("account not authorized for this token")
	}
	for _, link := range []struct {
		collection string
		filter     string
		message    string
	}{
		{"obligations", "owner = {:owner} && source_transaction = {:transaction}", "transactions linked to an obligation cannot be deleted"},
		{"settlements", "owner = {:owner} && transaction = {:transaction}", "repayment transactions linked to debt history cannot be deleted"},
	} {
		linked, err := event.App.FindRecordsByFilter(
			link.collection,
			link.filter,
			"id",
			1,
			0,
			dbx.Params{"owner": grant.User.Id, "transaction": record.Id},
		)
		if err != nil {
			return mcpErrorResult("could not check linked records")
		}
		if len(linked) > 0 {
			return mcpErrorResult(link.message)
		}
	}
	if record.GetString("transfer_id") != "" {
		return mcpErrorResult("transfer transactions cannot be deleted individually via MCP")
	}
	if err := event.App.Delete(record); err != nil {
		return mcpErrorResult("could not delete transaction: " + err.Error())
	}
	logDomainMutation(event, grant.User.Id, "delete", "transactions", record.Id, map[string]any{"via": "mcp", "client_id": grant.ClientID})
	return mcpTextResult(map[string]any{"deleted": true, "transaction_id": record.Id})
}
