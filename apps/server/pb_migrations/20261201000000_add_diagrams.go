package migrations

import (
	"github.com/piggybudget/piggybudget/apps/server/internal/app"
	"github.com/pocketbase/pocketbase/core"
)

func init() {
	core.AppMigrations.Register(func(txApp core.App) error {
		return app.EnsureFinanceCollections(txApp)
	}, func(core.App) error { return nil }, "20261201000000_add_diagrams.go")
}
