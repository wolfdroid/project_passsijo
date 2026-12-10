/**
 * Small HTTP helpers shared by several routers.
 */
import { pipeline } from 'node:stream/promises';

/**
 * Streams a stored file to the client with the given headers and its Content-Length.
 * If reading fails half way, the connection is cut, so the client sees a broken download
 * (shorter than Content-Length) instead of a complete-looking but wrong file.
 * @param {import('express').Response} res
 * @param {{ stream: import('node:stream').Readable, size: number }} file
 * @param {Record<string, string>} headers
 */
export async function sendFileStream(res, file, headers) {
  res.set({ ...headers, 'Content-Length': String(file.size) });
  try {
    await pipeline(file.stream, res);
  } catch (error) {
    file.stream.destroy();
    res.destroy(error);
  }
}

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
