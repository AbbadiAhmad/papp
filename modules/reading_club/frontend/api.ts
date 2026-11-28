// Same-repo Vite import — see modules/template/frontend/api.ts's own docblock.
import { apiClient, isNotFoundError } from '../../../apps/web/src/shared/api/httpClient';

export type StageTargetType = 'books' | 'pages';
export type RewardStatus = 'pending' | 'delivered';

export interface ReadingClubStage {
  id: string;
  groupId: string;
  stageOrder: number;
  name: string;
  targetType: StageTargetType;
  targetAmount: number;
  rewardDescription: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReadingClubGroup {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  stages: ReadingClubStage[];
}

export interface CreateGroupInput {
  name: string;
  description?: string;
  isActive?: boolean;
}

export type UpdateGroupInput = Partial<CreateGroupInput>;

export interface CreateStageInput {
  stageOrder: number;
  name: string;
  targetType: StageTargetType;
  targetAmount: number;
  rewardDescription?: string;
}

export type UpdateStageInput = Partial<CreateStageInput>;

export interface StageProgress {
  targetType: StageTargetType;
  targetAmount: number;
  progressAmount: number;
  isComplete: boolean;
}

export interface ReaderListItem {
  studentId: string;
  studentCode: string | null;
  studentName: string | null;
  groupId: string;
  groupName: string | null;
  currentStageId: string | null;
  stageName: string | null;
  stageOrder: number | null;
  progress: StageProgress | null;
}

/**
 * `groupId`/`currentStageId` are nullable — a librarian can now delete the
 * group/stage a reader is actively assigned to (READING_CLUB-D16), which
 * sets these to null (`ON DELETE SET NULL`). `groupName`/`stageName` are
 * this membership's own snapshot, taken fresh on every assign/moveStage
 * call — always read THESE for display, never re-derive from groupId/
 * currentStageId, since they keep showing the right name even once the
 * live row is gone.
 */
export interface ReadingClubMembership {
  id: string;
  studentId: string;
  groupId: string | null;
  groupName: string | null;
  currentStageId: string | null;
  stageName: string | null;
  stageStartedAt: string;
  manualProgressAmount: number;
  assignedBy: string;
  assignedAt: string;
  updatedAt: string;
}

/** `groupId`/`stageId` are nullable — the group/stage this completion happened in may since have been deleted (READING_CLUB-D16). `groupName`/`stageName`/`stageOrder` are this row's own permanent snapshot — always read these for display, never groupId/stageId. */
export interface ReadingClubStageCompletion {
  id: string;
  studentId: string;
  episodeId: string;
  groupId: string | null;
  groupName: string | null;
  stageId: string | null;
  stageName: string | null;
  stageOrder: number | null;
  targetAmountAtCompletion: number;
  progressAmountAtCompletion: number;
  completedAt: string;
  markedBy: string;
  rewardStatus: RewardStatus;
  rewardDeliveredAt: string | null;
  rewardDeliveredBy: string | null;
  createdAt: string;
}

/** A reader's own completion history row — same shape as `ReadingClubStageCompletion` now that groupName/stageName/stageOrder live on the base type itself (READING_CLUB-D16); kept as a distinct alias since call sites already reference it by this name. */
export type ReaderCompletionRow = ReadingClubStageCompletion & { rewardDescription?: string | null; markedByName?: string | null; rewardDeliveredByName?: string | null };

export interface ReadingClubPresent {
  id: string;
  studentId: string;
  episodeId: string;
  description: string;
  context: { episodeName?: string | null; groupName?: string | null; stageName?: string | null } | null;
  givenBy: string;
  givenByName?: string | null;
  givenAt: string;
}

export interface ReadingClubEpisode {
  id: string;
  name: string;
  isCurrent: boolean;
  startsAt: string;
  endsAt: string | null;
  createdBy: string;
  createdAt: string;
}

export interface CreateEpisodeInput {
  name: string;
}

export type BookEntrySource = 'auto' | 'manual';
export type BookEntryStatus = 'active' | 'discarded';

/** `groupId`/`stageId` are nullable — same READING_CLUB-D16 reasoning as `ReadingClubStageCompletion`; `groupName`/`stageName` are this entry's own snapshot, always read for display. */
export interface ReadingClubStageBookEntry {
  id: string;
  studentId: string;
  episodeId: string;
  groupId: string | null;
  groupName: string | null;
  stageId: string | null;
  stageName: string | null;
  borrowingId: string | null;
  bookCopyId: string | null;
  bookTitle: string;
  bookCode: string | null;
  /** Snapshotted (READING_CLUB-D18) — summed across a stage's active entries to compute `pages`-type progress. */
  pageCount: number | null;
  source: BookEntrySource;
  comments: string | null;
  addedBy: string;
  addedAt: string;
  status: BookEntryStatus;
  discardedAt: string | null;
  discardedBy: string | null;
  discardReason: string | null;
  /** Live from the catalog (READING_CLUB-D29); null for a manual entry with no linked book. */
  category?: string | null;
  readingLevel?: string | null;
}

export interface AddBookEntryInput {
  bookTitle: string;
  bookCode?: string;
  comments?: string;
  bookCopyId?: string;
  /** Optional (READING_CLUB-D18) — summed into a `pages`-type stage's progress. */
  pageCount?: number;
}

export interface ReaderDetail {
  studentId: string;
  studentCode: string;
  studentName: string | null;
  className: string | null;
  membership: ReadingClubMembership | null;
  group: ReadingClubGroup | null;
  stage: ReadingClubStage | null;
  progress: StageProgress | null;
  completions: ReaderCompletionRow[];
  presents: ReadingClubPresent[];
}

export interface PendingReward {
  id: string;
  groupName: string | null;
  stageName: string | null;
  rewardDescription: string | null;
  completedAt: string;
}

/** The dashboard's cross-reader pending-rewards list (item C) — same shape as PendingReward plus the reader's own identity. */
export interface PendingRewardWithReader extends PendingReward {
  studentId: string;
  studentCode: string | null;
  studentName: string | null;
}

export interface DashboardStageStats {
  id: string;
  name: string;
  stageOrder: number;
  targetType: StageTargetType;
  targetAmount: number;
  readersOnStageCount: number;
}

export interface DashboardGroupStats {
  id: string;
  name: string;
  isActive: boolean;
  memberCount: number;
  stages: DashboardStageStats[];
}

export interface DashboardStats {
  totalGroups: number;
  totalActiveReaders: number;
  pendingRewardsCount: number;
  pendingRewards: PendingRewardWithReader[];
  groups: DashboardGroupStats[];
}

// --- Season reading plans (READING_CLUB-D37) ---------------------------------------------

export interface PlanBook {
  id: string;
  title: string;
  author: string | null;
  category: string | null;
  readingLevel: string | null;
  pageCount: number | null;
  totalCopies: number;
  availableCopies: number;
}

export interface GroupPlanItem {
  id: string;
  position: number;
  addedAt: string;
  /** How many readers currently hold this book in their own plan. */
  readerCount: number;
  book: PlanBook | null;
}

export interface GroupPlan {
  group: { id: string; name: string; episodeId: string; episodeName: string; isCurrentEpisode: boolean };
  readerPlanCount: number;
  items: GroupPlanItem[];
}

export interface ReaderPlanItem {
  id: string;
  position: number;
  /** `group` = copied from the group plan, `reader` = added for this reader only. */
  source: 'group' | 'reader';
  read: boolean;
  isNext: boolean;
  book: PlanBook | null;
}

export interface ReaderPlan {
  membership: { groupId: string | null; groupName: string | null; episodeId: string } | null;
  episode: { id: string; name: string; isCurrent: boolean } | null;
  groupPlanSize: number;
  plan: { id: string; groupId: string; detached: boolean; fromBeginning: boolean; startBookTitle: string | null; createdAt: string } | null;
  items: ReaderPlanItem[];
}

export type DemandStatus = 'ok' | 'tight' | 'short';

export interface PlanDemandRow {
  bookId: string;
  title: string;
  author: string | null;
  category: string | null;
  readingLevel: string | null;
  nextReaders: number;
  nextReaderNames: string[];
  soonReaders: number;
  totalCopies: number;
  availableCopies: number;
  groups: string[];
  status: DemandStatus;
}

export interface PlanDemand {
  episode: { id: string; name: string; isCurrent: boolean } | null;
  lookahead: number;
  rows: PlanDemandRow[];
}

const BASE = '/api/reading-club';

export type { StatsCount } from '../../../apps/web/src/shared/components/StatsBlocks';
import type { StatsCount } from '../../../apps/web/src/shared/components/StatsBlocks';

export interface StatsPerson {
  studentId: string;
  code: string;
  name: string;
  className: string | null;
}
export interface StatsStage {
  id: string;
  order: number;
  name: string;
  targetType: StageTargetType;
  targetAmount: number;
  readersNow: number;
  avgProgressPct: number | null;
  avgDaysInStage: number | null;
  completed: number;
  completionRate: number | null;
  categories: StatsCount[];
  levels: StatsCount[];
}
export interface StatsGroup {
  id: string;
  name: string;
  members: number;
  completions: number;
  categories: StatsCount[];
  levels: StatsCount[];
  stages: StatsStage[];
}
export interface StatsAgeBand {
  label: string | null;
  members: number;
  completions: number;
  categories: StatsCount[];
}
export interface ClubStatistics {
  period: { from: string | null; to: string | null };
  episode: { id: string; name: string; isCurrent: boolean } | null;
  participation: {
    activeReaders: number;
    members: number;
    participationPct: number | null;
    finishedAllStages: number;
    borrowingsPerMember: number | null;
    borrowingsPerNonMember: number | null;
  };
  achievements: { completions: number; presents: number; completionsByMonth: Array<{ month: string; count: number }> };
  rewards: { pending: number; oldestPendingDays: number | null; avgDaysToDeliver: number | null };
  topReaders: Array<StatsPerson & { groupName: string | null; completions: number; booksRead: number }>;
  stalled: Array<StatsPerson & { groupName: string | null; stageName: string | null; daysInStage: number; progressPct: number | null }>;
  categories: StatsCount[];
  levels: StatsCount[];
  groups: StatsGroup[];
  byAge: { bandYears: number; bands: StatsAgeBand[] };
  episodes: Array<{ id: string; name: string; isCurrent: boolean; groups: number; completions: number; readersWithCompletion: number }>;
}
export interface StatisticsQuery {
  episodeId?: string;
  from?: string;
  to?: string;
  ageBandYears?: number;
}

export const readingClubApi = {
  // Episodes
  listEpisodes: () => apiClient.get<ReadingClubEpisode[]>(`${BASE}/episodes`).then((r) => r.data),
  getCurrentEpisode: () => apiClient.get<ReadingClubEpisode>(`${BASE}/episodes/current`).then((r) => r.data),
  /**
   * Same lookup as `getCurrentEpisode` but resolves to `null` (instead of
   * rejecting) when there is no current episode — a normal state after an
   * episode is deleted and before a new one is started (READING_CLUB-D17).
   * Pages that only need to know "is the episode I'm viewing the current
   * one" should use this, not `getCurrentEpisode`, so a missing current
   * episode never turns the whole page into an error state.
   */
  getCurrentEpisodeOrNull: () =>
    apiClient
      .get<ReadingClubEpisode>(`${BASE}/episodes/current`)
      .then((r) => r.data)
      .catch((err) => {
        if (isNotFoundError(err)) return null;
        throw err;
      }),
  createEpisode: (dto: CreateEpisodeInput) => apiClient.post<ReadingClubEpisode>(`${BASE}/episodes`, dto).then((r) => r.data),
  /** Real cascade blast-radius counts, fetched before the type-to-confirm delete dialog is shown (READING_CLUB-D17). */
  getEpisodeDeletePreview: (id: string) =>
    apiClient
      .get<{ episodeId: string; isCurrent: boolean; groupCount: number; readerCount: number; completionCount: number; bookEntryCount: number }>(
        `${BASE}/episodes/${id}/delete-preview`,
      )
      .then((r) => r.data),
  /** Full cascade delete — any episode, including the current one (READING_CLUB-D17). No history preservation, unlike group/stage delete. */
  removeEpisode: (id: string) =>
    apiClient
      .delete<{ affectedGroupCount: number; affectedReaderCount: number; affectedCompletionCount: number; affectedBookEntryCount: number; wasCurrent: boolean }>(
        `${BASE}/episodes/${id}`,
      )
      .then((r) => r.data),

  // Groups
  listGroups: (episodeId?: string) =>
    apiClient.get<ReadingClubGroup[]>(`${BASE}/groups`, { params: episodeId ? { episodeId } : undefined }).then((r) => r.data),
  getGroup: (id: string) => apiClient.get<ReadingClubGroup>(`${BASE}/groups/${id}`).then((r) => r.data),
  createGroup: (dto: CreateGroupInput) => apiClient.post<ReadingClubGroup>(`${BASE}/groups`, dto).then((r) => r.data),
  updateGroup: (id: string, dto: UpdateGroupInput) => apiClient.patch<ReadingClubGroup>(`${BASE}/groups/${id}`, dto).then((r) => r.data),
  /** Deletion is always allowed now, even with history against this group (READING_CLUB-D16) — the response reports how many readers were actively assigned at delete time, purely informational (the frontend's type-to-confirm dialog already warned beforehand). */
  removeGroup: (id: string) => apiClient.delete<{ affectedActiveReaderCount: number }>(`${BASE}/groups/${id}`).then((r) => r.data),

  // Stages
  createStage: (groupId: string, dto: CreateStageInput) =>
    apiClient.post<ReadingClubStage>(`${BASE}/groups/${groupId}/stages`, dto).then((r) => r.data),
  updateStage: (stageId: string, dto: UpdateStageInput) =>
    apiClient.patch<ReadingClubStage>(`${BASE}/groups/stages/${stageId}`, dto).then((r) => r.data),
  /** Deletion is always allowed now, even with history against this stage (READING_CLUB-D16) — see `removeGroup` above. */
  removeStage: (stageId: string) => apiClient.delete<{ affectedActiveReaderCount: number }>(`${BASE}/groups/stages/${stageId}`).then((r) => r.data),

  // Readers / memberships
  listReaders: (filter: { episodeId?: string; groupId?: string; stageId?: string; search?: string } = {}) => {
    const params = Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== undefined && v !== ''));
    return apiClient.get<ReaderListItem[]>(`${BASE}/readers`, { params }).then((r) => r.data);
  },
  getReader: (studentId: string) => apiClient.get<ReaderDetail>(`${BASE}/readers/${studentId}`).then((r) => r.data),
  assign: (studentId: string, groupId: string, stageId?: string) =>
    apiClient.post<ReadingClubMembership>(`${BASE}/readers/assign`, { studentId, groupId, stageId }).then((r) => r.data),
  moveStage: (studentId: string, stageId: string) =>
    apiClient.post<ReadingClubMembership>(`${BASE}/readers/${studentId}/move-stage`, { stageId }).then((r) => r.data),
  updateProgress: (studentId: string, manualProgressAmount: number) =>
    apiClient.put<ReadingClubMembership>(`${BASE}/readers/${studentId}/progress`, { manualProgressAmount }).then((r) => r.data),

  removeReader: (studentId: string) => apiClient.delete(`${BASE}/readers/${studentId}`).then((r) => r.data),

  // My club-event notification subscriptions
  getMyEventSubscriptions: () =>
    apiClient.get<{ available: string[]; subscribed: string[] }>(`${BASE}/event-subscriptions/me`).then((r) => r.data),
  setMyEventSubscriptions: (eventTypes: string[]) =>
    apiClient.put<{ subscribed: string[] }>(`${BASE}/event-subscriptions/me`, { eventTypes }).then((r) => r.data),

  // Stage completions / rewards
  completeStage: (studentId: string) =>
    apiClient.post<ReadingClubStageCompletion>(`${BASE}/readers/${studentId}/complete-stage`).then((r) => r.data),
  getPendingRewards: (studentId: string) => apiClient.get<PendingReward[]>(`${BASE}/readers/${studentId}/pending-rewards`).then((r) => r.data),
  givePresent: (studentId: string, description: string) =>
    apiClient.post<ReadingClubPresent>(`${BASE}/readers/${studentId}/presents`, { description }).then((r) => r.data),
  updatePresent: (presentId: string, description: string) =>
    apiClient.patch<ReadingClubPresent>(`${BASE}/presents/${presentId}`, { description }).then((r) => r.data),
  deletePresent: (presentId: string) => apiClient.delete(`${BASE}/presents/${presentId}`).then((r) => r.data),
  confirmReward: (completionId: string) =>
    apiClient.post<ReadingClubStageCompletion>(`${BASE}/stage-completions/${completionId}/confirm-reward`).then((r) => r.data),

  // Stage book entries (per-stage "books read this stage" tracking)
  listBookEntries: (studentId: string) =>
    apiClient.get<ReadingClubStageBookEntry[]>(`${BASE}/readers/${studentId}/book-entries`).then((r) => r.data),
  addBookEntry: (studentId: string, dto: AddBookEntryInput) =>
    apiClient.post<ReadingClubStageBookEntry>(`${BASE}/readers/${studentId}/book-entries`, dto).then((r) => r.data),
  discardBookEntry: (studentId: string, entryId: string, reason?: string) =>
    apiClient
      .patch<ReadingClubStageBookEntry>(`${BASE}/readers/${studentId}/book-entries/${entryId}/discard`, { reason })
      .then((r) => r.data),
  removeBookEntry: (studentId: string, entryId: string) =>
    apiClient.delete<void>(`${BASE}/readers/${studentId}/book-entries/${entryId}`).then((r) => r.data),

  // Season reading plans (READING_CLUB-D37)
  searchPlanBooks: (search?: string) => apiClient.get<PlanBook[]>(`${BASE}/plan/books`, { params: search ? { search } : undefined }).then((r) => r.data),
  getPlanDemand: (params: { episodeId?: string; lookahead?: number }) => apiClient.get<PlanDemand>(`${BASE}/plan/demand`, { params }).then((r) => r.data),
  getGroupPlan: (groupId: string) => apiClient.get<GroupPlan>(`${BASE}/groups/${groupId}/plan`).then((r) => r.data),
  addToGroupPlan: (groupId: string, dto: { bookId: string; position?: number }) =>
    apiClient.post<{ item: GroupPlanItem; addedToReaders: number }>(`${BASE}/groups/${groupId}/plan`, dto).then((r) => r.data),
  reorderGroupPlan: (groupId: string, itemIds: string[]) => apiClient.put<GroupPlan>(`${BASE}/groups/${groupId}/plan/order`, { itemIds }).then((r) => r.data),
  removeFromGroupPlan: (groupId: string, itemId: string) =>
    apiClient.delete<{ removedFromReaders: number }>(`${BASE}/groups/${groupId}/plan/items/${itemId}`).then((r) => r.data),
  getReaderPlan: (studentId: string) => apiClient.get<ReaderPlan>(`${BASE}/readers/${studentId}/plan`).then((r) => r.data),
  createReaderPlan: (studentId: string, startItemId?: string) =>
    apiClient.post<{ id: string; copiedBooks: number }>(`${BASE}/readers/${studentId}/plan`, { startItemId }).then((r) => r.data),
  deleteReaderPlan: (studentId: string) => apiClient.delete<void>(`${BASE}/readers/${studentId}/plan`).then((r) => r.data),
  addToReaderPlan: (studentId: string, dto: { bookId: string; position?: number }) =>
    apiClient.post(`${BASE}/readers/${studentId}/plan/items`, dto).then((r) => r.data),
  reorderReaderPlan: (studentId: string, itemIds: string[]) => apiClient.put<ReaderPlan>(`${BASE}/readers/${studentId}/plan/order`, { itemIds }).then((r) => r.data),
  removeFromReaderPlan: (studentId: string, itemId: string) => apiClient.delete<void>(`${BASE}/readers/${studentId}/plan/items/${itemId}`).then((r) => r.data),

  // Statistics
  getStatistics: (query: StatisticsQuery) => apiClient.get<ClubStatistics>(`${BASE}/statistics`, { params: query }).then((r) => r.data),

  // Dashboard
  getDashboardStats: (episodeId?: string) =>
    apiClient.get<DashboardStats>(`${BASE}/dashboard`, { params: episodeId ? { episodeId } : undefined }).then((r) => r.data),
};
