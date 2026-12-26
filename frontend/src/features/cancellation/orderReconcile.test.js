// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { reconcileOrder } from './orderReconcile.js';

const order = (over = {}) => ({ orderId: 1042, accountId: 1, paperRunId: 2, symbol: 'BNSA', side: 'BUY', quantity: 500, filledQuantity: 200, limitPrice: '5500.00', status: 'WORKING', version: 5, ...over });
const canceled = order({ status: 'CANCELED', version: 6 });

describe('reconcileOrder (CAN-08): which reading of the SAME order is newer', () => {
  it('the delayed older reading (version 5, WORKING) does not overwrite the verified newer one (version 6, CANCELED)', () => {
    const verdict = reconcileOrder(canceled, order());
    expect(verdict).toMatchObject({ accept: false, reason: 'OLDER_VERSION', comparable: true });
    expect(verdict.order).toBe(canceled);
  });

  it('a newer version is accepted', () => {
    const verdict = reconcileOrder(order(), order({ version: 6, status: 'PARTIALLY_FILLED', filledQuantity: 300 }));
    expect(verdict).toMatchObject({ accept: true, reason: 'NEWER_VERSION' });
    expect(verdict.order.version).toBe(6);
  });

  it('the same version with the same state is the same reading (accepted); with another state it is a contradiction, not a newer reading', () => {
    expect(reconcileOrder(canceled, { ...canceled })).toMatchObject({ accept: true, reason: 'SAME_VERSION' });
    const verdict = reconcileOrder(canceled, order({ version: 6, status: 'WORKING' }));
    expect(verdict).toMatchObject({ accept: false, reason: 'SAME_VERSION_DIFFERENT_STATE', conflict: true });
    expect(verdict.order).toBe(canceled);
  });

  it('a FINISHED order is never reopened or changed into another finished state by a higher version: it is a conflict to show, not a newer reading', () => {
    expect(reconcileOrder(canceled, order({ version: 7, status: 'WORKING' }))).toMatchObject({ accept: false, reason: 'FINISHED_ORDER_CHANGED', conflict: true });
    expect(reconcileOrder(canceled, order({ version: 7, status: 'FILLED', filledQuantity: 500 }))).toMatchObject({ accept: false, conflict: true });
  });

  it('a reading of ANOTHER order, account or run is never merged (versions are not compared across contexts)', () => {
    expect(reconcileOrder(canceled, order({ orderId: 1043, version: 99 }))).toMatchObject({ accept: false, reason: 'OTHER_ORDER' });
    expect(reconcileOrder(canceled, order({ accountId: 2, version: 99 }))).toMatchObject({ accept: false, reason: 'OTHER_CONTEXT' });
    expect(reconcileOrder(canceled, order({ paperRunId: 3, version: 99 }))).toMatchObject({ accept: false, reason: 'OTHER_CONTEXT' });
  });

  it('a missing version is NOT turned into 0: the readings are not comparable', () => {
    const verdict = reconcileOrder(order({ version: 5 }), order({ version: null }));
    expect(verdict).toMatchObject({ accept: true, reason: 'NOT_COMPARABLE', comparable: false }); // nothing finished is lost, so the reading is taken as it is
    expect(reconcileOrder(order({ version: null }), order({ version: 0 }))).toMatchObject({ comparable: false });
  });

  it('a verified FINISHED order is not replaced by a reading that can not be placed in time', () => {
    const verdict = reconcileOrder(canceled, order({ version: null, status: 'WORKING' }));
    expect(verdict).toMatchObject({ accept: false, reason: 'NOT_COMPARABLE_KEEPS_FINISHED', comparable: false });
    expect(verdict.order).toBe(canceled);
    expect(reconcileOrder(canceled, order({ version: null, status: 'CANCELED', filledQuantity: 200 }))).toMatchObject({ accept: true }); // the same thing again: harmless
  });

  it('version 0 is a real version: 0 against 0 is comparable', () => {
    expect(reconcileOrder(order({ version: 0 }), order({ version: 0 }))).toMatchObject({ accept: true, reason: 'SAME_VERSION', comparable: true });
  });

  it('with nothing known the reading is taken; a reading that is not an order is refused and the known order stays', () => {
    expect(reconcileOrder(null, order())).toMatchObject({ accept: true, reason: 'NOTHING_KNOWN' });
    for (const bad of [null, undefined, 'x', {}, { orderId: 'a' }]) {
      const verdict = reconcileOrder(canceled, bad);
      expect(verdict).toMatchObject({ accept: false, reason: 'INCOMING_NOT_AN_ORDER' });
      expect(verdict.order).toBe(canceled);
    }
  });

  it('changes nothing it is given', () => {
    const known = Object.freeze({ ...canceled });
    const incoming = Object.freeze(order());
    expect(() => reconcileOrder(known, incoming)).not.toThrow();
  });
});
