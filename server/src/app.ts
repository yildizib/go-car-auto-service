import { randomUUID } from "crypto";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { configureOpenApi } from "./adapters/http/openapi";
import { ErrorFilter } from "./adapters/http/error.filter";
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix("api/v1");
  app.use(
    (
      _req: unknown,
      res: { setHeader: (key: string, value: string) => void },
      next: () => void,
    ) => {
      res.setHeader("x-request-id", randomUUID());
      next();
    },
  );
  app.useGlobalFilters(new ErrorFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  configureOpenApi(app);
  app.enableShutdownHooks();
}
