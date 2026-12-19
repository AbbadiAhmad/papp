import { Alert, Box, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useLanguage } from '../../../../apps/web/src/app/LanguageContext';
import { apiClient, extractErrorMessage } from '../../../../apps/web/src/shared/api/httpClient';
import { ConfirmDialog } from '../../../../apps/web/src/shared/components/ConfirmDialog';
import { formatDateOnly, formatNumber } from '../../../../apps/web/src/shared/format';
import { usePermission } from '../../../../apps/web/src/shared/permissions';

/**
 * Reservations on the book page (LIBRARY_CIRCULATION-D60). library_catalog does not depend on library_circulation, so this
 * panel only talks to its endpoints through plain `apiClient` calls (the same optional hook pattern as the borrowing-history
 * link) and the page only renders it once circulation is known to be installed.
 *  - A reader (`reservations.own`) sees whether the book is on the shelf, can reserve it when every copy is out, and sees
 *    their place: first in line = the date to expect it back; otherwise how many readers are ahead.
 *  - Staff (`reservations.manage`) see the queue of this book.
 */
interface Reservation {
  id: string;
  status: 'waiting' | 'ready' | 'fulfilled' | 'cancelled' | 'expired';
  position: number | null;
  peopleAhead: number | null;
  expectedReturn: { date: string; overdue: boolean } | null;
  copyCode: string | null;
  holdExpiresAt: string | null;
  readerName?: string | null;
  readerCode?: string;
}

interface BookStatus {
  totalCopies: number;
  availableCopies: number;
  waitingCount: number;
  canReserve: boolean;
  blockReason: 'no_copies' | 'available_now' | 'already_reserved' | 'limit_reached' | null;
  mine: Reservation | null;
  policy: { holdDays: number; maxPerReader: number };
}

const BASE = '/api/library-circulation/reservations';

export function BookReservationPanel({ bookId }: { bookId: string }) {
  const canReserve = usePermission('library_circulation.reservations.own');
  const canManage = usePermission('library_circulation.reservations.manage');
  if (canReserve) return <ReaderPanel bookId={bookId} />;
  if (canManage) return <StaffPanel bookId={bookId} />;
  return null;
}

