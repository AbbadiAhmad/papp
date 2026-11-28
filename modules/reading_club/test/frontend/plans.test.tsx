import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from '../../../../apps/web/src/app/i18n';
import coreEn from '../../../../apps/api/src/core/i18n/locales/en.json';
import clubEn from '../../locales/en.json';

const state = vi.hoisted(() => ({ allowed: new Set<string>() }));
const api = vi.hoisted(() => ({
  getGroupPlan: vi.fn(),
  addToGroupPlan: vi.fn(),
  reorderGroupPlan: vi.fn(),
  removeFromGroupPlan: vi.fn(),
  getReaderPlan: vi.fn(),
  createReaderPlan: vi.fn(),
  deleteReaderPlan: vi.fn(),
  addToReaderPlan: vi.fn(),
  reorderReaderPlan: vi.fn(),
  removeFromReaderPlan: vi.fn(),
  searchPlanBooks: vi.fn(),
  getPlanDemand: vi.fn(),
}));

vi.mock('../../frontend/api', async (importOriginal) => ({ ...(await importOriginal<object>()), readingClubApi: api }));
vi.mock('../../../../apps/web/src/app/LanguageContext', () => ({ useLanguage: () => ({ language: 'en', direction: 'ltr' }) }));
vi.mock('../../../../apps/web/src/shared/permissions', () => ({
  Can: ({ permission, children }: { permission: string; children: unknown }) => (state.allowed.has(permission) ? children : null),
  usePermission: (code: string) => state.allowed.has(code),
  useHasPermission: () => (code: string) => state.allowed.has(code),
  useGatedCall: () => (_code: string, fn: () => unknown) => fn(),
}));

import { DemandPanel } from '../../frontend/pages/DemandPanel';
import { GroupPlanPanel } from '../../frontend/pages/GroupPlanPanel';
import { ReaderPlanCard } from '../../frontend/pages/ReaderPlanCard';

const book = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, title, author: 'Author', category: null, readingLevel: 'A1', pageCount: null, totalCopies: 3, availableCopies: 2, ...extra });

const groupPlan = (extra: Record<string, unknown> = {}) => ({
  group: { id: 'g1', name: 'Eagles', episodeId: 'ep1', episodeName: 'Season 1', isCurrentEpisode: true },
  readerPlanCount: 4,
  items: [
    { id: 'i1', position: 1, addedAt: '2026-09-01', readerCount: 4, book: book('b1', 'Dune') },
    { id: 'i2', position: 2, addedAt: '2026-09-01', readerCount: 3, book: book('b2', 'Emma') },
    { id: 'i3', position: 3, addedAt: '2026-09-01', readerCount: 2, book: book('b3', 'Heidi') },
  ],
  ...extra,
});

beforeAll(async () => {
  i18n.addResourceBundle('en', 'translation', coreEn, true, true);
  i18n.addResourceBundle('en', 'translation', clubEn, true, true);
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  vi.clearAllMocks();
  state.allowed = new Set(['reading_club.plans.view', 'reading_club.plans.manage']);
  api.searchPlanBooks.mockResolvedValue([book('b9', 'Matilda')]);
});

