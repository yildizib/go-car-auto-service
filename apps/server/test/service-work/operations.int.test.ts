import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HistoryWriter } from '../../src/front-desk/history/history.writer.js';
import { startTestApp, type TestApp } from '../support/app.js';
import { seedServiceWork, serviceWorkClient, type ServiceWorkTenant } from './helpers.js';

interface Item {
  id: string;
  sortOrder: number;
  labels: { tr: string; en: string; es: string };
  status: 'pending' | 'done' | 'not_applicable';
  reason: string | null;
  version: number;
}
interface Part {
  id: string;
  partName: string;
  quantity: number;
  voidedAt: string | null;
  version: number;
}
interface Operation {
  id: string;
  kind: 'maintenance' | 'free';
  title: string | null;
  titles: { tr: string; en: string; es: string } | null;
  note: string | null;
  voidedAt: string | null;
  version: number;
  items: Item[];
  parts: Part[];
}
interface TemplateView {
  id: string;
  version: number;
  revisions: { id: string; version: number }[];
}
interface Suggestions {
  suggested: { templateCode: string } | null;
  others: { templateCode: string }[];
}

const content = (over: Record<string, unknown> = {}) => ({
  titleTr: 'Bakım',
  titleEn: 'Service',
  titleEs: 'Servicio',
  suggestAtKm: 15000,
  items: [
    { labelTr: 'Yağ', labelEn: 'Oil', labelEs: 'Aceite' },
    { labelTr: 'Fren', labelEn: 'Brakes', labelEs: 'Frenos' },
  ],
  ...over,
});

