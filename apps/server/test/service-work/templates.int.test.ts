import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { HistoryWriter } from '../../src/front-desk/history/history.writer.js';
import { startTestApp, type TestApp } from '../support/app.js';
import { seedServiceWork, serviceWorkClient, type ServiceWorkTenant } from './helpers.js';

interface RevisionView {
  id: string;
  revisionNo: number;
  titleTr: string;
  titleEn: string;
  titleEs: string;
  suggestAtKm: number | null;
  publishedAt: string | null;
  version: number;
  items: { id: string; sortOrder: number; labelTr: string; labelEn: string; labelEs: string }[];
}
interface TemplateView {
  id: string;
  code: string;
  status: 'active' | 'archived';
  version: number;
  revisions: RevisionView[];
}
interface ListEntry {
  id: string;
  code: string;
  hasDraft: boolean;
  latestPublished: { revisionNo: number } | null;
}

const item = (n: number) => ({
  labelTr: `Madde ${n}`,
  labelEn: `Item ${n}`,
  labelEs: `Elemento ${n}`,
});
const content = (over: Record<string, unknown> = {}) => ({
  titleTr: 'Bakım',
  titleEn: 'Service',
  titleEs: 'Servicio',
  suggestAtKm: 15000,
  items: [item(1), item(2)],
  ...over,
});

