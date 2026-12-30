import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateAudit, parseWaivers } from './check-audit.mjs';

const today = new Date('2027-01-11T00:00:00Z');
const advisory = {
  id: 1100001,
  github_advisory_id: 'GHSA-aaaa-bbbb-cccc',
  severity: 'high',
  module_name: 'left-pad',
  title: 't',
};

test('no advisories passes', () => {
  assert.deepEqual(evaluateAudit({ advisories: {} }, '', today).problems, []);
});

test('an advisory without a waiver fails', () => {
  const { problems } = evaluateAudit({ advisories: { 1: advisory } }, '', today);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /GHSA-aaaa-bbbb-cccc/u);
});

test('a waived advisory passes', () => {
  const waivers = '- GHSA-aaaa-bbbb-cccc | no reachable path | review by 2027-03-01\n';
  assert.deepEqual(evaluateAudit({ advisories: { 1: advisory } }, waivers, today).problems, []);
});

test('an expired waiver fails even when no advisory matches it', () => {
  const waivers = '- GHSA-old | fixed upstream | review by 2027-01-10\n';
  const { problems } = evaluateAudit({ advisories: {} }, waivers, today);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /expired/u);
});

test('a waiver reviewed more than 90 days out fails', () => {
  const waivers = '- GHSA-aaaa-bbbb-cccc | too long | review by 2027-06-01\n';
  const { problems } = evaluateAudit({ advisories: { 1: advisory } }, waivers, today);
  assert.ok(problems.some((p) => /90 days/u.test(p)));
});

test('comments and blank lines are ignored, malformed waiver lines are reported', () => {
  assert.deepEqual(parseWaivers('# policy\n\ntext\n').errors, []);
  assert.equal(parseWaivers('- GHSA-x | missing date\n').errors.length, 1);
});
