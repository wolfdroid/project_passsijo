/** "Peran Anda: …" (FigCraft Ops): the sentence of describeOpsRole, in a band under the page title: pale teal with a border, so it reads as a band on the grey page (the FigCraft "Pita info" fill is #DDEEEE; the nearest token is used). It reads nothing and sends nothing. */
export function OpsRoleLine({ text }) {
  return <p data-ops-role className="rounded-md border border-line bg-primary-soft px-4 py-3 text-label text-ink">{text}</p>;
}
