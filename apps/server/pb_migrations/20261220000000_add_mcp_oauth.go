package migrations

import (
	"github.com/piggybudget/piggybudget/apps/server/internal/app"
	"github.com/pocketbase/pocketbase/core"
)

func init() {
	core.AppMigrations.Register(func(txApp core.App) error {
		return app.EnsureMCPOAuthCollections(txApp)
	}, func(core.App) error { return nil }, "20261220000000_add_mcp_oauth.go")
}
