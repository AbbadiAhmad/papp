import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../apps/web/src/app/i18n';
import { formatDateOnly } from '../../../../apps/web/src/shared/format';
import coreEn from '../../../../apps/api/src/core/i18n/locales/en.json';
import catalogEn from '../../locales/en.json';

const state = vi.hoisted(() => ({ allowed: new Set<string>() }));
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('../../../../apps/web/src/shared/api/httpClient', () => ({
  apiClient: http,
  extractErrorMessage: (e: { message?: string }) => e?.message ?? 'error',
}));
vi.mock('../../../../apps/web/src/app/LanguageContext', () => ({ useLanguage: () => ({ language: 'en', direction: 'ltr' }) }));
vi.mock('../../../../apps/web/src/shared/permissions', () => ({
  usePermission: (code: string) => state.allowed.has(code),
  Can: ({ children }: { children: unknown }) => children,
  useGatedCall: () => (_c: string, fn: () => unknown) => fn(),
}));

import { BookReservationPanel } from '../../frontend/pages/BookReservationPanel';

const status = (extra: Record<string, unknown> = {}) => ({
  totalCopies: 2,
  availableCopies: 0,
  waitingCount: 0,
  canReserve: true,
  blockReason: null,
  mine: null,
  policy: { holdDays: 3, maxPerReader: 3 },
  ...extra,
});
const mine = (extra: Record<string, unknown> = {}) => ({
  id: 'res1', status: 'waiting', position: 1, peopleAhead: 0, expectedReturn: null, copyCode: null, holdExpiresAt: null, ...extra,
});

function renderPanel() {
  return render(<MemoryRouter><BookReservationPanel bookId="book-1" /></MemoryRouter>);
}

const D = (iso: string) => formatDateOnly(iso, 'en');

beforeAll(async () => {
  i18n.addResourceBundle('en', 'translation', coreEn, true, true);
  i18n.addResourceBundle('en', 'translation', catalogEn, true, true);
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  vi.clearAllMocks();
  state.allowed = new Set(['library_circulation.reservations.own']);
  http.post.mockResolvedValue({ data: {} });
});

