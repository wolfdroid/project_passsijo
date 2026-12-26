// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpClient } from '../services/httpClient.js';
import { createStaffRevealApi } from '../services/staffRevealApi.js';
import { setupMockServer } from '../test/mockServer.js';
import { createSession, findMockUserByUsername, issueAccessToken, resetAuthMock } from './auth/index.js';

/** POST /staff/username-reveals of the mock, which follows backend/src/modules/identity/usernameReveals.*: a role of the page, a page that opens for this person, a user who is on it. */
setupMockServer();
const client = createHttpClient({ baseUrl: 'http://localhost/api/v1' });
afterEach(() => resetAuthMock());

const reveal = (username, body) => {
  const { token } = issueAccessToken(createSession({ userId: findMockUserByUsername(username).userId, mfaVerified: true }).sessionId);
  return client.post('/staff/username-reveals', body, { headers: { Authorization: `Bearer ${token}` } }).then((answer) => answer.data, (error) => error.code);
};

describe('the reveal route of the mock', () => {
  it('shows one full username to staff with a role of the page', async () => {
    expect(await reveal('sinta_ops', { source: 'SUPPORT_CASE', sourceId: 902, userId: 802 })).toEqual({ userId: 802, username: 'nasabah_contoh_b' });
    expect(await reveal('moderator_dina', { source: 'MODERATION_REVISION', sourceId: 204001, userId: 1 })).toEqual({ userId: 1, username: 'raka_demo' });
    expect(await reveal('moderator_dina', { source: 'MODERATION_USER', sourceId: 102, userId: 102 })).toEqual({ userId: 102, username: 'arif_s' });
    expect(await reveal('penerbit_hadi', { source: 'RESEARCH_DOCUMENT', sourceId: 103, userId: 1 })).toEqual({ userId: 1, username: 'raka_demo' });
  });

  it('refuses another role, a customer, a user who is not on the page and a bad body', async () => {
    expect(await reveal('sinta_ops', { source: 'MODERATION_USER', sourceId: 102, userId: 102 })).toBe('ROLE_REQUIRED');
    expect(await reveal('moderator_dina', { source: 'SUPPORT_CASE', sourceId: 902, userId: 102 })).toBe('ROLE_REQUIRED');
    expect(await reveal('raka_demo', { source: 'SUPPORT_CASE', sourceId: 902, userId: 1 })).toBe('STAFF_ONLY');
    expect(await reveal('sinta_ops', { source: 'SUPPORT_CASE', sourceId: 902, userId: 1 })).toBe('USER_NOT_FOUND');
    expect(await reveal('moderator_dina', { source: 'MODERATION_USER', sourceId: 102, userId: 1 })).toBe('USER_NOT_FOUND');
    expect(await reveal('sinta_ops', { source: 'ELSEWHERE', sourceId: 1, userId: 1 })).toBe('VALIDATION_FAILED');
  });
});

describe('the reveal request of the app', () => {
  it('is sent once, with the Bearer and never replayed; an answer about somebody else is refused', async () => {
    const post = vi.fn().mockResolvedValue({ data: { userId: 7, username: 'ani' } });
    const api = createStaffRevealApi({ post });
    expect(await api.revealUsername({ source: 'SUPPORT_CASE', sourceId: 5, userId: 7 })).toBe('ani');
    expect(post.mock.calls).toEqual([['/staff/username-reveals', { source: 'SUPPORT_CASE', sourceId: 5, userId: 7 }, { auth: 'bearer', replay: 'never' }]]);
    await expect(api.revealUsername({ source: 'SUPPORT_CASE', sourceId: 5, userId: 8 })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
