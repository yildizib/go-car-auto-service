import 'reflect-metadata';
import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ALLOW_WITHOUT_TENANT_KEY,
  PERMISSIONS_KEY,
  PLATFORM_ROUTE_KEY,
  PUBLIC_KEY,
} from './permissions.decorator.js';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function controllerFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return controllerFiles(full);
    return name.endsWith('.controller.ts') ? [full] : [];
  });
}

/** Routes that check "any of" several permissions inside the handler (the guard only supports "all of"). */
const ANY_OF_IN_HANDLER = ['TemplatesController.listPublished'];

type Ctor = { prototype: Record<string, unknown> };

/** Handlers of a Nest controller class, found through the route metadata the decorators set. */
function handlers(ctor: Ctor): string[] {
  return Object.getOwnPropertyNames(ctor.prototype).filter(
    (key) =>
      key !== 'constructor' &&
      Reflect.getMetadata('method', ctor.prototype[key] as object) !== undefined,
  );
}

describe('route authorization coverage', () => {
  it('every route declares how it is authorized', async () => {
    const undeclared: string[] = [];
    let routes = 0;
    for (const file of controllerFiles(SRC)) {
      const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
      for (const value of Object.values(mod)) {
        if (typeof value !== 'function' || Reflect.getMetadata('path', value) === undefined)
          continue;
        const ctor = value as unknown as Ctor;
        for (const name of handlers(ctor)) {
          routes += 1;
          const handler = ctor.prototype[name] as object;
          const declared = [
            PERMISSIONS_KEY,
            PUBLIC_KEY,
            PLATFORM_ROUTE_KEY,
            ALLOW_WITHOUT_TENANT_KEY,
          ].some(
            (key) =>
              Reflect.getMetadata(key, handler) !== undefined ||
              Reflect.getMetadata(key, value) !== undefined,
          );
          if (!declared && !ANY_OF_IN_HANDLER.includes(`${value.name}.${name}`))
            undeclared.push(`${value.name}.${name}`);
        }
      }
    }
    expect(routes).toBeGreaterThan(40);
    expect(undeclared).toEqual([]);
  });
});
