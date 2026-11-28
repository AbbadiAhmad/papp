// Same-repo Vite import — see modules/template/frontend/api.ts's own docblock.
import { apiClient } from '../../../apps/web/src/shared/api/httpClient';
import type { StatsCount } from '../../../apps/web/src/shared/components/StatsBlocks';

export type BorrowingStatus = 'active' | 'returned' | 'overdue' | 'lost' | 'cancelled';
export type FineStatus = 'unpaid' | 'partially_paid' | 'paid' | 'waived' | 'cancelled';
export type PaymentMethod = 'cash' | 'card' | 'transfer';
export type ReturnStatus = 'returned' | 'damaged' | 'lost' | 'other';

export interface LibraryStudent {
  id: string;
  userId: string;
  code: string;
  className: string | null;
  academicYearId: string | null;
  createdAt: string;
  updatedAt: string;
  /** Joined in from the linked platform User (D41: name lives on User, not libraryStudent) — StudentsService.list(). */
  name: string | null;
  /** false = the reader role was revoked in Users; still listed only because a book is out. */
  isReader?: boolean;
  /** Books currently out (active + overdue) — only on the list response. */
  activeBorrowingsCount?: number;
  email: string | null;
  isActive: boolean;
  externalId: string | null;
  department: string | null;
  /** YYYY-MM-DD or null. */
  dateOfBirth?: string | null;
}

/** "Name (CODE)" — the one way every circulation screen identifies a reader. */
export function readerLabel(name: string | null | undefined, code: string | null | undefined): string {
  if (name && code) return `${name} (${code})`;
  return name || code || '—';
}

/** StudentsService.search() result row — lightweight, for the searchable reader picker. */
export interface StudentSearchResult {
  id: string;
  userId: string;
  code: string;
  className: string | null;
  name: string | null;
}

/** CirculationService.getActiveBorrowingsForStudent() — Scan page's reader-centric active-borrowings list. */
export interface ActiveBorrowingForStudent {
  id: string;
  bookCopyId: string;
  qrCode: string | null;
  bookTitle: string | null;
  borrowedAt: string;
  dueAt: string;
  status: BorrowingStatus;
  isOverdue: boolean;
}

/** CirculationService.listBorrowings()'s enriched row — Borrowings status page. */
export interface BorrowingListRow {
  id: string;
  bookTitle: string | null;
  qrCode: string | null;
  studentId: string;
  studentCode: string | null;
  studentName: string | null;
  borrowedAt: string;
  dueAt: string;
  returnedAt: string | null;
  status: BorrowingStatus;
  /** 0 unless still active (not yet returned) AND past dueAt — never a persisted status value (LIBRARY_CIRCULATION-D4). */
  daysOverdue: number;
}

/** Borrowings status page's filter bar — all optional, combined with AND. */
export interface BorrowingFilterInput {
  studentId?: string;
  bookSearch?: string;
  status?: BorrowingStatus | '';
  overdueOnly?: boolean;
  borrowedFrom?: string;
  borrowedTo?: string;
}

export type OverdueSortBy = 'studentName' | 'bookTitle' | 'borrowedAt' | 'dueAt' | 'daysOverdue';

