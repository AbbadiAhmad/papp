import { Navigate, useParams } from 'react-router-dom';
import type { ModuleRouteEntry } from '../../../apps/web/src/shared/modules/types';
import { BookHistoryPage } from './pages/BookHistoryPage';
import { BorrowingsPage } from './pages/BorrowingsPage';
import { DashboardPage } from './pages/DashboardPage';
import { FinancePage } from './pages/FinancePage';
import { FinesPage } from './pages/FinesPage';
import { StatisticsPage } from './pages/StatisticsPage';
import { MessagesPage } from './pages/MessagesPage';
import { MyReservationsPage } from './pages/MyReservationsPage';
import { ReaderCardsPage } from './pages/ReaderCardsPage';
import { ReservationsPage } from './pages/ReservationsPage';
import { ScanPage } from './pages/ScanPage';
import { SettingsPage } from './pages/SettingsPage';
import { ReaderDetailPage } from './pages/ReaderDetailPage';
import { ReadersListPage } from './pages/ReadersListPage';

function LegacyReaderRedirect() {
  const { readerId } = useParams<{ readerId: string }>();
  return <Navigate to={`/library-circulation/readers/${readerId ?? ''}`} replace />;
}

/**
 * The module's `frontend.entry` target (manifest.json). Exports the two
 * FIXED names (`authenticatedRoutes`/`publicRoutes`) every module's own
 * routes.tsx exports — this is the contract `apps/web/src/shared/modules/
 * discovery.ts` glob-imports generically (root DECISIONS.md D78), so
 * `App.tsx` never imports this file, or names this module, directly.
 */
export const authenticatedRoutes: ModuleRouteEntry[] = [
  { path: '/library-circulation/dashboard', element: <DashboardPage /> },
  { path: '/library-circulation/scan', element: <ScanPage /> },
  { path: '/library-circulation/readers', element: <ReadersListPage /> },
  { path: '/library-circulation/readers/print-cards', element: <ReaderCardsPage /> },
  { path: '/library-circulation/readers/:readerId', element: <ReaderDetailPage /> },
  // Old "students" URLs (bookmarks, printed links) keep working.
  { path: '/library-circulation/students', element: <Navigate to="/library-circulation/readers" replace /> },
  { path: '/library-circulation/students/:readerId', element: <LegacyReaderRedirect /> },
  { path: '/library-circulation/borrowings', element: <BorrowingsPage /> },
  { path: '/library-circulation/reservations', element: <ReservationsPage /> },
  { path: '/library-circulation/my-reservations', element: <MyReservationsPage /> },
  { path: '/library-circulation/fines', element: <FinesPage /> },
  { path: '/library-circulation/finance', element: <FinancePage /> },
  { path: '/library-circulation/books/:bookId/history', element: <BookHistoryPage /> },
  { path: '/library-circulation/statistics', element: <StatisticsPage /> },
  { path: '/library-circulation/messages', element: <MessagesPage /> },
  { path: '/library-circulation/settings', element: <SettingsPage /> },
];

/** No public routes — every screen in this module needs an authenticated, permission-gated staff session. */
export const publicRoutes: ModuleRouteEntry[] = [];
