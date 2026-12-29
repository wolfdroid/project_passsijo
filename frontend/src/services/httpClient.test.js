import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigError } from '../config.js';
import { AppError, ERROR_CODES, isAbortError } from './appError.js';
import { buildRequestUrl, createHttpClient, getHttpClient } from './httpClient.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const BASE = '/api/v1';

function json(body, init = {}) {
  const { headers, ...rest } = init;
  return new Response(JSON.stringify(body), {
    status: 200,
    ...rest,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

/**
 * A Response body can be read once. The first call returns the given object itself (so a test can
 * spy on it); later calls get a fresh copy made from a pristine clone taken before the first read.
 */
function clientWith(respond, options = {}) {
  let handler = respond;
  if (typeof respond !== 'function') {
    const pristine = respond.clone();
    let first = true;
    handler = async () => {
      if (first) {
        first = false;
        return respond;
      }
      return pristine.clone();
    };
  }
  const fetchMock = vi.fn(handler);
  return { fetchMock, client: createHttpClient({ baseUrl: BASE, fetch: fetchMock, ...options }) };
}

/** A fetch that never answers and rejects with the signal's reason when aborted, like the real one. */
function hangingFetch() {
  return vi.fn(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal.reason));
      }),
  );
}

async function failureOf(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected the request to fail');
}

