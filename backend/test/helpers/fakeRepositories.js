/**
 * In-memory repositories with the same functions as the Oracle ones.
 *
 * They follow the same rules as the SQL (unique usernames, "only ACTIVE rows change", one ACTIVE
 * refresh token per session, ...), so API tests exercise the real services and middleware.
 * Data lives in `store.data`, which fakeDb.js restores when a transaction fails.
 */
import { conflict } from '../../src/shared/errors.js';

/**
 * A fresh store with demo data: two customers, one staff admin, accounts, instruments, quotes.
 * Users have an e-mail address, because a new device (and every staff sign-in) needs an e-mailed code.
 */
export function createStore() {
  return {
    data: {
      nextId: 1000,
      users: [
        { userId: 1, username: 'budi', passwordHash: null, role: 'CUSTOMER', status: 'ACTIVE', email: 'budi@bions.test', emailVerifiedAt: null, failedLoginCount: 0, lockedUntil: null },
        { userId: 2, username: 'sari', passwordHash: null, role: 'CUSTOMER', status: 'ACTIVE', email: 'sari@bions.test', emailVerifiedAt: null, failedLoginCount: 0, lockedUntil: null },
        { userId: 3, username: 'admin', passwordHash: null, role: 'STAFF', status: 'ACTIVE', email: 'admin@bions.test', emailVerifiedAt: null, failedLoginCount: 0, lockedUntil: null },
        { userId: 4, username: 'system', passwordHash: null, role: 'SYSTEM', status: 'ACTIVE', email: null, emailVerifiedAt: null, failedLoginCount: 0, lockedUntil: null },
      ],
      sessions: [],
      refreshTokens: [],
      devices: [],
      verifications: [],
      pushRegistrations: [],
      outboxEvents: [],
      roleGrants: [{ userId: 3, code: 'ADMIN', validFrom: '2026-01-01T00:00:00.000Z', expiresAt: null, revokedAt: null }],
      accounts: [
        { accountId: 11, userId: 1, label: 'Budi paper', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', createdAt: '2026-03-01T00:00:00.000Z' },
        { accountId: 22, userId: 2, label: 'Sari paper', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', createdAt: '2026-03-01T00:00:00.000Z' },
      ],
      runs: [
        { paperRunId: 101, accountId: 11, status: 'ACTIVE', startedAt: '2026-03-01T00:00:00.000Z', endedAt: null, rulesVersion: 'SIM-RULES-1.2', engineVersion: 'SIM-ENGINE-1.1', cashAvailabilityPolicy: 'SETTLED_ONLY' },
      ],
      instruments: [
        { instrumentId: 1, symbol: 'BNSA', name: 'Bank Nusa (SIM)', status: 'ACTIVE', assetType: 'EQUITY', currency: 'IDR', venueCode: 'SIM-IDX', lotSize: 100, settlementDays: 2 },
        { instrumentId: 2, symbol: 'AAAA', name: 'Alpha (SIM)', status: 'ACTIVE', assetType: 'EQUITY', currency: 'IDR', venueCode: 'SIM-IDX', lotSize: 100, settlementDays: 2 },
      ],
      quotes: [
        { instrumentId: 1, quoteId: 9, observedAt: '2026-12-02T03:00:00.000Z', lastPrice: '5025.00', bidPrice: '5020.00', askPrice: '5025.00', tradingStatus: 'TRADING', sourceSequence: 7, dataMode: 'SYNTHETIC', datasetName: 'SIM' },
      ],
      policy: { versionCode: 'SIM-RULES-1.2', maxQuoteAgeSeconds: 15 },
      dailyBars: [
        { instrumentId: 1, sessionDate: '2026-12-01', open: '5000.00', high: '5050.00', low: '4975.00', close: '5025.00', previousClose: '5000.00', lowerLimit: '4000.00', upperLimit: '6250.00', volume: 1200, turnover: '6030000.00', isFinal: true, revisionNo: 1, availableAt: '2026-12-01T01:45:00.000Z' },
        { instrumentId: 1, sessionDate: '2026-12-02', open: '5025.00', high: '5025.00', low: '5025.00', close: '5025.00', previousClose: '5025.00', lowerLimit: '4025.00', upperLimit: '6275.00', volume: 0, turnover: '0.00', isFinal: false, revisionNo: 1, availableAt: '2026-12-02T01:45:00.000Z' },
      ],
      minuteBars: [
        { instrumentId: 1, startsAt: '2026-12-01T08:00:00.000Z', open: '5000.00', high: '5000.00', low: '5000.00', close: '5000.00' },
        { instrumentId: 1, startsAt: '2026-12-02T02:59:00.000Z', open: '5000.00', high: '5050.00', low: '5000.00', close: '5025.00' },
        { instrumentId: 1, startsAt: '2026-12-02T03:00:00.000Z', open: '5025.00', high: '5025.00', low: '5025.00', close: '5025.00' },
      ],
      indexBars: [
        { indexId: 1, sessionDate: '2026-02-27', open: '7180.0000', high: '7210.0000', low: '7170.0000', close: '7200.0000', previousClose: '7180.0000', revisionNo: 1, availableAt: '2026-02-27T09:30:00.000Z' },
        { indexId: 1, sessionDate: '2026-03-02', open: '7200.0000', high: '7250.0000', low: '7190.0000', close: '7231.8000', previousClose: '7200.0000', revisionNo: 1, availableAt: '2026-03-02T09:30:00.000Z' },
      ],
      indexLevels: [
        { indexId: 1, code: 'SIMCOMP', name: 'Composite (SIM)', methodology: 'SIM index methodology v1', sessionDate: '2026-03-02', open: '7200.0000', high: '7250.0000', low: '7190.0000', close: '7231.8000', previousClose: '7200.0000', availableAt: '2026-03-02T09:30:00.000Z' },
        { indexId: 2, code: 'SIMNEW', name: 'No data yet (SIM)', methodology: 'SIM index methodology v1', sessionDate: null, open: null, high: null, low: null, close: null, previousClose: null, availableAt: null },
      ],
      tradingDays: [
        {
          sessionId: 700, venueCode: 'SIM-IDX', timeZone: 'Asia/Jakarta', sessionDate: '2026-12-02', isSettlementDay: true,
          opensAt: '2026-12-02T02:00:00.000Z', closesAt: '2026-12-02T09:00:00.000Z',
          phases: [
            { phaseCode: 'PRE_OPENING', sequenceNo: 1, startsAt: '2026-12-02T01:45:00.000Z', endsAt: '2026-12-02T02:00:00.000Z', acceptsOrders: true, allowsMatching: false },
            { phaseCode: 'SESSION_1', sequenceNo: 2, startsAt: '2026-12-02T02:00:00.000Z', endsAt: '2026-12-02T05:00:00.000Z', acceptsOrders: true, allowsMatching: true },
          ],
        },
      ],
      serviceEvents: [],
      publishedLessons: [],
      educationState: { enabled: true, modelApproved: false },
      auditEvents: [],
      opsBacklogs: {
        outbox: { due: 0, oldestDueAt: null, expiredClaims: 0, dead: 0 },
        settlements: { overdue: 0, oldestDueAt: null },
        unknownOrders: { count: 0, oldestSince: null },
        market: { newestQuoteAt: '2026-12-02T03:00:00.000Z' },
        documents: { pending: 0, oldestPendingAt: null, failed: 0 },
        email: { queued: 0, oldestQueuedAt: null },
        scans: { pending: 0, oldestPendingAt: null, failed: 0 },
      },
      validationViolations: 0,
    },
  };
}

const later = (a, b) => new Date(a) > new Date(b);

export function createFakeRepositories(store) {
  const d = () => store.data;
  const newId = () => ++d().nextId;

  const auth = {
    async findUserByUsername(_c, username) {
      const user = d().users.find((u) => u.username === username);
      return user ? { ...user } : null;
    },
    async findUserById(_c, userId) {
      const user = d().users.find((u) => u.userId === userId);
      return user ? { ...user } : null;
    },
    async lockUserByEmail(_c, email) {
      const user = d().users.find((u) => u.email === email);
      return user ? { ...user } : null;
    },
    async resetPassword(_c, { userId, newHash }) {
      const user = d().users.find((u) => u.userId === userId && u.status === 'ACTIVE' && u.role === 'CUSTOMER');
      if (user) Object.assign(user, { passwordHash: newHash, failedLoginCount: 0, lockedUntil: null });
      return Boolean(user);
    },
    async createUser(_c, { username, email, passwordHash, role }) {
      if (d().users.some((u) => u.username === username)) throw conflict('USERNAME_TAKEN', 'This username is already used.');
      if (email && d().users.some((u) => u.email === email)) throw conflict('EMAIL_TAKEN', 'This e-mail address is already used.');
      const userId = newId();
      d().users.push({ userId, username, passwordHash, role, status: 'ACTIVE', email: email ?? null, emailVerifiedAt: null, failedLoginCount: 0, lockedUntil: null });
      return userId;
    },
    async recordFailedLogin(_c, { userId, maxAttempts, lockUntil }) {
      const user = d().users.find((u) => u.userId === userId);
      if (user.failedLoginCount + 1 >= maxAttempts) {
        user.lockedUntil = lockUntil;
        user.failedLoginCount = 0;
        return { locked: true };
      }
      user.failedLoginCount += 1;
      return { locked: false };
    },
    async recordSuccessfulLogin(_c, { userId, passwordHash }) {
      const user = d().users.find((u) => u.userId === userId && u.passwordHash === passwordHash);
      if (!user) return false;
      user.failedLoginCount = 0;
      user.lockedUntil = null;
      return true;
    },
    async changePassword(_c, { userId, oldHash, newHash }) {
      const user = d().users.find((u) => u.userId === userId && u.passwordHash === oldHash);
      if (user) user.passwordHash = newHash;
      return Boolean(user);
    },
    async revokeOtherSessions(_c, { userId, sessionId, now }) {
      const others = d().sessions.filter((s) => s.userId === userId && s.sessionId !== sessionId && s.status === 'ACTIVE');
      for (const other of others) {
        await auth.revokeActiveRefreshTokens(_c, { sessionId: other.sessionId, now });
        await auth.revokeSession(_c, { sessionId: other.sessionId, reason: 'PASSWORD_CHANGED', now });
      }
      return others.length;
    },
    async createSession(_c, { userId, clientType, deviceId = null, mfaVerifiedAt = null, issuedAt, expiresAt }) {
      const sessionId = newId();
      d().sessions.push({ sessionId, userId, clientType, deviceId, status: 'ACTIVE', issuedAt, expiresAt, lastSeenAt: issuedAt, mfaVerifiedAt, revokedAt: null, revokeReason: null });
      return sessionId;
    },
    async findSessionWithUser(_c, sessionId) {
      const session = d().sessions.find((s) => s.sessionId === sessionId);
      if (!session) return null;
      const user = d().users.find((u) => u.userId === session.userId);
      return { sessionId, userId: session.userId, status: session.status, expiresAt: session.expiresAt, mfaVerifiedAt: session.mfaVerifiedAt, username: user.username, role: user.role, userStatus: user.status };
    },
    async touchSession(_c, { sessionId, now }) {
      d().sessions.find((s) => s.sessionId === sessionId).lastSeenAt = now;
    },
    async revokeSession(_c, { sessionId, reason, now }) {
      const session = d().sessions.find((s) => s.sessionId === sessionId && s.status === 'ACTIVE');
      if (!session) return false;
      Object.assign(session, { status: 'REVOKED', revokedAt: now, revokeReason: reason });
      return true;
    },
    async expireSession(_c, { sessionId }) {
      const session = d().sessions.find((s) => s.sessionId === sessionId && s.status === 'ACTIVE');
      if (session) session.status = 'EXPIRED';
    },
    async revokeActiveRefreshTokens(_c, { sessionId, now }) {
      for (const token of d().refreshTokens) {
        if (token.sessionId === sessionId && token.status === 'ACTIVE') Object.assign(token, { status: 'REVOKED', revokedAt: now });
      }
    },
    async createRefreshToken(_c, { sessionId, tokenHash, parentTokenId, issuedAt, expiresAt }) {
      // Same rule as the unique index UX_BNS_REFRESH_TOKEN_ACTIVE.
      if (d().refreshTokens.some((t) => t.sessionId === sessionId && t.status === 'ACTIVE')) throw new Error('ORA-00001 UX_BNS_REFRESH_TOKEN_ACTIVE');
      const tokenId = newId();
      d().refreshTokens.push({ tokenId, sessionId, tokenHash, parentTokenId, status: 'ACTIVE', issuedAt, expiresAt, usedAt: null, revokedAt: null });
      return tokenId;
    },
    // Locks are no-ops in memory: tests run one request at a time.
    async lockSessionOfToken(_c, tokenHash) {
      return d().refreshTokens.some((t) => t.tokenHash === tokenHash);
    },
    async lockSession() {},
    async findSessionOfRefreshToken(_c, tokenHash) {
      const token = d().refreshTokens.find((t) => t.tokenHash === tokenHash);
      if (!token) return null;
      return { sessionId: token.sessionId, sessionStatus: d().sessions.find((s) => s.sessionId === token.sessionId).status };
    },
    async findRefreshTokenForUpdate(_c, tokenHash) {
      const token = d().refreshTokens.find((t) => t.tokenHash === tokenHash);
      if (!token) return null;
      const session = d().sessions.find((s) => s.sessionId === token.sessionId);
      const user = d().users.find((u) => u.userId === session.userId);
      return { tokenId: token.tokenId, sessionId: session.sessionId, status: token.status, expiresAt: token.expiresAt, userId: user.userId, sessionStatus: session.status, sessionExpiresAt: session.expiresAt, role: user.role, userStatus: user.status };
    },
    async markRefreshTokenRotated(_c, { tokenId, now }) {
      const token = d().refreshTokens.find((t) => t.tokenId === tokenId && t.status === 'ACTIVE');
      if (token) Object.assign(token, { status: 'ROTATED', usedAt: now });
    },
    async markRefreshTokenExpired(_c, { tokenId }) {
      const token = d().refreshTokens.find((t) => t.tokenId === tokenId && t.status === 'ACTIVE');
      if (token) token.status = 'EXPIRED';
    },
    async findActiveStaffRoles(_c, { userId, now }) {
      return d()
        .roleGrants.filter((g) => g.userId === userId && !g.revokedAt && !later(g.validFrom, now) && (!g.expiresAt || later(g.expiresAt, now)))
        .map((g) => ({ code: g.code, expiresAt: g.expiresAt }));
    },
  };

  // Devices, sign-in code challenges and push tokens (same rules as device.repository.js).
  const deviceView = ({ keyHash: _k, ...device }) => ({ ...device });
  const pushView = ({ tokenHash: _t, revokedAt: _r, revokeReason: _w, ...push }) => ({ ...push });
  const endPushRows = (rows, { reason, now }) => {
    for (const push of rows) Object.assign(push, { status: 'REVOKED', revokedAt: now, revokeReason: reason });
    return rows.length > 0;
  };
  const device = {
    async findDeviceByKey(_c, { userId, keyHash }) {
      const found = d().devices.find((x) => x.userId === userId && x.keyHash === keyHash);
      return found ? deviceView(found) : null;
    },
    async insertDevice(_c, { userId, keyHash, clientType, label, now }) {
      if (d().devices.some((x) => x.userId === userId && x.keyHash === keyHash)) return null;
      const deviceId = newId();
      d().devices.push({ deviceId, userId, keyHash, status: 'PENDING', clientType, label, createdAt: now, lastSeenAt: now, trustedAt: null, revokedAt: null });
      return deviceId;
    },
    async findDevice(_c, { userId, deviceId }) {
      const found = d().devices.find((x) => x.deviceId === deviceId && x.userId === userId);
      return found ? deviceView(found) : null;
    },
    async listDevices(_c, userId) {
      return d()
        .devices.filter((x) => x.userId === userId && x.status !== 'REVOKED')
        .sort((a, b) => (later(a.lastSeenAt, b.lastSeenAt) ? -1 : later(b.lastSeenAt, a.lastSeenAt) ? 1 : b.deviceId - a.deviceId))
        .map((x) => ({ ...deviceView(x), pushRegistered: d().pushRegistrations.some((p) => p.deviceId === x.deviceId && p.status === 'ACTIVE') }));
    },
    async touchDevice(_c, { deviceId, now, label = null }) {
      const found = d().devices.find((x) => x.deviceId === deviceId);
      found.lastSeenAt = now;
      if (label !== null) found.label = label;
    },
    async trustDevice(_c, { deviceId, now }) {
      const found = d().devices.find((x) => x.deviceId === deviceId && x.status !== 'REVOKED');
      if (!found) return false;
      Object.assign(found, { status: 'TRUSTED', trustedAt: now, lastSeenAt: now });
      return true;
    },
    async setLabel(_c, { deviceId, label }) {
      d().devices.find((x) => x.deviceId === deviceId).label = label;
    },
    async revokeDevice(_c, { deviceId, now }) {
      const found = d().devices.find((x) => x.deviceId === deviceId && x.status !== 'REVOKED');
      if (!found) return false;
      Object.assign(found, { status: 'REVOKED', revokedAt: now });
      return true;
    },
    async sessionDeviceId(_c, sessionId) {
      return d().sessions.find((s) => s.sessionId === sessionId)?.deviceId ?? null;
    },
    async revokeDeviceSessions(_c, { deviceId, now }) {
      const sessions = d().sessions.filter((s) => s.deviceId === deviceId && s.status === 'ACTIVE');
      for (const session of sessions) {
        Object.assign(session, { status: 'REVOKED', revokedAt: now, revokeReason: 'DEVICE_REVOKED' });
        for (const token of d().refreshTokens) {
          if (token.sessionId === session.sessionId && token.status === 'ACTIVE') Object.assign(token, { status: 'REVOKED', revokedAt: now });
        }
      }
      return sessions.length;
    },
    async newestDeviceId(_c, userId) {
      return d().devices.filter((x) => x.userId === userId).map((x) => x.deviceId).sort((a, b) => b - a)[0] ?? null;
    },
    async countCodesSince(_c, { userId, since, recovery = false }) {
      return d().verifications.filter((v) => v.userId === userId && (v.purpose === 'RECOVERY') === recovery && !later(since, v.createdAt)).length;
    },
    async cancelPendingCodes(_c, { deviceId }) {
      for (const v of d().verifications) if (v.deviceId === deviceId && v.status === 'PENDING') v.status = 'CANCELED';
    },
    async cancelPendingCodesOfUser(_c, { userId }) {
      for (const v of d().verifications) if (v.userId === userId && v.status === 'PENDING') v.status = 'CANCELED';
    },
    async insertChallenge(_c, { deviceId, userId, purpose, reference, codeHash, clientType, expiresAt, now }) {
      const verificationId = newId();
      d().verifications.push({ verificationId, deviceId, userId, purpose, reference, codeHash, clientType, expiresAt, status: 'PENDING', attemptCount: 0, createdAt: now, verifiedAt: null });
      return verificationId;
    },
    async findChallenge(_c, reference) {
      const v = d().verifications.find((x) => x.reference === reference);
      if (!v) return null;
      const dev = d().devices.find((x) => x.deviceId === v.deviceId);
      const user = d().users.find((u) => u.userId === v.userId);
      return {
        verificationId: v.verificationId, deviceId: v.deviceId, userId: v.userId, purpose: v.purpose, codeHash: v.codeHash,
        clientType: v.clientType, status: v.status, attemptCount: v.attemptCount, expiresAt: v.expiresAt,
        deviceKeyHash: dev.keyHash, deviceStatus: dev.status, deviceLabel: dev.label,
        username: user.username, role: user.role, userStatus: user.status, email: user.email, emailVerifiedAt: user.emailVerifiedAt,
      };
    },
    async recordWrongCode(_c, { verificationId, attemptCount, failed }) {
      const v = d().verifications.find((x) => x.verificationId === verificationId && x.status === 'PENDING');
      if (v) Object.assign(v, { attemptCount, status: failed ? 'FAILED' : v.status });
    },
    async setChallengeStatus(_c, { verificationId, status }) {
      const v = d().verifications.find((x) => x.verificationId === verificationId && x.status === 'PENDING');
      if (v) v.status = status;
    },
    async markVerified(_c, { verificationId, attemptCount, now }) {
      const v = d().verifications.find((x) => x.verificationId === verificationId && x.status === 'PENDING');
      if (v) Object.assign(v, { status: 'VERIFIED', verifiedAt: now, attemptCount });
    },
    async markEmailVerified(_c, { userId, now }) {
      const user = d().users.find((u) => u.userId === userId);
      if (!user.emailVerifiedAt) user.emailVerifiedAt = now;
    },
    async findActivePushForDevice(_c, deviceId) {
      const push = d().pushRegistrations.find((p) => p.deviceId === deviceId && p.status === 'ACTIVE');
      return push ? pushView(push) : null;
    },
    async findActivePushByToken(_c, tokenHash) {
      const push = d().pushRegistrations.find((p) => p.tokenHash === tokenHash && p.status === 'ACTIVE');
      return push ? pushView(push) : null;
    },
    async insertPush(_c, { userId, deviceId, provider, platform, token, tokenHash, now }) {
      // Same rules as the partial unique indexes: one ACTIVE row per device and per token.
      if (d().pushRegistrations.some((p) => p.status === 'ACTIVE' && (p.deviceId === deviceId || p.tokenHash === tokenHash))) {
        throw new Error('ORA-00001 UX_BNS_PUSH_REGISTRATION_ACTIVE');
      }
      const pushRegistrationId = newId();
      d().pushRegistrations.push({ pushRegistrationId, userId, deviceId, provider, platform, token, tokenHash, status: 'ACTIVE', registeredAt: now, lastSeenAt: now, revokedAt: null, revokeReason: null });
      return pushRegistrationId;
    },
    async touchPush(_c, { pushRegistrationId, now }) {
      d().pushRegistrations.find((p) => p.pushRegistrationId === pushRegistrationId).lastSeenAt = now;
    },
    async endPush(_c, { pushRegistrationId, reason, now }) {
      endPushRows(d().pushRegistrations.filter((p) => p.pushRegistrationId === pushRegistrationId && p.status === 'ACTIVE'), { reason, now });
    },
    async endPushForDevice(_c, { deviceId, reason, now }) {
      return endPushRows(d().pushRegistrations.filter((p) => p.deviceId === deviceId && p.status === 'ACTIVE'), { reason, now });
    },
  };

  const outbox = {
    async addEvent(_c, event) {
      if (d().outboxEvents.some((e) => e.dedupeKey === event.dedupeKey)) return null;
      const id = newId();
      d().outboxEvents.push({ id, ...event });
      return id;
    },
  };

  const runNumberOf = (run) => d().runs.filter((r) => r.accountId === run.accountId && (r.startedAt < run.startedAt || (r.startedAt === run.startedAt && r.paperRunId <= run.paperRunId))).length;
  const activeRunOf = (accountId) => {
    const run = d().runs.find((r) => r.accountId === accountId && r.status === 'ACTIVE');
    return run ? { paperRunId: run.paperRunId, runNumber: runNumberOf(run), startedAt: run.startedAt, rulesVersion: run.rulesVersion, cashAvailabilityPolicy: run.cashAvailabilityPolicy } : null;
  };
  const publicAccount = ({ userId: _owner, ...account }) => ({ ...account, activeRun: activeRunOf(account.accountId) });

  const accounts = {
    async listAccountsForUser(_c, userId) {
      return d().accounts.filter((a) => a.userId === userId).map(publicAccount);
    },
    async findAccountForUser(_c, { accountId, userId }) {
      const account = d().accounts.find((a) => a.accountId === accountId && a.userId === userId);
      return account ? publicAccount(account) : null;
    },
    async listRunsForAccount(_c, accountId) {
      return d().runs.filter((r) => r.accountId === accountId).map(({ accountId: _a, ...run }) => ({ ...run, runNumber: runNumberOf({ ...run, accountId }) }));
    },
  };

  // Same search as the SQL: the code starts with q, or the name contains it (case ignored).
  const matches = (q) => (i) => !q || i.symbol.toUpperCase().startsWith(q.toUpperCase()) || i.name.toUpperCase().includes(q.toUpperCase());
  const newestBar = (instrumentId) =>
    d().dailyBars.filter((b) => b.instrumentId === instrumentId).sort((a, b) => b.sessionDate.localeCompare(a.sessionDate) || b.revisionNo - a.revisionNo)[0];

  const market = {
    countInstruments: async (_c, { q } = {}) => d().instruments.filter(matches(q)).length,
    async listInstruments(_c, { offset, limit, q }) {
      return d().instruments.filter(matches(q)).sort((a, b) => a.symbol.localeCompare(b.symbol) || a.instrumentId - b.instrumentId).slice(offset, offset + limit);
    },
    async listLatestDayFigures(_c, { instrumentIds }) {
      const bars = new Map();
      const quotes = new Map();
      for (const instrumentId of instrumentIds) {
        const bar = newestBar(instrumentId);
        if (bar) {
          const { open, high, low, close, previousClose, volume, turnover, isFinal, sessionDate } = bar;
          bars.set(instrumentId, { sessionDate, open, high, low, close, previousClose, volume, frequency: bar.frequency ?? null, turnover, isFinal });
        }
        const quote = d().quotes.find((q) => q.instrumentId === instrumentId);
        if (quote) quotes.set(instrumentId, { lastPrice: quote.lastPrice, observedAt: quote.observedAt });
      }
      return { bars, quotes };
    },
    async findIndex(_c, indexId) {
      const index = d().indexLevels.find((i) => i.indexId === indexId);
      return index ? { indexId, code: index.code, name: index.name, methodology: index.methodology } : null;
    },
    async listIndexBars(_c, { indexId, from, to }) {
      return d().indexBars.filter((b) => b.indexId === indexId && b.sessionDate >= from && b.sessionDate <= to).map(({ indexId: _i, ...bar }) => bar);
    },
    async summarizeSession(_c, { sessionDate }) {
      const day = sessionDate ?? d().dailyBars.map((b) => b.sessionDate).sort().at(-1);
      const bars = d().dailyBars.filter((b) => b.sessionDate === day);
      if (bars.length === 0) return null;
      const traded = bars.filter((b) => b.close !== null && b.previousClose !== null);
      const sum = (values) => values.reduce((a, b) => a + b, 0);
      return {
        sessionDate: day,
        stocks: bars.length,
        advancers: traded.filter((b) => Number(b.close) > Number(b.previousClose)).length,
        decliners: traded.filter((b) => Number(b.close) < Number(b.previousClose)).length,
        unchanged: traded.filter((b) => Number(b.close) === Number(b.previousClose)).length,
        notTraded: bars.length - traded.length,
        volume: sum(bars.map((b) => b.volume)),
        value: sum(bars.map((b) => Number(b.turnover))).toFixed(2),
        frequency: sum(bars.map((b) => b.frequency ?? 0)),
        isFinal: bars.every((b) => b.isFinal),
      };
    },
    async findInstrument(_c, { instrumentId }) {
      const instrument = d().instruments.find((i) => i.instrumentId === instrumentId);
      return instrument ? { ...instrument, priceStepRules: { bands: [] }, priceLimit: null } : null;
    },
    async findLatestQuote(_c, { instrumentId }) {
      const quote = d().quotes.find((q) => q.instrumentId === instrumentId);
      if (!quote) return null;
      const { instrumentId: _i, ...rest } = quote;
      return rest;
    },
    findActiveSimulationPolicy: async () => d().policy,
    async listDailyBars(_c, { instrumentId, from, to }) {
      return d().dailyBars.filter((b) => b.instrumentId === instrumentId && b.sessionDate >= from && b.sessionDate <= to).map(({ instrumentId: _i, ...bar }) => bar);
    },
    async listMinuteBars(_c, { instrumentId, from, to }) {
      return d().minuteBars.filter((b) => b.instrumentId === instrumentId && b.startsAt >= from && b.startsAt < to).map(({ instrumentId: _i, ...bar }) => bar);
    },
    async listIndexLevels() {
      const dates = d().dailyBars.map((b) => b.sessionDate).sort();
      return { newestMarketSessionDate: dates.at(-1) ?? null, indices: d().indexLevels };
    },
    async findSession(_c, { sessionDate }) {
      const day = d().tradingDays.find((t) => t.sessionDate === sessionDate);
      if (!day) return null;
      const { phases: _p, ...session } = day;
      return session;
    },
    listPhases: async (_c, sessionId) => d().tradingDays.find((t) => t.sessionId === sessionId)?.phases ?? [],
  };

  // Newest event per service that is already in effect (same rule as the SQL).
  const serviceControls = {
    async findLatestEvents(_c, { environment, now }) {
      const latest = new Map();
      for (const event of d().serviceEvents) {
        if ((event.environment ?? environment) !== environment || later(event.effectiveAt, now)) continue;
        const current = latest.get(event.serviceCode);
        if (!current || !later(current.effectiveAt, event.effectiveAt)) latest.set(event.serviceCode, event);
      }
      return [...latest.values()].map(({ serviceCode, action, effectiveAt, expiresAt, reason }) => ({ serviceCode, action, effectiveAt, expiresAt, reason }));
    },
    async addEvent(_c, event) {
      const id = newId();
      d().serviceEvents.push({ id, ...event });
      return id;
    },
  };

  const auditMatches = ({ action, resourceType, resourceKey, actorUserId, from, to }) => (e) =>
    (!action || e.action === action) &&
    (!resourceType || e.resourceType === resourceType) &&
    (!resourceKey || String(e.resourceKey) === resourceKey) &&
    (!actorUserId || e.actorUserId === actorUserId) &&
    (!from || !later(from, e.occurredAt)) &&
    (!to || !later(e.occurredAt, to));
  const audit = {
    async addEvent(_c, event) {
      const id = newId();
      d().auditEvents.push({ id, ...event });
      return id;
    },
    countEvents: async (_c, filter) => d().auditEvents.filter(auditMatches(filter)).length,
    async listEvents(_c, { offset, limit, ...filter }) {
      return d()
        .auditEvents.filter(auditMatches(filter))
        .sort((a, b) => (later(a.occurredAt, b.occurredAt) ? -1 : later(b.occurredAt, a.occurredAt) ? 1 : b.id - a.id))
        .slice(offset, offset + limit)
        .map((e) => {
          const actor = e.actorUserId === null ? null : d().users.find((u) => u.userId === e.actorUserId);
          return {
            auditEventId: e.id,
            occurredAt: e.occurredAt,
            actor: actor ? { userId: actor.userId, username: actor.username, role: actor.role } : null,
            action: e.action,
            resourceType: e.resourceType,
            resourceKey: String(e.resourceKey),
            correlationId: e.correlationId,
            metadata: e.metadata ?? {},
          };
        });
    },
  };

  const opsStatus = {
    readBacklogs: async () => structuredClone(d().opsBacklogs),
    countValidationViolations: async () => d().validationViolations,
  };

  /** Only what the assistant reads; the workflow is tested on Oracle. */
  const research = { listPublishedLessons: async () => structuredClone(d().publishedLessons) };

  const education = {
    findState: async () => ({ ...d().educationState }),
    addCapabilityEvent: async (_c, { action }) => { d().educationState.enabled = action === 'ENABLE'; },
  };

  return { auth, device, outbox, accounts, market, serviceControls, audit, opsStatus, research, education };
}
