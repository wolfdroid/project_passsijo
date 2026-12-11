/**
 * Market data routes (signed-in users).
 *
 *   GET /api/v1/instruments                        list, paged
 *   GET /api/v1/instruments/:instrumentId          one instrument with its current trading rules
 *   GET /api/v1/instruments/:instrumentId/quote    newest synthetic quote, with a stale flag
 *   GET /api/v1/instruments/:instrumentId/bars     daily bars between two dates (at most 366 days)
 *   GET /api/v1/market/sessions/today              today's trading day and intraday phases
 *   GET /api/v1/market/indices                     newest level of each index, with a stale flag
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

export function createMarketRouter({ controller, authenticate }) {
  const router = Router();
  router.get('/instruments', authenticate, validate({ query: pageQuerySchema }), controller.listInstruments);
  router.get('/instruments/:instrumentId', authenticate, validate({ params: instrumentParams }), controller.getInstrument);
  router.get('/instruments/:instrumentId/quote', authenticate, validate({ params: instrumentParams }), controller.getQuote);
  router.get('/instruments/:instrumentId/bars', authenticate, validate({ params: instrumentParams, query: barsQuery }), controller.getBars);
  router.get('/market/sessions/today', authenticate, controller.getTodaySession);
  router.get('/market/indices', authenticate, controller.listIndices);
  return router;
}
