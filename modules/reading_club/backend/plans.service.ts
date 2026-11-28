import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { AddPlanBookDto } from './dto/add-plan-book.dto';
import { CreateReaderPlanDto } from './dto/create-reader-plan.dto';
import { PlanDemandQueryDto } from './dto/plan-queries.dto';
import { EpisodesService } from './episodes.service';
import {
  includesNewMasterItem,
  insertionIndex,
  isSameSet,
  itemsFromStart,
  reassignStartOnRemoval,
  upcomingItems,
} from './plan-rules';

type Tx = Prisma.TransactionClient;

const DEFAULT_LOOKAHEAD = 3;
const BOOK_PICKER_LIMIT = 20;

export interface PlanBookInfo {
  id: string;
  title: string;
  author: string | null;
  category: string | null;
  readingLevel: string | null;
  pageCount: number | null;
  totalCopies: number;
  availableCopies: number;
}

/**
 * Season reading plans (READING_CLUB-D37): a MASTER plan per group (an ordered list of recommended catalog books),
 * and one copy per reader that the librarian can start at any book and then change for that reader alone.
 *
 *  - Adding a book to the master plan copies it into every reader's plan that is after the reader's start book
 *    (see `plan-rules.ts`); removing one removes it from every reader of the group.
 *  - Changes made to ONE reader's plan (order, add, remove) never touch the master plan or other readers.
 *  - Reordering the master plan does not reorder readers' plans (only additions and removals propagate).
 *
 * Every master change runs in one transaction. Own dedicated `PrismaClient` (D57 pattern), without the catalog's
 * staff-only internal notes (LIBRARY_CATALOG-D35).
 */
