/**
 * Reservation rules (LIBRARY_CIRCULATION-D60). Framework-free and database-free so the rules readers see on screen
 * (their place in the queue, the date to expect the book back, when a hold runs out) can be unit tested exactly.
 *
 * A reservation is for a book (title), not one copy. Readers wait in first-come-first-served order per book.
 */

export type ReservationStatus = 'waiting' | 'ready' | 'fulfilled' | 'cancelled' | 'expired';

export interface QueueEntry {
  id: string;
  status: ReservationStatus;
  createdAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The reservations still waiting for a copy, oldest first (the id breaks ties, so the order is always the same). */
export function waitingInOrder<T extends QueueEntry>(entries: T[]): T[] {
  return entries
    .filter((e) => e.status === 'waiting')
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
}

/** 1-based place of a waiting reservation in its book's queue; 0 when it is not waiting (held, closed, unknown). */
export function queuePosition(entries: QueueEntry[], reservationId: string): number {
  const index = waitingInOrder(entries).findIndex((e) => e.id === reservationId);
  return index + 1;
}

/**
 * When to expect the book back for the reader at `position` (1-based) in the queue: the position-th earliest due date
 * among the copies that are out on loan. The first reader waits for the earliest-due copy, the second for the next one, and
 * so on. `null` when fewer copies are out than the reader's place (the other copies are lost, damaged, or held) —
 * nothing can honestly be promised then. `overdue` is true when that date has already passed.
 */
export function expectedReturn(position: number, dueDatesOfCopiesOut: Date[], now: Date): { date: Date; overdue: boolean } | null {
  if (position < 1) return null;
  const sorted = [...dueDatesOfCopiesOut].sort((a, b) => a.getTime() - b.getTime());
  const date = sorted[position - 1];
  if (!date) return null;
  return { date, overdue: date.getTime() < now.getTime() };
}

/** The moment a copy held from `readyAt` stops being held. */
export function holdExpiry(readyAt: Date, holdDays: number): Date {
  return new Date(readyAt.getTime() + holdDays * DAY_MS);
}

/** True when a held (ready) reservation's hold has run out. */
export function isHoldExpired(reservation: { status: ReservationStatus; holdExpiresAt: Date | null }, now: Date): boolean {
  return reservation.status === 'ready' && reservation.holdExpiresAt !== null && reservation.holdExpiresAt.getTime() <= now.getTime();
}

export type ReserveBlock = 'no_copies' | 'available_now' | 'already_reserved' | 'limit_reached';

/**
 * Why a reader cannot reserve a book right now, or null when they can.
 *  - no_copies: the library has no copy of it at all.
 *  - available_now: a copy is on the shelf — borrow it instead (a reservation is for books that are out).
 *  - already_reserved: this reader already has an open reservation for the book.
 *  - limit_reached: the reader already has `maxPerReader` open reservations.
 */
export function reserveBlockReason(input: { totalCopies: number; availableCopies: number; hasOpenForBook: boolean; openReservations: number; maxPerReader: number }): ReserveBlock | null {
  if (input.totalCopies === 0) return 'no_copies';
  if (input.hasOpenForBook) return 'already_reserved';
  if (input.availableCopies > 0) return 'available_now';
  if (input.openReservations >= input.maxPerReader) return 'limit_reached';
  return null;
}
