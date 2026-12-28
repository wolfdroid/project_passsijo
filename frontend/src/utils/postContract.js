import { translate, wordsIn } from '../i18n/translate.js';
import { POST_CONTRACT_MESSAGES } from './postContractMessages.js';
import { normalizePost, normalizePostPage } from './profileContract.js';
import { utf8ByteLength } from './textLimits.js';

/**
 * Pure helpers for writing and reading posts and replies: the checked answers of the post routes, and the checks of what the customer types.
 * Source of the contract: backend/docs/openapi.yaml (read only): PostRequest, ReplyRequest, CommunityPost, PostPage, and the topics route. The shape of one post is in profileContract.js.
 *
 * An edit REPLACES the text of a post: a text field that is left out becomes empty on the server, so every text field is always sent. Topics, stocks, attachments and research links are kept when they are left out.
 *
 * No React, no store, no network.
 */

export const FEED_SCOPES = Object.freeze(['all', 'following']);
export const MAX_TOPICS = 3;
export const MAX_SYMBOLS = 5;

/**
 * A post has at most ONE picture and ONE PDF in this app. Each is uploaded first (POST /uploads, the raw file) and then named by its file id.
 * The sizes are the backend's defaults (UPLOAD_IMAGE_MAX_BYTES, UPLOAD_PDF_MAX_BYTES): a server with another limit says so itself (413 FILE_TOO_LARGE).
 * shortcut: one picture and one PDF where the contract allows 4 files of any kind, take a list of files when writers ask for more.
 */
export const IMAGE_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp']);
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const PDF_TYPE = 'application/pdf';
export const PDF_MAX_BYTES = 10 * 1024 * 1024;
export const POST_FILE_TYPES = Object.freeze([...IMAGE_TYPES, PDF_TYPE]);
export const MAX_RESEARCH_LINKS = 3;

/**
 * What is wrong with a chosen file before it is sent, or null. The server looks at the bytes themselves; this only spares a wasted upload.
 * @param {{ type: string, size: number }} file
 * @param {string} [language] src/i18n
 */
const checkFile = (kind, types, maxBytes) => (file, language = 'id') => {
  const say = wordsIn(POST_CONTRACT_MESSAGES, language);
  if (!types.includes(String(file?.type ?? '').toLowerCase())) return say(`${kind}.type`);
  if (!(file.size > 0)) return say(`${kind}.empty`);
  if (file.size > maxBytes) return say(`${kind}.tooLarge`);
  return null;
};
export const checkImageFile = checkFile('image', IMAGE_TYPES, IMAGE_MAX_BYTES);
export const checkPdfFile = checkFile('pdf', [PDF_TYPE], PDF_MAX_BYTES);

/** Limits of the contract, in characters AND in UTF-8 bytes (an emoji counts as four). `label` is the Indonesian name (the mock API uses it); fieldLabel gives it in a language. */
export const POST_LIMITS = Object.freeze({
  title: { label: 'Judul', max: 150, maxBytes: 200 },
  body: { label: 'Isi', max: 3000, maxBytes: 4000 },
  thesis: { label: 'Tesis', max: 1000, maxBytes: 4000 },
  evidenceText: { label: 'Bukti', max: 2000, maxBytes: 4000 },
  riskStatement: { label: 'Risiko', max: 1000, maxBytes: 4000 },
  investmentHorizon: { label: 'Jangka waktu', max: 100, maxBytes: 200 },
  conflictDisclosure: { label: 'Kepentingan penulis', max: 500, maxBytes: 4000 },
  sponsorName: { label: 'Nama sponsor', max: 100, maxBytes: 200 },
});

const TEXT_FIELDS = Object.keys(POST_LIMITS);
const REPLY_FIELDS = ['body', 'conflictDisclosure'];
const REQUIRED = ['body', 'conflictDisclosure'];

/** The name of a field of a post in a language (src/i18n). */
export const fieldLabel = (field, language = 'id') => translate(POST_CONTRACT_MESSAGES, language, `field.${field}`);
const TOPIC_SLUG = /^[a-z0-9-]{1,60}$/;
/** The stock codes the server takes; whether such a stock exists is the server's answer. */
const SYMBOL = /^[A-Z0-9]{1,12}$/;

/** True for a topic that may stand in an address (and so may be asked for). */
export const isTopicSlug = (value) => typeof value === 'string' && TOPIC_SLUG.test(value);

function fail(message) {
  throw new TypeError(`Invalid post data: ${message}`);
}

/** GET /feed: one page of published top-level posts. */
export function normalizeFeedPage(body) {
  const answer = normalizePostPage(body);
  if (answer.posts.some((post) => post.parentPostId !== null || post.status !== 'PUBLISHED')) fail('the feed holds published posts only');
  return answer;
}

/** GET /posts/{id}/replies: one page, oldest first. */
export function normalizeReplies(body, postId) {
  const answer = normalizePostPage(body);
  if (answer.posts.some((post) => post.parentPostId !== postId)) fail('a reply to another post');
  return answer;
}

