import { user as demoUser } from '../data/index.js';
import { deepFreeze } from '../data/freeze.js';
import { STAFF_FIXTURES, staffGrantsOf } from './staffUsers.js';

/**
 * The fictional users of the mock authentication. Every address uses the reserved ".test" domain, and every person and
 * username is made up. The business dataset of Batch 5 (src/mocks/data) is not changed: `raka_demo` is the same
 * person as its `user`.
 *
 * `device` is how the (single) simulated browser stands with the account at the start:
 *   TRUSTED  signs in without a code (customers only: staff always get a code)
 *   NEW      a device the account has not used: a code is required
 *   REVOKED  removed by the owner: sign-in answers 403 DEVICE_REVOKED
 *
 * All users share one sign-in phrase (credentials.js). What each user is meant to show:
 *   raka_demo          normal customer on a trusted device              -> 200
 *   pengguna_baru      customer on a new device                         -> 202 NEW_DEVICE_SIGN_IN
 *   sinta_ops          staff (SUPPORT)                                  -> 202 STAFF_SIGN_IN at every sign-in
 *   staf_kedaluwarsa   staff whose only role has ended                  -> signs in, but the role is not active
 *   perangkat_dihapus  customer whose device was removed                -> 403 DEVICE_REVOKED
 *   tanpa_email        customer without an e-mail address               -> 403 VERIFICATION_UNAVAILABLE (needs a code)
 *   akun_tersuspensi   suspended customer                               -> 401 INVALID_CREDENTIALS
 *   sistem_internal    role SYSTEM                                      -> 401 INVALID_CREDENTIALS (never signs in)
 */

const person = (fields) => ({ status: 'ACTIVE', emailVerified: true, staffRoles: [], ...fields });

export const MOCK_USERS = deepFreeze([
  person({ ...demoUser, staffRoles: [], device: 'TRUSTED' }),
  person({ userId: 2, username: 'pengguna_baru', role: 'CUSTOMER', email: 'pengguna.baru@example.test', emailVerified: false, device: 'NEW' }),
  person({ userId: 3, username: 'sinta_ops', role: 'STAFF', email: 'sinta.ops@example.test', staffRoles: [{ code: 'SUPPORT', expiresAt: null }], device: 'NEW' }),
  person({ userId: 4, username: 'staf_kedaluwarsa', role: 'STAFF', email: 'staf.kedaluwarsa@example.test', staffRoles: [{ code: 'SUPPORT', expiresAt: '2026-11-01T00:00:00Z' }], device: 'NEW' }),
  person({ userId: 5, username: 'perangkat_dihapus', role: 'CUSTOMER', email: 'perangkat.dihapus@example.test', device: 'REVOKED' }),
  person({ userId: 6, username: 'tanpa_email', role: 'CUSTOMER', email: null, emailVerified: false, device: 'NEW' }),
  person({ userId: 7, username: 'akun_tersuspensi', role: 'CUSTOMER', status: 'SUSPENDED', email: 'akun.tersuspensi@example.test', device: 'TRUSTED' }),
  person({ userId: 8, username: 'sistem_internal', role: 'SYSTEM', email: null, emailVerified: false, device: 'TRUSTED' }),
]);

// ---------------------------------------------------------------------------------------------- registered users (Batch 18b)

/**
 * The users made by POST /auth/register during this page's life (memory only; resetAuthMock forgets them). They are CUSTOMERs on a NEW device, their
 * e-mail is not verified, and they sign in like the fixture users: the password check, the 202 code, the session and GET /me all find them here.
 * The fixture list above is never changed. The synthetic password each one chose is kept as a one-way fingerprint of the MOCK (not of the app),
 * only so the mock can tell a right password from a wrong one; it is never returned and the app never sees it. A fixture user gets one too once they change their password.
 */
const registered = [];
const fingerprints = new Map(); // userId -> fingerprint of the chosen password

function fingerprint(text) {
  let hash = 0x811c9dc5; // FNV-1a 32 bit: enough to tell two synthetic passwords apart, not a security feature
  for (const character of `mock-only:${text}`) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16);
}

const statuses = new Map(); // userId -> the status staff gave this user (PUT /staff/users/{userId}/status)
const everyUser = () => [...MOCK_USERS, ...STAFF_FIXTURES, ...registered].map((user) => (statuses.has(user.userId) ? { ...user, status: statuses.get(user.userId) } : user)); // the staff of Batch 21b (staffUsers.js) are looked up like the others

export function resetRegisteredUsers() {
  registered.length = 0;
  statuses.clear();
  fingerprints.clear();
}

export const setMockUserStatus = (userId, status) => void statuses.set(userId, status);

export const isUsernameTaken = (username) => everyUser().some((candidate) => candidate.username === username);
export const findMockUserByEmail = (email) => everyUser().find((candidate) => typeof candidate.email === 'string' && candidate.email.toLowerCase() === email.toLowerCase()) ?? null;
export const isEmailTaken = (email) => findMockUserByEmail(email) !== null;

/** @param {{ username: string, email: string, password: string }} input already validated by the handler (username and e-mail in lower case) */
export function createRegisteredUser({ username, email, password }) {
  const userId = Math.max(...[...MOCK_USERS, ...registered].map((candidate) => candidate.userId)) + 1; // the ids of the staff of staffUsers.js (901 and up) are not counted: a customer who registers keeps the next number
  const user = deepFreeze(person({ userId, username, role: 'CUSTOMER', email, emailVerified: false, device: 'NEW', registered: true }));
  registered.push(user);
  setOwnPassword(userId, password);
  return user;
}

/** True for a user made by registering. */
export const isRegisteredUser = (user) => user !== null && user !== undefined && user.registered === true;
/** Whether this user chose a password (by registering, or by changing it); every other mock user has the shared mock phrase. */
export const hasOwnPassword = (userId) => fingerprints.has(userId);
export const setOwnPassword = (userId, password) => void fingerprints.set(userId, fingerprint(password));
export const matchesOwnPassword = (userId, password) => typeof password === 'string' && fingerprints.get(userId) === fingerprint(password);
export const listRegisteredUsers = () => registered.map((user) => ({ ...user }));

export function findMockUserById(userId) {
  return everyUser().find((candidate) => candidate.userId === userId) ?? null;
}

/** Like the backend: the name is trimmed and compared in lower case. */
export function findMockUserByUsername(username) {
  if (typeof username !== 'string') return null;
  const wanted = username.trim().toLowerCase();
  return everyUser().find((candidate) => candidate.username === wanted) ?? null;
}

/** schema User of the contract: what the sign-in answer carries. */
export function toUserResponse(user) {
  return { userId: user.userId, username: user.username, role: user.role, status: user.status, email: user.email, emailVerified: user.emailVerified };
}

/** schema Profile: User + staffRoles (only STAFF have any). The answer of GET /me. */
export function toProfileResponse(user) {
  return { ...toUserResponse(user), staffRoles: user.role === 'STAFF' ? structuredClone(staffGrantsOf(user)) : [] };
}

/** Hides most of an address, like the backend: "budi.sim@example.com" -> "b*******@example.com". */
export function maskEmail(email) {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  const name = email.slice(0, at);
  return `${name[0]}${'*'.repeat(Math.max(name.length - 1, 3))}${email.slice(at)}`;
}
