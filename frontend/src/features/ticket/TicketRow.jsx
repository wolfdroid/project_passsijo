/** One labelled line of the ticket's estimate (molecule): a term and its value as a `<dt>`/`<dd>` pair inside a `<dl>` the caller provides. It shows what it is given and calculates nothing. */
export function TicketRow({ label, children }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <dt className="text-ink-2">{label}</dt>
      <dd className="ml-auto min-w-0 text-right text-ink">{children}</dd>
    </div>
  );
}
