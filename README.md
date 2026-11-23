# Ledger

A private, single-user personal-finance web app (INR + USD) built with Next.js, Postgres and passkeys.

- Specification: [docs/PROMPT.md](docs/PROMPT.md)
- Plan and progress: [docs/PLAN.md](docs/PLAN.md), [docs/PROGRESS.md](docs/PROGRESS.md)
- Decisions: [docs/DECISIONS.md](docs/DECISIONS.md)

## Run it locally

```bash
pnpm install        # also installs the git hooks
pnpm secrets        # prints a ready-to-paste .env.local with fresh random secrets
pnpm dev            # http://localhost:3000/<UNLOCK_PATH from .env.local>
```

No database setup is needed: local development uses an embedded Postgres (PGlite) stored in `.data/`.

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test   # fast checks
pnpm test:e2e                               # browser tests (builds the app first)
```

Requires Node 22+, pnpm, and `gitleaks` (`brew install gitleaks`) for the pre-commit secret scan.