describe('service work: templates', () => {
  let t: TestApp;
  let a: ServiceWorkTenant;
  let b: ServiceWorkTenant;
  let api: ReturnType<typeof serviceWorkClient>;
  let admin: string;
  let reception: string;
  let adminB: string;

  const create = (code: string, body: object = content(), token = admin) =>
    api.call('POST', '/templates', token, { code, content: body });
  const read = async (id: string, token = admin) =>
    (await api.call('GET', `/templates/${id}`, token)).json<TemplateView>();
  const publish = (id: string, rev: RevisionView, token = admin) =>
    api.call('POST', `/templates/${id}/revisions/${rev.id}/publish`, token, {
      version: rev.version,
    });
  const history = (templateId: string) =>
    t.seed.query<{ event_code: string }>(
      `select event_code from record_history where subject_type = 'template' and subject_id = $1 order by occurred_at, id`,
      [templateId],
    );

  beforeAll(async () => {
    t = await startTestApp();
    api = serviceWorkClient(t, 71);
    a = await seedServiceWork(t, 'ta');
    b = await seedServiceWork(t, 'tb');
    admin = await api.token(a.admin.loginName);
    reception = await api.token(a.reception.loginName);
    adminB = await api.token(b.admin.loginName);
  });
  afterAll(async () => {
    await t?.stop();
  });

  it('runs the full lifecycle: create, edit, publish, new draft, publish again, discard', async () => {
    const created = await create('LIFE-1');
    expect(created.statusCode).toBe(201);
    const tpl = created.json<TemplateView>();
    expect(tpl.revisions).toHaveLength(1);
    const draft = tpl.revisions[0]!;
    expect(draft).toMatchObject({ revisionNo: 1, publishedAt: null, titleEs: 'Servicio' });
    expect(draft.items.map((i) => i.sortOrder)).toEqual([1, 2]);

    const edited = await api.call('PATCH', `/templates/${tpl.id}/revisions/${draft.id}`, admin, {
      version: draft.version,
      content: content({ titleEn: 'Full service', items: [item(3), item(1), item(2)] }),
    });
    expect(edited.statusCode).toBe(200);
    const editedRev = edited.json<RevisionView>();
    expect(editedRev.titleEn).toBe('Full service');
    expect(editedRev.items.map((i) => i.labelTr)).toEqual(['Madde 3', 'Madde 1', 'Madde 2']);
    expect(editedRev.version).toBe(draft.version + 1);

    expect((await publish(tpl.id, editedRev)).statusCode).toBe(200);
    let view = await read(tpl.id);
    expect(view.revisions[0]!.publishedAt).not.toBeNull();

    const nd = await api.call('POST', `/templates/${tpl.id}/revisions`, admin);
    expect(nd.statusCode).toBe(201);
    const draft2 = nd.json<RevisionView>();
    expect(draft2).toMatchObject({ revisionNo: 2, publishedAt: null });
    expect(draft2.items.map((i) => i.labelTr)).toEqual(['Madde 3', 'Madde 1', 'Madde 2']);
    expect(draft2.items[0]!.id).not.toBe(editedRev.items[0]!.id);

    const second = await api.call('POST', `/templates/${tpl.id}/revisions`, admin);
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({ code: 'draft_exists' });

    let list = (await api.call('GET', '/templates', admin)).json<ListEntry[]>();
    expect(list.find((e) => e.id === tpl.id)).toMatchObject({
      hasDraft: true,
      latestPublished: { revisionNo: 1 },
    });

    expect((await publish(tpl.id, draft2)).statusCode).toBe(200);
    list = (await api.call('GET', '/templates', admin)).json<ListEntry[]>();
    expect(list.find((e) => e.id === tpl.id)).toMatchObject({
      hasDraft: false,
      latestPublished: { revisionNo: 2 },
    });

    const nd3 = (
      await api.call('POST', `/templates/${tpl.id}/revisions`, admin)
    ).json<RevisionView>();
    const del = await api.call('DELETE', `/templates/${tpl.id}/revisions/${nd3.id}`, admin);
    expect(del.statusCode).toBe(204);
    view = await read(tpl.id);
    expect(view.revisions.map((r) => r.revisionNo).sort()).toEqual([1, 2]);

    expect((await history(tpl.id)).map((r) => r.event_code)).toEqual([
      'template.revision.published',
      'template.revision.published',
    ]);
  });

  it('removes a draft-only template when its draft is discarded', async () => {
    const tpl = (await create('DRAFT-ONLY')).json<TemplateView>();
    const del = await api.call(
      'DELETE',
      `/templates/${tpl.id}/revisions/${tpl.revisions[0]!.id}`,
      admin,
    );
    expect(del.statusCode).toBe(204);
    expect((await api.call('GET', `/templates/${tpl.id}`, admin)).statusCode).toBe(404);
    const rows = await t.seed.query('select 1 from checklist_template where id = $1', [tpl.id]);
    expect(rows).toHaveLength(0);
  });

  it('rejects any change to a published revision with revision_not_draft', async () => {
    const tpl = (await create('FROZEN-1')).json<TemplateView>();
    const rev = tpl.revisions[0]!;
    expect((await publish(tpl.id, rev)).statusCode).toBe(200);
    const frozen = (await read(tpl.id)).revisions[0]!;

    const patch = await api.call('PATCH', `/templates/${tpl.id}/revisions/${rev.id}`, admin, {
      version: frozen.version,
      content: content({ titleTr: 'Değişti' }),
    });
    expect(patch.statusCode).toBe(409);
    expect(patch.json()).toMatchObject({ code: 'revision_not_draft' });
    const del = await api.call('DELETE', `/templates/${tpl.id}/revisions/${rev.id}`, admin);
    expect(del.statusCode).toBe(409);
    expect(del.json()).toMatchObject({ code: 'revision_not_draft' });
    const again = await publish(tpl.id, frozen);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: 'revision_not_draft' });
    expect((await read(tpl.id)).revisions[0]!.titleTr).toBe('Bakım');
  });

  it('lets exactly one of two concurrent publishes win', async () => {
    const tpl = (await create('RACE-PUB')).json<TemplateView>();
    const rev = tpl.revisions[0]!;
    const results = await Promise.all([publish(tpl.id, rev), publish(tpl.id, rev)]);
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
    const loser = results.find((r) => r.statusCode === 409)!;
    expect(['revision_not_draft', 'version_conflict']).toContain(
      loser.json<{ code: string }>().code,
    );
    const rows = await t.seed.query(
      'select 1 from template_revision where template_id = $1 and published_at is not null',
      [tpl.id],
    );
    expect(rows).toHaveLength(1);
    expect((await history(tpl.id)).map((r) => r.event_code)).toEqual([
      'template.revision.published',
    ]);
  });

  it('lets exactly one of two draft edits with the same version win', async () => {
    const tpl = (await create('RACE-EDIT')).json<TemplateView>();
    const rev = tpl.revisions[0]!;
    const edit = (title: string) =>
      api.call('PATCH', `/templates/${tpl.id}/revisions/${rev.id}`, admin, {
        version: rev.version,
        content: content({ titleTr: title }),
      });
    const results = await Promise.all([edit('Bir'), edit('İki')]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json()).toMatchObject({
      code: 'version_conflict',
    });
    const after = (await read(tpl.id)).revisions[0]!;
    expect(after.items).toHaveLength(2);
  });

  it('saves an incomplete draft but refuses to publish it', async () => {
    const tpl = (await create('INCOMPLETE')).json<TemplateView>();
    const rev = tpl.revisions[0]!;
    const cases: Record<string, unknown>[] = [
      { titleEs: '' },
      { titleEs: '   ' },
      { items: [] },
      { items: [{ labelTr: 'x', labelEn: 'x', labelEs: '   ' }] },
    ];
    let version = rev.version;
    for (const over of cases) {
      const saved = await api.call('PATCH', `/templates/${tpl.id}/revisions/${rev.id}`, admin, {
        version,
        content: content(over),
      });
      expect(saved.statusCode).toBe(200);
      const current = saved.json<RevisionView>();
      version = current.version;
      const res = await publish(tpl.id, current);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'revision_incomplete' });
    }
    expect((await read(tpl.id)).revisions[0]!.publishedAt).toBeNull();
  });

  it('rejects invalid thresholds and too many items with 400', async () => {
    for (const km of [0, -5, 1.5, 2_000_001]) {
      expect(
        (await create(`KM-${km}`.replace(/[.]/g, '_'), content({ suggestAtKm: km }))).statusCode,
      ).toBe(400);
    }
    const many = Array.from({ length: 201 }, (_, i) => item(i));
    expect((await create('MANY', content({ items: many }))).statusCode).toBe(400);
    expect((await create('OK-NULL-KM', content({ suggestAtKm: null }))).statusCode).toBe(201);
  });

  it('keeps template codes unique per tenant across case and Turkish letters', async () => {
    expect((await create('YAG-BAKIM')).statusCode).toBe(201);
    for (const code of ['yag-bakim', 'Yağ-Bakım', 'YAĞ-BAKIM']) {
      const dup = await create(code);
      expect(dup.statusCode).toBe(409);
      expect(dup.json()).toMatchObject({ code: 'template_code_taken' });
    }
    expect((await create('YAG-BAKIM', content(), adminB)).statusCode).toBe(201);
  });

  it('keeps the code as typed and does not accept a code change', async () => {
    const tpl = (await create('Mixed-Case')).json<TemplateView>();
    expect(tpl.code).toBe('Mixed-Case');
    const rev = tpl.revisions[0]!;
    await api.call('PATCH', `/templates/${tpl.id}/revisions/${rev.id}`, admin, {
      version: rev.version,
      code: 'Other',
      content: content(),
    });
    expect((await read(tpl.id)).code).toBe('Mixed-Case');
  });

  it('archives, hides from the published list, blocks new drafts, and restores', async () => {
    const tpl = (await create('ARCH-1')).json<TemplateView>();
    expect((await publish(tpl.id, tpl.revisions[0]!)).statusCode).toBe(200);
    const listed = async (token = reception) =>
      (await api.call('GET', '/templates/published', token)).json<{ code: string }[]>();
    expect((await listed()).map((p) => p.code)).toContain('ARCH-1');

    const fresh = await read(tpl.id);
    const archived = await api.call('POST', `/templates/${tpl.id}/archive`, admin, {
      version: fresh.version,
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.json<TemplateView>().status).toBe('archived');
    expect((await listed()).map((p) => p.code)).not.toContain('ARCH-1');
    const noDraft = await api.call('POST', `/templates/${tpl.id}/revisions`, admin);
    expect(noDraft.statusCode).toBe(409);
    expect(noDraft.json()).toMatchObject({ code: 'template_archived' });
    const archivedList = (await api.call('GET', '/templates?status=archived', admin)).json<
      ListEntry[]
    >();
    expect(archivedList.map((e) => e.code)).toContain('ARCH-1');
    const activeList = (await api.call('GET', '/templates', admin)).json<ListEntry[]>();
    expect(activeList.map((e) => e.code)).not.toContain('ARCH-1');

    const stale = await api.call('POST', `/templates/${tpl.id}/restore`, admin, {
      version: fresh.version,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ code: 'version_conflict' });
    const restored = await api.call('POST', `/templates/${tpl.id}/restore`, admin, {
      version: archived.json<TemplateView>().version,
    });
    expect(restored.statusCode).toBe(200);
    expect((await listed()).map((p) => p.code)).toContain('ARCH-1');
    expect((await history(tpl.id)).map((r) => r.event_code)).toEqual([
      'template.revision.published',
      'template.archived',
      'template.restored',
    ]);
  });

  it('lists published templates with the latest revision, ordered by code', async () => {
    const x = (await create('ZZ-PUB')).json<TemplateView>();
    const y = (await create('AA-PUB')).json<TemplateView>();
    await publish(x.id, x.revisions[0]!);
    await publish(y.id, y.revisions[0]!);
    const nd = (await api.call('POST', `/templates/${y.id}/revisions`, admin)).json<RevisionView>();
    await api.call('PATCH', `/templates/${y.id}/revisions/${nd.id}`, admin, {
      version: nd.version,
      content: content({ titleEn: 'Second' }),
    });
    const published = (await api.call('GET', '/templates/published', admin)).json<
      { code: string; revisionNo: number; titleEn: string; itemCount: number }[]
    >();
    const codes = published.map((p) => p.code);
    expect(codes).toEqual([...codes].sort((p, q) => p.localeCompare(q)));
    expect(published.find((p) => p.code === 'AA-PUB')).toMatchObject({
      revisionNo: 1,
      titleEn: 'Service',
      itemCount: 2,
    });
  });

  it('enforces permissions: reception reads the published list only; no token is 401', async () => {
    const tpl = (await create('PERM-1')).json<TemplateView>();
    const rev = tpl.revisions[0]!;
    const denied = [
      api.call('GET', '/templates', reception),
      api.call('POST', '/templates', reception, { code: 'NOPE', content: content() }),
      api.call('GET', `/templates/${tpl.id}`, reception),
      api.call('PATCH', `/templates/${tpl.id}/revisions/${rev.id}`, reception, {
        version: 1,
        content: content(),
      }),
      api.call('POST', `/templates/${tpl.id}/revisions`, reception),
      api.call('POST', `/templates/${tpl.id}/revisions/${rev.id}/publish`, reception, {
        version: 1,
      }),
      api.call('DELETE', `/templates/${tpl.id}/revisions/${rev.id}`, reception),
      api.call('POST', `/templates/${tpl.id}/archive`, reception, { version: 1 }),
      api.call('POST', `/templates/${tpl.id}/restore`, reception, { version: 1 }),
    ];
    for (const res of await Promise.all(denied)) expect(res.statusCode).toBe(403);
    expect((await api.call('GET', '/templates/published', reception)).statusCode).toBe(200);
    expect((await api.call('GET', '/templates/published', null)).statusCode).toBe(401);
    expect((await api.call('GET', '/templates', null)).statusCode).toBe(401);
    expect((await read(tpl.id)).revisions[0]!.publishedAt).toBeNull();
  });

  it('rolls everything back when the timeline write fails after the publish', async () => {
    const tpl = (await create('ROLLBACK-1')).json<TemplateView>();
    const rev = tpl.revisions[0]!;
    const auditBefore = await t.seed.query(
      `select 1 from audit_event where subject_type = 'template_revision' and subject_id = $1`,
      [rev.id],
    );
    const writer = t.app.get(HistoryWriter, { strict: false });
    const spy = vi.spyOn(writer, 'record').mockRejectedValueOnce(new Error('boom'));
    const res = await publish(tpl.id, rev);
    spy.mockRestore();
    expect(res.statusCode).toBe(500);
    expect((await read(tpl.id)).revisions[0]!.publishedAt).toBeNull();
    expect(await history(tpl.id)).toHaveLength(0);
    const audit = await t.seed.query(
      `select 1 from audit_event where subject_type = 'template_revision' and subject_id = $1`,
      [rev.id],
    );
    expect(audit).toHaveLength(auditBefore.length);
  });
});
