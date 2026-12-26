// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_ORDER_SHARES, ORDER_TYPE, TIME_IN_FORCE, evaluateTicket, groupDigits, maxLotsOf, parseLimitPrice, parseLots, sharesOf, tradabilityOf } from './ticketModel.js';

/**
 * Batch 13b: the pure rules of the order ticket, tested against what the API contract states (PlaceOrderRequest, Instrument, Quote, CashView, PositionView). node evidence: no DOM, no network.
 */
const STEPS = [{ below: '200.00', tick: '1.00' }, { below: '5000.00', tick: '10.00' }, { below: null, tick: '25.00' }];
const ACTIVE = { status: 'ACTIVE', lotSize: 100, priceSteps: STEPS };
const TRADING = { tradingStatus: 'TRADING' };
const base = { side: 'BUY', priceText: '5.500', lotsText: '5', instrument: ACTIVE, quote: TRADING, fundsKnown: true, workspaceKnown: true };

describe('the order the contract admits', () => {
  it('is a LIMIT order for the DAY (PlaceOrderRequest: both are constants)', () => {
    expect(ORDER_TYPE).toBe('LIMIT');
    expect(TIME_IN_FORCE).toBe('DAY');
  });
});

describe('quantity: lots typed, shares sent (TKT-03)', () => {
  it.each([['1', '1'], ['5', '5'], ['250', '250'], ['999999999', '999999999']])('"%s" is valid, canonical "%s"', (text, lots) => {
    expect(parseLots(text)).toEqual({ state: 'valid', lots });
  });
  it('empty is "empty", not zero', () => expect(parseLots('')).toEqual({ state: 'empty' }));
  it.each(['1.5', '1,5', '0,5', '2.0'])('"%s" is refused (no fraction, never truncated to a whole number)', (text) => {
    const result = parseLots(text);
    expect(result.state).toBe('invalid');
    expect(result.error).toMatch(/bilangan bulat/);
  });
  it.each(['0', '00', '-1', '+1', ' 5', '5 ', '1e3', '٣', 'abc', '0x10', '05', '1000000000', 'Infinity', 'NaN'])('"%s" is refused and never repaired', (text) => {
    expect(parseLots(text).state).toBe('invalid');
  });
  it('shares are lots times the instrument\'s OWN lot size, exactly (BigInt): 5 lots of 100 = 500; of 1 = 5; of 25 = 125', () => {
    expect(sharesOf('5', 100)).toBe('500');
    expect(sharesOf('5', 1)).toBe('5');
    expect(sharesOf('5', 25)).toBe('125');
  });
  it('is exact beyond the float range (no float conversion): 999999999 lots of 9007199254740991 shares', () => {
    expect(sharesOf('999999999', 9007199254740991)).toBe('9007199245733791745259009');
  });
  it('no lot size, no conversion: null (nothing is assumed, 100 is never a default)', () => {
    expect(sharesOf('5', null)).toBeNull();
    expect(sharesOf('5', undefined)).toBeNull();
    expect(sharesOf('5', 0)).toBeNull();
    expect(sharesOf('5', 1.5)).toBeNull();
    expect(evaluateTicket({ ...base, instrument: { status: 'ACTIVE', lotSize: null } }).shares).toBeNull();
  });
  it('groups digits as text only', () => {
    expect(groupDigits('1000000')).toBe('1.000.000');
    expect(groupDigits('500')).toBe('500');
  });
});

