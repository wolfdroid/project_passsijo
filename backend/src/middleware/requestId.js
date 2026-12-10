/**
 * Gives every request a server-generated id.
 *
 * The id is returned in the `X-Request-Id` response header, written in every log line for the
 * request, and included in error responses. A user can quote it to support, and we can find the
 * matching log lines. We do not trust an id sent by the client.
 */
import { newUuid } from '../shared/crypto.js';
import { runWithRequest } from '../shared/requestContext.js';

export function requestId() {
  return (req, res, next) => {
    req.id = newUuid();
    res.setHeader('X-Request-Id', req.id);
    // Every log line written while serving this request carries its id (shared/requestContext.js).
    runWithRequest({ requestId: req.id }, next);
  };
}
