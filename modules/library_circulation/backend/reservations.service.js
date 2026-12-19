"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var ReservationsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReservationsService = void 0;
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
const notifications_sender_1 = require("./notifications-sender");
const reservation_rules_1 = require("./reservation-rules");
const settings_service_1 = require("./settings.service");
const students_service_1 = require("./students.service");
const OPEN_STATUSES = ['waiting', 'ready'];
const ACTIVE_BORROWING_STATUSES = ['active', 'overdue'];
const refusal = (message, code) => new common_1.ConflictException({ statusCode: 409, error: 'Conflict', message, code });
const day = (date) => date.toISOString().slice(0, 10);
/**
 * Book reservations (LIBRARY_CIRCULATION-D60): a first-come-first-served queue per BOOK. When a copy comes back and readers are
 * waiting, the copy is set aside (catalog copy status `reserved`) for the first waiting reader for `holdDays` days; only
 * that reader can borrow it. There is no scheduler on this platform (D4), so holds are expired lazily: every read of a
 * queue, every borrow and every return first expires the holds that have run out and passes the freed copies on.
 *
 * Own dedicated `PrismaClient` (D57 pattern), without the catalog's staff-only internal notes (LIBRARY_CATALOG-D35).
 */
let ReservationsService = ReservationsService_1 = class ReservationsService {
    settings;
    students;
    notifications;
    logger = new common_1.Logger(ReservationsService_1.name);
    prisma = new client_1.PrismaClient({ omit: { libraryCatalogBook: { internalNote: true }, libraryCatalogBookCopy: { internalNote: true } } });
    constructor(settings, students, notifications) {
        this.settings = settings;
        this.students = students;
        this.notifications = notifications;
    }
    async onModuleInit() {
        await this.prisma.$connect();
        this.logger.log('library_circulation (reservations) Prisma client connected');
    }
    async onModuleDestroy() {
        await this.prisma.$disconnect();
    }
    // --- who is asking -----------------------------------------------------------------------------
    /** The reader profile of a logged-in user (created on first use for a user who just got the reader role). */
    async studentForUser(userId) {
        let student = await this.prisma.libraryStudent.findUnique({ where: { userId } });
        if (!student) {
            await this.students.syncReaderProfiles();
            student = await this.prisma.libraryStudent.findUnique({ where: { userId } });
        }
        if (!student)
            throw new common_1.NotFoundException('This account is not registered as a reader of the library');
        return student;
    }
    async assertIsReader(userId) {
        const count = await this.prisma.userRole.count({ where: { userId, role: { code: 'reader' } } });
        if (count === 0)
            throw refusal('This account no longer has the reader role and cannot reserve books.', 'not_a_reader');
    }
    // --- the queue engine -----------------------------------------------------------------------------
    /**
     * Expires the ready reservations whose hold has run out (for one book, or all) and puts each freed copy back on the
     * shelf — or straight into the hands of the next waiting reader. Safe to call any time, any number of times.
     */
    async releaseExpired(bookId) {
        const now = new Date();
        const expired = await this.prisma.libraryReservation.findMany({
            where: { status: 'ready', holdExpiresAt: { lte: now }, ...(bookId ? { bookId } : {}) },
        });
        const touchedBooks = new Set();
        for (const reservation of expired) {
            const closed = await this.prisma.libraryReservation.updateMany({
                where: { id: reservation.id, status: 'ready' },
                data: { status: 'expired', closedAt: now },
            });
            if (closed.count === 0)
                continue; // someone else (a borrow, a cancel) got there first
            if (reservation.copyId) {
                await this.prisma.libraryCatalogBookCopy.updateMany({ where: { id: reservation.copyId, status: 'reserved' }, data: { status: 'available' } });
            }
            touchedBooks.add(reservation.bookId);
            await this.notifyReader(reservation.studentId, 'library_circulation.reservation', 'انتهاء مهلة الحجز', async () => `انتهت مهلة حجز الكتاب "${await this.titleOf(reservation.bookId)}".`);
        }
        for (const id of touchedBooks)
            await this.allocate(id);
    }
    /**
     * Sets every free copy of the book aside for the first waiting readers, one copy per reader, in queue order. A copy is
     * claimed with a conditional update (available -> reserved), so two returns at the same moment can never hand one copy to
     * two readers.
     */
    async allocate(bookId) {
        const policy = await this.settings.getReservationPolicy();
        const freeCopies = await this.prisma.libraryCatalogBookCopy.findMany({ where: { bookId, status: 'available' }, orderBy: { qrCode: 'asc' }, select: { id: true, qrCode: true } });
        for (const copy of freeCopies) {
            const next = await this.prisma.libraryReservation.findFirst({ where: { bookId, status: 'waiting' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
            if (!next)
                return;
            const claimed = await this.prisma.libraryCatalogBookCopy.updateMany({ where: { id: copy.id, status: 'available' }, data: { status: 'reserved' } });
            if (claimed.count === 0)
                continue;
            const readyAt = new Date();
            const holdExpiresAt = (0, reservation_rules_1.holdExpiry)(readyAt, policy.holdDays);
            const made = await this.prisma.libraryReservation.updateMany({
                where: { id: next.id, status: 'waiting' },
                data: { status: 'ready', copyId: copy.id, readyAt, holdExpiresAt },
            });
            if (made.count === 0) {
                await this.prisma.libraryCatalogBookCopy.updateMany({ where: { id: copy.id, status: 'reserved' }, data: { status: 'available' } });
                continue;
            }
            await this.notifyReader(next.studentId, 'library_circulation.reservation', 'الكتاب المحجوز جاهز', async () => `الكتاب "${await this.titleOf(bookId)}" جاهز لك. احتفظنا به حتى ${day(holdExpiresAt)}، يرجى الحضور لاستلامه.`);
        }
    }
    /**
     * Called by `CirculationService.borrow` before it checks the copy. Frees expired holds first, then decides whether this
     * reader may take this copy: a copy held for another reader is refused (with who/until when); a copy held for THIS
     * reader, or a free copy while this reader is waiting for the book, returns the reservation to mark fulfilled.
     */
    async prepareBorrow(bookId, copyId, studentId) {
        await this.releaseExpired(bookId);
        await this.allocate(bookId);
        const copy = await this.prisma.libraryCatalogBookCopy.findUnique({ where: { id: copyId }, select: { status: true } });
        const status = copy?.status ?? 'unknown';
        if (status === 'reserved') {
            const hold = await this.prisma.libraryReservation.findFirst({ where: { copyId, status: 'ready' } });
            if (hold && hold.studentId === studentId)
                return { reservationId: hold.id, copyStatus: status, releaseCopyId: null };
            const until = hold?.holdExpiresAt ? ` until ${day(hold.holdExpiresAt)}` : '';
            throw refusal(`This copy is being held for another reader${until}. Ask the librarian to release the hold first.`, 'held_for_another_reader');
        }
        if (status === 'available') {
            // The reader takes a free copy while they are in the queue (or hold another copy): that reservation is used up.
            const own = await this.prisma.libraryReservation.findFirst({ where: { bookId, studentId, status: { in: ['waiting', 'ready'] } } });
            if (own)
                return { reservationId: own.id, copyStatus: status, releaseCopyId: own.status === 'ready' ? own.copyId : null };
        }
        return { reservationId: null, copyStatus: status, releaseCopyId: null };
    }
    /** After a copy came back on the shelf: expire stale holds and hand free copies to the waiting readers. */
    async afterReturn(copyId) {
        const copy = await this.prisma.libraryCatalogBookCopy.findUnique({ where: { id: copyId }, select: { bookId: true } });
        if (!copy)
            return;
        await this.releaseExpired(copy.bookId);
        await this.allocate(copy.bookId);
    }
    /** After a borrow that used up a reservation: a copy that had been held for the same reader goes back on the shelf. */
    async afterBorrow(bookId, releaseCopyId) {
        if (releaseCopyId) {
            await this.prisma.libraryCatalogBookCopy.updateMany({ where: { id: releaseCopyId, status: 'reserved' }, data: { status: 'available' } });
        }
        await this.allocate(bookId);
    }
    /** Marks a reservation fulfilled in the borrow transaction. */
    async fulfilInTransaction(tx, reservationId, borrowingId, by) {
        await tx.libraryReservation.updateMany({
            where: { id: reservationId, status: { in: ['waiting', 'ready'] } },
            data: { status: 'fulfilled', borrowingId, closedAt: new Date(), closedBy: by },
        });
    }
    /** What a staff member sees on a scanned, held copy. */
    async holdOfCopy(copyId) {
        const hold = await this.prisma.libraryReservation.findFirst({ where: { copyId, status: 'ready' } });
        if (!hold)
            return null;
        const names = await this.readerNames([hold.studentId]);
        const info = names.get(hold.studentId);
        return { readerName: info?.name ?? null, readerCode: info?.code ?? '', holdExpiresAt: hold.holdExpiresAt };
    }
    // --- creating and cancelling ------------------------------------------------------------------------
    /** Reserve `bookId` for a reader. Used for a reader's own reservation and by staff on a reader's behalf. */
    async create(bookId, studentId, createdBy) {
        const [book, student] = await Promise.all([
            this.prisma.libraryCatalogBook.findUnique({ where: { id: bookId }, select: { id: true } }),
            this.prisma.libraryStudent.findUnique({ where: { id: studentId } }),
        ]);
        if (!book)
            throw new common_1.NotFoundException('Book not found');
        if (!student)
            throw new common_1.NotFoundException('Reader not found');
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
        const block = (0, reservation_rules_1.reserveBlockReason)({ totalCopies, availableCopies, hasOpenForBook: openForBook > 0, openReservations: openTotal, maxPerReader: policy.maxPerReader });
        if (block)
            throw refusal(this.blockMessage(block, policy.maxPerReader), block);
        let created;
        try {
            created = await this.prisma.libraryReservation.create({ data: { bookId, studentId, createdBy, status: 'waiting' } });
        }
        catch (error) {
            // The unique index on one open reservation per reader and book: a double click or two devices at once.
            if (error.code === 'P2002')
                throw refusal(this.blockMessage('already_reserved', policy.maxPerReader), 'already_reserved');
            throw error;
        }
        await this.allocate(bookId); // a copy may have come back while this was being created
        return (await this.viewsOf([created.id], { withReaders: false }))[0];
    }
    blockMessage(block, max) {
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
    async cancel(reservationId, actor) {
        const reservation = await this.prisma.libraryReservation.findUnique({ where: { id: reservationId } });
        if (!reservation)
            throw new common_1.NotFoundException('Reservation not found');
        const byStaff = actor.ownStudentId === null || actor.ownStudentId !== reservation.studentId;
        // A reader may only cancel their own; the route's permission already limited who may act for others.
        if (actor.ownStudentId !== null && actor.ownStudentId !== reservation.studentId)
            throw new common_1.NotFoundException('Reservation not found');
        if (!OPEN_STATUSES.includes(reservation.status))
            throw refusal(`This reservation is already ${reservation.status}.`, 'not_open');
        const closed = await this.prisma.libraryReservation.updateMany({
            where: { id: reservationId, status: { in: OPEN_STATUSES } },
            data: { status: 'cancelled', closedAt: new Date(), closedBy: actor.userId },
        });
        if (closed.count === 0)
            throw refusal('This reservation changed while you were looking at it. Reload and try again.', 'not_open');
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
    async listMine(userId) {
        const student = await this.studentForUser(userId);
        const open = await this.prisma.libraryReservation.findMany({ where: { studentId: student.id, status: { in: OPEN_STATUSES } }, select: { bookId: true } });
        for (const bookId of new Set(open.map((o) => o.bookId)))
            await this.releaseExpired(bookId);
        const rows = await this.prisma.libraryReservation.findMany({ where: { studentId: student.id }, orderBy: { createdAt: 'desc' }, take: 60, select: { id: true, status: true } });
        const ordered = [...rows.filter((r) => OPEN_STATUSES.includes(r.status)), ...rows.filter((r) => !OPEN_STATUSES.includes(r.status))];
        return this.viewsOf(ordered.map((r) => r.id), { withReaders: false });
    }
    /** What a reader sees about one book: copies, queue length, whether they may reserve, and their own reservation. */
    async bookStatusForUser(bookId, userId) {
        const student = await this.studentForUser(userId);
        const book = await this.prisma.libraryCatalogBook.findUnique({ where: { id: bookId }, select: { id: true } });
        if (!book)
            throw new common_1.NotFoundException('Book not found');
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
        const blockReason = (0, reservation_rules_1.reserveBlockReason)({ totalCopies, availableCopies, hasOpenForBook: Boolean(mine), openReservations: openTotal, maxPerReader: policy.maxPerReader });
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
    async listAll(filter) {
        await this.releaseExpired();
        const status = filter.status ?? 'open';
        const where = status === 'open' ? { status: { in: OPEN_STATUSES } } : status === 'all' ? {} : { status };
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
    async queueForBook(bookId) {
        await this.releaseExpired(bookId);
        await this.allocate(bookId);
        const rows = await this.prisma.libraryReservation.findMany({ where: { bookId, status: { in: OPEN_STATUSES } }, select: { id: true } });
        const views = await this.viewsOf(rows.map((r) => r.id), { withReaders: true });
        const rank = (v) => (v.status === 'ready' ? 0 : 1);
        return views.sort((a, b) => rank(a) - rank(b) || (a.position ?? 0) - (b.position ?? 0));
    }
    // --- building the views ------------------------------------------------------------------------------------
    async readerNames(studentIds) {
        const result = new Map();
        if (studentIds.length === 0)
            return result;
        const students = await this.prisma.libraryStudent.findMany({ where: { id: { in: [...new Set(studentIds)] } }, select: { id: true, code: true, userId: true } });
        const users = await this.prisma.user.findMany({ where: { id: { in: students.map((s) => s.userId) } }, select: { id: true, name: true } });
        const nameOf = new Map(users.map((u) => [u.id, u.name]));
        for (const s of students)
            result.set(s.id, { name: nameOf.get(s.userId) ?? null, code: s.code });
        return result;
    }
    async titleOf(bookId) {
        const book = await this.prisma.libraryCatalogBook.findUnique({ where: { id: bookId }, select: { title: true } });
        return book?.title ?? '';
    }
    /** Turns reservation rows into views: title, place in the queue, expected return date, held copy. */
    async viewsOf(ids, opts) {
        if (ids.length === 0)
            return [];
        const rows = await this.prisma.libraryReservation.findMany({ where: { id: { in: ids } } });
        const bookIds = [...new Set(rows.map((r) => r.bookId))];
        const now = new Date();
        const [books, queues, copies, readers] = await Promise.all([
            this.prisma.libraryCatalogBook.findMany({ where: { id: { in: bookIds } }, select: { id: true, title: true, author: true } }),
            this.prisma.libraryReservation.findMany({ where: { bookId: { in: bookIds }, status: 'waiting' }, select: { id: true, status: true, createdAt: true, bookId: true } }),
            this.prisma.libraryCatalogBookCopy.findMany({ where: { bookId: { in: bookIds } }, select: { id: true, bookId: true, qrCode: true } }),
            opts.withReaders ? this.readerNames(rows.map((r) => r.studentId)) : Promise.resolve(new Map()),
        ]);
        const bookOf = new Map(books.map((b) => [b.id, b]));
        const copyBook = new Map(copies.map((c) => [c.id, c.bookId]));
        const copyCode = new Map(copies.map((c) => [c.id, c.qrCode]));
        const out = await this.prisma.libraryBorrowing.findMany({
            where: { bookCopyId: { in: copies.map((c) => c.id) }, status: { in: ACTIVE_BORROWING_STATUSES } },
            select: { bookCopyId: true, dueAt: true },
        });
        const dueByBook = new Map();
        for (const b of out) {
            const bookId = copyBook.get(b.bookCopyId);
            if (bookId)
                dueByBook.set(bookId, [...(dueByBook.get(bookId) ?? []), b.dueAt]);
        }
        return rows.map((r) => {
            const status = r.status;
            const queue = queues.filter((q) => q.bookId === r.bookId).map((q) => ({ id: q.id, status: q.status, createdAt: q.createdAt }));
            const position = status === 'waiting' ? (0, reservation_rules_1.queuePosition)(queue, r.id) : null;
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
                expectedReturn: position === null ? null : (0, reservation_rules_1.expectedReturn)(position, dueByBook.get(r.bookId) ?? [], now),
                copyCode: r.copyId ? copyCode.get(r.copyId) ?? null : null,
                holdExpiresAt: status === 'ready' ? r.holdExpiresAt : null,
                closedAt: r.closedAt,
                ...(opts.withReaders ? { readerName: reader?.name ?? null, readerCode: reader?.code ?? '', studentId: r.studentId } : {}),
            };
        });
    }
    /** Never lets a notification failure fail the reservation action itself. */
    async notifyReader(studentId, category, title, body) {
        try {
            const student = await this.prisma.libraryStudent.findUnique({ where: { id: studentId }, select: { userId: true } });
            if (!student)
                return;
            await this.notifications.send({ category, title, bodyMarkdown: await body(), targetType: 'user', targetId: student.userId, sentBy: null });
        }
        catch (error) {
            this.logger.error(`Failed to notify reader ${studentId} ("${category}") — the reservation action itself succeeded.`, error);
        }
    }
};
exports.ReservationsService = ReservationsService;
exports.ReservationsService = ReservationsService = ReservationsService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(2, (0, common_1.Inject)(notifications_sender_1.NOTIFICATIONS_SENDER)),
    __metadata("design:paramtypes", [settings_service_1.SettingsService,
        students_service_1.StudentsService, Object])
], ReservationsService);
