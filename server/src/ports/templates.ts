export type TemplateSelection = {
  token: string;
  tenant: string;
  location: string;
  requestId: string;
};
export type TemplateLabels = { tr: string; en: string; es: string };
export type TemplateDraft = {
  title: TemplateLabels;
  suggestAtKm: number | null;
  items: TemplateLabels[];
};
type Lifecycle = {
  id: string;
  tenantId: string;
  version: string;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date | null;
  updatedBy: string | null;
  deletedAt: Date | null;
  deletedBy: string | null;
};
export type TemplateRecord = Lifecycle & { code: string; status: string };
export type RevisionRecord = Lifecycle & {
  templateId: string;
  revisionNo: number;
  titleTr: string;
  titleEn: string;
  titleEs: string;
  suggestAtKm: number | null;
  status: string;
};
export type TemplateItemRecord = Lifecycle & {
  revisionId: string;
  sortOrder: number;
  labelTr: string;
  labelEn: string;
  labelEs: string;
};
export type RevisionDetail = {
  template: TemplateRecord;
  revision: RevisionRecord;
  items: TemplateItemRecord[];
  publishedAt: string | null;
};
export interface TemplatesPort {
  listDeletedDrafts(
    s: TemplateSelection,
    limit: number,
    offset: number,
  ): Promise<RevisionRecord[]>;
  deletedDraft(s: TemplateSelection, id: string): Promise<RevisionRecord>;
  restoreDraft(
    s: TemplateSelection,
    id: string,
    version: string,
  ): Promise<RevisionRecord>;
  list(
    s: TemplateSelection,
    limit: number,
    offset: number,
  ): Promise<TemplateRecord[]>;
  choices(
    s: TemplateSelection,
    limit: number,
    offset: number,
  ): Promise<RevisionRecord[]>;
  detail(
    s: TemplateSelection,
    id: string,
    published: boolean,
  ): Promise<RevisionDetail>;
  revisions(
    s: TemplateSelection,
    id: string,
    limit: number,
    offset: number,
  ): Promise<RevisionRecord[]>;
  create(
    s: TemplateSelection,
    code: string,
    draft: TemplateDraft,
  ): Promise<{ template: TemplateRecord; revision: RevisionRecord }>;
  createRevision(
    s: TemplateSelection,
    id: string,
    version: string,
    draft: TemplateDraft,
  ): Promise<RevisionRecord>;
  edit(
    s: TemplateSelection,
    id: string,
    version: string,
    draft: TemplateDraft,
  ): Promise<RevisionRecord>;
  transition(
    s: TemplateSelection,
    id: string,
    version: string,
    action: "publish" | "delete",
  ): Promise<RevisionRecord>;
}
