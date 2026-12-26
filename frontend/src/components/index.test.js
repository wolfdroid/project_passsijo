import { describe, expect, it } from 'vitest';
import * as atoms from './atoms/index.js';
import * as molecules from './molecules/index.js';
import * as organisms from './organisms/index.js';
import * as all from './index.js';

describe('component folders follow Atomic Design', () => {
  it('atoms', () => {
    expect(Object.keys(atoms).sort()).toEqual(
      ['Button', 'CellLabel', 'ChangeMark', 'Icon', 'IconButton', 'LotBar', 'MockDataBadge', 'MoneyText', 'PendingDots', 'RequiredMark', 'Spinner', 'StatusBadge', 'StockLogo', 'TextInput', 'Timestamp', 'buttonClass'] // buttonClass: the look of a button, for a link,
    );
  });

  it('molecules', () => {
    expect(Object.keys(molecules).sort()).toEqual(['ChoiceGroup', 'DetailRow', 'Disclosure', 'FormField', 'InlineNotice', 'MaskedValue', 'ModeSwitch', 'QuoteSummary', 'Reveal', 'SearchBar', 'Skeleton']); // Batch 15c: DetailRow, the shared labelled line. Batch 17b: InlineNotice, the result of an action in words. Reveal and Skeleton: the motion work
  });

  it('organisms', () => {
    // Batch 3: SimulationBanner. Batch 7 added the state views, ComingSoon and ErrorBoundary. ModalFrame came from the order ticket when the profile pages needed a dialog too.
    expect(Object.keys(organisms).sort()).toEqual(
      ['ComingSoon', 'EmptyState', 'ErrorBoundary', 'ErrorState', 'LoadingState', 'ModalFrame', 'SimulationBanner', 'StaleNotice', 'UnavailableState'],
    );
  });

  it('the top-level index exposes every component exactly once', () => {
    const names = [...Object.keys(atoms), ...Object.keys(molecules), ...Object.keys(organisms)].sort();
    expect(Object.keys(all).sort()).toEqual(names);
    for (const name of names) expect(typeof all[name]).toBe('function');
  });
});
