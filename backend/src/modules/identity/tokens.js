/**
 * Access tokens (JWT) and refresh tokens.
 *
 * Access token: a signed JWT that lives 15 minutes (ACCESS_TOKEN_TTL_SECONDS). Claims:
 *   sub  = user id (as text, as the JWT standard expects)
 *   sid  = sign-in session id (BNS_AUTH_SESSION)
 *   jti  = unique token id
 *   role = login surface: CUSTOMER, STAFF or SYSTEM
 * Only HS256 is accepted, and issuer and audience must match. A token is not trusted on its own:
 * the authenticate middleware also checks the session in the database.
 *
 * Key change: new tokens are always signed with the current key (JWT_SECRET_HEX), and carry its
 * key id (`kid`, the first 16 hex characters of the key's SHA-256). While JWT_PREVIOUS_SECRET_HEX
 * is set, a token signed with the previous key is still accepted, so nobody is signed out when the
 * key changes. Remove the previous key once the longest access token life (15 minutes) has passed.
 *
 * Refresh token: 32 random bytes, sent to the client once. The database keeps only its SHA-256
 * hash, so a database leak does not reveal usable tokens.
 */
import jwt from 'jsonwebtoken';
import { unauthorized } from '../../shared/errors.js';
import { newUuid, randomToken, sha256Hex } from '../../shared/crypto.js';
import { addSeconds } from '../../shared/time.js';

const ALGORITHM = 'HS256';
const POSITIVE_INTEGER_TEXT = /^[1-9]\d{0,15}$/;

/**
 * @param {object} options
 * @param {Buffer} options.secret signing key (config.auth.jwtSecret)
 * @param {string} options.issuer
 * @param {string} options.audience
 * @param {number} options.accessTtlSeconds
 * @param {{ now: () => Date }} options.clock
 */
export function createTokenService({ secret, previousSecret = null, issuer, audience, accessTtlSeconds, clock }) {
  const keyId = (key) => sha256Hex(key).slice(0, 16);
  // The keys a token may be signed with, by key id: the current one, and the previous one if set.
  const keys = new Map([[keyId(secret), secret]]);
  if (previousSecret) keys.set(keyId(previousSecret), previousSecret);
  const currentKeyId = keyId(secret);

  return {
    /** The key id new tokens carry (for operators checking a key change). */
    currentKeyId,

    /** Signs a new access token. Returns the token and when it expires. */
    signAccessToken({ userId, sessionId, role }) {
      const issuedAt = clock.now();
      const expiresAt = addSeconds(issuedAt, accessTtlSeconds);
      const payload = {
        sid: sessionId,
        role,
        iat: Math.floor(issuedAt.getTime() / 1000),
        exp: Math.floor(expiresAt.getTime() / 1000),
      };
      const token = jwt.sign(payload, secret, {
        algorithm: ALGORITHM,
        issuer,
        audience,
        subject: String(userId),
        jwtid: newUuid(),
        keyid: currentKeyId,
      });
      return { token, expiresAt };
    },

    /**
     * Verifies an access token and returns its claims as { userId, sessionId, role, tokenId }.
     * Throws 401 TOKEN_EXPIRED or TOKEN_INVALID.
     */
    verifyAccessToken(token) {
      // The key named by the token's kid; a token from before kids (no kid) is tried with the current key.
      const kid = jwt.decode(token, { complete: true })?.header?.kid;
      const key = kid === undefined ? secret : keys.get(kid);
      if (!key) throw unauthorized('TOKEN_INVALID', 'Please sign in again.');
      let claims;
      try {
        claims = jwt.verify(token, key, {
          algorithms: [ALGORITHM],
          issuer,
          audience,
          clockTimestamp: Math.floor(clock.now().getTime() / 1000),
        });
      } catch (error) {
        if (error.name === 'TokenExpiredError') throw unauthorized('TOKEN_EXPIRED', 'Your sign-in has expired. Please refresh or sign in again.');
        throw unauthorized('TOKEN_INVALID', 'Please sign in again.');
      }
      // A valid signature is not enough: the claims must also have the expected types.
      const validShape =
        typeof claims.sub === 'string' &&
        POSITIVE_INTEGER_TEXT.test(claims.sub) &&
        Number.isSafeInteger(claims.sid) &&
        claims.sid > 0 &&
        typeof claims.jti === 'string' &&
        ['CUSTOMER', 'STAFF', 'SYSTEM'].includes(claims.role);
      if (!validShape) throw unauthorized('TOKEN_INVALID', 'Please sign in again.');
      return { userId: Number(claims.sub), sessionId: claims.sid, role: claims.role, tokenId: claims.jti };
    },

    /** Creates a new refresh token. `token` goes to the client, `hash` goes to the database. */
    newRefreshToken() {
      const token = randomToken(32);
      return { token, hash: sha256Hex(token) };
    },

    /** The hash used to look a refresh token up in the database. */
    hashRefreshToken: (token) => sha256Hex(token),
  };
}
