import { describe, expect, it } from 'vitest';
import { routeTable } from '../../../test/support/route-table.js';

/** Routes that check "any of" several permissions inside the handler (the guard only supports "all of"). */
const ANY_OF_IN_HANDLER = ['TemplatesController.listPublished', 'HomeController.summary'];

describe('route authorization coverage', () => {
  it('every route declares how it is authorized', async () => {
    const routes = await routeTable();
    const undeclared = routes
      .filter(
        (r) =>
          r.permissions.length === 0 &&
          !r.isPublic &&
          !r.isPlatform &&
          !r.withoutTenant &&
          !ANY_OF_IN_HANDLER.includes(`${r.controller}.${r.handler}`),
      )
      .map((r) => `${r.controller}.${r.handler}`);
    expect(routes.length).toBeGreaterThan(40);
    expect(undeclared).toEqual([]);
  });
});
