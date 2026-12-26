const BASE = import.meta.env.BASE_URL;

/** The BIONS logo (original FigCraft PNGs, copied unchanged). `tone` picks the file for a light or dark background; in the dark theme the teal one is drawn in white, because its letters are too dark to read there. */
export function BrandLogo({ tone = 'teal', className }) {
  const file = tone === 'white' ? 'logo_bions_white.png' : 'logo_bions_teal.png';
  const size = tone === 'white' ? { width: 299, height: 118 } : { width: 790, height: 309 };
  return <img src={`${BASE}assets/brand/${file}`} alt="BIONS" {...size} className={className ?? 'h-8 w-auto dark:brightness-0 dark:invert'} />;
}
