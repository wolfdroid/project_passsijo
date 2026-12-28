/**
 * Sign-in business rules.
 *
 * Flows:
 * - register: create a CUSTOMER user with a bcrypt password and an e-mail address. The client can
 *             never pick a role.
 * - login:    check the password, count failures, lock the account after too many. Then look at
 *             the device (slice E1): a customer on a TRUSTED device is signed in at once. A new
 *             device, or any staff sign-in, gets a one-time code by e-mail instead (202).
 * - verifyCode: the second step. The right code from the same device starts the session; the
 *             device becomes TRUSTED and the session is marked as verified (mfa_verified_at).
 * - refresh:  swap a refresh token for a new pair ("rotation"). Using an old token again means it
 *             may be stolen, so the whole session is revoked and audited ("reuse detection").
 * - logout:   revoke the session, its refresh tokens and the device's push token. Access tokens
 *             stop working at once, because every request checks the session.
 * - changePassword: check the current password, store the new one, and end every other session and
 *             every sign-in that still waits for its code.
 * - forgotPassword / resetPassword: a customer proves the mailbox with a code and sets a new password. All sessions end.
 *             Staff cannot do this: the same mailbox gets their sign-in codes, so it alone would open the staff console.
 *
 * The service does not know about HTTP (no req/res). It gets plain values and returns plain values.
 */
import { AppError, badRequest, forbidden, serviceUnavailable, tooManyRequests, unauthorized } from '../../shared/errors.js';
import { addSeconds, toDbTimestamp } from '../../shared/time.js';
import {
  afterWrongCode,
  cleanLabel,
  codeMatches,
  codePurpose,
  hashChallengeId,
  hashDeviceKey,
  maskEmail,
  MAX_CODE_ATTEMPTS,
  newChallenge,
  newDeviceKey,
} from './device.rules.js';
import { renderPasswordChangedEmail, renderRecoveryCodeEmail, renderSignInCodeEmail, signInCodeMessageId } from './signInCode.js';

// One message for every sign-in failure, so the response does not reveal whether a username
// exists, the password was wrong, or the account is locked.
const invalidCredentials = () => unauthorized('INVALID_CREDENTIALS', 'The username or password is not correct.');

const CODE_WINDOW_SECONDS = 15 * 60;

/** Anybody can ask for a code for a forgotten password, so one mailbox gets few of them. */
// shortcut: that is 15 guesses at 6 digits an hour, and the owner gets a mail each time; add a daily limit if accounts ever hold real value.
const RECOVERY_CODES_PER_HOUR = 3;

/**
 * @param {object} deps
 * @param {object} deps.db               database helpers (withConnection / withTransaction)
 * @param {object} deps.repository       auth repository (SQL)
 * @param {object} deps.deviceRepository devices, code challenges, push tokens (SQL)
 * @param {object} deps.auditRepository  audit trail (SQL)
 * @param {object} deps.outboxRepository outbox (the "new device" notice)
 * @param {object} deps.passwords        password service
 * @param {object} deps.tokens           token service
 * @param {object|null} deps.mailer      shared/mailer.js (or a fake in tests); sends the codes
 * @param {object} deps.clock
 * @param {object} deps.authConfig       config.auth
 * @param {object} deps.logger
 */
