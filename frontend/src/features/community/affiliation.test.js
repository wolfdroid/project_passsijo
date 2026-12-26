import { describe, expect, it } from 'vitest';
import { autoChoice, choiceOf, disclosureText, heldIn } from './affiliation.js';

describe('the affiliation of a writer', () => {
  it('reads a stored text as a choice: the sentences of the form, and the free text of before', () => {
    expect(choiceOf('')).toBe('');
    expect(choiceOf(null)).toBe('');
    for (const no of ['Tidak ada', 'Tidak ada.', 'Tidak ada afiliasi dengan saham yang dibahas.', 'Penulis tidak memegang saham yang disebut.', 'Tidak memiliki saham BNSA', 'None', 'No affiliation with the stocks discussed.', '-']) expect(choiceOf(no), no).toBe('no');
    for (const yes of ['Ya, penulis memegang BMDK.', 'Ya, penulis punya afiliasi dengan saham yang dibahas.', 'Yes, the writer holds BNSA.', 'Saya memegang 10 lot BNSA.', 'Dibayar oleh emiten.']) expect(choiceOf(yes), yes).toBe('yes');
  });

  it('finds the held stocks a draft is about: in its codes, or as a whole code in its text', () => {
    const held = ['BNSA', 'BMDK'];
    expect(heldIn(held, { symbols: [' bmdk', ''], texts: [] })).toEqual(['BMDK']);
    expect(heldIn(held, { texts: ['Limit BNSA saya.', null] })).toEqual(['BNSA']);
    expect(heldIn(held, { texts: ['bnsa dan (BMDK)'] })).toEqual(['BNSA', 'BMDK']);
    expect(heldIn(held, { texts: ['BNSAB dan XBMDK dan BMDK-2'] })).toEqual([]);
    expect(heldIn([], { symbols: ['BNSA'], texts: ['BNSA'] })).toEqual([]);
  });

  it('answers from the portfolio only when it is known, and sends a sentence in the language of the writer', () => {
    expect(autoChoice({ status: 'ready' }, ['BNSA'])).toBe('yes');
    expect(autoChoice({ status: 'ready' }, [])).toBe('no');
    expect(autoChoice({ status: 'loading' }, ['BNSA'])).toBeNull();
    expect(autoChoice({ status: 'unknown' }, [])).toBeNull();
    expect(disclosureText('yes', ['BNSA', 'BMDK'])).toBe('Ya, penulis memegang BNSA, BMDK.');
    expect(disclosureText('yes', [], 'en')).toBe('Yes, the writer is affiliated with the stocks discussed.');
    expect(disclosureText('no', ['BNSA'], 'en')).toBe('No affiliation with the stocks discussed.');
    expect(disclosureText('', [])).toBe('');
    for (const choice of ['yes', 'no']) for (const language of ['id', 'en']) expect(choiceOf(disclosureText(choice, ['BNSA'], language))).toBe(choice); // what is sent reads back as itself
  });
});
