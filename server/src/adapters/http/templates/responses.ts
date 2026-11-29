import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

class LifecycleResponse {
  @ApiProperty({ type: String, pattern: "^[1-9][0-9]*$" }) id!: string;
  @ApiProperty({ type: String }) tenantId!: string;
  @ApiProperty({ type: String }) version!: string;
  @ApiProperty({ type: String, format: "date-time" }) createdAt!: string;
  @ApiProperty({ type: String }) createdBy!: string;
  @ApiPropertyOptional({ type: String, format: "date-time", nullable: true })
  updatedAt?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) updatedBy?:
    | string
    | null;
  @ApiPropertyOptional({ type: String, format: "date-time", nullable: true })
  deletedAt?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) deletedBy?:
    | string
    | null;
}
export class TemplateResponse extends LifecycleResponse {
  @ApiProperty() code!: string;
  @ApiProperty() status!: string;
}
export class RevisionResponse extends LifecycleResponse {
  @ApiProperty({ type: String }) templateId!: string;
  @ApiProperty({ type: Number }) revisionNo!: number;
  @ApiProperty() titleTr!: string;
  @ApiProperty() titleEn!: string;
  @ApiProperty() titleEs!: string;
  @ApiProperty({ type: Number, nullable: true }) suggestAtKm!: number | null;
  @ApiProperty({ enum: ["draft", "published"] }) status!: string;
}
export class ItemResponse extends LifecycleResponse {
  @ApiProperty({ type: String }) revisionId!: string;
  @ApiProperty({ type: Number }) sortOrder!: number;
  @ApiProperty() labelTr!: string;
  @ApiProperty() labelEn!: string;
  @ApiProperty() labelEs!: string;
}
export class PublishedChoice extends RevisionResponse {
  @ApiProperty() suggested!: boolean;
}
export class TemplateListResponse {
  @ApiProperty({ type: [TemplateResponse] }) items!: TemplateResponse[];
}
export class RevisionListResponse {
  @ApiProperty({ type: [RevisionResponse] }) items!: RevisionResponse[];
}
export class PublishedChoiceListResponse {
  @ApiProperty({ type: [PublishedChoice] }) items!: PublishedChoice[];
}
export class RevisionDetailResponse {
  @ApiProperty({ type: TemplateResponse }) template!: TemplateResponse;
  @ApiProperty({ type: RevisionResponse }) revision!: RevisionResponse;
  @ApiProperty({ type: [ItemResponse] }) items!: ItemResponse[];
  @ApiProperty({ type: String, nullable: true, format: "date-time" })
  publishedAt!: string | null;
}
export class CreatedTemplateResponse {
  @ApiProperty({ type: TemplateResponse }) template!: TemplateResponse;
  @ApiProperty({ type: RevisionResponse }) revision!: RevisionResponse;
}
