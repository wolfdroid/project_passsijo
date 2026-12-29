/**
 * Keeps the console of the web app empty.
 *
 * A browser prints a red line for every answer with a status of 400 or higher, and a page cannot stop that.
 * The web app therefore sends `X-Error-Status: header`: its errors arrive as 200, with the real status in the
 * response header `X-Error-Status` and the usual error body. Every other client gets the real status.
 */
export function errorStatusHeader() {
  return (req, res, next) => {
    if (req.get('X-Error-Status') !== 'header') return next();
    const writeHead = res.writeHead;
    res.writeHead = (status, ...rest) => {
      if (status < 400) return writeHead.call(res, status, ...rest);
      res.setHeader('X-Error-Status', String(status));
      writeHead.call(res, 200, ...rest);
      res.statusCode = status; // the request log and the sign-in limit read it after the answer is sent
      return res;
    };
    return next();
  };
}
