/**
 * Notification rules and message templates. Pure functions, no database.
 *
 * Delivery policy (developer guide 15.3):
 * - Types are reference data (BNS_NOTIFICATION_TYPE). A REQUIRED_SERVICE type (order filled,
 *   settlement completed, ...) is always delivered in the app: its IN_APP switch is locked on.
 * - A required SECURITY notice (new device signed in, device check) is a security warning, so it
 *   goes out on EVERY channel its type allows, and none of the SECURITY switches can be turned
 *   off (guide 15.3: required security notices are handled differently from optional ones).
 * - An OPTIONAL type follows the user's switch for its category and channel. Without a saved
 *   switch it is on, except MARKETING, which is off until the user turns it on.
 * - A type that names a consent purpose (marketing needs MARKETING_COMMUNICATIONS) is only
 *   delivered while that consent is GRANTED, whatever the switch says.
 * - IN_APP is always delivered. EMAIL is delivered when EMAIL_ENABLED is on (slice C2, see
 *   email.rules.js). PUSH switches are stored for slice E.
 *
 * Templates (version TEMPLATE_VERSION) exist in Bahasa Indonesia (default) and English, and always
 * say the activity is simulated. They never contain balances, tokens or support message text,
 * because a notification may later be shown on a lock screen.
 */

export const TEMPLATE_VERSION = 'SIM-NOTIF-TPL-1';
export const CHANNELS = Object.freeze(['IN_APP', 'PUSH', 'EMAIL']);
export const CATEGORIES = Object.freeze(['ACCOUNT', 'ORDER', 'CASH', 'COMMUNITY', 'RESEARCH', 'SECURITY', 'SUPPORT', 'MARKETING']);

const isRequired = (type) => type.deliveryRequirement === 'REQUIRED_SERVICE';
const isSecurityNotice = (type) => isRequired(type) && type.category === 'SECURITY';
const defaultEnabled = (category) => category !== 'MARKETING';

/**
 * Should a notification of `type` be delivered on `channel`?
 * @param {object} type          { category, deliveryRequirement, requiredConsentPurpose }
 * @param {boolean|null} saved   the user's saved switch for (category, channel), or null
 * @param {boolean} consentGiven whether the type's consent purpose is currently granted
 */
export function shouldDeliver(type, saved, consentGiven, channel = 'IN_APP') {
  if (isSecurityNotice(type)) return true;
  if (isRequired(type) && channel === 'IN_APP') return true;
  if (type.requiredConsentPurpose && !consentGiven) return false;
  return saved ?? defaultEnabled(type.category);
}

/**
 * The switches the user can see, one row per (category, channel) that some type allows.
 *
 * @param {object[]} types           every notification type
 * @param {Map<string, boolean>} saved  "CATEGORY:CHANNEL" -> saved switch
 * @param {Map<string, boolean>} consents  purpose code -> currently permitted
 * @param {string[]} [deliveredChannels]   channels this installation really delivers
 */
export function preferenceMatrix(types, saved, consents, deliveredChannels = ['IN_APP']) {
  const byCategory = new Map();
  for (const type of types) {
    const entry = byCategory.get(type.category) ?? { channels: new Set(), switchable: new Set(), required: false, security: false, purpose: null };
    for (const channel of type.allowedChannels) {
      entry.channels.add(channel);
      // A channel can be switched off when at least one type on it is not forced through.
      if (!isSecurityNotice(type) && !(isRequired(type) && channel === 'IN_APP')) entry.switchable.add(channel);
    }
    entry.required ||= isRequired(type);
    entry.security ||= isSecurityNotice(type);
    entry.purpose ??= type.requiredConsentPurpose;
    byCategory.set(type.category, entry);
  }
  const rows = [];
  for (const category of CATEGORIES) {
    const entry = byCategory.get(category);
    if (!entry) continue;
    for (const channel of CHANNELS) {
      if (!entry.channels.has(channel)) continue;
      // Locked only when every type of the category on this channel is delivered anyway. Turning
      // COMMUNITY / IN_APP off stops reply notices; moderation notices still arrive.
      const locked = !entry.switchable.has(channel);
      rows.push({
        category,
        channel,
        enabled: locked ? true : (saved.get(`${category}:${channel}`) ?? defaultEnabled(category)),
        locked,
        requiresConsent: entry.purpose,
        consentGiven: entry.purpose ? Boolean(consents.get(entry.purpose)) : null,
        // A switch for a channel that is not delivered yet (PUSH) is kept for later.
        deliveryAvailable: deliveredChannels.includes(channel),
      });
    }
  }
  return rows;
}

