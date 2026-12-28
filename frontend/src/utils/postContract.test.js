// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { feed, replies, topics } from '../mocks/data/community.js';
import { checkImageFile, checkPdfFile, checkPostInput, checkReplyInput, IMAGE_MAX_BYTES, isTopicSlug, normalizeFeedPage, normalizeOnePost, normalizeReplies, normalizeTopics, normalizeWritten, parseSymbols, saysTheSame, toPostInput, toReplyInput } from './postContract.js';

const page = (data) => ({ data: structuredClone(data), page: 1, pageSize: 10, total: data.length });
const raw = (changes = {}) => ({ ...structuredClone(feed[2]), ...changes });
const typed = (changes = {}) => ({ ...toPostInput(), body: 'Isi', conflictDisclosure: 'Tidak ada', ...changes });

afterEach(() => vi.unstubAllEnvs());

describe('the answers of the post routes', () => {
  it('the feed holds published posts only: a reply or a held post in it is refused', () => {
    expect(normalizeFeedPage(page(feed)).posts).toHaveLength(feed.length);
    expect(() => normalizeFeedPage(page([replies[0]]))).toThrow(TypeError);
    expect(() => normalizeFeedPage(page([raw({ status: 'HIDDEN' })]))).toThrow(TypeError);
  });

  it('replies, one post, and what was written must be about what was asked', () => {
    const own = replies.filter((reply) => reply.parentPostId === 201);
    expect(normalizeReplies(page(own), 201).posts).toHaveLength(8);
    expect(() => normalizeReplies(page(own), 202)).toThrow(TypeError);
    expect(normalizeOnePost(raw(), 203).postId).toBe(203);
    expect(() => normalizeOnePost(raw(), 204)).toThrow(TypeError);
    expect(normalizeWritten(raw({ isMine: true }), null).postId).toBe(203);
    expect(() => normalizeWritten(raw({ isMine: false }), null)).toThrow(TypeError);
    expect(() => normalizeWritten(raw({ isMine: true }), 201)).toThrow(TypeError);
  });

  it('topics keep their address and name', () => {
    expect(normalizeTopics({ data: topics })[0]).toEqual({ slug: 'jenis-order', name: 'Jenis order' });
    for (const bad of [null, {}, { data: [{ slug: 'A B', name: 'x' }] }, { data: [{ slug: 'x' }] }]) expect(() => normalizeTopics(bad)).toThrow(TypeError);
    expect(isTopicSlug('a'.repeat(61))).toBe(false);
  });
});

