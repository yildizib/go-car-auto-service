# Slice 4b-2 — Home summary ("Bugünün Özeti"): design

Status: draft for approval (issue #21). Parent spec: [PWA platform design](2026-12-29-pwa-platform-design.md), slice 4. Slice 4b-1 (support sessions) is merged. Slice 4b-3 (off-site backups, PWA and locale audit tests, pilot runbook) follows.

## Intent

The staff home screen is nearly empty. The prototype shows a "Bugünün Özeti": four stat cards, the scheduled appointments and the open visits of the active location. `docs/PARITY.md` recorded this gap as accepted until aggregate data exists. This slice adds that data and the screen.

## Goals

- One endpoint, `GET /api/v1/home/summary`, returns every number and list the home screen needs.
- The home screen shows the cards and both lists, matching the prototype layout (responsive, as the rest of the staff app).
- Every section is gated by the permission key that already guards the same data. A section the caller may not read is absent from the response and from the screen.
- The appointment list offers the existing "Araç Geldi → Kabul" step (opens the intake wizard with the appointment, no new behavior).

## Non-goals

- New write behavior, new permissions or new tables.
- Charts, revenue figures, per-staff statistics or date pickers.
- Caching or push updates (the screen refetches on focus, as other staff queries do).
- Support-session access to the summary (not in the 4b-1 route list).

## Anti-goals

- A summary section visible to someone without the key that guards its source data (the counts would leak).
- Branching on a role name anywhere.
- Counts that disagree with the lists they sit above.

## Constraints

- Authorization by permission key only. The route needs a signed-in staff actor with an active location; it adds no key of its own, each section checks its own.
- Tenant isolation by RLS plus explicit `tenant_id` filters, like the other front-desk services.
- All instants are UTC; the client converts for display.
- The read is not audited (reads of own tenant data by staff are not audited elsewhere; only support reads, audit views and sensitive views are).
- Strings in TR/EN/ES; visual parity with `docs/pwa-prototype`.

## Approaches

1. **Single summary endpoint (chosen).** One request, one transaction, permission-gated sections, counts computed in SQL.
2. **Client composes existing list endpoints.** No new route, but counts need whole pages, and there is no tenant-wide open-visit count route; numbers would be wrong or costly.
3. **One endpoint per section.** Independent loading, but four requests, four loading and error states, for a screen that is read as a whole.

## Design

### Response

```
HomeSummary {
  openVisitsHere?:        { count: int, items: HomeVisit[]  }   // visit.read
  openVisitsTenant?:      { count: int }                         // visit.read
  scheduledAppointments?: { count: int, items: HomeAppointment[] } // appointment.read
  registry?:              { vehicles?: int, customers?: int }    // vehicle.read, customer.read
}
```

- `openVisitsHere`: visits with `status = open` at the actor's active location, newest first, at most 5 items; `count` is the full number.
- `openVisitsTenant`: open visits in all locations of the tenant (the prototype's "Toplam Açık").
- `scheduledAppointments`: appointments with `status = scheduled` at the active location, ordered by `scheduled_at` ascending, at most 5 items; `count` is the full number. Past-due scheduled appointments are included (the front desk still has to close or convert them); no day boundary, so no timezone rule is needed.
- `registry.vehicles` and `registry.customers`: tenant totals; each key is present only with its own permission.
- `HomeVisit` reuses the `VisitView` fields the card needs (`id`, `locationId`, `customerName`, `plate`, `odometerKm`, `openedAt`); `HomeAppointment` reuses `AppointmentView`. Contract schemas live in `packages/contracts/src/schemas/home.ts`; the complaint text is not part of `VisitView` today, so the card shows what the view has and does not add a column.
- An actor with none of the keys receives `{}`; the screen then shows only the quick actions.

### Errors

`401` without a session, `409 location_inactive` when the token has no usable active location (the guard every location-bound route shares). Nothing else is expected.

### Staff PWA

- The home screen keeps the heading and the quick actions and adds the card row and the two lists in the prototype's order.
- Cards and lists render only for the sections present. "Tümü →" links go to the visits and appointments screens. The check-in button links to the intake wizard with the appointment id.
- Loading shows skeleton cards; an error shows the shared retry callout.
- Hook `useGetHomeSummary` comes from the regenerated API client.

## Testing

- Integration (`apps/server/test/front-desk/home-summary.int.test.ts`): counts and lists match seeded data; five-item cap with a full count; only active-location rows in the "here" sections; tenant-wide count spans locations; a closed or canceled visit and a canceled or converted appointment are excluded; each section disappears without its key (matrix of keys); another tenant's rows never count; missing active location is `409`.
- Unit: contract schema accepts partial summaries.
- Staff Vitest: all sections shown; each hidden without its permission; empty states; check-in link; error state.
- E2E: add an appointment and a visit, open the home screen, see the counts and lists.
- `pnpm test:visual` and `docs/PARITY.md`: the home row changes from accepted gap to verified.

## Docs to update in the same change

`docs/FLOWS.md` (home screen and the summary route), `docs/PLAN.md` (4b-2 coverage, remaining 4b-3), `docs/PARITY.md` (home row), `README.md` if it lists routes.

## Left to the builder

Query shape (one query per section is fine); skeleton and empty-state wording in TR/EN/ES following existing strings; exact card styling from the prototype CSS.