describe('service work: operations', () => {
  let t: TestApp;
  let a: ServiceWorkTenant;
  let api: ReturnType<typeof serviceWorkClient>;
  let admin: string;
  let tech: string;
  let reception: string;
  let otherSite: string;
  let seq = 0;

  const publishedTemplate = async (over: Record<string, unknown> = {}, code?: string) => {
    const created = await api.call('POST', '/templates', admin, {
      code: code ?? `OP${++seq}`,
      content: content(over),
    });
    expect(created.statusCode).toBe(201);
    const tpl = created.json<TemplateView>();
    const rev = tpl.revisions[0]!;
    const pub = await api.call('POST', `/templates/${tpl.id}/revisions/${rev.id}/publish`, admin, {
      version: rev.version,
    });
    expect(pub.statusCode).toBe(200);
    return { templateId: tpl.id, revisionId: rev.id };
  };
  const openVisit = (odometerKm: number | null = 32000) =>
    t.seed.visit(a.tenantId, a.locationId, { odometerKm });
  const ops = (visitId: string, token = tech) =>
    api.call('GET', `/visits/${visitId}/operations`, token);
  const createMaint = (visitId: string, revisionId: string, token = tech) =>
    api.call('POST', `/visits/${visitId}/operations`, token, {
      kind: 'maintenance',
      templateRevisionId: revisionId,
    });
  const createFree = (visitId: string, token = tech) =>
    api.call('POST', `/visits/${visitId}/operations`, token, {
      kind: 'free',
      title: 'Wheel balance',
      note: 'Rear left',
    });
  const events = (visitId: string) =>
    t.seed.query<{ event_code: string; actor_membership_id: string }>(
      `select event_code, actor_membership_id from record_history where subject_type = 'visit' and subject_id = $1 and event_code like any (array['operation.%','checklist.%','part.%']) order by occurred_at, id`,
      [visitId],
    );
  const auditCount = async (subjectType: string, id: string) =>
    (
      await t.seed.query(`select 1 from audit_event where subject_type = $1 and subject_id = $2`, [
        subjectType,
        id,
      ])
    ).length;

  beforeAll(async () => {
    t = await startTestApp();
    api = serviceWorkClient(t, 72);
    a = await seedServiceWork(t, 'oa');
    admin = await api.token(a.admin.loginName);
    tech = await api.token(a.technician.loginName);
    reception = await api.token(a.reception.loginName);
    otherSite = await api.token(a.otherSite.loginName);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('runs the full lifecycle with timeline events and one audit row per change', async () => {
    const { revisionId } = await publishedTemplate();
    const visitId = await openVisit();

    const created = await createMaint(visitId, revisionId);
    expect(created.statusCode).toBe(201);
    const op = created.json<Operation>();
    expect(op.kind).toBe('maintenance');
    expect(op.titles).toEqual({ tr: 'Bakım', en: 'Service', es: 'Servicio' });
    expect(
      op.items.map((i) => [i.sortOrder, i.status, i.labels.en, i.labels.tr, i.labels.es]),
    ).toEqual([
      [1, 'pending', 'Oil', 'Yağ', 'Aceite'],
      [2, 'pending', 'Brakes', 'Fren', 'Frenos'],
    ]);
    expect(await auditCount('service_operation', op.id)).toBe(1);

    const [first, second] = op.items as [Item, Item];
    const itemUrl = (i: Item) => `/visits/${visitId}/operations/${op.id}/items/${i.id}`;
    const done = await api.call('PATCH', itemUrl(first), tech, {
      version: first.version,
      status: 'done',
    });
    expect(done.statusCode).toBe(200);
    const doneOp = done.json<Operation>();
    expect(doneOp.items[0]!.status).toBe('done');
    const na = await api.call('PATCH', itemUrl(second), tech, {
      version: second.version,
      status: 'not_applicable',
      reason: 'Already replaced',
    });
    expect(na.json<Operation>().items[1]).toMatchObject({
      status: 'not_applicable',
      reason: 'Already replaced',
    });
    const back = await api.call('PATCH', itemUrl(second), tech, {
      version: second.version + 1,
      status: 'pending',
    });
    expect(back.json<Operation>().items[1]).toMatchObject({ status: 'pending', reason: null });

    const free = (await createFree(visitId)).json<Operation>();
    expect(free).toMatchObject({ kind: 'free', title: 'Wheel balance', note: 'Rear left' });
    const patched = await api.call('PATCH', `/visits/${visitId}/operations/${free.id}`, tech, {
      version: free.version,
      note: 'Rear right',
    });
    expect(patched.json<Operation>().note).toBe('Rear right');

    const partRes = await api.call('POST', `/visits/${visitId}/operations/${free.id}/parts`, tech, {
      partName: 'Valve',
      quantity: 0.5,
    });
    expect(partRes.statusCode).toBe(201);
    const part = partRes.json<Operation>().parts[0]!;
    expect(part.quantity).toBe(0.5);
    const voidedPart = await api.call(
      'POST',
      `/visits/${visitId}/operations/${free.id}/parts/${part.id}/void`,
      tech,
      {
        version: part.version,
      },
    );
    expect(voidedPart.statusCode).toBe(200);
    expect(voidedPart.json<Operation>().parts[0]!.voidedAt).not.toBeNull();

    const voided = await api.call('POST', `/visits/${visitId}/operations/${free.id}/void`, tech, {
      version: patched.json<Operation>().version,
    });
    expect(voided.statusCode).toBe(200);
    expect(voided.json<Operation>().voidedAt).not.toBeNull();

    const list = (await ops(visitId)).json<{ operations: Operation[] }>();
    expect(list.operations).toHaveLength(2);

    const timeline = await events(visitId);
    expect(timeline.map((e) => e.event_code)).toEqual([
      'operation.created',
      'checklist.item.updated',
      'checklist.item.updated',
      'checklist.item.updated',
      'operation.created',
      'part.added',
      'part.voided',
      'operation.voided',
    ]);
    expect(new Set(timeline.map((e) => e.actor_membership_id))).toEqual(
      new Set([a.technician.membershipId]),
    );
    expect(await auditCount('operation_checklist_item', first.id)).toBe(2);
    expect(await auditCount('operation_part', part.id)).toBe(2);
    expect(await auditCount('service_operation', free.id)).toBe(3);
  });

  it('keeps copied labels after the template changes or is archived', async () => {
    const { templateId, revisionId } = await publishedTemplate({}, 'COPY1');
    const visitId = await openVisit();
    const op = (await createMaint(visitId, revisionId)).json<Operation>();

    const draft = await api.call('POST', `/templates/${templateId}/revisions`, admin, {
      content: content({
        titleEn: 'Changed',
        items: [{ labelTr: 'x', labelEn: 'x', labelEs: 'x' }],
      }),
    });
    expect(draft.statusCode).toBe(201);
    const view = (await api.call('GET', `/templates/${templateId}`, admin)).json<TemplateView>();
    const newRev = view.revisions.find((r) => r.id !== revisionId)!;
    await api.call('POST', `/templates/${templateId}/revisions/${newRev.id}/publish`, admin, {
      version: newRev.version,
    });
    const current = (await api.call('GET', `/templates/${templateId}`, admin)).json<TemplateView>();
    await api.call('POST', `/templates/${templateId}/archive`, admin, { version: current.version });

    const after = (await ops(visitId))
      .json<{ operations: Operation[] }>()
      .operations.find((o) => o.id === op.id)!;
    expect(after.titles?.en).toBe('Service');
    expect(after.items.map((i) => i.labels.en)).toEqual(['Oil', 'Brakes']);

    const blocked = await createMaint(visitId, revisionId);
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ code: 'template_unavailable' });
  });

  it('rejects an unpublished draft revision and an unknown revision id', async () => {
    const created = await api.call('POST', '/templates', admin, {
      code: 'DRAFT1',
      content: content(),
    });
    const draftRev = created.json<TemplateView>().revisions[0]!;
    const visitId = await openVisit();
    const res = await createMaint(visitId, draftRev.id);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'template_unavailable' });
    const missing = await createMaint(visitId, '00000000-0000-4000-8000-000000000001');
    expect(missing.statusCode).toBe(409);
    expect(missing.json()).toMatchObject({ code: 'template_unavailable' });
  });

  it.each(['closed', 'canceled'] as const)('rejects every write on a %s visit', async (status) => {
    const { revisionId } = await publishedTemplate();
    const visitId = await t.seed.visit(a.tenantId, a.locationId);
    const opId = await t.seed.operation(a.tenantId, visitId, a.technician.membershipId);
    const itemId = await t.seed.checklistItem(a.tenantId, opId, a.technician.membershipId);
    const partId = await t.seed.part(a.tenantId, opId, a.technician.membershipId);
    await t.seed.query(
      `update service_visit set status = $2::visit_status,
         closed_at = case when $2 = 'closed' then now() end,
         result_summary = case when $2 = 'closed' then 'done' end,
         cancellation_reason = case when $2 = 'canceled' then 'no show' end
       where id = $1`,
      [visitId, status],
    );
    const base = `/visits/${visitId}/operations`;
    const calls = [
      api.call('POST', base, tech, { kind: 'free', title: 'T', note: 'N' }),
      createMaint(visitId, revisionId),
      api.call('PATCH', `${base}/${opId}`, tech, { version: 1, note: 'x' }),
      api.call('POST', `${base}/${opId}/void`, tech, { version: 1 }),
      api.call('PATCH', `${base}/${opId}/items/${itemId}`, tech, { version: 1, status: 'done' }),
      api.call('POST', `${base}/${opId}/parts`, tech, { partName: 'P', quantity: 1 }),
      api.call('POST', `${base}/${opId}/parts/${partId}/void`, tech, { version: 1 }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'visit_not_open' });
    }
    expect((await ops(visitId)).statusCode).toBe(200);
  });

  it('validates request bodies and path ownership', async () => {
    const { revisionId } = await publishedTemplate();
    const visitId = await openVisit();
    const base = `/visits/${visitId}/operations`;
    expect((await api.call('POST', base, tech, { kind: 'free', title: 'T' })).statusCode).toBe(400);
    expect(
      (
        await api.call('POST', base, tech, {
          kind: 'maintenance',
          templateRevisionId: revisionId,
          title: 'x',
        })
      ).statusCode,
    ).toBe(400);
    const op = (await createMaint(visitId, revisionId)).json<Operation>();
    const item = op.items[0]!;
    expect(
      (
        await api.call('PATCH', `${base}/${op.id}/items/${item.id}`, tech, {
          version: item.version,
          status: 'not_applicable',
        })
      ).statusCode,
    ).toBe(400);
    const other = (await createFree(visitId)).json<Operation>();
    expect(
      (
        await api.call('PATCH', `${base}/${other.id}/items/${item.id}`, tech, {
          version: 1,
          status: 'done',
        })
      ).statusCode,
    ).toBe(404);
    const titleOnMaint = await api.call('PATCH', `${base}/${op.id}`, tech, {
      version: op.version,
      title: 'New',
    });
    expect(titleOnMaint.statusCode).toBe(400);
    expect(titleOnMaint.json()).toMatchObject({ code: 'invalid_kind_fields' });
    for (const quantity of [0, -1, 1.234, 100001]) {
      const res = await api.call('POST', `${base}/${other.id}/parts`, tech, {
        partName: 'P',
        quantity,
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('lets exactly one of two concurrent item updates or part voids win', async () => {
    const { revisionId } = await publishedTemplate();
    const visitId = await openVisit();
    const op = (await createMaint(visitId, revisionId)).json<Operation>();
    const item = op.items[0]!;
    const url = `/visits/${visitId}/operations/${op.id}/items/${item.id}`;
    const results = await Promise.all([
      api.call('PATCH', url, tech, { version: item.version, status: 'done' }),
      api.call('PATCH', url, tech, { version: item.version, status: 'done' }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json()).toMatchObject({
      code: 'version_conflict',
    });

    const free = (await createFree(visitId)).json<Operation>();
    const part = (
      await api.call('POST', `/visits/${visitId}/operations/${free.id}/parts`, tech, {
        partName: 'P',
        quantity: 2,
      })
    ).json<Operation>().parts[0]!;
    const purl = `/visits/${visitId}/operations/${free.id}/parts/${part.id}/void`;
    const voids = await Promise.all([
      api.call('POST', purl, tech, { version: part.version }),
      api.call('POST', purl, tech, { version: part.version }),
    ]);
    expect(voids.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const timeline = await events(visitId);
    expect(timeline.filter((e) => e.event_code === 'checklist.item.updated')).toHaveLength(1);
    expect(timeline.filter((e) => e.event_code === 'part.voided')).toHaveLength(1);
  });

  it('refuses item updates and parts on a voided operation', async () => {
    const { revisionId } = await publishedTemplate();
    const visitId = await openVisit();
    const op = (await createMaint(visitId, revisionId)).json<Operation>();
    const base = `/visits/${visitId}/operations/${op.id}`;
    const voided = await api.call('POST', `${base}/void`, tech, { version: op.version });
    expect(voided.statusCode).toBe(200);
    const item = op.items[0]!;
    for (const res of [
      await api.call('PATCH', `${base}/items/${item.id}`, tech, {
        version: item.version,
        status: 'done',
      }),
      await api.call('POST', `${base}/parts`, tech, { partName: 'P', quantity: 1 }),
      await api.call('PATCH', base, tech, { version: voided.json<Operation>().version, note: 'x' }),
      await api.call('POST', `${base}/void`, tech, { version: voided.json<Operation>().version }),
    ]) {
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'operation_voided' });
    }
  });

  it('refuses writes from another location but allows reads', async () => {
    const { revisionId } = await publishedTemplate();
    const visitId = await openVisit();
    const op = (await createFree(visitId)).json<Operation>();
    const res = await createMaint(visitId, revisionId, otherSite);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'wrong_location' });
    const patch = await api.call('PATCH', `/visits/${visitId}/operations/${op.id}`, otherSite, {
      version: op.version,
      note: 'x',
    });
    expect(patch.statusCode).toBe(403);
    expect((await ops(visitId, otherSite)).statusCode).toBe(200);
    expect(
      (await api.call('GET', `/visits/${visitId}/template-suggestions`, otherSite)).statusCode,
    ).toBe(200);
  });

  it('enforces the permission of each route', async () => {
    const { revisionId } = await publishedTemplate();
    const visitId = await openVisit();
    const op = (await createMaint(visitId, revisionId)).json<Operation>();
    const item = op.items[0]!;
    const base = `/visits/${visitId}/operations`;
    const body = { partName: 'P', quantity: 1 };
    const creatorUser = await t.seed.user('oa-creator', 'correct-horse-1');
    const creatorId = await t.seed.membership(a.tenantId, creatorUser, 'creator', {
      locationIds: [a.locationId],
    });
    await t.seed.role(a.tenantId, creatorId, 'creator role', ['visit.read', 'operation.create']);
    const creator = await api.token('oa-creator');
    const cases: [string, Promise<{ statusCode: number; json: () => unknown }>][] = [
      ['operation.create', createFree(visitId, reception)],
      ['checklist.apply', createMaint(visitId, revisionId, creator)],
      [
        'operation.update_open',
        api.call('PATCH', `${base}/${op.id}`, reception, { version: 1, note: 'x' }),
      ],
      ['operation.void_open', api.call('POST', `${base}/${op.id}/void`, reception, { version: 1 })],
      [
        'checklist.update',
        api.call('PATCH', `${base}/${op.id}/items/${item.id}`, reception, {
          version: 1,
          status: 'done',
        }),
      ],
      ['operation.update_open', api.call('POST', `${base}/${op.id}/parts`, reception, body)],
    ];
    for (const [key, pending] of cases) {
      const res = await pending;
      expect(res.statusCode, key).toBe(403);
      expect(JSON.stringify(res.json()), key).toContain(key);
    }
    expect((await ops(visitId, reception)).statusCode).toBe(200);
    expect(
      (await api.call('GET', `/visits/${visitId}/template-suggestions`, reception)).statusCode,
    ).toBe(200);
    expect((await api.call('GET', `/visits/${visitId}/operations`, null)).statusCode).toBe(401);
  });

  it('rolls back the operation when the timeline write fails', async () => {
    const visitId = await openVisit();
    const writer = t.app.get(HistoryWriter, { strict: false });
    const spy = vi.spyOn(writer, 'record').mockRejectedValueOnce(new Error('boom'));
    const res = await createFree(visitId);
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    expect((await ops(visitId)).json<{ operations: Operation[] }>().operations).toHaveLength(0);
    expect(await events(visitId)).toHaveLength(0);
    const audit = await t.seed.query(
      `select 1 from audit_event where subject_type = 'service_operation' and after_data->>'visit_id' = $1`,
      [visitId],
    );
    expect(audit).toHaveLength(0);
  });

  it('suggests the nearest threshold at or below the odometer reading', async () => {
    const low = await publishedTemplate({ suggestAtKm: 15000 }, 'SUGLOW');
    await publishedTemplate({ suggestAtKm: 30000 }, 'SUGHIGH');
    await publishedTemplate({ suggestAtKm: null }, 'SUGNONE');
    const archived = await publishedTemplate({ suggestAtKm: 31000 }, 'SUGARCH');
    const view = (
      await api.call('GET', `/templates/${archived.templateId}`, admin)
    ).json<TemplateView>();
    await api.call('POST', `/templates/${archived.templateId}/archive`, admin, {
      version: view.version,
    });
    await api.call('POST', '/templates', admin, {
      code: 'SUGDRAFT',
      content: content({ suggestAtKm: 32000 }),
    });

    const visitId = await openVisit(32000);
    const res = await api.call('GET', `/visits/${visitId}/template-suggestions`, reception);
    expect(res.statusCode).toBe(200);
    const body = res.json<Suggestions>();
    expect(body.suggested?.templateCode).toBe('SUGHIGH');
    const codes = body.others.map((o) => o.templateCode);
    expect(codes).toContain('SUGLOW');
    expect(codes).toContain('SUGNONE');
    expect(codes).not.toContain('SUGARCH');
    expect(codes).not.toContain('SUGDRAFT');
    expect(low.revisionId).toBeTruthy();

    const noReading = await t.seed.visit(a.tenantId, a.locationId, { odometerKm: null });
    const none = (
      await api.call('GET', `/visits/${noReading}/template-suggestions`, reception)
    ).json<Suggestions>();
    expect(none.suggested).toBeNull();
    expect(none.others.map((o) => o.templateCode)).toContain('SUGHIGH');
  });
});
