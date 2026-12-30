import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  ArchiveRequestSchema,
  CreateTemplateRequestSchema,
  ErrorResponseSchema,
  ListTemplatesQuerySchema,
  PublishedTemplateSchema,
  PublishRequestSchema,
  TemplateListEntrySchema,
  TemplateRevisionViewSchema,
  TemplateViewSchema,
  UpdateDraftRequestSchema,
  type PermissionKey,
  type PublishedTemplate,
  type TemplateListEntry,
  type TemplateRevisionView,
  type TemplateView,
} from '@ge/contracts';
import { createZodDto } from 'nestjs-zod';
import { CurrentActor, RequirePermissions, Tx, type Actor } from '../../auth/staff/index.js';
import type { Tx as Transaction } from '../../db/tx/tx-runner.js';
import { TemplatesService } from './templates.service.js';

class CreateTemplateDto extends createZodDto(CreateTemplateRequestSchema) {}
class UpdateDraftDto extends createZodDto(UpdateDraftRequestSchema) {}
class PublishDto extends createZodDto(PublishRequestSchema) {}
class ArchiveDto extends createZodDto(ArchiveRequestSchema) {}
class ListTemplatesDto extends createZodDto(ListTemplatesQuerySchema) {}
class TemplateViewDto extends createZodDto(TemplateViewSchema) {}
class TemplateRevisionViewDto extends createZodDto(TemplateRevisionViewSchema) {}
class TemplateListEntryDto extends createZodDto(TemplateListEntrySchema) {}
class PublishedTemplateDto extends createZodDto(PublishedTemplateSchema) {}
class ErrorDto extends createZodDto(ErrorResponseSchema) {}

const PUBLISHED_READERS: PermissionKey[] = ['visit.read', 'template.manage'];

@ApiTags('service-work')
@Controller('templates')
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get()
  @RequirePermissions('template.manage')
  @ApiOperation({ operationId: 'listTemplates', summary: 'List templates by status' })
  @ApiResponse({ status: 200, type: [TemplateListEntryDto] })
  list(@Tx() tx: Transaction, @Query() query: ListTemplatesDto): Promise<TemplateListEntry[]> {
    return this.templates.list(tx, query.status);
  }

  @Post()
  @RequirePermissions('template.manage')
  @ApiOperation({
    operationId: 'createTemplate',
    summary: 'Create a template with its first draft',
  })
  @ApiResponse({ status: 201, type: TemplateViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'template_code_taken' })
  create(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Body() body: CreateTemplateDto,
  ): Promise<TemplateView> {
    return this.templates.create(tx, actor, body);
  }

  @Get('published')
  @ApiOperation({
    operationId: 'listPublishedTemplates',
    summary: 'Latest published revision of every active template (visit.read or template.manage)',
  })
  @ApiResponse({ status: 200, type: [PublishedTemplateDto] })
  @ApiResponse({ status: 403, type: ErrorDto })
  listPublished(@Tx() tx: Transaction, @CurrentActor() actor: Actor): Promise<PublishedTemplate[]> {
    const missing = PUBLISHED_READERS.filter((key) => !actor.permissions.has(key));
    if (missing.length === PUBLISHED_READERS.length) {
      throw new ForbiddenException({ code: 'forbidden', missing });
    }
    return this.templates.listPublished(tx);
  }

  @Get(':id')
  @RequirePermissions('template.manage')
  @ApiOperation({ operationId: 'getTemplate', summary: 'Read a template with all revisions' })
  @ApiResponse({ status: 200, type: TemplateViewDto })
  @ApiResponse({ status: 404, type: ErrorDto })
  get(@Tx() tx: Transaction, @Param('id', ParseUUIDPipe) id: string): Promise<TemplateView> {
    return this.templates.get(tx, id);
  }

  @Patch(':id/revisions/:revisionId')
  @RequirePermissions('template.manage')
  @ApiOperation({ operationId: 'updateTemplateDraft', summary: 'Replace the content of a draft' })
  @ApiResponse({ status: 200, type: TemplateRevisionViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'revision_not_draft, version_conflict' })
  updateDraft(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('revisionId', ParseUUIDPipe) revisionId: string,
    @Body() body: UpdateDraftDto,
  ): Promise<TemplateRevisionView> {
    return this.templates.updateDraft(tx, actor, id, revisionId, body);
  }

  @Post(':id/revisions')
  @RequirePermissions('template.manage')
  @ApiOperation({
    operationId: 'createTemplateDraft',
    summary: 'Start a new draft from the latest published revision',
  })
  @ApiResponse({ status: 201, type: TemplateRevisionViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'draft_exists, template_archived' })
  newDraft(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TemplateRevisionView> {
    return this.templates.newDraft(tx, actor, id);
  }

  @Post(':id/revisions/:revisionId/publish')
  @HttpCode(200)
  @RequirePermissions('template.manage')
  @ApiOperation({ operationId: 'publishTemplateRevision', summary: 'Publish (freeze) a draft' })
  @ApiResponse({ status: 200, type: TemplateRevisionViewDto })
  @ApiResponse({
    status: 409,
    type: ErrorDto,
    description: 'revision_not_draft, revision_incomplete, version_conflict',
  })
  publish(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('revisionId', ParseUUIDPipe) revisionId: string,
    @Body() body: PublishDto,
  ): Promise<TemplateRevisionView> {
    return this.templates.publish(tx, actor, id, revisionId, body);
  }

  @Delete(':id/revisions/:revisionId')
  @HttpCode(204)
  @RequirePermissions('template.manage')
  @ApiOperation({ operationId: 'discardTemplateDraft', summary: 'Discard a draft revision' })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'revision_not_draft' })
  async discard(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('revisionId', ParseUUIDPipe) revisionId: string,
  ): Promise<void> {
    await this.templates.discard(tx, actor, id, revisionId);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermissions('template.manage')
  @ApiOperation({ operationId: 'archiveTemplate', summary: 'Archive a template' })
  @ApiResponse({ status: 200, type: TemplateViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'version_conflict' })
  archive(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ArchiveDto,
  ): Promise<TemplateView> {
    return this.templates.archive(tx, actor, id, body);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @RequirePermissions('template.manage')
  @ApiOperation({ operationId: 'restoreTemplate', summary: 'Restore an archived template' })
  @ApiResponse({ status: 200, type: TemplateViewDto })
  @ApiResponse({ status: 409, type: ErrorDto, description: 'version_conflict' })
  restore(
    @Tx() tx: Transaction,
    @CurrentActor() actor: Actor,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ArchiveDto,
  ): Promise<TemplateView> {
    return this.templates.restore(tx, actor, id, body);
  }
}
