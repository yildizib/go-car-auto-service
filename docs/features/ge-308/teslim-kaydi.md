# GE-308 — delivery record

[Issue #39](https://github.com/yildizib/go-car-auto-service/issues/39) | [Plan](plan.md) | [Tasks](tasks.md) | [Historical ledger](../../TASKS-HISTORY.md#ge-308--deliver-replaced-parts-and-operation-media-links)

Delivered through [PR #116](https://github.com/yildizib/go-car-auto-service/pull/116), merged as `aeead14864f77f95cb58a63d2154a9d9e4afb32c`. The fixed head, fetched base, test commands, results and limitations are recorded in [issue #39](https://github.com/yildizib/go-car-auto-service/issues/39).

## Existing contracts

- The schema already has operation parts, a private media asset catalog, and a composite foreign key that restricts an operation link to its own visit. The intake upload adapter already checks its idempotency key, validates image bytes and reconciles storage after uncertain commits.
- Keep part and link mutations on the verified staff transaction. Reuse the visit and operation scope checks and the row versions already present on those records.

## Implementation evidence

- Part rows use the existing numeric, version and soft-delete fields. Operation media uses the existing private upload path and composite scope. No schema migration is needed for this candidate.
- The authenticated integration cases cover part validation, edit conflict, soft deletion, image-only create/replay, cross-visit and cross-tenant denial, private shared content, and a concurrent note removal and last-image void. Android widget and transport tests cover compact/wide part forms and image save, preview, retry and linking.

## Integration checks

- Keep intake media listing and idempotent upload compatible. Reuse private storage, validated image ingestion and the existing commit-outcome handling for operation media.
- Exercise note-only creation through the GE-307 contract, image-only creation that commits its operation and first link together, and failure before that transaction commits. Prevent removing the last usable image while a free operation has no note.
- Serialize operation content changes and attachment voids so concurrent edits cannot each pass using the other contribution. Test wrong-location, foreign-visit, foreign-tenant and closed-visit writes.
- Use existing service and database audit attribution. Verify shared assets through scoped links and exclude voided links without deleting an asset still referenced elsewhere.
- Run Android preview, save/review, part editing and void confirmation in compact and wide layouts. Record which scenarios use a real backend, simulated services, an emulator or a physical device.

Before PR: record full head and fetched base SHAs, independent Reviewer and Tester evidence, applicable local CI executor commands/results, QA evidence assessment and PO acceptance. Failed or missing applicable gates block the PR; revalidate if head or base changes. See [Workflow](../../WORKFLOW.md).
