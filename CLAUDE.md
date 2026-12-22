@AGENTS.md

# Kiler

## Checking your work

- While you work, run one test folder, for example `pnpm vitest run tests/engine`. That takes seconds. The full suite has over 1,000 tests and takes about a minute.
- Before you finish, once: `pnpm next typegen`, `pnpm typecheck`, `pnpm lint` and `pnpm test`. Add the end-to-end tests if a screen or a flow changed.
- End-to-end tests need the local database (`pnpm db:local` in another terminal) and their own port. Plain `pnpm test:e2e` reuses whatever already listens on port 3000, runs on `next dev` (pages compile on first visit and tests time out), and with `.env.local` runs invite-only with the real Anthropic key. Use this instead: it builds, lets Playwright start and stop its own `next start` on 3100, and stops if 3100 is taken:

  ```bash
  lsof -nP -iTCP:3100 -sTCP:LISTEN >/dev/null && echo "3100 dolu, durduruldu" || (export DATABASE_URL=postgres://kiler:kiler@localhost:54329/kiler SIGNUP_MODE= ANTHROPIC_API_KEY=e2e-dummy RESEND_API_KEY= BETTER_AUTH_URL=http://localhost:3100 APP_URL=http://localhost:3100 E2E_PORT=3100 && pnpm build && CI=1 pnpm test:e2e --reporter=list --retries=0)
  ```

  The explicit local `DATABASE_URL` keeps these commands off production even if `.env.local` ever points there.
  Sign-in codes are rate limited: a second run within 10 minutes can fail with "Too many requests".
- A push to `main` migrates the production database during the Vercel build. When you touch `lib/db/schema.ts` or `drizzle/`, check as deeply as you need: run `pnpm db:generate` and `pnpm db:check`, apply it locally with `DATABASE_URL=postgres://kiler:kiler@localhost:54329/kiler pnpm db:migrate`, and only add tables and columns. Dropping or renaming a column takes two releases.
- Check more deeply on the daily job, the quake schedule (`/api/cron/deprem`), email and push sending, sign-in and offline sync too.
