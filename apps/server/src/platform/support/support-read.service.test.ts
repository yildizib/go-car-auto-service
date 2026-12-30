import { describe, expect, it } from 'vitest';
import { syntheticActor } from './support-read.service.js';

describe('syntheticActor', () => {
  it('carries the tenant and no permissions or location', () => {
    const actor = syntheticActor('tenant-1', 'admin-1', 'session-1');
    expect(actor.tenantId).toBe('tenant-1');
    expect(actor.userId).toBe('admin-1');
    expect(actor.sessionId).toBe('session-1');
    expect(actor.permissions.size).toBe(0);
    expect(actor.activeLocationId).toBeNull();
  });
});
