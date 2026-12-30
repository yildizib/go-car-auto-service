# Branching, quality, and releases

This is Go Electric's issue-based `develop`/`main` workflow for its React/Vite PWA clients and NestJS server. It is a policy for future implementation; this documentation task does not create branches, commits, tags, or releases.

## Branches and reviews

- `main` is the released line. `develop` is the integration line and the repository's default branch on GitHub. Protect both: changes arrive through reviewed PRs with required checks; no direct commits or force merges.
- Track each reviewable unit in a GitHub issue, opened when planned work starts (for example, one issue per delivery slice). Agent-created branches start from `develop` and use `codex/feature/<slug>-<issue>`, `codex/fix/<slug>-<issue>`, or `codex/chore/<slug>-<issue>`. Use one branch and PR for one cohesive issue; use multiple commits when useful.
- Commit subjects use `#<issue>: <imperative summary>` after the user has authorized a commit. AI-assisted commits end with the `Co-Authored-By` trailer and, as the last line, `AI-<model>` naming the model ID (for example `AI-claude-opus-5-5`). PRs for ordinary work target `develop`. The user owns review and merge decisions.
- After a PR is merged, close its issue, delete the branch locally and on the remote, and remove local scratch output (temporary files, `e2e/test-results`, `e2e/visual-output`, tool caches).
- Urgent production fixes branch from `main` as `codex/hotfix/<slug>-<issue>`, target `main`, and are then brought back into `develop`.
- Do not create a branch, commit, push, PR, merge, tag, deploy, or publish merely because this document describes the workflow. The user's explicit request controls those actions.

## Versioning and release paths

Server and web clients use independent SemVer versions: `server/vX.Y.Z` and `client/vX.Y.Z`. The staff PWA and the separate platform admin PWA are built and deployed separately (same domain: staff at `/`, admin at `/admin/`; separate manifests, service-worker scopes, and bundles). During the pilot, `0.x` versions communicate that the product is still evolving.

```mermaid
flowchart LR
  A["Issue branch"] --> B["PR and CI to develop"]
  B --> C["release/server-vX.Y.Z or release/client-vX.Y.Z"]
  C --> D["Release QA and PR to main"]
  D --> E["User review and merge"]
  E --> F["Tag server/vX.Y.Z or client/vX.Y.Z"]
  F --> G["Build and distribute component"]
  E --> H["Sync main back into develop"]
```

- A release branch starts from `develop`. Its PR targets `main`. After the user approves and merges it, tag the merged `main` commit and sync `main` back to `develop`; then remove the temporary release branch.
- A server release builds a versioned container image, checks migration compatibility, deploys, verifies health and key tenant workflows, and records a rollback path. Database changes must remain compatible with already installed clients during rollout.
- A client release builds, verifies, and deploys both the staff PWA and the separate platform admin PWA (each with its own manifest, service-worker app-shell cache, and HTTPS headers). Environment secrets stay outside the repository and client bundles.
- `/api/v1` remains compatible with the current and previous deployed client minor versions during staggered updates. Breaking changes require an explicit transition and version plan.
- Tag-driven release automation may build artifacts, but publishing or production deployment remains a user decision. Never bypass failed checks to merge or release.

## Quality gates

Before requesting review, run checks relevant to the change:

| Area | Required evidence |
| --- | --- |
| Web / PWA | TypeScript check, lint/format, unit/component tests, production Vite build, manifest & service-worker shell check, responsive mobile/desktop browser smoke test |
| NestJS | Formatting/lint, unit tests, PostgreSQL integration tests including RLS and migrations, production build, and container build |
| Data/security | Two-tenant isolation, location boundaries, permission changes, last-admin protection, audit/timeline atomicity, concurrency, server-clock UTC automatic timestamps and UTC API output, device-local display, appointment instants stored and returned as UTC, UTC-range day lists, and wrong-device-clock handling |
| Infrastructure | Container configuration validation, non-root runtime check, backup and restore test when storage or database operations change |
| Documentation | Markdown links, Mermaid syntax, terminology, and agreement among plan, flows, ERD, and release rules |

CI (`.github/workflows/ci.yml`) runs these gates on PRs to `develop` and `main` and on pushes to them. Pinned tools: Node 26, pnpm 11.20.0 (installed with `npm install --global`; Node 26 has no corepack), Python 3.13 with uv for OCR, Docker Compose v2.

