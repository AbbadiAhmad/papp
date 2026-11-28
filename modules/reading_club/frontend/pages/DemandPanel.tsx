import { Alert, Box, Chip, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../../../apps/web/src/app/LanguageContext';
import { extractErrorMessage } from '../../../../apps/web/src/shared/api/httpClient';
import { Paginated } from '../../../../apps/web/src/shared/components/Paginated';
import { formatNumber } from '../../../../apps/web/src/shared/format';
import { readingClubApi, type DemandStatus, type PlanDemand } from '../api';

const LOOKAHEAD_CHOICES = [1, 2, 3, 5, 10];
const STATUS_COLOR: Record<DemandStatus, 'success' | 'warning' | 'error'> = { ok: 'success', tight: 'warning', short: 'error' };

/**
 * Which planned books the readers will need soon, against the copies the library has (READING_CLUB-D37): the
 * librarian's "should I reserve or buy this early?" view. Counts each reader's next `lookahead` unread plan books.
 */
export function DemandPanel({ episodeId }: { episodeId: string }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const [lookahead, setLookahead] = useState(3);
  const [demand, setDemand] = useState<PlanDemand | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    readingClubApi
      .getPlanDemand({ episodeId: episodeId || undefined, lookahead })
      .then((result) => {
        if (cancelled) return;
        setDemand(result);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(extractErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [episodeId, lookahead]);

  const rows = demand?.rows ?? [];
  const flagged = rows.filter((r) => r.status !== 'ok').length;

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
        <TextField select size="small" label={t('reading_club.plans.demand.lookahead')} value={lookahead} onChange={(e) => setLookahead(Number(e.target.value))} sx={{ minWidth: 200 }}>
          {LOOKAHEAD_CHOICES.map((n) => (
            <MenuItem key={n} value={n}>
              {t('reading_club.plans.demand.lookahead_option', { count: n })}
            </MenuItem>
          ))}
        </TextField>
        <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
          {t('reading_club.plans.demand.hint', { count: lookahead })}
        </Typography>
      </Stack>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {demand && rows.length > 0 ? (
        <Alert severity={flagged > 0 ? 'warning' : 'success'}>{flagged > 0 ? t('reading_club.plans.demand.flagged', { count: flagged }) : t('reading_club.plans.demand.all_ok')}</Alert>
      ) : null}
      {demand && rows.length === 0 ? <Typography color="text.secondary">{t('reading_club.plans.demand.empty')}</Typography> : null}
      {rows.length > 0 ? (
        <Paginated items={rows}>
          {(pageRows) => (
            <TableContainer component={Paper}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('reading_club.plans.demand.col_book')}</TableCell>
                    <TableCell>{t('reading_club.plans.demand.col_next')}</TableCell>
                    <TableCell>{t('reading_club.plans.demand.col_soon')}</TableCell>
                    <TableCell>{t('reading_club.plans.demand.col_copies')}</TableCell>
                    <TableCell>{t('reading_club.plans.demand.col_status')}</TableCell>
                    <TableCell>{t('reading_club.plans.demand.col_groups')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pageRows.map((row) => (
                    <TableRow key={row.bookId} hover>
                      <TableCell>
                        <Typography sx={{ fontWeight: 600 }}>{row.title}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {[row.author, row.readingLevel].filter(Boolean).join(' · ')}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Tooltip title={row.nextReaderNames.join('، ')} disableHoverListener={row.nextReaderNames.length === 0}>
                          <Box component="span">{formatNumber(row.nextReaders, language)}</Box>
                        </Tooltip>
                      </TableCell>
                      <TableCell>{formatNumber(row.soonReaders, language)}</TableCell>
                      <TableCell>{`${formatNumber(row.availableCopies, language)} / ${formatNumber(row.totalCopies, language)}`}</TableCell>
                      <TableCell>
                        <Tooltip title={t(`reading_club.plans.demand.status_help_${row.status}`)}>
                          <Chip size="small" color={STATUS_COLOR[row.status]} label={t(`reading_club.plans.demand.status_${row.status}`)} />
                        </Tooltip>
                      </TableCell>
                      <TableCell>{row.groups.join('، ') || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paginated>
      ) : null}
    </Stack>
  );
}
