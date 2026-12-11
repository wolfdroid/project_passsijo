/**
 * SQL for notifications (BNS_NOTIFICATION_TYPE, BNS_NOTIFICATION_PREFERENCE, BNS_NOTIFICATION),
 * plus the small look-ups the message templates need.
 *
 * BNS_NOTIFICATION has a unique key on (user_id, dedupe_key). The worker uses the outbox event's
 * dedupe key, so delivering the same event twice can never create a second notification.
 */
import { returningId } from '../../db/oracle.js';
import { isUniqueViolation, violatedConstraint } from '../../db/oracleErrors.js';
import { toBoolean, toCount, toId } from '../../shared/ids.js';
import { normalizeDecimal } from '../../shared/money.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

function mapType(row) {
  return {
    typeId: toId(row.NOTIFICATION_TYPE_ID),
    code: row.CODE,
    category: row.CATEGORY,
    deliveryRequirement: row.DELIVERY_REQUIREMENT,
    requiredConsentPurpose: row.REQUIRED_CONSENT_PURPOSE,
    allowedChannels: JSON.parse(row.ALLOWED_CHANNELS),
    policyVersion: row.POLICY_VERSION,
  };
}

function mapNotification(row) {
  return {
    notificationId: toId(row.NOTIFICATION_ID),
    type: row.CODE,
    category: row.CATEGORY,
    title: row.TITLE,
    body: row.BODY,
    deepLink: row.DEEP_LINK,
    readAt: row.READ_AT,
    createdAt: row.CREATED_AT,
  };
}

const TYPE_COLUMNS = 'notification_type_id, code, category, delivery_requirement, required_consent_purpose, allowed_channels, policy_version';
const NOTIFICATION_SELECT = `
  SELECT n.notification_id, t.code, t.category, n.title, n.body, n.deep_link,
         ${tsText('n.read_at')} AS read_at, ${tsText('n.created_at')} AS created_at
    FROM bns_notification n
    JOIN bns_notification_type t ON t.notification_type_id = n.notification_type_id`;