export function createAuthService({
  db,
  repository,
  deviceRepository,
  auditRepository,
  outboxRepository,
  passwords,
  tokens,
  mailer,
  clock,
  authConfig,
  logger,
}) {
  /** Creates the token pair the client receives after login or refresh. */
  function issueTokens({ userId, sessionId, role, refreshToken, sessionExpiresAt }) {
    const access = tokens.signAccessToken({ userId, sessionId, role });
    return {
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt.toISOString(),
      refreshToken,
      refreshTokenExpiresAt: sessionExpiresAt,
      sessionId,
    };
  }

  /** Starts a session with its first refresh token, inside the caller's transaction. */
  async function startSession(connection, { userId, clientType, deviceId, mfaVerifiedAt, now }) {
    const sessionExpiresAt = toDbTimestamp(addSeconds(now, authConfig.sessionTtlSeconds));
    const refresh = tokens.newRefreshToken();
    const sessionId = await repository.createSession(connection, {
      userId,
      clientType,
      deviceId,
      mfaVerifiedAt,
      issuedAt: toDbTimestamp(now),
      expiresAt: sessionExpiresAt,
    });
    await repository.createRefreshToken(connection, {
      sessionId,
      tokenHash: refresh.hash,
      parentTokenId: null,
      issuedAt: toDbTimestamp(now),
      expiresAt: sessionExpiresAt,
    });
    return { sessionId, refreshToken: refresh.token, sessionExpiresAt };
  }

  /** The user's device with this key, added as PENDING the first time it is seen. */
  async function deviceFor(connection, { userId, deviceKey, clientType, label, now }) {
    const keyHash = hashDeviceKey(deviceKey);
    const found = await deviceRepository.findDeviceByKey(connection, { userId, keyHash });
    if (found) return found;
    const added = await deviceRepository.insertDevice(connection, { userId, keyHash, clientType, label, now: toDbTimestamp(now) });
    // null: another request added the same key at the same moment; read the row it made.
    if (added === null) return deviceRepository.findDeviceByKey(connection, { userId, keyHash });
    return { deviceId: added, userId, status: 'PENDING' };
  }

  /** Sends the code e-mail. A failure cancels the challenge, so it can never be used. */
  async function sendCode({ user, challenge, verificationId, purpose }) {
    try {
      const { subject, text } = renderSignInCodeEmail({
        code: challenge.code,
        purpose,
        ttlSeconds: authConfig.codeTtlSeconds,
        username: user.username,
      });
      await mailer.send({ to: user.email, subject, text, messageId: signInCodeMessageId(verificationId) });
    } catch (error) {
      await db.withTransaction((connection) => deviceRepository.setChallengeStatus(connection, { verificationId, status: 'CANCELED' }));
      logger.error({ event: 'sign_in_code_not_sent', userId: user.userId, verificationId, errorCode: error.code ?? error.name });
      throw serviceUnavailable('CODE_NOT_SENT', 'The sign-in code could not be sent. Please try again in a moment.');
    }
  }

  /**
   * Counts a wrong code, inside the caller's transaction. The last try ends the challenge and is audited.
   * @returns {Promise<{ kind: 'WRONG', attemptsLeft: number, failed: boolean, userId: number }>}
   */
  async function wrongCode(connection, challenge, { requestId, now }) {
    const wrong = afterWrongCode(challenge.attemptCount);
    await deviceRepository.recordWrongCode(connection, { verificationId: challenge.verificationId, ...wrong });
    if (wrong.failed) {
      await auditRepository.addEvent(connection, {
        actorUserId: null,
        action: 'SIGN_IN_CODE_FAILED',
        resourceType: 'device',
        resourceKey: challenge.deviceId,
        correlationId: requestId,
        occurredAt: now,
        metadata: { userId: challenge.userId, purpose: challenge.purpose, attempts: wrong.attemptCount },
      });
    }
    return { kind: 'WRONG', ...wrong, userId: challenge.userId };
  }

  /** The answers for a code that was refused; `again` says what to do next. */
  function refuseCode(outcome, again) {
    switch (outcome.kind) {
      case 'INVALID':
        throw unauthorized('CODE_CHALLENGE_INVALID', `This attempt is not known. ${again}`);
      case 'ENDED':
        throw unauthorized('CODE_CHALLENGE_ENDED', `This code can no longer be used. ${again}`);
      case 'EXPIRED':
        throw unauthorized('CODE_EXPIRED', `The code has expired. ${again}`);
      case 'WRONG':
        logger.info({ event: 'sign_in_code_wrong', userId: outcome.userId, attemptsLeft: outcome.attemptsLeft });
        if (outcome.failed) throw unauthorized('TOO_MANY_ATTEMPTS', `The code was wrong too many times. ${again}`);
        throw new AppError(401, 'CODE_INVALID', 'The code is not correct.', { attemptsLeft: outcome.attemptsLeft });
      default:
    }
  }

  /** Tells the owner that the password changed, in case it was not them. Nobody waits for it. */
  // shortcut: sent once, straight away. A notice that is tried again needs its own type in BNS_NOTIFICATION_TYPE.
  function sendPasswordNotice(user) {
    if (!mailer || !user.email) return;
    mailer.send({ to: user.email, ...renderPasswordChangedEmail(user) }).catch((error) => {
      logger.error({ event: 'password_notice_not_sent', userId: user.userId, errorCode: error.code ?? error.name });
    });
  }

  return {
    /** Registers a new customer and returns the new user (without the password hash). */
    async register({ username, email, password }) {
      passwords.checkPolicy(password);
      const passwordHash = await passwords.hash(password);
      const now = toDbTimestamp(clock.now());
      const userId = await db.withTransaction((connection) =>
        repository.createUser(connection, { username, email, passwordHash, role: 'CUSTOMER', now }),
      );
      logger.info({ event: 'user_registered', userId });
      return db.withConnection((connection) => repository.findUserById(connection, userId));
    },

    /**
     * Checks the password, then the device. Throws 401 INVALID_CREDENTIALS on a wrong password.
     * @param {object} input
     * @param {string} input.deviceKey   the client's device key (mobile body, or the browser cookie)
     * @param {string} [input.deviceLabel] a name for a new device, e.g. "Pixel 8"
     * @param {object} [context]
     * @param {string} [context.requestId] the X-Request-Id, stored with audit records
     * @returns {Promise<
     *   { kind: 'SIGNED_IN', accessToken: string, refreshToken: string, user: object, ... } |
     *   { kind: 'CODE_REQUIRED', challengeId: string, purpose: string, sentTo: string, expiresAt: string, attemptsLeft: number }
     * >}
     */
    async login({ username, password, clientType, deviceKey, deviceLabel }, { requestId = 'no-request-id' } = {}) {
      const now = clock.now();
      const user = await db.withConnection((connection) => repository.findUserByUsername(connection, username));

      const isLocked = user?.lockedUntil && new Date(user.lockedUntil) > now;
      const canSignIn = user && user.status === 'ACTIVE' && user.role !== 'SYSTEM' && !isLocked;

      // Always run bcrypt, even when we already know the answer, so timing reveals nothing.
      const passwordMatches = await passwords.verify(password, canSignIn ? user.passwordHash : null);

      if (!canSignIn || !passwordMatches) {
        if (user && canSignIn) {
          // A real account with a wrong password: count it (and maybe lock the account).
          // A lock is a security event, so it gets an audit record in the same transaction.
          await db.withTransaction(async (connection) => {
            const lockUntil = toDbTimestamp(addSeconds(now, authConfig.lockSeconds));
            const { locked } = await repository.recordFailedLogin(connection, {
              userId: user.userId,
              maxAttempts: authConfig.maxFailedLogins,
              lockUntil,
            });
            if (locked) {
              await auditRepository.addEvent(connection, {
                actorUserId: null,
                action: 'ACCOUNT_LOCKED',
                resourceType: 'app_user',
                resourceKey: user.userId,
                correlationId: requestId,
                occurredAt: toDbTimestamp(now),
                metadata: { reason: 'TOO_MANY_FAILED_LOGINS', maxAttempts: authConfig.maxFailedLogins, lockedUntil: lockUntil },
              });
              logger.warn({ event: 'account_locked', userId: user.userId });
            }
          });
        }
        logger.info({ event: 'login_failed', reason: !user ? 'UNKNOWN_USER' : isLocked ? 'LOCKED' : canSignIn ? 'WRONG_PASSWORD' : 'NOT_ALLOWED' });
        throw invalidCredentials();
      }

      // The password is right. The transaction returns an outcome instead of throwing, so the
      // reset failure counter and a new device row are kept even when the answer is an error.
      const outcome = await db.withTransaction(async (connection) => {
        // The password may have been changed since it was checked: then the old one must not start a session.
        if (!(await repository.recordSuccessfulLogin(connection, { userId: user.userId, passwordHash: user.passwordHash }))) {
          return { kind: 'PASSWORD_CHANGED' };
        }
        const device = await deviceFor(connection, { userId: user.userId, deviceKey, clientType, label: cleanLabel(deviceLabel), now });
        if (device.status === 'REVOKED') return { kind: 'DEVICE_REVOKED' };

        const purpose = codePurpose(user, device);
        if (!purpose) {
          await deviceRepository.touchDevice(connection, { deviceId: device.deviceId, now: toDbTimestamp(now) });
          const session = await startSession(connection, { userId: user.userId, clientType, deviceId: device.deviceId, mfaVerifiedAt: null, now });
          return { kind: 'SIGNED_IN', ...session };
        }

        if (!user.email) return { kind: 'NO_EMAIL' };
        const since = toDbTimestamp(addSeconds(now, -CODE_WINDOW_SECONDS));
        if ((await deviceRepository.countCodesSince(connection, { userId: user.userId, since })) >= authConfig.codesPer15Min) {
          // Somebody who knows the password keeps asking for codes: security staff must be able to see it.
          await auditRepository.addEvent(connection, {
            actorUserId: null,
            action: 'SIGN_IN_CODE_LIMIT_REACHED',
            resourceType: 'app_user',
            resourceKey: user.userId,
            correlationId: requestId,
            occurredAt: toDbTimestamp(now),
            metadata: { purpose, codesPer15Min: authConfig.codesPer15Min },
          });
          return { kind: 'TOO_MANY_CODES' };
        }
        await deviceRepository.cancelPendingCodes(connection, { deviceId: device.deviceId });
        const challenge = newChallenge();
        const expiresAt = toDbTimestamp(addSeconds(now, authConfig.codeTtlSeconds));
        const verificationId = await deviceRepository.insertChallenge(connection, {
          deviceId: device.deviceId,
          userId: user.userId,
          purpose,
          reference: challenge.reference,
          codeHash: challenge.codeHash,
          clientType,
          expiresAt,
          now: toDbTimestamp(now),
        });
        return { kind: 'CODE_REQUIRED', challenge, verificationId, purpose, expiresAt };
      });

      if (outcome.kind === 'PASSWORD_CHANGED') {
        logger.info({ event: 'login_failed', reason: 'PASSWORD_CHANGED' });
        throw invalidCredentials();
      }
      if (outcome.kind === 'DEVICE_REVOKED') {
        throw forbidden('DEVICE_REVOKED', 'This device was removed from your account. Sign in again from a new device.');
      }
      if (outcome.kind === 'NO_EMAIL') {
        throw forbidden('VERIFICATION_UNAVAILABLE', 'We need an e-mail address to send a sign-in code. Please contact support.');
      }
      if (outcome.kind === 'TOO_MANY_CODES') {
        logger.warn({ event: 'sign_in_code_limit_reached', userId: user.userId });
        throw tooManyRequests('TOO_MANY_CODES', 'Too many sign-in codes were sent. Please wait 15 minutes and try again.', CODE_WINDOW_SECONDS);
      }
      if (outcome.kind === 'SIGNED_IN') {
        logger.info({ event: 'login_succeeded', userId: user.userId, sessionId: outcome.sessionId });
        return { kind: 'SIGNED_IN', ...issueTokens({ userId: user.userId, role: user.role, ...outcome }), user };
      }

      await sendCode({ user, challenge: outcome.challenge, verificationId: outcome.verificationId, purpose: outcome.purpose });
      logger.info({ event: 'sign_in_code_sent', userId: user.userId, verificationId: outcome.verificationId, purpose: outcome.purpose });
      return {
        kind: 'CODE_REQUIRED',
        challengeId: outcome.challenge.challengeId,
        purpose: outcome.purpose,
        method: 'EMAIL',
        sentTo: maskEmail(user.email),
        expiresAt: outcome.expiresAt,
        attemptsLeft: MAX_CODE_ATTEMPTS,
      };
    },

    /**
     * The second sign-in step: the code from the e-mail, sent from the same device.
     * Errors: 401 CODE_CHALLENGE_INVALID, CODE_CHALLENGE_ENDED, CODE_EXPIRED, CODE_INVALID
     * (with attemptsLeft) or TOO_MANY_ATTEMPTS; 403 DEVICE_REVOKED.
     */
    async verifyCode({ challengeId, code, deviceKey }, { requestId = 'no-request-id' } = {}) {
      const now = clock.now();
      const nowText = toDbTimestamp(now);

      const outcome = await db.withTransaction(async (connection) => {
        const challenge = await deviceRepository.findChallenge(connection, hashChallengeId(challengeId));
        // A challenge from another device is treated like an unknown one: the code alone is not enough.
        // A code for a forgotten password sets a password; it never signs anybody in.
        if (!challenge || challenge.purpose === 'RECOVERY' || !deviceKey || hashDeviceKey(deviceKey) !== challenge.deviceKeyHash) return { kind: 'INVALID' };
        if (challenge.status !== 'PENDING') return { kind: 'ENDED' };
        if (new Date(challenge.expiresAt) <= now) {
          await deviceRepository.setChallengeStatus(connection, { verificationId: challenge.verificationId, status: 'EXPIRED' });
          return { kind: 'EXPIRED' };
        }
        if (challenge.userStatus !== 'ACTIVE' || challenge.role === 'SYSTEM') {
          await deviceRepository.setChallengeStatus(connection, { verificationId: challenge.verificationId, status: 'CANCELED' });
          return { kind: 'ENDED' };
        }
        if (challenge.deviceStatus === 'REVOKED') {
          await deviceRepository.setChallengeStatus(connection, { verificationId: challenge.verificationId, status: 'CANCELED' });
          return { kind: 'DEVICE_REVOKED' };
        }

        if (!codeMatches(challengeId, code, challenge.codeHash)) return wrongCode(connection, challenge, { requestId, now: nowText });

        const newDevice = challenge.deviceStatus !== 'TRUSTED';
        if (!(await deviceRepository.trustDevice(connection, { deviceId: challenge.deviceId, now: nowText }))) {
          // Removed between the check above and now: no session on a removed device.
          await deviceRepository.setChallengeStatus(connection, { verificationId: challenge.verificationId, status: 'CANCELED' });
          return { kind: 'DEVICE_REVOKED' };
        }
        await deviceRepository.markVerified(connection, { verificationId: challenge.verificationId, attemptCount: challenge.attemptCount + 1, now: nowText });
        await deviceRepository.markEmailVerified(connection, { userId: challenge.userId, now: nowText });
        const session = await startSession(connection, {
          userId: challenge.userId,
          clientType: challenge.clientType,
          deviceId: challenge.deviceId,
          mfaVerifiedAt: nowText,
          now,
        });
        if (newDevice) {
          await auditRepository.addEvent(connection, {
            actorUserId: challenge.userId,
            action: 'DEVICE_TRUSTED',
            resourceType: 'device',
            resourceKey: challenge.deviceId,
            correlationId: requestId,
            occurredAt: nowText,
            metadata: { purpose: challenge.purpose, clientType: challenge.clientType },
          });
          // Tell the owner on all channels, in case it was not them.
          await outboxRepository.addEvent(connection, {
            aggregateType: 'device',
            aggregateKey: challenge.deviceId,
            eventType: 'security.new_device',
            dedupeKey: `security.new_device:${challenge.verificationId}`,
            payload: { deviceId: challenge.deviceId, userId: challenge.userId },
            availableAt: nowText,
          });
        }
        const user = await repository.findUserById(connection, challenge.userId);
        return { kind: 'SIGNED_IN', ...session, user, newDevice, deviceId: challenge.deviceId, clientType: challenge.clientType };
      });

      if (outcome.kind === 'DEVICE_REVOKED') {
        throw forbidden('DEVICE_REVOKED', 'This device was removed from your account. Sign in again from a new device.');
      }
      refuseCode(outcome, 'Please sign in again.');
      logger.info({ event: 'login_succeeded', userId: outcome.user.userId, sessionId: outcome.sessionId, newDevice: outcome.newDevice });
      return {
        ...issueTokens({ userId: outcome.user.userId, role: outcome.user.role, ...outcome }),
        user: outcome.user,
        clientType: outcome.clientType,
      };
    },

    /**
     * Swaps a refresh token for a new access token and a new refresh token.
     * Errors: 401 REFRESH_TOKEN_INVALID, REFRESH_TOKEN_REUSED or SESSION_EXPIRED.
     */
    async refresh({ refreshToken }, { requestId = 'no-request-id' } = {}) {
      if (!refreshToken) throw unauthorized('REFRESH_TOKEN_INVALID', 'Please sign in again.');
      const now = clock.now();
      const nowText = toDbTimestamp(now);
      const tokenHash = tokens.hashRefreshToken(refreshToken);
      const next = tokens.newRefreshToken();

      // The transaction returns an outcome instead of throwing, so that "revoke on reuse" and
      // "mark expired" are committed before we answer with 401.
      const outcome = await db.withTransaction(async (connection) => {
        await repository.lockSessionOfToken(connection, tokenHash); // session first, then the token
        const stored = await repository.findRefreshTokenForUpdate(connection, tokenHash);
        if (!stored) return { kind: 'INVALID' };

        if (stored.status === 'ROTATED' || stored.status === 'REVOKED') {
          // An old token was used again. Someone may have copied it, so end the whole session.
          const revoked = await repository.revokeSession(connection, { sessionId: stored.sessionId, reason: 'REFRESH_REUSE', now: nowText });
          await repository.revokeActiveRefreshTokens(connection, { sessionId: stored.sessionId, now: nowText });
          // Only when this ended the session: a device that was signed out earlier also comes back with an old token.
          if (revoked) {
            await auditRepository.addEvent(connection, {
              actorUserId: null,
              action: 'REFRESH_TOKEN_REUSED',
              resourceType: 'auth_session',
              resourceKey: stored.sessionId,
              correlationId: requestId,
              occurredAt: nowText,
              metadata: { userId: stored.userId },
            });
          }
          return { kind: 'REUSED', sessionId: stored.sessionId, revoked };
        }

        const sessionUsable = stored.sessionStatus === 'ACTIVE' && new Date(stored.sessionExpiresAt) > now && stored.userStatus === 'ACTIVE';
        const tokenUsable = stored.status === 'ACTIVE' && new Date(stored.expiresAt) > now;
        if (!sessionUsable || !tokenUsable) {
          await repository.markRefreshTokenExpired(connection, { tokenId: stored.tokenId });
          if (stored.sessionStatus === 'ACTIVE' && new Date(stored.sessionExpiresAt) <= now) {
            await repository.expireSession(connection, { sessionId: stored.sessionId });
          }
          return { kind: 'EXPIRED' };
        }

        await repository.markRefreshTokenRotated(connection, { tokenId: stored.tokenId, now: nowText });
        await repository.createRefreshToken(connection, {
          sessionId: stored.sessionId,
          tokenHash: next.hash,
          parentTokenId: stored.tokenId,
          issuedAt: nowText,
          // The new token never outlives the session.
          expiresAt: stored.sessionExpiresAt,
        });
        await repository.touchSession(connection, { sessionId: stored.sessionId, now: nowText });
        return { kind: 'ROTATED', stored };
      });

      if (outcome.kind === 'INVALID') throw unauthorized('REFRESH_TOKEN_INVALID', 'Please sign in again.');
      if (outcome.kind === 'EXPIRED') throw unauthorized('SESSION_EXPIRED', 'Your session has ended. Please sign in again.');
      if (outcome.kind === 'REUSED') {
        logger.warn({ event: 'refresh_token_reused', sessionId: outcome.sessionId, sessionRevoked: outcome.revoked });
        throw unauthorized('REFRESH_TOKEN_REUSED', 'For your safety this session was ended. Please sign in again.');
      }

      const { stored } = outcome;
      return issueTokens({
        userId: stored.userId,
        sessionId: stored.sessionId,
        role: stored.role,
        refreshToken: next.token,
        sessionExpiresAt: stored.sessionExpiresAt,
      });
    },

    /**
     * Replaces the signed-in user's own password. Every other session ends; this one goes on.
     * Errors: 400 VALIDATION_FAILED, 403 CURRENT_PASSWORD_WRONG (not 401: clients take that as an ended session).
     */
    async changePassword({ userId, sessionId, currentPassword, newPassword }, { requestId = 'no-request-id' } = {}) {
      passwords.checkPolicy(newPassword, 'newPassword');
      if (newPassword === currentPassword) {
        throw badRequest('VALIDATION_FAILED', 'Please check the highlighted fields.', [
          { location: 'body', field: 'newPassword', issue: 'SAME_AS_CURRENT', message: 'Choose a password that differs from the current one.' },
        ]);
      }
      const wrongPassword = () => {
        logger.info({ event: 'password_change_refused', userId });
        return forbidden('CURRENT_PASSWORD_WRONG', 'The current password is not correct.');
      };
      const user = await db.withConnection((connection) => repository.findUserById(connection, userId));
      if (!(await passwords.verify(currentPassword, user.passwordHash))) throw wrongPassword();
      const newHash = await passwords.hash(newPassword);
      const now = toDbTimestamp(clock.now());

      const outcome = await db.withTransaction(async (connection) => {
        // The user row first, as at sign-in: a sign-in with the old password is now either finished (and ended below) or refused.
        if (!(await repository.changePassword(connection, { userId, oldHash: user.passwordHash, newHash, now }))) return null;
        // The codes before the sessions: a code that is being checked right now may still start one.
        await deviceRepository.cancelPendingCodesOfUser(connection, { userId });
        const sessionsEnded = await repository.revokeOtherSessions(connection, { userId, sessionId, now });
        await auditRepository.addEvent(connection, {
          actorUserId: userId,
          action: 'PASSWORD_CHANGED',
          resourceType: 'app_user',
          resourceKey: userId,
          correlationId: requestId,
          occurredAt: now,
          metadata: { sessionsEnded },
        });
        return { sessionsEnded };
      });
      if (!outcome) throw wrongPassword(); // another request changed it a moment ago
      logger.info({ event: 'password_changed', userId, sessionId, sessionsEnded: outcome.sessionsEnded });
      sendPasswordNotice(user);
    },

    /**
     * Forgotten password, step 1: e-mails a code when the address belongs to an active customer. The answer is the same
     * when it does not, or when this mailbox got its codes for this hour, and it does not wait for the mail server:
     * otherwise a stranger could find out who has an account.
     * @returns {Promise<{ challengeId: string, expiresAt: string }>}
     */
    async forgotPassword({ email }) {
      if (!mailer) throw serviceUnavailable('CODE_NOT_SENT', 'E-mail is switched off, so no code can be sent.');
      const now = clock.now();
      const nowText = toDbTimestamp(now);
      const challenge = newChallenge();
      const expiresAt = toDbTimestamp(addSeconds(now, authConfig.codeTtlSeconds));

      const sent = await db.withTransaction(async (connection) => {
        const user = await repository.lockUserByEmail(connection, email);
        if (!user || user.status !== 'ACTIVE' || user.role !== 'CUSTOMER') return null;
        const since = toDbTimestamp(addSeconds(now, -60 * 60));
        if ((await deviceRepository.countCodesSince(connection, { userId: user.userId, since, recovery: true })) >= RECOVERY_CODES_PER_HOUR) return null;
        // The table wants a device. A stranger must not add one to somebody's list, so it is one that is there already;
        // only an account that never signed in gets a first one, with a key nobody has.
        const deviceId =
          (await deviceRepository.newestDeviceId(connection, user.userId)) ??
          (await deviceRepository.insertDevice(connection, { userId: user.userId, keyHash: hashDeviceKey(newDeviceKey()), clientType: 'WEB', label: null, now: nowText }));
        const verificationId = await deviceRepository.insertChallenge(connection, {
          deviceId,
          userId: user.userId,
          purpose: 'RECOVERY',
          reference: challenge.reference,
          codeHash: challenge.codeHash,
          clientType: 'WEB',
          expiresAt,
          now: nowText,
        });
        return { user, verificationId };
      });

      if (sent) {
        const { user, verificationId } = sent;
        const mail = renderRecoveryCodeEmail({ code: challenge.code, ttlSeconds: authConfig.codeTtlSeconds, username: user.username });
        mailer.send({ to: user.email, ...mail, messageId: signInCodeMessageId(verificationId) }).then(
          () => logger.info({ event: 'recovery_code_sent', userId: user.userId, verificationId }),
          (error) => logger.error({ event: 'recovery_code_not_sent', userId: user.userId, verificationId, errorCode: error.code ?? error.name }),
        );
      }
      return { challengeId: challenge.challengeId, expiresAt };
    },

    /**
     * Forgotten password, step 2: the code and a new password. Every session and every waiting code ends; nobody is signed in.
     * Errors: 400 VALIDATION_FAILED; 401 as verifyCode.
     */
    async resetPassword({ challengeId, code, newPassword }, { requestId = 'no-request-id' } = {}) {
      passwords.checkPolicy(newPassword, 'newPassword');
      const newHash = await passwords.hash(newPassword);
      const now = clock.now();
      const nowText = toDbTimestamp(now);

      const outcome = await db.withTransaction(async (connection) => {
        const challenge = await deviceRepository.findChallenge(connection, hashChallengeId(challengeId));
        if (!challenge || challenge.purpose !== 'RECOVERY') return { kind: 'INVALID' };
        if (challenge.status !== 'PENDING') return { kind: 'ENDED' };
        const { verificationId, userId } = challenge;
        if (new Date(challenge.expiresAt) <= now) {
          await deviceRepository.setChallengeStatus(connection, { verificationId, status: 'EXPIRED' });
          return { kind: 'EXPIRED' };
        }
        if (!codeMatches(challengeId, code, challenge.codeHash)) return wrongCode(connection, challenge, { requestId, now: nowText });
        if (!(await repository.resetPassword(connection, { userId, newHash, now: nowText }))) {
          await deviceRepository.setChallengeStatus(connection, { verificationId, status: 'CANCELED' });
          return { kind: 'ENDED' };
        }
        await deviceRepository.markVerified(connection, { verificationId, attemptCount: challenge.attemptCount + 1, now: nowText });
        await deviceRepository.markEmailVerified(connection, { userId, now: nowText });
        await deviceRepository.cancelPendingCodesOfUser(connection, { userId });
        const sessionsEnded = await repository.revokeOtherSessions(connection, { userId, now: nowText });
        await auditRepository.addEvent(connection, {
          actorUserId: userId,
          action: 'PASSWORD_CHANGED',
          resourceType: 'app_user',
          resourceKey: userId,
          correlationId: requestId,
          occurredAt: nowText,
          metadata: { reason: 'FORGOTTEN', sessionsEnded },
        });
        return { kind: 'CHANGED', user: { userId, username: challenge.username, email: challenge.email }, sessionsEnded };
      });

      refuseCode(outcome, 'Please ask for a new code.');
      logger.info({ event: 'password_reset', userId: outcome.user.userId, sessionsEnded: outcome.sessionsEnded });
      sendPasswordNotice(outcome.user);
    },

    /** Ends the session, all its refresh tokens and the device's push token. Safe to call twice. */
    /**
     * Ends the session of the access token. Returns whether the browser's refresh cookie
     * (`refreshToken`, when it sent one) may be cleared: not when it belongs to ANOTHER session
     * that is still active, for example a second account signed in later in the same browser
     * (backend-dependencies BE-01). Logging out one session never ends another.
     * @returns {Promise<{ clearCookie: boolean }>}
     */
    async logout({ sessionId, refreshToken = null }) {
      const now = toDbTimestamp(clock.now());
      const cookieSession = refreshToken
        ? await db.withConnection((connection) => repository.findSessionOfRefreshToken(connection, tokens.hashRefreshToken(refreshToken)))
        : null;
      const clearCookie = !(cookieSession && cookieSession.sessionId !== sessionId && cookieSession.sessionStatus === 'ACTIVE');
      await db.withTransaction(async (connection) => {
        await repository.lockSession(connection, sessionId); // session first, then its tokens
        await repository.revokeSession(connection, { sessionId, reason: 'LOGOUT', now });
        await repository.revokeActiveRefreshTokens(connection, { sessionId, now });
        const deviceId = await deviceRepository.sessionDeviceId(connection, sessionId);
        if (deviceId !== null) await deviceRepository.endPushForDevice(connection, { deviceId, reason: 'LOGOUT', now });
      });
      logger.info({ event: 'logout', sessionId, clearCookie });
      return { clearCookie };
    },

    /**
     * Turns verified token claims into the signed-in user for this request.
     * Refuses tokens whose session ended, expired or belongs to another user.
     */
    async resolveSession({ userId, sessionId }) {
      const session = await db.withConnection((connection) => repository.findSessionWithUser(connection, sessionId));
      const now = clock.now();
      const usable =
        session &&
        session.userId === userId &&
        session.status === 'ACTIVE' &&
        new Date(session.expiresAt) > now &&
        session.userStatus === 'ACTIVE';
      if (!usable) throw unauthorized('SESSION_ENDED', 'Your session has ended. Please sign in again.');
      return {
        userId: session.userId,
        sessionId: session.sessionId,
        username: session.username,
        role: session.role,
        mfaVerifiedAt: session.mfaVerifiedAt,
      };
    },

    /** The signed-in user's profile, including their active staff roles. */
    async getProfile(userId) {
      const now = toDbTimestamp(clock.now());
      return db.withConnection(async (connection) => {
        const user = await repository.findUserById(connection, userId);
        if (!user) throw unauthorized('SESSION_ENDED', 'Your session has ended. Please sign in again.');
        const staffRoles = user.role === 'STAFF' ? await repository.findActiveStaffRoles(connection, { userId, now }) : [];
        return { user, staffRoles };
      });
    },

    /** Active staff role grants of a user, read fresh from the database. */
    async getActiveStaffRoles(userId) {
      const now = toDbTimestamp(clock.now());
      return db.withConnection((connection) => repository.findActiveStaffRoles(connection, { userId, now }));
    },
  };
}