/** Can the user change this (category, channel)? Returns an error code, or null when allowed. */
export function preferenceChangeProblem(matrix, { category, channel, enabled }) {
  const row = matrix.find((r) => r.category === category && r.channel === channel);
  if (!row) return 'NOTIFICATION_CHANNEL_NOT_OFFERED';
  if (row.locked && !enabled) return 'NOTIFICATION_REQUIRED';
  return null;
}

// ---------------------------------------------------------------- message templates

/** "5025.00" -> "5.025,00" (id) or "5,025.00" (en). Works on the exact text, no floating point. */
export function formatDecimal(text, language) {
  const [whole, fraction] = String(text).split('.');
  const sep = language === 'en' ? { group: ',', decimal: '.' } : { group: '.', decimal: ',' };
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, sep.group);
  return fraction === undefined ? grouped : `${grouped}${sep.decimal}${fraction}`;
}

const sideText = (side, language) => (language === 'en' ? side : { BUY: 'BELI', SELL: 'JUAL' }[side] ?? side);

const TEMPLATES = {
  ORDER_FILLED: {
    id: (f) =>
      f.complete
        ? { title: 'Order terisi (SIMULASI)', body: `Order ${sideText(f.side, 'id')} ${f.symbol} terisi penuh: ${formatDecimal(f.quantity, 'id')} lembar, terakhir pada harga ${formatDecimal(f.price, 'id')}.` }
        : { title: 'Order terisi sebagian (SIMULASI)', body: `Order ${sideText(f.side, 'id')} ${f.symbol} terisi ${formatDecimal(f.quantity, 'id')} lembar pada harga ${formatDecimal(f.price, 'id')}. Sisa order masih berjalan.` },
    en: (f) =>
      f.complete
        ? { title: 'Order filled (SIMULATED)', body: `Your ${f.side} order for ${f.symbol} is fully filled: ${formatDecimal(f.quantity, 'en')} shares, last at ${formatDecimal(f.price, 'en')}.` }
        : { title: 'Order partly filled (SIMULATED)', body: `Your ${f.side} order for ${f.symbol} filled ${formatDecimal(f.quantity, 'en')} shares at ${formatDecimal(f.price, 'en')}. The rest is still working.` },
  },
  ORDER_EXPIRED: {
    id: (f) => ({
      title: 'Order berakhir (SIMULASI)',
      body:
        f.filledQuantity > 0
          ? `Order ${sideText(f.side, 'id')} ${f.symbol} berakhir di akhir sesi. ${formatDecimal(f.filledQuantity, 'id')} dari ${formatDecimal(f.quantity, 'id')} lembar sudah terisi; sisanya tidak dilanjutkan.`
          : `Order ${sideText(f.side, 'id')} ${f.symbol} berakhir di akhir sesi tanpa terisi.`,
    }),
    en: (f) => ({
      title: 'Order expired (SIMULATED)',
      body:
        f.filledQuantity > 0
          ? `Your ${f.side} order for ${f.symbol} expired at the end of the session. ${formatDecimal(f.filledQuantity, 'en')} of ${formatDecimal(f.quantity, 'en')} shares were filled; the rest was not.`
          : `Your ${f.side} order for ${f.symbol} expired at the end of the session without a fill.`,
    }),
  },
  SETTLEMENT_COMPLETED: {
    id: (f) => ({ title: 'Penyelesaian transaksi selesai (SIMULASI)', body: `Transaksi ${sideText(f.side, 'id')} ${f.symbol} sebanyak ${formatDecimal(f.quantity, 'id')} lembar sudah selesai (settled).` }),
    en: (f) => ({ title: 'Trade settled (SIMULATED)', body: `Your ${f.side} trade of ${formatDecimal(f.quantity, 'en')} ${f.symbol} shares has settled.` }),
  },
  ACCOUNT_APPROVED: {
    id: (f) => ({ title: 'Akun simulasi siap', body: `Akun "${f.label}" sudah dibuka. Semua dana dan transaksi di akun ini adalah simulasi.` }),
    en: (f) => ({ title: 'Paper account ready', body: `Your account "${f.label}" is open. All money and trades in it are simulated.` }),
  },
  SUPPORT_REPLY: {
    id: (f) =>
      f.resolved
        ? { title: 'Kasus dukungan selesai', body: `Kasus ${f.caseNumber} telah diselesaikan. Buka aplikasi untuk melihat detailnya.` }
        : { title: 'Balasan dari tim dukungan', body: `Ada balasan baru untuk kasus ${f.caseNumber}. Buka aplikasi untuk membacanya.` },
    en: (f) =>
      f.resolved
        ? { title: 'Support case resolved', body: `Case ${f.caseNumber} was resolved. Open the app for the details.` }
        : { title: 'Reply from support', body: `There is a new reply on case ${f.caseNumber}. Open the app to read it.` },
  },
  // Slice C2. Only says that the document exists: no balances in the text (guide 15.3).
  DOCUMENT_READY: {
    id: (f) =>
      f.documentType === 'MONTHLY_STATEMENT'
        ? { title: 'Laporan bulanan siap (SIMULASI)', body: `Laporan bulanan ${f.month} untuk akun simulasi #${f.accountId} sudah bisa diunduh.` }
        : { title: 'Konfirmasi transaksi siap (SIMULASI)', body: `Konfirmasi transaksi untuk order #${f.orderId} sudah bisa diunduh.` },
    en: (f) =>
      f.documentType === 'MONTHLY_STATEMENT'
        ? { title: 'Monthly statement ready (SIMULATED)', body: `The ${f.month} statement of paper account #${f.accountId} is ready to download.` }
        : { title: 'Trade confirmation ready (SIMULATED)', body: `The trade confirmation for order #${f.orderId} is ready to download.` },
  },
  // Slice D1. Never the reply text or the moderator's reason: the author reads those in the app.
  COMMUNITY_REPLY: {
    id: (f) => ({ title: 'Balasan baru di postingan Anda', body: `@${f.replierHandle} membalas postingan Anda. Buka aplikasi untuk membacanya.` }),
    en: (f) => ({ title: 'New reply to your post', body: `@${f.replierHandle} replied to your post. Open the app to read it.` }),
  },
  CONTENT_MODERATED: {
    id: (f) => MODERATION_TEXT[f.outcome].id(f.isReply ? 'Balasan' : 'Postingan', f),
    en: (f) => MODERATION_TEXT[f.outcome].en(f.isReply ? 'reply' : 'post', f),
  },
  // Slice E1. Sent on every channel, so the owner hears about it even if someone else signed in.
  NEW_DEVICE_SIGN_IN: {
    id: (f) => ({
      title: 'Perangkat baru masuk ke akun Anda',
      body: `Akun Anda baru saja dipakai masuk dari ${deviceText(f, 'id')}. Jika itu bukan Anda, hapus perangkat itu di Pengaturan > Perangkat dan segera ganti kata sandi.`,
    }),
    en: (f) => ({
      title: 'New device signed in',
      body: `Your account was just used to sign in from ${deviceText(f, 'en')}. If this was not you, remove the device in Settings > Devices and change your password.`,
    }),
  },
};

