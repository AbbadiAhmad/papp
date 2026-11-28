import AddIcon from '@mui/icons-material/Add';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import DeleteIcon from '@mui/icons-material/Delete';
import { Alert, Box, Button, Chip, IconButton, MenuItem, Paper, Snackbar, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../../../apps/web/src/app/LanguageContext';
import { extractErrorMessage } from '../../../../apps/web/src/shared/api/httpClient';
import { ConfirmDialog } from '../../../../apps/web/src/shared/components/ConfirmDialog';
import { formatNumber } from '../../../../apps/web/src/shared/format';
import { useGuardedQuery } from '../../../../apps/web/src/shared/hooks/useGuardedQuery';
import { Can } from '../../../../apps/web/src/shared/permissions';
import { readingClubApi, type GroupPlanItem, type PlanBook } from '../api';
import { PlanBookPicker } from './PlanBookPicker';

function swapped(ids: string[], index: number, delta: -1 | 1): string[] {
  const next = [...ids];
  const target = index + delta;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/**
 * One reader's own reading plan (READING_CLUB-D37), on the reader's page. It starts as a copy of the group plan from any
 * book the librarian picks; after that the librarian can reorder it and add or remove books for THIS reader without
 * changing the group plan. Books later added to / removed from the group plan still reach it (see PlansService).
 */
export function ReaderPlanCard({ studentId }: { studentId: string }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { data, reload } = useGuardedQuery(() => readingClubApi.getReaderPlan(studentId));
  const [groupItems, setGroupItems] = useState<GroupPlanItem[]>([]);
  const [startItemId, setStartItemId] = useState('');
  const [book, setBook] = useState<PlanBook | null>(null);
  const [position, setPosition] = useState('');
  const [busy, setBusy] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [snackbar, setSnackbar] = useState<string | null>(null);

  const groupId = data?.membership?.groupId ?? null;
  const hasPlan = Boolean(data?.plan);
  const canMutate = data?.episode?.isCurrent ?? false;

  // The "start at" choices: the books of the reader's group plan (only needed while no plan exists yet).
  useEffect(() => {
    if (!groupId || hasPlan) return;
    let cancelled = false;
    readingClubApi
      .getGroupPlan(groupId)
      .then((plan) => {
        if (cancelled) return;
        setGroupItems(plan.items);
        setStartItemId(plan.items[0]?.id ?? '');
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [groupId, hasPlan]);

  if (!data || !data.membership?.groupId) return null; // not in a group: the page already says so

  const run = async (action: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    try {
      await action();
      after?.();
      reload();
    } catch (err) {
      setSnackbar(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const items = data.items;
  const positionNumber = position.trim() ? Number(position) : undefined;
  const positionValid = positionNumber === undefined || (Number.isInteger(positionNumber) && positionNumber >= 1);

  return (
    <Paper sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <Typography variant="h6">{t('reading_club.plans.reader.title')}</Typography>
          {data.plan && canMutate ? (
            <Can permission="reading_club.plans.manage">
              <Button size="small" color="error" onClick={() => setConfirmDelete(true)}>
                {t('reading_club.plans.reader.delete_plan')}
              </Button>
            </Can>
          ) : null}
        </Stack>

        {!data.plan ? (
          <>
            <Typography color="text.secondary">{t('reading_club.plans.reader.none')}</Typography>
            {data.groupPlanSize === 0 ? <Alert severity="info">{t('reading_club.plans.reader.group_plan_empty')}</Alert> : null}
            {canMutate ? (
              <Can permission="reading_club.plans.manage">
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'center' } }}>
                  {groupItems.length > 0 ? (
                    <TextField select size="small" label={t('reading_club.plans.reader.start_at')} value={startItemId} onChange={(e) => setStartItemId(e.target.value)} sx={{ minWidth: 260 }}>
                      {groupItems.map((item) => (
                        <MenuItem key={item.id} value={item.id}>
                          {`${formatNumber(item.position, language)}. ${item.book?.title ?? ''}`}
                        </MenuItem>
                      ))}
                    </TextField>
                  ) : null}
                  <Button variant="contained" disabled={busy} onClick={() => void run(() => readingClubApi.createReaderPlan(studentId, startItemId || undefined))}>
                    {t('reading_club.plans.reader.create')}
                  </Button>
                </Stack>
              </Can>
            ) : null}
          </>
        ) : (
          <>
            <Typography variant="body2" color="text.secondary">
              {data.plan.fromBeginning ? t('reading_club.plans.reader.started_first') : t('reading_club.plans.reader.started_at', { title: data.plan.startBookTitle ?? '' })}
            </Typography>
            {data.plan.detached ? <Alert severity="warning">{t('reading_club.plans.reader.detached')}</Alert> : null}

            {canMutate ? (
              <Can permission="reading_club.plans.manage">
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-start' } }}>
                  <PlanBookPicker value={book} onChange={setBook} />
                  <TextField
                    size="small"
                    label={t('reading_club.plans.position_optional')}
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    error={!positionValid}
                    slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                    sx={{ width: { xs: '100%', sm: 190 } }}
                  />
                  <Button
                    variant="outlined"
                    startIcon={<AddIcon />}
                    disabled={!book || !positionValid || busy}
                    onClick={() => void run(() => readingClubApi.addToReaderPlan(studentId, { bookId: book!.id, position: positionNumber }), () => { setBook(null); setPosition(''); })}
                  >
                    {t('reading_club.plans.reader.add_own')}
                  </Button>
                </Stack>
              </Can>
            ) : null}

            {items.length === 0 ? <Typography color="text.secondary">{t('reading_club.plans.empty')}</Typography> : null}
            <Stack spacing={1} component="ol" sx={{ listStyle: 'none', p: 0, m: 0 }}>
              {items.map((item, index) => (
                <Paper key={item.id} component="li" variant="outlined" sx={{ p: 1.25, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', opacity: item.read ? 0.65 : 1 }}>
                  <Typography sx={{ fontWeight: 700, minWidth: 28, textAlign: 'center' }}>{formatNumber(item.position, language)}</Typography>
                  <Box sx={{ flex: 1, minWidth: 160 }}>
                    <Typography sx={{ fontWeight: 600, textDecoration: item.read ? 'line-through' : 'none' }}>{item.book?.title ?? '—'}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {[item.book?.author, item.book?.readingLevel].filter(Boolean).join(' · ')}
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                    {item.read ? <Chip size="small" color="success" label={t('reading_club.plans.reader.status_read')} /> : null}
                    {item.isNext ? <Chip size="small" color="primary" label={t('reading_club.plans.reader.status_next')} /> : null}
                    {item.source === 'reader' ? <Chip size="small" variant="outlined" label={t('reading_club.plans.reader.source_reader')} /> : null}
                  </Stack>
                  {canMutate ? (
                    <Can permission="reading_club.plans.manage">
                      <Stack direction="row">
                        <IconButton size="small" aria-label={t('reading_club.plans.move_up')} disabled={busy || index === 0} onClick={() => void run(() => readingClubApi.reorderReaderPlan(studentId, swapped(items.map((i) => i.id), index, -1)))}>
                          <ArrowUpwardIcon fontSize="small" />
                        </IconButton>
                        <IconButton size="small" aria-label={t('reading_club.plans.move_down')} disabled={busy || index === items.length - 1} onClick={() => void run(() => readingClubApi.reorderReaderPlan(studentId, swapped(items.map((i) => i.id), index, 1)))}>
                          <ArrowDownwardIcon fontSize="small" />
                        </IconButton>
                        <IconButton size="small" aria-label={t('reading_club.plans.remove')} onClick={() => setRemoveTarget(item.id)}>
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Stack>
                    </Can>
                  ) : null}
                </Paper>
              ))}
            </Stack>
          </>
        )}
      </Stack>

      <ConfirmDialog
        open={removeTarget !== null}
        title={t('reading_club.plans.reader.confirm_remove_title')}
        description={t('reading_club.plans.reader.confirm_remove')}
        confirmLabel={t('reading_club.plans.remove')}
        confirmColor="error"
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          const id = removeTarget;
          setRemoveTarget(null);
          if (id) void run(() => readingClubApi.removeFromReaderPlan(studentId, id));
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        title={t('reading_club.plans.reader.delete_plan')}
        description={t('reading_club.plans.reader.confirm_delete_plan')}
        confirmLabel={t('reading_club.plans.reader.delete_plan')}
        confirmColor="error"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          void run(() => readingClubApi.deleteReaderPlan(studentId));
        }}
      />
      <Snackbar open={snackbar !== null} autoHideDuration={5000} onClose={() => setSnackbar(null)}>
        <Alert severity="error" onClose={() => setSnackbar(null)}>
          {snackbar}
        </Alert>
      </Snackbar>
    </Paper>
  );
}
