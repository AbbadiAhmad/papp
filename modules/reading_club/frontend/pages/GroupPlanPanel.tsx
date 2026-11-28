import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import { Alert, Box, Button, Chip, IconButton, Paper, Snackbar, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../../../../apps/web/src/app/LanguageContext';
import { extractErrorMessage } from '../../../../apps/web/src/shared/api/httpClient';
import { ConfirmDialog } from '../../../../apps/web/src/shared/components/ConfirmDialog';
import { QueryStateGate } from '../../../../apps/web/src/shared/components/QueryStateGate';
import { formatNumber } from '../../../../apps/web/src/shared/format';
import { useGuardedQuery } from '../../../../apps/web/src/shared/hooks/useGuardedQuery';
import { Can } from '../../../../apps/web/src/shared/permissions';
import { readingClubApi, type GroupPlanItem, type PlanBook } from '../api';
import { PlanBookPicker } from './PlanBookPicker';

/** Swaps an item with its neighbour and returns the new id order. */
function swapped(ids: string[], index: number, delta: -1 | 1): string[] {
  const next = [...ids];
  const target = index + delta;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/**
 * The master reading plan of one group (READING_CLUB-D37): the ordered books the librarian recommends for the season.
 * Adding a book also puts it in the plans of the group's readers who have not passed that point; removing one removes
 * it from all of them. Reordering here does not reorder readers' own plans.
 * Remount with a new `key` per group.
 */
export function GroupPlanPanel({ groupId }: { groupId: string }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { status, data: plan, errorMessage, reload } = useGuardedQuery(() => readingClubApi.getGroupPlan(groupId));
  const [book, setBook] = useState<PlanBook | null>(null);
  const [position, setPosition] = useState('');
  const [saving, setSaving] = useState(false);
  const [snackbar, setSnackbar] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<GroupPlanItem | null>(null);

  const items = plan?.items ?? [];
  const editable = plan?.group.isCurrentEpisode ?? false;
  const positionNumber = position.trim() ? Number(position) : undefined;
  const positionValid = positionNumber === undefined || (Number.isInteger(positionNumber) && positionNumber >= 1);

  const add = async () => {
    if (!book || !positionValid) return;
    setSaving(true);
    try {
      const result = await readingClubApi.addToGroupPlan(groupId, { bookId: book.id, position: positionNumber });
      setSnackbar({ severity: 'success', text: t('reading_club.plans.added_to_readers', { count: result.addedToReaders }) });
      setBook(null);
      setPosition('');
      reload();
    } catch (err) {
      setSnackbar({ severity: 'error', text: extractErrorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  const move = async (index: number, delta: -1 | 1) => {
    try {
      await readingClubApi.reorderGroupPlan(groupId, swapped(items.map((i) => i.id), index, delta));
      reload();
    } catch (err) {
      setSnackbar({ severity: 'error', text: extractErrorMessage(err) });
    }
  };

  const remove = async () => {
    const target = removeTarget;
    setRemoveTarget(null);
    if (!target) return;
    try {
      const result = await readingClubApi.removeFromGroupPlan(groupId, target.id);
      setSnackbar({ severity: 'success', text: t('reading_club.plans.removed_from_readers', { count: result.removedFromReaders }) });
      reload();
    } catch (err) {
      setSnackbar({ severity: 'error', text: extractErrorMessage(err) });
    }
  };

  return (
    <QueryStateGate status={status} errorMessage={errorMessage} onRetry={reload}>
      <Stack spacing={2}>
        {plan ? (
          <Typography variant="body2" color="text.secondary">
            {t('reading_club.plans.group_summary', { episode: plan.group.episodeName, readers: formatNumber(plan.readerPlanCount, language) })}
          </Typography>
        ) : null}
        {!editable && plan ? <Alert severity="warning">{t('reading_club.plans.past_readonly')}</Alert> : null}

        {editable ? (
          <Can permission="reading_club.plans.manage">
            <Paper sx={{ p: 2 }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-start' } }}>
                <PlanBookPicker value={book} onChange={setBook} />
                <TextField
                  size="small"
                  label={t('reading_club.plans.position_optional')}
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                  error={!positionValid}
                  helperText={positionValid ? t('reading_club.plans.position_hint') : t('reading_club.plans.position_invalid')}
                  slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                  sx={{ width: { xs: '100%', sm: 190 } }}
                />
                <Button variant="contained" startIcon={<AddIcon />} onClick={() => void add()} disabled={!book || !positionValid || saving}>
                  {t('reading_club.plans.add')}
                </Button>
              </Stack>
            </Paper>
          </Can>
        ) : null}

        {items.length === 0 && plan ? <Typography color="text.secondary">{t('reading_club.plans.empty')}</Typography> : null}

        <Stack spacing={1} component="ol" sx={{ listStyle: 'none', p: 0, m: 0 }}>
          {items.map((item, index) => (
            <Paper key={item.id} component="li" sx={{ p: 1.5, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
              <Typography sx={{ fontWeight: 700, minWidth: 28, textAlign: 'center' }}>{formatNumber(item.position, language)}</Typography>
              <Box sx={{ flex: 1, minWidth: 180 }}>
                <Typography sx={{ fontWeight: 600 }}>{item.book?.title ?? '—'}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {[item.book?.author, item.book?.category].filter(Boolean).join(' · ')}
                </Typography>
              </Box>
              <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                {item.book?.readingLevel ? <Chip size="small" label={item.book.readingLevel} /> : null}
                <Chip
                  size="small"
                  variant="outlined"
                  color={item.book && item.book.totalCopies === 0 ? 'error' : 'default'}
                  label={t('reading_club.plans.copies_short', { available: formatNumber(item.book?.availableCopies ?? 0, language), total: formatNumber(item.book?.totalCopies ?? 0, language) })}
                />
                <Chip size="small" variant="outlined" label={t('reading_club.plans.readers_holding', { count: item.readerCount })} />
              </Stack>
              {editable ? (
                <Can permission="reading_club.plans.manage">
                  <Stack direction="row">
                    <IconButton size="small" aria-label={t('reading_club.plans.move_up')} disabled={index === 0} onClick={() => void move(index, -1)}>
                      <ArrowUpwardIcon fontSize="small" />
                    </IconButton>
                    <IconButton size="small" aria-label={t('reading_club.plans.move_down')} disabled={index === items.length - 1} onClick={() => void move(index, 1)}>
                      <ArrowDownwardIcon fontSize="small" />
                    </IconButton>
                    <IconButton size="small" aria-label={t('reading_club.plans.remove')} onClick={() => setRemoveTarget(item)}>
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </Stack>
                </Can>
              ) : null}
            </Paper>
          ))}
        </Stack>
      </Stack>

      <ConfirmDialog
        open={removeTarget !== null}
        title={t('reading_club.plans.confirm_remove_title')}
        description={t('reading_club.plans.confirm_remove', { title: removeTarget?.book?.title ?? '', count: removeTarget?.readerCount ?? 0 })}
        confirmLabel={t('reading_club.plans.remove')}
        confirmColor="error"
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => void remove()}
      />
      <Snackbar open={snackbar !== null} autoHideDuration={5000} onClose={() => setSnackbar(null)}>
        <Alert severity={snackbar?.severity ?? 'success'} onClose={() => setSnackbar(null)}>
          {snackbar?.text}
        </Alert>
      </Snackbar>
    </QueryStateGate>
  );
}
