/**
 * One labelled line of a summary (molecule): a term and its value as a `<dt>`/`<dd>` pair inside a `<dl>` the caller provides. It shows what it is given and calculates nothing.
 *
 * Added in Batch 15c for the "Mulai run baru" dialog and result. In Batch 15d the cancellation dialog and result were moved onto it and their private copy (`CancelRow`, CAN-11) was removed: the two rows had identical markup (checked before the
 * move) and the cancellation tests cover the rendering. The ticket still has its own `TicketRow`: the ticket's architecture tests (Batch 13b) pin its file list and forbid other features to import it, so moving it is a separate, deliberate change.
 * A shared molecule depends on nothing but the markup.
 */
export function DetailRow({ label, children }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <dt className="text-ink-2">{label}</dt>
      <dd className="ml-auto min-w-0 text-right text-ink">{children}</dd>
    </div>
  );
}
