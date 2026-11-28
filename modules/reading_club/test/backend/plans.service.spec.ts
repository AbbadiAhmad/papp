import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { EpisodesService } from '../../backend/episodes.service';
import { PlansService } from '../../backend/plans.service';

type M = Record<string, jest.Mock>;
interface MockPrisma {
  $transaction: jest.Mock;
  readingClubGroup: M;
  readingClubGroupPlanItem: M;
  readingClubReaderPlan: M;
  readingClubReaderPlanItem: M;
  readingClubMembership: M;
  libraryCatalogBook: M;
  libraryCatalogBookCopy: M;
  libraryBorrowing: M;
  libraryStudent: M;
  user: M;
}

const fn = (impl?: () => unknown) => jest.fn(impl as never) as unknown as jest.Mock;

function createPrisma(): MockPrisma {
  const prisma = {
    readingClubGroup: { findUnique: fn() },
    readingClubGroupPlanItem: { findUnique: fn(), findMany: fn(async () => []), create: fn(), updateMany: fn(), update: fn(), delete: fn(), count: fn(async () => 0) },
    readingClubReaderPlan: { findUnique: fn(), findMany: fn(async () => []), create: fn(), update: fn(), delete: fn(), count: fn(async () => 0) },
    readingClubReaderPlanItem: { findUnique: fn(), findMany: fn(async () => []), create: fn(), updateMany: fn(), update: fn(), delete: fn(), count: fn(async () => 0), groupBy: fn(async () => []) },
    readingClubMembership: { findUnique: fn(), findMany: fn(async () => []) },
    libraryCatalogBook: { findUnique: fn(async () => ({ id: 'book' })), findMany: fn(async () => []) },
    libraryCatalogBookCopy: { findMany: fn(async () => []) },
    libraryBorrowing: { findMany: fn(async () => []) },
    libraryStudent: { findMany: fn(async () => []) },
    user: { findMany: fn(async () => []) },
  } as unknown as MockPrisma;
  prisma.$transaction = fn() as unknown as jest.Mock;
  prisma.$transaction.mockImplementation(async (cb: unknown) => (cb as (tx: unknown) => unknown)(prisma));
  return prisma;
}

const GROUP = { id: 'g1', name: 'Eagles', episodeId: 'ep1' };
const EPISODE = { id: 'ep1', name: 'Season 1', isCurrent: true, startsAt: new Date('2026-09-01') };

function build(prisma: MockPrisma, episodes?: Partial<EpisodesService>) {
  const eps = {
    assertEpisodeIsCurrent: fn(async () => undefined),
    getEpisodeOrThrow: fn(async () => EPISODE),
    findCurrentEpisodeOrNull: fn(async () => EPISODE),
    ...episodes,
  };
  const service = new PlansService(eps as unknown as EpisodesService);
  (service as unknown as { prisma: MockPrisma }).prisma = prisma;
  return { service, eps };
}

