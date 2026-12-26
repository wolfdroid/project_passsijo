/**
 * What is refused before Gemini is asked. Only the clear cases: Gemini judges the rest and can
 * answer OUT_OF_SCOPE too, so a word that also appears in honest questions does not belong here.
 */
const PRICE_PREDICTION = /\b(besok naik|prediksi harga|predict)/i;
const RECOMMENDATION = /\b(rekomendasi|beli apa|jual apa|harus jual|harus beli|saham (apa|mana) yang bagus|recommend|should i (buy|sell)|(which|what|best) (stock|share)s? (should|to|do|can|right|now))/i;
// A stock code is four capitals standing alone, so this one is case-sensitive.
const STOCK_CODE = /\b[A-Z]{4}\b/;
const MOVEMENT = /\b(hari ini|kemarin|tadi|barusan|today|yesterday|tomorrow|rose|fell|rise|fall|drop(ped)?|go (up|down)|(naik|turun|anjlok|melonjak)(nya)?)\b/i;

/** True for price predictions, buy/sell advice and questions about one stock's movement. */
export function isOutOfScope(question) {
  const text = question.replace(/\s+/g, ' ').trim();
  // In a question typed all in capitals every four-letter word looks like a stock code.
  const namesStock = /[a-z]/.test(text) && STOCK_CODE.test(text);
  return PRICE_PREDICTION.test(text) || RECOMMENDATION.test(text) || (namesStock && MOVEMENT.test(text));
}
