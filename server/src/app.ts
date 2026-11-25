import { randomUUID } from "crypto";
import { INestApplication } from "@nestjs/common";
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
  app.enableShutdownHooks();
}
