import { randomUUID } from "crypto";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { configureOpenApi } from "./adapters/http/openapi";
import { ErrorFilter } from "./adapters/http/error.filter";
import { json, urlencoded, Request, Response, NextFunction } from "express";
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
  // The raw upload handler authenticates before it starts consuming bytes.
  // Keep the standard parsers and limits for every other route.
  const jsonParser = json();
  const formParser = urlencoded({ extended: true });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.method === "POST" &&
      /^\/api\/v1\/visits\/[^/]+\/media\/?$/i.test(req.path)
    )
      return next();
    return jsonParser(req, res, (error) => {
      if (error) return next(error);
      return formParser(req, res, next);
    });
  });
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
