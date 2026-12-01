package migrations

import (
	"github.com/piggybudget/piggybudget/apps/server/internal/app"
	"github.com/pocketbase/pocketbase/core"
)

func init() {
	core.AppMigrations.Register(func(txApp core.App) error {
		if err := app.EnsureFinanceCollections(txApp); err != nil {
			return err
		}
		records, err := txApp.FindAllRecords("budgets")
		if err != nil {
			return err
		}
		for _, record := range records {
			if record.GetFloat("renewal_day") == 0 {
				record.Set("renewal_day", 1)
				if err := txApp.Save(record); err != nil {
					return err
				}
			}
		}
		return nil
	}, func(core.App) error { return nil }, "20261201000000_add_budget_renewal_day.go")
}