| Gate | Command | CI job |
| --- | --- | --- |
| Formatting | `pnpm format:check` | `checks` |
| License (`AGPL-3.0-or-later` in `LICENSE` and every manifest) | `node scripts/check-license.mjs` | `checks` |
| Lint | `pnpm lint` | `checks` |
| Types | `pnpm typecheck` | `checks` |
| Unit and component tests | `pnpm test` | `checks` |
| API contract drift | `pnpm api:check` (regenerates OpenAPI + client, fails on diff) | `checks` |
| Build | `pnpm build` | `checks` |
| PWA manifest and SW scope | `node scripts/check-pwa.mjs apps/staff/dist / --deny '/^\/admin\//,/^\/api\//'` and `node scripts/check-pwa.mjs apps/admin/dist /admin/ --deny '/^\/api\//'` | `checks` |
| Database integration (Testcontainers) | `pnpm --filter @ge/server test:int` | `integration` |
| OCR service | `cd apps/ocr && uv run pytest` (the real-model test runs with `-m models`) | `integration` |
| Compose stack smoke | `cp .env.example .env && docker compose up -d --build --wait && ./scripts/smoke-stack.sh` | `stack` |
| Database backup and restore | `./scripts/check-backup.sh` (against the running stack; rebuild it first with `docker compose up -d --build` when server or staff code changed; covers `identity.spec.ts`, `front-desk.spec.ts`, `templates.spec.ts`, `operations.spec.ts`, which also covers closure and photos, and `amendments.spec.ts`; the media files live on the `MEDIA_PATH` bind mount and survive `docker compose restart api`) | `stack` |
| Pilot runbook | read `docs/RUNBOOK.md` end to end before a go-live and run its checklist (section 9); its commands come from the compose file and the check scripts | manual |
| Encrypted off-site backup | `./scripts/check-offsite.sh [disabled\|path\|ssh\|all]` (throwaway age key, media tree and sshd container; asserts only ciphertext lands at the destination, a restore with `./scripts/restore-offsite.sh <YYYY-MM-DD> --source <dir> --identity <file> --into <dir>` reproduces the dump and the media tree, a wrong key or host key fails, and retention prunes) | `stack` |
| Backup status file and webhook alerts | `./scripts/check-alerts.sh [status\|alerts\|all]` (asserts `/backup/.status.json` has no paths or secrets and records failures; with a throwaway `nc` receiver asserts one message per state change, a reminder after 24 hours, one recovery message, nothing when the URL is empty, a retry after a failed delivery, and that the URL never reaches the logs) | `stack` |
| Visual parity with `docs/pwa-prototype` | `pnpm --filter @ge/e2e test:visual` (design tokens in `visual.spec.ts`; `parity.spec.ts` signs in once, seeds a visit, checks each screen's prototype landmarks and saves `e2e/visual-output/parity/<screen>-{prototype,app}.png`), then review the screenshot pairs and record the verdict in `docs/PARITY.md` | `stack` (screenshots uploaded as an artifact) |
| End-to-end PWA | `pnpm turbo run build --filter='@ge/e2e^...'` once, then `pnpm --filter @ge/e2e test:e2e` (against the running stack) | `stack` |
| Accessibility (WCAG 2.1 A and AA) | `pnpm --filter @ge/e2e exec playwright test a11y.spec.ts` (axe scan of every staff and admin route, both projects, plus the login pages in TR, EN and ES; fails on serious and critical violations, prints the rest) | `stack` (inside the e2e run) |
| Security behavior | `security.spec.ts` (response headers, cache headers, cookie flags against the stack), `apps/server/test/security/` (refresh rate limit, error bodies, token confusion, cookie flags), `pnpm audit:prod` (high and critical advisories in production dependencies, waivers in `.github/audit-waivers.md`) and `node --test scripts/check-audit.test.mjs` | `stack`, `integration`, `checks` |
| Load | `./scripts/check-load.sh [ci\|full]` against the running stack (ci: 10 users, 30 s; full: 20 users, 5 min); p95 limits read 400 ms, intake write 800 ms, upload 1500 ms, error rate under 1%, no 5xx; summary in `load-output/summary.json`; statistics unit test `pnpm --filter @ge/e2e test:load-stats` | `stack` (ci profile) |

Locally, `docker compose -f compose.yaml -f compose.dev.yaml up --build` runs the hot-reload stack; PWA and CSP behaviour is verified only on the default stack.
