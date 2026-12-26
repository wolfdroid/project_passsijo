import { describe, expect, it } from 'vitest';
import { STAFF_MESSAGES } from '../features/staff/messages.js';
import { ATTENTION_CODES, normalizeOpsAttention } from './staffContract.js';

/** Batch 21b: what the landing page reads of GET /staff/ops/status. */
const body = (changes = {}) => ({ environment: 'staging', asOf: '2026-12-13T03:15:00Z', attention: ['OUTBOX_BACKLOG'], outbox: { due: 1 }, databasePool: { open: 1 }, ...changes });

describe('normalizeOpsAttention', () => {
  it('keeps only the time and the codes it knows, once each; the other numbers of the answer are not read', () => {
    expect(normalizeOpsAttention(body({ attention: ['POOL_FULL', 'OUTBOX_DEAD', 'POOL_FULL', 'FROM_A_LATER_CONTRACT'] }))).toEqual({ asOf: '2026-12-13T03:15:00Z', attention: ['POOL_FULL', 'OUTBOX_DEAD'] });
    expect(JSON.stringify(normalizeOpsAttention(body()))).not.toMatch(/outbox|databasePool|environment/);
  });

  it('an empty list is valid; every code has words', () => {
    expect(normalizeOpsAttention(body({ attention: [] })).attention).toEqual([]);
    for (const code of ATTENTION_CODES) expect(STAFF_MESSAGES.id[`attention.${code}`]).toEqual(expect.any(String));
  });

  it('refuses the whole answer when it is not what the contract promises', () => {
    for (const bad of [null, [], 'x', 5, body({ asOf: 'later' }), body({ asOf: 5 }), body({ attention: 'OUTBOX_DEAD' }), body({ attention: [5] }), body({ attention: [null] }), body({ attention: Array(51).fill('POOL_FULL') }), { asOf: '2026-12-13T03:15:00Z' }]) {
      expect(() => normalizeOpsAttention(bad)).toThrow(TypeError);
    }
  });
});
