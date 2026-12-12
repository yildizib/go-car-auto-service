# GE-210 — delivery tasks

Issue-declared dependencies: GE-202, GE-206, GE-303. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Query current and prior vehicle-customer links, visits at actual locations, operations, and permission-filtered audit timeline without a second history table. | GE-202, GE-206, GE-303 | Pending |
| T2 | Define customer/vehicle/visit history read operations and filters in OpenAPI; limit sensitive audit fields by viewer permission. | GE-202, GE-206, GE-303 | Pending |
| T3 | Build customer card, vehicle association history, location-labeled visit history, and operation/timeline drill-down. | GE-202, GE-206, GE-303 | Pending |
| T4 | Test person/company journeys, cross-location read, deleted master references, actor names, and no cross-tenant leakage. | GE-202, GE-206, GE-303 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).
