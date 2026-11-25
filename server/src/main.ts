import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { configureApp } from "./app";
import { readConfig } from "./config";
async function bootstrap() {
  const config = readConfig(process.env);
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  await app.listen(config.port, "0.0.0.0");
}
void bootstrap();