describe('the form of a post', () => {
  it('an empty form misses the text and the interest of the writer, nothing else', () => {
    expect(Object.keys(checkPostInput(toPostInput()).errors)).toEqual(['body', 'conflictDisclosure']);
    expect(Object.keys(checkReplyInput(toReplyInput()).errors)).toEqual(['body', 'conflictDisclosure']);
    expect(checkReplyInput({ body: ' Ya. ', conflictDisclosure: 'Tidak ada' })).toEqual({ body: { body: 'Ya.', conflictDisclosure: 'Tidak ada' }, errors: {} });
  });

  it('every text is sent, trimmed, with null for an empty one', () => {
    const { body, errors } = checkPostInput(typed({ body: '  Baris satu\r\nBaris dua  ', title: '   ' }));
    expect(errors).toEqual({});
    expect(body).toEqual({ title: null, body: 'Baris satu\nBaris dua', thesis: null, evidenceText: null, riskStatement: null, investmentHorizon: null, conflictDisclosure: 'Tidak ada', sponsorName: null });
  });

  it('a limit counts characters and bytes', () => {
    expect(checkPostInput(typed({ body: 'a'.repeat(3000) })).errors).toEqual({});
    expect(checkPostInput(typed({ body: 'a'.repeat(3001) })).errors.body).toMatch(/terlalu panjang/);
    expect(checkPostInput(typed({ conflictDisclosure: '😀'.repeat(500) })).errors).toEqual({}); // 500 characters for the server too
    expect(checkPostInput(typed({ body: '😀'.repeat(1001) })).errors.body).toMatch(/terlalu panjang/); // 2,002 characters, 4,004 bytes
  });

  it('stocks and topics: each once, at most so many, and only codes that can be one', () => {
    expect(parseSymbols(' tlnk, BMDK;tlnk\nbnsa ')).toEqual(['TLNK', 'BMDK', 'BNSA']);
    expect(checkPostInput(typed({ symbols: 'a b c d e f' })).errors.symbols).toMatch(/paling banyak 5/);
    expect(checkPostInput(typed({ symbols: 'saham!' })).errors.symbols).toMatch(/huruf dan angka/);
    expect(checkPostInput(typed({ topics: ['a', 'b', 'c', 'd'] })).errors.topics).toMatch(/paling banyak 3/);
  });

  it('a stock code is letters and digits: a hyphen is refused', () => {
    expect(checkPostInput(typed({ symbols: 'DEMO-A' })).errors.symbols).toMatch(/huruf dan angka/);
    expect(checkPostInput(typed({ symbols: 'bnsa, SURY' }))).toMatchObject({ errors: {}, body: { symbols: ['BNSA', 'SURY'] } });
  });

  it('an edit starts from the post and names topics and stocks only when they changed, also when they were taken away', () => {
    const post = normalizeOnePost(raw(), 203);
    const same = checkPostInput(toPostInput(post), post);
    expect(same.errors).toEqual({});
    expect(same.body).not.toHaveProperty('topics');
    expect(same.body).not.toHaveProperty('symbols');
    expect(checkPostInput({ ...toPostInput(post), symbols: '', topics: [] }, post).body).toMatchObject({ symbols: [], topics: [] });
  });

  it('knows whether a post already says what was sent', () => {
    const post = normalizeOnePost(raw(), 203);
    const { body } = checkPostInput(toPostInput(post), post);
    expect(saysTheSame(post, body)).toBe(true);
    expect(saysTheSame(post, { ...body, symbols: ['BNSA'] })).toBe(true);
    for (const other of [{ title: null }, { body: 'x' }, { symbols: [] }, { topics: ['jenis-order'] }]) expect(saysTheSame(post, { ...body, ...other })).toBe(false);
  });

  it('a lost edit with a picture is found by the file ids the writer sees', () => {
    const post = normalizeOnePost({ ...raw(), isMine: true, attachments: [{ attachmentId: 31, type: 'image/png', status: 'CLEAN', fileId: 77 }] }, 203);
    const { body } = checkPostInput(toPostInput(post), post);
    expect(saysTheSame(post, { ...body, attachments: [77] })).toBe(true);
    expect(saysTheSame(post, { ...body, attachments: [] })).toBe(false);
    expect(saysTheSame(post, { ...body, attachments: [78] })).toBe(false);
  });
});

describe('a picture for a post', () => {
  it('is a PNG, JPG or WebP of at most 5 MB, and not empty', () => {
    expect(checkImageFile({ type: 'image/png', size: 1 })).toBeNull();
    expect(checkImageFile({ type: 'IMAGE/JPEG', size: IMAGE_MAX_BYTES })).toBeNull();
    expect(checkImageFile({ type: 'image/webp', size: 10 })).toBeNull();
    expect(checkImageFile({ type: 'image/gif', size: 10 })).toBe('Pilih gambar PNG, JPG, atau WebP');
    expect(checkImageFile({ type: 'image/svg+xml', size: 10 })).toBe('Pilih gambar PNG, JPG, atau WebP'); // a drawing that can carry a script
    expect(checkImageFile({ type: '', size: 10 })).toBe('Pilih gambar PNG, JPG, atau WebP');
    expect(checkImageFile({ type: 'image/png', size: 0 })).toBe('File gambar ini kosong. Pilih gambar lain.');
    expect(checkImageFile({ type: 'image/png', size: IMAGE_MAX_BYTES + 1 })).toBe('Gambar terlalu besar. Paling besar 5 MB.');
    expect(checkPdfFile({ type: 'application/pdf', size: IMAGE_MAX_BYTES + 1 })).toBeNull();
    expect(checkPdfFile({ type: 'image/png', size: 1 })).toBe('Pilih file PDF');
  });
});
