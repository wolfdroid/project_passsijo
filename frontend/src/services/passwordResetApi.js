import { AppError, ERROR_CODES } from './appError.js';
import { getHttpClient } from './httpClient.js';

/**
 * The forgotten password of a customer (OpenAPI `POST /auth/password/forgot` and `/auth/password/reset`). Both are PUBLIC: no token, no cookie, no
 * session read or changed. Nothing is kept or logged here, and nothing is ever sent again by itself.
 */
const PUBLIC = Object.freeze({ auth: 'none', credentials: 'omit' });
const CHALLENGE_ID = /^[A-Za-z0-9_-]{43}$/;

/**
 * Asks for a code by e-mail. The server answers the same for an address it does not know, so a success never means that the account exists.
 * @param {{ email: string, signal?: AbortSignal }} input
 * @returns {Promise<{ challengeId: string }>}
 */
export async function askForResetCode({ email, signal }) {
  const { data } = await getHttpClient().post('/auth/password/forgot', { email }, { ...PUBLIC, signal });
  if (!CHALLENGE_ID.test(data?.challengeId ?? '')) throw new AppError('The answer has no challenge.', { code: ERROR_CODES.INVALID_RESPONSE });
  return { challengeId: data.challengeId };
}

/**
 * Sets the new password with the e-mailed code. It signs nobody in.
 * @param {{ challengeId: string, code: string, newPassword: string, signal?: AbortSignal }} input
 */
export async function resetPassword({ challengeId, code, newPassword, signal }) {
  await getHttpClient().post('/auth/password/reset', { challengeId, code, newPassword }, { ...PUBLIC, signal });
}
