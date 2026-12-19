import { describe, expect, it } from '@jest/globals';
import { expectedReturn, holdExpiry, isHoldExpired, queuePosition, reserveBlockReason, waitingInOrder, type QueueEntry } from '../../backend/reservation-rules';

const at = (iso: string) => new Date(iso);
const q = (id: string, status: QueueEntry['status'], createdAt: string): QueueEntry => ({ id, status, createdAt: at(createdAt) });

describe('reservation rules (LIBRARY_CIRCULATION-D60)', () => {
  describe('queue position', () => {
    const entries = [
      q('c', 'waiting', '2026-10-03T10:00:00Z'),
      q('a', 'waiting', '2026-10-01T10:00:00Z'),
      q('h', 'ready', '2026-09-30T10:00:00Z'), // already holds a copy: not in the waiting line
      q('x', 'cancelled', '2026-09-29T10:00:00Z'),
      q('b', 'waiting', '2026-10-02T10:00:00Z'),
    ];
    it('orders waiting readers first come first served, ignoring held and closed ones', () => {
      expect(waitingInOrder(entries).map((e) => e.id)).toEqual(['a', 'b', 'c']);
    });
    it('gives the first reader place 1 and counts only people waiting ahead', () => {
      expect(queuePosition(entries, 'a')).toBe(1);
      expect(queuePosition(entries, 'b')).toBe(2);
      expect(queuePosition(entries, 'c')).toBe(3);
    });
    it('is 0 for a reservation that is not waiting', () => {
      expect(queuePosition(entries, 'h')).toBe(0);
      expect(queuePosition(entries, 'x')).toBe(0);
      expect(queuePosition(entries, 'nope')).toBe(0);
    });
    it('breaks a tie on the same moment by id so the order never changes', () => {
      const same = [q('b', 'waiting', '2026-10-01T10:00:00Z'), q('a', 'waiting', '2026-10-01T10:00:00Z')];
      expect(waitingInOrder(same).map((e) => e.id)).toEqual(['a', 'b']);
    });
  });

  describe('expected return date', () => {
    const now = at('2026-11-10T09:00:00Z');
    const due = [at('2026-11-20T00:00:00Z'), at('2026-11-12T00:00:00Z'), at('2026-11-30T00:00:00Z')];
    it('the first reader waits for the copy due back soonest', () => {
      expect(expectedReturn(1, due, now)).toEqual({ date: at('2026-11-12T00:00:00Z'), overdue: false });
    });
    it('the second reader waits for the next one, and so on', () => {
      expect(expectedReturn(2, due, now)?.date).toEqual(at('2026-11-20T00:00:00Z'));
      expect(expectedReturn(3, due, now)?.date).toEqual(at('2026-11-30T00:00:00Z'));
    });
    it('promises nothing when more readers wait than copies are out', () => {
      expect(expectedReturn(4, due, now)).toBeNull();
      expect(expectedReturn(1, [], now)).toBeNull();
    });
    it('flags a due date that has already passed', () => {
      expect(expectedReturn(1, [at('2026-11-01T00:00:00Z')], now)).toEqual({ date: at('2026-11-01T00:00:00Z'), overdue: true });
    });
    it('is null for a place below 1', () => {
      expect(expectedReturn(0, due, now)).toBeNull();
    });
  });

  describe('hold', () => {
    it('a hold lasts the set number of days from the moment the copy was set aside', () => {
      expect(holdExpiry(at('2026-11-10T08:30:00Z'), 3)).toEqual(at('2026-11-13T08:30:00Z'));
    });
    it('is expired only for a ready reservation whose time is up', () => {
      const now = at('2026-11-14T00:00:00Z');
      expect(isHoldExpired({ status: 'ready', holdExpiresAt: at('2026-11-13T08:30:00Z') }, now)).toBe(true);
      expect(isHoldExpired({ status: 'ready', holdExpiresAt: at('2026-11-15T00:00:00Z') }, now)).toBe(false);
      expect(isHoldExpired({ status: 'ready', holdExpiresAt: now }, now)).toBe(true);
      expect(isHoldExpired({ status: 'waiting', holdExpiresAt: null }, now)).toBe(false);
      expect(isHoldExpired({ status: 'fulfilled', holdExpiresAt: at('2026-11-01T00:00:00Z') }, now)).toBe(false);
    });
  });

  describe('when a reader cannot reserve', () => {
    const base = { totalCopies: 3, availableCopies: 0, hasOpenForBook: false, openReservations: 0, maxPerReader: 3 };
    it('can reserve a book that is out', () => expect(reserveBlockReason(base)).toBeNull());
    it('cannot reserve a book the library does not have', () => expect(reserveBlockReason({ ...base, totalCopies: 0 })).toBe('no_copies'));
    it('cannot reserve a book that is on the shelf now', () => expect(reserveBlockReason({ ...base, availableCopies: 1 })).toBe('available_now'));
    it('cannot reserve the same book twice', () => expect(reserveBlockReason({ ...base, hasOpenForBook: true })).toBe('already_reserved'));
    it('cannot go over the limit', () => expect(reserveBlockReason({ ...base, openReservations: 3 })).toBe('limit_reached'));
    it('reports "already reserved" before "on the shelf", so a reader with a held copy is not told to just borrow it', () => {
      expect(reserveBlockReason({ ...base, availableCopies: 1, hasOpenForBook: true })).toBe('already_reserved');
    });
  });
});
