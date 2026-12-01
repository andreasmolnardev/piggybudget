# Slopstack Agent Rules

Read `README.md` and `PATCH.md` before making changes.

## Project Knowledge (Load Progressively)

- [`GLOSSARY.md`](./GLOSSARY.md): Canonical domain terminology — consult before naming types, UI labels, or specs.
- [`ARCHITECTURE.md`](./ARCHITECTURE.md): System structure, modules, data flow, and deployment — consult when changing backend/frontend boundaries or persistence.
- [`DESIGN.md`](./DESIGN.md): Visual foundations, semantic tokens, and UI rules — consult before UI changes.
- [`docs/adr/`](./docs/adr/): Architectural decision records.
- [`plans/active/`](./plans/active/) & [`plans/archive/`](./plans/archive/): Active and archived implementation plans.

## Commands

```sh
pnpm dev            # Run server + web in dev mode
pnpm lint           # Lint web workspace
pnpm test           # Run tooling + web tests
go test ./...       # Run Go server tests
pnpm build          # Build web workspace
pnpm check          # config:check + lint + test + build
pnpm generate       # Export OpenAPI + regenerate web client
```

## Rules

- Use the smallest readable change.
- Preserve applied PocketBase migrations; add new migrations for schema changes.
- Add or update tests with behavior changes.
- Run API and client generation (`pnpm generate`) after API changes.
- Do not manually edit `apps/web/src/api/generated`.
- Use Caveman communication: short words, direct facts, no needless ceremony.
- Code should always be human readable and well-formatted and well-structured.
- Do not add decorative uppercase eyebrow or kicker text above headings; headings should stand on their own.