describe('limit price: Money, exact, above zero; its shape only (TKT-01)', () => {
  it.each([['5.500', '5500.00'], ['5.500,50', '5500.50'], ['5500', '5500.00'], ['5500,5', '5500.50'], ['0,01', '0.01'], ['1.234.567', '1234567.00']])('"%s" is read as %s', (text, price) => {
    expect(parseLimitPrice(text)).toEqual({ state: 'valid', price });
  });
  it.each(['0', '0,00', '-5', '5.5', '5,123', '5e3', 'Rp5.500', '5 500', '5,5,5', '.5', ',5', 'abc', '1.2345.678'])('"%s" is refused (no rounding, no guess)', (text) => {
    expect(parseLimitPrice(text).state).toBe('invalid');
  });
  it.each([' 5.500', '5.500 ', '\t5500', '5500\n', '5.500,00,', '1E3', '5.500e0'])('Batch 13d: "%s" (whitespace, scientific notation, stray marks) is refused, never trimmed or repaired', (text) => {
    expect(parseLimitPrice(text).state).toBe('invalid');
  });
  it('Batch 13d: the largest accepted price has 13 integer digits and stays an exact string; one more digit is refused (no Number is built)', () => {
    expect(parseLimitPrice('9999999999999')).toEqual({ state: 'valid', price: '9999999999999.00' });
    expect(parseLimitPrice('10000000000000').state).toBe('invalid');
  });
  it('Batch 13d: formatted input is never silently reinterpreted: "5.500" is 5500 (and the reading says so), "5.5" is refused instead of becoming 5,5', () => {
    expect(evaluateTicket({ ...base, priceText: '5.500' }).priceHint).toBe('= Rp5.500,00 per lembar. Kelipatan Rp25,00.');
    expect(evaluateTicket({ ...base, priceText: '5.5' }).priceHint).toBe('Dalam rupiah.');
    expect(evaluateTicket({ ...base, priceText: '5.5' }).fieldErrors.price).toMatch(/koma untuk desimal/i);
  });
  it('an empty price is "empty"', () => expect(parseLimitPrice('')).toEqual({ state: 'empty' }));
  it('refuses an absurdly long price', () => expect(parseLimitPrice('9'.repeat(40)).state).toBe('invalid'));
  it('a price off its step is an error that names the step of THAT price level (TKT-01)', () => {
    expect(evaluateTicket({ ...base, priceText: '5.510' })).toMatchObject({ fieldErrors: { price: 'Di tingkat harga ini, harga harus kelipatan Rp25,00.' }, reviewEligible: false });
    expect(evaluateTicket({ ...base, priceText: '4.995' }).fieldErrors.price).toMatch(/kelipatan Rp10,00/);
    expect(evaluateTicket({ ...base, priceText: '4.990' }).fieldErrors.price).toBeNull();
    expect(evaluateTicket({ ...base, priceText: '150,50' }).fieldErrors.price).toMatch(/kelipatan Rp1,00/);
  });
  it('without the step rules the ticket says nothing of a step and lets the server decide', () => {
    const result = evaluateTicket({ ...base, priceText: '5.501', instrument: { status: 'ACTIVE', lotSize: 100, priceSteps: null } });
    expect(result).toMatchObject({ fieldErrors: { price: null }, priceHint: '= Rp5.501,00 per lembar.', reviewEligible: true });
  });
  it('today\'s limits are a hint, not a verdict, and only while the session runs (an order after the close has another day\'s limits)', () => {
    const today = { lowerLimit: '5075.00', upperLimit: '5625.00' };
    const far = evaluateTicket({ ...base, priceText: '9.000', today });
    expect(far.priceHint).toMatch(/Hari ini Rp5\.075,00 sampai Rp5\.625,00\./);
    expect(far.fieldErrors.price).toBeNull();
    expect(evaluateTicket({ ...base, quote: { tradingStatus: 'CLOSED' }, today }).priceHint).not.toMatch(/Hari ini/);
    expect(evaluateTicket({ ...base, today: { lowerLimit: null, upperLimit: null } }).priceHint).not.toMatch(/Hari ini/);
  });
});

describe('tradability: official fields only; unknown is never tradable (TKT-12)', () => {
  it('ACTIVE and TRADING is tradable', () => expect(tradabilityOf(ACTIVE, TRADING).state).toBe('tradable'));
  it.each(['SUSPENDED', 'DELISTED'])('instrument status %s is blocked whatever the quote says', (status) => {
    expect(tradabilityOf({ status, lotSize: 100 }, TRADING).state).toBe('blocked');
  });
  it.each(['HALTED', 'SUSPENDED'])('quote %s is blocked', (tradingStatus) => expect(tradabilityOf(ACTIVE, { tradingStatus }).state).toBe('blocked'));
  it('a closed session is "closed"; no quote and no instrument are unverified; an unknown instrument status is blocked; none is tradable', () => {
    expect(tradabilityOf(ACTIVE, { tradingStatus: 'CLOSED' }).state).toBe('closed');
    expect(tradabilityOf(ACTIVE, null).state).toBe('unverified');
    expect(tradabilityOf(ACTIVE, { tradingStatus: null }).state).toBe('unverified');
    expect(tradabilityOf(null, TRADING).state).toBe('unverified');
    expect(tradabilityOf({ status: 'WEIRD' }, TRADING).state).toBe('blocked');
  });
});