describe('PlansService (READING_CLUB-D37)', () => {
  let prisma: MockPrisma;

  beforeEach(() => {
    prisma = createPrisma();
    prisma.readingClubGroup.findUnique.mockResolvedValue(GROUP);
  });

  describe('addToGroupPlan', () => {
    it('refuses a closed season and writes nothing', async () => {
      const { service } = build(prisma, { assertEpisodeIsCurrent: fn(async () => { throw new ConflictException('closed'); }) as never });
      await expect(service.addToGroupPlan('g1', { bookId: 'b1' }, 'u1')).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.readingClubGroupPlanItem.create).not.toHaveBeenCalled();
    });

    it('refuses a book that is not in the catalog', async () => {
      prisma.libraryCatalogBook.findUnique.mockResolvedValue(null as never);
      const { service } = build(prisma);
      await expect(service.addToGroupPlan('g1', { bookId: 'nope' }, 'u1')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('refuses a book that is already in the group plan', async () => {
      prisma.readingClubGroupPlanItem.findUnique.mockResolvedValue({ id: 'existing' } as never);
      const { service } = build(prisma);
      await expect(service.addToGroupPlan('g1', { bookId: 'b1' }, 'u1')).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.readingClubGroupPlanItem.create).not.toHaveBeenCalled();
    });

    it('inserts at the position, shifts later items, and copies it to readers who started before it — not to readers who started after it or left the group', async () => {
      // master: A B C D; new book X is inserted as 3rd -> A B X C D
      prisma.readingClubGroupPlanItem.findMany.mockResolvedValue([{ id: 'A' }, { id: 'B' }, { id: 'C' }, { id: 'D' }] as never);
      prisma.readingClubGroupPlanItem.create.mockResolvedValue({ id: 'X', groupId: 'g1', bookId: 'bx', position: 3 } as never);
      prisma.readingClubReaderPlan.findMany.mockResolvedValue([
        { id: 'p1', studentId: 's1', startItemId: 'A', fromBeginning: true },
        { id: 'p2', studentId: 's2', startItemId: 'B', fromBeginning: false },
        { id: 'p3', studentId: 's3', startItemId: 'C', fromBeginning: false }, // started after the new book
        { id: 'p4', studentId: 's4', startItemId: 'A', fromBeginning: true }, // moved to another group
      ] as never);
      prisma.readingClubMembership.findMany.mockResolvedValue([{ studentId: 's1' }, { studentId: 's2' }, { studentId: 's3' }] as never);
      const readerItems: Record<string, Array<{ id: string; masterItemId: string | null }>> = {
        p1: [{ id: 'r1A', masterItemId: 'A' }, { id: 'r1B', masterItemId: 'B' }, { id: 'r1C', masterItemId: 'C' }, { id: 'r1D', masterItemId: 'D' }],
        p2: [{ id: 'r2B', masterItemId: 'B' }, { id: 'r2C', masterItemId: 'C' }, { id: 'r2D', masterItemId: 'D' }],
      };
      prisma.readingClubReaderPlanItem.findMany.mockImplementation((async (args: { where: { planId: string } }) => readerItems[args.where.planId] ?? []) as never);

      const { service } = build(prisma);
      const result = await service.addToGroupPlan('g1', { bookId: 'bx', position: 3 }, 'u1');

      expect(prisma.readingClubGroupPlanItem.updateMany).toHaveBeenCalledWith({ where: { groupId: 'g1', position: { gte: 3 } }, data: { position: { increment: 1 } } });
      expect(prisma.readingClubGroupPlanItem.create).toHaveBeenCalledWith({ data: { groupId: 'g1', bookId: 'bx', position: 3, addedBy: 'u1' } });
      expect(result.addedToReaders).toBe(2);
      const created = prisma.readingClubReaderPlanItem.create.mock.calls.map((c) => (c[0] as { data: { planId: string; position: number; masterItemId: string } }).data);
      // reader who started at book 1 gets it as their 3rd; reader who started at book 2 gets it as their 2nd (next after B)
      expect(created).toEqual([
        expect.objectContaining({ planId: 'p1', position: 3, masterItemId: 'X' }),
        expect.objectContaining({ planId: 'p2', position: 2, masterItemId: 'X' }),
      ]);
    });

    it("keeps a reader's own copy of the same book instead of adding a second one", async () => {
      prisma.readingClubGroupPlanItem.findMany.mockResolvedValue([{ id: 'A' }] as never);
      prisma.readingClubGroupPlanItem.create.mockResolvedValue({ id: 'X' } as never);
      prisma.readingClubReaderPlan.findMany.mockResolvedValue([{ id: 'p1', studentId: 's1', startItemId: 'A', fromBeginning: true }] as never);
      prisma.readingClubMembership.findMany.mockResolvedValue([{ studentId: 's1' }] as never);
      prisma.readingClubReaderPlanItem.findUnique.mockResolvedValue({ id: 'mine' } as never);
      const { service } = build(prisma);
      const result = await service.addToGroupPlan('g1', { bookId: 'bx' }, 'u1');
      expect(result.addedToReaders).toBe(0);
      expect(prisma.readingClubReaderPlanItem.create).not.toHaveBeenCalled();
    });
  });

  describe('reorderGroupPlan', () => {
    it('rejects a list that is not exactly the plan items', async () => {
      prisma.readingClubGroupPlanItem.findMany.mockResolvedValue([{ id: 'A' }, { id: 'B' }] as never);
      const { service } = build(prisma);
      await expect(service.reorderGroupPlan('g1', ['A'])).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.reorderGroupPlan('g1', ['A', 'A'])).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.readingClubGroupPlanItem.update).not.toHaveBeenCalled();
    });
  });

  describe('removeFromGroupPlan', () => {
    it('moves the start of readers who started at the removed book, removes it, and closes the gaps', async () => {
      prisma.readingClubGroupPlanItem.findUnique.mockResolvedValue({ id: 'B', groupId: 'g1' } as never);
      // first call: master order before; second call (renumber): what is left
      prisma.readingClubGroupPlanItem.findMany
        .mockResolvedValueOnce([{ id: 'A' }, { id: 'B' }, { id: 'C' }] as never)
        .mockResolvedValueOnce([{ id: 'A', position: 1 }, { id: 'C', position: 3 }] as never);
      prisma.readingClubReaderPlan.findMany.mockResolvedValue([{ id: 'p2', startItemId: 'B', fromBeginning: false }] as never);
      prisma.readingClubReaderPlanItem.findMany
        .mockResolvedValueOnce([{ planId: 'p2' }, { planId: 'p9' }] as never) // copies of B
        .mockResolvedValue([] as never);
      const { service } = build(prisma);

      const result = await service.removeFromGroupPlan('g1', 'B');

      expect(prisma.readingClubReaderPlan.update).toHaveBeenCalledWith({ where: { id: 'p2' }, data: { startItemId: 'C', fromBeginning: false } });
      expect(prisma.readingClubGroupPlanItem.delete).toHaveBeenCalledWith({ where: { id: 'B' } });
      expect(prisma.readingClubGroupPlanItem.update).toHaveBeenCalledWith({ where: { id: 'C' }, data: { position: 2 } });
      expect(result.removedFromReaders).toBe(2);
    });

    it('404s an item that belongs to another group', async () => {
      prisma.readingClubGroupPlanItem.findUnique.mockResolvedValue({ id: 'B', groupId: 'other' } as never);
      const { service } = build(prisma);
      await expect(service.removeFromGroupPlan('g1', 'B')).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.readingClubGroupPlanItem.delete).not.toHaveBeenCalled();
    });
  });

  describe('createReaderPlan', () => {
    const membership = { studentId: 's1', groupId: 'g1', episodeId: 'ep1' };

    it('needs the reader to be in a group', async () => {
      prisma.readingClubMembership.findUnique.mockResolvedValue({ studentId: 's1', groupId: null, episodeId: 'ep1' } as never);
      const { service } = build(prisma);
      await expect(service.createReaderPlan('s1', {}, 'u1')).rejects.toBeInstanceOf(ConflictException);
    });

    it('refuses a second plan for the same season', async () => {
      prisma.readingClubMembership.findUnique.mockResolvedValue(membership as never);
      prisma.readingClubReaderPlan.findUnique.mockResolvedValue({ id: 'p1' } as never);
      const { service } = build(prisma);
      await expect(service.createReaderPlan('s1', {}, 'u1')).rejects.toBeInstanceOf(ConflictException);
    });

    it('refuses a start book that is not in the group plan', async () => {
      prisma.readingClubMembership.findUnique.mockResolvedValue(membership as never);
      prisma.readingClubGroupPlanItem.findMany.mockResolvedValue([{ id: 'A', bookId: 'ba' }] as never);
      const { service } = build(prisma);
      await expect(service.createReaderPlan('s1', { startItemId: 'zzz' }, 'u1')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('copies the start book and everything after it, in order, and remembers the start', async () => {
      prisma.readingClubMembership.findUnique.mockResolvedValue(membership as never);
      prisma.readingClubGroupPlanItem.findMany.mockResolvedValue([
        { id: 'A', bookId: 'ba' }, { id: 'B', bookId: 'bb' }, { id: 'C', bookId: 'bc' }, { id: 'D', bookId: 'bd' },
      ] as never);
      prisma.readingClubReaderPlan.create.mockResolvedValue({ id: 'p1' } as never);
      const { service } = build(prisma);

      const result = await service.createReaderPlan('s1', { startItemId: 'B' }, 'u1');

      expect(prisma.readingClubReaderPlan.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ studentId: 's1', groupId: 'g1', startItemId: 'B', fromBeginning: false }),
      });
      const rows = prisma.readingClubReaderPlanItem.create.mock.calls.map((c) => (c[0] as { data: { bookId: string; position: number; masterItemId: string } }).data);
      expect(rows.map((r) => [r.bookId, r.position, r.masterItemId])).toEqual([['bb', 1, 'B'], ['bc', 2, 'C'], ['bd', 3, 'D']]);
      expect(result.copiedBooks).toBe(3);
    });

    it('starting at the first book counts as starting from the beginning', async () => {
      prisma.readingClubMembership.findUnique.mockResolvedValue(membership as never);
      prisma.readingClubGroupPlanItem.findMany.mockResolvedValue([{ id: 'A', bookId: 'ba' }, { id: 'B', bookId: 'bb' }] as never);
      prisma.readingClubReaderPlan.create.mockResolvedValue({ id: 'p1' } as never);
      const { service } = build(prisma);
      await service.createReaderPlan('s1', {}, 'u1');
      expect(prisma.readingClubReaderPlan.create).toHaveBeenCalledWith({ data: expect.objectContaining({ startItemId: 'A', fromBeginning: true }) });
    });
  });

  describe("changes to one reader's plan never touch the group plan", () => {
    beforeEach(() => {
      prisma.readingClubReaderPlan.findUnique.mockResolvedValue({ id: 'p1', episodeId: 'ep1', studentId: 's1', groupId: 'g1' } as never);
    });

    it('adding a book writes only reader plan rows, with no master link', async () => {
      prisma.readingClubReaderPlanItem.count.mockResolvedValue(2 as never);
      prisma.readingClubReaderPlanItem.create.mockResolvedValue({ id: 'new' } as never);
      const { service } = build(prisma);
      await service.addToReaderPlan('s1', { bookId: 'bx', position: 1 }, 'u1');
      expect(prisma.readingClubReaderPlanItem.create).toHaveBeenCalledWith({ data: { planId: 'p1', bookId: 'bx', position: 1, masterItemId: null, addedBy: 'u1' } });
      expect(prisma.readingClubGroupPlanItem.create).not.toHaveBeenCalled();
      expect(prisma.readingClubGroupPlanItem.delete).not.toHaveBeenCalled();
    });

    it('removing a book deletes just that reader row and closes the gap', async () => {
      prisma.readingClubReaderPlanItem.findUnique.mockResolvedValue({ id: 'i2', planId: 'p1' } as never);
      prisma.readingClubReaderPlanItem.findMany.mockResolvedValue([{ id: 'i1', position: 1 }, { id: 'i3', position: 3 }] as never);
      const { service } = build(prisma);
      await service.removeFromReaderPlan('s1', 'i2');
      expect(prisma.readingClubReaderPlanItem.delete).toHaveBeenCalledWith({ where: { id: 'i2' } });
      expect(prisma.readingClubReaderPlanItem.update).toHaveBeenCalledWith({ where: { id: 'i3' }, data: { position: 2 } });
      expect(prisma.readingClubGroupPlanItem.delete).not.toHaveBeenCalled();
    });

    it("cannot remove another reader's item", async () => {
      prisma.readingClubReaderPlanItem.findUnique.mockResolvedValue({ id: 'i2', planId: 'someone-else' } as never);
      const { service } = build(prisma);
      await expect(service.removeFromReaderPlan('s1', 'i2')).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.readingClubReaderPlanItem.delete).not.toHaveBeenCalled();
    });

    it('a closed season blocks every change', async () => {
      const { service } = build(prisma, { assertEpisodeIsCurrent: fn(async () => { throw new ConflictException('closed'); }) as never });
      await expect(service.addToReaderPlan('s1', { bookId: 'bx' }, 'u1')).rejects.toBeInstanceOf(ConflictException);
      await expect(service.removeFromReaderPlan('s1', 'i2')).rejects.toBeInstanceOf(ConflictException);
      await expect(service.reorderReaderPlan('s1', [])).rejects.toBeInstanceOf(ConflictException);
      await expect(service.deleteReaderPlan('s1')).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('getDemand', () => {
    it('counts readers who need each book soon against the copies, flagging short and tight books', async () => {
      prisma.readingClubReaderPlan.findMany.mockResolvedValue([
        { id: 'p1', studentId: 's1', groupId: 'g1' },
        { id: 'p2', studentId: 's2', groupId: 'g1' },
        { id: 'p3', studentId: 's3', groupId: 'g1' },
        { id: 'p4', studentId: 's4', groupId: 'old' }, // moved to another group -> detached, not counted
      ] as never);
      prisma.readingClubMembership.findMany.mockResolvedValue([
        { studentId: 's1', groupId: 'g1', groupName: 'Eagles' },
        { studentId: 's2', groupId: 'g1', groupName: 'Eagles' },
        { studentId: 's3', groupId: 'g1', groupName: 'Eagles' },
        { studentId: 's4', groupId: 'g2', groupName: 'Owls' },
      ] as never);
      // everyone has Dune first and Emma second; s3 already read Dune so Emma is their next
      const plan = (planId: string) => [{ planId, bookId: 'dune', position: 1 }, { planId, bookId: 'emma', position: 2 }];
      prisma.readingClubReaderPlanItem.findMany.mockResolvedValue([...plan('p1'), ...plan('p2'), ...plan('p3'), ...plan('p4')] as never);
      prisma.libraryCatalogBook.findMany.mockResolvedValue([
        { id: 'dune', title: 'Dune', author: null, category: null, readingLevel: null, pageCount: null },
        { id: 'emma', title: 'Emma', author: null, category: null, readingLevel: null, pageCount: null },
      ] as never);
      prisma.libraryCatalogBookCopy.findMany.mockResolvedValue([
        { id: 'c1', bookId: 'dune', status: 'available' }, // Dune: 1 copy, on the shelf
        { id: 'c2', bookId: 'emma', status: 'available' }, { id: 'c3', bookId: 'emma', status: 'borrowed' }, { id: 'c4', bookId: 'emma', status: 'available' }, // Emma: 3 copies, 2 on the shelf
      ] as never);
      prisma.libraryBorrowing.findMany.mockResolvedValue([{ studentId: 's3', bookCopyId: 'c1' }] as never);
      prisma.libraryStudent.findMany.mockResolvedValue([{ id: 's1', code: 'R1', userId: 'u1' }, { id: 's2', code: 'R2', userId: 'u2' }, { id: 's3', code: 'R3', userId: 'u3' }] as never);
      prisma.user.findMany.mockResolvedValue([{ id: 'u1', name: 'Aisha' }, { id: 'u2', name: 'Omar' }, { id: 'u3', name: 'Lina' }] as never);
      const { service } = build(prisma);

      const { rows } = await service.getDemand({ lookahead: 1 });
      const dune = rows.find((r) => r.bookId === 'dune')!;
      const emma = rows.find((r) => r.bookId === 'emma')!;
      // Dune: s1 and s2 want it next (s3 already read it); 1 copy only -> 2 > 1 -> short
      expect(dune).toMatchObject({ nextReaders: 2, soonReaders: 2, totalCopies: 1, status: 'short', groups: ['Eagles'] });
      expect(dune.nextReaderNames.sort()).toEqual(['Aisha', 'Omar']);
      // Emma with lookahead 1: only s3 wants it next; 3 copies -> ok
      expect(emma).toMatchObject({ nextReaders: 1, soonReaders: 1, totalCopies: 3, availableCopies: 2, status: 'ok' });
      expect(rows[0].bookId).toBe('dune'); // the shortage is listed first
    });

    it('returns an empty result when there is no current season', async () => {
      const { service } = build(prisma, { findCurrentEpisodeOrNull: fn(async () => null) as never });
      expect(await service.getDemand({})).toEqual({ episode: null, lookahead: 3, rows: [] });
    });
  });
});
