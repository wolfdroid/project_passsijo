# 0010. Data retention, privacy and support access

- **Status:** Open
- **Related:** D16
- **Owner:** Scope and release, with Backend

## What exists now

- Consents and accepted terms are kept with their full history (slice C1).
- Logs replace passwords, tokens, cookies and secrets with `[REDACTED]`, and log the route pattern, not the real URL.
- Device keys, sign-in codes and refresh tokens are stored only as hashes.
- Risk answers are stored as option codes only. Public profiles never show accounts, holdings or the user id.
- E-mail goes only to verified addresses.
- The education chatbot sends the user's question and the matching lesson text to Google's Gemini API, with no user id or account data. BIONS does not store or log the question.

## To decide

1. **How long to keep each kind of data:** sessions, audit records, notifications, e-mails, documents, uploads, quotes and price bars. Decide what happens at the end of that time.
2. **A user's own data:** how to export it and how to delete or anonymize it, and what must stay (for example audit records).
3. **Support access:** what support staff may see of a customer's data, and how each look is audited.
4. **Outside providers:** what the SMTP server, FCM push and Gemini receive, and what they may keep.

## Evidence

- Backend README sections 5 and 6f