describe('when a review may be ASKED for (whether the order is possible is the server\'s answer)', () => {
  it('everything well formed, on its step, tradable, account known: eligible, with nothing missing', () => {
    expect(evaluateTicket(base)).toMatchObject({ fieldsValid: true, reviewEligible: true, shares: '500', sharesReading: '5 lot = 500 lembar.', requirements: [], notes: [] });
  });
  it.each([
    ['an empty price', { priceText: '' }], ['a malformed price', { priceText: 'x' }], ['empty lots', { lotsText: '' }], ['a fraction of a lot', { lotsText: '1.5' }],
    ['no account or run', { workspaceKnown: false }], ['no instrument', { instrument: null }], ['no lot size', { instrument: { ...ACTIVE, lotSize: null } }],
    ['a suspended instrument', { instrument: { ...ACTIVE, status: 'SUSPENDED' } }], ['a halted session', { quote: { tradingStatus: 'HALTED' } }],
    ['more than can be sold', { side: 'SELL', sellable: { kind: 'known', value: 400 } }],
  ])('%s: not eligible', (_name, over) => expect(evaluateTicket({ ...base, ...over }).reviewEligible).toBe(false));
  it('a closed session, a missing quote and an unknown buying power do not close the review: they are notes, and the server answers', () => {
    expect(evaluateTicket({ ...base, quote: { tradingStatus: 'CLOSED' } })).toMatchObject({ reviewEligible: true, notes: [expect.stringMatching(/menunggu sampai sesi dibuka/)] });
    expect(evaluateTicket({ ...base, quote: null })).toMatchObject({ reviewEligible: true, notes: [expect.stringMatching(/sesi perdagangan belum tersedia/)] });
    expect(evaluateTicket({ ...base, fundsKnown: false })).toMatchObject({ reviewEligible: true, notes: [expect.stringMatching(/Daya beli belum dapat dibaca/)] });
    expect(evaluateTicket({ ...base, side: 'SELL', fundsKnown: false }).notes.join(' ')).toMatch(/yang bisa dijual belum dapat dibaca/);
  });
  it('empty fields have no error yet', () => {
    expect(evaluateTicket({ ...base, priceText: '', lotsText: '' })).toMatchObject({ fieldErrors: { price: null, lots: null }, fieldsValid: false });
  });
  it('says what keeps the review closed: no account or run, no lot size', () => {
    const text = evaluateTicket({ ...base, workspaceKnown: false, instrument: { ...ACTIVE, lotSize: null } }).requirements.join(' | ');
    expect(text).toMatch(/Akun dan periode/);
    expect(text).toMatch(/Ukuran lot/);
  });
});

describe('Beli and Jual use their own rule (never the other\'s)', () => {
  it('SELL: more shares than the contract\'s sellable quantity is an error on the lots; exactly the sellable quantity is not', () => {
    const sellable = { kind: 'known', value: 700 };
    expect(evaluateTicket({ ...base, side: 'SELL', lotsText: '8', sellable }).fieldErrors.lots).toMatch(/melebihi/);
    expect(evaluateTicket({ ...base, side: 'SELL', lotsText: '7', sellable }).fieldErrors.lots).toBeNull();
  });
  it('SELL with an unknown sellable quantity says nothing about the amount (null is not zero)', () => {
    expect(evaluateTicket({ ...base, side: 'SELL', lotsText: '8', sellable: { kind: 'unknown' } }).fieldErrors.lots).toBeNull();
  });
  it('SELL with a KNOWN zero sellable quantity refuses any amount', () => {
    expect(evaluateTicket({ ...base, side: 'SELL', lotsText: '1', sellable: { kind: 'known', value: 0 } }).fieldErrors.lots).toMatch(/melebihi/);
  });
  it('BUY never uses the holdings rule: the same amount is not an error for BUY even when the sellable quantity is known and smaller', () => {
    expect(evaluateTicket({ ...base, side: 'BUY', lotsText: '8', sellable: { kind: 'known', value: 700 } }).fieldErrors.lots).toBeNull();
  });
  it('no value, fee or total is computed: the evaluation has no such field', () => {
    expect(Object.keys(evaluateTicket(base)).sort()).toEqual(['fieldErrors', 'fieldsValid', 'lots', 'notes', 'price', 'priceHint', 'requirements', 'reviewEligible', 'shares', 'sharesReading', 'tradability']);
  });
});

