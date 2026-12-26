/** One figure in a grid of figures, its name above it: a `<dt>`/`<dd>` pair inside a `<dl>` the caller provides. It shows what it is given and calculates nothing. */
export function Fact({ label, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-label text-ink-2">{label}</dt>
      <dd className="m-0 mt-1 break-words text-body text-ink">{children}</dd>
    </div>
  );
}
