import { useMemo, useState } from 'react';
import { useReadResource } from '../../hooks/useReadResource.js';
import { getCommunityWriteApi } from '../../services/communityTransport.js';
import { getProfileApi } from '../../services/readTransport.js';
import { profileSection, useAuthContext, useOwnProfile } from './useOwnProfile.js';
import { usePostPage } from './usePosts.js';
import { useWrites } from './useWrites.js';

/** Posts of one page of a profile (the contract allows 1..100). */
export const POSTS_PAGE_SIZE = 5;

/** People of one page of a follow list. */
const FOLLOWS_PAGE_SIZE = 20;

/**
 * The people behind the numbers of a profile (GET /profiles/{handle}/followers | following): read when their list is opened, forgotten when it is closed.
 * shortcut: pages are counted by offset, so after somebody on my own page 1 is unfollowed page 2 starts one person later; use a cursor when people report missing names.
 */
function useFollowList({ handle, run, refreshProfile }) {
  const who = useAuthContext();
  const [view, setView] = useState(null); // { list: 'followers' | 'following', page }
  const [answers, setAnswers] = useState({}); // handle -> what the server answered to a follow since the list was opened
  const load = ({ signal }) => getProfileApi().listFollows({ handle, ...view, pageSize: FOLLOWS_PAGE_SIZE, signal });
  const read = profileSection(useReadResource(load, { key: `profile:follows:${handle}:${view?.list}:${view?.page}`, enabled: view !== null, ...who }), 'error');
  const data = read.data && {
    people: read.data.people.map((person) => ({ ...person, relation: answers[person.handle] ?? person.relation })),
    page: read.data.page,
    pageCount: Math.max(1, Math.ceil(read.data.total / read.data.pageSize)),
  };
  return {
    view,
    section: { ...read, data },
    open: (list) => {
      setAnswers({});
      setView({ list, page: 1 });
    },
    go: (page) => setView((current) => ({ ...current, page })),
    close: () => setView(null),
    follow: async (person, on) => {
      const result = await run(`follow:${person.handle}`, (generation) => getCommunityWriteApi().setFollow({ handle: person.handle, on, generation }));
      if (!result.ok) return;
      setAnswers((current) => ({ ...current, [person.handle]: result.answer }));
      refreshProfile(); // the numbers
    },
  };
}

/** What both pages share once there is a profile: its posts (GET /profiles/{handle}/posts), the people behind its numbers, and what can be done there. */
function useProfileParts(profile, page) {
  const person = profile.status === 'ready' ? profile.data : null;
  const handle = person?.handle ?? null;
  const refreshProfile = profile.retry;
  const { pending, messages, run, clearMessages } = useWrites(refreshProfile);
  const { section: postsRead, react, refresh: refreshPosts } = usePostPage({
    key: `profile:posts:${handle}:${page}`,
    load: (which) => getProfileApi().listProfilePosts({ handle, pageSize: POSTS_PAGE_SIZE, ...which }),
    page,
    enabled: handle !== null,
    run,
  });

  const follows = useFollowList({ handle, run, refreshProfile });

  // What a change answered, shown until the next read of the same thing says it itself.
  const [relation, setRelation] = useState({ of: null, value: null });
  const relationNow = person !== null && relation.of === person ? relation.value : (person?.relation ?? null);
  const posts = relationNow?.blocking ? { ...postsRead, data: null, status: 'blocked' } : postsRead;

  const actions = useMemo(() => {
    const api = getCommunityWriteApi();
    const relate = async (name, send) => {
      const result = await run(name, send);
      if (result.ok) {
        setRelation({ of: person, value: result.answer });
        refreshProfile(); // the numbers
      }
      return result;
    };
    return {
      pending,
      messages,
      clearMessages,
      follow: (on) => relate('follow', (generation) => api.setFollow({ handle, on, generation })),
      block: (on) =>
        relate('block', async (generation) => {
          const answer = await api.setBlock({ handle, on, generation });
          if (!on) await refreshPosts(); // the posts come back together with the open block
          return answer;
        }),
      react,
      report: (report) => run('report', (generation) => api.reportPost({ ...report, generation })),
      save: async (body) => {
        const result = await run('save', (generation) => api.saveProfile({ ...body, generation }));
        if (result.ok) await refreshProfile();
        return result;
      },
    };
  }, [pending, messages, clearMessages, run, person, handle, react, refreshProfile, refreshPosts]);

  return { profile: person === null ? profile : { ...profile, data: { ...person, relation: relationNow } }, posts, follows, actions };
}

/** My own profile page. @param {{ page: number }} options */
export function useOwnProfilePage({ page }) {
  return useProfileParts(useOwnProfile(), page);
}

/** The public page of one handle (GET /profiles/{handle}). @param {{ handle: string, page: number }} options */
export function usePublicProfilePage({ handle, page }) {
  const who = useAuthContext();
  const read = useReadResource(({ signal }) => getProfileApi().getProfile({ handle, signal }), { key: `profile:${handle}`, ...who });
  return useProfileParts(profileSection(read, 'notFound'), page);
}
