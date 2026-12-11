/**
 * Rejects request bodies that are not JSON with HTTP 415.
 *
 * Without this, a body sent as text/plain would simply be ignored and the client would get a
 * confusing validation error instead of "wrong content type".
 *
 * Exception (slice D2): a POST to one of `rawBodyPaths` carries a raw file (an upload). Those
 * routes read the body as a stream and check its type themselves.
 */
import { AppError } from '../shared/errors.js';

const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH']);

export function requireJson({ rawBodyPaths = [] } = {}) {
  // The router ignores letter case and a trailing slash, so this check does too.
  const normal = (path) => path.replace(/\/+$/, '').toLowerCase();
  const rawPaths = new Set(rawBodyPaths.map(normal));
  return (req, _res, next) => {
    if (req.method === 'POST' && rawPaths.has(normal(req.path))) return next();
    const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined;
    if (METHODS_WITH_BODY.has(req.method) && hasBody && !req.is('application/json')) {
      return next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the request body as application/json.'));
    }
    return next();
  };
}
