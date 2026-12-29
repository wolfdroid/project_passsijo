// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { parse } from 'espree';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as mockAuth from '../../mocks/auth/index.js';
import { resetAuthStoreForTests } from '../../stores/useAuthStore.js';
import { usePreferencesStore } from '../../stores/usePreferencesStore.js';
import { resetWorkspaceStoreForTests } from '../../stores/useWorkspaceStore.js';
import { setupMockServer } from '../../test/mockServer.js';
import { renderApp } from '../../test/routerHelpers.jsx';
import { STAFF_USERS } from '../../test/staffFixtures.js';

/**
 * Every staff page in English. What a server sends (a subject, a title, a reason) stays in the language it was written in, so the sentences written in the mock server's own files are set aside first; an Indonesian word that is left is in a
 * sentence of the app that was not translated, also when a model in plain JavaScript made it (rawText.test.js reads only .jsx files).
 */
setupMockServer();
const FIRST = { timeout: 4000 };
const walk = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? walk(path) : [path]; });
const literalsIn = (node) => {
  if (Array.isArray(node)) return node.flatMap(literalsIn);
  if (node === null || typeof node !== 'object') return [];
  if (node.type === 'Literal') return typeof node.value === 'string' ? [node.value] : [];
  if (node.type === 'TemplateElement') return [node.value.cooked.trim()];
  return Object.values(node).flatMap(literalsIn);
};
const mockSentences = walk(join(import.meta.dirname, '..', '..', 'mocks')).filter((path) => path.endsWith('.js')) // not the research PDFs
  .flatMap((path) => literalsIn(parse(readFileSync(path, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' })))
  .filter((text) => text.includes(' ') || text.startsWith('https://'))
  .sort((x, y) => y.length - x.length);
const INDONESIAN = /\b(tidak|belum|sudah|sedang|dengan|untuk|yang|dari|oleh|atau|dan|di|ke|ini|itu|Anda|adalah|sampai|sejak|semua|hanya|memuat|muat|buka|tutup|batal|pilih|halaman|kembali|berikutnya|sebelumnya|alasan|peran|kasus|nasabah|penulis|dokumen|versi|berkas|laporan|layanan|tugas|mati|menyala|hari|jam|menit|detik|lalu|ditinjau|menunggu|terbit|ditarik|draf|izin|pengguna)\b/i;

/** The texts and the names of the page (aria-label, title, placeholder) that are Indonesian and that the mock server did not send. */
function untranslated(root = document.body) {
  const texts = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.textContent.trim());
  for (const element of root.querySelectorAll('[aria-label], [title], [placeholder]')) for (const name of ['aria-label', 'title', 'placeholder']) texts.push(element.getAttribute(name) ?? '');
  const ofTheApp = (text) => mockSentences.reduce((rest, sentence) => rest.replace(sentence, ''), text);
  return [...new Set(texts)].filter((text) => !text.startsWith('/staff') && INDONESIAN.test(text) && INDONESIAN.test(ofTheApp(text))); // the test router writes the address on the page
}

beforeEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.stubEnv('VITE_API_MODE', 'mock');
  mockAuth.resetAuthMock({ now: Date.now() });
  usePreferencesStore.getState().setPreferences({ language: 'en' }); // src/test/setup.js puts Indonesian back
});
afterEach(() => {
  resetAuthStoreForTests();
  resetWorkspaceStoreForTests();
  vi.unstubAllEnvs();
});

/** The page with every read answered. */
const open = async (path, username = 'staf_semua_peran') => {
  renderApp(path, { user: STAFF_USERS[username] });
  await screen.findByRole('heading', { level: 1 }, FIRST);
  await waitFor(() => { expect(document.querySelector('main')).not.toHaveTextContent(/Loading|Checking/); expect(document.querySelector('main [aria-busy="true"]')).toBeNull(); }, FIRST);
};

describe('the staff console in English', () => {
  it.each([
    '/staff', '/staff/dukungan', '/staff/dukungan/901', '/staff/dukungan/902', '/staff/moderasi', '/staff/moderasi/revisi/212002', '/staff/moderasi/revisi/212001', '/staff/moderasi/pengguna/102', '/staff/moderasi/pengguna/9',
    '/staff/riset', '/staff/riset/baru', '/staff/riset/penulis', '/staff/riset/pengetahuan', '/staff/riset/106', '/staff/riset/103', ...['', '?tab=versi', '?tab=akses', '?tab=riwayat'].flatMap((tab) => [`/staff/riset/108${tab}`, `/staff/riset/103${tab}`]), '/staff/riset/112?tab=versi',
    '/staff/status-layanan', '/staff/kontrol-simulasi', '/staff/insiden', '/staff/log-audit', '/staff/peran-akses', '/staff/panduan', '/staff/pengaturan', '/staff/tidak-ada',
  ])('%s has no sentence of the app left in Indonesian', async (path) => {
    await open(path);
    expect(untranslated().join('\n')).toBe('');
  });

  it('the pages of a person without the role are in English too', async () => {
    await open('/staff/riset', 'sinta_ops');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/access/i);
    expect(untranslated().join('\n')).toBe('');
  });

  it.each([
    ['/staff/moderasi/revisi/212002', async () => { await userEvent.click(screen.getByRole('button', { name: /^Review/ })); }],
    ['/staff/dukungan/901', async () => { await userEvent.click(screen.getByRole('button', { name: 'Take the case' })); await screen.findByRole('button', { name: /^Resolve/ }, FIRST); await userEvent.click(screen.getByRole('button', { name: /^Resolve/ })); await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Resolve and send the note' })); }],
    ['/staff/riset/110?tab=versi', async () => { await userEvent.click(screen.getByRole('button', { name: /^Publish/ })); await screen.findByRole('dialog'); }],
    ['/staff/riset/107?tab=versi', async () => { await userEvent.click(screen.getByRole('button', { name: 'Change version 1' })); await screen.findByRole('form', { name: 'Change the version' }, FIRST); await userEvent.click(await screen.findByRole('button', { name: 'Save the version' }, FIRST)); }],
    ['/staff/riset/baru', async () => { await userEvent.click(screen.getByRole('button', { name: 'Create the document' })); }],
    ['/staff/riset/103?tab=akses', async () => { await userEvent.click(screen.getByRole('button', { name: /^Revoke #/ })); await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Yes, revoke/ })); }],
    ['/staff/status-layanan', async () => { await userEvent.click(screen.getByRole('button', { name: 'Send #523 again' })); await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Send #523/ })); }],
    ['/staff/kontrol-simulasi', async () => { await userEvent.click(screen.getAllByRole('button', { name: /^Turn off/ })[0]); await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Turn off/ })); }],
  ])('%s: its form or dialog, with the problems of an empty answer, is in English', async (path, act) => {
    await open(path);
    await act();
    expect(untranslated().join('\n')).toBe('');
  });

  it('the check does see Indonesian', async () => {
    await open('/staff/panduan');
    usePreferencesStore.getState().setPreferences({ language: 'id' });
    await screen.findByRole('heading', { level: 1, name: 'Panduan Staf' });
    expect(untranslated().length).toBeGreaterThan(5);
  });
});
