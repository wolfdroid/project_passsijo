import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OrderDialogs } from './OrderDialogs.jsx';
import { REVIEW_PREVIEW_VARIANTS, reviewPreviewOf } from './reviewFixture.js';
import { SubmissionResultPanel } from './SubmissionResultPanel.jsx';

const noop = () => {};
const model = reviewPreviewOf(REVIEW_PREVIEW_VARIANTS[0]);
const ticket = (open, state = { status: 'SUBMITTING', attempt: null, outcome: null }) => ({
  review: { open: open === 'review', model, onClose: noop, onSend: noop, onRetry: noop, problem: null },
  result: { open: open === 'result', state, canRetry: false, canAbandon: false, onClose: noop, onRecover: noop, onRetry: noop, onAbandon: noop },
});
const draw = (value) => <OrderDialogs ticket={value} symbol="BNSA" onOpenOrder={noop} onOpenOrders={noop} />;
const ACCEPTED = { status: 'ACCEPTED', attempt: null, outcome: { order: { orderId: 7, side: 'BUY', quantity: 100, limitPrice: '1000.00', status: 'OPEN' } } };

describe('the order dialogs come in once (motion guide O01, §4)', () => {
  it('the review has one entrance; the result that replaces it has none', () => {
    const { rerender } = render(draw(ticket('review')));
    expect(screen.getByRole('dialog')).toHaveClass('mo-sheet');
    rerender(draw(ticket('result')));
    expect(screen.getByRole('dialog')).not.toHaveClass('mo-sheet');
    expect(screen.getByRole('heading', { name: 'Mengirim order…' })).toHaveFocus();
  });

  it('a result opened by itself has its own entrance, and closing leaves nothing on screen', () => {
    const { rerender } = render(draw(ticket(null)));
    rerender(draw(ticket('result')));
    expect(screen.getByRole('dialog')).toHaveClass('mo-sheet');
    rerender(draw(ticket(null)));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('the result panel', () => {
  const panel = (submission) => <SubmissionResultPanel submission={submission} label="BNSA" onClose={noop} />;

  it('marks the receipt only when it arrives while the panel is open; an unsure result has no movement', () => {
    const { container, rerender } = render(panel({ status: 'SUBMITTING', attempt: null, outcome: null }));
    expect(container.querySelectorAll('.mo-dot')).toHaveLength(3);
    rerender(panel({ status: 'OUTCOME_UNCERTAIN', attempt: null, outcome: { reason: 'TIMEOUT' } }));
    expect(container.querySelectorAll('.mo-dot, [data-change-mark]')).toHaveLength(0);
    rerender(panel(ACCEPTED));
    expect(container.querySelectorAll('[data-change-mark]')).toHaveLength(1);
  });

  it('an order that was already accepted when the panel opened is not shown as news', () => {
    const { container } = render(panel(ACCEPTED));
    expect(container.querySelector('[data-change-mark]')).toBeNull();
  });
});
