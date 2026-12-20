package app

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
)

const (
	mcpOAuthClientsCollection = "mcp_oauth_clients"
	mcpOAuthCodesCollection   = "mcp_oauth_codes"
	mcpOAuthTokensCollection  = "mcp_oauth_tokens"
)

type mcpCollectionDefinition struct {
	name    string
	fields  []core.Field
	indexes []financeIndex
}

// EnsureMCPOAuthCollections creates or repairs the collections used by the
// OAuth 2.1 authorization server and MCP server. All rules stay locked
// (superuser-only) because clients, codes, and tokens are managed exclusively
// through custom server routes.
func EnsureMCPOAuthCollections(app core.App) error {
	definitions := []mcpCollectionDefinition{
		{
			name: mcpOAuthClientsCollection,
			fields: []core.Field{
				&core.TextField{Name: "client_id", Required: true},
				&core.TextField{Name: "client_name"},
				&core.JSONField{Name: "redirect_uris"},
				&core.TextField{Name: "token_endpoint_auth_method"},
				&core.TextField{Name: "client_secret_hash"},
				&core.TextField{Name: "created_by"},
			},
			indexes: []financeIndex{
				{"idx_mcp_oauth_clients_client_id", "client_id", true},
			},
		},
		{
			name: mcpOAuthCodesCollection,
			fields: []core.Field{
				&core.TextField{Name: "code_hash", Required: true},
				&core.TextField{Name: "client_id", Required: true},
				&core.TextField{Name: "user", Required: true},
				&core.TextField{Name: "redirect_uri", Required: true},
				&core.TextField{Name: "code_challenge", Required: true},
				&core.TextField{Name: "code_challenge_method", Required: true},
				&core.BoolField{Name: "can_read"},
				&core.BoolField{Name: "can_write"},
				&core.BoolField{Name: "can_delete"},
				&core.JSONField{Name: "account_ids"},
				&core.DateField{Name: "expires_at", Required: true},
				&core.BoolField{Name: "used"},
			},
			indexes: []financeIndex{
				{"idx_mcp_oauth_codes_code_hash", "code_hash", true},
				{"idx_mcp_oauth_codes_user", "user", false},
			},
		},
		{
			name: mcpOAuthTokensCollection,
			fields: []core.Field{
				&core.TextField{Name: "token_hash", Required: true},
				&core.TextField{Name: "refresh_token_hash", Required: true},
				&core.TextField{Name: "client_id", Required: true},
				&core.TextField{Name: "client_name"},
				&core.TextField{Name: "user", Required: true},
				&core.BoolField{Name: "can_read"},
				&core.BoolField{Name: "can_write"},
				&core.BoolField{Name: "can_delete"},
				&core.JSONField{Name: "account_ids"},
				&core.DateField{Name: "expires_at", Required: true},
				&core.BoolField{Name: "revoked"},
				&core.DateField{Name: "last_used_at"},
			},
			indexes: []financeIndex{
				{"idx_mcp_oauth_tokens_token_hash", "token_hash", true},
				{"idx_mcp_oauth_tokens_refresh_hash", "refresh_token_hash", true},
				{"idx_mcp_oauth_tokens_user", "user", false},
			},
		},
	}

	for _, definition := range definitions {
		collection, err := app.FindCollectionByNameOrId(definition.name)
		if err != nil {
			collection = core.NewBaseCollection(definition.name)
		}
		collection.ListRule = nil
		collection.ViewRule = nil
		collection.CreateRule = nil
		collection.UpdateRule = nil
		collection.DeleteRule = nil

		for _, field := range definition.fields {
			if collection.Fields.GetByName(field.GetName()) == nil {
				collection.Fields.Add(field)
			}
		}
		for _, index := range definition.indexes {
			if index.unique {
				collection.AddIndex(index.name, true, index.columns, "")
			} else {
				collection.AddIndex(index.name, false, index.columns, "")
			}
		}
		if err := app.Save(collection); err != nil {
			return fmt.Errorf("save %s collection: %w", definition.name, err)
		}
	}
	return nil
}
