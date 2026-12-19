import { ConflictException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CirculationService } from '../../backend/circulation.service';
import { ReservationsService } from '../../backend/reservations.service';

type M = Record<string, jest.Mock>;
interface MockPrisma {
  libraryReservation: M;
  libraryCatalogBookCopy: M;
  libraryCatalogBook: M;
  libraryBorrowing: M;
  libraryStudent: M;
  user: M;
  userRole: M;
  $transaction: jest.Mock;
}

const fn = (impl?: () => unknown) => jest.fn(impl as never) as unknown as jest.Mock;

function createPrisma(): MockPrisma {
  const prisma = {
    libraryReservation: { findMany: fn(async () => []), findFirst: fn(async () => null), findUnique: fn(), create: fn(), updateMany: fn(async () => ({ count: 1 })), count: fn(async () => 0) },
    libraryCatalogBookCopy: { findMany: fn(async () => []), findUnique: fn(), count: fn(async () => 0), updateMany: fn(async () => ({ count: 1 })), update: fn() },
    libraryCatalogBook: { findUnique: fn(async () => ({ id: 'book-1', title: 'Dune' })), findMany: fn(async () => [{ id: 'book-1', title: 'Dune', author: 'Herbert' }]) },
    libraryBorrowing: { findMany: fn(async () => []), count: fn(async () => 0), findFirst: fn(async () => null), findUnique: fn(), create: fn(), update: fn() },
    libraryStudent: { findUnique: fn(), findMany: fn(async () => []) },
    user: { findMany: fn(async () => []) },
    userRole: { count: fn(async () => 1) },
  } as unknown as MockPrisma;
  prisma.$transaction = fn() as unknown as jest.Mock;
  prisma.$transaction.mockImplementation(async (cb: unknown) => (cb as (tx: unknown) => unknown)(prisma));
  return prisma;
}

const POLICY = { holdDays: 3, maxPerReader: 2 };

function build(prisma: MockPrisma) {
  const notifications = { send: fn(async () => undefined) };
  const settings = { getReservationPolicy: fn(async () => POLICY) };
  const students = { syncReaderProfiles: fn(async () => undefined) };
  const service = new ReservationsService(settings as never, students as never, notifications as never);
  (service as unknown as { prisma: MockPrisma }).prisma = prisma;
  return { service, notifications, settings, students };
}

const reservation = (extra: Record<string, unknown> = {}) => ({
  id: 'r1', bookId: 'book-1', studentId: 's1', status: 'waiting', createdAt: new Date('2026-11-01T10:00:00Z'), createdBy: 'u1',
  copyId: null, readyAt: null, holdExpiresAt: null, closedAt: null, closedBy: null, borrowingId: null, ...extra,
});