export const notificationRepository = {
  async listTypes(connection) {
    const result = await connection.execute(`SELECT ${TYPE_COLUMNS} FROM bns_notification_type ORDER BY code`);
    return result.rows.map(mapType);
  },

  async findType(connection, code) {
    const result = await connection.execute(`SELECT ${TYPE_COLUMNS} FROM bns_notification_type WHERE code = :code`, { code });
    return result.rows[0] ? mapType(result.rows[0]) : null;
  },

  /** Saved switches of the user: Map "CATEGORY:CHANNEL" -> boolean. */
  async listPreferences(connection, userId) {
    const result = await connection.execute('SELECT category, channel, enabled FROM bns_notification_preference WHERE user_id = :userId', { userId });
    return new Map(result.rows.map((row) => [`${row.CATEGORY}:${row.CHANNEL}`, toBoolean(row.ENABLED)]));
  },

  /** Inserts or changes one switch. Call with the user row locked. */
  async savePreference(connection, { userId, category, channel, enabled }) {
    await connection.execute(
      `MERGE INTO bns_notification_preference p
       USING (SELECT :userId AS user_id, :category AS category, :channel AS channel FROM dual) s
          ON (p.user_id = s.user_id AND p.category = s.category AND p.channel = s.channel)
        WHEN MATCHED THEN UPDATE SET enabled = :enabled
        WHEN NOT MATCHED THEN INSERT (user_id, category, channel, enabled) VALUES (:userId, :category, :channel, :enabled)`,
      { userId, category, channel, enabled: enabled ? 1 : 0 },
    );
  },

  async lockUser(connection, userId) {
    await connection.execute('SELECT user_id FROM bns_app_users WHERE user_id = :userId FOR UPDATE', { userId });
  },

  /** The user's language for message templates ("id" when never set). */
  async findLanguage(connection, userId) {
    const result = await connection.execute('SELECT language_code FROM bns_user_preference WHERE user_id = :userId', { userId });
    return result.rows[0]?.LANGUAGE_CODE ?? 'id';
  },

  /**
   * Adds a notification once. Returns the new notification id, or null when one with the same
   * (user, dedupe key) already exists (a repeated delivery of the same event).
   */
  async insertOnce(connection, { userId, dedupeKey, typeId, title, body, deepLink, readAt = null }) {
    try {
      const result = await connection.execute(
        `INSERT INTO bns_notification (user_id, dedupe_key, title, body, deep_link, notification_type_id, read_at)
         VALUES (:userId, :dedupeKey, :title, :body, :deepLink, :typeId, ${tsParam('readAt')})
         RETURNING notification_id INTO :id`,
        { userId, dedupeKey, title, body, deepLink, typeId, readAt, id: returningId() },
      );
      return toId(result.outBinds.id[0]);
    } catch (error) {
      if (isUniqueViolation(error) && violatedConstraint(error) === 'UQ_BNS_NOTIFICATION_USER_ID_DEDUPE_KEY') return null;
      throw error;
    }
  },

  // ------------------------------------------------------------ e-mail delivery (slice C2)

  /** Where and whether the user can get e-mail: { status, email, verified }, or null. */
  /**
   * A hard bounce: the address is no longer verified. Only while it is still the same address, so
   * a bounce of an old address never touches a newly changed one. Returns true when it changed.
   */
  async markEmailBounced(connection, { userId, email }) {
    const result = await connection.execute(
      `UPDATE bns_app_users SET email_verified_at = NULL
        WHERE user_id = :userId AND email_normalized = :email AND email_verified_at IS NOT NULL`,
      { userId, email },
    );
    return result.rowsAffected === 1;
  },

  /** The user's ACTIVE push registrations on devices that are not revoked, newest first. */
  async pushTargets(connection, { userId, limit }) {
    const result = await connection.execute(
      `SELECT p.push_registration_id, p.platform, p.token
         FROM bns_push_registration p JOIN bns_device d ON d.device_id = p.device_id
        WHERE p.user_id = :userId AND p.status = 'ACTIVE' AND d.status <> 'REVOKED'
        ORDER BY p.last_seen_at DESC, p.push_registration_id DESC
        FETCH FIRST :limit ROWS ONLY`,
      { userId, limit },
    );
    return result.rows.map((row) => ({ pushRegistrationId: toId(row.PUSH_REGISTRATION_ID), platform: row.PLATFORM, token: row.TOKEN }));
  },

  /** The provider said this token will never work: switch it off. */
  async markPushInvalid(connection, { pushRegistrationId, now }) {
    await connection.execute(
      `UPDATE bns_push_registration SET status = 'INVALID', revoked_at = ${tsParam('now')}, revoke_reason = 'INVALID_TOKEN'
        WHERE push_registration_id = :pushRegistrationId AND status = 'ACTIVE'`,
      { pushRegistrationId, now },
    );
  },

  async emailContact(connection, userId) {
    const result = await connection.execute(
      'SELECT status, email_normalized, email_verified_at FROM bns_app_users WHERE user_id = :userId',
      { userId },
    );
    const row = result.rows[0];
    return row ? { status: row.STATUS, email: row.EMAIL_NORMALIZED, verified: row.EMAIL_VERIFIED_AT !== null } : null;
  },

  /**
   * Queues one send attempt. `createdAt` is the worker's clock, because the retry wait is measured
   * from it (attempt n waits retryDelay(n - 1) after its row was created).
   */
  async queueDelivery(connection, { notificationId, channel, attemptNo, createdAt }) {
    await connection.execute(
      `INSERT INTO bns_notification_delivery (notification_id, channel, attempt_no, status, created_at)
       VALUES (:notificationId, :channel, :attemptNo, 'QUEUED', ${tsParam('createdAt')})`,
      { notificationId, channel, attemptNo, createdAt },
    );
  },

  /**
   * Claims the next due e-mail attempt for one send. It locks the row (SKIP LOCKED, so two workers
   * never take the same row) and writes sent_at = now as the "send started" mark: the e-mail is
   * sent AFTER this transaction commits, and no other worker takes a row whose mark is newer than
   * `staleBefore`. A QUEUED row with an older mark was being sent by a worker that stopped before
   * recording the result; it comes back with `interrupted: true` and is not marked again.
   * Returns the attempt with its notification, type and `claimedAt` (the mark), or null.
   * @param {object} args
   * @param {string} args.now
   * @param {string} args.staleBefore
   * @param {number} [args.onlyUserId] tests only: look at this user's e-mails only
   */
  async claimNextEmail(connection, options) {
    return this.claimNext(connection, { ...options, channel: 'EMAIL' });
  },

  /** Claims the next due attempt of one channel (EMAIL or PUSH); see claimNextEmail. */
  async claimNext(connection, { channel, now, staleBefore, onlyUserId = null }) {
    const locked = await connection.execute(
      `SELECT d.notification_delivery_id
         FROM bns_notification_delivery d
        WHERE d.channel = :channel AND d.status = 'QUEUED'
          AND (d.sent_at IS NULL OR d.sent_at < ${tsParam('staleBefore')})
          AND d.created_at <= ${tsParam('now')}
              - NUMTODSINTERVAL(CASE WHEN d.attempt_no = 1 THEN 0 ELSE LEAST(60 * POWER(2, d.attempt_no - 2), 3600) END, 'SECOND')
          AND (:onlyUserId IS NULL OR EXISTS (
                SELECT 1 FROM bns_notification n WHERE n.notification_id = d.notification_id AND n.user_id = :onlyUserId))
          AND ROWNUM <= 5
          FOR UPDATE SKIP LOCKED`,
      { channel, now, staleBefore, onlyUserId },
    );
    if (locked.rows.length === 0) return null;
    const result = await connection.execute(
      `SELECT d.notification_delivery_id, d.notification_id, d.attempt_no, ${tsText('d.sent_at')} AS sent_at,
              n.user_id, n.title, n.body, n.deep_link,
              ${TYPE_COLUMNS.split(', ').map((c) => `t.${c}`).join(', ')}
         FROM bns_notification_delivery d
         JOIN bns_notification n ON n.notification_id = d.notification_id
         JOIN bns_notification_type t ON t.notification_type_id = n.notification_type_id
        WHERE d.notification_delivery_id = :deliveryId`,
      { deliveryId: locked.rows[0].NOTIFICATION_DELIVERY_ID },
    );
    const row = result.rows[0];
    const deliveryId = toId(row.NOTIFICATION_DELIVERY_ID);
    const interrupted = row.SENT_AT !== null;
    if (!interrupted) {
      await connection.execute(
        `UPDATE bns_notification_delivery SET sent_at = ${tsParam('now')} WHERE notification_delivery_id = :deliveryId`,
        { deliveryId, now },
      );
    }
    return {
      deliveryId,
      interrupted,
      claimedAt: interrupted ? row.SENT_AT : now,
      notificationId: toId(row.NOTIFICATION_ID),
      attemptNo: toCount(row.ATTEMPT_NO),
      userId: toId(row.USER_ID),
      title: row.TITLE,
      body: row.BODY,
      deepLink: row.DEEP_LINK,
      type: mapType(row),
    };
  },

  /**
   * Ends a QUEUED attempt as SENT or FAILED. With `claimedAt`, only while that claim still holds
   * (sent_at unchanged): a worker whose claim was taken over cannot overwrite the newer result.
   * Returns false when nothing changed.
   */
  async finishDelivery(connection, { deliveryId, status, providerMessageId = null, sentAt = null, claimedAt = null }) {
    const result = await connection.execute(
      `UPDATE bns_notification_delivery
          SET status = :status, provider_message_id = :providerMessageId,
              sent_at = CASE WHEN :sentAt IS NULL THEN NULL ELSE ${tsParam('sentAt')} END
        WHERE notification_delivery_id = :deliveryId AND status = 'QUEUED'
          AND (:claimedAt IS NULL OR sent_at = ${tsParam('claimedAt')})`,
      { deliveryId, status, providerMessageId, sentAt, claimedAt },
    );
    return result.rowsAffected === 1;
  },

  async countNotifications(connection, { userId, unreadOnly }) {
    const result = await connection.execute(
      `SELECT COUNT(*) AS total, COUNT(CASE WHEN read_at IS NULL THEN 1 END) AS unread
         FROM bns_notification WHERE user_id = :userId`,
      { userId },
    );
    const row = result.rows[0];
    return { total: toCount(unreadOnly ? row.UNREAD : row.TOTAL), unread: toCount(row.UNREAD) };
  },

  /** Newest first; the id breaks ties so paging is stable. */
  async listNotifications(connection, { userId, unreadOnly, offset, limit }) {
    const result = await connection.execute(
      `${NOTIFICATION_SELECT}
        WHERE n.user_id = :userId ${unreadOnly ? 'AND n.read_at IS NULL' : ''}
        ORDER BY n.created_at DESC, n.notification_id DESC
       OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { userId, offset, limit },
    );
    return result.rows.map(mapNotification);
  },

  async findNotification(connection, { userId, notificationId }) {
    const result = await connection.execute(`${NOTIFICATION_SELECT} WHERE n.notification_id = :notificationId AND n.user_id = :userId`, { notificationId, userId });
    return result.rows[0] ? mapNotification(result.rows[0]) : null;
  },

  /** Sets read_at once (a second call keeps the first time). Returns false when not the user's. */
  async markRead(connection, { userId, notificationId, now }) {
    const result = await connection.execute(
      `UPDATE bns_notification SET read_at = NVL(read_at, ${tsParam('now')})
        WHERE notification_id = :notificationId AND user_id = :userId`,
      { notificationId, userId, now },
    );
    return result.rowsAffected === 1;
  },

  /** Marks every unread notification of the user as read. Returns how many changed. */
  async markAllRead(connection, { userId, now }) {
    const result = await connection.execute(`UPDATE bns_notification SET read_at = ${tsParam('now')} WHERE user_id = :userId AND read_at IS NULL`, { userId, now });
    return result.rowsAffected;
  },

  // ------------------------------------------------------------ facts for the templates

  /** Owner, side, symbol and quantities of an order. */
  async orderFacts(connection, orderId) {
    const result = await connection.execute(
      `SELECT a.user_id, o.account_id, o.side, o.quantity, o.status, i.symbol,
              (SELECT NVL(SUM(f.quantity), 0) FROM bns_execution_fill f WHERE f.order_id = o.order_id) AS filled_quantity,
              (SELECT f.price FROM bns_execution_fill f WHERE f.order_id = o.order_id
                ORDER BY f.executed_at DESC, f.fill_id DESC FETCH FIRST 1 ROWS ONLY) AS last_fill_price
         FROM bns_trade_order o
         JOIN bns_investment_account a ON a.account_id = o.account_id
         JOIN bns_instrument i ON i.instrument_id = o.instrument_id
        WHERE o.order_id = :orderId`,
      { orderId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      userId: toId(row.USER_ID),
      accountId: toId(row.ACCOUNT_ID),
      side: row.SIDE,
      symbol: row.SYMBOL,
      status: row.STATUS,
      quantity: toCount(row.QUANTITY),
      filledQuantity: toCount(row.FILLED_QUANTITY),
      lastFillPrice: row.LAST_FILL_PRICE === null ? null : normalizeDecimal(row.LAST_FILL_PRICE),
    };
  },

  /** Owner, side, symbol and quantity of the fill a settlement belongs to. */
  async settlementFacts(connection, settlementId) {
    const result = await connection.execute(
      `SELECT a.user_id, o.order_id, o.side, f.quantity, f.price, i.symbol
         FROM bns_trade_settlement st
         JOIN bns_execution_fill f ON f.fill_id = st.fill_id
         JOIN bns_trade_order o ON o.order_id = f.order_id
         JOIN bns_investment_account a ON a.account_id = o.account_id
         JOIN bns_instrument i ON i.instrument_id = o.instrument_id
        WHERE st.trade_settlement_id = :settlementId`,
      { settlementId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return { userId: toId(row.USER_ID), orderId: toId(row.ORDER_ID), side: row.SIDE, symbol: row.SYMBOL, quantity: toCount(row.QUANTITY), price: normalizeDecimal(row.PRICE) };
  },

  async accountFacts(connection, accountId) {
    const result = await connection.execute('SELECT user_id, label FROM bns_investment_account WHERE account_id = :accountId', { accountId });
    const row = result.rows[0];
    return row ? { userId: toId(row.USER_ID), label: row.LABEL } : null;
  },

  async supportCaseFacts(connection, caseId) {
    const result = await connection.execute('SELECT user_id, case_number FROM bns_support_case WHERE case_id = :caseId', { caseId });
    const row = result.rows[0];
    return row ? { userId: toId(row.USER_ID), caseNumber: row.CASE_NUMBER } : null;
  },

  /** Owner and kind of a generated document (slice C2). */
  async documentFacts(connection, documentId) {
    const result = await connection.execute(
      `SELECT a.user_id, d.account_id, d.document_type, d.order_id, TO_CHAR(d.period_start, 'YYYY-MM') AS month
         FROM bns_generated_document d
         JOIN bns_investment_account a ON a.account_id = d.account_id
        WHERE d.generated_document_id = :documentId`,
      { documentId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      userId: toId(row.USER_ID),
      accountId: toId(row.ACCOUNT_ID),
      documentType: row.DOCUMENT_TYPE,
      orderId: row.ORDER_ID === null ? null : toId(row.ORDER_ID),
      month: row.MONTH,
    };
  },

  /** A device that was just trusted (slice E1): whose it is, and how the owner would recognise it. */
  async deviceFacts(connection, deviceId) {
    const result = await connection.execute(`SELECT user_id, client_type, label FROM bns_device WHERE device_id = :deviceId`, { deviceId });
    const row = result.rows[0];
    if (!row) return null;
    return { userId: toId(row.USER_ID), clientType: row.CLIENT_TYPE ?? null, label: row.LABEL ?? null };
  },

  /**
   * A reply and the post it answers (slice D1): who wrote each, and whether the reply is still
   * published (a reply held or hidden before the worker runs tells nobody).
   */
  async replyFacts(connection, replyPostId) {
    const result = await connection.execute(
      `SELECT r.status, rp.handle AS replier_handle, rp.user_id AS replier_user_id, pp.user_id AS author_user_id
         FROM bns_community_post r
         JOIN bns_public_profile rp ON rp.profile_id = r.author_profile_id
         JOIN bns_community_post p ON p.post_id = r.parent_post_id
         JOIN bns_public_profile pp ON pp.profile_id = p.author_profile_id
        WHERE r.post_id = :replyPostId`,
      { replyPostId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return { status: row.STATUS, replierHandle: row.REPLIER_HANDLE, replierUserId: toId(row.REPLIER_USER_ID), userId: toId(row.AUTHOR_USER_ID) };
  },

  /** The author of the post a moderation decision is about (slice D1). */
  async moderationFacts(connection, moderationActionId) {
    const result = await connection.execute(
      `SELECT pp.user_id, p.post_id, p.parent_post_id
         FROM bns_moderation_action a
         JOIN bns_post_revision r ON r.post_revision_id = a.post_revision_id
         JOIN bns_community_post p ON p.post_id = r.post_id
         JOIN bns_public_profile pp ON pp.profile_id = p.author_profile_id
        WHERE a.moderation_action_id = :moderationActionId`,
      { moderationActionId },
    );
    const row = result.rows[0];
    return row ? { userId: toId(row.USER_ID), postId: toId(row.POST_ID), isReply: row.PARENT_POST_ID !== null } : null;
  },
};
