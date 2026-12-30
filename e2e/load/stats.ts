export type RequestKind = 'read' | 'write' | 'upload';

export interface RequestResult {
  kind: RequestKind;
  ms: number;
  status: number;
}

export interface Thresholds {
  /** p95 latency limit per request kind, in milliseconds. */
  p95Ms: Record<RequestKind, number>;
  /** Largest share of non-2xx responses, as a fraction of all requests. */
  maxErrorRate: number;
}

/** Written into the 5b design; a change needs the measured values in the commit message. */
export const THRESHOLDS: Thresholds = {
  p95Ms: { read: 400, write: 800, upload: 1500 },
  maxErrorRate: 0.01,
};

export interface Row {
  kind: RequestKind;
  count: number;
  p50: number;
  p95: number;
  max: number;
  errors: number;
}

/** Nearest-rank percentile of an ascending list. */
export function percentile(sortedMs: number[], p: number): number {
  if (sortedMs.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sortedMs.length);
  return sortedMs[Math.min(sortedMs.length, Math.max(1, rank)) - 1] ?? 0;
}

const isError = (status: number) => status < 200 || status >= 300;

export function evaluate(
  results: RequestResult[],
  thresholds: Thresholds,
): { table: Row[]; failures: string[] } {
  const table: Row[] = [];
  const failures: string[] = [];
  for (const kind of ['read', 'write', 'upload'] as const) {
    const mine = results.filter((r) => r.kind === kind);
    if (mine.length === 0) continue;
    const sorted = mine.map((r) => r.ms).sort((a, b) => a - b);
    const row: Row = {
      kind,
      count: mine.length,
      p50: Math.round(percentile(sorted, 50)),
      p95: Math.round(percentile(sorted, 95)),
      max: Math.round(sorted[sorted.length - 1] ?? 0),
      errors: mine.filter((r) => isError(r.status)).length,
    };
    table.push(row);
    if (row.p95 > thresholds.p95Ms[kind]) {
      failures.push(`${kind} p95 ${row.p95} ms is over ${thresholds.p95Ms[kind]} ms`);
    }
  }
  const errors = results.filter((r) => isError(r.status)).length;
  if (results.length > 0 && errors / results.length >= thresholds.maxErrorRate) {
    failures.push(
      `error rate ${((errors / results.length) * 100).toFixed(2)}% is at or over ${thresholds.maxErrorRate * 100}%`,
    );
  }
  const serverErrors = results.filter((r) => r.status >= 500).length;
  if (serverErrors > 0) failures.push(`${serverErrors} responses were 5xx`);
  return { table, failures };
}
