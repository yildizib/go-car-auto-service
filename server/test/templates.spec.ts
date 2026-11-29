import { TemplateFailure } from "../src/application/templates/service";
import { EntityManager } from "typeorm";
import {
  authorizeTemplateRead,
  authorizeTemplateWrite,
  transitionRevision,
} from "../src/adapters/persistence/templates/template.repository";
import {
  lockTenantAdministration,
  permissionAllowed,
  permissionWriteContext,
} from "../src/adapters/persistence/permissions/orm-permission-security";

jest.mock(
  "../src/adapters/persistence/permissions/orm-permission-security",
  () => ({
    lockTenantAdministration: jest.fn(),
    permissionAllowed: jest.fn(),
    permissionWriteContext: jest.fn(),
  }),
);
jest.mock("../src/adapters/persistence/orm/tenant-scope", () => ({
  getVerifiedRepository: (manager: EntityManager, entity: unknown) =>
    manager.getRepository(entity as never),
}));

describe("maintenance template transaction rules", () => {
  const lock = jest.mocked(lockTenantAdministration);
  const allowed = jest.mocked(permissionAllowed);
  const context = jest.mocked(permissionWriteContext);
  const manager = {} as EntityManager;

  beforeEach(() => {
    jest.clearAllMocks();
    lock.mockResolvedValue(undefined);
    allowed.mockResolvedValue(true);
    context.mockResolvedValue({
      tenant: "1",
      actor: "7",
      eventTime: new Date("2026-01-01T00:00:00Z"),
      action: "template.publish",
    });
  });

  it("serializes permission changes before authorizing writes", async () => {
    await authorizeTemplateWrite(manager, "1", "2");
    expect(lock).toHaveBeenCalledWith(manager, "1");
    expect(allowed).toHaveBeenCalledWith(manager, "template.manage", "2");
    expect(lock.mock.invocationCallOrder[0]).toBeLessThan(
      allowed.mock.invocationCallOrder[0],
    );
  });

  it("denies unauthorized writes and applies checklist permission to choices", async () => {
    allowed.mockResolvedValue(false);
    await expect(
      authorizeTemplateWrite(manager, "1", "2"),
    ).rejects.toMatchObject({ kind: "forbidden" });
    await expect(
      authorizeTemplateRead(manager, "2", true),
    ).rejects.toMatchObject({ kind: "forbidden" });
    expect(allowed).toHaveBeenLastCalledWith(manager, "checklist.apply", "2");
  });

  function transaction(status: string, version: string, count = 1) {
    const revision = {
      id: "3",
      status,
      version,
      updatedAt: null,
      updatedBy: null,
    };
    const query = {
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(revision),
    };
    const repository = {
      createQueryBuilder: jest.fn().mockReturnValue(query),
      countBy: jest.fn().mockResolvedValue(count),
      save: jest.fn(async (value) => value),
    };
    return {
      manager: {
        getRepository: jest.fn().mockReturnValue(repository),
      } as unknown as EntityManager,
      revision,
      repository,
    };
  }

  it("rejects stale and published revisions before modification", async () => {
    const stale = transaction("draft", "2");
    await expect(
      transitionRevision(stale.manager, "1", "2", "3", "1", "publish"),
    ).rejects.toBeInstanceOf(TemplateFailure);
    expect(stale.repository.save).not.toHaveBeenCalled();
    const published = transaction("published", "2");
    await expect(
      transitionRevision(published.manager, "1", "2", "3", "2", "delete"),
    ).rejects.toBeInstanceOf(TemplateFailure);
    expect(published.repository.save).not.toHaveBeenCalled();
  });

  it("requires items and derives publication metadata from the transaction", async () => {
    const empty = transaction("draft", "1", 0);
    await expect(
      transitionRevision(empty.manager, "1", "2", "3", "1", "publish"),
    ).rejects.toBeInstanceOf(TemplateFailure);
    const ready = transaction("draft", "1");
    await transitionRevision(ready.manager, "1", "2", "3", "1", "publish");
    expect(ready.revision).toMatchObject({
      status: "published",
      version: "2",
      updatedBy: "7",
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    });
  });

  it("soft-deletes only an eligible draft using the transaction actor and time", async () => {
    const draft = transaction("draft", "12");
    await transitionRevision(draft.manager, "1", "2", "3", "12", "delete");
    expect(draft.revision).toMatchObject({
      status: "draft",
      version: "13",
      deletedBy: "7",
      deletedAt: new Date("2026-01-01T00:00:00Z"),
    });
  });
});