export interface OverdueQuery {
  sortBy: OverdueSortBy;
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

/** GET /dashboard/overdue — dashboard's overdue-books table. */
export interface OverdueResult {
  items: BorrowingListRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LibraryStudentDetail extends LibraryStudent {
  email: string | null;
  isActive: boolean;
  activeBorrowingsCount: number;
  unpaidFinesTotal: number;
  paidFinesTotal: number;
  activeBorrowings: (LibraryBorrowing & BookInfo)[];
  openFines: LibraryFine[];
}

/** StudentsService.getActionHistory()'s resolved shape — actor and field names, never a raw actorUserId/column dump. */
export interface StudentActionHistoryEntry {
  id: string;
  occurredAt: string;
  actorType: string;
  actorName: string | null;
  action: string;
  changes: { field: string; before: unknown; after: unknown }[];
}

/** A book's title/level/qrCode, joined in server-side onto a borrowing row — libraryBorrowing itself only stores bookCopyId. */
export interface BookInfo {
  qrCode: string | null;
  bookTitle: string | null;
  readingLevel: string | null;
  category: string | null;
}

export interface CreatedStudent extends LibraryStudent {
  name: string;
  email: string;
  temporaryPassword: string;
}

/** CirculationService.searchBookCopies() row — one per physical copy. */
export interface BookCopySearchResult {
  copyId: string;
  bookId: string;
  qrCode: string;
  status: string;
  title: string;
  author: string | null;
}

export interface StudentIncident {
  borrowingId: string;
  kind: 'damaged' | 'lost';
  occurredAt: string;
  bookTitle: string | null;
  qrCode: string | null;
  returnNotes: string | null;
  /** Fines charged against this borrowing; empty = none was charged (skipped or never created). */
  fines: { id: string; fineNumber: string; amount: string; amountPaid: string; status: FineStatus }[];
}

export interface StudentIncidents {
  damagedCount: number;
  lostCount: number;
  lastIncidentAt: string | null;
  items: StudentIncident[];
}

export interface StudentListQuery {
  q?: string;
  className?: string;
  status?: 'all' | 'active' | 'inactive';
  borrowing?: 'all' | 'out' | 'overdue' | 'none';
  sortBy?: 'createdAt' | 'code' | 'className';
  sortDir?: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export interface StudentListPage {
  items: LibraryStudent[];
  /** Count AFTER filters, across all pages. */
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateStudentInput {
  name: string;
  email: string;
  /** Blank/omitted -> the server assigns the next incremental code. */
  code?: string;
  className?: string;
  academicYearId?: string;
  externalId?: string;
  department?: string;
  /** YYYY-MM-DD */
  dateOfBirth?: string;
}

export interface UpdateStudentInput {
  code?: string;
  className?: string;
  academicYearId?: string;
  name?: string;
  email?: string;
  externalId?: string;
  department?: string;
  /** YYYY-MM-DD to set, null to clear. */
  dateOfBirth?: string | null;
  isActive?: boolean;
  mustChangePassword?: boolean;
  /** Generates a new temporary password, returned once as `temporaryPassword`. */
  resetPassword?: boolean;
}

export type UpdatedStudent = LibraryStudent & { temporaryPassword?: string };

export interface StudentImportRow {
  row: number;
  code: string | null;
  name: string | null;
  email: string | null;
  className: string | null;
  externalId: string | null;
  department: string | null;
  dateOfBirth?: string | null;
  isActive: boolean | null;
  club: boolean | null;
  clubGroup: string | null;
  clubStage: string | null;
  valid: boolean;
  error: string | null;
  action: 'create' | 'update' | null;
}

export interface LibStatsPerson {
  studentId: string;
  code: string;
  name: string;
  className: string | null;
}
export interface LibStatsBook {
  title: string;
  author: string | null;
  category: string | null;
}
export interface LibraryStatisticsData {
  period: { from: string | null; to: string | null };
  readers: { total: number; active: number; withoutDateOfBirth: number; newInPeriod: number };
  collection: {
    titles: number;
    copies: number;
    copiesByStatus: StatsCount[];
    newTitles: number;
    neverBorrowed: { count: number; sample: Array<LibStatsBook & { copies: number }> };
  };
  activity: {
    borrowings: number;
    returns: number;
    onLoanNow: number;
    overdueNow: number;
    borrowers: number;
    borrowerRatePct: number | null;
    avgLoanDays: number | null;
    onTimeRatePct: number | null;
    avgDaysLate: number | null;
    byMonth: Array<{ month: string; count: number }>;
    byWeekday: Array<{ weekday: number; count: number }>;
  };
  overdue: { buckets: StatsCount[]; readers: Array<LibStatsPerson & { books: number; maxDaysLate: number }> };
  returnConditions: StatsCount[];
  readersActivity: {
    topReaders: Array<LibStatsPerson & { borrowings: number }>;
    inactive: { count: number; sample: LibStatsPerson[] };
    byClass: Array<{ className: string | null; readers: number; borrowings: number; perReader: number }>;
  };
  books: {
    topBooks: Array<LibStatsBook & { count: number }>;
    topRated: Array<LibStatsBook & { readingLevel: string | null; average: number; ratings: number }>;
    categories: StatsCount[];
    levels: StatsCount[];
    highDemand: Array<LibStatsBook & { borrowings: number; copies: number; perCopy: number }>;
  };
  fines: {
    issuedCount: number;
    issuedAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    byStatus: StatsCount[];
    byType: Array<{ name: string; count: number; amount: number }>;
  };
  byAge: {
    bandYears: number;
    bands: Array<{ label: string | null; readers: number; borrowings: number; categories: StatsCount[]; levels: StatsCount[]; topBooks: Array<{ title: string; count: number }> }>;
  };
}
export interface LibraryStatisticsQuery {
  from?: string;
  to?: string;
  ageBandYears?: number;
  minRatings?: number;
}

export type MessageRecipientMode = 'all' | 'individual' | 'unpaid_fines' | 'overdue';

export interface MessageRecipients {
  mode: MessageRecipientMode;
  studentIds?: string[];
  dateFrom?: string;
  dateTo?: string;
}

export interface MessageTemplate {
  id?: string;
  name: string;
  title: string;
  bodyMarkdown: string;
}

export interface MessagePreview {
  recipientCount: number;
  sample: Array<{ code: string; name: string }>;
}

export interface MessageSendResult {
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  emailedCount: number;
}

export interface StudentImportReport {
  rows: StudentImportRow[];
  validCount: number;
  invalidCount: number;
  allValid: boolean;
}

export interface LibraryBorrowing {
  id: string;
  bookCopyId: string;
  studentId: string;
  status: BorrowingStatus;
  borrowedAt: string;
  dueAt: string;
  returnedAt: string | null;
  borrowedBy: string;
  returnedBy: string | null;
  comments?: string | null;
}

/** CirculationService.getCirculationHistory() — a copy's last N borrowings. */
export interface CopyCirculationHistoryEntry {
  id: string;
  studentId: string;
  studentCode: string;
  studentName: string | null;
  borrowedAt: string;
  dueAt: string;
  returnedAt: string | null;
  status: BorrowingStatus;
  comments: string | null;
  borrowedBy: string;
  returnedBy: string | null;
}

/** CirculationService.getBookCirculationHistory() — every reader who borrowed any copy of a book, most recent first (§2.1). */
export interface BookCirculationHistoryEntry {
  id: string;
  studentId: string;
  studentCode: string;
  studentName: string | null;
  bookCopyId: string;
  qrCode: string | null;
  borrowedAt: string;
  dueAt: string;
  returnedAt: string | null;
  status: BorrowingStatus;
}

export interface LibraryFineType {
  id: string;
  code: string;
  name: string;
  defaultAmount: string;
  isActive: boolean;
}

export interface LibraryFine {
  id: string;
  fineNumber: string;
  studentId: string;
  borrowingId: string | null;
  fineTypeId: string;
  status: FineStatus;
  amount: string;
  amountPaid: string;
  notes: string | null;
  createdBy: string;
  createdAt: string;
}

export interface CreateFineInput {
  studentId: string;
  fineTypeId: string;
  amount: number;
  borrowingId?: string;
  notes?: string;
  confirmDuplicate?: boolean;
}

export interface UpdateFineInput {
  amount?: number;
  notes?: string;
}

/** FinesService.findById()'s enrichment — book/return context a raw LibraryFine can't show on its own (it only stores borrowingId), and both createdBy/receivedBy resolved to real names. */
export interface FineBorrowingContext {
  bookTitle: string | null;
  qrCode: string | null;
  returnStatus: string | null;
  dueAt: string;
  returnedAt: string | null;
  daysLate: number;
}

/** Fines page's filter bar — all optional, combined with AND. */
export interface FineFilterInput {
  studentId?: string;
  /** Multi-select — sent to the backend as a comma-separated string (ListFinesDto). */
  status?: FineStatus[];
  fineTypeId?: string;
  dateFrom?: string;
  dateTo?: string;
  createdByName?: string;
  studentSearch?: string;
  amountMin?: number;
  amountMax?: number;
}

/** FinesService.list()'s enriched row — resolved reader/creator/fine-type names, never just raw ids. */
export interface EnrichedFine extends LibraryFine {
  createdByName: string | null;
  studentCode: string | null;
  studentName: string | null;
  fineTypeName: string | null;
}

export interface LibraryFineDetail extends LibraryFine {
  createdByName: string | null;
  transaction: LibraryFinancialTransaction | null;
  payments: (LibraryPayment & { receivedByName: string | null })[];
  borrowingContext: FineBorrowingContext | null;
}

/** Return dialog's inline extendable "add fine" checkbox. */
export interface ReturnFineInput {
  fineTypeId: string;
  amount: number;
  notes?: string;
  /** Record the fine AND its full payment in the same request (needs `finance.record_payment`). */
  paid?: boolean;
  paymentMethod?: PaymentMethod;
}

export interface ScanStudentResult {
  type: 'student';
  student: LibraryStudent & { name: string | null; email: string | null };
  activeBorrowingsCount: number;
}

export interface ScanBookCopyResult {
  type: 'book_copy';
  copy: { id: string; bookId: string; qrCode: string; status: string };
  book: { id: string; title: string } | null;
  activeBorrowing: LibraryBorrowing | null;
}

export interface ScanNotFoundResult {
  type: 'not_found';
  code: string;
}

export type ScanResult = ScanStudentResult | ScanBookCopyResult | ScanNotFoundResult;

export interface LoanPolicy {
  maxBooksPerStudent: number;
  loanPeriodDays: number;
  /** Late fine per `fineUnit`; decimals allowed. */
  finePerDay: number;
  fineUnit: 'day' | 'week';
  /** 0 = no limit. */
  maxFine: number;
}

export interface LibraryFinancialTransaction {
  id: string;
  fineId: string;
  transactionNumber: string;
  amount: string;
  createdAt: string;
}

export interface LibraryPayment {
  id: string;
  paymentNumber: string;
  transactionId: string;
  amount: string;
  paymentMethod: PaymentMethod;
  paidAt: string;
  receivedBy: string;
}

export interface LibraryReceipt {
  id: string;
  paymentId: string;
  receiptNumber: string;
  issuedAt: string;
}

/** Finance page's Payments tab filters — all optional, combined with AND. */
export interface PaymentFilterInput {
  dateFrom?: string;
  dateTo?: string;
  createdByName?: string;
  receivedByName?: string;
}

/** FinesService.listPayments()'s enriched row — resolved names + the fine it belongs to, never just the raw receivedBy UUID. */
export interface EnrichedPayment extends LibraryPayment {
  receivedByName: string | null;
  fineNumber: string;
  fineAmount: string;
  studentId: string;
  studentCode: string | null;
  studentName: string | null;
  createdBy: string;
  createdByName: string | null;
}

export interface DashboardStats {
  students: number;
  totalCopies: number;
  availableCopies: number;
  borrowedCopies: number;
  overdueBorrowings: number;
  unpaidFinesTotal: number;
  paidFinesTotal: number;
}

// --- Reservations (LIBRARY_CIRCULATION-D60) -----------------------------------------------

export type ReservationStatus = 'waiting' | 'ready' | 'fulfilled' | 'cancelled' | 'expired';

export interface Reservation {
  id: string;
  bookId: string;
  title: string;
  author: string | null;
  status: ReservationStatus;
  createdAt: string;
  /** Place in the queue (1 = next); null unless waiting. */
  position: number | null;
  /** Readers waiting ahead (position - 1); null unless waiting. */
  peopleAhead: number | null;
  /** When a copy is expected back for this place, when that can be said. */
  expectedReturn: { date: string; overdue: boolean } | null;
  /** For a ready reservation: the copy set aside and until when. */
  copyCode: string | null;
  holdExpiresAt: string | null;
  closedAt: string | null;
  /** Staff views only. */
  readerName?: string | null;
  readerCode?: string;
  studentId?: string;
}

export type ReserveBlock = 'no_copies' | 'available_now' | 'already_reserved' | 'limit_reached';

export interface BookReservationStatus {
  bookId: string;
  totalCopies: number;
  availableCopies: number;
  waitingCount: number;
  canReserve: boolean;
  blockReason: ReserveBlock | null;
  mine: Reservation | null;
  policy: { holdDays: number; maxPerReader: number };
}

export interface ReservationPolicy {
  holdDays: number;
  maxPerReader: number;
}

export type ReservationListFilter = 'open' | 'all' | ReservationStatus;

const BASE = '/api/library-circulation';

export const libraryCirculationApi = {
  // Scan / borrow / return
  scan: (code: string) => apiClient.post<ScanResult>(`${BASE}/scan`, { code }).then((r) => r.data),
  activeBorrowingForCopy: (copyId: string) =>
    apiClient.get<LibraryBorrowing>(`${BASE}/book-copies/${copyId}/active-borrowing`).then((r) => r.data),
  borrow: (studentId: string, bookCopyId: string, expectedReturnDate?: string, comments?: string) =>
    apiClient.post<LibraryBorrowing>(`${BASE}/borrow`, { studentId, bookCopyId, expectedReturnDate, comments }).then((r) => r.data),
  returnBorrowing: (borrowingId: string, returnStatus?: string, returnNotes?: string, returnedAt?: string, fine?: ReturnFineInput) =>
    apiClient
      .post<{
        borrowing: LibraryBorrowing;
        daysLate: number;
        lateFine: LibraryFine | null;
        recordedFine: LibraryFine | null;
        /** Set when the fine was paid in the same request. */
        finePayment?: { paymentNumber: string; receiptNumber: string; amount: string } | null;
        /** Set when the fine was created but its payment could not be recorded. */
        finePaymentError?: string | null;
        damageFine?: { suggested: boolean; reason: string };
      }>(`${BASE}/return`, { borrowingId, returnStatus, returnNotes, returnedAt, fine })
      .then((r) => r.data),
  extendLoan: (borrowingId: string, newDueDate: string) =>
    apiClient.post<LibraryBorrowing>(`${BASE}/extend`, { borrowingId, newDueDate }).then((r) => r.data),

  // Borrowings status page (user request: track borrowed-book status, overdue-by-days)
  listBorrowings: (filter: BorrowingFilterInput = {}) => {
    const params = {
      ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== undefined && v !== '')),
      overdueOnly: filter.overdueOnly ? 'true' : undefined,
    };
    return apiClient.get<BorrowingListRow[]>(`${BASE}/borrowings`, { params }).then((r) => r.data);
  },

