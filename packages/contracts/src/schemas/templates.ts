import { z } from 'zod';
import { versionSchema } from './front-desk-common.js';

export const TEMPLATE_ERROR_CODES = [
  'template_code_taken',
  'draft_exists',
  'revision_not_draft',
  'revision_incomplete',
  'template_archived',
  'version_conflict',
] as const;
export type TemplateErrorCode = (typeof TEMPLATE_ERROR_CODES)[number];

export const MAX_TEMPLATE_ITEMS = 200;
export const MAX_SUGGEST_AT_KM = 2_000_000;

const text = z.string().trim().max(200);

export const TemplateCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[\p{L}\p{N}_-]+$/u)
  .meta({ id: 'TemplateCode' });

export const TemplateItemInputSchema = z
  .object({ labelTr: text, labelEn: text, labelEs: text })
  .meta({ id: 'TemplateItemInput' });
export type TemplateItemInput = z.infer<typeof TemplateItemInputSchema>;

/** A draft may be incomplete (empty text); publishing checks completeness on the server. */
export const DraftContentSchema = z
  .object({
    titleTr: text,
    titleEn: text,
    titleEs: text,
    suggestAtKm: z.number().int().min(1).max(MAX_SUGGEST_AT_KM).nullable(),
    items: z.array(TemplateItemInputSchema).max(MAX_TEMPLATE_ITEMS),
  })
  .meta({ id: 'DraftContent' });
export type DraftContent = z.infer<typeof DraftContentSchema>;

export const CreateTemplateRequestSchema = z
  .object({ code: TemplateCodeSchema, content: DraftContentSchema })
  .meta({ id: 'CreateTemplateRequest' });
export type CreateTemplateRequest = z.infer<typeof CreateTemplateRequestSchema>;

export const UpdateDraftRequestSchema = z
  .object({ version: versionSchema, content: DraftContentSchema })
  .meta({ id: 'UpdateDraftRequest' });
export type UpdateDraftRequest = z.infer<typeof UpdateDraftRequestSchema>;

export const PublishRequestSchema = z
  .object({ version: versionSchema })
  .meta({ id: 'PublishRequest' });
export type PublishRequest = z.infer<typeof PublishRequestSchema>;

export const ArchiveRequestSchema = z
  .object({ version: versionSchema })
  .meta({ id: 'ArchiveRequest' });
export type ArchiveRequest = z.infer<typeof ArchiveRequestSchema>;

export const ListTemplatesQuerySchema = z
  .object({ status: z.enum(['active', 'archived']).default('active') })
  .meta({ id: 'ListTemplatesQuery' });
export type ListTemplatesQuery = z.infer<typeof ListTemplatesQuerySchema>;

export const TemplateItemViewSchema = z
  .object({
    id: z.uuid(),
    sortOrder: z.number().int(),
    labelTr: z.string(),
    labelEn: z.string(),
    labelEs: z.string(),
  })
  .meta({ id: 'TemplateItemView' });
export type TemplateItemView = z.infer<typeof TemplateItemViewSchema>;

export const TemplateRevisionViewSchema = z
  .object({
    id: z.uuid(),
    revisionNo: z.number().int(),
    titleTr: z.string(),
    titleEn: z.string(),
    titleEs: z.string(),
    suggestAtKm: z.number().int().nullable(),
    publishedAt: z.iso.datetime({ offset: false }).nullable(),
    version: versionSchema,
    items: z.array(TemplateItemViewSchema),
  })
  .meta({ id: 'TemplateRevisionView' });
export type TemplateRevisionView = z.infer<typeof TemplateRevisionViewSchema>;

export const TemplateViewSchema = z
  .object({
    id: z.uuid(),
    code: z.string(),
    status: z.enum(['active', 'archived']),
    version: versionSchema,
    revisions: z.array(TemplateRevisionViewSchema),
  })
  .meta({ id: 'TemplateView' });
export type TemplateView = z.infer<typeof TemplateViewSchema>;

export const LatestPublishedSchema = z
  .object({
    revisionId: z.uuid(),
    revisionNo: z.number().int(),
    titleTr: z.string(),
    titleEn: z.string(),
    titleEs: z.string(),
    suggestAtKm: z.number().int().nullable(),
  })
  .meta({ id: 'LatestPublished' });

export const TemplateListEntrySchema = z
  .object({
    id: z.uuid(),
    code: z.string(),
    status: z.enum(['active', 'archived']),
    version: versionSchema,
    latestPublished: LatestPublishedSchema.nullable(),
    hasDraft: z.boolean(),
  })
  .meta({ id: 'TemplateListEntry' });
export type TemplateListEntry = z.infer<typeof TemplateListEntrySchema>;

export const PublishedTemplateSchema = z
  .object({
    templateId: z.uuid(),
    code: z.string(),
    revisionId: z.uuid(),
    revisionNo: z.number().int(),
    titleTr: z.string(),
    titleEn: z.string(),
    titleEs: z.string(),
    suggestAtKm: z.number().int().nullable(),
    itemCount: z.number().int(),
  })
  .meta({ id: 'PublishedTemplate' });
export type PublishedTemplate = z.infer<typeof PublishedTemplateSchema>;
