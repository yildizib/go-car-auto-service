import 'reflect-metadata';
import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ALLOW_WITHOUT_TENANT_KEY,
  PERMISSIONS_KEY,
  PLATFORM_ROUTE_KEY,
  PUBLIC_KEY,
} from '../../src/auth/staff/permissions.decorator.js';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'] as const; // Nest RequestMethod order

export interface RouteInfo {
  controller: string;
  handler: string;
  method: (typeof METHODS)[number];
  /** Path below `/api/v1`, with `:param` segments left in place. */
  path: string;
  permissions: string[];
  isPublic: boolean;
  isPlatform: boolean;
  withoutTenant: boolean;
}

function controllerFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return controllerFiles(full);
    return name.endsWith('.controller.ts') ? [full] : [];
  });
}

const meta = <T>(key: string, ...targets: object[]): T | undefined => {
  for (const target of targets) {
    const value = Reflect.getMetadata(key, target) as T | undefined;
    if (value !== undefined) return value;
  }
  return undefined;
};

/** Every route of every controller, read from the decorators' metadata (no app boot needed). */
export async function routeTable(): Promise<RouteInfo[]> {
  const routes: RouteInfo[] = [];
  for (const file of controllerFiles(SRC)) {
    const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
    for (const value of Object.values(mod)) {
      if (typeof value !== 'function' || Reflect.getMetadata('path', value) === undefined) continue;
      const proto = value.prototype as Record<string, unknown>;
      const base = String(Reflect.getMetadata('path', value));
      for (const handler of Object.getOwnPropertyNames(proto)) {
        const fn = proto[handler];
        if (handler === 'constructor' || typeof fn !== 'function') continue;
        const method = Reflect.getMetadata('method', fn) as number | undefined;
        if (method === undefined) continue;
        const sub = String(Reflect.getMetadata('path', fn));
        const path = ['', base, sub].join('/').replace(/\/+/g, '/').replace(/\/$/, '');
        routes.push({
          controller: value.name,
          handler,
          method: METHODS[method]!,
          path: path || '/',
          permissions: meta<string[]>(PERMISSIONS_KEY, fn, value) ?? [],
          isPublic: meta<boolean>(PUBLIC_KEY, fn, value) === true,
          isPlatform: meta<boolean>(PLATFORM_ROUTE_KEY, fn, value) === true,
          withoutTenant: meta<boolean>(ALLOW_WITHOUT_TENANT_KEY, fn, value) === true,
        });
      }
    }
  }
  return routes;
}
