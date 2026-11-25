import { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";

export function configureOpenApi(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle("Go Electric API")
    .setVersion("1.0.0")
    .setDescription(
      "Only implemented operations are listed. Business operations are added by their owning issues.",
    )
    .addBearerAuth(
      { type: "http", scheme: "bearer", bearerFormat: "opaque" },
      "staffAccess",
    )
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api/v1/openapi", app, document, {
    ui: false,
    raw: ["json"],
    jsonDocumentUrl: "api/v1/openapi.json",
  });
}
