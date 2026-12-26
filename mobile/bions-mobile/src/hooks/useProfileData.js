import { useCallback, useRef, useState } from 'react';
import * as communityService from '../services/communityService';
import { useRequest } from './useRequest';

/** Postingan per halaman di halaman profil. */
const PROFILE_POSTS_PAGE_SIZE = 10;

/**
 * Profil publik (GET /profiles/{handle}): identitas, jumlah pengikut, dan hubungan saya dengannya.
 * @param {string|null} handle Null menunda pembacaan.
 * @param {number} reloadKey
 * @returns {ReturnType<typeof useRequest<import('../services/communityService').PublicProfile>>}
 */
export function usePublicProfile(handle, reloadKey) {
  return useRequest((signal) => communityService.getProfile(handle, signal), `profile:${handle}`, {
    enabled: Boolean(handle),
    reloadKey,
  });
}

/**
 * Postingan terbit sebuah profil, terbaru dulu.
 * @param {string|null} handle
 * @param {number} page
 * @param {{ enabled: boolean, reloadKey: number }} options enabled false selama saya memblokir profil itu.
 * @returns {ReturnType<typeof useRequest<import('../services/communityService').PostPage>>}
 */
export function useProfilePosts(handle, page, { enabled, reloadKey }) {
  return useRequest(
    (signal) => communityService.getProfilePosts(handle, { page, pageSize: PROFILE_POSTS_PAGE_SIZE }, signal),
    `profile:${handle}:posts:${page}`,
    { enabled: Boolean(handle) && enabled, reloadKey },
  );
}

/**
 * Satu halaman pengikut atau orang yang diikuti sebuah profil.
 * @param {string} handle
 * @param {'followers'|'following'} kind
 * @param {number} page
 * @param {number} reloadKey
 */
export function useFollowList(handle, kind, page, reloadKey) {
  return useRequest(
    (signal) => communityService.getFollowList(handle, kind, { page }, signal),
    `profile:${handle}:${kind}:${page}`,
    { reloadKey },
  );
}

/**
 * Ikuti dan blokir sebuah profil. Tanpa optimistic update: hubungan yang tampil berasal dari jawaban server, dan
 * dipakai sampai profil dimuat ulang. Satu perubahan pada satu waktu.
 *
 * @param {import('../services/communityService').PublicProfile|null} profile
 * @param {() => void} onChanged Muat ulang profil (jumlah pengikut ikut berubah).
 * @returns {{ relation: import('../services/communityService').Relation|null, busy: 'follow'|'block'|null,
 *   follow: (on: boolean) => Promise<any>, block: (on: boolean) => Promise<any> }} Hasil: null bila berhasil, atau
 *   error dari server.
 */
export function useProfileRelation(profile, onChanged) {
  const [answer, setAnswer] = useState({ profile: null, relation: null });
  const [busy, setBusy] = useState(null);
  const lock = useRef(false);
  const handle = profile?.handle;

  const change = useCallback(
    async (kind, send) => {
      if (lock.current) return null;
      lock.current = true;
      setBusy(kind);
      try {
        const relation = await send();
        setAnswer({ profile, relation });
        onChanged();
        return null;
      } catch (failure) {
        return failure;
      } finally {
        lock.current = false;
        setBusy(null);
      }
    },
    [profile, onChanged],
  );

  return {
    relation: answer.profile && answer.profile === profile ? answer.relation : (profile?.relation ?? null),
    busy,
    follow: (on) => change('follow', () => communityService.setFollow(handle, on)),
    block: (on) => change('block', () => communityService.setBlock(handle, on)),
  };
}
