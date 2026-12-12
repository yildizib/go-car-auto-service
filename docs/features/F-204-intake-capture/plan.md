# GE-204 — Plate, VIN and odometer capture

Draft for [GitHub issue #28](https://github.com/yildizib/go-car-auto-service/issues/28). The permanent work ID is `GE-204`. Staff performing vehicle intake need to record plate, VIN and odometer values with an auditable source and explicit confirmation. The current scope is defined by [the task ledger](../../TASKS.md#ge-204--deliver-plate-vin-and-odometer-capture) and [screen flows](../../FLOWS.md).

| Criterion | Required outcome | Evidence before CI |
| --- | --- | --- |
| K1 | Mobile camera OCR shows a candidate for plate, VIN or odometer. Staff must explicitly confirm or correct it. Denied camera permission or an unsuccessful read allows manual entry. | Independent Tester: real Android camera and correction/failure scenarios. |
| K2 | Desktop supports manual entry and optional attachment. Validate an invalid odometer and allow absent VIN and supported foreign plates per existing contracts. | Independent Tester: desktop workflow and API boundary checks. |
| K3 | OpenAPI defines the upload/confirmation and `INTAKE_CAPTURE` provenance contract. Only the explicit confirmation persists decision, candidate, confirmed value, actor and source asset where applicable. The source image links to the eventual intake. | Independent Tester: API and PostgreSQL scenarios including no confirmed write before confirmation. |
| K4 | The fixed candidate passes applicable checks in the [quality profile](../../quality-profile.md). | Reviewer and independent Tester verify the candidate; a separate local CI executor records applicable server, client and documentation checks before QA and PR. Real camera acceptance requires device evidence. |

Dependencies: `GE-202` and `GE-207`; reconfirm merge evidence before assignment. Architect review is required before deciding the API contract, persistence boundary or task split.