function ReaderPanel({ bookId }: { bookId: string }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const [status, setStatus] = useState<BookStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const load = useCallback(() => {
    apiClient
      .get<BookStatus>(`${BASE}/book/${bookId}/status`)
      .then((r) => setStatus(r.data))
      .catch((err) => setError(extractErrorMessage(err)));
  }, [bookId]);
  useEffect(load, [load]);

  const act = async (request: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await request();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
      load();
    }
  };

  if (error && !status) return null; // e.g. the account has no reader profile: nothing to offer
  if (!status) return null;

  const mine = status.mine;
  const date = (value: string) => formatDateOnly(value, language);

  return (
    <Paper sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="h6" component="h3">
            {t('library_catalog.reservation.title')}
          </Typography>
          <Chip
            size="small"
            color={status.availableCopies > 0 ? 'success' : 'default'}
            variant={status.availableCopies > 0 ? 'filled' : 'outlined'}
            label={t('library_catalog.reservation.copies_on_shelf', { available: formatNumber(status.availableCopies, language), total: formatNumber(status.totalCopies, language) })}
          />
        </Stack>
        {error ? <Alert severity="error">{error}</Alert> : null}

        {mine?.status === 'ready' ? (
          <Alert severity="success">{t('library_catalog.reservation.ready', { date: mine.holdExpiresAt ? date(mine.holdExpiresAt) : '—', code: mine.copyCode ?? '' })}</Alert>
        ) : mine?.status === 'waiting' && mine.position !== null ? (
          <Stack spacing={0.5}>
            <Typography sx={{ fontWeight: 700 }}>{mine.position === 1 ? t('library_catalog.reservation.you_are_next') : t('library_catalog.reservation.position', { position: formatNumber(mine.position, language) })}</Typography>
            <Typography color="text.secondary">
              {mine.position === 1
                ? mine.expectedReturn
                  ? t(mine.expectedReturn.overdue ? 'library_catalog.reservation.expected_overdue' : 'library_catalog.reservation.expected_return', { date: date(mine.expectedReturn.date) })
                  : t('library_catalog.reservation.expected_unknown')
                : t('library_catalog.reservation.people_ahead', { count: mine.peopleAhead ?? 0 })}
            </Typography>
          </Stack>
        ) : status.availableCopies > 0 ? (
          <Typography color="text.secondary">{t('library_catalog.reservation.available_now')}</Typography>
        ) : status.blockReason === 'no_copies' ? (
          <Typography color="text.secondary">{t('library_catalog.reservation.no_copies')}</Typography>
        ) : (
          <Typography color="text.secondary">
            {status.waitingCount > 0 ? t('library_catalog.reservation.all_out_waiting', { count: status.waitingCount }) : t('library_catalog.reservation.all_out')}
          </Typography>
        )}
        {status.blockReason === 'limit_reached' ? <Alert severity="info">{t('library_catalog.reservation.limit_reached', { max: status.policy.maxPerReader })}</Alert> : null}

        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
          {status.canReserve ? (
            <Button variant="contained" disabled={busy} onClick={() => void act(() => apiClient.post(`${BASE}/mine`, { bookId }))}>
              {t('library_catalog.reservation.reserve')}
            </Button>
          ) : null}
          {mine && (mine.status === 'waiting' || mine.status === 'ready') ? (
            <Button color="error" disabled={busy} onClick={() => setConfirmCancel(true)}>
              {t('library_catalog.reservation.cancel')}
            </Button>
          ) : null}
          <Button component={RouterLink} to="/library-circulation/my-reservations">
            {t('library_catalog.reservation.my_reservations')}
          </Button>
        </Stack>
        {status.canReserve ? (
          <Typography variant="caption" color="text.secondary">
            {t('library_catalog.reservation.reserve_hint', { days: status.policy.holdDays })}
          </Typography>
        ) : null}
      </Stack>
      <ConfirmDialog
        open={confirmCancel}
        title={t('library_catalog.reservation.cancel')}
        description={t('library_catalog.reservation.cancel_confirm')}
        confirmLabel={t('library_catalog.reservation.cancel')}
        confirmColor="error"
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          if (mine) void act(() => apiClient.post(`${BASE}/mine/${mine.id}/cancel`));
        }}
      />
    </Paper>
  );
}

function StaffPanel({ bookId }: { bookId: string }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const [queue, setQueue] = useState<Reservation[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<Reservation[]>(`${BASE}/book/${bookId}/queue`)
      .then((r) => !cancelled && setQueue(r.data))
      .catch(() => !cancelled && setQueue(null));
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  if (!queue) return null;
  return (
    <Paper sx={{ p: 2 }}>
      <Stack spacing={1}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <Typography variant="h6" component="h3">
            {t('library_catalog.reservation.staff_title')}
          </Typography>
          <Button size="small" component={RouterLink} to="/library-circulation/reservations">
            {t('library_catalog.reservation.all_reservations')}
          </Button>
        </Stack>
        {queue.length === 0 ? <Typography color="text.secondary">{t('library_catalog.reservation.staff_empty')}</Typography> : null}
        <Box component="ol" sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {queue.map((r) => (
            <Box component="li" key={r.id} sx={{ display: 'flex', gap: 1, alignItems: 'center', py: 0.5, flexWrap: 'wrap' }}>
              <Chip size="small" color={r.status === 'ready' ? 'success' : 'info'} label={r.status === 'ready' ? t('library_catalog.reservation.staff_held') : `#${formatNumber(r.position ?? 0, language)}`} />
              <Typography variant="body2">{r.readerName ?? r.readerCode}</Typography>
              {r.status === 'ready' && r.holdExpiresAt ? (
                <Typography variant="caption" color="text.secondary">
                  {t('library_catalog.reservation.staff_until', { date: formatDateOnly(r.holdExpiresAt, language), code: r.copyCode ?? '' })}
                </Typography>
              ) : null}
            </Box>
          ))}
        </Box>
      </Stack>
    </Paper>
  );
}
