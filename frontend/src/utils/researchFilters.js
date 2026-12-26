import { DOCUMENT_TYPES } from './researchContract.js';
import { parsePageParam } from './pageParam.js';

/**
 * The filters of the research list as the ADDRESS holds them (`?type=EDUCATION&symbol=BNSA&page=2`): the contract's `documentType` and `symbol` and a page. The contract has no search, sort or other filter, and none is made.
 * Anything else is ignored and reported, so a hand-edited address never asks the server for a value the contract does not have. The symbol is a stock code as the contract takes it (capital letters and digits, 1..12). The text typed is never changed: a symbol that is not valid is reported, not fixed.
 * @param {URLSearchParams} params
 * @returns {{ documentType: string | null, symbol: string | null, page: number, invalid: string[] }}
 */
export function parseResearchFilters(params) {
  const invalid = [];
  const rawType = params.get('type');
  let documentType = null;
  if (rawType !== null) {
    if (DOCUMENT_TYPES.includes(rawType)) documentType = rawType;
    else invalid.push('type');
  }
  const rawSymbol = params.get('symbol');
  let symbol = null;
  if (rawSymbol !== null) {
    if (isResearchSymbol(rawSymbol)) symbol = rawSymbol;
    else invalid.push('symbol');
  }
  return { documentType, symbol, page: parsePageParam(params.get('page')), invalid };
}

export const isResearchSymbol = (value) => typeof value === 'string' && /^[A-Z0-9]{1,12}$/.test(value);

/** The address search for a set of filters: no parameter for "all", none for page 1. */
export function researchFilterSearch({ documentType, symbol, page }) {
  const search = {};
  if (documentType) search.type = documentType;
  if (symbol) search.symbol = symbol;
  if (page > 1) search.page = String(page);
  return search;
}

/** The version of the detail address (`?version=1`): a plain positive whole number, else null (the current version). */
export function parseVersionParam(value) {
  return typeof value === 'string' && /^[1-9]\d{0,5}$/.test(value) ? Number(value) : null;
}
