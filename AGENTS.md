# Agent instructions

This repository contains server and Flutter client foundations alongside the V1 planning documents. Product workflows remain incomplete; use `docs/TASKS.md` and verified code/issue evidence to distinguish implemented capabilities from planned behavior.

1. Read [docs/PLAN.md](docs/PLAN.md) and the relevant linked document before changing product behavior, data structures, or delivery rules.
2. Keep detailed documentation in `docs/`. The only root-level prose documents are the short bilingual `README.md` and this `AGENTS.md`. Write detailed documents in English; keep the README in Turkish and English.
3. Update the plan, screen flows, ERD, and workflow document together when a decision changes across them. Do not silently turn an exploratory proposal into an accepted decision.
4. Follow [docs/WORKFLOW.md](docs/WORKFLOW.md) for branches, QA, and releases. Do not create a branch, commit, push, open a PR, merge, tag, deploy, or publish unless the user has requested that action. The user owns review, merge, and release decisions.
5. Do not access files outside this project without the user's explicit authorization. Do not put secrets, personal machine paths, or usernames in remote artifacts.
6. Before handing over changes, run the checks relevant to the changed files and report what passed and what could not be verified.

Add application code only for an explicitly requested implementation issue, following the issue-first workflow in `docs/WORKFLOW.md`.