describe('GroupPlanPanel', () => {
  it('lists the books in order with their copies and how many readers hold them', async () => {
    api.getGroupPlan.mockResolvedValue(groupPlan());
    render(<MemoryRouter><GroupPlanPanel groupId="g1" /></MemoryRouter>);
    await screen.findByText('Dune');
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(rows[0]).toContain('Dune');
    expect(rows[1]).toContain('Emma');
    expect(rows[2]).toContain('Heidi');
    expect(rows[0]).toContain('2 of 3 copies on the shelf');
    expect(rows[0]).toContain('4 readers');
  });

  it('moves a book down by sending the whole new order', async () => {
    api.getGroupPlan.mockResolvedValue(groupPlan());
    api.reorderGroupPlan.mockResolvedValue(groupPlan());
    render(<MemoryRouter><GroupPlanPanel groupId="g1" /></MemoryRouter>);
    await screen.findByText('Dune');
    const first = screen.getAllByRole('listitem')[0];
    fireEvent.click(within(first).getByRole('button', { name: 'Move down' }));
    await waitFor(() => expect(api.reorderGroupPlan).toHaveBeenCalledWith('g1', ['i2', 'i1', 'i3']));
  });

  it('cannot move the first book up or the last book down', async () => {
    api.getGroupPlan.mockResolvedValue(groupPlan());
    render(<MemoryRouter><GroupPlanPanel groupId="g1" /></MemoryRouter>);
    await screen.findByText('Dune');
    const rows = screen.getAllByRole('listitem');
    expect(within(rows[0]).getByRole('button', { name: 'Move up' })).toBeDisabled();
    expect(within(rows[2]).getByRole('button', { name: 'Move down' })).toBeDisabled();
  });

  it('adds a chosen book at an optional position and reports how many readers received it', async () => {
    api.getGroupPlan.mockResolvedValue(groupPlan());
    api.addToGroupPlan.mockResolvedValue({ item: {}, addedToReaders: 2 });
    render(<MemoryRouter><GroupPlanPanel groupId="g1" /></MemoryRouter>);
    await screen.findByText('Dune');
    const search = screen.getByLabelText('Search the catalog (title or author)');
    fireEvent.focus(search);
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: /Matilda/ }));
    fireEvent.change(screen.getByLabelText('Position (optional)'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to plan' }));
    await waitFor(() => expect(api.addToGroupPlan).toHaveBeenCalledWith('g1', { bookId: 'b9', position: 3 }));
    expect(await screen.findByText('Added. It was also added to 2 reader plans.')).toBeInTheDocument();
  });

  it('rejects an invalid position before sending anything', async () => {
    api.getGroupPlan.mockResolvedValue(groupPlan());
    render(<MemoryRouter><GroupPlanPanel groupId="g1" /></MemoryRouter>);
    await screen.findByText('Dune');
    fireEvent.change(screen.getByLabelText('Position (optional)'), { target: { value: '0' } });
    expect(screen.getByText('Use a whole number from 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to plan' })).toBeDisabled();
  });

  it('warns how many readers lose the book before removing it', async () => {
    api.getGroupPlan.mockResolvedValue(groupPlan());
    api.removeFromGroupPlan.mockResolvedValue({ removedFromReaders: 3 });
    render(<MemoryRouter><GroupPlanPanel groupId="g1" /></MemoryRouter>);
    await screen.findByText('Emma');
    fireEvent.click(within(screen.getAllByRole('listitem')[1]).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText(/Remove "Emma" from the group plan\? It will also be removed from the plans of 3 readers/)).toBeInTheDocument();
    expect(api.removeFromGroupPlan).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.removeFromGroupPlan).toHaveBeenCalledWith('g1', 'i2'));
    expect(await screen.findByText('Removed. It was also removed from 3 reader plans.')).toBeInTheDocument();
  });

  it('is view-only without the manage permission', async () => {
    state.allowed = new Set(['reading_club.plans.view']);
    api.getGroupPlan.mockResolvedValue(groupPlan());
    render(<MemoryRouter><GroupPlanPanel groupId="g1" /></MemoryRouter>);
    await screen.findByText('Dune');
    expect(screen.queryByRole('button', { name: 'Add to plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('is read-only for a closed season', async () => {
    api.getGroupPlan.mockResolvedValue(groupPlan({ group: { id: 'g1', name: 'Eagles', episodeId: 'old', episodeName: 'Season 0', isCurrentEpisode: false } }));
    render(<MemoryRouter><GroupPlanPanel groupId="g1" /></MemoryRouter>);
    await screen.findByText('Dune');
    expect(screen.getByText('This season is closed, so its plans can only be viewed.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add to plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });
});

describe('ReaderPlanCard', () => {
  const membership = { groupId: 'g1', groupName: 'Eagles', episodeId: 'ep1' };
  const episode = { id: 'ep1', name: 'Season 1', isCurrent: true };

  it('creates the plan starting at the chosen group-plan book', async () => {
    api.getReaderPlan.mockResolvedValue({ membership, episode, groupPlanSize: 3, plan: null, items: [] });
    api.getGroupPlan.mockResolvedValue(groupPlan());
    api.createReaderPlan.mockResolvedValue({ id: 'p1', copiedBooks: 2 });
    render(<MemoryRouter><ReaderPlanCard studentId="s1" /></MemoryRouter>);
    await screen.findByText('This reader has no reading plan yet.');
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Start at book' }));
    fireEvent.click(await screen.findByRole('option', { name: '2. Emma' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create plan from the group plan' }));
    await waitFor(() => expect(api.createReaderPlan).toHaveBeenCalledWith('s1', 'i2'));
  });

  it('shows read and next books, and which books are only for this reader', async () => {
    api.getReaderPlan.mockResolvedValue({
      membership,
      episode,
      groupPlanSize: 3,
      plan: { id: 'p1', groupId: 'g1', detached: false, fromBeginning: false, startBookTitle: 'Emma', createdAt: '2026-09-02' },
      items: [
        { id: 'r1', position: 1, source: 'group', read: true, isNext: false, book: book('b2', 'Emma') },
        { id: 'r2', position: 2, source: 'reader', read: false, isNext: true, book: book('b9', 'Matilda') },
        { id: 'r3', position: 3, source: 'group', read: false, isNext: false, book: book('b3', 'Heidi') },
      ],
    });
    render(<MemoryRouter><ReaderPlanCard studentId="s1" /></MemoryRouter>);
    await screen.findByText('Started at "Emma" in the group plan.');
    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Read');
    expect(rows[1]).toHaveTextContent('Next');
    expect(rows[1]).toHaveTextContent('Only for this reader');
    expect(rows[2]).not.toHaveTextContent('Next');
  });

  it("reorders and removes books for this reader only", async () => {
    api.getReaderPlan.mockResolvedValue({
      membership,
      episode,
      groupPlanSize: 2,
      plan: { id: 'p1', groupId: 'g1', detached: false, fromBeginning: true, startBookTitle: 'Dune', createdAt: '2026-09-02' },
      items: [
        { id: 'r1', position: 1, source: 'group', read: false, isNext: true, book: book('b1', 'Dune') },
        { id: 'r2', position: 2, source: 'group', read: false, isNext: false, book: book('b2', 'Emma') },
      ],
    });
    api.reorderReaderPlan.mockResolvedValue({});
    api.removeFromReaderPlan.mockResolvedValue(undefined);
    render(<MemoryRouter><ReaderPlanCard studentId="s1" /></MemoryRouter>);
    await screen.findByText('Dune');
    fireEvent.click(within(screen.getAllByRole('listitem')[1]).getByRole('button', { name: 'Move up' }));
    await waitFor(() => expect(api.reorderReaderPlan).toHaveBeenCalledWith('s1', ['r2', 'r1']));
    fireEvent.click(within(screen.getAllByRole('listitem')[0]).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText("Remove this book from this reader's plan only? The group plan is not changed.")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.removeFromReaderPlan).toHaveBeenCalledWith('s1', 'r1'));
    expect(api.removeFromGroupPlan).not.toHaveBeenCalled();
  });

  it('warns when the reader moved to another group', async () => {
    api.getReaderPlan.mockResolvedValue({
      membership,
      episode,
      groupPlanSize: 1,
      plan: { id: 'p1', groupId: 'old', detached: true, fromBeginning: true, startBookTitle: null, createdAt: '2026-09-02' },
      items: [],
    });
    render(<MemoryRouter><ReaderPlanCard studentId="s1" /></MemoryRouter>);
    expect(await screen.findByText(/moved to another group after this plan was made/)).toBeInTheDocument();
  });

  it('renders nothing for a reader without a group', async () => {
    api.getReaderPlan.mockResolvedValue({ membership: null, episode, groupPlanSize: 0, plan: null, items: [] });
    const { container } = render(<MemoryRouter><ReaderPlanCard studentId="s1" /></MemoryRouter>);
    await waitFor(() => expect(api.getReaderPlan).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe('DemandPanel', () => {
  const row = (extra: Record<string, unknown>) => ({
    bookId: 'b', title: 'Book', author: null, category: null, readingLevel: null,
    nextReaders: 1, nextReaderNames: ['Aisha'], soonReaders: 2, totalCopies: 3, availableCopies: 2, groups: ['Eagles'], status: 'ok', ...extra,
  });

  it('shows each book with its status and flags the ones that need early reservation', async () => {
    api.getPlanDemand.mockResolvedValue({
      episode: { id: 'ep1', name: 'Season 1', isCurrent: true },
      lookahead: 3,
      rows: [
        row({ bookId: 'a', title: 'Dune', soonReaders: 5, totalCopies: 1, availableCopies: 1, status: 'short' }),
        row({ bookId: 'b', title: 'Emma', soonReaders: 3, totalCopies: 4, availableCopies: 2, status: 'tight' }),
        row({ bookId: 'c', title: 'Heidi', status: 'ok' }),
      ],
    });
    render(<MemoryRouter><DemandPanel episodeId="" /></MemoryRouter>);
    await screen.findByText('Dune');
    expect(screen.getByText('2 books need attention: reserve or buy them early.')).toBeInTheDocument();
    expect(screen.getByText('Not enough')).toBeInTheDocument();
    expect(screen.getByText('Tight')).toBeInTheDocument();
    expect(screen.getByText('Enough')).toBeInTheDocument();
    expect(api.getPlanDemand).toHaveBeenCalledWith({ episodeId: undefined, lookahead: 3 });
  });

  it('asks again when the look-ahead changes', async () => {
    api.getPlanDemand.mockResolvedValue({ episode: { id: 'ep1', name: 'S', isCurrent: true }, lookahead: 3, rows: [row({ title: 'Dune' })] });
    render(<MemoryRouter><DemandPanel episodeId="ep1" /></MemoryRouter>);
    await screen.findByText('Dune');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Look ahead' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Next 5 books per reader' }));
    await waitFor(() => expect(api.getPlanDemand).toHaveBeenLastCalledWith({ episodeId: 'ep1', lookahead: 5 }));
  });

  it('says so when no reader has a plan yet', async () => {
    api.getPlanDemand.mockResolvedValue({ episode: { id: 'ep1', name: 'S', isCurrent: true }, lookahead: 3, rows: [] });
    render(<MemoryRouter><DemandPanel episodeId="" /></MemoryRouter>);
    expect(await screen.findByText(/No reader plans yet/)).toBeInTheDocument();
  });
});
