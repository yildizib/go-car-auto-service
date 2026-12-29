import 'reflect-metadata';
import type { IncomingMessage } from 'node:http';
import fastifyCookie from '@fastify/cookie';
import fastifyRateLimit from '@fastify/rate-limit';
import { HttpException, HttpStatus } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { generateRequestId } from '../common/request-id.js';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AppModule } from './app.module.js';

export const API_PREFIX = 'api/v1';

/** `extraModules` lets tests mount probe routes next to the real modules. */
export async function createApp(extraModules: Type[] = []): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    extraModules.length > 0 ? { module: AppModule, imports: extraModules } : AppModule,
    new FastifyAdapter({
      trustProxy: true,
      genReqId: (req: Pick<IncomingMessage, 'headers'>) => generateRequestId(req.headers),
    }),
    { logger: ['error', 'warn', 'log'] },
  );
  await app.register(fastifyCookie);
  await app.register(fastifyRateLimit, {
    global: false,
    errorResponseBuilder: () =>
      new HttpException({ code: 'rate_limited' }, HttpStatus.TOO_MANY_REQUESTS),
  });
  app.setGlobalPrefix(API_PREFIX);
  app.enableShutdownHooks();
  return app;
}

export function buildOpenApi(app: NestFastifyApplication): OpenAPIObject {
  const config = new DocumentBuilder().setTitle('Go Electric API').setVersion('1').build();
  return cleanupOpenApiDoc(SwaggerModule.createDocument(app, config));
}
