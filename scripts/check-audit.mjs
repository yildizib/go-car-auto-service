#!/usr/bin/env node
// Fails when `pnpm audit --prod --audit-level high` reports a high or critical advisory that is
// not waived in .github/audit-waivers.md, or when a waiver is expired or reviewed too far out.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const WAIVERS = '.github/audit-waivers.md';
const MAX_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const LINE = /^- (\S+) \| (.+) \| review by (\d{4}-\d{2}-\d{2})$/u;

/** Waiver lines look like `- <advisory id> | <reason> | review by YYYY-MM-DD`; other lines are prose. */
export function parseWaivers(text) {
  const waivers = [];
  const errors = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('- ')) continue;
    const match = LINE.exec(line.trimEnd());
    if (!match) {
      errors.push(`malformed waiver line: ${line}`);
      continue;
    }
    waivers.push({ id: match[1], reason: match[2], reviewBy: new Date(`${match[3]}T00:00:00Z`) });
  }
  return { waivers, errors };
}

export function evaluateAudit(report, waiverText, today = new Date()) {
  const { waivers, errors } = parseWaivers(waiverText);
  const problems = [...errors];
  for (const w of waivers) {
    if (w.reviewBy < today)
      problems.push(`waiver for ${w.id} expired on ${w.reviewBy.toISOString().slice(0, 10)}`);
    if (w.reviewBy.getTime() - today.getTime() > MAX_DAYS * DAY_MS) {
      problems.push(`waiver for ${w.id} is reviewed more than ${MAX_DAYS} days out`);
    }
  }
  const waived = new Set(waivers.map((w) => w.id));
  for (const a of Object.values(report.advisories ?? {})) {
    const ids = [a.github_advisory_id, String(a.id), ...(a.cves ?? [])].filter(Boolean);
    if (a.severity !== 'high' && a.severity !== 'critical') continue;
    if (ids.some((id) => waived.has(id))) continue;
    problems.push(`${a.severity} advisory ${ids[0]} in ${a.module_name}: ${a.title}`);
  }
  return { problems };
}

function main() {
  let raw;
  try {
    raw = execFileSync('pnpm', ['audit', '--prod', '--audit-level', 'high', '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    });
  } catch (error) {
    // pnpm exits non-zero when it finds advisories; the report is still on stdout.
    raw = error.stdout?.toString() ?? '';
    if (!raw) throw error;
  }
  const waiverText = existsSync(WAIVERS) ? readFileSync(WAIVERS, 'utf8') : '';
  const { problems } = evaluateAudit(JSON.parse(raw), waiverText);
  if (problems.length > 0) {
    for (const p of problems) console.error(`audit: ${p}`);
    process.exit(1);
  }
  console.log('audit ok: no unwaived high or critical advisories in production dependencies');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
