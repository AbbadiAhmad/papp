/**
 * Season reading-plan rules (READING_CLUB-D37). Framework-free and database-free so the rules that decide what a
 * master-plan change does to each reader's own plan can be unit tested exactly.
 *
 * Words used here:
 *  - master order: the ordered list of the group's master plan item ids.
 *  - reader items: one reader's own ordered list; an item with a `masterItemId` was copied from the master plan, one
 *    without it was added for that reader only and is never touched by master changes.
 *  - start: where the reader began in the master plan. `fromBeginning` = began at the first book.
 */

export interface PlanStart {
  /** The master item the reader started at (null only as a fallback, see `reassignStartOnRemoval`). */
  startItemId: string | null;
  /** True when the reader started at the first book: every master book added later is copied. */
  fromBeginning: boolean;
}

export interface ReaderItemRef {
  id: string;
  /** The master item this was copied from; null for a book added for this reader only. */
  masterItemId: string | null;
}

/**
 * Is a book newly added to the master plan copied into this reader's plan?
 *
 * Yes when the reader started at the beginning, or when the new book sits AFTER the reader's start book in the master
 * order. A book placed before the start book is behind the reader and is not copied.
 * Example: master [A, B, C] and a new book X inserted as third → [A, B, X, C]. A reader who started at A or at B gets X.
 * A reader who started at C does not (X is before C).
 */
export function includesNewMasterItem(masterOrder: string[], newItemId: string, start: PlanStart): boolean {
  if (start.fromBeginning || start.startItemId === null) return true;
  const startIndex = masterOrder.indexOf(start.startItemId);
  const newIndex = masterOrder.indexOf(newItemId);
  if (startIndex < 0 || newIndex < 0) return true;
  return newIndex > startIndex;
}

/**
 * Where (0-based index into the reader's current ordered items) a newly copied master book goes: right after the
 * reader's last item whose master book comes before it in the master order. When the reader has no such item, right
 * before the first item whose master book comes after it; with no master-linked items at all, at the end. Books added
 * for this reader only keep their place and are simply pushed along.
 * `masterOrder` must already contain the new item.
 */
export function insertionIndex(masterOrder: string[], newItemId: string, readerItems: ReaderItemRef[]): number {
  const newIndex = masterOrder.indexOf(newItemId);
  let after = -1;
  let before = -1;
  readerItems.forEach((item, index) => {
    if (!item.masterItemId) return;
    const masterIndex = masterOrder.indexOf(item.masterItemId);
    if (masterIndex < 0) return;
    if (masterIndex < newIndex) after = index;
    else if (masterIndex > newIndex && before < 0) before = index;
  });
  if (after >= 0) return after + 1;
  if (before >= 0) return before;
  return readerItems.length;
}

/**
 * When the master item a reader started at is removed, the start moves to the book that takes its place (the next
 * one), or to the previous one when it was the last. With nothing left, the reader counts as started at the beginning.
 * `masterOrderBefore` is the master order BEFORE the removal.
 */
export function reassignStartOnRemoval(masterOrderBefore: string[], removedItemId: string, start: PlanStart): PlanStart {
  if (start.startItemId !== removedItemId) return start;
  const index = masterOrderBefore.indexOf(removedItemId);
  const successor = masterOrderBefore[index + 1];
  const predecessor = masterOrderBefore[index - 1];
  if (successor !== undefined) return { startItemId: successor, fromBeginning: start.fromBeginning };
  if (predecessor !== undefined) return { startItemId: predecessor, fromBeginning: start.fromBeginning };
  return { startItemId: null, fromBeginning: true };
}

/** The master items a new reader plan is copied from: the start book and everything after it, in master order. */
export function itemsFromStart(masterOrder: string[], startItemId: string | null): string[] {
  if (startItemId === null) return [...masterOrder];
  const index = masterOrder.indexOf(startItemId);
  return index < 0 ? [...masterOrder] : masterOrder.slice(index);
}

/** True when `newOrder` lists exactly the same ids as `currentIds` (no missing, extra or repeated id). */
export function isSameSet(currentIds: string[], newOrder: string[]): boolean {
  if (currentIds.length !== newOrder.length) return false;
  const wanted = new Set(currentIds);
  const seen = new Set<string>();
  for (const id of newOrder) {
    if (!wanted.has(id) || seen.has(id)) return false;
    seen.add(id);
  }
  return true;
}

/** A reader's unread items (their book has not been read yet), in the reader's order. */
export function unreadItems<T extends { bookId: string }>(items: T[], readBookIds: ReadonlySet<string>): T[] {
  return items.filter((item) => !readBookIds.has(item.bookId));
}

/** The first `lookahead` unread items — the books the reader is expected to want soon (the first one is their "next"). */
export function upcomingItems<T extends { bookId: string }>(items: T[], readBookIds: ReadonlySet<string>, lookahead: number): T[] {
  return unreadItems(items, readBookIds).slice(0, Math.max(0, lookahead));
}
