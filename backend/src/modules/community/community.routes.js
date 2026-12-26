/**
 * Community routes (signed in). Reading works for every signed-in user; writing is for customers
 * with a public profile. All text is plain text (see `cleanText` in shared/text.js).
 *
 * Profiles
 *   GET    /api/v1/me/profile                     my public profile (404 PROFILE_NOT_FOUND before I make one)
 *   PUT    /api/v1/me/profile                     body: { handle, displayName, bio? }   201 created / 200 changed
 *   GET    /api/v1/profiles/:handle               a public profile with counts and my follow/block state
 *   GET    /api/v1/profiles/:handle/posts         its published posts, newest first
 *   GET    /api/v1/profiles/:handle/followers     who follows it, newest first, with my follow state for each
 *   GET    /api/v1/profiles/:handle/following     whom it follows, the same way
 *   PUT    /api/v1/profiles/:handle/follow        follow (again: no change)      DELETE: unfollow
 *   PUT    /api/v1/profiles/:handle/block         block (also ends follows)      DELETE: unblock
 *
 * Posts
 *   GET    /api/v1/community/topics               active topics
 *   GET    /api/v1/feed?scope=all|following&topic=&page=&pageSize=
 *   POST   /api/v1/posts                          body: post content + topics? + symbols? + attachments? + researchLinks?
 *   GET    /api/v1/posts/:postId
 *   GET    /api/v1/posts/:postId/attachments/:attachmentId   an attached image (shown inline) or PDF (download)
 *   PUT    /api/v1/posts/:postId                  body: { expectedRevisionNo, ...content }   a new revision
 *   DELETE /api/v1/posts/:postId                  the author deletes their post or reply (204)
 *   GET    /api/v1/posts/:postId/revisions        every revision, oldest first
 *   GET    /api/v1/posts/:postId/replies          oldest first
 *   POST   /api/v1/posts/:postId/replies          body: { body, conflictDisclosure }
 *   PUT    /api/v1/posts/:postId/reaction         body: { type: LIKE | USEFUL }   DELETE: remove mine
 *   POST   /api/v1/posts/:postId/reports          body: { revisionNo, reasonCode, detail? }
 *
 * Attachments (slice D2): upload the file first (POST /api/v1/uploads), then send its id in
 * `attachments`. `researchLinks`: [{ documentId, versionNo, relationship: SUPPORTS | DISCUSSES | DISPUTES }].
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { pageQuerySchema, pageResponse } from '../../shared/pagination.js';
import { sendFileStream } from '../../shared/http.js';
import { idParam, plainText, safeId } from '../../shared/schemas.js';
import { LINK_RELATIONSHIPS } from '../research/research.rules.js';
import { REPORT_REASONS } from '../moderation/moderation.rules.js';
import {
  MAX_ATTACHMENTS_PER_POST,
  MAX_RESEARCH_LINKS_PER_POST,
  MAX_SYMBOLS_PER_POST,
  MAX_TOPICS_PER_POST,
  PROFILE_COVERS,
  REACTION_TYPES,
} from './community.rules.js';

const unique = (list) => new Set(list).size === list.length;
const topics = z
  .array(z.string().regex(/^[a-z0-9-]{1,60}$/, 'Use a topic slug, for example "perbankan".'))
  .max(MAX_TOPICS_PER_POST)
  .refine(unique, 'Each topic once.');
const symbols = z
  .array(z.string().regex(/^[A-Z0-9]{1,12}$/, 'Use a stock code, for example "BNSA".'))
  .max(MAX_SYMBOLS_PER_POST)
  .refine(unique, 'Each stock once.');
const attachments = z.array(safeId).max(MAX_ATTACHMENTS_PER_POST).refine(unique, 'Each file once.');
const researchLinks = z
  .array(z.object({ documentId: safeId, versionNo: safeId, relationship: z.enum(LINK_RELATIONSHIPS) }).strict())
  .max(MAX_RESEARCH_LINKS_PER_POST)
  .refine((links) => unique(links.map((l) => `${l.documentId}/${l.versionNo}`)), 'Each research version once.');

const body = plainText({ max: 3000, required: true });
const conflictDisclosure = plainText({ max: 500, required: true });
const postFields = {
  title: plainText({ max: 150, maxBytes: 200 }),
  body,
  thesis: plainText({ max: 1000 }),
  riskStatement: plainText({ max: 1000 }),
  evidenceText: plainText({ max: 2000 }),
  investmentHorizon: plainText({ max: 100, maxBytes: 200 }),
  conflictDisclosure,
  sponsorName: plainText({ max: 100, maxBytes: 200 }),
  topics: topics.optional(),
  symbols: symbols.optional(),
  attachments: attachments.optional(),
  researchLinks: researchLinks.optional(),
};
const createBody = z.object(postFields).strict();
const editBody = z.object({ ...postFields, expectedRevisionNo: z.number().int().min(1).max(1000000) }).strict();
const replyBody = z.object({ body, conflictDisclosure }).strict();
const profileBody = z
  .object({
    handle: z.string().trim().toLowerCase().max(40),
    displayName: plainText({ max: 80, maxBytes: 80, required: true }),
    bio: plainText({ max: 500 }),
    // Left out: the cover stays as it is. null: the app picks one from the handle.
    coverCode: z.enum(PROFILE_COVERS).nullable().optional(),
  })
  .strict();
const reactionBody = z.object({ type: z.enum(REACTION_TYPES) }).strict();
const reportBody = z
  .object({
    revisionNo: z.number().int().min(1).max(1000000),
    reasonCode: z.enum(REPORT_REASONS),
    detail: plainText({ max: 1000 }),
  })
  .strict();

const handleParams = z.object({ handle: z.string().toLowerCase().regex(/^[a-z0-9_]{1,40}$/) }).strict();
const postParams = z.object({ postId: idParam }).strict();
const feedQuery = pageQuerySchema
  .extend({ scope: z.enum(['all', 'following']).default('all'), topic: z.string().regex(/^[a-z0-9-]{1,60}$/).optional() })
  .strict();

const attachmentParams = z.object({ postId: idParam, attachmentId: idParam }).strict();

/** Splits a validated post body into the revision content, the tags and the attached things. */
function splitPost({ topics: postTopics, symbols: postSymbols, attachments: files, researchLinks: links, expectedRevisionNo, ...content }) {
  return { content, topics: postTopics, symbols: postSymbols, attachments: files, researchLinks: links, expectedRevisionNo };
}

