import { Alert, Box, Button, Chip, Paper, Snackbar, Stack, Typography } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useLanguage } from '../../../../apps/web/src/app/LanguageContext';
import { extractErrorMessage } from '../../../../apps/web/src/shared/api/httpClient';
import { ConfirmDialog } from '../../../../apps/web/src/shared/components/ConfirmDialog';
import { Paginated } from '../../../../apps/web/src/shared/components/Paginated';
import { QueryStateGate } from '../../../../apps/web/src/shared/components/QueryStateGate';
import { formatDateOnly } from '../../../../apps/web/src/shared/format';
import { useGuardedQuery } from '../../../../apps/web/src/shared/hooks/useGuardedQuery';
import { libraryCirculationApi, type Reservation } from '../api';
import { RESERVATION_STATUS_COLOR, ReservationSummary } from './ReservationSummary';

/**
 * A reader's own reservations (LIBRARY_CIRCULATION-D60): open ones first with their place in the queue / expected return
 * date / held copy, then the recent closed ones. Cancelling is the reader's own action.
 */
export function MyReservationsPage() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { status, data, errorMessage, reload } = useGuardedQuery(() => libraryCirculationApi.listMyReservations());
  const [cancelTarget, setCancelTarget] = useState<Reservation | null>(null);
  const [snackbar, setSnackbar] = useState<string | null>(null);

  const cancel = async () => {
    const target = cancelTarget;
    setCancelTarget(null);
    if (!target) return;
    try {
      await libraryCirculationApi.cancelMyReservation(target.id);
      reload();
    } catch (err) {
      setSnackbar(extractErrorMessage(err));
    }
  };

  const items = data ?? [];
  const open = (r: Reservation) => r.status === 'waiting' || r.status === 'ready';

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 1 }}>
        {t('library_circulation.reservations.my_title')}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {t('library_circulation.reservations.my_help')}
      </Typography>
      <QueryStateGate status={status} errorMessage={errorMessage} onRetry={reload}>
        {items.length === 0 ? <Alert severity="info">{t('library_circulation.reservations.none_mine')}</Alert> : null}
        <Paginated items={items}>
          {(page) => (
            <Stack spacing={1.5} component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
              {page.map((reservation) => (
                <Paper key={reservation.id} component="li" sx={{ p: 2, opacity: open(reservation) ? 1 : 0.75 }}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 1, flexWrap: 'wrap' }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 700 }}>
                        <RouterLink to={`/library/books/${reservation.bookId}`}>{reservation.title}</RouterLink>
                      </Typography>
                      {reservation.author ? (
                        <Typography variant="body2" color="text.secondary">
                          {reservation.author}
                        </Typography>
                      ) : null}
                    </Box>
                    <Chip size="small" color={RESERVATION_STATUS_COLOR[reservation.status]} label={t(`library_circulation.reservations.status_${reservation.status}`)} />
                  </Stack>
                  <Box sx={{ mt: 1 }}>
                    <ReservationSummary reservation={reservation} />
                  </Box>
                  <Stack direction="row" sx={{ mt: 1, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                    <Typography variant="caption" color="text.secondary">
                      {t('library_circulation.reservations.requested_on', { date: formatDateOnly(reservation.createdAt, language) })}
                    </Typography>
                    {open(reservation) ? (
                      <Button size="small" color="error" onClick={() => setCancelTarget(reservation)}>
                        {t('library_circulation.reservations.cancel')}
                      </Button>
                    ) : null}
                  </Stack>
                </Paper>
              ))}
            </Stack>
          )}
        </Paginated>
      </QueryStateGate>
      <ConfirmDialog
        open={cancelTarget !== null}
        title={t('library_circulation.reservations.cancel_title')}
        description={t('library_circulation.reservations.cancel_confirm_mine', { title: cancelTarget?.title ?? '' })}
        confirmLabel={t('library_circulation.reservations.cancel')}
        confirmColor="error"
        onCancel={() => setCancelTarget(null)}
        onConfirm={() => void cancel()}
      />
      <Snackbar open={snackbar !== null} autoHideDuration={5000} onClose={() => setSnackbar(null)}>
        <Alert severity="error" onClose={() => setSnackbar(null)}>
          {snackbar}
        </Alert>
      </Snackbar>
    </Box>
  );
}
