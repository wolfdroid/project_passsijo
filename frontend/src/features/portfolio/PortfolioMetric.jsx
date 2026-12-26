import { MoneyText } from '../../components/index.js';

/**
 * One labelled figure of the Portofolio (molecule): a term and its amount, as a `<dt>`/`<dd>` pair inside a `<dl>` the caller provides. It shows what it is given and calculates nothing.
 * A value that is not given (`null`/`undefined`) says "Belum tersedia" (MoneyText), never zero. `0.00` is a value and is shown. With `tone="auto"` the sign shows as an arrow, a "+"/"−" and a
 * hidden word ("naik"/"turun"), so gain and loss never rest on colour alone.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {string | null} [props.value] canonical money ("492500.00") or null
 * @param {'default' | 'auto'} [props.tone='default']
 */
export function PortfolioMetric({ label, value = null, tone = 'default' }) {
  return (
    <div className="flex flex-col">
      <dt className="text-label text-ink-2">{label}</dt>
      <dd className="mt-0.5 text-body text-ink">
        <MoneyText value={value} tone={tone} signed={tone === 'auto'} />
      </dd>
    </div>
  );
}
