# Dependency audit waivers

`pnpm audit:prod` fails the build on any high or critical advisory in production dependencies. An advisory that has no fix, or whose code path the product never reaches, may be waived here. Dev-only advisories are not checked.

One waiver per line, exactly in this form (the review date must be today or later and at most 90 days away; an expired waiver fails the build):

`- <advisory id> | <reason> | review by YYYY-MM-DD`

The id is the GitHub advisory id (`GHSA-...`), the numeric advisory id, or a CVE id as `pnpm audit` prints it.

## Active waivers

None.
