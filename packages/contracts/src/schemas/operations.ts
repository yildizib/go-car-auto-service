import { z } from 'zod';
import { versionSchema } from './front-desk-common.js';

export const OPERATION_ERROR_CODES = [
  'visit_not_open',
  'wrong_location',
  'operation_voided',
  'template_unavailable',
  'invalid_kind_fields',
  'version_conflict',
] as const;
export type OperationErrorCode = (typeof OPERATION_ERROR_CODES)[number];

export const MAX_NOTE_LENGTH = 4000;
export const MAX_TITLE_LENGTH = 200;
export const MAX_REASON_LENGTH = 500;
export const MAX_PART_QUANTITY = 100_000;

const trimmed = (max: number) => z.string().trim().min(1).max(max);

const FreeOperationSchema = z
  .object({
    kind: z.literal('free'),
    title: trimmed(MAX_TITLE_LENGTH),
    note: trimmed(MAX_NOTE_LENGTH),
  })
  .strict();

const MaintenanceOperationSchema = z
  .object({
    kind: z.literal('maintenance'),
    templateRevisionId: z.uuid(),
    note: trimmed(MAX_NOTE_LENGTH).optional(),
  })
  .strict();

export const CreateOperationRequestSchema = z
  .discriminatedUnion('kind', [MaintenanceOperationSchema, FreeOperationSchema])
  .meta({ id: 'CreateOperationRequest' });
export type CreateOperationRequest = z.infer<typeof CreateOperationRequestSchema>;

/** A free operation keeps a non-empty title and note; a maintenance one may only change its note. */
export const UpdateOperationRequestSchema = z
  .object({
    version: versionSchema,
    title: trimmed(MAX_TITLE_LENGTH).optional(),
    note: trimmed(MAX_NOTE_LENGTH).optional(),
  })
  .strict()
  .refine((v) => v.title !== undefined || v.note !== undefined, { message: 'nothing to update' })
  .meta({ id: 'UpdateOperationRequest' });
export type UpdateOperationRequest = z.infer<typeof UpdateOperationRequestSchema>;

export const VoidRequestSchema = z.object({ version: versionSchema }).meta({ id: 'VoidRequest' });
export type VoidRequest = z.infer<typeof VoidRequestSchema>;

export const ChecklistItemStatusSchema = z
  .enum(['pending', 'done', 'not_applicable'])
  .meta({ id: 'ChecklistItemStatus' });
export type ChecklistItemStatus = z.infer<typeof ChecklistItemStatusSchema>;

export const UpdateChecklistItemRequestSchema = z
  .object({
    version: versionSchema,
    status: ChecklistItemStatusSchema,
    reason: trimmed(MAX_REASON_LENGTH).optional(),
  })
  .refine((v) => (v.status === 'not_applicable') === (v.reason !== undefined), {
    message: 'a reason is required for not_applicable and forbidden otherwise',
    path: ['reason'],
  })
  .meta({ id: 'UpdateChecklistItemRequest' });
export type UpdateChecklistItemRequest = z.infer<typeof UpdateChecklistItemRequestSchema>;

export const AddPartRequestSchema = z
  .object({
    partName: trimmed(200),
    partCode: trimmed(100).optional(),
    quantity: z
      .number()
      .positive()
      .max(MAX_PART_QUANTITY)
      .refine((q) => Math.abs(q * 100 - Math.round(q * 100)) < 1e-6, {
        message: 'at most two decimals',
      }),
  })
  .meta({ id: 'AddPartRequest' });
export type AddPartRequest = z.infer<typeof AddPartRequestSchema>;

const Titles = z.object({ tr: z.string(), en: z.string(), es: z.string() });

export const ChecklistItemViewSchema = z
  .object({
    id: z.uuid(),
    sortOrder: z.number().int(),
    labels: Titles,
    status: ChecklistItemStatusSchema,
    reason: z.string().nullable(),
    updatedBy: z.string(),
    updatedAt: z.iso.datetime(),
    version: z.number().int(),
  })
  .meta({ id: 'ChecklistItemView' });
export type ChecklistItemView = z.infer<typeof ChecklistItemViewSchema>;

export const PartViewSchema = z
  .object({
    id: z.uuid(),
    partName: z.string(),
    partCode: z.string().nullable(),
    quantity: z.number(),
    addedBy: z.string(),
    createdAt: z.iso.datetime(),
    voidedAt: z.iso.datetime().nullable(),
    version: z.number().int(),
  })
  .meta({ id: 'PartView' });
export type PartView = z.infer<typeof PartViewSchema>;

export const OperationViewSchema = z
  .object({
    id: z.uuid(),
    visitId: z.uuid(),
    kind: z.enum(['maintenance', 'free']),
    templateRevisionId: z.uuid().nullable(),
    title: z.string().nullable(),
    titles: Titles.nullable(),
    note: z.string().nullable(),
    createdBy: z.string(),
    createdAt: z.iso.datetime(),
    voidedAt: z.iso.datetime().nullable(),
    version: z.number().int(),
    items: z.array(ChecklistItemViewSchema),
    parts: z.array(PartViewSchema),
  })
  .meta({ id: 'OperationView' });
export type OperationView = z.infer<typeof OperationViewSchema>;

export const OperationListSchema = z
  .object({ operations: z.array(OperationViewSchema) })
  .meta({ id: 'OperationList' });
export type OperationList = z.infer<typeof OperationListSchema>;

export const TemplateSuggestionEntrySchema = z
  .object({
    templateCode: z.string(),
    revisionId: z.uuid(),
    revisionNo: z.number().int(),
    titles: Titles,
    suggestAtKm: z.number().int().nullable(),
    itemCount: z.number().int(),
  })
  .meta({ id: 'TemplateSuggestionEntry' });
export type TemplateSuggestionEntry = z.infer<typeof TemplateSuggestionEntrySchema>;

export const TemplateSuggestionsSchema = z
  .object({
    suggested: TemplateSuggestionEntrySchema.nullable(),
    others: z.array(TemplateSuggestionEntrySchema),
  })
  .meta({ id: 'TemplateSuggestions' });
export type TemplateSuggestions = z.infer<typeof TemplateSuggestionsSchema>;
