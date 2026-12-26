// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildReview } from './reviewModel.js';

const instrument = { instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)' };
const request = (over = {}) => ({ accountId: 1, paperRunId: 2, instrumentId: 1, side: 'BUY', orderType: 'LIMIT', quantity: 1500, limitPrice: '5500.00', timeInForce: 'DAY', ...over });
const data = { grossValue: '8250000.00', estimatedFees: '12375.00', estimatedTotal: '8262375.00', firstStatus: 'PENDING_ACK', sessionDate: '2026-12-10', expiresAt: '2026-12-10T09:00:00Z' };
const review = (over = {}) => buildReview({ instrument, request: request(), lots: '15', funds: { kind: 'money', value: '9000000.00' }, lastPrice: '5450.00', estimate: { status: 'ready', data }, ...over });

describe('the review shows the order and the figures of the server', () => {
  it('carries the order exactly, and the three figures of the estimate untouched', () => {
    expect(review()).toMatchObject({ status: 'ready', side: 'BUY', word: 'beli', price: '5500.00', lots: '15', sharesText: '1.500', orderTypeLabel: 'Limit, berlaku hari ini', estimates: { value: '8250000.00', fees: '12375.00', total: '8262375.00' }, confirmable: true });
  });
  it('each side names its own figure and its own total', () => {
    expect(review()).toMatchObject({ fundsLabel: 'Daya beli', totalLabel: 'Total dana ditahan' });
    expect(review({ request: request({ side: 'SELL' }) })).toMatchObject({ word: 'jual', fundsLabel: 'Bisa dijual', totalLabel: 'Perkiraan diterima' });
  });
  it('the last market price stays apart from the limit price', () => expect(review()).toMatchObject({ price: '5500.00', lastPrice: '5450.00' }));
  it('says whether the order waits for another trading day', () => {
    expect(review().session).toEqual({ queued: false, date: '2026-12-10', expiresAt: '2026-12-10T09:00:00Z' });
    expect(review({ estimate: { status: 'ready', data: { ...data, firstStatus: 'QUEUED', sessionDate: '2026-12-11' } } }).session).toMatchObject({ queued: true, date: '2026-12-11' });
  });
});

describe('without an estimate nothing can be sent and no figure is made up', () => {
  it.each([['loading', { status: 'loading' }], ['refused', { status: 'refused', message: 'Daya beli tidak cukup.' }], ['failed', { status: 'failed', message: 'Coba lagi nanti.' }]])('%s', (status, estimate) => {
    expect(review({ estimate })).toMatchObject({ status, message: estimate.message ?? null, estimates: { value: null, fees: null, total: null }, session: null, confirmable: false });
  });
  it('a figure the app does not know stays null', () => expect(review({ funds: null, lastPrice: undefined })).toMatchObject({ funds: null, lastPrice: null }));
});