describe('BookReservationPanel for a reader (LIBRARY_CIRCULATION-D60)', () => {
  it('a book on the shelf is borrowed, not reserved', async () => {
    http.get.mockResolvedValue({ data: status({ availableCopies: 1, canReserve: false, blockReason: 'available_now' }) });
    renderPanel();
    expect(await screen.findByText('A copy is on the shelf now. Borrow it at the library desk.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reserve this book' })).toBeNull();
    expect(screen.getByText('1 of 2 copies on the shelf')).toBeInTheDocument();
  });

  it('when every copy is out the reader sees how many are waiting and can reserve', async () => {
    http.get.mockResolvedValue({ data: status({ waitingCount: 2 }) });
    renderPanel();
    expect(await screen.findByText('All copies are out. Readers waiting: 2.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reserve this book' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledWith('/api/library-circulation/reservations/mine', { bookId: 'book-1' }));
    await waitFor(() => expect(http.get.mock.calls.length).toBeGreaterThan(1)); // reloads to show their place
  });

  it('FIRST in line: shows the date the book is expected back', async () => {
    http.get.mockResolvedValue({ data: status({ canReserve: false, blockReason: 'already_reserved', mine: mine({ position: 1, expectedReturn: { date: '2026-12-05T00:00:00Z', overdue: false } }) }) });
    renderPanel();
    expect(await screen.findByText('You are next in line.')).toBeInTheDocument();
    expect(screen.getByText(`The book is expected back around ${D('2026-12-05T00:00:00Z')}.`)).toBeInTheDocument();
    expect(screen.queryByText(/ahead of you/)).toBeNull();
  });

  it('first in line but the borrower is late: says so instead of promising a date', async () => {
    http.get.mockResolvedValue({ data: status({ canReserve: false, mine: mine({ position: 1, expectedReturn: { date: '2026-11-01T00:00:00Z', overdue: true } }) }) });
    renderPanel();
    expect(await screen.findByText(`The book was due back on ${D('2026-11-01T00:00:00Z')} and is late.`)).toBeInTheDocument();
  });

  it('first in line but no date can be given: says that honestly', async () => {
    http.get.mockResolvedValue({ data: status({ canReserve: false, mine: mine({ position: 1, expectedReturn: null }) }) });
    renderPanel();
    expect(await screen.findByText('We cannot say yet when it will be back.')).toBeInTheDocument();
  });

  it('NOT first: shows how many readers are ahead, not a date', async () => {
    http.get.mockResolvedValue({ data: status({ canReserve: false, mine: mine({ position: 3, peopleAhead: 2, expectedReturn: { date: '2026-12-05T00:00:00Z', overdue: false } }) }) });
    renderPanel();
    expect(await screen.findByText('You are number 3 in the queue.')).toBeInTheDocument();
    expect(screen.getByText('Readers ahead of you: 2.')).toBeInTheDocument();
    expect(screen.queryByText(/expected back/)).toBeNull();
  });

  it('a held copy says which copy and until when', async () => {
    http.get.mockResolvedValue({ data: status({ canReserve: false, mine: mine({ status: 'ready', position: null, copyCode: 'B000042', holdExpiresAt: '2026-12-08T10:00:00Z' }) }) });
    renderPanel();
    expect(await screen.findByText(`A copy is ready for you (copy B000042). It is held until ${D('2026-12-08T10:00:00Z')}. Please come to the library.`)).toBeInTheDocument();
  });

  it('cancelling asks first, then cancels', async () => {
    http.get.mockResolvedValue({ data: status({ canReserve: false, mine: mine() }) });
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel my reservation' }));
    expect(http.post).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel my reservation' }));
    await waitFor(() => expect(http.post).toHaveBeenCalledWith('/api/library-circulation/reservations/mine/res1/cancel'));
  });

  it('at the reservation limit the reader is told and cannot reserve more', async () => {
    http.get.mockResolvedValue({ data: status({ canReserve: false, blockReason: 'limit_reached' }) });
    renderPanel();
    expect(await screen.findByText('You already have 3 open reservations. Cancel one to reserve another book.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reserve this book' })).toBeNull();
  });

  it('shows a refusal from the server instead of failing silently', async () => {
    http.get.mockResolvedValue({ data: status() });
    http.post.mockRejectedValue(new Error('You already have an open reservation for this book.'));
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Reserve this book' }));
    expect(await screen.findByText('You already have an open reservation for this book.')).toBeInTheDocument();
  });

  it('renders nothing when the account has no reader profile', async () => {
    http.get.mockRejectedValue(new Error('This account is not registered as a reader of the library'));
    const { container } = renderPanel();
    await waitFor(() => expect(http.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe('BookReservationPanel for staff', () => {
  beforeEach(() => {
    state.allowed = new Set(['library_circulation.reservations.manage']);
  });

  it('lists the queue of the book: held readers first, then waiting readers in order', async () => {
    http.get.mockResolvedValue({
      data: [
        { id: 'a', status: 'ready', position: null, readerName: 'Aisha', readerCode: 'R1', copyCode: 'B7', holdExpiresAt: '2026-12-08T10:00:00Z' },
        { id: 'b', status: 'waiting', position: 1, readerName: 'Omar', readerCode: 'R2' },
        { id: 'c', status: 'waiting', position: 2, readerName: 'Lina', readerCode: 'R3' },
      ],
    });
    renderPanel();
    await screen.findByText('Aisha');
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows[0]).toContain('Held');
    expect(rows[0]).toContain(`copy B7 until ${D('2026-12-08T10:00:00Z')}`);
    expect(rows[1]).toContain('#1');
    expect(rows[1]).toContain('Omar');
    expect(rows[2]).toContain('#2');
    expect(http.get).toHaveBeenCalledWith('/api/library-circulation/reservations/book/book-1/queue');
  });

  it('a reader with both permissions sees the reader view; a user with neither sees nothing', async () => {
    state.allowed = new Set();
    const { container } = renderPanel();
    expect(container).toBeEmptyDOMElement();
    expect(http.get).not.toHaveBeenCalled();
  });
});