describe('what a request can carry (TKT-19)', () => {
  it('a quantity that a JSON number cannot carry exactly is refused: above 2^53-1 shares; at the limit it is allowed', () => {
    expect(MAX_ORDER_SHARES).toBe(9007199254740991n);
    const huge = { ...ACTIVE, lotSize: 9007199254740991 };
    expect(evaluateTicket({ ...base, lotsText: '2', instrument: huge })).toMatchObject({ fieldErrors: { lots: expect.stringMatching(/terlalu besar/) }, reviewEligible: false });
    expect(evaluateTicket({ ...base, lotsText: '1', instrument: huge }).fieldErrors.lots).toBeNull();
  });
});

describe('the most lots a side can take ("Maks. dana" / "Maks. dimiliki")', () => {
  const buy = { side: 'BUY', price: '5500.00', lotSize: 100, buyingPower: '3427155.50' };
  it('BUY: buying power ÷ (limit price × lot size), rounded down, fees left to the server', () => {
    expect(maxLotsOf(buy)).toEqual({ state: 'ready', lots: '6' });
    expect(maxLotsOf({ ...buy, buyingPower: '1100000.00' })).toEqual({ state: 'ready', lots: '2' });
    expect(maxLotsOf({ ...buy, buyingPower: '1099999.99' })).toEqual({ state: 'ready', lots: '1' }); // one sen short of two lots: never rounded up
  });
  it('BUY: needs a limit price first, and a buying power that is known; less than one lot is "none", never zero lots', () => {
    expect(maxLotsOf({ ...buy, price: null })).toEqual({ state: 'needPrice' });
    expect(maxLotsOf({ ...buy, price: '0.00' })).toEqual({ state: 'needPrice' });
    expect(maxLotsOf({ ...buy, buyingPower: null })).toEqual({ state: 'unknown' });
    expect(maxLotsOf({ ...buy, buyingPower: '3.427.155,50' })).toEqual({ state: 'unknown' }); // only canonical Money is read
    expect(maxLotsOf({ ...buy, buyingPower: '549999.99' })).toEqual({ state: 'none' });
    expect(maxLotsOf({ ...buy, buyingPower: '0.00' })).toEqual({ state: 'none' });
    expect(maxLotsOf({ ...buy, buyingPower: '-10.00' })).toEqual({ state: 'none' });
  });
  it('SELL: the sellable quantity ÷ lot size, rounded down; the price is not needed', () => {
    const sell = { side: 'SELL', price: null, lotSize: 100 };
    expect(maxLotsOf({ ...sell, sellable: { kind: 'known', value: 700 } })).toEqual({ state: 'ready', lots: '7' });
    expect(maxLotsOf({ ...sell, sellable: { kind: 'known', value: 750 } })).toEqual({ state: 'ready', lots: '7' }); // 50 odd shares are not a lot
    expect(maxLotsOf({ ...sell, sellable: { kind: 'known', value: 99 } })).toEqual({ state: 'none' });
    expect(maxLotsOf({ ...sell, sellable: { kind: 'known', value: 0 } })).toEqual({ state: 'none' });
    expect(maxLotsOf({ ...sell, sellable: { kind: 'unknown' } })).toEqual({ state: 'unknown' });
    expect(maxLotsOf(sell)).toEqual({ state: 'unknown' });
  });
  it('an unknown lot size gives no figure on either side', () => {
    expect(maxLotsOf({ ...buy, lotSize: null })).toEqual({ state: 'unknown' });
    expect(maxLotsOf({ side: 'SELL', price: null, lotSize: 0, sellable: { kind: 'known', value: 700 } })).toEqual({ state: 'unknown' });
  });
  it('is capped at what the field and an order request can carry, so the button never writes an amount the ticket refuses', () => {
    const most = maxLotsOf({ side: 'BUY', price: '1.00', lotSize: 1, buyingPower: '99999999999999999.00' });
    expect(most).toEqual({ state: 'ready', lots: '999999999' });
    expect(parseLots(most.lots).state).toBe('valid');
    expect(maxLotsOf({ side: 'SELL', price: null, lotSize: 9007199254740991, sellable: { kind: 'known', value: 9007199254740991 } })).toEqual({ state: 'ready', lots: '1' });
  });
  it('what it writes passes the ticket checks: the SELL maximum is not over the sellable quantity', () => {
    const sellable = { kind: 'known', value: 750 };
    const most = maxLotsOf({ side: 'SELL', price: null, lotSize: 100, sellable });
    expect(evaluateTicket({ ...base, side: 'SELL', lotsText: most.lots, sellable }).fieldErrors.lots).toBeNull();
  });
});
