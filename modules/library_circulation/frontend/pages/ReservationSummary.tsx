import { Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../../../apps/web/src/app/LanguageContext';
import { formatDateOnly, formatNumber } from '../../../../apps/web/src/shared/format';
import type { Reservation } from '../api';

/**
 * What a reader is told about one of their reservations (LIBRARY_CIRCULATION-D60):
 *  - waiting and first in line: the date to expect the book back (or why none can be given);
 *  - waiting behind others: how many readers are ahead of them;
 *  - ready: the copy that was set aside and until when.
 */
export function ReservationSummary({ reservation }: { reservation: Reservation }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const date = (value: string) => formatDateOnly(value, language);

  if (reservation.status === 'ready') {
    return (
      <Typography variant="body2" color="success.main" sx={{ fontWeight: 600 }}>
        {t('library_circulation.reservations.ready_text', { date: reservation.holdExpiresAt ? date(reservation.holdExpiresAt) : '—', code: reservation.copyCode ?? '' })}
      </Typography>
    );
  }
  if (reservation.status === 'waiting' && reservation.position !== null) {
    const first = reservation.position === 1;
    return (
      <Stack spacing={0.25}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {first ? t('library_circulation.reservations.you_are_next') : t('library_circulation.reservations.position', { position: formatNumber(reservation.position, language) })}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {first
            ? reservation.expectedReturn
              ? t(reservation.expectedReturn.overdue ? 'library_circulation.reservations.expected_overdue' : 'library_circulation.reservations.expected_return', { date: date(reservation.expectedReturn.date) })
              : t('library_circulation.reservations.expected_unknown')
            : t('library_circulation.reservations.people_ahead', { count: reservation.peopleAhead ?? 0 })}
        </Typography>
      </Stack>
    );
  }
  if (reservation.status === 'fulfilled') return <Typography variant="body2" color="text.secondary">{t('library_circulation.reservations.fulfilled_text')}</Typography>;
  if (reservation.status === 'cancelled') return <Typography variant="body2" color="text.secondary">{t('library_circulation.reservations.cancelled_text')}</Typography>;
  if (reservation.status === 'expired') return <Typography variant="body2" color="warning.main">{t('library_circulation.reservations.expired_text')}</Typography>;
  return null;
}

export const RESERVATION_STATUS_COLOR: Record<Reservation['status'], 'default' | 'info' | 'success' | 'warning'> = {
  waiting: 'info',
  ready: 'success',
  fulfilled: 'default',
  cancelled: 'default',
  expired: 'warning',
};
