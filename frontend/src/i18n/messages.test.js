import { describe, expect, it } from 'vitest';
import { sentences } from './translate.js';

// Every word list of the app: a messages.js next to the files that use it, or a <name>Messages.js where one folder has more than one list.
const files = import.meta.glob(['/src/**/messages.js', '/src/**/*Messages.js'], { eager: true });
const lists = Object.entries(files).flatMap(([file, module]) =>
  Object.entries(module)
    .filter(([, value]) => value && typeof value === 'object' && 'id' in value && 'en' in value)
    .map(([name, value]) => [`${file} ${name}`, value]),
);
const gaps = (text) => (typeof text === 'string' ? [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort() : null);

// Texts of one sentence that keep their full stop: they are a line or an item among texts of several sentences, a link follows them in the same paragraph, or (aff.text) they are sent to the server as they are.
const RUNNING_TEXT = {
  '/src/app/layouts/messages.js': ['config.reload'],
  '/src/features/auth/messages.js': ['stillIn', 'verify.newCode', 'forgot.retry.text', 'forgot.staff.new.text'],
  '/src/features/community/messages.js': ['detail.replyNote', 'aff.text.holds', 'aff.text.yes', 'aff.text.no'],
  '/src/features/profile/profileMessages.js': ['header.needProfile'],
  '/src/features/onboarding/messages.js': ['risk.onScreen'],
  '/src/features/support/messages.js': ['form.noList', 'form.partial'],
  '/src/features/staff/messages.js': ['home.noPages', 'home.noGrant', 'guide.adminText', 'guide.twoPeopleText', 'guide.missingText'],
  '/src/features/staffResearch/messages.js': ['who.allVersions', 'who.two', 'new.after2', 'new.after3', 'who.prepare', 'who.mine', 'who.other', 'needs.met', 'needs.none', 'after.draft', 'after.publish'],
};
// the lines of a result that is not certain, stacked in one box
const RESULT_LINE = /^(recovered|canceled\.plain|done\.replayed|wait|checked|unsure\.text|uncertain\..+|result\.(unsureText|wait|checked))$/;
const RESULTS = /\/(ticket|cancellation|runCreation)\/messages\.js$/;

describe('the word lists', () => {
  it('exist', () => {
    expect(lists.length).toBeGreaterThanOrEqual(2);
  });

  it.each(lists)('%s: English has the same keys as Indonesian, every sentence has words, and both have the same {gaps}', (_, messages) => {
    expect(Object.keys(messages.en).sort()).toEqual(Object.keys(messages.id).sort());
    for (const key of Object.keys(messages.id)) {
      for (const language of ['id', 'en']) {
        const text = messages[language][key];
        expect(typeof text === 'function' || (typeof text === 'string' && text.trim() !== ''), `${language} ${key}`).toBe(true);
      }
      if (typeof messages.id[key] === 'string' && typeof messages.en[key] === 'string') expect(gaps(messages.en[key]), key).toEqual(gaps(messages.id[key])); // a function (a plural) takes the same values
    }
  });

  it('a text of one sentence ends without a full stop (README.md)', () => {
    const wrong = lists.flatMap(([name, messages]) => {
      const file = name.split(' ')[0];
      return Object.keys(messages.id)
        .filter((key) => !RUNNING_TEXT[file]?.includes(key) && !(RESULTS.test(file) && RESULT_LINE.test(key)))
        .filter((key) => {
          const texts = [messages.id[key], messages.en[key]].filter((text) => typeof text === 'string');
          return texts.some((text) => /[^.]\.$/.test(text)) && !texts.some((text) => /[.!?…]["”)]?\s+["“(]?[A-Z{0-9]/.test(text));
        })
        .map((key) => `${file} ${key}`);
    });
    expect(wrong).toEqual([]);
  });

  it('texts that are joined get the full stops they need between them, and one text alone gets none', () => {
    expect(sentences('Dalam rupiah')).toBe('Dalam rupiah');
    expect(sentences('Dalam rupiah', null, false, '')).toBe('Dalam rupiah');
    expect(sentences('Dalam rupiah', 'Hari ini 1 sampai 2')).toBe('Dalam rupiah. Hari ini 1 sampai 2.');
    expect(sentences('Yakin?', 'Coba lagi. Lalu tunggu.')).toBe('Yakin? Coba lagi. Lalu tunggu.');
  });
});
