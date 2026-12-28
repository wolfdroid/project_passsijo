/**
 * HTTP layer for market data.
 */
import { pageResponse } from '../../shared/pagination.js';

export function createMarketController({ marketService }) {
  return {
    /** GET /instruments?page=&pageSize=&q= */
    async listInstruments(req, res) {
      const query = req.valid.query;
      const { data, total } = await marketService.listInstruments(query);
      res.json(pageResponse(data, query, total));
    },

    /** GET /instruments/:instrumentId */
    async getInstrument(req, res) {
      res.json(await marketService.getInstrument(req.valid.params.instrumentId));
    },

    /** GET /instruments/:instrumentId/quote */
    async getQuote(req, res) {
      res.json(await marketService.getLatestQuote(req.valid.params.instrumentId));
    },

    /** GET /instruments/:instrumentId/bars?from=&to= */
    async getBars(req, res) {
      res.json(await marketService.getBars(req.valid.params.instrumentId, req.valid.query));
    },

    /** GET /instruments/:instrumentId/minute-bars */
    async getMinuteBars(req, res) {
      res.json(await marketService.getMinuteBars(req.valid.params.instrumentId));
    },

    /** GET /market/indices/:indexId/bars?from=&to= */
    async getIndexBars(req, res) {
      res.json(await marketService.getIndexBars(req.valid.params.indexId, req.valid.query));
    },

    /** GET /market/summary?sessionDate= */
    async getMarketSummary(req, res) {
      res.json(await marketService.getMarketSummary(req.valid.query));
    },

    /** GET /market/indices */
    async listIndices(_req, res) {
      res.json(await marketService.listIndices());
    },

    /** GET /market/sessions/today */
    async getTodaySession(_req, res) {
      res.json(await marketService.getTodaySession());
    },
  };
}
