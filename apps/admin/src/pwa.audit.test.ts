import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCOPE = '/admin/';
// Vitest runs with the package directory as the working directory.
const dist = (name: string): string => join(process.cwd(), 'dist', name);

function read(name: string): string {
  const path = dist(name);
  if (!existsSync(path)) throw new Error(`dist/${name} is missing: run "pnpm build" first`);
  return readFileSync(path, 'utf8');
}

interface Icon {
  src: string;
  sizes: string;
  purpose?: string;
}
interface Manifest {
  name: string;
  short_name: string;
  id: string;
  scope: string;
  start_url: string;
  display: string;
  theme_color: string;
  background_color: string;
  icons: Icon[];
}

describe('admin PWA build output', () => {
  const manifest = JSON.parse(read('manifest.webmanifest')) as Manifest;

  it('has an installable manifest scoped to its own path', () => {
    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.display).toBe('standalone');
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.scope).toBe(SCOPE);
    expect(manifest.start_url).toBe(SCOPE);
    expect(manifest.id).toBe(SCOPE);
  });

  it('ships 192 and 512 pixel icons and a maskable icon, all present', () => {
    const sizes = manifest.icons.map((i) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
    for (const icon of manifest.icons) expect(existsSync(dist(icon.src)), icon.src).toBe(true);
  });

  it('links the manifest and has no inline script (the CSP forbids it)', () => {
    const html = read('index.html');
    expect(html).toMatch(/<link[^>]+rel="manifest"/);
    const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>/g)];
    expect(inline).toEqual([]);
  });

  it('has a service worker that precaches the shell and never touches /api/', () => {
    const sw = read('sw.js');
    expect(sw).toContain('precacheAndRoute');
    expect(sw).toContain('index.html');
    expect(sw).not.toMatch(/registerRoute\([^)]*api/);
    expect(sw).not.toMatch(/url:\s*"\/?api\//);
    expect(sw).toMatch(/denylist|\/\^\\\/api/);
  });
});