describe('ReservationsService (LIBRARY_CIRCULATION-D60)', () => {
  let prisma: MockPrisma;

  beforeEach(() => {
    prisma = createPrisma();
    prisma.libraryStudent.findUnique.mockResolvedValue({ id: 's1', userId: 'u1', code: 'R000001' } as never);
  });

  describe('create', () => {
    const setCounts = (counts: { total: number; available: number; openForBook?: number; openTotal?: number }) => {
      prisma.libraryCatalogBookCopy.count.mockImplementation((async (args: { where: { status?: string } }) => (args.where.status === 'available' ? counts.available : counts.total)) as never);
      prisma.libraryReservation.count.mockImplementation((async (args: { where: { bookId?: string } }) => (args.where.bookId ? counts.openForBook ?? 0 : counts.openTotal ?? 0)) as never);
    };

    it('refuses a book the library does not have, one that is on the shelf, a repeat, and going over the limit', async () => {
      const { service } = build(prisma);
      setCounts({ total: 0, available: 0 });
      await expect(service.create('book-1', 's1', 'u1')).rejects.toMatchObject({ response: { code: 'no_copies' } });
      setCounts({ total: 2, available: 1 });
      await expect(service.create('book-1', 's1', 'u1')).rejects.toMatchObject({ response: { code: 'available_now' } });
      setCounts({ total: 2, available: 0, openForBook: 1 });
      await expect(service.create('book-1', 's1', 'u1')).rejects.toMatchObject({ response: { code: 'already_reserved' } });
      setCounts({ total: 2, available: 0, openTotal: 2 });
      await expect(service.create('book-1', 's1', 'u1')).rejects.toMatchObject({ response: { code: 'limit_reached' } });
      expect(prisma.libraryReservation.create).not.toHaveBeenCalled();
    });

    it('refuses an account that is no longer a reader', async () => {
      prisma.userRole.count.mockResolvedValue(0 as never);
      const { service } = build(prisma);
      await expect(service.create('book-1', 's1', 'u1')).rejects.toBeInstanceOf(ConflictException);
    });

    it('turns a double click (database unique index) into a clear refusal', async () => {
      setCounts({ total: 2, available: 0 });
      prisma.libraryReservation.create.mockRejectedValue({ code: 'P2002' } as never);
      const { service } = build(prisma);
      await expect(service.create('book-1', 's1', 'u1')).rejects.toMatchObject({ response: { code: 'already_reserved' } });
    });

    it('queues the reader and reports their place and the earliest expected return', async () => {
      setCounts({ total: 1, available: 0 });
      prisma.libraryReservation.create.mockResolvedValue(reservation() as never);
      prisma.libraryReservation.findMany.mockImplementation((async (args: { where: { id?: unknown; status?: string; bookId?: unknown } }) => {
        if (args.where.id) return [reservation()];
        if (args.where.status === 'waiting') return [{ id: 'r1', status: 'waiting', createdAt: new Date('2026-11-01T10:00:00Z'), bookId: 'book-1' }];
        return [];
      }) as never);
      prisma.libraryCatalogBookCopy.findMany.mockImplementation((async (args: { where: { status?: string } }) => (args.where.status === 'available' ? [] : [{ id: 'c1', bookId: 'book-1', qrCode: 'R-1' }])) as never);
      prisma.libraryBorrowing.findMany.mockResolvedValue([{ bookCopyId: 'c1', dueAt: new Date('2099-01-05T00:00:00Z') }] as never);
      const { service } = build(prisma);

      const view = await service.create('book-1', 's1', 'u1');

      expect(prisma.libraryReservation.create).toHaveBeenCalledWith({ data: { bookId: 'book-1', studentId: 's1', createdBy: 'u1', status: 'waiting' } });
      expect(view).toMatchObject({ status: 'waiting', position: 1, peopleAhead: 0, title: 'Dune' });
      expect(view.expectedReturn?.date).toEqual(new Date('2099-01-05T00:00:00Z'));
    });
  });

  describe('allocate (a copy came back)', () => {
    it('sets the copy aside for the FIRST waiting reader for the hold period and tells them', async () => {
      prisma.libraryCatalogBookCopy.findMany.mockResolvedValue([{ id: 'c1', qrCode: 'R-1' }] as never);
      prisma.libraryReservation.findFirst.mockResolvedValue(reservation({ id: 'first', studentId: 's1' }) as never);
      prisma.libraryStudent.findUnique.mockResolvedValue({ id: 's1', userId: 'u1' } as never);
      const { service, notifications } = build(prisma);

      await service.allocate('book-1');

      expect(prisma.libraryReservation.findFirst).toHaveBeenCalledWith({ where: { bookId: 'book-1', status: 'waiting' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
      expect(prisma.libraryCatalogBookCopy.updateMany).toHaveBeenCalledWith({ where: { id: 'c1', status: 'available' }, data: { status: 'reserved' } });
      const data = (prisma.libraryReservation.updateMany.mock.calls[0][0] as { data: { status: string; copyId: string; readyAt: Date; holdExpiresAt: Date } }).data;
      expect(data).toMatchObject({ status: 'ready', copyId: 'c1' });
      expect(Math.round((data.holdExpiresAt.getTime() - data.readyAt.getTime()) / 86400000)).toBe(POLICY.holdDays);
      expect(notifications.send).toHaveBeenCalledWith(expect.objectContaining({ targetId: 'u1', category: 'library_circulation.reservation' }));
    });

    it('does nothing when nobody is waiting', async () => {
      prisma.libraryCatalogBookCopy.findMany.mockResolvedValue([{ id: 'c1', qrCode: 'R-1' }] as never);
      const { service } = build(prisma);
      await service.allocate('book-1');
      expect(prisma.libraryCatalogBookCopy.updateMany).not.toHaveBeenCalled();
    });

    it('never hands one copy to two readers: a copy someone else already claimed is skipped', async () => {
      prisma.libraryCatalogBookCopy.findMany.mockResolvedValue([{ id: 'c1', qrCode: 'R-1' }] as never);
      prisma.libraryReservation.findFirst.mockResolvedValue(reservation() as never);
      prisma.libraryCatalogBookCopy.updateMany.mockResolvedValue({ count: 0 } as never);
      const { service, notifications } = build(prisma);
      await service.allocate('book-1');
      expect(prisma.libraryReservation.updateMany).not.toHaveBeenCalled();
      expect(notifications.send).not.toHaveBeenCalled();
    });

    it('puts the copy back if the reservation was taken at the same moment', async () => {
      prisma.libraryCatalogBookCopy.findMany.mockResolvedValue([{ id: 'c1', qrCode: 'R-1' }] as never);
      prisma.libraryReservation.findFirst.mockResolvedValue(reservation() as never);
      prisma.libraryReservation.updateMany.mockResolvedValue({ count: 0 } as never);
      const { service } = build(prisma);
      await service.allocate('book-1');
      expect(prisma.libraryCatalogBookCopy.updateMany).toHaveBeenLastCalledWith({ where: { id: 'c1', status: 'reserved' }, data: { status: 'available' } });
    });
  });

  describe('releaseExpired (no scheduler: done whenever the queue is touched)', () => {
    it('expires a hold that ran out, frees its copy, and passes it to the next reader', async () => {
      const held = reservation({ id: 'late', status: 'ready', copyId: 'c1', holdExpiresAt: new Date('2020-01-01T00:00:00Z') });
      prisma.libraryReservation.findMany.mockResolvedValueOnce([held] as never);
      prisma.libraryCatalogBookCopy.findMany.mockResolvedValue([{ id: 'c1', qrCode: 'R-1' }] as never);
      prisma.libraryReservation.findFirst.mockResolvedValue(reservation({ id: 'next', studentId: 's2' }) as never);
      prisma.libraryStudent.findUnique.mockResolvedValue({ id: 's2', userId: 'u2' } as never);
      const { service, notifications } = build(prisma);

      await service.releaseExpired('book-1');

      expect(prisma.libraryReservation.updateMany).toHaveBeenCalledWith({ where: { id: 'late', status: 'ready' }, data: expect.objectContaining({ status: 'expired' }) });
      expect(prisma.libraryCatalogBookCopy.updateMany).toHaveBeenCalledWith({ where: { id: 'c1', status: 'reserved' }, data: { status: 'available' } });
      // the expired reader and the next reader are both told
      expect(notifications.send.mock.calls.length).toBe(2);
    });

    it('leaves a hold alone that someone borrowed or cancelled in the meantime', async () => {
      prisma.libraryReservation.findMany.mockResolvedValueOnce([reservation({ status: 'ready', copyId: 'c1', holdExpiresAt: new Date('2020-01-01') })] as never);
      prisma.libraryReservation.updateMany.mockResolvedValue({ count: 0 } as never);
      const { service } = build(prisma);
      await service.releaseExpired();
      expect(prisma.libraryCatalogBookCopy.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('prepareBorrow (who may take this copy)', () => {
    it('refuses a copy held for ANOTHER reader, saying until when', async () => {
      prisma.libraryCatalogBookCopy.findUnique.mockResolvedValue({ status: 'reserved' } as never);
      prisma.libraryReservation.findFirst.mockResolvedValue(reservation({ status: 'ready', studentId: 'other', holdExpiresAt: new Date('2099-03-04T00:00:00Z') }) as never);
      const { service } = build(prisma);
      await expect(service.prepareBorrow('book-1', 'c1', 's1')).rejects.toMatchObject({ response: { code: 'held_for_another_reader', message: expect.stringContaining('2099-03-04') } });
    });

    it('lets the reader the copy is held for take it, and returns the reservation to fulfil', async () => {
      prisma.libraryCatalogBookCopy.findUnique.mockResolvedValue({ status: 'reserved' } as never);
      prisma.libraryReservation.findFirst.mockResolvedValue(reservation({ id: 'mine', status: 'ready', studentId: 's1' }) as never);
      const { service } = build(prisma);
      expect(await service.prepareBorrow('book-1', 'c1', 's1')).toEqual({ reservationId: 'mine', copyStatus: 'reserved', releaseCopyId: null });
    });

    it('a waiting reader who takes a free copy uses up their reservation', async () => {
      prisma.libraryCatalogBookCopy.findUnique.mockResolvedValue({ status: 'available' } as never);
      prisma.libraryReservation.findFirst.mockResolvedValue(reservation({ id: 'mine', status: 'waiting' }) as never);
      const { service } = build(prisma);
      expect(await service.prepareBorrow('book-1', 'c1', 's1')).toEqual({ reservationId: 'mine', copyStatus: 'available', releaseCopyId: null });
    });

    it('a reader holding another copy who takes this free one releases the held copy', async () => {
      prisma.libraryCatalogBookCopy.findUnique.mockResolvedValue({ status: 'available' } as never);
      prisma.libraryReservation.findFirst.mockResolvedValue(reservation({ id: 'mine', status: 'ready', copyId: 'other-copy' }) as never);
      const { service } = build(prisma);
      expect(await service.prepareBorrow('book-1', 'c1', 's1')).toMatchObject({ reservationId: 'mine', releaseCopyId: 'other-copy' });
    });

    it('a plain free copy with no reservation is unchanged', async () => {
      prisma.libraryCatalogBookCopy.findUnique.mockResolvedValue({ status: 'available' } as never);
      const { service } = build(prisma);
      expect(await service.prepareBorrow('book-1', 'c1', 's1')).toEqual({ reservationId: null, copyStatus: 'available', releaseCopyId: null });
    });
  });

  describe('cancel', () => {
    it("a reader cannot cancel someone else's reservation", async () => {
      prisma.libraryReservation.findUnique.mockResolvedValue(reservation({ studentId: 'someone-else' }) as never);
      const { service } = build(prisma);
      await expect(service.cancel('r1', { userId: 'u1', ownStudentId: 's1' })).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.libraryReservation.updateMany).not.toHaveBeenCalled();
    });

    it('cancelling a held reservation puts the copy back and offers it to the next reader; the reader is not told about their own cancel', async () => {
      prisma.libraryReservation.findUnique.mockResolvedValue(reservation({ status: 'ready', copyId: 'c1' }) as never);
      const { service, notifications } = build(prisma);
      await service.cancel('r1', { userId: 'u1', ownStudentId: 's1' });
      expect(prisma.libraryCatalogBookCopy.updateMany).toHaveBeenCalledWith({ where: { id: 'c1', status: 'reserved' }, data: { status: 'available' } });
      expect(notifications.send).not.toHaveBeenCalled();
    });

    it('staff cancelling tells the reader', async () => {
      prisma.libraryReservation.findUnique.mockResolvedValue(reservation() as never);
      const { service, notifications } = build(prisma);
      await service.cancel('r1', { userId: 'staff', ownStudentId: null });
      expect(notifications.send).toHaveBeenCalledWith(expect.objectContaining({ category: 'library_circulation.reservation', targetId: 'u1' }));
    });

    it('refuses to cancel a reservation that is already closed', async () => {
      prisma.libraryReservation.findUnique.mockResolvedValue(reservation({ status: 'fulfilled' }) as never);
      const { service } = build(prisma);
      await expect(service.cancel('r1', { userId: 'staff', ownStudentId: null })).rejects.toMatchObject({ response: { code: 'not_open' } });
    });
  });

  describe('what a reader sees (listMine)', () => {
    it("gives each waiting reader their place and how many are ahead; only the first needs a date", async () => {
      // two readers wait for one book; copy c1 is out, due 2099-02-01
      const mine = reservation({ id: 'mine', studentId: 's1', createdAt: new Date('2026-11-02T10:00:00Z') });
      const ahead = reservation({ id: 'ahead', studentId: 's9', createdAt: new Date('2026-11-01T10:00:00Z') });
      prisma.libraryReservation.findMany.mockImplementation((async (args: { where: Record<string, unknown>; select?: unknown }) => {
        if (args.where.id) return [mine];
        if (args.where.status === 'waiting') return [ahead, mine].map((r) => ({ id: r.id, status: r.status, createdAt: r.createdAt, bookId: r.bookId }));
        if (args.where.studentId) return args.select && 'bookId' in (args.select as object) ? [{ bookId: 'book-1' }] : [{ id: 'mine', status: 'waiting' }];
        return [];
      }) as never);
      prisma.libraryCatalogBookCopy.findMany.mockResolvedValue([{ id: 'c1', bookId: 'book-1', qrCode: 'R-1' }] as never);
      prisma.libraryBorrowing.findMany.mockResolvedValue([{ bookCopyId: 'c1', dueAt: new Date('2099-02-01T00:00:00Z') }] as never);
      const { service } = build(prisma);

      const [view] = await service.listMine('u1');

      expect(view).toMatchObject({ id: 'mine', position: 2, peopleAhead: 1 });
      // the second reader waits for the second-earliest copy; only one copy is out, so no date can be promised
      expect(view.expectedReturn).toBeNull();
    });
  });

  describe('CirculationService uses the queue', () => {
    function circulation(reservations: Record<string, jest.Mock>) {
      const policy = { getLoanPolicy: fn(async () => ({ maxBooksPerStudent: 5, loanPeriodDays: 14, finePerDay: 1 })) };
      const service = new CirculationService(policy as never, { send: fn() } as never, reservations as never);
      const cprisma = createPrisma();
      cprisma.libraryStudent.findUnique.mockResolvedValue({ id: 's1', userId: 'u1' } as never);
      cprisma.libraryCatalogBookCopy.findUnique.mockResolvedValue({ id: 'c1', bookId: 'book-1', status: 'reserved' } as never);
      cprisma.libraryBorrowing.create.mockImplementation((async ({ data }: { data: Record<string, unknown> }) => ({ id: 'b1', ...data })) as never);
      (service as unknown as { prisma: MockPrisma }).prisma = cprisma;
      return { service, cprisma };
    }

    it("borrowing a copy held for someone else is refused and nothing is written", async () => {
      const { service, cprisma } = circulation({ prepareBorrow: fn(async () => { throw new ConflictException('held'); }) });
      await expect(service.borrow('s1', 'c1', 'staff')).rejects.toBeInstanceOf(ConflictException);
      expect(cprisma.libraryBorrowing.create).not.toHaveBeenCalled();
    });

    it('the holder can borrow their held copy, which marks the reservation fulfilled in the same transaction', async () => {
      const reservations = { prepareBorrow: fn(async () => ({ reservationId: 'res-1', copyStatus: 'reserved', releaseCopyId: null })), fulfilInTransaction: fn(), afterBorrow: fn() };
      const { service, cprisma } = circulation(reservations);
      await service.borrow('s1', 'c1', 'staff');
      expect(cprisma.libraryCatalogBookCopy.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { status: 'borrowed' } });
      expect(reservations.fulfilInTransaction).toHaveBeenCalledWith(expect.anything(), 'res-1', 'b1', 'staff');
    });

    it('a reserved copy with no matching reservation is still refused', async () => {
      const { service } = circulation({ prepareBorrow: fn(async () => ({ reservationId: null, copyStatus: 'reserved', releaseCopyId: null })) });
      await expect(service.borrow('s1', 'c1', 'staff')).rejects.toBeInstanceOf(ConflictException);
    });

    it('a returned copy goes to the queue; a damaged one does not', async () => {
      const reservations = { afterReturn: fn() };
      const { service, cprisma } = circulation(reservations);
      cprisma.libraryBorrowing.findUnique.mockResolvedValue({ id: 'b1', bookCopyId: 'c1', studentId: 's1', status: 'active', dueAt: new Date() } as never);
      cprisma.libraryBorrowing.update.mockResolvedValue({ id: 'b1' } as never);
      await service.returnBorrowing('b1', 'staff');
      expect(reservations.afterReturn).toHaveBeenCalledWith('c1');
      reservations.afterReturn.mockClear();
      await service.returnBorrowing('b1', 'staff', 'damaged');
      expect(reservations.afterReturn).not.toHaveBeenCalled();
    });

    it('a failure in the queue never fails the return itself', async () => {
      const { service, cprisma } = circulation({ afterReturn: fn(async () => { throw new Error('boom'); }) });
      cprisma.libraryBorrowing.findUnique.mockResolvedValue({ id: 'b1', bookCopyId: 'c1', studentId: 's1', status: 'active', dueAt: new Date() } as never);
      cprisma.libraryBorrowing.update.mockResolvedValue({ id: 'b1' } as never);
      await expect(service.returnBorrowing('b1', 'staff')).resolves.toBeDefined();
    });
  });
});