/**
 * Sends an attachment. Images are shown inline, but with a CSP that allows nothing and a sandbox,
 * so even a crafted file cannot run anything; PDFs are always a download.
 */
function sendAttachment(res, file) {
  const isImage = file.type.startsWith('image/');
  return sendFileStream(res, file, {
    'Content-Type': file.type,
    'Content-Disposition': isImage ? 'inline' : 'attachment; filename="lampiran.pdf"',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Document-SHA256': file.sha256,
  });
}

export function createCommunityRouter({ communityService, moderationService, authenticate }) {
  const router = Router();
  const who = (req) => ({ userId: req.auth.userId, role: req.auth.role });

  // ---------------------------------------------------------------- profiles

  router.get('/me/profile', authenticate, async (req, res) => {
    res.json(await communityService.getMyProfile(who(req)));
  });

  router.put('/me/profile', authenticate, validate({ body: profileBody }), async (req, res) => {
    const { created, profile } = await communityService.saveMyProfile({ ...who(req), ...req.valid.body });
    if (created) res.status(201).location(`/api/v1/profiles/${profile.handle}`);
    res.json(profile);
  });

  router.get('/profiles/:handle', authenticate, validate({ params: handleParams }), async (req, res) => {
    res.json(await communityService.getProfile({ ...who(req), ...req.valid.params }));
  });

  router.get('/profiles/:handle/posts', authenticate, validate({ params: handleParams, query: pageQuerySchema }), async (req, res) => {
    const { page, pageSize } = req.valid.query;
    const result = await communityService.profilePosts({ ...who(req), ...req.valid.params, page: { page, pageSize } });
    res.json(pageResponse(result.data, { page, pageSize }, result.total));
  });

  for (const list of ['followers', 'following']) {
    router.get(`/profiles/:handle/${list}`, authenticate, validate({ params: handleParams, query: pageQuerySchema }), async (req, res) => {
      const page = req.valid.query;
      const result = await communityService.listFollows({ ...who(req), ...req.valid.params, list, page });
      res.json(pageResponse(result.data, page, result.total));
    });
  }

  for (const [path, add, remove] of [
    ['follow', 'follow', 'unfollow'],
    ['block', 'block', 'unblock'],
  ]) {
    router.put(`/profiles/:handle/${path}`, authenticate, validate({ params: handleParams }), async (req, res) => {
      res.json(await communityService[add]({ ...who(req), ...req.valid.params }));
    });
    router.delete(`/profiles/:handle/${path}`, authenticate, validate({ params: handleParams }), async (req, res) => {
      res.json(await communityService[remove]({ ...who(req), ...req.valid.params }));
    });
  }

  // ---------------------------------------------------------------- posts

  router.get('/community/topics', authenticate, async (_req, res) => {
    res.json({ data: await communityService.listTopics() });
  });

  router.get('/feed', authenticate, validate({ query: feedQuery }), async (req, res) => {
    const { page, pageSize, scope, topic } = req.valid.query;
    const result = await communityService.feed({ ...who(req), scope, topic, page: { page, pageSize } });
    res.json({ ...pageResponse(result.data, { page, pageSize }, result.total), scope });
  });

  router.post('/posts', authenticate, validate({ body: createBody }), async (req, res) => {
    const post = await communityService.createPost({ ...who(req), ...splitPost(req.valid.body) });
    res.status(201).location(`/api/v1/posts/${post.postId}`).json(post);
  });

  router.get('/posts/:postId', authenticate, validate({ params: postParams }), async (req, res) => {
    res.json(await communityService.getPost({ ...who(req), ...req.valid.params }));
  });

  router.get('/posts/:postId/attachments/:attachmentId', authenticate, validate({ params: attachmentParams }), async (req, res) => {
    await sendAttachment(res, await communityService.downloadAttachment({ ...who(req), ...req.valid.params }));
  });

  router.put('/posts/:postId', authenticate, validate({ params: postParams, body: editBody }), async (req, res) => {
    res.json(await communityService.editPost({ ...who(req), ...req.valid.params, ...splitPost(req.valid.body) }));
  });

  router.delete('/posts/:postId', authenticate, validate({ params: postParams }), async (req, res) => {
    await communityService.deletePost({ ...who(req), ...req.valid.params });
    res.status(204).end();
  });

  router.get('/posts/:postId/revisions', authenticate, validate({ params: postParams }), async (req, res) => {
    res.json(await communityService.listRevisions({ ...who(req), ...req.valid.params }));
  });

  router.get('/posts/:postId/replies', authenticate, validate({ params: postParams, query: pageQuerySchema }), async (req, res) => {
    const { page, pageSize } = req.valid.query;
    const result = await communityService.listReplies({ ...who(req), ...req.valid.params, page: { page, pageSize } });
    res.json(pageResponse(result.data, { page, pageSize }, result.total));
  });

  router.post('/posts/:postId/replies', authenticate, validate({ params: postParams, body: replyBody }), async (req, res) => {
    const reply = await communityService.reply({ ...who(req), ...req.valid.params, content: req.valid.body });
    res.status(201).location(`/api/v1/posts/${reply.postId}`).json(reply);
  });

  router.put('/posts/:postId/reaction', authenticate, validate({ params: postParams, body: reactionBody }), async (req, res) => {
    res.json(await communityService.react({ ...who(req), ...req.valid.params, reactionType: req.valid.body.type }));
  });

  router.delete('/posts/:postId/reaction', authenticate, validate({ params: postParams }), async (req, res) => {
    res.json(await communityService.unreact({ ...who(req), ...req.valid.params }));
  });

  router.post('/posts/:postId/reports', authenticate, validate({ params: postParams, body: reportBody }), async (req, res) => {
    res.status(201).json(await moderationService.report({ ...who(req), ...req.valid.params, ...req.valid.body }));
  });

  return router;
}
