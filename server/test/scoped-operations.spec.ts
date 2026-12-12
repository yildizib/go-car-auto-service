import { ScopedOperations } from "../src/adapters/persistence/operations/scoped-operations";
import { withStaffContextRead } from "../src/adapters/persistence/staff-context/read";
import { withStaffContextWrite } from "../src/adapters/persistence/staff-context/write";
import { StaffContextService } from "../src/application/staff-context/service";
import { ScopedDataSource } from "../src/adapters/persistence/orm/runtime-sources";
import { AppointmentSelection } from "../src/ports/appointment";

jest.mock("../src/adapters/persistence/staff-context/read", () => ({
  withStaffContextRead: jest.fn(),
}));
jest.mock("../src/adapters/persistence/staff-context/write", () => ({
  withStaffContextWrite: jest.fn(),
}));
jest.mock(
  "../src/adapters/persistence/operations/operation.repository",
  () => ({
    OperationRepository: jest.fn().mockImplementation(() => ({
      list: jest.fn().mockResolvedValue("list"),
      detail: jest.fn().mockResolvedValue("detail"),
      create: jest.fn().mockResolvedValue("create"),
      update: jest.fn().mockResolvedValue("update"),
      updateItem: jest.fn().mockResolvedValue("item"),
    })),
  }),
);

it("routes each operation through the staff transaction with its audit action", async () => {
  const read = jest.mocked(withStaffContextRead);
  const write = jest.mocked(withStaffContextWrite);
  read.mockImplementation(
    async (_c, _s, _t, _tenant, _location, _request, work) => work({} as never),
  );
  write.mockImplementation(
    async (_c, _s, _t, _tenant, _location, _request, _action, work) =>
      work({} as never),
  );
  const scoped = new ScopedOperations(
    {} as StaffContextService,
    {} as ScopedDataSource<"tenant">,
  );
  const selection = {
    token: "token",
    tenant: "1",
    location: "2",
    request: "request",
  } as AppointmentSelection;
  expect(await scoped.list(selection, "3")).toBe("list");
  expect(await scoped.detail(selection, "3", "4")).toBe("detail");
  expect(await scoped.create(selection, "3", "5", {})).toBe("create");
  expect(await scoped.update(selection, "3", "4", "1", {})).toBe("update");
  expect(
    await scoped.updateItem(selection, "3", "4", "1", "6", "1", {
      status: "done",
    }),
  ).toBe("item");
  expect(write.mock.calls.map((call) => call[6])).toEqual([
    "operation.create",
    "operation.update_open",
    "checklist.update",
  ]);
  expect(read).toHaveBeenCalledTimes(2);
});
