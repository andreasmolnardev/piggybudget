# Design System

Visual identity and UI conventions for Piggybudget. See also [`docs/COLORS.md`](./docs/COLORS.md), [`docs/NAVIGATION.md`](./docs/NAVIGATION.md), and [`docs/COMPONENTS.md`](./docs/COMPONENTS.md).

## Visual Foundation

- **Surface & Contrast**: Quiet light workspace surface with high-contrast ink, neutral cards, and restrained semantic accents.
- **Tokens**: Defined in [`apps/web/src/styles.css`](./apps/web/src/styles.css) mapped to shadcn/ui semantic names (`background`, `foreground`, `card`, `muted`, `muted-foreground`, `primary`, `border`, `destructive`). Prefer semantic tokens over raw color values.
- **Semantic Accents**:
  - **Green**: Healthy status, positive budget variance, income.
  - **Rose**: Destructive actions, over-budget / high-attention finance states.
  - **Amber**: Warning, above-pace, review, and pending states.
  - **Blue / Sky**: Active work and informational states.
  - **Violet**: People, teams, and collaboration.

## Typography & Headings

- Headings must stand on their own. **Do not add decorative uppercase eyebrow or kicker text above headings.**
- Keep copy concise, scannable, and grounded in canonical `GLOSSARY.md` terms.

## Layout & Navigation

- **Desktop**: Persistent left sidebar with finance workspace routes (`/`, `/transactions`, `/budgets`, `/assets`, `/goals`, `/settings`).
- **Mobile**: Sidebar collapses below `lg`; fixed bottom navigation exposes primary finance views.
- **Actions**: One clear primary creation action per module; destructive actions stay secondary with explicit labels.
- **Components**: Built on shadcn/ui primitives under `apps/web/src/components/ui/`.
