import { Alert, Box, Button, Card, CardContent, MenuItem, Snackbar, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { extractErrorMessage } from '../../../../apps/web/src/shared/api/httpClient';
import { useGatedCall } from '../../../../apps/web/src/shared/permissions';
import { libraryCirculationApi, type LoanPolicy, type ReservationPolicy } from '../api';

/**
 * The module's one `settings` manifest entry (`library_circulation.loan_policy`)
 * has no generic admin UI to edit it from — the platform's own per-module
 * Settings-screen surface (docs/MODULE_SPEC.md §8.3) is declared but not
 * actually built yet (root D70/D71, template module's settings.service.ts
 * docblock has the full story). This is this module's own minimal editor for
 * it, reading/writing the existing GET/PUT /settings/loan-policy endpoints
 * that were already there — only the UI to reach them was missing.
 */
export function SettingsPage() {
  const { t } = useTranslation();
  const gated = useGatedCall();
  const [policy, setPolicy] = useState<LoanPolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [snackbar, setSnackbar] = useState<string | null>(null);
  // Reservation rules (LIBRARY_CIRCULATION-D60): how long a returned copy is held, and how many open reservations a reader may have.
  const [reservation, setReservation] = useState<ReservationPolicy | null>(null);
  const [savingReservation, setSavingReservation] = useState(false);

  useEffect(() => {
    libraryCirculationApi
      .getReservationPolicy()
      .then(setReservation)
      .catch((err) => setError(extractErrorMessage(err)));
  }, []);

  useEffect(() => {
    libraryCirculationApi
      .getLoanPolicy()
      .then(setPolicy)
      .catch((err) => setError(extractErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  const handleChange = (field: keyof LoanPolicy, value: string) => {
    if (!policy) return;
    const numeric = Number(value);
    setPolicy({ ...policy, [field]: Number.isNaN(numeric) ? 0 : numeric });
  };

  const handleUnitChange = (value: string) => {
    if (policy) setPolicy({ ...policy, fineUnit: value === 'week' ? 'week' : 'day' });
  };

  const handleSaveReservation = async () => {
    if (!reservation) return;
    setSavingReservation(true);
    setError(null);
    try {
      const updated = await gated('library_circulation.settings.update', () => libraryCirculationApi.updateReservationPolicy(reservation));
      setReservation(updated);
      setSnackbar(t('core.settings.saved'));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSavingReservation(false);
    }
  };

  const handleSave = async () => {
    if (!policy) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await gated('library_circulation.settings.update', () => libraryCirculationApi.updateLoanPolicy(policy));
      setPolicy(updated);
      setSnackbar(t('core.settings.saved'));
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 480 }}>
      <Typography variant="h4" component="h2" gutterBottom>
        {t('library_circulation.settings.loan_policy_label')}
      </Typography>

      {error ? (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      ) : null}

      {!loading && policy ? (
        <Card>
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="body2" color="text.secondary">
                {t('library_circulation.settings.loan_policy_help')}
              </Typography>
              <TextField
                label={t('library_circulation.settings.max_books_per_student')}
                type="number"
                value={policy.maxBooksPerStudent}
                onChange={(e) => handleChange('maxBooksPerStudent', e.target.value)}
                slotProps={{ htmlInput: { min: 1 } }}
              />
              <TextField
                label={t('library_circulation.settings.loan_period_days')}
                type="number"
                value={policy.loanPeriodDays}
                onChange={(e) => handleChange('loanPeriodDays', e.target.value)}
                helperText={t('library_circulation.settings.loan_period_days_help')}
                slotProps={{ htmlInput: { min: 1 } }}
              />
              <TextField
                label={t('library_circulation.settings.fine_amount')}
                type="number"
                value={policy.finePerDay}
                onChange={(e) => handleChange('finePerDay', e.target.value)}
                helperText={t('library_circulation.settings.fine_amount_help')}
                slotProps={{ htmlInput: { min: 0, step: 0.01 } }}
              />
              <TextField
                select
                label={t('library_circulation.settings.fine_unit')}
                value={policy.fineUnit}
                onChange={(e) => handleUnitChange(e.target.value)}
                helperText={t(policy.fineUnit === 'week' ? 'library_circulation.settings.fine_unit_week_help' : 'library_circulation.settings.fine_unit_day_help')}
              >
                <MenuItem value="day">{t('library_circulation.settings.fine_unit_day')}</MenuItem>
                <MenuItem value="week">{t('library_circulation.settings.fine_unit_week')}</MenuItem>
              </TextField>
              <TextField
                label={t('library_circulation.settings.max_fine')}
                type="number"
                value={policy.maxFine}
                onChange={(e) => handleChange('maxFine', e.target.value)}
                helperText={t('library_circulation.settings.max_fine_help')}
                slotProps={{ htmlInput: { min: 0, step: 0.01 } }}
              />
              <Box>
                <Button variant="contained" onClick={handleSave} disabled={saving}>
                  {t('core.common.save')}
                </Button>
              </Box>
            </Stack>
          </CardContent>
        </Card>
      ) : null}

      {reservation ? (
        <Card sx={{ mt: 3 }}>
          <CardContent>
            <Stack spacing={2}>
              <Typography variant="h6" component="h3">
                {t('library_circulation.settings.reservation_policy_label')}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {t('library_circulation.settings.reservation_policy_help')}
              </Typography>
              <TextField
                label={t('library_circulation.settings.hold_days')}
                type="number"
                value={reservation.holdDays}
                onChange={(e) => setReservation({ ...reservation, holdDays: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                helperText={t('library_circulation.settings.hold_days_help')}
                slotProps={{ htmlInput: { min: 1, max: 60 } }}
              />
              <TextField
                label={t('library_circulation.settings.max_reservations')}
                type="number"
                value={reservation.maxPerReader}
                onChange={(e) => setReservation({ ...reservation, maxPerReader: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                helperText={t('library_circulation.settings.max_reservations_help')}
                slotProps={{ htmlInput: { min: 1, max: 50 } }}
              />
              <Box>
                <Button variant="contained" onClick={() => void handleSaveReservation()} disabled={savingReservation}>
                  {t('core.common.save')}
                </Button>
              </Box>
            </Stack>
          </CardContent>
        </Card>
      ) : null}

      <Snackbar open={snackbar !== null} autoHideDuration={3000} onClose={() => setSnackbar(null)} message={snackbar} />
    </Box>
  );
}
