// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { CancelOrderDialog } from '../features/cancellation/CancelOrderDialog.jsx';
import { CancelResultPanel } from '../features/cancellation/CancelResultPanel.jsx';
import { CANCEL_PREVIEW_VARIANTS, cancelPreviewOf } from '../features/cancellation/cancelFixture.js';
import { ProfileForm } from '../features/profile/ProfileForm.jsx';
import { ProfileIdentity, ProfileStats } from '../features/profile/ProfileIdentity.jsx';
import { describeProfileProblem } from '../features/profile/profileModel.js';
import { NewRunDialog } from '../features/runCreation/NewRunDialog.jsx';
import { NewRunResultPanel } from '../features/runCreation/NewRunResultPanel.jsx';
import { NEW_RUN_PREVIEW_VARIANTS, newRunPreviewOf } from '../features/runCreation/newRunFixture.js';
import { describeEstimateFailure } from '../features/ticket/estimateModel.js';
import { RESULT_PREVIEW_VARIANTS, resultPreviewOf } from '../features/ticket/resultFixture.js';
import { SubmissionResultPanel } from '../features/ticket/SubmissionResultPanel.jsx';
import { evaluateTicket, parseLimitPrice, parseLots } from '../features/ticket/ticketModel.js';
import { AppError } from '../services/appError.js';
import { usePreferencesStore } from '../stores/usePreferencesStore.js';
import { MemoryRouter } from 'react-router';
import { RegisterPage } from '../features/auth/RegisterPage.jsx';
import { checkProfileInput } from '../utils/profileContract.js';

/**
 * The screens moved to the ID/EN word lists last (the order ticket, cancelling, a new run, the profile): in English, every state
 * of each is free of Indonesian. The words below are common enough that any sentence left in Indonesian has one of them.
 */
const INDONESIAN = /\b(tidak|belum|sudah|sedang|dengan|untuk|yang|dari|Anda|lembar|Periksa|Kembali|Batal|Coba|Memuat|Sisa|Saham|Jumlah|Dana|Biaya|Profil|Mengikuti|Pengikut|Postingan|Bergabung)\b/;

const english = () => document.body.textContent;

