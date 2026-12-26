import { useId, useState } from 'react';
import { Button, MoneyText, StatusBadge } from '../../components/index.js';
import { SideSelector } from './SideSelector.jsx';
import { TicketField } from './TicketField.jsx';
import { TicketRow } from './TicketRow.jsx';
import { useT } from '../../i18n/index.js';
import { TICKET_MESSAGES } from './messages.js';


function OnReview() {
  const t = useT(TICKET_MESSAGES);
  return <span className="font-normal text-ink-2">{t('ticket.onReview')}</span>;
}

function NotAvailable() {
  const t = useT(TICKET_MESSAGES);
  return <span className="font-normal text-ink-2">{t('notAvailable')}</span>;
}

/** The side's own figure: money (buying power), a text (sellable shares), or why it is not known, with a retry of that one read when it failed. */
function FundsFigure({ funds }) {
  const t = useT(TICKET_MESSAGES);
  if (funds.status === 'ready') return funds.kind === 'money' ? <MoneyText value={funds.value} /> : <span>{funds.value}</span>;
  if (funds.status === 'loading') return <span className="font-normal text-ink-2">{t('loading')}</span>;
  return (
    <span className="flex flex-col items-end gap-2 font-normal text-ink-2">
      <span>{t('notAvailable')}</span>
      {funds.message ? <span className="text-caption">{funds.message}</span> : null}
      {funds.retry ? <Button variant="secondary" onClick={funds.retry} disabled={funds.retrying === true}>{t('retry')}</Button> : null}
    </span>
  );
}

/** "Maks. dana" (BUY) / "Maks. dimiliki" (SELL): writes the most whole lots the side's own figure covers into the lots field. The sentence beside it says how many, or why there is no figure yet. */
function MaxPick({ max }) {
  const noteId = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <p id={noteId} className="min-w-0 text-label text-ink-2">{max.note}</p>
      <Button variant="secondary" disabled={!max.available} onClick={max.onPick} aria-describedby={noteId} className="shrink-0 !px-4 !text-label">{max.label}</Button>
    </div>
  );
}

/**
 * The order ticket of Detail saham (FigCraft "Order DEMO-A": Beli | Jual, "Jenis order", "Harga limit per lembar", "Jumlah (lot)", the estimate, and the review button). It only draws: every rule, figure and step comes
 * from its `ticket` (useOrderTicket.js).
 *
 * What it shows comes from its props, and what the caller does not give is "Belum tersedia" (never zero, never a made-up amount):
 * - "Jenis order" is the contract's only order: a LIMIT order for the DAY (the order request admits nothing else).
 * - "1 lot = N lembar" is the instrument's own lot size, when the caller has it (a figure given, not a product of anything).
 * - `figures` is illustrative data for visual tests ONLY (nothing in the application gives it since Batch 13b removed the preview): the shown price, lots, estimate, fee note, buying power, sellable
 *   quantity, the price-rule hint, and the two footnotes. Every one is a string shown as given.
 *
 * With `ticket` the two fields accept text; a field shows its own error or the server's refusal of its value; the value and the fees are the server's, after a review of exactly these values ("Saat ditinjau" before it);
 * under the lots field, "Maks. dana" (BUY) or "Maks. dimiliki" (SELL) writes the most whole lots that figure covers, with a sentence that says how many (`ticket.max`; BUY leaves the fees to the review);
 * the third line is the side's own figure (buying power for BUY, sellable shares for SELL; "Belum tersedia" when it is not known, never zero). The button at the end opens the review, or, while an earlier order of this account
 * and run is not closed, the state of THAT order: no second order can be started before it.
 * Without `ticket` it is the static 13a look (disabled), which the page uses when it is given no ticket.
 *
 * @param {object} props
 * @param {object | null} [props.ticket] the data and form of the ticket (see useOrderTicket); null = the static 13a ticket
 * @param {string} props.symbol
 * @param {number | null} [props.lotSize] shares per lot, as the instrument gives it
 * @param {null | { price?: string, lots?: string, priceRule?: string, lotExample?: string, estimate?: string | null, feeNote?: string, buyingPower?: string | null, sellable?: string | null, footnote?: { BUY?: string, SELL?: string } }} [props.figures]
 */
