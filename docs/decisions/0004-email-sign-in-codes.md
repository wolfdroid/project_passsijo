# 0004. Sign-in codes by e-mail

- **Status:** Accepted, 4 December 2026 (slice E1)
- **Related:** D05, D06
- **Owner:** Backend

## Context

The guide keeps a staff OTP step and a check for new devices. It lets us choose a local flow or an identity provider.

## Decision

- **Local flow with e-mailed 6-digit codes.** A code is needed for every staff sign-in (this is their MFA step) and for every customer device the account has not used before.
- **The code is sent during the sign-in request**, not through the outbox. The outbox would have to store the code until the worker sends it. This way only a hash of the code is ever stored.
- **No switch to skip codes.** The API refuses to start without `EMAIL_ENABLED=true`, in DEV and TEST too. DEV uses Mailpit; the tests read codes from a fake mailer, and the Bruno run reads them from Mailpit.
- A device is a random 32-byte key that only the client keeps. The database stores only hashes of keys and codes.

## Consequences

- No authenticator app (TOTP), SMS or passkeys yet.
- No recovery path for someone who lost access to their mailbox; support has to help.
- **Forgotten password, since 28 December 2026:** a customer sets a new password with a code from their mailbox. Every session ends, and nobody is signed in by it. Staff cannot do this: the same mailbox gets their sign-in codes, so it alone would open the staff console. An ADMIN helps them.
- A trusted device stays trusted until it is removed.
- **Known gap (28 December 2026):** NIST SP 800-63B-4 does not accept a code by e-mail as a second factor, and it can be phished. That is fine for a closed demo. Before real people use BIONS, staff need a passkey or a security key ([more](../integration/10-security-standards.md#sign-in-nist-sp-800-63b-4)).

## Evidence

- [`log-e1.md`](../logs/log-e1.md)
- `backend/src/modules/identity/` and its unit, API and Oracle tests
- `backend/bruno/02-sign-in/`
