import { Alert, Box, MenuItem, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { QueryStateGate } from '../../../../apps/web/src/shared/components/QueryStateGate';
import { useGuardedQuery } from '../../../../apps/web/src/shared/hooks/useGuardedQuery';
import { readingClubApi } from '../api';
import { DemandPanel } from './DemandPanel';
import { EpisodeSwitcher } from './EpisodeSwitcher';
import { GroupPlanPanel } from './GroupPlanPanel';

/**
 * Season reading plans (READING_CLUB-D37): the librarian's recommended books per group, in order, and a view of which
 * books the readers will need soon compared with the copies the library has.
 */
export function PlansPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const episodeId = searchParams.get('episodeId') ?? '';
  const [tab, setTab] = useState<'groups' | 'demand'>('groups');
  const [groupId, setGroupId] = useState('');

  const setEpisode = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('episodeId', value);
    else next.delete('episodeId');
    setSearchParams(next);
    setGroupId('');
  };

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, mb: 2, gap: 2 }}>
        <Typography variant="h5">{t('reading_club.plans.title')}</Typography>
        <EpisodeSwitcher episodeId={episodeId} onEpisodeChange={setEpisode} />
      </Stack>
      <Tabs value={tab} onChange={(_e, value) => setTab(value)} sx={{ mb: 2 }} aria-label={t('reading_club.plans.title')}>
        <Tab value="groups" label={t('reading_club.plans.tab_groups')} />
        <Tab value="demand" label={t('reading_club.plans.tab_demand')} />
      </Tabs>
      {tab === 'groups' ? <GroupsTab key={episodeId} episodeId={episodeId} groupId={groupId} onGroupChange={setGroupId} /> : <DemandPanel key={episodeId} episodeId={episodeId} />}
    </Box>
  );
}

function GroupsTab({ episodeId, groupId, onGroupChange }: { episodeId: string; groupId: string; onGroupChange: (id: string) => void }) {
  const { t } = useTranslation();
  const { status, data: groups, errorMessage, reload } = useGuardedQuery(() => readingClubApi.listGroups(episodeId || undefined));
  const list = groups ?? [];
  const selected = groupId || list[0]?.id || '';

  return (
    <QueryStateGate status={status} errorMessage={errorMessage} onRetry={reload}>
      {list.length === 0 ? (
        <Alert severity="info">{t('reading_club.plans.no_groups')}</Alert>
      ) : (
        <Stack spacing={2}>
          <TextField select size="small" label={t('reading_club.plans.select_group')} value={selected} onChange={(e) => onGroupChange(e.target.value)} sx={{ maxWidth: 360 }}>
            {list.map((group) => (
              <MenuItem key={group.id} value={group.id}>
                {group.name}
              </MenuItem>
            ))}
          </TextField>
          <GroupPlanPanel key={selected} groupId={selected} />
        </Stack>
      )}
    </QueryStateGate>
  );
}
