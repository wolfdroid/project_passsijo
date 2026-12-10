/**
 * The request a piece of code is running for (developer guide 20.1: correlate log lines).
 *
 * The requestId middleware starts each request inside `runWithRequest`; everything that request
 * awaits, down to the repositories, then sees the same context. The logger reads it, so every
 * line a service writes while serving a request carries that request's id, without passing the
 * id through every function. Worker jobs run outside any request and get no id.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage();

/** Runs `fn` with `{ requestId }` as the current request context. */
export const runWithRequest = (context, fn) => storage.run(Object.freeze({ ...context }), fn);

/** The current request's id, or undefined outside a request. */
export const currentRequestId = () => storage.getStore()?.requestId;
