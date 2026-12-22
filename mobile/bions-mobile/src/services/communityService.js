/**
 * Endpoint Komunitas sesuai backend/docs/openapi.yaml (0.12.0, tag Community).
 *
 * Catatan kontrak:
 * - POST /posts dan POST /posts/{id}/replies tidak memakai Idempotency-Key, jadi tidak pernah dikirim ulang
 *   otomatis. Bila hasilnya tidak pasti (timeout/jaringan), pengguna diminta memeriksa feed dulu.
 * - Menulis, bereaksi, dan mengikuti butuh profil publik (409 PROFILE_REQUIRED). Melapor tidak.
 * - Isi postingan adalah teks biasa: tampilkan sebagai teks, jangan pernah sebagai HTML.
 */
import { request } from './apiClient';

/**
 * @typedef {{ handle: string, displayName: string, badge?: string }} PostAuthor
 * @typedef {{ title: string|null, body: string, conflictDisclosure: string }} PostContent
 * @typedef {{ postId: number, parentPostId: number|null, status: 'PUBLISHED'|'HELD_FOR_REVIEW'|'HIDDEN'|'REMOVED',
 *   author: PostAuthor, isMine: boolean, revisionNo: number, edited: boolean, publishedAt: string|null,
 *   updatedAt: string, content: PostContent, symbols: string[], topics: Array<{ slug: string, name: string }>,
 *   replyCount: number, reactions: { LIKE: number, USEFUL: number }, myReaction: 'LIKE'|'USEFUL'|null,
 *   sponsorship?: { sponsored: boolean, sponsorName: string|null },
 *   moderation?: { action: string, reason: string } | null }} CommunityPost
 * @typedef {{ data: CommunityPost[], page: number, pageSize: number, total: number }} PostPage
 * @typedef {{ handle: string, displayName: string, bio: string|null, badge: string }} MyProfile
 * @typedef {{ handle: string, following: boolean, followedBy: boolean, blocking: boolean }} Relation
 */

/**
 * @param {{ scope?: 'all'|'following', page?: number, pageSize?: number }} query
 * @returns {Promise<PostPage>} Postingan utama yang terbit, terbaru dulu.
 */
export function getFeed({ scope = 'all', page = 1, pageSize = 20 }, signal) {
  const params = new URLSearchParams({ scope, page: String(page), pageSize: String(pageSize) });
  return request(`/feed?${params}`, { signal });
}

/** @returns {Promise<CommunityPost>} 404 POST_NOT_FOUND juga untuk postingan orang lain yang belum terbit. */
export function getPost(postId, signal) {
  return request(`/posts/${postId}`, { signal });
}

/** @returns {Promise<PostPage>} Balasan terlama dulu; termasuk balasan saya dalam status apa pun. */
export function getReplies(postId, { page = 1, pageSize = 50 } = {}, signal) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  return request(`/posts/${postId}/replies?${params}`, { signal });
}

/**
 * @param {{ body: string, conflictDisclosure: string, symbols?: string[] }} post
 * @returns {Promise<CommunityPost>} Status PUBLISHED atau HELD_FOR_REVIEW.
 */
export function createPost(post, signal) {
  return request('/posts', { method: 'POST', body: post, signal });
}

/**
 * @param {number} postId
 * @param {{ body: string, conflictDisclosure: string }} reply
 * @returns {Promise<CommunityPost>}
 */
export function createReply(postId, reply, signal) {
  return request(`/posts/${postId}/replies`, { method: 'POST', body: reply, signal });
}

/**
 * Suka (PUT, aman diulang) atau hapus suka (DELETE).
 * @returns {Promise<{ postId: number, reactions: { LIKE: number, USEFUL: number }, myReaction: string|null }>}
 */
export function setLike(postId, liked, signal) {
  return liked
    ? request(`/posts/${postId}/reaction`, { method: 'PUT', body: { type: 'LIKE' }, signal })
    : request(`/posts/${postId}/reaction`, { method: 'DELETE', signal });
}

/**
 * Laporan mengikat revisi yang dilihat pengguna (frame C3).
 * @param {number} postId
 * @param {{ revisionNo: number, reasonCode: string, detail?: string|null }} report
 */
export function reportPost(postId, report, signal) {
  return request(`/posts/${postId}/reports`, { method: 'POST', body: report, signal });
}

/** @returns {Promise<MyProfile|null>} Null bila belum punya profil (404 PROFILE_NOT_FOUND). */
export async function getMyProfile(signal) {
  try {
    return await request('/me/profile', { signal });
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

/**
 * Buat atau ubah profil publik. Handle huruf kecil 3–30, tanpa kata resmi (bions, admin, …).
 * @param {{ handle: string, displayName: string, bio?: string|null }} profile
 * @returns {Promise<MyProfile>}
 */
export function saveMyProfile(profile, signal) {
  return request('/me/profile', { method: 'PUT', body: profile, signal });
}

/** @returns {Promise<{ handle: string, displayName: string, relation: Relation|null, isMe: boolean }>} */
export function getProfile(handle, signal) {
  return request(`/profiles/${encodeURIComponent(handle)}`, { signal });
}

/** @returns {Promise<Relation>} Ikuti (PUT) atau berhenti mengikuti (DELETE); keduanya aman diulang. */
export function setFollow(handle, follow, signal) {
  return request(`/profiles/${encodeURIComponent(handle)}/follow`, { method: follow ? 'PUT' : 'DELETE', signal });
}