/** GET /posts/{id}, and the answer to an edit. */
export function normalizeOnePost(body, postId) {
  const post = normalizePost(body);
  return post.postId === postId ? post : fail('another post');
}

/** The answer to writing: my own new post (`parentPostId` null), or my own new reply to that post. */
export function normalizeWritten(body, parentPostId) {
  const post = normalizePost(body);
  return post.isMine && post.parentPostId === parentPostId ? post : fail('not what was written');
}

/** GET /community/topics. */
export function normalizeTopics(body) {
  if (!Array.isArray(body?.data)) fail('topics must be a list');
  return body.data.map((topic) => (isTopicSlug(topic?.slug) && typeof topic.name === 'string' && topic.name.length <= 400 ? { slug: topic.slug, name: topic.name } : fail('topic')));
}

const typed = (value) => value ?? '';

/** The form of a post as text boxes: empty, or filled with a post that is edited. */
export const toPostInput = (post = null) => ({
  ...Object.fromEntries(TEXT_FIELDS.map((field) => [field, typed(post?.[field])])),
  topics: post ? post.topics.map((topic) => topic.slug) : [],
  symbols: post ? post.symbols.join(', ') : '',
  researchLinks: post ? post.researchLinks.filter((link) => link.documentId !== null && link.versionNo !== null) : [], // one that is no longer available can not be cited again
});
export const toReplyInput = (reply = null) => Object.fromEntries(REPLY_FIELDS.map((field) => [field, typed(reply?.[field])]));

/** "dema, DEMB" -> ["DEMA", "DEMB"], each once. */
export const parseSymbols = (text) => [...new Set(text.toUpperCase().split(/[\s,;]+/).filter(Boolean))];

function checkTexts(input, fields, language) {
  const say = wordsIn(POST_CONTRACT_MESSAGES, language);
  const body = {};
  const errors = {};
  for (const field of fields) {
    const { max, maxBytes } = POST_LIMITS[field];
    const text = input[field].normalize('NFC').replace(/\r\n?/g, '\n').trim();
    body[field] = text || null;
    if (text === '' && REQUIRED.includes(field)) errors[field] = say(`required.${field}`);
    else if ([...text].length > max || utf8ByteLength(text) > maxBytes) // the server counts an emoji as one character
      errors[field] = say('tooLong', { label: fieldLabel(field, language), max });
  }
  return { body, errors };
}

/** What the server takes of a research link: the title is only for the form. */
const linksOf = (links) => links.map(({ documentId, versionNo, relationship }) => ({ documentId, versionNo, relationship }));
const linkKeys = (links) => links.map((link) => `${link.documentId}/${link.versionNo}/${link.relationship}`);

const sameList = (a, b) => a.length === b.length && [...a].sort().every((value, index) => value === [...b].sort()[index]);

/**
 * The post form: what would be sent, and what is wrong with it. The server decides (whether a stock or topic exists is only known there); this catches what can be seen at once.
 * @param {object} input see toPostInput
 * @param {object | null} [original] the post that is edited: topics and stocks are sent only when they changed
 * @param {string} [language] of the problems (src/i18n)
 * @returns {{ body: object, errors: Record<string, string> }}
 */
export function checkPostInput(input, original = null, language = 'id') {
  const say = wordsIn(POST_CONTRACT_MESSAGES, language);
  const { body, errors } = checkTexts(input, TEXT_FIELDS, language);
  const symbols = parseSymbols(input.symbols);
  if (input.topics.length > MAX_TOPICS) errors.topics = say('topics.max', { max: MAX_TOPICS });
  if (symbols.length > MAX_SYMBOLS) errors.symbols = say('symbols.max', { max: MAX_SYMBOLS });
  else if (!symbols.every((symbol) => SYMBOL.test(symbol))) errors.symbols = say('symbols.format');
  const before = toPostInput(original);
  if (!sameList(input.topics, before.topics)) body.topics = [...input.topics];
  if (!sameList(symbols, original ? original.symbols : [])) body.symbols = symbols;
  if (!sameList(linkKeys(input.researchLinks), linkKeys(before.researchLinks))) body.researchLinks = linksOf(input.researchLinks);
  return { body, errors };
}

/** The reply form. A reply has a text and the interest of the writer, nothing else. */
/** A reply has no topics or stocks, so what it was before does not matter. */
export const checkReplyInput = (input, language = 'id') => checkTexts(input, REPLY_FIELDS, language);

/** Does this post already say exactly what was sent? (An edit whose answer got lost is then already saved.) */
export function saysTheSame(post, sent) {
  return Object.entries(sent).every(([field, value]) => {
    if (field === 'topics') return sameList(post.topics.map((topic) => topic.slug), value);
    if (field === 'symbols') return sameList(post.symbols, value);
    if (field === 'researchLinks') return sameList(linkKeys(post.researchLinks), linkKeys(value));
    if (field === 'attachments') return sameList(post.attachments.map((file) => file.fileId), value); // only the writer sends them, and the writer sees the file ids
    return (post[field] ?? null) === value;
  });
}
