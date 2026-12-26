/**
 * The layout of the Portofolio (template): where each section goes, and nothing else. It receives the sections as elements, owns no data and fetches nothing. The grid is the prototype's: hero;
 * Total ekuitas (776) beside Komposisi aset (480); Posisi saham across; Run simulasi (480) beside Mutasi kas (776). Below 1024px everything is one column. The header, the simulation banner, the
 * "Pantauan" strip and the disclaimer belong to CustomerLayout, which is not repeated here.
 *
 * @param {{ hero: React.ReactNode, equity: React.ReactNode, allocation: React.ReactNode, holdings: React.ReactNode, run: React.ReactNode, ledger: React.ReactNode }} props
 */
export function PortfolioTemplate({ hero, equity, allocation, holdings, run, ledger }) {
  return (
    <div className="flex flex-col gap-6">
      {hero}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,776fr)_minmax(0,480fr)]">
        {equity}
        {allocation}
      </div>
      {holdings}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,480fr)_minmax(0,776fr)]">
        {run}
        {ledger}
      </div>
    </div>
  );
}
