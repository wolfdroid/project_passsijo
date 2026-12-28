/**
 * Whose word counts as a source for the assistant: the regulators, the central bank, the ministry of
 * finance, and the exchange with its clearing and custody companies. Their subdomains count too.
 */
export const TRUSTED_HOSTS = Object.freeze(['ojk.go.id', 'idx.co.id', 'ksei.co.id', 'idclear.co.id', 'bi.go.id', 'kemenkeu.go.id', 'lps.go.id']);

export function isTrustedSource(url) {
  if (!url || !URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return protocol === 'https:' && TRUSTED_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

// shortcut: every question carries all usable lessons, at most this many characters (about 35,000 tokens); add a search step when the approved lessons no longer fit.
export const MAX_KNOWLEDGE_CHARS = 120_000;
export const lessonSize = (lesson) => lesson.sectionTitle.length + lesson.body.length;

/** Every lesson with the reason it is held back, or null when the assistant may use it. */
export function gateLessons(lessons) {
  let usedChars = 0;
  return lessons.map((lesson) => {
    // BIONS itself is the source of its simulator's rules. Everything else needs an official one.
    const trusted = lesson.sourceCode === 'SIMULATOR_RULES' || isTrustedSource(lesson.canonicalUrl);
    const fits = usedChars + lessonSize(lesson) <= MAX_KNOWLEDGE_CHARS;
    if (trusted && fits) usedChars += lessonSize(lesson);
    return { lesson, withheld: !trusted ? 'NO_TRUSTED_SOURCE' : !fits ? 'LIMIT_REACHED' : null };
  });
}

/**
 * What is refused before Gemini is asked. Only the clear cases: Gemini judges the rest and can
 * answer OUT_OF_SCOPE too, so a word that also appears in honest questions does not belong here.
 */
const PRICE_PREDICTION = /\b(besok naik|prediksi harga|predict)/i;
const RECOMMENDATION = /\b(rekomendasi|beli apa|jual apa|harus jual|harus beli|saham (apa|mana) yang bagus|recommend|should i (buy|sell)|(which|what|best) (stock|share)s? (should|to|do|can|right|now))/i;
// A stock code is four capitals standing alone, so this one is case-sensitive. The words left out are terms that the lessons explain, not stocks.
const STOCK_CODE = /\b(?!(BUMN|DIRE|FOMO|FTSE|IHSG|ISSI|MACD|MSCI|RDPT|RUPS)\b)[A-Z]{4}\b/;
const MOVEMENT = /\b(hari ini|kemarin|tadi|barusan|today|yesterday|tomorrow|rose|fell|rise|fall|drop(ped)?|go (up|down)|(naik|turun|anjlok|melonjak)(nya)?)\b/i;

export const REFUSAL_PATTERNS = Object.freeze([PRICE_PREDICTION, RECOMMENDATION, STOCK_CODE, MOVEMENT].map(String));

/** True for price predictions, buy/sell advice and questions about one stock's movement. */
export function isOutOfScope(question) {
  const text = question.replace(/\s+/g, ' ').trim();
  // In a question typed all in capitals every four-letter word looks like a stock code.
  const namesStock = /[a-z]/.test(text) && STOCK_CODE.test(text);
  return PRICE_PREDICTION.test(text) || RECOMMENDATION.test(text) || (namesStock && MOVEMENT.test(text));
}
