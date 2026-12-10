/**
 * Watchlist routes (signed-in user, own lists only).
 *
 *   GET    /api/v1/watchlists                                  my lists with items and newest quotes
 *   POST   /api/v1/watchlists                                  body: { "name": "Bank favorit" }
 *   DELETE /api/v1/watchlists/:watchlistId                     remove a list and its items
 *   POST   /api/v1/watchlists/:watchlistId/items               body: { "instrumentId": 1 }
 *          201 = added; 200 = it was already in the list
 *   DELETE /api/v1/watchlists/:watchlistId/items/:instrumentId 204 (also when it was not there)
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { boundedText, idParam, safeId } from '../../shared/schemas.js';

const listParams = z.object({ watchlistId: idParam }).strict();
const itemParams = z.object({ watchlistId: idParam, instrumentId: idParam }).strict();
const createBody = z.object({ name: boundedText({ max: 80 }) }).strict();
const addItemBody = z.object({ instrumentId: safeId }).strict();

export function createWatchlistsRouter({ watchlistsService, authenticate }) {
  const router = Router();

  router.get('/watchlists', authenticate, async (req, res) => {
    res.json({ data: await watchlistsService.listMyWatchlists(req.auth.userId) });
  });

  router.post('/watchlists', authenticate, validate({ body: createBody }), async (req, res) => {
    const list = await watchlistsService.createWatchlist({ userId: req.auth.userId, name: req.valid.body.name });
    res.status(201).location(`/api/v1/watchlists/${list.watchlistId}`).json(list);
  });

  router.delete('/watchlists/:watchlistId', authenticate, validate({ params: listParams }), async (req, res) => {
    await watchlistsService.deleteWatchlist({ userId: req.auth.userId, ...req.valid.params });
    res.status(204).end();
  });

  router.post('/watchlists/:watchlistId/items', authenticate, validate({ params: listParams, body: addItemBody }), async (req, res) => {
    const result = await watchlistsService.addItem({ userId: req.auth.userId, ...req.valid.params, ...req.valid.body });
    res.status(result.created ? 201 : 200).json(result.item);
  });

  router.delete('/watchlists/:watchlistId/items/:instrumentId', authenticate, validate({ params: itemParams }), async (req, res) => {
    await watchlistsService.removeItem({ userId: req.auth.userId, ...req.valid.params });
    res.status(204).end();
  });

  return router;
}
