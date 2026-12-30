import assert from 'node:assert/strict';
import { test } from 'node:test';

import { evaluate, percentile, THRESHOLDS, type RequestResult } from './stats.ts';

const ok = (kind: RequestResult['kind'], ms: number, status = 200): RequestResult => ({
  kind,
  ms,
  status,
});
const many = (kind: RequestResult['kind'], ms: number, n: number) =>
  Array.from({ length: n }, () => ok(kind, ms));

void test('percentile of a single value is that value', () => {
  assert.equal(percentile([7], 95), 7);
});

void test('percentile 95 of 1..100 is 95', () => {
  const values = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(values, 95), 95);
});

void test('a run inside every threshold has no failures', () => {
  const results = [...many('read', 100, 50), ...many('write', 200, 20), ...many('upload', 500, 10)];
  assert.deepEqual(evaluate(results, THRESHOLDS).failures, []);
});

void test('a read p95 over 400 ms fails', () => {
  const results = [...many('read', 401, 20), ...many('write', 100, 5), ...many('upload', 100, 5)];
  assert.ok(evaluate(results, THRESHOLDS).failures.some((f) => /read p95/u.test(f)));
});

void test('a write p95 over 800 ms fails', () => {
  const results = [...many('read', 100, 20), ...many('write', 801, 5), ...many('upload', 100, 5)];
  assert.ok(evaluate(results, THRESHOLDS).failures.some((f) => /write p95/u.test(f)));
});

void test('an upload p95 over 1500 ms fails', () => {
  const results = [...many('read', 100, 20), ...many('write', 100, 5), ...many('upload', 1501, 5)];
  assert.ok(evaluate(results, THRESHOLDS).failures.some((f) => /upload p95/u.test(f)));
});

void test('an error rate of 1% or more fails, and 429 counts as an error', () => {
  const results = [...many('read', 100, 98), ok('read', 100, 429), ok('read', 100, 404)];
  assert.ok(evaluate(results, THRESHOLDS).failures.some((f) => /error rate/u.test(f)));
});

void test('any 5xx fails even below the error-rate threshold', () => {
  const results = [...many('read', 100, 500), ok('read', 100, 503)];
  const { failures } = evaluate(results, THRESHOLDS);
  assert.ok(failures.some((f) => /5xx/u.test(f)));
  assert.ok(!failures.some((f) => /error rate/u.test(f)));
});
