import { EntityManager } from "typeorm";
import { StaffContextService } from "../../../application/staff-context/service";
import {
  TemplateDraft,
  TemplateSelection,
  TemplatesPort,
} from "../../../ports/templates";
import { ScopedDataSource } from "../orm/runtime-sources";
import { withStaffContextRead } from "../staff-context/read";
import { withStaffContextWrite } from "../staff-context/write";
import * as repo from "./template.repository";

export class ScopedTemplates implements TemplatesPort {
  constructor(
    private readonly context: StaffContextService,
    private readonly source: ScopedDataSource<"tenant">,
  ) {}
  private read<T>(
    s: TemplateSelection,
    published: boolean,
    work: (manager: EntityManager) => Promise<T>,
  ) {
    return withStaffContextRead(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.requestId,
      async (manager) => {
        await repo.authorizeTemplateRead(manager, s.location, published);
        return work(manager);
      },
    );
  }
  private write<T>(
    s: TemplateSelection,
    action: string,
    work: (
      manager: EntityManager,
      verifySession: () => Promise<void>,
    ) => Promise<T>,
  ) {
    return withStaffContextWrite(
      this.context,
      this.source,
      s.token,
      s.tenant,
      s.location,
      s.requestId,
      action,
      work,
    );
  }
  listDeletedDrafts(s: TemplateSelection, limit: number, offset: number) {
    return this.read(s, false, (m) =>
      repo.listDeletedDrafts(m, s.tenant, s.location, limit, offset),
    );
  }
  deletedDraft(s: TemplateSelection, id: string) {
    return this.read(s, false, (m) =>
      repo.deletedDraft(m, s.tenant, s.location, id),
    );
  }
  restoreDraft(s: TemplateSelection, id: string, version: string) {
    return this.write(s, "template.restore", (m, verifySession) =>
      repo.restoreDraft(m, s.tenant, s.location, id, version, verifySession),
    );
  }
  list(s: TemplateSelection, limit: number, offset: number) {
    return this.read(s, false, (m) =>
      repo.templateList(m, s.tenant, limit, offset),
    );
  }
  choices(s: TemplateSelection, limit: number, offset: number) {
    return this.read(s, true, (m) =>
      repo.publishedChoices(m, s.tenant, limit, offset),
    );
  }
  detail(s: TemplateSelection, id: string, published: boolean) {
    return this.read(s, published, (m) =>
      repo.revisionDetail(m, s.tenant, id, published),
    );
  }
  revisions(s: TemplateSelection, id: string, limit: number, offset: number) {
    return this.read(s, false, (m) =>
      repo.revisionList(m, s.tenant, id, limit, offset),
    );
  }
  create(s: TemplateSelection, code: string, draft: TemplateDraft) {
    return this.write(s, "template.create", (m) =>
      repo.createTemplate(m, s.tenant, s.location, code, draft),
    );
  }
  createRevision(
    s: TemplateSelection,
    id: string,
    version: string,
    draft: TemplateDraft,
  ) {
    return this.write(s, "template.revision.create", (m) =>
      repo.createRevision(m, s.tenant, s.location, id, version, draft),
    );
  }
  edit(
    s: TemplateSelection,
    id: string,
    version: string,
    draft: TemplateDraft,
  ) {
    return this.write(s, "template.revision.edit", (m) =>
      repo.editRevision(m, s.tenant, s.location, id, version, draft),
    );
  }
  transition(
    s: TemplateSelection,
    id: string,
    version: string,
    action: "publish" | "delete",
  ) {
    return this.write(
      s,
      action === "publish" ? "template.publish" : "template.delete",
      (m) =>
        repo.transitionRevision(m, s.tenant, s.location, id, version, action),
    );
  }
}