  // History (§2.1/§2.2, docs/LIBRARY_IMPROVEMENTS.md)
  getCopyCirculationHistory: (copyId: string, limit = 10) =>
    apiClient.get<CopyCirculationHistoryEntry[]>(`${BASE}/copies/${copyId}/circulation-history`, { params: { limit } }).then((r) => r.data),
  getBookCirculationHistory: (bookId: string, limit = 10, studentId?: string) =>
    apiClient.get<BookCirculationHistoryEntry[]>(`${BASE}/books/${bookId}/circulation-history`, { params: { limit, studentId } }).then((r) => r.data),

  // Students
  searchBookCopies: (q: string) =>
    apiClient.get<BookCopySearchResult[]>(`${BASE}/book-copies/search`, { params: { q } }).then((r) => r.data),
  getStudentIncidents: (id: string) => apiClient.get<StudentIncidents>(`${BASE}/students/${id}/incidents`).then((r) => r.data),
  listStudentsPaged: (query: StudentListQuery) => {
    // Drop blank/"all" filters so the URL stays clean and the server applies no filter for them.
    const params = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== '' && v !== undefined && v !== 'all'));
    return apiClient.get<StudentListPage>(`${BASE}/students/paged`, { params }).then((r) => r.data);
  },
  listStudentsForCards: () => apiClient.get<LibraryStudent[]>(`${BASE}/students/print-cards`).then((r) => r.data),
  listStudents: () => apiClient.get<LibraryStudent[]>(`${BASE}/students`).then((r) => r.data),
  searchStudents: (q: string) => apiClient.get<StudentSearchResult[]>(`${BASE}/students/search`, { params: { q } }).then((r) => r.data),
  getActiveBorrowingsForStudent: (studentId: string) =>
    apiClient.get<ActiveBorrowingForStudent[]>(`${BASE}/students/${studentId}/active-borrowings`).then((r) => r.data),
  getStudent: (id: string) => apiClient.get<LibraryStudentDetail>(`${BASE}/students/${id}`).then((r) => r.data),
  getStudentReadingHistory: (id: string) =>
    apiClient.get<(LibraryBorrowing & BookInfo)[]>(`${BASE}/students/${id}/reading-history`).then((r) => r.data),
  getStudentActionHistory: (id: string) => apiClient.get<StudentActionHistoryEntry[]>(`${BASE}/students/${id}/action-history`).then((r) => r.data),
  createStudent: (dto: CreateStudentInput) => apiClient.post<CreatedStudent>(`${BASE}/students`, dto).then((r) => r.data),
  updateStudent: (id: string, dto: UpdateStudentInput) =>
    apiClient.patch<UpdatedStudent>(`${BASE}/students/${id}`, dto).then((r) => r.data),
  peekNextStudentCode: () => apiClient.get<{ code: string }>(`${BASE}/students/next-code`).then((r) => r.data.code),
  exportStudents: () => apiClient.get<Blob>(`${BASE}/students/export`, { responseType: 'blob' }).then((r) => r.data),
  importStudentsPreview: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiClient.post<StudentImportReport>(`${BASE}/students/import/preview`, form).then((r) => r.data);
  },
  importStudentsCommit: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiClient.post<StudentImportReport>(`${BASE}/students/import`, form).then((r) => r.data);
  },
  removeStudent: (id: string) => apiClient.delete<void>(`${BASE}/students/${id}`).then((r) => r.data),

  // Fines / finance
  listFineTypes: () => apiClient.get<LibraryFineType[]>(`${BASE}/fine-types`).then((r) => r.data),
  listFines: (filter: FineFilterInput = {}) => {
    // `status` is sent as ONE comma-joined query value (`?status=unpaid,partially_paid`),
    // not a repeated-key array — matches ListFinesDto's own `@Transform` (splits on ','),
    // and keeps the dashboard's deep-link URLs (e.g. `?status=unpaid,partially_paid`)
    // working identically whether built here or typed by hand.
    const { status, ...rest } = filter;
    const params: Record<string, unknown> = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== ''));
    if (status && status.length > 0) params.status = status.join(',');
    return apiClient.get<{ fines: EnrichedFine[]; totalAmount: number }>(`${BASE}/fines`, { params }).then((r) => r.data);
  },
  getFine: (id: string) => apiClient.get<LibraryFineDetail>(`${BASE}/fines/${id}`).then((r) => r.data),
  createFine: (dto: CreateFineInput) => apiClient.post<LibraryFine>(`${BASE}/fines`, dto).then((r) => r.data),
  /** Editable while unpaid/partially_paid, under the same permission that creates a fine. */
  updateFine: (id: string, dto: UpdateFineInput) => apiClient.patch<LibraryFine>(`${BASE}/fines/${id}`, dto).then((r) => r.data),
  /** Editing an already-fully-paid fine — a distinct, more privileged permission than updateFine above. */
  updateFineAfterPayment: (id: string, dto: UpdateFineInput) =>
    apiClient.patch<LibraryFine>(`${BASE}/fines/${id}/after-payment`, dto).then((r) => r.data),
  waiveFine: (id: string) => apiClient.post<LibraryFine>(`${BASE}/fines/${id}/waive`).then((r) => r.data),
  recordPayment: (fineId: string, amount: number, paymentMethod: PaymentMethod) =>
    apiClient
      .post<{ payment: LibraryPayment; receipt: LibraryReceipt; fine: LibraryFine }>(`${BASE}/fines/${fineId}/payments`, {
        amount,
        paymentMethod,
      })
      .then((r) => r.data),
  listTransactions: () => apiClient.get<LibraryFinancialTransaction[]>(`${BASE}/finance/transactions`).then((r) => r.data),
  listPayments: (filter: PaymentFilterInput = {}) => {
    const params = Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== undefined && v !== ''));
    return apiClient
      .get<{ payments: EnrichedPayment[]; totalAmount: number }>(`${BASE}/finance/payments`, { params })
      .then((r) => r.data);
  },
  exportPayments: (filter: PaymentFilterInput = {}) => {
    const params = Object.fromEntries(Object.entries(filter).filter(([, v]) => v !== undefined && v !== ''));
    return apiClient.get<Blob>(`${BASE}/finance/payments/export`, { params, responseType: 'blob' }).then((r) => r.data);
  },

  // Dashboard
  getDashboardStats: () => apiClient.get<DashboardStats>(`${BASE}/dashboard`).then((r) => r.data),
  getOverdueBorrowings: (params: OverdueQuery) =>
    apiClient.get<OverdueResult>(`${BASE}/dashboard/overdue`, { params }).then((r) => r.data),

  // Statistics
  getStatistics: (query: LibraryStatisticsQuery) => apiClient.get<LibraryStatisticsData>(`${BASE}/statistics`, { params: query }).then((r) => r.data),

  // Messages to readers
  listMessageTemplates: () => apiClient.get<MessageTemplate[]>(`${BASE}/messages/templates`).then((r) => r.data),
  saveMessageTemplates: (templates: MessageTemplate[]) =>
    apiClient.put<MessageTemplate[]>(`${BASE}/messages/templates`, { templates }).then((r) => r.data),
  searchMessageReaders: (q: string) =>
    apiClient.get<StudentSearchResult[]>(`${BASE}/messages/readers/search`, { params: { q } }).then((r) => r.data),
  previewMessage: (recipients: MessageRecipients) => apiClient.post<MessagePreview>(`${BASE}/messages/preview`, { recipients }).then((r) => r.data),
  sendMessage: (dto: { recipients: MessageRecipients; title: string; bodyMarkdown: string; sendEmail: boolean }) =>
    apiClient.post<MessageSendResult>(`${BASE}/messages/send`, dto).then((r) => r.data),

  // Settings
  // Reservations
  listMyReservations: () => apiClient.get<Reservation[]>(`${BASE}/reservations/mine`).then((r) => r.data),
  cancelMyReservation: (id: string) => apiClient.post<Reservation>(`${BASE}/reservations/mine/${id}/cancel`).then((r) => r.data),
  listReservations: (params: { status?: ReservationListFilter; search?: string }) => apiClient.get<Reservation[]>(`${BASE}/reservations`, { params }).then((r) => r.data),
  reserveForReader: (studentId: string, bookId: string) => apiClient.post<Reservation>(`${BASE}/reservations/for-reader`, { studentId, bookId }).then((r) => r.data),
  cancelReservation: (id: string) => apiClient.post<Reservation>(`${BASE}/reservations/${id}/cancel`).then((r) => r.data),
  getReservationPolicy: () => apiClient.get<ReservationPolicy>(`${BASE}/settings/reservation-policy`).then((r) => r.data),
  updateReservationPolicy: (dto: ReservationPolicy) => apiClient.put<ReservationPolicy>(`${BASE}/settings/reservation-policy`, dto).then((r) => r.data),

  getLoanPolicy: () => apiClient.get<LoanPolicy>(`${BASE}/settings/loan-policy`).then((r) => r.data),
  getReaderCardSettings: () => apiClient.get<{ headerText: string }>(`${BASE}/settings/reader-card`).then((r) => r.data),
  updateReaderCardSettings: (dto: { headerText: string }) => apiClient.put<{ headerText: string }>(`${BASE}/settings/reader-card`, dto).then((r) => r.data),
  updateLoanPolicy: (dto: LoanPolicy) => apiClient.put<LoanPolicy>(`${BASE}/settings/loan-policy`, dto).then((r) => r.data),
};

/** Mirrors library_catalog/frontend/api.ts's own copy of this helper (that one in turn mirrors apps/web/src/shared/api/users.ts) — small enough, and domain-specific enough, that each module keeps its own rather than importing across module boundaries. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
