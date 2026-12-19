import { ConflictException, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { NOTIFICATIONS_SENDER, NotificationsSender } from './notifications-sender';
import {
  expectedReturn,
  holdExpiry,
  queuePosition,
  reserveBlockReason,
  type ReservationStatus,
  type ReserveBlock,
} from './reservation-rules';
import { SettingsService } from './settings.service';
import { StudentsService } from './students.service';

const OPEN_STATUSES: ReservationStatus[] = ['waiting', 'ready'];
const ACTIVE_BORROWING_STATUSES = ['active', 'overdue'];

export interface ReservationView {
  id: string;
  bookId: string;
  title: string;
  author: string | null;
  status: ReservationStatus;
  createdAt: Date;
  /** Place in the queue (1 = next); null unless the reservation is waiting. */
  position: number | null;
  /** How many readers are waiting ahead (position - 1); null unless waiting. */
  peopleAhead: number | null;
  /** When to expect a copy back for this reader's place, if that can be said. */
  expectedReturn: { date: Date; overdue: boolean } | null;
  /** For a ready reservation: the copy set aside and until when. */
  copyCode: string | null;
  holdExpiresAt: Date | null;
  closedAt: Date | null;
  readerName?: string | null;
  readerCode?: string;
  studentId?: string;
}

export interface BookReservationStatus {
  bookId: string;
  totalCopies: number;
  availableCopies: number;
  waitingCount: number;
  canReserve: boolean;
  blockReason: ReserveBlock | null;
  mine: ReservationView | null;
  policy: { holdDays: number; maxPerReader: number };
}

const refusal = (message: string, code: string) => new ConflictException({ statusCode: 409, error: 'Conflict', message, code });
const day = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Book reservations (LIBRARY_CIRCULATION-D60): a first-come-first-served queue per BOOK. When a copy comes back and readers are
 * waiting, the copy is set aside (catalog copy status `reserved`) for the first waiting reader for `holdDays` days; only
 * that reader can borrow it. There is no scheduler on this platform (D4), so holds are expired lazily: every read of a
 * queue, every borrow and every return first expires the holds that have run out and passes the freed copies on.
 *
 * Own dedicated `PrismaClient` (D57 pattern), without the catalog's staff-only internal notes (LIBRARY_CATALOG-D35).
 */
@Injectable()
export class ReservationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReservationsService.name);
  private readonly prisma = new PrismaClient({ omit: { libraryCatalogBook: { internalNote: true }, libraryCatalogBookCopy: { internalNote: true } } });

  constructor(
    private readonly settings: SettingsService,
    private readonly students: StudentsService,
    @Inject(NOTIFICATIONS_SENDER) private readonly notifications: NotificationsSender,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.prisma.$connect();
    this.logger.log('library_circulation (reservations) Prisma client connected');
  }

  async onModuleDestroy(): Promise<void> {
    await this.prisma.$disconnect();
  }

  // --- who is asking -----------------------------------------------------------------------------

  /** The reader profile of a logged-in user (created on first use for a user who just got the reader role). */
  async studentForUser(userId: string) {
    let student = await this.prisma.libraryStudent.findUnique({ where: { userId } });
    if (!student) {
      await this.students.syncReaderProfiles();
      student = await this.prisma.libraryStudent.findUnique({ where: { userId } });
    }
    if (!student) throw new NotFoundException('This account is not registered as a reader of the library');
    return student;
  }

  private async assertIsReader(userId: string): Promise<void> {
    const count = await this.prisma.userRole.count({ where: { userId, role: { code: 'reader' } } });
    if (count === 0) throw refusal('This account no longer has the reader role and cannot reserve books.', 'not_a_reader');
  }

  // --- the queue engine -----------------------------------------------------------------------------

  /**
   * Expires the ready reservations whose hold has run out (for one book, or all) and puts each freed copy back on the
   * shelf — or straight into the hands of the next waiting reader. Safe to call any time, any number of times.
   */
  async releaseExpired(bookId?: string): Promise<void> {
    const now = new Date();
    const expired = await this.prisma.libraryReservation.findMany({
      where: { status: 'ready', holdExpiresAt: { lte: now }, ...(bookId ? { bookId } : {}) },
    });
    const touchedBooks = new Set<string>();
    for (const reservation of expired) {
      const closed = await this.prisma.libraryReservation.updateMany({
        where: { id: reservation.id, status: 'ready' },
        data: { status: 'expired', closedAt: now },
      });
      if (closed.count === 0) continue; // someone else (a borrow, a cancel) got there first
      if (reservation.copyId) {
        await this.prisma.libraryCatalogBookCopy.updateMany({ where: { id: reservation.copyId, status: 'reserved' }, data: { status: 'available' } });
      }
      touchedBooks.add(reservation.bookId);
      await this.notifyReader(reservation.studentId, 'library_circulation.reservation', 'انتهاء مهلة الحجز', async () => `انتهت مهلة حجز الكتاب "${await this.titleOf(reservation.bookId)}".`);
    }
    for (const id of touchedBooks) await this.allocate(id);
  }

  /**
   * Sets every free copy of the book aside for the first waiting readers, one copy per reader, in queue order. A copy is
   * claimed with a conditional update (available -> reserved), so two returns at the same moment can never hand one copy to
   * two readers.
   */
  async allocate(bookId: string): Promise<void> {
    const policy = await this.settings.getReservationPolicy();
    const freeCopies = await this.prisma.libraryCatalogBookCopy.findMany({ where: { bookId, status: 'available' }, orderBy: { qrCode: 'asc' }, select: { id: true, qrCode: true } });
    for (const copy of freeCopies) {
      const next = await this.prisma.libraryReservation.findFirst({ where: { bookId, status: 'waiting' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
      if (!next) return;
      const claimed = await this.prisma.libraryCatalogBookCopy.updateMany({ where: { id: copy.id, status: 'available' }, data: { status: 'reserved' } });
      if (claimed.count === 0) continue;
      const readyAt = new Date();
      const holdExpiresAt = holdExpiry(readyAt, policy.holdDays);
      const made = await this.prisma.libraryReservation.updateMany({
        where: { id: next.id, status: 'waiting' },
        data: { status: 'ready', copyId: copy.id, readyAt, holdExpiresAt },
      });
      if (made.count === 0) {
        await this.prisma.libraryCatalogBookCopy.updateMany({ where: { id: copy.id, status: 'reserved' }, data: { status: 'available' } });
        continue;
      }
      await this.notifyReader(next.studentId, 'library_circulation.reservation', 'الكتاب المحجوز جاهز', async () =>
        `الكتاب "${await this.titleOf(bookId)}" جاهز لك. احتفظنا به حتى ${day(holdExpiresAt)}، يرجى الحضور لاستلامه.`);
    }
  }

  /**
   * Called by `CirculationService.borrow` before it checks the copy. Frees expired holds first, then decides whether this
   * reader may take this copy: a copy held for another reader is refused (with who/until when); a copy held for THIS
   * reader, or a free copy while this reader is waiting for the book, returns the reservation to mark fulfilled.
   */
  async prepareBorrow(bookId: string, copyId: string, studentId: string): Promise<{ reservationId: string | null; copyStatus: string; releaseCopyId: string | null }> {
    await this.releaseExpired(bookId);
    await this.allocate(bookId);
    const copy = await this.prisma.libraryCatalogBookCopy.findUnique({ where: { id: copyId }, select: { status: true } });
    const status = copy?.status ?? 'unknown';
    if (status === 'reserved') {
      const hold = await this.prisma.libraryReservation.findFirst({ where: { copyId, status: 'ready' } });
      if (hold && hold.studentId === studentId) return { reservationId: hold.id, copyStatus: status, releaseCopyId: null };
      const until = hold?.holdExpiresAt ? ` until ${day(hold.holdExpiresAt)}` : '';
      throw refusal(`This copy is being held for another reader${until}. Ask the librarian to release the hold first.`, 'held_for_another_reader');
    }
    if (status === 'available') {
      // The reader takes a free copy while they are in the queue (or hold another copy): that reservation is used up.
      const own = await this.prisma.libraryReservation.findFirst({ where: { bookId, studentId, status: { in: ['waiting', 'ready'] } } });
      if (own) return { reservationId: own.id, copyStatus: status, releaseCopyId: own.status === 'ready' ? own.copyId : null };
    }
    return { reservationId: null, copyStatus: status, releaseCopyId: null };
  }

  /** After a copy came back on the shelf: expire stale holds and hand free copies to the waiting readers. */
  async afterReturn(copyId: string): Promise<void> {
    const copy = await this.prisma.libraryCatalogBookCopy.findUnique({ where: { id: copyId }, select: { bookId: true } });
    if (!copy) return;
    await this.releaseExpired(copy.bookId);
    await this.allocate(copy.bookId);
  }

  /** After a borrow that used up a reservation: a copy that had been held for the same reader goes back on the shelf. */
  async afterBorrow(bookId: string, releaseCopyId: string | null): Promise<void> {
    if (releaseCopyId) {
      await this.prisma.libraryCatalogBookCopy.updateMany({ where: { id: releaseCopyId, status: 'reserved' }, data: { status: 'available' } });
    }
    await this.allocate(bookId);
  }

  /** Marks a reservation fulfilled in the borrow transaction. */
  async fulfilInTransaction(tx: { libraryReservation: { updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): PromiseLike<unknown> } }, reservationId: string, borrowingId: string, by: string): Promise<void> {
    await tx.libraryReservation.updateMany({
      where: { id: reservationId, status: { in: ['waiting', 'ready'] } },
      data: { status: 'fulfilled', borrowingId, closedAt: new Date(), closedBy: by },
    });
  }

  /** What a staff member sees on a scanned, held copy. */
  async holdOfCopy(copyId: string): Promise<{ readerName: string | null; readerCode: string; holdExpiresAt: Date | null } | null> {
    const hold = await this.prisma.libraryReservation.findFirst({ where: { copyId, status: 'ready' } });
    if (!hold) return null;
    const names = await this.readerNames([hold.studentId]);
    const info = names.get(hold.studentId);
    return { readerName: info?.name ?? null, readerCode: info?.code ?? '', holdExpiresAt: hold.holdExpiresAt };
  }

  // --- creating and cancelling ------------------------------------------------------------------------

  /** Reserve `bookId` for a reader. Used for a reader's own reservation and by staff on a reader's behalf. */
  async create(bookId: string, studentId: string, createdBy: string): Promise<ReservationView> {
    const [book, student] = await Promise.all([
      this.prisma.libraryCatalogBook.findUnique({ where: { id: bookId }, select: { id: true } }),
      this.prisma.libraryStudent.findUnique({ where: { id: studentId } }),
    ]);
    if (!book) throw new NotFoundException('Book not found');
    if (!student) throw new NotFoundException('Reader not found');
    await this.assertIsReader(student.userId);

    await this.releaseExpired(bookId);
    await this.allocate(bookId);
    const policy = await this.settings.getReservationPolicy();
    const [totalCopies, availableCopies, openForBook, openTotal] = await Promise.all([
      this.prisma.libraryCatalogBookCopy.count({ where: { bookId } }),
      this.prisma.libraryCatalogBookCopy.count({ where: { bookId, status: 'available' } }),
      this.prisma.libraryReservation.count({ where: { bookId, studentId, status: { in: OPEN_STATUSES } } }),
      this.prisma.libraryReservation.count({ where: { studentId, status: { in: OPEN_STATUSES } } }),
    ]);
    const block = reserveBlockReason({ totalCopies, availableCopies, hasOpenForBook: openForBook > 0, openReservations: openTotal, maxPerReader: policy.maxPerReader });
    if (block) throw refusal(this.blockMessage(block, policy.maxPerReader), block);

    let created;
    try {
      created = await this.prisma.libraryReservation.create({ data: { bookId, studentId, createdBy, status: 'waiting' } });
    } catch (error) {
      // The unique index on one open reservation per reader and book: a double click or two devices at once.
      if ((error as { code?: string }).code === 'P2002') throw refusal(this.blockMessage('already_reserved', policy.maxPerReader), 'already_reserved');
      throw error;
    }
    await this.allocate(bookId); // a copy may have come back while this was being created
    return (await this.viewsOf([created.id], { withReaders: false }))[0];
  }

  private blockMessage(block: ReserveBlock, max: number): string {
    switch (block) {
      case 'no_copies':
        return 'The library has no copy of this book.';
      case 'available_now':
        return 'A copy of this book is on the shelf now — borrow it instead of reserving.';
      case 'already_reserved':
        return 'You already have an open reservation for this book.';
      case 'limit_reached':
        return `You can have at most ${max} open reservations at once.`;
    }
  }

  /** Cancels a waiting or ready reservation. A held copy goes back to the shelf, or to the next reader in the queue. */
  async cancel(reservationId: string, actor: { userId: string; ownStudentId: string | null }): Promise<ReservationView> {
    const reservation = await this.prisma.libraryReservation.findUnique({ where: { id: reservationId } });
    if (!reservation) throw new NotFoundException('Reservation not found');
    const byStaff = actor.ownStudentId === null || actor.ownStudentId !== reservation.studentId;
    // A reader may only cancel their own; the route's permission already limited who may act for others.
    if (actor.ownStudentId !== null && actor.ownStudentId !== reservation.studentId) throw new NotFoundException('Reservation not found');
    if (!OPEN_STATUSES.includes(reservation.status as ReservationStatus)) throw refusal(`This reservation is already ${reservation.status}.`, 'not_open');

    const closed = await this.prisma.libraryReservation.updateMany({
      where: { id: reservationId, status: { in: OPEN_STATUSES } },
      data: { status: 'cancelled', closedAt: new Date(), closedBy: actor.userId },
    });
    if (closed.count === 0) throw refusal('This reservation changed while you were looking at it. Reload and try again.', 'not_open');
    if (reservation.copyId) {
      await this.prisma.libraryCatalogBookCopy.updateMany({ where: { id: reservation.copyId, status: 'reserved' }, data: { status: 'available' } });
    }
    await this.allocate(reservation.bookId);
    if (byStaff) {
      await this.notifyReader(reservation.studentId, 'library_circulation.reservation', 'إلغاء الحجز', async () => `تم إلغاء حجز الكتاب "${await this.titleOf(reservation.bookId)}".`);
    }
    return (await this.viewsOf([reservationId], { withReaders: true }))[0];
  }

  // --- reading ---------------------------------------------------------------------------------------------

  /** A reader's own reservations: open ones first, then the most recent closed ones. */
  async listMine(userId: string): Promise<ReservationView[]> {
    const student = await this.studentForUser(userId);
    const open = await this.prisma.libraryReservation.findMany({ where: { studentId: student.id, status: { in: OPEN_STATUSES } }, select: { bookId: true } });
    for (const bookId of new Set(open.map((o) => o.bookId))) await this.releaseExpired(bookId);
    const rows = await this.prisma.libraryReservation.findMany({ where: { studentId: student.id }, orderBy: { createdAt: 'desc' }, take: 60, select: { id: true, status: true } });
    const ordered = [...rows.filter((r) => OPEN_STATUSES.includes(r.status as ReservationStatus)), ...rows.filter((r) => !OPEN_STATUSES.includes(r.status as ReservationStatus))];
    return this.viewsOf(ordered.map((r) => r.id), { withReaders: false });
  }

  /** What a reader sees about one book: copies, queue length, whether they may reserve, and their own reservation. */
  async bookStatusForUser(bookId: string, userId: string): Promise<BookReservationStatus> {
    const student = await this.studentForUser(userId);
    const book = await this.prisma.libraryCatalogBook.findUnique({ where: { id: bookId }, select: { id: true } });
    if (!book) throw new NotFoundException('Book not found');
    await this.releaseExpired(bookId);
    await this.allocate(bookId);
    const policy = await this.settings.getReservationPolicy();
    const [totalCopies, availableCopies, waitingCount, openTotal, mine] = await Promise.all([
      this.prisma.libraryCatalogBookCopy.count({ where: { bookId } }),
      this.prisma.libraryCatalogBookCopy.count({ where: { bookId, status: 'available' } }),
      this.prisma.libraryReservation.count({ where: { bookId, status: 'waiting' } }),
      this.prisma.libraryReservation.count({ where: { studentId: student.id, status: { in: OPEN_STATUSES } } }),
      this.prisma.libraryReservation.findFirst({ where: { bookId, studentId: student.id, status: { in: OPEN_STATUSES } } }),
    ]);
    const blockReason = reserveBlockReason({ totalCopies, availableCopies, hasOpenForBook: Boolean(mine), openReservations: openTotal, maxPerReader: policy.maxPerReader });
    return {
      bookId,
      totalCopies,
      availableCopies,
      waitingCount,
      canReserve: blockReason === null,
      blockReason,
      mine: mine ? (await this.viewsOf([mine.id], { withReaders: false }))[0] : null,
      policy,
    };
  }

  /** Staff: every reservation, filtered. `status`: `open` (default), `all`, or one status. */
  async listAll(filter: { status?: string; search?: string }): Promise<ReservationView[]> {
    await this.releaseExpired();
    const status = filter.status ?? 'open';
    const where: Record<string, unknown> = status === 'open' ? { status: { in: OPEN_STATUSES } } : status === 'all' ? {} : { status };
    const search = filter.search?.trim();
    if (search) {
      const [books, users] = await Promise.all([
        this.prisma.libraryCatalogBook.findMany({ where: { OR: [{ title: { contains: search, mode: 'insensitive' } }, { author: { contains: search, mode: 'insensitive' } }] }, select: { id: true }, take: 200 }),
        this.prisma.user.findMany({ where: { name: { contains: search, mode: 'insensitive' } }, select: { id: true }, take: 200 }),
      ]);
      const students = await this.prisma.libraryStudent.findMany({
        where: { OR: [{ code: { contains: search, mode: 'insensitive' } }, { userId: { in: users.map((u) => u.id) } }] },
        select: { id: true },
        take: 200,
      });
      where.OR = [{ bookId: { in: books.map((b) => b.id) } }, { studentId: { in: students.map((s) => s.id) } }];
    }
    const rows = await this.prisma.libraryReservation.findMany({ where, orderBy: [{ createdAt: 'desc' }], take: 500, select: { id: true } });
    return this.viewsOf(rows.map((r) => r.id), { withReaders: true });
  }

  /** Staff: the queue of one book, held readers first, then waiting readers in order. */
  async queueForBook(bookId: string): Promise<ReservationView[]> {
    await this.releaseExpired(bookId);
    await this.allocate(bookId);
    const rows = await this.prisma.libraryReservation.findMany({ where: { bookId, status: { in: OPEN_STATUSES } }, select: { id: true } });
    const views = await this.viewsOf(rows.map((r) => r.id), { withReaders: true });
    const rank = (v: ReservationView) => (v.status === 'ready' ? 0 : 1);
    return views.sort((a, b) => rank(a) - rank(b) || (a.position ?? 0) - (b.position ?? 0));
  }

  // --- building the views ------------------------------------------------------------------------------------

  private async readerNames(studentIds: string[]): Promise<Map<string, { name: string | null; code: string }>> {
    const result = new Map<string, { name: string | null; code: string }>();
    if (studentIds.length === 0) return result;
    const students = await this.prisma.libraryStudent.findMany({ where: { id: { in: [...new Set(studentIds)] } }, select: { id: true, code: true, userId: true } });
    const users = await this.prisma.user.findMany({ where: { id: { in: students.map((s) => s.userId) } }, select: { id: true, name: true } });
    const nameOf = new Map(users.map((u) => [u.id, u.name]));
    for (const s of students) result.set(s.id, { name: nameOf.get(s.userId) ?? null, code: s.code });
    return result;
  }

  private async titleOf(bookId: string): Promise<string> {
    const book = await this.prisma.libraryCatalogBook.findUnique({ where: { id: bookId }, select: { title: true } });
    return book?.title ?? '';
  }

  /** Turns reservation rows into views: title, place in the queue, expected return date, held copy. */
  private async viewsOf(ids: string[], opts: { withReaders: boolean }): Promise<ReservationView[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.libraryReservation.findMany({ where: { id: { in: ids } } });
    const bookIds = [...new Set(rows.map((r) => r.bookId))];
    const now = new Date();
    const [books, queues, copies, readers] = await Promise.all([
      this.prisma.libraryCatalogBook.findMany({ where: { id: { in: bookIds } }, select: { id: true, title: true, author: true } }),
      this.prisma.libraryReservation.findMany({ where: { bookId: { in: bookIds }, status: 'waiting' }, select: { id: true, status: true, createdAt: true, bookId: true } }),
      this.prisma.libraryCatalogBookCopy.findMany({ where: { bookId: { in: bookIds } }, select: { id: true, bookId: true, qrCode: true } }),
      opts.withReaders ? this.readerNames(rows.map((r) => r.studentId)) : Promise.resolve(new Map<string, { name: string | null; code: string }>()),
    ]);
    const bookOf = new Map(books.map((b) => [b.id, b]));
    const copyBook = new Map(copies.map((c) => [c.id, c.bookId]));
    const copyCode = new Map(copies.map((c) => [c.id, c.qrCode]));
    const out = await this.prisma.libraryBorrowing.findMany({
      where: { bookCopyId: { in: copies.map((c) => c.id) }, status: { in: ACTIVE_BORROWING_STATUSES } },
      select: { bookCopyId: true, dueAt: true },
    });
    const dueByBook = new Map<string, Date[]>();
    for (const b of out) {
      const bookId = copyBook.get(b.bookCopyId);
      if (bookId) dueByBook.set(bookId, [...(dueByBook.get(bookId) ?? []), b.dueAt]);
    }

    return rows.map((r) => {
      const status = r.status as ReservationStatus;
      const queue = queues.filter((q) => q.bookId === r.bookId).map((q) => ({ id: q.id, status: q.status as ReservationStatus, createdAt: q.createdAt }));
      const position = status === 'waiting' ? queuePosition(queue, r.id) : null;
      const reader = readers.get(r.studentId);
      return {
        id: r.id,
        bookId: r.bookId,
        title: bookOf.get(r.bookId)?.title ?? '',
        author: bookOf.get(r.bookId)?.author ?? null,
        status,
        createdAt: r.createdAt,
        position,
        peopleAhead: position === null ? null : position - 1,
        expectedReturn: position === null ? null : expectedReturn(position, dueByBook.get(r.bookId) ?? [], now),
        copyCode: r.copyId ? copyCode.get(r.copyId) ?? null : null,
        holdExpiresAt: status === 'ready' ? r.holdExpiresAt : null,
        closedAt: r.closedAt,
        ...(opts.withReaders ? { readerName: reader?.name ?? null, readerCode: reader?.code ?? '', studentId: r.studentId } : {}),
      };
    });
  }

  /** Never lets a notification failure fail the reservation action itself. */
  private async notifyReader(studentId: string, category: string, title: string, body: () => Promise<string>): Promise<void> {
    try {
      const student = await this.prisma.libraryStudent.findUnique({ where: { id: studentId }, select: { userId: true } });
      if (!student) return;
      await this.notifications.send({ category, title, bodyMarkdown: await body(), targetType: 'user', targetId: student.userId, sentBy: null });
    } catch (error) {
      this.logger.error(`Failed to notify reader ${studentId} ("${category}") — the reservation action itself succeeded.`, error);
    }
  }
}
