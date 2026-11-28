import { Autocomplete, Box, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { readingClubApi, type PlanBook } from '../api';

/**
 * Searches the library catalog (title / author) for a book to put in a reading plan. The server does the filtering,
 * so only a handful of results are ever loaded. Shows the reading level and how many copies exist, because that is
 * what the librarian is weighing when choosing a book (READING_CLUB-D37).
 */
export function PlanBookPicker({ value, onChange }: { value: PlanBook | null; onChange: (book: PlanBook | null) => void }) {
  const { t } = useTranslation();
  const [input, setInput] = useState('');
  const [options, setOptions] = useState<PlanBook[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      readingClubApi
        .searchPlanBooks(input.trim() || undefined)
        .then((books) => {
          if (!cancelled) setOptions(books);
        })
        .catch(() => {
          if (!cancelled) setOptions([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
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
      loading={loading}
      // The server already filtered by the typed text.
      filterOptions={(all) => all}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionLabel={(book) => book.title}
      onChange={(_e, book) => onChange(book)}
      onInputChange={(_e, text, reason) => reason === 'input' && setInput(text)}
      noOptionsText={t('reading_club.plans.no_books_found')}
      loadingText={t('core.common.loading')}
      sx={{ minWidth: 260, flex: 1 }}
      renderInput={(params) => <TextField {...params} label={t('reading_club.plans.book_search')} />}
      renderOption={(props, book) => (
        <li {...props} key={book.id}>
          <Box>
            <Typography variant="body2">{book.title}</Typography>
            <Typography variant="caption" color="text.secondary">
              {[book.author, book.readingLevel, t('reading_club.plans.copies_short', { available: book.availableCopies, total: book.totalCopies })].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        </li>
      )}
    />
  );
}