describe('buildRequestUrl', () => {
  it('joins the base and the path once', () => {
    expect(buildRequestUrl('/api/v1', '/orders')).toBe('/api/v1/orders');
    expect(buildRequestUrl('/api/v1/', '/orders/12')).toBe('/api/v1/orders/12');
    expect(buildRequestUrl('https://api.example.com/api/v1', '/orders')).toBe('https://api.example.com/api/v1/orders');
    expect(buildRequestUrl('/', '/health')).toBe('/health');
  });

  it('appends a query: skips null and undefined, repeats arrays, writes booleans and numbers as text', () => {
    expect(
      buildRequestUrl(BASE, '/orders', { page: 1, pageSize: 20, status: ['WORKING', 'FILLED'], q: undefined, x: null, open: true }),
    ).toBe('/api/v1/orders?page=1&pageSize=20&status=WORKING&status=FILLED&open=true');
  });

  it('encodes query values', () => {
    expect(buildRequestUrl(BASE, '/market', { q: 'a b&c=d/é' })).toBe('/api/v1/market?q=a+b%26c%3Dd%2F%C3%A9');
  });

  it('adds no "?" for an empty query', () => {
    expect(buildRequestUrl(BASE, '/orders', {})).toBe('/api/v1/orders');
    expect(buildRequestUrl(BASE, '/orders', { a: undefined })).toBe('/api/v1/orders');
  });

  it.each(['orders', '', '//evil.example/x', 'http://evil.example/x', '/a://b', '/a/../b', '/a?x=1', '/a#x', '/a b', '/a\\b', '/a\nb', null, undefined, 5])(
    'rejects the path %j with INVALID_REQUEST',
    (path) => {
      let caught;
      try {
        buildRequestUrl(BASE, path);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect(caught.code).toBe(ERROR_CODES.INVALID_REQUEST);
    },
  );

  it('refuses a path that repeats the base, so /api/v1/api/v1 can never be produced', () => {
    expect(() => buildRequestUrl('/api/v1', '/api/v1/orders')).toThrow(/relative to the API base/);
    expect(() => buildRequestUrl('/api/v1', '/api/v1')).toThrow(/relative to the API base/);
    expect(() => buildRequestUrl('https://h.example/api/v1', '/api/v1/orders')).toThrow(/relative to the API base/);
  });

  it('allows a path that only starts with the same letters as the base', () => {
    expect(buildRequestUrl('/api/v1', '/api/v10/x')).toBe('/api/v1/api/v10/x');
  });

  it.each([['b'], [null], ['//x'], ['ftp://x'], ['/api?x=1'], ['https://u:p@host/api'], ['/api/../x'], [5]])('rejects the base %j', (base) => {
    expect(() => buildRequestUrl(base, '/x')).toThrow(AppError);
  });

  it.each([[{ a: {} }], [{ a: () => 1 }], [{ a: new Date() }], [['x']], ['a=1']])('rejects a query that is not simple values: %j', (query) => {
    expect(() => buildRequestUrl(BASE, '/x', query)).toThrow(/query/);
  });
});

describe('createHttpClient: creating', () => {
  it.each([undefined, null, 5, 'api', '//x', 'ftp://x', '/api?x=1'])('refuses the base URL %j at creation', (baseUrl) => {
    expect(() => createHttpClient({ baseUrl })).toThrow(AppError);
  });

  it('refuses to be created without options', () => {
    expect(() => createHttpClient()).toThrow(AppError);
  });
});

describe('request: a successful JSON response', () => {
  it('returns data, status, headers and the request id', async () => {
    const { client, fetchMock } = clientWith(json({ data: [1, 2], page: 1, pageSize: 20, total: 2 }, { headers: { 'X-Request-Id': 'req-9' } }));
    const result = await client.get('/orders', { query: { page: 1 } });
    expect(result.data).toEqual({ data: [1, 2], page: 1, pageSize: 20, total: 2 });
    expect(result.status).toBe(200);
    expect(result.requestId).toBe('req-9');
    expect(result.headers.get('content-type')).toContain('application/json');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('calls fetch with the joined URL, the method and an Accept header', async () => {
    const { client, fetchMock } = clientWith(json({}));
    await client.get('/orders', { query: { page: 2 } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/orders?page=2');
    expect(init.method).toBe('GET');
    expect(init.headers.get('Accept')).toBe('application/json');
    expect(init.body).toBeUndefined();
  });

  it('never follows a redirect: a proxy that sends the API elsewhere fails instead of giving an unreadable answer', async () => {
    const { client, fetchMock } = clientWith(json({ ok: true }));
    await client.get('/orders');
    await client.post('/orders', {}, { credentials: 'include' });
    expect(fetchMock.mock.calls.map(([, init]) => init.redirect)).toEqual(['error', 'error']);
  });

  it('uses the base path of an absolute base URL', async () => {
    const fetchMock = vi.fn(async () => json({}));
    const client = createHttpClient({ baseUrl: 'https://api.example.com/api/v1/', fetch: fetchMock });
    await client.get('/health');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.com/api/v1/health');
  });

  it('reads application/problem+json and other +json types as JSON', async () => {
    const { client } = clientWith(
      new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/vnd.bions+json; charset=utf-8' } }),
    );
    expect((await client.get('/x')).data).toEqual({ ok: true });
  });

  it('uses the global fetch, looked up at request time, when none is given', async () => {
    const fetchMock = vi.fn(async () => json({ from: 'global' }));
    vi.stubGlobal('fetch', fetchMock);
    const client = createHttpClient({ baseUrl: BASE });
    expect((await client.get('/x')).data).toEqual({ from: 'global' });
  });
});

describe('request: sending a body', () => {
  it('sends a plain object as JSON with a JSON Content-Type', async () => {
    const { client, fetchMock } = clientWith(json({ ok: true }, { status: 201 }));
    const result = await client.post('/orders', { instrumentId: 3, quantity: 5, limitPrice: '5500.00' }, { headers: { 'Idempotency-Key': 'k-1' } });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"instrumentId":3,"quantity":5,"limitPrice":"5500.00"}');
    expect(init.headers.get('Content-Type')).toBe('application/json');
    expect(init.headers.get('Idempotency-Key')).toBe('k-1');
    expect(result.status).toBe(201);
  });

  it('keeps money as the exact string the caller gave', async () => {
    const { client, fetchMock } = clientWith(json({}));
    await client.post('/transfers', { amount: '10492500.00' });
    expect(fetchMock.mock.calls[0][1].body).toContain('"amount":"10492500.00"');
  });

  it('sends an array as JSON', async () => {
    const { client, fetchMock } = clientWith(json({}));
    await client.put('/x', [1, 2]);
    expect(fetchMock.mock.calls[0][1].body).toBe('[1,2]');
  });

  it('does not set a Content-Type for FormData, so the browser can add the multipart boundary', async () => {
    const { client, fetchMock } = clientWith(json({}));
    const form = new FormData();
    form.append('file', new Blob(['x']), 'x.txt');
    await client.post('/files', form);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.body).toBe(form);
    expect(init.headers.has('Content-Type')).toBe(false);
  });

  it('passes a string, Blob and URLSearchParams through without forcing a JSON Content-Type', async () => {
    const { client, fetchMock } = clientWith(json({}));
    await client.post('/a', 'plain text');
    await client.post('/b', new Blob(['x']));
    await client.post('/c', new URLSearchParams({ a: '1' }));
    for (const [, init] of fetchMock.mock.calls) expect(init.headers.has('Content-Type')).toBe(false);
  });

  it('respects a Content-Type chosen by the caller', async () => {
    const { client, fetchMock } = clientWith(json({}));
    await client.post('/x', { a: 1 }, { headers: { 'content-type': 'application/merge-patch+json' } });
    expect(fetchMock.mock.calls[0][1].headers.get('Content-Type')).toBe('application/merge-patch+json');
  });

  it('sends no body for null and undefined', async () => {
    const { client, fetchMock } = clientWith(json({}));
    await client.post('/x', undefined);
    await client.post('/x', null);
    for (const [, init] of fetchMock.mock.calls) expect(init.body).toBeUndefined();
  });

  it('refuses a body that can not be sent, without calling fetch', async () => {
    const { client, fetchMock } = clientWith(json({}));
    const circular = {};
    circular.self = circular;
    for (const body of [circular, { amount: 10n }, new Date(), () => 1, Symbol('x')]) {
      const error = await failureOf(client.post('/x', body));
      expect(error).toBeInstanceOf(AppError);
      expect(error.code).toBe(ERROR_CODES.INVALID_REQUEST);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a body on GET and HEAD', async () => {
    const { client, fetchMock } = clientWith(json({}));
    expect((await failureOf(client.request('GET', '/x', { body: { a: 1 } }))).code).toBe(ERROR_CODES.INVALID_REQUEST);
    expect((await failureOf(client.request('HEAD', '/x', { body: 'x' }))).code).toBe(ERROR_CODES.INVALID_REQUEST);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('request: methods and headers', () => {
  it('has a helper for each method', async () => {
    const { client, fetchMock } = clientWith(async () => new Response(null, { status: 204 }));
    await client.get('/x');
    await client.post('/x', {});
    await client.put('/x', {});
    await client.patch('/x', {});
    await client.delete('/x');
    expect(fetchMock.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
  });

  it('accepts a lower-case method and rejects unknown ones', async () => {
    const { client, fetchMock } = clientWith(json({}));
    await client.request('get', '/x');
    expect(fetchMock.mock.calls[0][1].method).toBe('GET');
    for (const method of ['TRACE', 'CONNECT', '', null, 5]) {
      expect((await failureOf(client.request(method, '/x'))).code).toBe(ERROR_CODES.INVALID_REQUEST);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('merges default headers with per-request headers, the request winning', async () => {
    const { client, fetchMock } = clientWith(json({}), { headers: { 'X-Client': 'bions-web', 'X-Trace': 'default' } });
    await client.get('/x', { headers: { 'X-Trace': 'request', Authorization: 'Bearer t' } });
    const headers = fetchMock.mock.calls[0][1].headers;
    expect(headers.get('X-Client')).toBe('bions-web');
    expect(headers.get('X-Trace')).toBe('request');
    expect(headers.get('Authorization')).toBe('Bearer t');
  });

  it('does not modify the default headers object it was given', async () => {
    const defaults = { 'X-Client': 'bions-web' };
    const { client } = clientWith(json({}), { headers: defaults });
    await client.get('/x', { headers: { 'X-Other': '1' } });
    expect(defaults).toEqual({ 'X-Client': 'bions-web' });
  });

  it('passes credentials only when asked, and a request can override the client', async () => {
    const { client, fetchMock } = clientWith(json({}), { credentials: 'include' });
    await client.get('/x');
    await client.get('/x', { credentials: 'omit' });
    expect(fetchMock.mock.calls[0][1].credentials).toBe('include');
    expect(fetchMock.mock.calls[1][1].credentials).toBe('omit');
    const plain = clientWith(json({}));
    await plain.client.get('/x');
    expect(plain.fetchMock.mock.calls[0][1]).not.toHaveProperty('credentials');
  });

  it('does not add an Authorization header by itself (authentication belongs to a later batch)', async () => {
    const { client, fetchMock } = clientWith(json({}));
    await client.get('/x');
    expect(fetchMock.mock.calls[0][1].headers.has('Authorization')).toBe(false);
  });
});

describe('request: responses without JSON', () => {
  it('HTTP 204 gives null and never tries to read a body', async () => {
    const response = new Response(null, { status: 204 });
    const jsonSpy = vi.spyOn(response, 'json');
    const textSpy = vi.spyOn(response, 'text');
    const { client } = clientWith(response);
    const result = await client.delete('/orders/1');
    expect(result).toMatchObject({ data: null, status: 204 });
    expect(jsonSpy).not.toHaveBeenCalled();
    expect(textSpy).not.toHaveBeenCalled();
  });

  it('HTTP 205 and a HEAD request give null as well', async () => {
    const { client } = clientWith(async () => new Response(null, { status: 205 }));
    expect((await client.get('/x')).data).toBeNull();
    const head = clientWith(async () => new Response(null, { status: 200, headers: { 'Content-Length': '123' } }));
    expect((await head.client.request('HEAD', '/x')).data).toBeNull();
  });

  it('an empty 200 body gives null, with or without a JSON content type', async () => {
    for (const headers of [{ 'Content-Type': 'application/json' }, {}]) {
      const { client } = clientWith(new Response('', { status: 200, headers }));
      expect((await client.get('/x')).data).toBeNull();
    }
    const blank = clientWith(new Response('  \n ', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    expect((await blank.client.get('/x')).data).toBeNull();
  });

  it('a successful non-JSON body is returned as text, unchanged', async () => {
    const { client } = clientWith(new Response('plain words', { status: 200, headers: { 'Content-Type': 'text/plain' } }));
    expect((await client.get('/x')).data).toBe('plain words');
    const html = clientWith(new Response('<html>ok</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    expect((await html.client.get('/x')).data).toBe('<html>ok</html>');
  });

  it('a body with no content type is text, not a JSON parse attempt', async () => {
    const { client } = clientWith(new Response('{"looks":"like json"}', { status: 200 }));
    const { data } = await client.get('/x');
    expect(typeof data).toBe('string');
  });

  it('a success status with broken JSON is INVALID_RESPONSE, keeping status, request id and cause', async () => {
    const { client } = clientWith(new Response('{"oops":', { status: 200, headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'r-77' } }));
    const error = await failureOf(client.get('/x'));
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ status: 200, code: ERROR_CODES.INVALID_RESPONSE, requestId: 'r-77' });
    expect(error.cause).toBeInstanceOf(SyntaxError);
  });

  it('parseAs "json" forces JSON parsing; "text" returns the raw text; "blob" returns a Blob', async () => {
    const forced = clientWith(new Response('{"a":1}', { status: 200, headers: { 'Content-Type': 'text/plain' } }));
    expect((await forced.client.get('/x', { parseAs: 'json' })).data).toEqual({ a: 1 });

    const raw = clientWith(json({ a: 1 }));
    expect((await raw.client.get('/x', { parseAs: 'text' })).data).toBe('{"a":1}');

    const blobbed = clientWith(new Response('PDFDATA', { status: 200, headers: { 'Content-Type': 'application/pdf' } }));
    const result = await blobbed.client.get('/doc', { parseAs: 'blob' });
    expect(result.data).toBeInstanceOf(Blob);
    expect(await result.data.text()).toBe('PDFDATA');
    expect(blobbed.fetchMock.mock.calls[0][1].headers.get('Accept')).toBe('*/*');
  });

  it('refuses an unknown parseAs', async () => {
    const { client, fetchMock } = clientWith(json({}));
    expect((await failureOf(client.get('/x', { parseAs: 'xml' }))).code).toBe(ERROR_CODES.INVALID_REQUEST);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('request: HTTP errors', () => {
  it('turns an error envelope with array details into an AppError', async () => {
    const { client } = clientWith(
      json(
        {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'Please check the highlighted fields.',
            details: [{ location: 'body', field: 'quantity', issue: 'INVALID_LOT_MULTIPLE' }],
            requestId: 'rid-1',
          },
        },
        { status: 400 },
      ),
    );
    const error = await failureOf(client.post('/orders', { quantity: 7 }));
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_FAILED', requestId: 'rid-1', message: 'Please check the highlighted fields.' });
    expect(error.details.fieldErrors).toEqual([{ location: 'body', field: 'quantity', issue: 'INVALID_LOT_MULTIPLE', message: null }]);
  });

  it('turns an error envelope with object details into an AppError', async () => {
    const { client } = clientWith(
      json(
        {
          error: {
            code: 'INSUFFICIENT_BUYING_POWER',
            message: 'Not enough.',
            details: { required: '5007500.00', available: '4200000.00' },
            requestId: 'rid-2',
          },
        },
        { status: 409 },
      ),
    );
    const error = await failureOf(client.post('/orders', {}));
    expect(error).toMatchObject({ status: 409, code: 'INSUFFICIENT_BUYING_POWER' });
    expect(error.details.values).toEqual({ required: '5007500.00', available: '4200000.00' });
    expect(error.outcomeUncertain).toBe(false);
  });

  it('asks for error statuses in a header (the browser prints every 4xx and 5xx), and treats such an answer as the error it is', async () => {
    const { client, fetchMock } = clientWith(json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'x' } }, { headers: { 'X-Error-Status': '503' } }));
    await expect(client.post('/orders', {})).rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
    expect(fetchMock.mock.calls[0][1].headers.get('X-Error-Status')).toBe('header');
  });

  it('a non-JSON error (an HTML proxy page) becomes a safe generic AppError and the HTML never leaks', async () => {
    const html = '<html><body><h1>502 Bad Gateway</h1><pre>Error: ECONNREFUSED at /srv/app.js:10</pre></body></html>';
    const { client } = clientWith(new Response(html, { status: 502, headers: { 'Content-Type': 'text/html', 'X-Request-Id': 'gw-5' } }));
    const error = await failureOf(client.get('/x'));
    expect(error.code).toBe(ERROR_CODES.NON_JSON_ERROR_RESPONSE);
    expect(error.status).toBe(502);
    expect(error.requestId).toBe('gw-5');
    expect(JSON.stringify({ message: error.message, details: error.details, code: error.code })).not.toMatch(/html|ECONNREFUSED|app\.js/i);
  });

  it('an error with an empty body is handled like any non-JSON error', async () => {
    const { client } = clientWith(new Response(null, { status: 500 }));
    const error = await failureOf(client.get('/x'));
    expect(error).toMatchObject({ status: 500, code: ERROR_CODES.NON_JSON_ERROR_RESPONSE });
    expect(error.message.length).toBeGreaterThan(0);
  });

  it('an error that claims JSON but is not valid JSON does not crash', async () => {
    const { client } = clientWith(new Response('{"error": {', { status: 500, headers: { 'Content-Type': 'application/json' } }));
    const error = await failureOf(client.get('/x'));
    expect(error).toMatchObject({ status: 500, code: ERROR_CODES.NON_JSON_ERROR_RESPONSE });
  });

  it('JSON that is not the envelope is INVALID_ERROR_RESPONSE and its content is not shown', async () => {
    const { client } = clientWith(json({ trace: 'stack at secret.js:1', message: 'SELECT * FROM users' }, { status: 500 }));
    const error = await failureOf(client.get('/x'));
    expect(error.code).toBe(ERROR_CODES.INVALID_ERROR_RESPONSE);
    expect(error.message).not.toMatch(/SELECT|secret/);
  });

  it('keeps Retry-After seconds from a 429 and a 503, and does not retry', async () => {
    const { client, fetchMock } = clientWith(
      json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts.' } }, { status: 429, headers: { 'Retry-After': '30' } }),
    );
    const error = await failureOf(client.post('/auth/login', {}));
    expect(error).toMatchObject({ status: 429, code: 'RATE_LIMITED', retryAfterSeconds: 30 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const busy = clientWith(json({ error: { code: 'DATABASE_BUSY', message: 'Busy.' } }, { status: 503, headers: { 'Retry-After': '2' } }));
    expect((await failureOf(busy.client.get('/x'))).retryAfterSeconds).toBe(2);
    expect(busy.fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps a Retry-After given as an HTTP date', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-10T07:00:00Z'));
    const { client } = clientWith(new Response(null, { status: 503, headers: { 'Retry-After': 'Thu, 10 Dec 2026 07:00:20 GMT' } }));
    expect((await failureOf(client.get('/x'))).retryAfterSeconds).toBe(20);
  });

  it('an invalid Retry-After is null, the error is still reported', async () => {
    const { client } = clientWith(new Response(null, { status: 429, headers: { 'Retry-After': 'later' } }));
    const error = await failureOf(client.get('/x'));
    expect(error).toMatchObject({ status: 429, retryAfterSeconds: null });
  });

  it('OUTCOME_UNCONFIRMED (503) is flagged as an uncertain outcome', async () => {
    const { client } = clientWith(json({ error: { code: 'OUTCOME_UNCONFIRMED', message: 'Unknown.', requestId: 'r' } }, { status: 503 }));
    expect((await failureOf(client.post('/orders', {}))).outcomeUncertain).toBe(true);
  });

  it('never rejects with a raw Response or a non-AppError', async () => {
    for (const status of [400, 401, 403, 404, 409, 413, 415, 429, 500, 502, 503]) {
      const { client } = clientWith(new Response('x', { status }));
      expect(await failureOf(client.get('/x'))).toBeInstanceOf(AppError);
    }
  });
});

describe('request: network errors', () => {
  it('a fetch failure is NETWORK_ERROR with the original as cause and no status', async () => {
    const cause = new TypeError('Failed to fetch');
    const { client } = clientWith(async () => {
      throw cause;
    });
    const error = await failureOf(client.get('/x'));
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: ERROR_CODES.NETWORK_ERROR, status: null, outcomeUncertain: false });
    expect(error.cause).toBe(cause);
    expect(isAbortError(error)).toBe(false);
  });

  it('for a write, a network failure is an uncertain outcome', async () => {
    const { client } = clientWith(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect((await failureOf(client.post('/orders', {}))).outcomeUncertain).toBe(true);
  });

  it('is not retried automatically', async () => {
    const { client, fetchMock } = clientWith(async () => {
      throw new TypeError('Failed to fetch');
    });
    await failureOf(client.get('/x'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a body that breaks while it is being read is a network error', async () => {
    const response = json({});
    vi.spyOn(response, 'text').mockRejectedValue(new TypeError('network error'));
    const { client } = clientWith(response);
    expect((await failureOf(client.get('/x'))).code).toBe(ERROR_CODES.NETWORK_ERROR);
  });

  it('another thrown error is UNKNOWN_ERROR, not a network error', async () => {
    const { client } = clientWith(async () => {
      throw new Error('boom');
    });
    expect((await failureOf(client.get('/x'))).code).toBe(ERROR_CODES.UNKNOWN_ERROR);
  });
});

describe('request: AbortSignal', () => {
  it('passes a signal to fetch that follows the caller\'s signal', async () => {
    const { client, fetchMock } = clientWith(json({}));
    const controller = new AbortController();
    await client.get('/x', { signal: controller.signal });
    const fetchSignal = fetchMock.mock.calls[0][1].signal;
    expect(fetchSignal).toBeDefined();
    expect(fetchSignal.aborted).toBe(false);
  });

  it('with the timeout turned off, the caller\'s own signal goes to fetch unchanged', async () => {
    const { client, fetchMock } = clientWith(json({}));
    const controller = new AbortController();
    await client.get('/x', { signal: controller.signal, timeoutMs: 0 });
    expect(fetchMock.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it('aborting a running request gives REQUEST_ABORTED, which is not a network error', async () => {
    const fetchMock = hangingFetch();
    const client = createHttpClient({ baseUrl: BASE, fetch: fetchMock });
    const controller = new AbortController();
    const pending = failureOf(client.get('/x', { signal: controller.signal }));
    controller.abort();
    const error = await pending;
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(ERROR_CODES.REQUEST_ABORTED);
    expect(error.code).not.toBe(ERROR_CODES.NETWORK_ERROR);
    expect(error.status).toBeNull();
    expect(isAbortError(error)).toBe(true);
    expect(error.cause?.name).toBe('AbortError');
  });

  it('a signal that is already aborted never reaches the network', async () => {
    const { client, fetchMock } = clientWith(json({}));
    const controller = new AbortController();
    controller.abort();
    const error = await failureOf(client.get('/x', { signal: controller.signal }));
    expect(error.code).toBe(ERROR_CODES.REQUEST_ABORTED);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('aborting with a custom reason is still an abort', async () => {
    const client = createHttpClient({ baseUrl: BASE, fetch: hangingFetch() });
    const controller = new AbortController();
    const pending = failureOf(client.get('/x', { signal: controller.signal }));
    controller.abort('user left the page');
    expect(isAbortError(await pending)).toBe(true);
  });

  it('an abort while the body is being read is an abort too', async () => {
    const response = json({});
    const controller = new AbortController();
    vi.spyOn(response, 'text').mockImplementation(async () => {
      controller.abort();
      throw new DOMException('aborted', 'AbortError');
    });
    const { client } = clientWith(response);
    const error = await failureOf(client.get('/x', { signal: controller.signal }));
    expect(isAbortError(error)).toBe(true);
  });

  it('a timeout signal gives REQUEST_TIMEOUT, which is not an abort', async () => {
    const client = createHttpClient({ baseUrl: BASE, fetch: hangingFetch() });
    const controller = new AbortController();
    const pending = failureOf(client.get('/x', { signal: controller.signal }));
    controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    const error = await pending;
    expect(error.code).toBe(ERROR_CODES.REQUEST_TIMEOUT);
    expect(isAbortError(error)).toBe(false);
  });

  it('aborting a write marks the outcome as uncertain; aborting a read does not', async () => {
    const client = createHttpClient({ baseUrl: BASE, fetch: hangingFetch() });
    const write = new AbortController();
    const writing = failureOf(client.post('/orders', {}, { signal: write.signal }));
    write.abort();
    expect((await writing).outcomeUncertain).toBe(true);

    const read = new AbortController();
    const reading = failureOf(client.get('/x', { signal: read.signal }));
    read.abort();
    expect((await reading).outcomeUncertain).toBe(false);
  });

  it('a request that finished before the abort is not affected', async () => {
    const { client } = clientWith(json({ ok: true }));
    const controller = new AbortController();
    const result = await client.get('/x', { signal: controller.signal });
    controller.abort();
    expect(result.data).toEqual({ ok: true });
  });
});

describe('getHttpClient (the client of the running app)', () => {
  it('takes the base URL from the validated configuration', async () => {
    vi.stubEnv('VITE_API_MODE', 'real');
    vi.stubEnv('VITE_API_BASE_URL', '/api/v1');
    const fetchMock = vi.fn(async () => json({}));
    await getHttpClient({ fetch: fetchMock }).get('/orders');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/orders');
  });

  it('uses the documented default base in mock mode', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock');
    vi.stubEnv('VITE_API_BASE_URL', '');
    const fetchMock = vi.fn(async () => json({}));
    await getHttpClient({ fetch: fetchMock }).get('/orders');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/orders');
  });

  it('fails with the configuration error instead of guessing a base', () => {
    vi.stubEnv('VITE_API_MODE', 'real');
    vi.stubEnv('VITE_API_BASE_URL', '');
    expect(() => getHttpClient()).toThrow(ConfigError);
  });
});
