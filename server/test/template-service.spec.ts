import { TemplateService } from "../src/application/templates/service";
import { TemplatesPort, TemplateSelection } from "../src/ports/templates";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("template application service", () => {
  const selection: TemplateSelection = {
    token: "token",
    tenant: "1",
    location: "2",
    requestId: "request",
  };
  it("computes mileage suggestions without selecting a revision", async () => {
    const choices = jest.fn().mockResolvedValue([
      { id: "1", version: "1", suggestAtKm: 5000 },
      { id: "2", version: "1", suggestAtKm: null },
      { id: "3", version: "1", suggestAtKm: 7000 },
    ]);
    const service = new TemplateService({
      choices,
    } as unknown as TemplatesPort);
    const result = await service.choices(selection, 25, 0, 5000);
    expect(result.items.map((item) => item.suggested)).toEqual([
      true,
      false,
      false,
    ]);
    expect(choices).toHaveBeenCalledWith(selection, 25, 0);
    expect(
      (await service.choices(selection, 25, 0)).items.every(
        (item) => !item.suggested,
      ),
    ).toBe(true);
  });
  it("passes selection, pagination and version preconditions to the port", async () => {
    const record = { id: "3", version: "4" };
    const port = {
      list: jest.fn().mockResolvedValue([record]),
      choices: jest.fn(),
      detail: jest.fn().mockResolvedValue(record),
      revisions: jest.fn().mockResolvedValue([record]),
      create: jest.fn().mockResolvedValue(record),
      createRevision: jest.fn().mockResolvedValue(record),
      edit: jest.fn().mockResolvedValue(record),
      transition: jest.fn().mockResolvedValue(record),
      listDeletedDrafts: jest.fn().mockResolvedValue([record]),
      deletedDraft: jest.fn().mockResolvedValue(record),
      restoreDraft: jest.fn().mockResolvedValue(record),
    };
    const service = new TemplateService(port);
    await expect(service.listDeletedDrafts(selection, 25, 0)).resolves.toEqual([
      record,
    ]);
    await expect(service.deletedDraft(selection, "3")).resolves.toEqual(record);
    await expect(service.restoreDraft(selection, "3", "4")).resolves.toEqual(
      record,
    );
    expect(port.listDeletedDrafts).toHaveBeenCalledWith(selection, 25, 0);
    expect(port.deletedDraft).toHaveBeenCalledWith(selection, "3");
    expect(port.restoreDraft).toHaveBeenCalledWith(selection, "3", "4");
    const labels = { tr: "Kontrol", en: "Check", es: "Control" };
    const draft = { title: labels, suggestAtKm: null, items: [labels] };

    await expect(service.list(selection, 25, 50)).resolves.toEqual({
      items: [record],
    });
    expect(port.list).toHaveBeenCalledWith(selection, 25, 50);
    await expect(service.detail(selection, "3")).resolves.toEqual(record);
    expect(port.detail).toHaveBeenCalledWith(selection, "3", false);
    await service.detail(selection, "3", true);
    expect(port.detail).toHaveBeenCalledWith(selection, "3", true);
    await expect(service.revisions(selection, "1", 25, 0)).resolves.toEqual({
      items: [record],
    });
    expect(port.revisions).toHaveBeenCalledWith(selection, "1", 25, 0);
    await expect(
      service.create(selection, "maintenance", draft),
    ).resolves.toEqual(record);
    expect(port.create).toHaveBeenCalledWith(selection, "maintenance", draft);
    await service.createRevision(selection, "1", "2", draft);
    expect(port.createRevision).toHaveBeenCalledWith(
      selection,
      "1",
      "2",
      draft,
    );
    await service.edit(selection, "3", "4", draft);
    expect(port.edit).toHaveBeenCalledWith(selection, "3", "4", draft);
    await service.transition(selection, "3", "4", "publish");
    expect(port.transition).toHaveBeenCalledWith(
      selection,
      "3",
      "4",
      "publish",
    );
    await service.transition(selection, "3", "4", "delete");
    expect(port.transition).toHaveBeenCalledWith(selection, "3", "4", "delete");
  });
  it("keeps the HTTP controller and application service independent of persistence", () => {
    for (const path of [
      "../src/adapters/http/templates/controller.ts",
      "../src/application/templates/service.ts",
      "../src/ports/templates.ts",
    ]) {
      const source = readFileSync(join(__dirname, path), "utf8");
      expect(source).not.toMatch(
        /from ["'][^"']*(typeorm|adapters\/persistence|persistence\/)/,
      );
    }
  });
});
