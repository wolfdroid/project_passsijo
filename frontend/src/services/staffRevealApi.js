import { AppError, ERROR_CODES } from './appError.js';

/**
 * The one request that shows staff a customer's full username: POST /staff/username-reveals. The server checks the role of the page (`source`), that the page opens for this person and that the user is on it, and writes an audit record.
 * Sent once per press and never replayed, so one press is one record.
 * @param {{ post: Function }} transport the auth transport
 */
export function createStaffRevealApi(transport) {
  return Object.freeze({
    /**
     * @param {{ source: 'SUPPORT_CASE' | 'MODERATION_REVISION' | 'MODERATION_USER' | 'RESEARCH_DOCUMENT', sourceId: number, userId: number }} input
     * @returns {Promise<string>} the full username
     */
    async revealUsername({ source, sourceId, userId }) {
      const { data } = await transport.post('/staff/username-reveals', { source, sourceId, userId }, { auth: 'bearer', replay: 'never' });
      if (data?.userId !== userId || typeof data.username !== 'string' || data.username === '') throw new AppError('The answer could not be read.', { code: ERROR_CODES.INVALID_RESPONSE });
      return data.username;
    },
  });
}
