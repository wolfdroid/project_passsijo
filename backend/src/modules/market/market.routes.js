/**
 * Market data routes (signed-in users).
 *
 *   GET /api/v1/instruments                        list, paged, with each stock's newest day; ?q= searches
 *   GET /api/v1/instruments/:instrumentId          one instrument with its current trading rules
 *   GET /api/v1/instruments/:instrumentId/quote    newest synthetic quote, with a stale flag
 *   GET /api/v1/instruments/:instrumentId/bars     daily bars between two dates (at most 366 days)
 *   GET /api/v1/instruments/:instrumentId/minute-bars  one-minute bars of the newest day with prices
 *   GET /api/v1/market/sessions/today              today's trading day and intraday phases
 *   GET /api/v1/market/indices                     newest level of each index, with a stale flag
 *   GET /api/v1/market/indices/:indexId/bars       daily levels of one index (at most 366 days)
 *   GET /api/v1/market/summary                     rising / falling / unchanged stocks and totals of one day
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { pageQuerySchema } from '../../shared/pagination.js';
import { idParam } from '../../shared/schemas.js';

const instrumentParams = z.object({ instrumentId: idParam }).strict();
// Jakarta calendar dates. Both optional: the default is the 30 days up to today.
const barDate = z.iso.date().refine((date) => date >= '1900-01-01', 'Use a date from 1900 on.');
const barsQuery = z.object({ from: barDate.optional(), to: barDate.optional() }).strict();
const indexParams = z.object({ indexId: idParam }).strict();
const summaryQuery = z.object({ sessionDate: barDate.optional() }).strict();
// Search: a code or part of a name. Letters, digits, spaces and . & - ( ) only, 1 to 50 characters.
const instrumentListQuery = pageQuerySchema.extend({
  q: z
    .string()
    .trim()
    .min(1, 'Type at least one character.')
    .max(50)
    .regex(/^[\p{L}\p{N} .&()-]+$/u, 'Use letters, digits, spaces or . & - ( ).')
    .optional(),
});

export function createMarketRouter({ controller, authenticate }) {
  const router = Router();
  router.get('/instruments', authenticate, validate({ query: instrumentListQuery }), controller.listInstruments);
  router.get('/instruments/:instrumentId', authenticate, validate({ params: instrumentParams }), controller.getInstrument);
  router.get('/instruments/:instrumentId/quote', authenticate, validate({ params: instrumentParams }), controller.getQuote);
  router.get('/instruments/:instrumentId/bars', authenticate, validate({ params: instrumentParams, query: barsQuery }), controller.getBars);
  router.get('/instruments/:instrumentId/minute-bars', authenticate, validate({ params: instrumentParams }), controller.getMinuteBars);
  router.get('/market/sessions/today', authenticate, controller.getTodaySession);
  router.get('/market/indices', authenticate, controller.listIndices);
  router.get('/market/indices/:indexId/bars', authenticate, validate({ params: indexParams, query: barsQuery }), controller.getIndexBars);
  router.get('/market/summary', authenticate, validate({ query: summaryQuery }), controller.getMarketSummary);
  return router;
}
