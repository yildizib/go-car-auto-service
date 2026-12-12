# GE-308 — delivery tasks

Issue-declared dependencies: GE-207, GE-306, GE-307. All rows remain pending; coordinate shared files and contracts before parallel implementation.

| ID | Scope and observable acceptance | Depends on | Status |
| --- | --- | --- | --- |
| T1 | Implement `OPERATION_PART` and operation `VISIT_MEDIA` links with same-visit constraints, name, positive quantity, optional code, private preview, and no inventory/price/invoice effect. | GE-207, GE-306, GE-307 | Pending |
| T2 | Define part create/update/remove and operation media upload/link/void operations in OpenAPI under work/media permissions; represent removal as audited soft deletion. | GE-207, GE-306, GE-307 | Pending |
| T3 | Complete the free-operation note-or-image invariant and build image preview/progress, part form, operation attachments, void confirmation, and recoverable failure states. | GE-207, GE-306, GE-307 | Pending |
| T4 | Test image-only free operation, invalid quantity, cross-visit/cross-tenant asset link, shared-file retrieval, closed-visit denial, and deleted-link exclusion. | GE-207, GE-306, GE-307 | Pending |

Validation and delivery evidence belong in [delivery record](teslim-kaydi.md); follow the current [quality profile](../../quality-profile.md).