/** "a browser" / "the app on "Pixel 8"" etc. The label is the user's own name for the device. */
function deviceText({ clientType, label }, language) {
  const kind = { id: { WEB: 'browser', MOBILE: 'aplikasi' }, en: { WEB: 'a browser', MOBILE: 'the app' } }[language][clientType] ?? (language === 'en' ? 'a device' : 'perangkat');
  if (!label) return language === 'en' ? kind : `${kind} baru`;
  return language === 'en' ? `${kind} on "${label}"` : `${kind} di "${label}"`;
}

/** "2026-12-10 14:30" in Jakarta time (UTC+7, no daylight saving). */
const jakartaDateTime = (iso) => new Date(new Date(iso).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');

/** CONTENT_MODERATED texts per outcome; `what` is "Postingan"/"Balasan" (id) or "post"/"reply" (en). */
const MODERATION_TEXT = {
  HELD: {
    id: (what) => ({ title: `${what} Anda sedang ditinjau`, body: `${what} Anda ditahan untuk ditinjau moderator sebelum tampil. Buka aplikasi untuk detailnya.` }),
    en: (what) => ({ title: `Your ${what} is being reviewed`, body: `Your ${what} is held for a moderator before it is shown. Open the app for the details.` }),
  },
  RESTORED: {
    id: (what) => ({ title: `${what} Anda tampil kembali`, body: `Moderator meninjau ${what.toLowerCase()} Anda dan menampilkannya.` }),
    en: (what) => ({ title: `Your ${what} is visible`, body: `A moderator reviewed your ${what} and it is shown.` }),
  },
  HIDDEN: {
    id: (what) => ({ title: `${what} Anda disembunyikan`, body: `Moderator menyembunyikan ${what.toLowerCase()} Anda. Buka aplikasi untuk melihat alasannya.` }),
    en: (what) => ({ title: `Your ${what} was hidden`, body: `A moderator hid your ${what}. Open the app to see why.` }),
  },
  REMOVED: {
    id: (what) => ({ title: `${what} Anda dihapus`, body: `Moderator menghapus ${what.toLowerCase()} Anda. Buka aplikasi untuk melihat alasannya.` }),
    en: (what) => ({ title: `Your ${what} was removed`, body: `A moderator removed your ${what}. Open the app to see why.` }),
  },
  WARNED: {
    id: (what) => ({ title: 'Peringatan dari moderator', body: `Moderator memberi peringatan tentang ${what.toLowerCase()} Anda. Buka aplikasi untuk melihat alasannya.` }),
    en: (what) => ({ title: 'Warning from a moderator', body: `A moderator warned you about your ${what}. Open the app to see why.` }),
  },
  RESTRICTED: {
    id: (_what, f) => ({
      title: 'Akses komunitas Anda dibatasi',
      body: f.restrictionEndsAt
        ? `Moderator membatasi akses Anda sampai ${jakartaDateTime(f.restrictionEndsAt)} WIB. Buka aplikasi untuk detailnya.`
        : 'Moderator membatasi akses Anda sampai pembatasan ini dicabut. Buka aplikasi untuk detailnya.',
    }),
    en: (_what, f) => ({
      title: 'Your community access is limited',
      body: f.restrictionEndsAt
        ? `A moderator limited what you can do until ${jakartaDateTime(f.restrictionEndsAt)} WIB. Open the app for the details.`
        : 'A moderator limited what you can do until the restriction is lifted. Open the app for the details.',
    }),
  },
};

/** Title and body of a notification. `language` is "id" or "en" (anything else falls back to "id"). */
export function renderNotification(typeCode, facts, language = 'id') {
  const template = TEMPLATES[typeCode];
  if (!template) throw new Error(`NO_TEMPLATE:${typeCode}`);
  return (template[language] ?? template.id)(facts);
}
