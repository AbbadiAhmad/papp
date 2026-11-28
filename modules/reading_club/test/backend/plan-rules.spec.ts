import { describe, expect, it } from '@jest/globals';
import {
  includesNewMasterItem,
  insertionIndex,
  isSameSet,
  itemsFromStart,
  reassignStartOnRemoval,
  unreadItems,
  upcomingItems,
} from '../../backend/plan-rules';

/** Applies the same steps PlansService runs when a book is added to the master plan, for one reader. */
function applyAdd(masterAfter: string[], newId: string, start: { startItemId: string | null; fromBeginning: boolean }, reader: Array<{ id: string; masterItemId: string | null }>) {
  if (!includesNewMasterItem(masterAfter, newId, start)) return reader.map((r) => r.masterItemId ?? r.id);
  const at = insertionIndex(masterAfter, newId, reader);
  const next = [...reader];
  next.splice(at, 0, { id: `r-${newId}`, masterItemId: newId });
  return next.map((r) => r.masterItemId ?? r.id);
}

describe('plan rules (READING_CLUB-D37)', () => {
  // Master plan A B C D E; the new book X is inserted as the 3rd book -> A B X C D E
  const masterAfter = ['A', 'B', 'X', 'C', 'D', 'E'];

  describe('adding a book to the master plan', () => {
    it('reader who started at book 1 gets the new book as their 3rd', () => {
      const reader = ['A', 'B', 'C', 'D', 'E'].map((m) => ({ id: `r-${m}`, masterItemId: m }));
      expect(applyAdd(masterAfter, 'X', { startItemId: 'A', fromBeginning: true }, reader)).toEqual(['A', 'B', 'X', 'C', 'D', 'E']);
    });

    it('reader who started at book 2 gets it right after book 2, i.e. as their next after B', () => {
      const reader = ['B', 'C', 'D', 'E'].map((m) => ({ id: `r-${m}`, masterItemId: m }));
      expect(applyAdd(masterAfter, 'X', { startItemId: 'B', fromBeginning: false }, reader)).toEqual(['B', 'X', 'C', 'D', 'E']);
    });

    it('reader who started at book 3 (C) does not get a book placed before C', () => {
      const reader = ['C', 'D', 'E'].map((m) => ({ id: `r-${m}`, masterItemId: m }));
      expect(applyAdd(masterAfter, 'X', { startItemId: 'C', fromBeginning: false }, reader)).toEqual(['C', 'D', 'E']);
    });

    it('a book added at the end reaches every reader at the end of their list', () => {
      const after = ['A', 'B', 'C', 'Z'];
      const late = ['B', 'C'].map((m) => ({ id: `r-${m}`, masterItemId: m }));
      expect(applyAdd(after, 'Z', { startItemId: 'B', fromBeginning: false }, late)).toEqual(['B', 'C', 'Z']);
    });

    it('a new first book reaches a reader who started at the beginning, but not one who started later', () => {
      const after = ['N', 'A', 'B'];
      const fromStart = ['A', 'B'].map((m) => ({ id: `r-${m}`, masterItemId: m }));
      expect(applyAdd(after, 'N', { startItemId: 'A', fromBeginning: true }, fromStart)).toEqual(['N', 'A', 'B']);
      const later = [{ id: 'r-B', masterItemId: 'B' }];
      expect(applyAdd(after, 'N', { startItemId: 'B', fromBeginning: false }, later)).toEqual(['B']);
    });

    it("reader-only books keep their place and the new book goes after the right master neighbour", () => {
      // The librarian reordered this reader to  B, mine, C, D  and added "mine" for this reader only.
      const reader = [
        { id: 'r-B', masterItemId: 'B' },
        { id: 'mine', masterItemId: null },
        { id: 'r-C', masterItemId: 'C' },
        { id: 'r-D', masterItemId: 'D' },
      ];
      expect(applyAdd(masterAfter, 'X', { startItemId: 'B', fromBeginning: false }, reader)).toEqual(['B', 'X', 'mine', 'C', 'D']);
    });

    it("when the reader removed the predecessor, the book still lands after the nearest earlier master book they have", () => {
      // The reader removed B for themselves; master is A B X C ... so X goes after A.
      const reader = ['A', 'C', 'D'].map((m) => ({ id: `r-${m}`, masterItemId: m }));
      expect(applyAdd(masterAfter, 'X', { startItemId: 'A', fromBeginning: true }, reader)).toEqual(['A', 'X', 'C', 'D']);
    });

    it("a reader with only their own books gets the new master book at the end", () => {
      const reader = [{ id: 'mine', masterItemId: null }];
      expect(applyAdd(masterAfter, 'X', { startItemId: 'A', fromBeginning: true }, reader)).toEqual(['mine', 'X']);
    });

    it('a reader whose earlier books were all removed gets it before their first later master book', () => {
      const reader = ['C', 'D'].map((m) => ({ id: `r-${m}`, masterItemId: m }));
      expect(applyAdd(masterAfter, 'X', { startItemId: 'A', fromBeginning: true }, reader)).toEqual(['X', 'C', 'D']);
    });
  });

  describe('the start book being removed from the master plan', () => {
    it('moves the start to the book that takes its place', () => {
      expect(reassignStartOnRemoval(['A', 'B', 'C'], 'B', { startItemId: 'B', fromBeginning: false })).toEqual({ startItemId: 'C', fromBeginning: false });
    });
    it('moves it to the previous book when it was the last', () => {
      expect(reassignStartOnRemoval(['A', 'B', 'C'], 'C', { startItemId: 'C', fromBeginning: false })).toEqual({ startItemId: 'B', fromBeginning: false });
    });
    it('counts as started at the beginning when nothing is left', () => {
      expect(reassignStartOnRemoval(['A'], 'A', { startItemId: 'A', fromBeginning: false })).toEqual({ startItemId: null, fromBeginning: true });
    });
    it('leaves a reader whose start is another book alone', () => {
      const start = { startItemId: 'A', fromBeginning: true };
      expect(reassignStartOnRemoval(['A', 'B'], 'B', start)).toBe(start);
    });
  });

  describe('copying the master plan for a new reader', () => {
    it('takes the start book and everything after it, in master order', () => {
      expect(itemsFromStart(['A', 'B', 'C', 'D'], 'B')).toEqual(['B', 'C', 'D']);
      expect(itemsFromStart(['A', 'B'], null)).toEqual(['A', 'B']);
      expect(itemsFromStart(['A', 'B'], 'gone')).toEqual(['A', 'B']);
    });
  });

  describe('ordering helpers', () => {
    it('isSameSet accepts only the exact same ids', () => {
      expect(isSameSet(['a', 'b', 'c'], ['c', 'a', 'b'])).toBe(true);
      expect(isSameSet(['a', 'b'], ['a'])).toBe(false);
      expect(isSameSet(['a', 'b'], ['a', 'a'])).toBe(false);
      expect(isSameSet(['a', 'b'], ['a', 'z'])).toBe(false);
    });
  });

  describe('what a reader still has to read', () => {
    const items = ['b1', 'b2', 'b3', 'b4'].map((bookId) => ({ bookId }));
    it('skips books already read and takes the first few as upcoming', () => {
      const read = new Set(['b1', 'b3']);
      expect(unreadItems(items, read).map((i) => i.bookId)).toEqual(['b2', 'b4']);
      expect(upcomingItems(items, read, 1).map((i) => i.bookId)).toEqual(['b2']);
      expect(upcomingItems(items, read, 5).map((i) => i.bookId)).toEqual(['b2', 'b4']);
      expect(upcomingItems(items, read, 0)).toEqual([]);
    });
  });
});