export function OrderTicket({ symbol, lotSize = null, figures = null, ticket = null }) {
  const t = useT(TICKET_MESSAGES);
  const [localSide, setSide] = useState('BUY');
  const side = ticket ? ticket.side : localSide;
  const onSideChange = ticket ? ticket.onSideChange : setSide;
  const reasonId = useId();
  const pendingId = useId();
  const sendId = useId();
  const buy = side === 'BUY';
  const word = t(buy ? 'word.BUY' : 'word.SELL');
  const explained = !ticket || ticket.review.gated || ticket.requirements.length > 0 || ticket.notes.length > 0; // the box above the fields: only when there is something to say
  const promised = Boolean(ticket) && !ticket.review.gated && !ticket.pending;
  const lotHint = lotSize === null ? t('ticket.lotUnknown') : `${t('ticket.lot', { size: lotSize })}${figures?.lotExample ? ` ${figures.lotExample}` : ''}`;

  return (
    <section aria-labelledby="order-panel-title" className="min-w-0 rounded-card bg-panel p-5 sm:p-8">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 id="order-panel-title" tabIndex={-1} className="text-section text-ink outline-none">{t('ticket.title', { symbol })}</h2>
        <StatusBadge tone="simulasi">{t('ticket.virtual')}</StatusBadge>
      </div>
      <SideSelector value={side} onChange={onSideChange} />
      {ticket?.notice ? <p role="status" className="mt-4 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{ticket.notice}</p> : null}
      {explained ? (
        <div id={reasonId} className="mt-4 flex flex-col gap-2 rounded-md bg-bg px-4 py-3 text-label text-ink-2">
          {!ticket || ticket.review.gated ? <p>{t(ticket ? 'ticket.gated' : 'ticket.reason')}</p> : null}
          {ticket && ticket.requirements.length > 0 ? (
            <div>
              <p className="font-bold text-ink">{t('ticket.missing')}</p>
              <ul className="mt-1 list-disc pl-5">
                {ticket.requirements.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          ) : null}
          {ticket ? ticket.notes.map((note) => <p key={note}>{note}</p>) : null}
        </div>
      ) : null}

      <div className="mt-6 flex flex-col gap-5">
        <TicketField
          label={t('ticket.price')}
          hint={ticket ? ticket.price.hint : figures?.priceRule ?? t('ticket.priceRuleUnknown')}
          error={ticket?.price.error ?? undefined}
          value={ticket ? ticket.price.text : figures?.price ?? ''}
          onChange={ticket?.price.onChange}
          disabled={ticket ? ticket.price.disabled : true}
          placeholder={t('ticket.empty')}
          reasonId={explained ? reasonId : undefined}
        />
        <div className="flex flex-col gap-3">
          <TicketField
            label={t('ticket.lots')}
            hint={ticket ? ticket.lots.reading ?? lotHint : lotHint}
            error={ticket?.lots.error ?? undefined}
            value={ticket ? ticket.lots.text : figures?.lots ?? ''}
            onChange={ticket?.lots.onChange}
            disabled={ticket ? ticket.lots.disabled : true}
            placeholder={t('ticket.empty')}
            reasonId={explained ? reasonId : undefined}
            inputMode="numeric"
          />
          {ticket?.max ? <MaxPick max={ticket.max} /> : null}
        </div>
      </div>

      <dl className="m-0 mt-5 flex flex-col gap-3 border-t border-line pt-5 text-body">
        <TicketRow label={t('ticket.type')}>{t('orderType')}</TicketRow>
        <TicketRow label={t('ticket.value')}>{ticket && !ticket.figures ? <OnReview /> : <MoneyText value={(ticket ? ticket.figures.value : figures?.estimate) ?? null} className="font-bold" />}</TicketRow>
        <TicketRow label={t('ticket.fees')}>{ticket ? (ticket.figures ? <MoneyText value={ticket.figures.fees} /> : <OnReview />) : figures?.feeNote ?? <NotAvailable />}</TicketRow>
        {ticket ? (
          <TicketRow label={t(buy ? 'buyingPower' : 'sellable')}>
            <FundsFigure funds={ticket.funds} />
          </TicketRow>
        ) : buy ? (
          <TicketRow label={t('buyingPower')}><MoneyText value={figures?.buyingPower ?? null} /></TicketRow>
        ) : (
          <TicketRow label={t('sellable')}>{figures?.sellable ?? <NotAvailable />}</TicketRow>
        )}
      </dl>

      {ticket?.expiredNote ? (
        <p role="status" className="mt-6 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">
          {ticket.expiredNote.message}{' '}
          <button type="button" onClick={ticket.expiredNote.onDismiss} className="mo-ulink focus-ring inline-flex min-h-11 items-center rounded-sm font-bold underline">{t('expired.ok')}</button>
        </p>
      ) : null}
      {ticket?.pending ? <p id={pendingId} role="status" className="mt-6 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{ticket.pending.message}</p> : null}
      <Button
        fullWidth
        disabled={ticket ? !ticket.pending && !ticket.review.available : true}
        aria-describedby={ticket?.pending ? pendingId : [explained && reasonId, promised && sendId].filter(Boolean).join(' ')}
        onClick={ticket?.pending ? ticket.pending.onOpen : ticket?.review.onOpen}
        className="mt-6"
      >
        {ticket?.pending ? t('ticket.seeStatus') : t('ticket.review', { word })}
      </Button>
      {promised ? <p id={sendId} className="mt-3 text-center text-caption text-ink-3">{t('ticket.active')}</p> : null}
      {figures?.footnote?.[side] ? <p className="mt-4 text-label text-ink-2">{figures.footnote[side]}</p> : null}
    </section>
  );
}
