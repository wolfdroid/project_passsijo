// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const startMockWorker = vi.fn().mockResolvedValue(undefined);
const render = vi.fn();
const bootstrapSession = vi.fn().mockResolvedValue({ kind: 'recoveryPermitted' });
vi.mock('./services/authRefreshSetup.js', () => ({ bootstrapSession }));
vi.mock('./mocks/browser.js', () => ({ startMockWorker }));
const showDemoUnavailable = vi.fn();
vi.mock('./mocks/demoBanner.js', () => ({ showDemoUnavailable }));
vi.mock('./app/App.jsx', () => ({ default: () => null }));
vi.mock('./styles/index.css', () => ({}));
vi.mock('react-dom/client', () => ({ createRoot: () => ({ render }) }));

async function boot({ dev, mode, viteMode = 'test' }) {
  vi.resetModules();
  vi.stubEnv('MODE', viteMode);
  vi.stubEnv('DEV', dev);
  vi.stubEnv('PROD', !dev);
  if (mode === undefined) vi.stubEnv('VITE_API_MODE', '');
  else vi.stubEnv('VITE_API_MODE', mode);
  await import('./main.jsx');
  await new Promise((resolve) => setTimeout(resolve, 20));
}

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  startMockWorker.mockClear();
  render.mockClear();
  bootstrapSession.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe('main.jsx decides whether the mock API starts', () => {
  it('development + mock: the worker starts before the app renders', async () => {
    await boot({ dev: true, mode: 'mock' });
    expect(startMockWorker).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(1);
    expect(bootstrapSession).toHaveBeenCalledTimes(1);
    expect(startMockWorker.mock.invocationCallOrder[0]).toBeLessThan(bootstrapSession.mock.invocationCallOrder[0]);
    expect(bootstrapSession.mock.invocationCallOrder[0]).toBeLessThan(render.mock.invocationCallOrder[0]);
  });

  it('development + no mode (the mock-first default): the worker starts', async () => {
    await boot({ dev: true, mode: undefined });
    expect(startMockWorker).toHaveBeenCalledTimes(1);
  });

  it('development + real: the worker does not start, the app renders', async () => {
    await boot({ dev: true, mode: 'real' });
    expect(startMockWorker).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('production: a crash is not printed in the console of the browser', async () => {
    await boot({ dev: false, mode: 'real' });
    const crash = new ErrorEvent('error', { cancelable: true });
    window.dispatchEvent(crash);
    expect(crash.defaultPrevented).toBe(true);
  });

  it('production + real: the worker does not start', async () => {
    await boot({ dev: false, mode: 'real' });
    expect(startMockWorker).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledTimes(1);
  });

  it('demo build + mock: the worker starts, then the app (no demo notice)', async () => {
    vi.stubEnv('VITE_APP_ENV', 'staging');
    await boot({ dev: false, mode: 'mock', viteMode: 'demo' });
    expect(startMockWorker).toHaveBeenCalledTimes(1);
    expect(document.querySelector('aside')).toBeNull();
    expect(render).toHaveBeenCalledTimes(1);
    expect(startMockWorker.mock.invocationCallOrder[0]).toBeLessThan(bootstrapSession.mock.invocationCallOrder[0]);
  });

  it('demo build whose browser refuses the service worker: a message, not a blank page', async () => {
    vi.stubEnv('VITE_APP_ENV', 'staging');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    startMockWorker.mockRejectedValueOnce(new Error('Failed to register the Service Worker'));
    await boot({ dev: false, mode: 'mock', viteMode: 'demo' });
    expect(showDemoUnavailable).toHaveBeenCalledTimes(1);
    expect(render).not.toHaveBeenCalled();
    expect(bootstrapSession).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled(); // the notice on the page says it; nothing is printed in the console
    log.mockRestore();
  });

  it('production + mock: refused, the worker does not start and the app does not render', async () => {
    const rejections = [];
    const onRejection = (reason) => rejections.push(reason);
    process.on('unhandledRejection', onRejection);
    await boot({ dev: false, mode: 'mock' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    process.off('unhandledRejection', onRejection);
    expect(startMockWorker).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
    expect(bootstrapSession).not.toHaveBeenCalled();
    expect(String(rejections[0]?.message ?? rejections[0])).toMatch(/not allowed in a production build/);
  });
});
