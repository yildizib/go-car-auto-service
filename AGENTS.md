# Agent rules

- Read `docs/PLAN.md` and the relevant flow, ERD, or workflow document before changing behavior.
- Keep detailed documentation in English under `docs/`. The only prose files at the repository root are `README.md` and this file.
- When behavior or a decision changes, update every affected document (plan, flows, ERD, workflow) in the same change.
- Do not access anything outside this project without the user's permission.
- Never put secrets, credentials, or personal machine paths in the repository, client bundles, or any remote artifact. Configuration comes from `.env` (template: `.env.example`).
- Run the relevant checks (`pnpm lint`, `pnpm typecheck`, `pnpm test`, and the integration or stack checks the change touches) before reporting work as done.
- Do not create a branch, commit, push, PR, merge, tag, deploy, or publish unless the user explicitly asks. Review, merge, and release decisions belong to the user.
- Never spawn subagents; work sequentially.
- Run shell commands through `rtk` (for example `rtk git status`, `rtk pnpm test`, `rtk docker compose ps`) to keep command output compact. Use `rtk <subcommand>` where one exists; otherwise wrap the command with `rtk summary`, `rtk err`, or `rtk test` as fits. Run a command without `rtk` only when its raw output is required (for example piping JSON into another tool).