describe('English, on the screens moved last', () => {
  beforeEach(() => usePreferencesStore.getState().setPreferences({ language: 'en' })); // src/test/setup.js puts Indonesian back

  it('the order result panel says every state in English', () => {
    for (const variant of RESULT_PREVIEW_VARIANTS) {
      render(<SubmissionResultPanel {...resultPreviewOf(variant)} label="BBCA" />);
      expect(english(), variant).not.toMatch(INDONESIAN);
      cleanup();
    }
    render(<SubmissionResultPanel {...resultPreviewOf('accepted')} label="BBCA" />);
    expect(screen.getByRole('heading', { level: 2, name: 'The order was accepted for processing.' })).toBeInTheDocument();
    expect(screen.getByText('Funds held (per the server)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to BBCA' })).toBeInTheDocument();
    cleanup();
    usePreferencesStore.getState().setPreferences({ language: 'id' }); // the detector does see Indonesian
    render(<SubmissionResultPanel {...resultPreviewOf('accepted')} label="BBCA" />);
    expect(english()).toMatch(INDONESIAN);
  });

  it('the cancel dialog and every cancel result are in English, quantities included', () => {
    for (const variant of CANCEL_PREVIEW_VARIANTS) {
      const props = cancelPreviewOf(variant);
      render(variant.startsWith('confirm') ? <CancelOrderDialog {...props.dialog} onConfirm={() => {}} onBack={() => {}} /> : <CancelResultPanel {...props} />);
      expect(english(), variant).not.toMatch(INDONESIAN);
      cleanup();
    }
    render(<CancelResultPanel {...cancelPreviewOf('canceled')} />);
    expect(screen.getByRole('heading', { level: 2, name: 'The server confirmed the cancellation.' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('The remaining 3 lots is cancelled. The 2 lots already filled stays in force.');
  });

  it('the new-run dialog and every new-run result are in English', () => {
    for (const variant of NEW_RUN_PREVIEW_VARIANTS) {
      const props = newRunPreviewOf(variant);
      render(props.dialog ? <NewRunDialog {...props.dialog} onConfirm={() => {}} onBack={() => {}} /> : <NewRunResultPanel {...props} />);
      expect(english(), variant).not.toMatch(INDONESIAN);
      cleanup();
    }
    render(<NewRunDialog {...newRunPreviewOf('confirm').dialog} onConfirm={() => {}} onBack={() => {}} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Start a new run?' })).toBeInTheDocument();
  });

  it('the registration page, its password toggle and its terms and privacy links are in English', () => {
    render(<MemoryRouter><RegisterPage onSubmit={async () => ({ user: {} })} onRegistered={() => {}} onGoToLogin={() => {}} /></MemoryRouter>);
    expect(english()).not.toMatch(INDONESIAN);
    expect(screen.getByRole('button', { name: 'Show password' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Terms of Service.*opens in a new tab/ })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: /^Privacy Policy.*opens in a new tab/ })).toHaveAttribute('href', '/privacy');
    expect(screen.getByText('Practise investing in stocks with virtual money')).toBeInTheDocument();
  });

  it('the profile form, its checks and the server refusals are in English', () => {
    render(<ProfileForm profile={null} saving={false} onSave={async () => ({ ok: true })} />);
    expect(english()).not.toMatch(INDONESIAN);
    expect(screen.getByRole('button', { name: 'Make a profile' })).toBeInTheDocument();
    expect(checkProfileInput({ handle: '', displayName: '', bio: '' }, 'en').errors).toEqual({ handle: 'Enter your handle.', displayName: 'Enter the name to show.' });
    expect(checkProfileInput({ handle: '', displayName: '', bio: '' }).errors.handle).toBe('Isi handle Anda.'); // Indonesian when the language is left out (the mock server)
    expect(describeProfileProblem({ code: 'HANDLE_TAKEN' }, 'en')).toEqual({ handle: 'Someone else already uses this handle. Pick another.' });
  });

  it('the name, joining day and counts of a profile are in English', () => {
    render(<><ProfileIdentity profile={{ displayName: 'Raka', handle: 'raka', badge: 'OFFICIAL', joinedAt: '2026-09-14T03:00:00Z' }} /><ProfileStats stats={{ followers: 1200, following: 3, posts: 1 }} /></>);
    expect(english()).not.toMatch(INDONESIAN);
    expect(screen.getByText('Followers')).toBeInTheDocument();
    expect(screen.getByText('1,200')).toBeInTheDocument();
    expect(screen.getByText(/^Joined /)).toBeInTheDocument();
  });

  it('the ticket rules speak English when asked, and Indonesian when the language is left out', () => {
    expect(parseLots('0', 'en').error).toBe('The minimum is 1 lot.');
    expect(parseLots('0').error).toBe('Jumlah minimal 1 lot.');
    expect(parseLimitPrice('0', 'en').error).toBe('The limit price must be more than zero.');
    const ticket = evaluateTicket({ side: 'BUY', priceText: '5.500', lotsText: '2', instrument: { status: 'ACTIVE', lotSize: 100, priceSteps: null }, quote: null, fundsKnown: true, workspaceKnown: false, language: 'en' });
    expect(ticket.sharesReading).toBe('2 lots = 200 shares.');
    expect(ticket.requirements).toEqual(['No simulation account and period is chosen yet.']);
    expect(describeEstimateFailure(new Error('x'), 'en').message).toBe('The fee estimate could not be loaded. No order was sent.');
    expect(describeEstimateFailure(new AppError('x', { status: 404, code: 'NOT_FOUND' }), 'en').message).toBe('The account, simulation period or stock was not found. Reload the page.');
  });
});
