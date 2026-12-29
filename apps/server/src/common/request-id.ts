import { randomUUID } from 'node:crypto';
import type { FastifyRequest } from 'fastify';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fastify's `genReqId` for the app: a fresh UUID unless the proxy sent a valid one. */
export function generateRequestId(headers: Record<string, unknown>): string {
  const incoming = headers['x-request-id'];
  return typeof incoming === 'string' && UUID.test(incoming) ? incoming : randomUUID();
}

export function requestIdOf(req: FastifyRequest): string {
  return String(req.id);
}
