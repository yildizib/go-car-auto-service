import {
  TemplateDraft,
  TemplateSelection,
  TemplatesPort,
} from "../../ports/templates";

export class TemplateFailure extends Error {
  constructor(
    readonly kind: "forbidden" | "not_found" | "conflict",
    message = "",
  ) {
    super(message);
  }
}

export class TemplateService {
  listDeletedDrafts(s: TemplateSelection, limit: number, offset: number) {
    return this.port.listDeletedDrafts(s, limit, offset);
  }
  deletedDraft(s: TemplateSelection, id: string) {
    return this.port.deletedDraft(s, id);
  }
  restoreDraft(s: TemplateSelection, id: string, version: string) {
    return this.port.restoreDraft(s, id, version);
  }
  constructor(private readonly port: TemplatesPort) {}
  async list(s: TemplateSelection, limit: number, offset: number) {
    return { items: await this.port.list(s, limit, offset) };
  }
  async choices(
    s: TemplateSelection,
    limit: number,
    offset: number,
    mileage?: number,
  ) {
    const items = await this.port.choices(s, limit, offset);
    return {
      items: items.map((revision) => ({
        ...revision,
        suggested:
          mileage !== undefined &&
          revision.suggestAtKm !== null &&
          mileage >= revision.suggestAtKm,
      })),
    };
  }
  detail(s: TemplateSelection, id: string, published = false) {
    return this.port.detail(s, id, published);
  }
  async revisions(
    s: TemplateSelection,
    id: string,
    limit: number,
    offset: number,
  ) {
    return { items: await this.port.revisions(s, id, limit, offset) };
  }
  create(s: TemplateSelection, code: string, draft: TemplateDraft) {
    return this.port.create(s, code, draft);
  }
  createRevision(
    s: TemplateSelection,
    id: string,
    version: string,
    draft: TemplateDraft,
  ) {
    return this.port.createRevision(s, id, version, draft);
  }
  edit(
    s: TemplateSelection,
    id: string,
    version: string,
    draft: TemplateDraft,
  ) {
    return this.port.edit(s, id, version, draft);
  }
  transition(
    s: TemplateSelection,
    id: string,
    version: string,
    action: "publish" | "delete",
  ) {
    return this.port.transition(s, id, version, action);
  }
}