@Injectable()
export class PlansService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PlansService.name);
  private readonly prisma = new PrismaClient({ omit: { libraryCatalogBook: { internalNote: true }, libraryCatalogBookCopy: { internalNote: true } } });

  constructor(private readonly episodes: EpisodesService) {}

  async onModuleInit(): Promise<void> {
    await this.prisma.$connect();
    this.logger.log('reading_club (plans) Prisma client connected');
  }

  async onModuleDestroy(): Promise<void> {
    await this.prisma.$disconnect();
  }

  // --- catalog helpers -------------------------------------------------------

  /** The catalog book picker: title/author search, a handful of results, only the fields a plan shows. */
  async searchBooks(search?: string): Promise<PlanBookInfo[]> {
    const text = search?.trim();
    const books = await this.prisma.libraryCatalogBook.findMany({
      where: text ? { OR: [{ title: { contains: text, mode: 'insensitive' } }, { author: { contains: text, mode: 'insensitive' } }] } : undefined,
      orderBy: { title: 'asc' },
      take: BOOK_PICKER_LIMIT,
      select: { id: true },
    });
    return [...(await this.bookInfo(books.map((b) => b.id))).values()];
  }

  /** Book details plus copy counts (total / on the shelf), for display and the demand view. */
  private async bookInfo(bookIds: string[]): Promise<Map<string, PlanBookInfo>> {
    const ids = [...new Set(bookIds)];
    const result = new Map<string, PlanBookInfo>();
    if (ids.length === 0) return result;
    const [books, copies] = await Promise.all([
      this.prisma.libraryCatalogBook.findMany({ where: { id: { in: ids } }, select: { id: true, title: true, author: true, category: true, readingLevel: true, pageCount: true } }),
      this.prisma.libraryCatalogBookCopy.findMany({ where: { bookId: { in: ids } }, select: { bookId: true, status: true } }),
    ]);
    for (const book of books) {
      const own = copies.filter((c) => c.bookId === book.id);
      result.set(book.id, {
        ...book,
        totalCopies: own.length,
        availableCopies: own.filter((c) => c.status === 'available').length,
      });
    }
    return result;
  }

  private async assertBookExists(bookId: string): Promise<void> {
    const book = await this.prisma.libraryCatalogBook.findUnique({ where: { id: bookId }, select: { id: true } });
    if (!book) throw new NotFoundException('Book not found');
  }

  // --- position helpers (positions are 1-based and kept dense) -------------------

  private clampPosition(position: number | undefined, count: number): number {
    if (position === undefined) return count + 1;
    return Math.min(Math.max(position, 1), count + 1);
  }

  private async renumberMaster(tx: Tx, groupId: string): Promise<void> {
    const rows = await tx.readingClubGroupPlanItem.findMany({ where: { groupId }, orderBy: { position: 'asc' }, select: { id: true, position: true } });
    for (const [index, row] of rows.entries()) {
      if (row.position !== index + 1) await tx.readingClubGroupPlanItem.update({ where: { id: row.id }, data: { position: index + 1 } });
    }
  }

  private async renumberReader(tx: Tx, planId: string): Promise<void> {
    const rows = await tx.readingClubReaderPlanItem.findMany({ where: { planId }, orderBy: { position: 'asc' }, select: { id: true, position: true } });
    for (const [index, row] of rows.entries()) {
      if (row.position !== index + 1) await tx.readingClubReaderPlanItem.update({ where: { id: row.id }, data: { position: index + 1 } });
    }
  }

  // --- the master plan of a group --------------------------------------------------

  private async getGroupOrThrow(groupId: string) {
    const group = await this.prisma.readingClubGroup.findUnique({ where: { id: groupId } });
    if (!group) throw new NotFoundException('Group not found');
    return group;
  }

  /** The group's master plan, in order, each book with how many readers currently hold it. */
  async listGroupPlan(groupId: string) {
    const group = await this.getGroupOrThrow(groupId);
    const episode = await this.episodes.getEpisodeOrThrow(group.episodeId);
    const items = await this.prisma.readingClubGroupPlanItem.findMany({ where: { groupId }, orderBy: { position: 'asc' } });
    const [books, holders, plans] = await Promise.all([
      this.bookInfo(items.map((i) => i.bookId)),
      items.length ? this.prisma.readingClubReaderPlanItem.groupBy({ by: ['masterItemId'], where: { masterItemId: { in: items.map((i) => i.id) } }, _count: { _all: true } }) : Promise.resolve([]),
      this.prisma.readingClubReaderPlan.count({ where: { groupId } }),
    ]);
    const holderCount = new Map(holders.map((h) => [h.masterItemId, h._count._all]));
    return {
      group: { id: group.id, name: group.name, episodeId: group.episodeId, episodeName: episode.name, isCurrentEpisode: episode.isCurrent },
      readerPlanCount: plans,
      items: items.map((item) => ({
        id: item.id,
        position: item.position,
        addedAt: item.addedAt,
        readerCount: holderCount.get(item.id) ?? 0,
        book: books.get(item.bookId) ?? null,
      })),
    };
  }

  /**
   * Adds a book to the group's plan (at `position`, default the end) and copies it into every reader's plan whose start
   * is before it. Returns the new item and how many readers received it.
   */
  async addToGroupPlan(groupId: string, dto: AddPlanBookDto, userId: string | null) {
    const group = await this.getGroupOrThrow(groupId);
    await this.episodes.assertEpisodeIsCurrent(group.episodeId);
    await this.assertBookExists(dto.bookId);

    return this.prisma.$transaction(async (tx) => {
      if (await tx.readingClubGroupPlanItem.findUnique({ where: { groupId_bookId: { groupId, bookId: dto.bookId } } })) {
        throw new ConflictException('This book is already in the group plan');
      }
      const existing = await tx.readingClubGroupPlanItem.findMany({ where: { groupId }, orderBy: { position: 'asc' }, select: { id: true } });
      const position = this.clampPosition(dto.position, existing.length);
      await tx.readingClubGroupPlanItem.updateMany({ where: { groupId, position: { gte: position } }, data: { position: { increment: 1 } } });
      const created = await tx.readingClubGroupPlanItem.create({ data: { groupId, bookId: dto.bookId, position, addedBy: userId } });

      const masterAfter = existing.map((e) => e.id);
      masterAfter.splice(position - 1, 0, created.id);
      const receivedBy = await this.copyToReaders(tx, group, created.id, dto.bookId, masterAfter, userId);
      return { item: created, addedToReaders: receivedBy };
    });
  }

  /** Copies a new master item into the plans it belongs in. Returns the number of readers that received it. */
  private async copyToReaders(tx: Tx, group: { id: string; episodeId: string }, itemId: string, bookId: string, masterAfter: string[], userId: string | null): Promise<number> {
    const plans = await tx.readingClubReaderPlan.findMany({ where: { groupId: group.id, episodeId: group.episodeId } });
    if (plans.length === 0) return 0;
    // Only readers still in this group get master changes (a reader moved to another group keeps an old, detached plan).
    const memberships = await tx.readingClubMembership.findMany({ where: { studentId: { in: plans.map((p) => p.studentId) }, groupId: group.id }, select: { studentId: true } });
    const inGroup = new Set(memberships.map((m) => m.studentId));
    let received = 0;
    for (const plan of plans) {
      if (!inGroup.has(plan.studentId)) continue;
      if (!includesNewMasterItem(masterAfter, itemId, { startItemId: plan.startItemId, fromBeginning: plan.fromBeginning })) continue;
      // A reader who already has this book (added for them alone) keeps their own entry.
      if (await tx.readingClubReaderPlanItem.findUnique({ where: { planId_bookId: { planId: plan.id, bookId } } })) continue;
      const readerItems = await tx.readingClubReaderPlanItem.findMany({ where: { planId: plan.id }, orderBy: { position: 'asc' }, select: { id: true, masterItemId: true } });
      const at = insertionIndex(masterAfter, itemId, readerItems);
      await tx.readingClubReaderPlanItem.updateMany({ where: { planId: plan.id, position: { gte: at + 1 } }, data: { position: { increment: 1 } } });
      await tx.readingClubReaderPlanItem.create({ data: { planId: plan.id, bookId, position: at + 1, masterItemId: itemId, addedBy: userId } });
      received += 1;
    }
    return received;
  }

  /** Puts the group's plan in a new order. Readers' own plans are not reordered. */
  async reorderGroupPlan(groupId: string, itemIds: string[]) {
    const group = await this.getGroupOrThrow(groupId);
    await this.episodes.assertEpisodeIsCurrent(group.episodeId);
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.readingClubGroupPlanItem.findMany({ where: { groupId }, select: { id: true } });
      if (!isSameSet(current.map((c) => c.id), itemIds)) throw new BadRequestException('itemIds must list every item of the group plan exactly once');
      for (const [index, id] of itemIds.entries()) await tx.readingClubGroupPlanItem.update({ where: { id }, data: { position: index + 1 } });
    });
    return this.listGroupPlan(groupId);
  }

  /** Removes a book from the group's plan and from every reader's plan that copied it. Books added for one reader alone stay. */
  async removeFromGroupPlan(groupId: string, itemId: string) {
    const group = await this.getGroupOrThrow(groupId);
    await this.episodes.assertEpisodeIsCurrent(group.episodeId);
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.readingClubGroupPlanItem.findUnique({ where: { id: itemId } });
      if (!item || item.groupId !== groupId) throw new NotFoundException('Plan item not found in this group');
      const masterBefore = (await tx.readingClubGroupPlanItem.findMany({ where: { groupId }, orderBy: { position: 'asc' }, select: { id: true } })).map((m) => m.id);

      // Readers who started at this book start at its neighbour instead, before the row disappears.
      const startedHere = await tx.readingClubReaderPlan.findMany({ where: { startItemId: itemId } });
      for (const plan of startedHere) {
        const next = reassignStartOnRemoval(masterBefore, itemId, { startItemId: plan.startItemId, fromBeginning: plan.fromBeginning });
        await tx.readingClubReaderPlan.update({ where: { id: plan.id }, data: { startItemId: next.startItemId, fromBeginning: next.fromBeginning } });
      }

      const copies = await tx.readingClubReaderPlanItem.findMany({ where: { masterItemId: itemId }, select: { planId: true } });
      await tx.readingClubGroupPlanItem.delete({ where: { id: itemId } }); // the database removes the readers' copies with it
      await this.renumberMaster(tx, groupId);
      for (const planId of new Set(copies.map((c) => c.planId))) await this.renumberReader(tx, planId);
      return { removedFromReaders: copies.length };
    });
  }

  // --- one reader's plan ---------------------------------------------------------------

  /** Days of the season a returned book counts as read: from the season's start. */
  private async readBookIds(studentId: string, bookIds: string[], since: Date): Promise<Set<string>> {
    const set = await this.readBooksByStudent([studentId], bookIds, since);
    return set.get(studentId) ?? new Set();
  }

  /** For each student, the planned books they returned during the season. */
  private async readBooksByStudent(studentIds: string[], bookIds: string[], since: Date): Promise<Map<string, Set<string>>> {
    const result = new Map<string, Set<string>>();
    if (studentIds.length === 0 || bookIds.length === 0) return result;
    const copies = await this.prisma.libraryCatalogBookCopy.findMany({ where: { bookId: { in: [...new Set(bookIds)] } }, select: { id: true, bookId: true } });
    const bookByCopy = new Map(copies.map((c) => [c.id, c.bookId]));
    if (bookByCopy.size === 0) return result;
    const borrowings = await this.prisma.libraryBorrowing.findMany({
      where: { studentId: { in: studentIds }, bookCopyId: { in: [...bookByCopy.keys()] }, status: 'returned', returnedAt: { gte: since } },
      select: { studentId: true, bookCopyId: true },
    });
    for (const b of borrowings) {
      const bookId = bookByCopy.get(b.bookCopyId);
      if (!bookId) continue;
      if (!result.has(b.studentId)) result.set(b.studentId, new Set());
      result.get(b.studentId)!.add(bookId);
    }
    return result;
  }

  /** The reader's plan for the current (or given) season; `plan: null` when none was made yet. */
  async getReaderPlan(studentId: string, episodeId?: string) {
    const membership = await this.prisma.readingClubMembership.findUnique({ where: { studentId } });
    const episode = episodeId ? await this.episodes.getEpisodeOrThrow(episodeId) : await this.episodes.findCurrentEpisodeOrNull();
    if (!episode) return { membership: null, episode: null, plan: null, groupPlanSize: 0, items: [] };

    const plan = await this.prisma.readingClubReaderPlan.findUnique({ where: { studentId_episodeId: { studentId, episodeId: episode.id } } });
    const groupId = membership?.groupId ?? null;
    const groupPlanSize = groupId && membership?.episodeId === episode.id ? await this.prisma.readingClubGroupPlanItem.count({ where: { groupId } }) : 0;
    const base = {
      membership: membership ? { groupId: membership.groupId, groupName: membership.groupName, episodeId: membership.episodeId } : null,
      episode: { id: episode.id, name: episode.name, isCurrent: episode.isCurrent },
      groupPlanSize,
    };
    if (!plan) return { ...base, plan: null, items: [] };

    const items = await this.prisma.readingClubReaderPlanItem.findMany({ where: { planId: plan.id }, orderBy: { position: 'asc' } });
    const [books, read, startBook] = await Promise.all([
      this.bookInfo(items.map((i) => i.bookId)),
      this.readBookIds(studentId, items.map((i) => i.bookId), episode.startsAt),
      plan.startItemId ? this.prisma.readingClubGroupPlanItem.findUnique({ where: { id: plan.startItemId } }) : Promise.resolve(null),
    ]);
    const startInfo = startBook ? (await this.bookInfo([startBook.bookId])).get(startBook.bookId) : undefined;
    const firstUnread = items.find((i) => !read.has(i.bookId));
    return {
      ...base,
      plan: {
        id: plan.id,
        groupId: plan.groupId,
        // The reader moved to another group after this plan was made: it no longer follows the group plan.
        detached: !membership || membership.groupId !== plan.groupId,
        fromBeginning: plan.fromBeginning,
        startBookTitle: startInfo?.title ?? null,
        createdAt: plan.createdAt,
      },
      items: items.map((item) => ({
        id: item.id,
        position: item.position,
        source: item.masterItemId ? ('group' as const) : ('reader' as const),
        read: read.has(item.bookId),
        isNext: firstUnread?.id === item.id,
        book: books.get(item.bookId) ?? null,
      })),
    };
  }

  private async getPlanOrThrow(studentId: string) {
    const current = await this.episodes.findCurrentEpisodeOrNull();
    if (!current) throw new NotFoundException('No current episode');
    const plan = await this.prisma.readingClubReaderPlan.findUnique({ where: { studentId_episodeId: { studentId, episodeId: current.id } } });
    if (!plan) throw new NotFoundException('This reader has no reading plan yet');
    return plan;
  }

  /** Copies the reader's group plan for them, starting at `startItemId` (default: the first book). */
  async createReaderPlan(studentId: string, dto: CreateReaderPlanDto, userId: string | null) {
    const membership = await this.prisma.readingClubMembership.findUnique({ where: { studentId } });
    if (!membership?.groupId) throw new ConflictException('Put the reader in a reading-club group first');
    await this.episodes.assertEpisodeIsCurrent(membership.episodeId);

    return this.prisma.$transaction(async (tx) => {
      if (await tx.readingClubReaderPlan.findUnique({ where: { studentId_episodeId: { studentId, episodeId: membership.episodeId } } })) {
        throw new ConflictException('This reader already has a reading plan');
      }
      const master = await tx.readingClubGroupPlanItem.findMany({ where: { groupId: membership.groupId! }, orderBy: { position: 'asc' } });
      const order = master.map((m) => m.id);
      if (dto.startItemId && !order.includes(dto.startItemId)) throw new BadRequestException('The start book is not in the group plan');
      const startItemId = dto.startItemId ?? order[0] ?? null;
      const fromBeginning = startItemId === null || startItemId === order[0];

      const plan = await tx.readingClubReaderPlan.create({
        data: { studentId, episodeId: membership.episodeId, groupId: membership.groupId!, startItemId, fromBeginning, createdBy: userId },
      });
      const wanted = new Set(itemsFromStart(order, startItemId));
      let position = 1;
      for (const item of master) {
        if (!wanted.has(item.id)) continue;
        await tx.readingClubReaderPlanItem.create({ data: { planId: plan.id, bookId: item.bookId, position, masterItemId: item.id, addedBy: userId } });
        position += 1;
      }
      return { id: plan.id, copiedBooks: position - 1 };
    });
  }

  /** Deletes the reader's plan (they can get a fresh copy afterwards). The group plan is not touched. */
  async deleteReaderPlan(studentId: string): Promise<void> {
    const plan = await this.getPlanOrThrow(studentId);
    await this.episodes.assertEpisodeIsCurrent(plan.episodeId);
    await this.prisma.readingClubReaderPlan.delete({ where: { id: plan.id } });
  }

  /** Adds a book to ONE reader's plan (their own pick). The group plan and other readers are not touched. */
  async addToReaderPlan(studentId: string, dto: AddPlanBookDto, userId: string | null) {
    const plan = await this.getPlanOrThrow(studentId);
    await this.episodes.assertEpisodeIsCurrent(plan.episodeId);
    await this.assertBookExists(dto.bookId);
    return this.prisma.$transaction(async (tx) => {
      if (await tx.readingClubReaderPlanItem.findUnique({ where: { planId_bookId: { planId: plan.id, bookId: dto.bookId } } })) {
        throw new ConflictException('This book is already in the reader\'s plan');
      }
      const count = await tx.readingClubReaderPlanItem.count({ where: { planId: plan.id } });
      const position = this.clampPosition(dto.position, count);
      await tx.readingClubReaderPlanItem.updateMany({ where: { planId: plan.id, position: { gte: position } }, data: { position: { increment: 1 } } });
      return tx.readingClubReaderPlanItem.create({ data: { planId: plan.id, bookId: dto.bookId, position, masterItemId: null, addedBy: userId } });
    });
  }

  /** Puts ONE reader's plan in a new order. */
  async reorderReaderPlan(studentId: string, itemIds: string[]) {
    const plan = await this.getPlanOrThrow(studentId);
    await this.episodes.assertEpisodeIsCurrent(plan.episodeId);
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.readingClubReaderPlanItem.findMany({ where: { planId: plan.id }, select: { id: true } });
      if (!isSameSet(current.map((c) => c.id), itemIds)) throw new BadRequestException('itemIds must list every item of the plan exactly once');
      for (const [index, id] of itemIds.entries()) await tx.readingClubReaderPlanItem.update({ where: { id }, data: { position: index + 1 } });
    });
    return this.getReaderPlan(studentId);
  }

  /** Removes a book from ONE reader's plan only. */
  async removeFromReaderPlan(studentId: string, itemId: string): Promise<void> {
    const plan = await this.getPlanOrThrow(studentId);
    await this.episodes.assertEpisodeIsCurrent(plan.episodeId);
    await this.prisma.$transaction(async (tx) => {
      const item = await tx.readingClubReaderPlanItem.findUnique({ where: { id: itemId } });
      if (!item || item.planId !== plan.id) throw new NotFoundException('Plan item not found');
      await tx.readingClubReaderPlanItem.delete({ where: { id: itemId } });
      await this.renumberReader(tx, plan.id);
    });
  }

  // --- demand: which books the plans need soon -----------------------------------------------

  /**
   * For every book in the readers' plans of a season: how many readers have it as their next unread book, how many
   * have it among their next `lookahead` unread books, and how many copies the library has / has on the shelf.
   * `short` = more readers need it soon than there are copies at all; `tight` = more than are on the shelf now —
   * the librarian should reserve or acquire early. A book counts as read once the reader returned it during the season.
   */
  async getDemand(query: PlanDemandQueryDto) {
    const lookahead = query.lookahead ?? DEFAULT_LOOKAHEAD;
    const episode = query.episodeId ? await this.episodes.getEpisodeOrThrow(query.episodeId) : await this.episodes.findCurrentEpisodeOrNull();
    if (!episode) return { episode: null, lookahead, rows: [] };

    const plans = await this.prisma.readingClubReaderPlan.findMany({ where: { episodeId: episode.id } });
    const memberships = plans.length
      ? await this.prisma.readingClubMembership.findMany({ where: { studentId: { in: plans.map((p) => p.studentId) } }, select: { studentId: true, groupId: true, groupName: true } })
      : [];
    const membershipOf = new Map(memberships.map((m) => [m.studentId, m]));
    // A reader who moved to another group has a detached plan that no longer counts.
    const active = plans.filter((p) => membershipOf.get(p.studentId)?.groupId === p.groupId);
    const items = active.length ? await this.prisma.readingClubReaderPlanItem.findMany({ where: { planId: { in: active.map((p) => p.id) } }, orderBy: { position: 'asc' } }) : [];
    const bookIds = [...new Set(items.map((i) => i.bookId))];
    const [books, readBy, students] = await Promise.all([
      this.bookInfo(bookIds),
      this.readBooksByStudent(active.map((p) => p.studentId), bookIds, episode.startsAt),
      active.length ? this.prisma.libraryStudent.findMany({ where: { id: { in: active.map((p) => p.studentId) } }, select: { id: true, code: true, userId: true } }) : Promise.resolve([]),
    ]);
    const users = students.length ? await this.prisma.user.findMany({ where: { id: { in: students.map((s) => s.userId) } }, select: { id: true, name: true } }) : [];
    const userName = new Map(users.map((u) => [u.id, u.name]));
    const nameOf = new Map(students.map((s) => [s.id, userName.get(s.userId) ?? s.code]));
    const itemsByPlan = new Map<string, typeof items>();
    for (const item of items) itemsByPlan.set(item.planId, [...(itemsByPlan.get(item.planId) ?? []), item]);

    interface Row { next: string[]; soon: Set<string>; groups: Set<string> }
    const perBook = new Map<string, Row>();
    const row = (bookId: string): Row => {
      if (!perBook.has(bookId)) perBook.set(bookId, { next: [], soon: new Set(), groups: new Set() });
      return perBook.get(bookId)!;
    };
    for (const plan of active) {
      const read = readBy.get(plan.studentId) ?? new Set<string>();
      const upcoming = upcomingItems(itemsByPlan.get(plan.id) ?? [], read, lookahead);
      const group = membershipOf.get(plan.studentId)?.groupName ?? '';
      upcoming.forEach((item, index) => {
        const r = row(item.bookId);
        r.soon.add(plan.studentId);
        if (group) r.groups.add(group);
        if (index === 0) r.next.push(plan.studentId);
      });
    }

    const rows = [...perBook.entries()]
      .map(([bookId, r]) => {
        const book = books.get(bookId);
        const soonReaders = r.soon.size;
        const total = book?.totalCopies ?? 0;
        const available = book?.availableCopies ?? 0;
        return {
          bookId,
          title: book?.title ?? '',
          author: book?.author ?? null,
          category: book?.category ?? null,
          readingLevel: book?.readingLevel ?? null,
          nextReaders: r.next.length,
          nextReaderNames: r.next.map((id) => nameOf.get(id) ?? '').filter(Boolean).slice(0, 10),
          soonReaders,
          totalCopies: total,
          availableCopies: available,
          groups: [...r.groups].sort(),
          status: (soonReaders > total ? 'short' : soonReaders > available ? 'tight' : 'ok') as 'short' | 'tight' | 'ok',
        };
      })
      .sort((a, b) => Number(b.status === 'short') - Number(a.status === 'short') || Number(b.status === 'tight') - Number(a.status === 'tight') || b.soonReaders - a.soonReaders || a.title.localeCompare(b.title));
    return { episode: { id: episode.id, name: episode.name, isCurrent: episode.isCurrent }, lookahead, rows };
  }
}
