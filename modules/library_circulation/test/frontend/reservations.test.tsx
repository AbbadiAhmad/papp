import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../apps/web/src/app/i18n';
import { formatDateOnly } from '../../../../apps/web/src/shared/format';
import coreEn from '../../../../apps/api/src/core/i18n/locales/en.json';
import circEn from '../../locales/en.json';

const api = vi.hoisted(() => ({ listMyReservations: vi.fn(), cancelMyReservation: vi.fn(), listReservations: vi.fn(), cancelReservation: vi.fn(), reserveForReader: vi.fn() }));

vi.mock('../../frontend/api', async (importOriginal) => ({ ...(await importOriginal<object>()), libraryCirculationApi: api }));
vi.mock('../../../../apps/web/src/app/LanguageContext', () => ({ useLanguage: () => ({ language: 'en', direction: 'ltr' }) }));
vi.mock('../../../../apps/web/src/shared/permissions', () => ({
  Can: ({ children }: { children: unknown }) => children,
  usePermission: () => true,
  useHasPermission: () => () => true,
  useGatedCall: () => (_c: string, fn: () => unknown) => fn(),
}));

import { MyReservationsPage } from '../../frontend/pages/MyReservationsPage';
import { ReservationsPage } from '../../frontend/pages/ReservationsPage';

const reservation = (extra: Record<string, unknown> = {}) => ({
  id: 'r1', bookId: 'b1', title: 'Dune', author: 'Herbert', status: 'waiting', createdAt: '2026-11-01T10:00:00Z',
  position: 1, peopleAhead: 0, expectedReturn: { date: '2026-12-05T00:00:00Z', overdue: false }, copyCode: null, holdExpiresAt: null, closedAt: null, ...extra,
});

const D = (iso: string) => formatDateOnly(iso, 'en');

beforeAll(async () => {
  i18n.addResourceBundle('en', 'translation', coreEn, true, true);
  i18n.addResourceBundle('en', 'translation', circEn, true, true);
  await i18n.changeLanguage('en');
});
beforeEach(() => vi.clearAllMocks());

describe('MyReservationsPage', () => {
  it('shows each open reservation with its place or expected date, and the held copy', async () => {
    api.listMyReservations.mockResolvedValue([
      reservation({ id: 'a', title: 'Dune', position: 1 }),
      reservation({ id: 'b', title: 'Emma', position: 3, peopleAhead: 2, expectedReturn: null }),
      reservation({ id: 'c', title: 'Heidi', status: 'ready', position: null, copyCode: 'B9', holdExpiresAt: '2026-12-09T10:00:00Z', expectedReturn: null }),
    ]);
    render(<MemoryRouter><MyReservationsPage /></MemoryRouter>);
    await screen.findByText('Dune');
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('You are next in line.');
    expect(rows[0]).toHaveTextContent(`The book is expected back around ${D('2026-12-05T00:00:00Z')}.`);
    expect(rows[1]).toHaveTextContent('You are number 3 in the queue.');
    expect(rows[1]).toHaveTextContent('Readers ahead of you: 2.');
    expect(rows[1]).not.toHaveTextContent('expected back');
    expect(rows[2]).toHaveTextContent(`A copy is ready for you (copy B9). It is held until ${D('2026-12-09T10:00:00Z')}.`);
  });

  it('closed reservations have no cancel button; open ones ask before cancelling', async () => {
    api.listMyReservations.mockResolvedValue([reservation({ id: 'a' }), reservation({ id: 'z', title: 'Old', status: 'cancelled', position: null, expectedReturn: null })]);
    api.cancelMyReservation.mockResolvedValue({});
    render(<MemoryRouter><MyReservationsPage /></MemoryRouter>);
    await screen.findByText('Dune');
    expect(screen.getAllByRole('button', { name: 'Cancel reservation' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel reservation' }));
    expect(await screen.findByText(/Cancel your reservation of "Dune"\?/)).toBeInTheDocument();
    expect(api.cancelMyReservation).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel reservation' }));
    await waitFor(() => expect(api.cancelMyReservation).toHaveBeenCalledWith('a'));
  });

  it('says so when there are none', async () => {
    api.listMyReservations.mockResolvedValue([]);
    render(<MemoryRouter><MyReservationsPage /></MemoryRouter>);
    expect(await screen.findByText(/You have no reservations/)).toBeInTheDocument();
  });
});

describe('ReservationsPage (staff)', () => {
  const staffRow = (extra: Record<string, unknown> = {}) => reservation({ readerName: 'Aisha', readerCode: 'R000001', studentId: 's1', ...extra });

  it('lists who waits for what, with place and held copy, and filters on the server', async () => {
    api.listReservations.mockResolvedValue([staffRow({ id: 'a', position: 2 }), staffRow({ id: 'b', title: 'Emma', status: 'ready', position: null, copyCode: 'B9', holdExpiresAt: '2026-12-09T10:00:00Z' })]);
    render(<MemoryRouter><ReservationsPage /></MemoryRouter>);
    await screen.findByText('Dune');
    expect(screen.getByText('Number 2 in the queue')).toBeInTheDocument();
    expect(screen.getByText(`Copy B9 held until ${D('2026-12-09T10:00:00Z')}`)).toBeInTheDocument();
    expect(api.listReservations).toHaveBeenCalledWith({ status: 'open', search: undefined });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Show' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Expired' }));
    await waitFor(() => expect(api.listReservations).toHaveBeenLastCalledWith({ status: 'expired', search: undefined }));
  });

  it('cancels a reservation after confirmation, naming the reader', async () => {
    api.listReservations.mockResolvedValue([staffRow({ id: 'a' })]);
    api.cancelReservation.mockResolvedValue({});
    render(<MemoryRouter><ReservationsPage /></MemoryRouter>);
    await screen.findByText('Dune');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel reservation' }));
    expect(await screen.findByText(/Cancel the reservation of "Dune" for Aisha\?/)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel reservation' }));
    await waitFor(() => expect(api.cancelReservation).toHaveBeenCalledWith('a'));
  });

  it('says so when nothing matches', async () => {
    api.listReservations.mockResolvedValue([]);
    render(<MemoryRouter><ReservationsPage /></MemoryRouter>);
    expect(await screen.findByText('No reservations match.')).toBeInTheDocument();
  });
});
