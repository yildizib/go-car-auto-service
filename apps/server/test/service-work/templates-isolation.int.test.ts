import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from '../support/app.js';
import { platformSignIn } from '../platform/helpers.js';
import { seedServiceWork, serviceWorkClient, type ServiceWorkTenant } from './helpers.js';

interface RevisionView {
  id: string;
  version: number;
}
interface TemplateView {
  id: string;
  code: string;
  version: number;
  revisions: RevisionView[];
}

const content = {
  titleTr: 'Bakım',
  titleEn: 'Service',
  titleEs: 'Servicio',
  suggestAtKm: 10000,
  items: [{ labelTr: 'Yağ', labelEn: 'Oil', labelEs: 'Aceite' }],
};

describe('service work: template tenant isolation', () => {
  let t: TestApp;
  let a: ServiceWorkTenant;
  let b: ServiceWorkTenant;
  let api: ReturnType<typeof serviceWorkClient>;
  let adminA: string;
  let adminB: string;
  let receptionA: string;
  let platform: string;
  let tplB: TemplateView;
  let draftB: TemplateView;

  const snapshot = (tenantId: string) =>
    t.seed.query(
      `select r.id, r.version, r.published_at, r.title_tr,
              (select count(*)::int from template_item i where i.revision_id = r.id) as items,
              c.status, c.version as template_version
         from template_revision r join checklist_template c on c.id = r.template_id
        where r.tenant_id = $1 order by r.id`,
      [tenantId],
    );

  beforeAll(async () => {
    t = await startTestApp();
    api = serviceWorkClient(t, 72);
    a = await seedServiceWork(t, 'ia');
    b = await seedServiceWork(t, 'ib');
    adminA = await api.token(a.admin.loginName);
    receptionA = await api.token(a.reception.loginName);
    adminB = await api.token(b.admin.loginName);
    platform = (await platformSignIn(t, 'iso-root', '10.72.9.1')).token;

    const mk = async (code: string, publish: boolean) => {
      const tpl = (
        await api.call('POST', '/templates', adminB, { code, content })
      ).json<TemplateView>();
      if (publish) {
        const rev = tpl.revisions[0]!;
        const res = await api.call(
          'POST',
          `/templates/${tpl.id}/revisions/${rev.id}/publish`,
          adminB,
          { version: rev.version },
        );
        expect(res.statusCode).toBe(200);
      }
      return (await api.call('GET', `/templates/${tpl.id}`, adminB)).json<TemplateView>();
    };
    tplB = await mk('SHARED', true);
    draftB = await mk('B-DRAFT', false);
    expect(
      (await api.call('POST', '/templates', adminA, { code: 'SHARED', content })).statusCode,
    ).toBe(201);
  }, 120_000);
  afterAll(async () => {
    await t?.stop();
  });

  it("answers 404 for every route that targets another tenant's template or revision", async () => {
    const rev = tplB.revisions[0]!;
    const draft = draftB.revisions[0]!;
    const attempts = await Promise.all([
      api.call('GET', `/templates/${tplB.id}`, adminA),
      api.call('PATCH', `/templates/${draftB.id}/revisions/${draft.id}`, adminA, {
        version: draft.version,
        content: { ...content, titleTr: 'Hacked' },
      }),
      api.call('POST', `/templates/${tplB.id}/revisions`, adminA),
      api.call('POST', `/templates/${draftB.id}/revisions/${draft.id}/publish`, adminA, {
        version: draft.version,
      }),
      api.call('DELETE', `/templates/${draftB.id}/revisions/${draft.id}`, adminA),
      api.call('POST', `/templates/${tplB.id}/archive`, adminA, { version: tplB.version }),
      api.call('POST', `/templates/${tplB.id}/restore`, adminA, { version: tplB.version }),
      api.call('PATCH', `/templates/${tplB.id}/revisions/${rev.id}`, adminA, {
        version: rev.version,
        content,
      }),
    ]);
    for (const res of attempts) expect(res.statusCode).toBe(404);
  });

  it('never lists or shows the other tenant rows, and leaves them unchanged', async () => {
    const before = await snapshot(b.tenantId);
    const active = (await api.call('GET', '/templates', adminA)).json<{ id: string }[]>();
    const archived = (await api.call('GET', '/templates?status=archived', adminA)).json<
      { id: string }[]
    >();
    const published = (await api.call('GET', '/templates/published', adminA)).json<
      { templateId: string }[]
    >();
    const viaReception = (await api.call('GET', '/templates/published', receptionA)).json<
      { templateId: string }[]
    >();
    const foreign = new Set([tplB.id, draftB.id]);
    for (const list of [
      active.map((e) => e.id),
      archived.map((e) => e.id),
      published.map((e) => e.templateId),
      viaReception.map((e) => e.templateId),
    ]) {
      expect(list.some((id) => foreign.has(id))).toBe(false);
    }
    expect(await snapshot(b.tenantId)).toEqual(before);
  });

  it('lets two tenants use the same code, each seeing only its own', async () => {
    const own = (await api.call('GET', '/templates', adminA)).json<
      { code: string; id: string }[]
    >();
    const theirs = (await api.call('GET', '/templates', adminB)).json<
      { code: string; id: string }[]
    >();
    expect(own.filter((e) => e.code === 'SHARED')).toHaveLength(1);
    expect(theirs.filter((e) => e.code === 'SHARED')).toHaveLength(1);
    expect(own.find((e) => e.code === 'SHARED')!.id).not.toBe(tplB.id);
  });

  it('rejects a platform token on every /templates route', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const calls = await Promise.all([
      api.call('GET', '/templates', platform),
      api.call('POST', '/templates', platform, { code: 'PLAT', content }),
      api.call('GET', '/templates/published', platform),
      api.call('GET', `/templates/${id}`, platform),
      api.call('PATCH', `/templates/${id}/revisions/${id}`, platform, { version: 1, content }),
      api.call('POST', `/templates/${id}/revisions`, platform),
      api.call('POST', `/templates/${id}/revisions/${id}/publish`, platform, { version: 1 }),
      api.call('DELETE', `/templates/${id}/revisions/${id}`, platform),
      api.call('POST', `/templates/${id}/archive`, platform, { version: 1 }),
      api.call('POST', `/templates/${id}/restore`, platform, { version: 1 }),
    ]);
    for (const res of calls) expect(res.statusCode).toBe(401);
  });
});
