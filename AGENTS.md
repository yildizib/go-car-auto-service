# Agent instructions

This repository currently contains planning documents, not application code. Do not describe planned behavior as implemented behavior.

1. Read [docs/PLAN.md](docs/PLAN.md) and the relevant linked document before changing product behavior, data structures, or delivery rules.
2. Keep detailed documentation in `docs/`. The only root-level prose documents are the short bilingual `README.md` and this `AGENTS.md`. Write detailed documents in English; keep the README in Turkish and English.
3. Update the plan, screen flows, ERD, and workflow document together when a decision changes across them. Do not silently turn an exploratory proposal into an accepted decision.
4. The server application clock creates automatic timestamps in UTC, including `created_at`, `updated_at`, and audit/history instants; clients do not send event times for ordinary actions. APIs return UTC instants and apps display them in the device's local time. Appointments are the only exception: clients send the chosen service-location local date/time, its IANA zone, and UTC offset; server code validates and converts the choice to UTC. Follow `docs/PLAN.md` and `docs/ERD.md` for appointment rules.
5. Follow [docs/WORKFLOW.md](docs/WORKFLOW.md) for branches, QA, and releases. Do not create a branch, commit, push, open a PR, merge, tag, deploy, or publish unless the user has requested that action. The user owns review, merge, and release decisions.
6. Do not access files outside this project without the user's explicit authorization. Do not put secrets, personal machine paths, or usernames in remote artifacts.
7. Before handing over changes, run the checks relevant to the changed files and report what passed and what could not be verified.

The current task is documentation only. Do not add application code as part of it.
