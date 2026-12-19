import AddIcon from '@mui/icons-material/Add';
import { Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Paper, Snackbar, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useLanguage } from '../../../../apps/web/src/app/LanguageContext';
import { apiClient, extractErrorMessage } from '../../../../apps/web/src/shared/api/httpClient';
import { ConfirmDialog } from '../../../../apps/web/src/shared/components/ConfirmDialog';
import { Paginated } from '../../../../apps/web/src/shared/components/Paginated';
import { formatDateOnly, formatNumber } from '../../../../apps/web/src/shared/format';
import { libraryCirculationApi, type Reservation, type ReservationListFilter, type StudentSearchResult } from '../api';
import { ReaderAutocomplete } from './ReaderAutocomplete';
import { RESERVATION_STATUS_COLOR } from './ReservationSummary';

const FILTERS: ReservationListFilter[] = ['open', 'waiting', 'ready', 'fulfilled', 'cancelled', 'expired', 'all'];

interface CatalogBook {
  id: string;
  title: string;
  author: string | null;
}

/** A book picker over the catalog list endpoint (circulation depends on library_catalog). */
function BookPicker({ value, onChange }: { value: CatalogBook | null; onChange: (book: CatalogBook | null) => void }) {
  const { t } = useTranslation();
  const [input, setInput] = useState('');
  const [options, setOptions] = useState<CatalogBook[]>([]);

  useEffect(() => {
    const query = input.trim();
    if (!query) {
      setOptions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      apiClient
        .get<CatalogBook[]>('/api/library/books', { params: { search: query } })
        .then((r) => !cancelled && setOptions(r.data.slice(0, 8)))
        .catch(() => !cancelled && setOptions([]));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [input]);

  return (
    <Autocomplete
      size="small"
      value={value}
      options={options}
      filterOptions={(all) => all}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionLabel={(book) => book.title}
      onChange={(_e, book) => onChange(book)}
      onInputChange={(_e, text, reason) => reason === 'input' && setInput(text)}
      noOptionsText={t('library_circulation.reservations.no_books')}
      renderInput={(params) => <TextField {...params} label={t('library_circulation.reservations.book')} />}
    />
  );
}

/**
 * Every reservation, for staff (LIBRARY_CIRCULATION-D60): who is waiting for what, which copies are held and until when,
 * cancel a reservation, or reserve a book on a reader's behalf.
 */
export function ReservationsPage() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const [filter, setFilter] = useState<ReservationListFilter>('open');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [rows, setRows] = useState<Reservation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState(0);
  const [cancelTarget, setCancelTarget] = useState<Reservation | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [reader, setReader] = useState<StudentSearchResult | null>(null);
  const [book, setBook] = useState<CatalogBook | null>(null);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [snackbar, setSnackbar] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    libraryCirculationApi
      .listReservations({ status: filter, search: debounced || undefined })
      .then((data) => {
        if (cancelled) return;
        setRows(data);
        setError(null);
      })
      .catch((err) => !cancelled && setError(extractErrorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [filter, debounced, token]);

  const reload = () => setToken((n) => n + 1);

  const cancel = async () => {
    const target = cancelTarget;
    setCancelTarget(null);
    if (!target) return;
    try {
      await libraryCirculationApi.cancelReservation(target.id);
      reload();
    } catch (err) {
      setSnackbar(extractErrorMessage(err));
    }
  };

  const reserve = async () => {
    if (!reader || !book) return;
    setSaving(true);
    setDialogError(null);
    try {
      await libraryCirculationApi.reserveForReader(reader.id, book.id);
      setAddOpen(false);
      setReader(null);
      setBook(null);
      reload();
    } catch (err) {
      setDialogError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const list = rows ?? [];
  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, gap: 2, mb: 2 }}>
        <Typography variant="h5">{t('library_circulation.reservations.title')}</Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setDialogError(null); setAddOpen(true); }}>
          {t('library_circulation.reservations.reserve_for_reader')}
        </Button>
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
        <TextField select size="small" label={t('library_circulation.reservations.filter_status')} value={filter} onChange={(e) => setFilter(e.target.value as ReservationListFilter)} sx={{ minWidth: 200 }}>
          {FILTERS.map((f) => (
            <MenuItem key={f} value={f}>
              {t(`library_circulation.reservations.filter_${f}`)}
            </MenuItem>
          ))}
        </TextField>
        <TextField size="small" label={t('library_circulation.reservations.search')} value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 260 }} />
      </Stack>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {rows && list.length === 0 ? <Typography color="text.secondary">{t('library_circulation.reservations.none')}</Typography> : null}
      {list.length > 0 ? (
        <Paginated items={list}>
          {(page) => (
            <TableContainer component={Paper}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('library_circulation.reservations.col_reader')}</TableCell>
                    <TableCell>{t('library_circulation.reservations.col_book')}</TableCell>
                    <TableCell>{t('library_circulation.reservations.col_status')}</TableCell>
                    <TableCell>{t('library_circulation.reservations.col_details')}</TableCell>
                    <TableCell>{t('library_circulation.reservations.col_requested')}</TableCell>
                    <TableCell align="right">{t('core.common.actions')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {page.map((r) => (
                    <TableRow key={r.id} hover>
                      <TableCell>
                        <RouterLink to={`/library-circulation/readers/${r.studentId}`}>{r.readerName ?? r.readerCode}</RouterLink>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {r.readerCode}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <RouterLink to={`/library/books/${r.bookId}`}>{r.title}</RouterLink>
                      </TableCell>
                      <TableCell>
                        <Chip size="small" color={RESERVATION_STATUS_COLOR[r.status]} label={t(`library_circulation.reservations.status_${r.status}`)} />
                      </TableCell>
                      <TableCell>
                        {r.status === 'waiting' && r.position !== null
                          ? t('library_circulation.reservations.staff_position', { position: formatNumber(r.position, language) })
                          : r.status === 'ready'
                            ? t('library_circulation.reservations.staff_held', { code: r.copyCode ?? '', date: r.holdExpiresAt ? formatDateOnly(r.holdExpiresAt, language) : '—' })
                            : '—'}
                      </TableCell>
                      <TableCell>{formatDateOnly(r.createdAt, language)}</TableCell>
                      <TableCell align="right">
                        {r.status === 'waiting' || r.status === 'ready' ? (
                          <Button size="small" color="error" onClick={() => setCancelTarget(r)}>
                            {t('library_circulation.reservations.cancel')}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paginated>
      ) : null}

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{t('library_circulation.reservations.reserve_for_reader')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {dialogError ? <Alert severity="error">{dialogError}</Alert> : null}
            <ReaderAutocomplete value={reader} onChange={setReader} label={t('library_circulation.reservations.reader')} />
            <BookPicker value={book} onChange={setBook} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddOpen(false)}>{t('core.common.cancel')}</Button>
          <Button variant="contained" disabled={!reader || !book || saving} onClick={() => void reserve()}>
            {t('library_circulation.reservations.reserve')}
          </Button>
        </DialogActions>
      </Dialog>
      <ConfirmDialog
        open={cancelTarget !== null}
        title={t('library_circulation.reservations.cancel_title')}
        description={t('library_circulation.reservations.cancel_confirm_staff', { title: cancelTarget?.title ?? '', reader: cancelTarget?.readerName ?? cancelTarget?.readerCode ?? '' })}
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
