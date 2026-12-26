import { deepFreeze } from './freeze.js';

/**
 * Four fictional instruments (schema Instrument, list form). Names are invented; the codes and names are those of the database seed (database_template), so the demo and the real app show the same companies.
 *
 * ASUMSI: venueCode "SIMX" is invented (no example in the contract).
 * lotSize 100 and settlementDays 2 follow the guides (100 shares per lot, T+2).
 */
export const instruments = deepFreeze([
  { instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'ACTIVE', assetType: 'EQUITY', currency: 'IDR', venueCode: 'SIMX', lotSize: 100, settlementDays: 2 },
  { instrumentId: 2, symbol: 'BMDK', name: 'PT Bank Mandala Kencana Tbk (SIM)', status: 'ACTIVE', assetType: 'EQUITY', currency: 'IDR', venueCode: 'SIMX', lotSize: 100, settlementDays: 2 },
  { instrumentId: 3, symbol: 'TLNK', name: 'PT Telenusa Indonesia Tbk (SIM)', status: 'ACTIVE', assetType: 'EQUITY', currency: 'IDR', venueCode: 'SIMX', lotSize: 100, settlementDays: 2 },
  { instrumentId: 4, symbol: 'PNGN', name: 'PT Pangan Nusantara Tbk (SIM)', status: 'ACTIVE', assetType: 'EQUITY', currency: 'IDR', venueCode: 'SIMX', lotSize: 100, settlementDays: 2 },
]);

/** The price steps in force for every instrument: the example of the contract (schema PriceStepRules). */
export const PRICE_STEP_RULES = deepFreeze({ bands: [{ below: 200, tick: 1 }, { below: 500, tick: 2 }, { below: 2000, tick: 5 }, { below: 5000, tick: 10 }, { tick: 25 }] });

/** The step of each instrument at its price level, for the generated prices. The tests check it against the rules above. */
export const TICK_SIZES = deepFreeze({ 1: '25.00', 2: '5.00', 3: '5.00', 4: '10.00' });

export function findInstrument(instrumentId) {
  return instruments.find((item) => item.instrumentId === instrumentId) ?? null;
}
