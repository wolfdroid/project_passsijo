/**
 * Small HTTP helpers shared by several routers.
 */

/** Content-Length as a number, or null when the client streams without one. */
export function contentLengthOf(req) {
  const value = req.headers['content-length'];
  return value === undefined ? null : Number(value);
}

/**
 * Sends an upload result: 202 Accepted, because the scan happens later. Every upload, whichever
 * route received it, is read back at /api/v1/uploads/:fileId.
 */
export function sendUploaded(res, file) {
  res.status(202).location(`/api/v1/uploads/${file.fileId}`).json(file);
}
