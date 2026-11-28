import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import HistoryIcon from '@mui/icons-material/History';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import PrintIcon from '@mui/icons-material/Print';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Menu,
  MenuItem,
  Paper,
  Rating,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ConfirmDialog } from '../../../../apps/web/src/shared/components/ConfirmDialog';
import { QueryStateGate } from '../../../../apps/web/src/shared/components/QueryStateGate';
import { formatDateOnly, formatDateTime } from '../../../../apps/web/src/shared/format';
import { useGuardedQuery } from '../../../../apps/web/src/shared/hooks/useGuardedQuery';
import { extractErrorMessage } from '../../../../apps/web/src/shared/api/httpClient';
import { modulesApi } from '../../../../apps/web/src/shared/api/modules';
import { usePermission, useGatedCall, Can } from '../../../../apps/web/src/shared/permissions';
import { useLanguage } from '../../../../apps/web/src/app/LanguageContext';
import { BookCover, PageHero } from '../../../../apps/web/src/shared/ui/kit';
import { BookFormDialog } from './BookFormDialog';
import { PrintStickerDialog } from './PrintStickerDialog';
import { BookFilesPanel } from './BookFilesPanel';
import { BookReservationPanel } from './BookReservationPanel';
import { Paginated } from '../../../../apps/web/src/shared/components/Paginated';
import {
  libraryCatalogApi,
  type BookCopyStatus,
  type CopyHistoryEntry,
  type CreateBookCopyInput,
  type LibraryBookCopy,
  type UpdateBookInput,
  coverUrl,
  imageUrl,
} from '../api';
import { ImageLightbox, type LightboxImage } from '../ImageLightbox';

// 1.3: at-a-glance status color coding (docs/LIBRARY_IMPROVEMENTS.md §1.3) —
// module-local const, matching every other module's own STATUS_COLOR
// pattern (e.g. modules/library_circulation/frontend/pages/FinesPage.tsx,
// modules/survey/frontend/pages/SurveysListPage.tsx) rather than a shared
// cross-module helper, since no such helper exists anywhere in the
// codebase yet and one module's status enum isn't another's.
const COPY_STATUS_COLOR: Record<BookCopyStatus, 'success' | 'info' | 'error' | 'warning' | 'default'> = {
  available: 'success',
  borrowed: 'info',
  lost: 'error',
  damaged: 'warning',
  maintenance: 'default',
  reserved: 'info',
};

export function BookDetailPage() {
  const { bookId } = useParams<{ bookId: string }>();
  // `?copy=<id>` (from the books list's damaged/lost view) highlights that copy's row and scrolls it into view.
  const [searchParams] = useSearchParams();
  const highlightedCopyId = searchParams.get('copy');
  const { t } = useTranslation();
  const { language } = useLanguage();
  const gated = useGatedCall();
  const canSeeNotes = usePermission('library_catalog.notes.view');
  const { status, data: book, errorMessage, reload } = useGuardedQuery(() =>
    libraryCatalogApi.getBook(bookId as string),
  );
  const galleryImages = book?.files?.images ?? [];
  const lightboxImages: LightboxImage[] = book
    ? [
        ...(book.files?.cover ? [{ url: coverUrl(book.id, book.files.cover.updatedAt), alt: t('library_catalog.files.cover_alt', { title: book.title }) }] : []),
        ...galleryImages.map((image) => ({ url: imageUrl(book.id, image.id), alt: t('library_catalog.files.gallery_alt') })),
      ]
    : [];
  const galleryOffset = book?.files?.cover ? 1 : 0;

  const [copyDialogOpen, setCopyDialogOpen] = useState(false);
  // The same book-level actions the catalog cards offer (LIBRARY_CATALOG-D43).
  const navigate = useNavigate();
  const [bookFormOpen, setBookFormOpen] = useState(false);
  const [confirmRemoveBook, setConfirmRemoveBook] = useState(false);
  // Index into [cover, ...gallery] of the picture shown full-size; null = viewer closed (LIBRARY_CATALOG-D39).
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [editingCopy, setEditingCopy] = useState<LibraryBookCopy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [myRatingValue, setMyRatingValue] = useState<number | null>(null);
  const [myReviewText, setMyReviewText] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingInitializedFor, setRatingInitializedFor] = useState<string | null>(null);

  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuCopy, setMenuCopy] = useState<LibraryBookCopy | null>(null);
  const [historyCopy, setHistoryCopy] = useState<LibraryBookCopy | null>(null);
  const [stickerCopy, setStickerCopy] = useState<LibraryBookCopy | null>(null);
  const [historyEntries, setHistoryEntries] = useState<CopyHistoryEntry[] | null>(null);
  const [pendingRemoveCopy, setPendingRemoveCopy] = useState<LibraryBookCopy | null>(null);

  // §2.1 (docs/LIBRARY_IMPROVEMENTS.md): borrowing history is
  // library_circulation's data, not this (standalone, dependency-free)
  // module's own — library_catalog must never import from
  // library_circulation directly (LIBRARY_CATALOG-D4/D7's one-directional
  // dependsOn), so this only ever shows a plain link into that module's
  // own page, and only once it's confirmed installed. GET
  // /modules/frontend-manifest needs no specific permission (just being
  // logged in), unlike GET /modules — safe to call from any role that can
  // view a book, not just modules.view holders.
  const [circulationInstalled, setCirculationInstalled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    modulesApi
      .getFrontendManifest()
      .then((manifests) => {
        if (!cancelled) setCirculationInstalled(manifests.some((m) => m.key === 'library_circulation'));
      })
      .catch(() => {
        // Silently no-op: link just stays hidden, same as any other
        // module-manifest fetch failure elsewhere in the shell.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleEditCopy = (copy: LibraryBookCopy) => {
    setEditingCopy(copy);
    setCopyDialogOpen(true);
  };

  // Pre-fill the "rate this book" widget with the caller's own existing
  // rating once per book load — never re-synced on every render, so the
  // reader's in-progress edit isn't clobbered by a background reload.
  if (book && ratingInitializedFor !== book.id) {
    setRatingInitializedFor(book.id);
    setMyRatingValue(book.myRating?.rating ?? null);
    setMyReviewText(book.myRating?.review ?? '');
  }

  const submitMyRating = async () => {
    if (!bookId || !myRatingValue) return;
    setRatingBusy(true);
    setError(null);
    try {
      await gated('library_catalog.books.rate', () =>
        libraryCatalogApi.rateBook(bookId, { rating: myRatingValue, review: myReviewText.trim() || undefined }),
      );
      reload();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setRatingBusy(false);
    }
  };

  const removeMyRating = async () => {
    if (!bookId) return;
    setRatingBusy(true);
    setError(null);
    try {
      await gated('library_catalog.books.rate', () => libraryCatalogApi.removeRating(bookId));
      setMyRatingValue(null);
      setMyReviewText('');
      reload();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setRatingBusy(false);
    }
  };

  const handleOpenMenu = (event: React.MouseEvent<HTMLElement>, copy: LibraryBookCopy) => {
    setMenuAnchor(event.currentTarget);
    setMenuCopy(copy);
  };
  const handleCloseMenu = () => {
    setMenuAnchor(null);
    setMenuCopy(null);
  };

  const handleQuickStatus = async (copy: LibraryBookCopy, newStatus: BookCopyStatus) => {
    handleCloseMenu();
    try {
      await gated('library_catalog.books.update', () =>
        libraryCatalogApi.updateCopy(bookId as string, copy.id, { status: newStatus }),
      );
      reload();
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const handleViewHistory = async (copy: LibraryBookCopy) => {
    handleCloseMenu();
    setHistoryCopy(copy);
    try {
      const entries = await libraryCatalogApi.getCopyHistory(bookId as string, copy.id);
      setHistoryEntries(entries);
    } catch (err) {
      setError(extractErrorMessage(err));
      setHistoryCopy(null);
    }
  };

  const handleRemoveCopy = async () => {
    if (!pendingRemoveCopy) return;
    try {
      await gated('library_catalog.books.delete', () => libraryCatalogApi.removeCopy(bookId as string, pendingRemoveCopy.id));
      reload();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setPendingRemoveCopy(null);
    }
  };

  return (
    <Box>
      <ImageLightbox images={lightboxImages} index={lightboxIndex} onClose={() => setLightboxIndex(null)} />
      <QueryStateGate status={status} errorMessage={errorMessage} onRetry={reload}>
        {book ? (
          <Stack spacing={3}>
            {galleryImages.length > 0 ? (
              <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }} data-testid="book-gallery">
                {galleryImages.map((image, i) => (
                  <Box
                    key={image.id}
                    component="img"
                    src={imageUrl(book.id, image.id, true)}
                    alt={t('library_catalog.files.gallery_alt')}
                    loading="lazy"
                    role="button"
                    tabIndex={0}
                    aria-label={t('library_catalog.gallery.open')}
                    onClick={() => setLightboxIndex(i + galleryOffset)}
                    onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setLightboxIndex(i + galleryOffset)}
                    sx={{ width: 88, height: 88, objectFit: 'cover', borderRadius: 1, cursor: 'zoom-in' }}
                  />
                ))}
              </Stack>
            ) : null}
            <PageHero
              media={
                <Box sx={{ width: 96, flexShrink: 0 }}>
                  {book.files?.cover ? (
                    <Box
                      component="img"
                      src={coverUrl(book.id, book.files.cover.updatedAt, true)}
                      alt={t('library_catalog.files.cover_alt', { title: book.title })}
                      role="button"
                      tabIndex={0}
                      aria-label={t('library_catalog.gallery.open')}
                      onClick={() => setLightboxIndex(0)}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setLightboxIndex(0)}
                      sx={{ display: 'block', width: '100%', borderRadius: 1, objectFit: 'cover', cursor: 'zoom-in' }}
                    />
                  ) : (
                    <BookCover title={book.title} author={book.author} />
                  )}
                </Box>
              }
              title={book.title}
              subtitle={
                <>
                  {book.author ?? t('library_catalog.fields.no_author')} · {book.category ?? '—'}
                  {circulationInstalled ? (
                    <Box component="span" sx={{ display: 'block', mt: 0.5 }}>
                      <RouterLink to={`/library-circulation/books/${book.id}/history`}>{t('library_catalog.books.view_borrowing_history')}</RouterLink>
                    </Box>
                  ) : null}
                </>
              }
              action={
                // All three stay visible buttons (wrapping on narrow screens), not a "⋮" menu: on this page they are the
                // book's main controls and a menu hid Edit/Delete on phones (LIBRARY_CATALOG-D43).
                <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
                  <Can permission="library_catalog.books.create">
                    <Button startIcon={<AddIcon />} variant="contained" onClick={() => setCopyDialogOpen(true)}>
                      {t('library_catalog.actions.add_copy')}
                    </Button>
                  </Can>
                  <Can permission="library_catalog.books.update">
                    <Button startIcon={<EditIcon />} variant="outlined" onClick={() => setBookFormOpen(true)}>
                      {t('core.common.edit')}
                    </Button>
                  </Can>
                  <Can permission="library_catalog.books.delete">
                    <Button startIcon={<DeleteIcon />} variant="outlined" color="error" onClick={() => setConfirmRemoveBook(true)}>
                      {t('core.common.delete')}
                    </Button>
                  </Can>
                </Stack>
              }
            />

            {error ? <Alert severity="error">{error}</Alert> : null}

            {circulationInstalled ? <BookReservationPanel bookId={book.id} /> : null}

            <BookFilesPanel bookId={book.id} files={book.files} onChanged={reload} />

            <Paper sx={{ p: 2 }}>
              <Stack spacing={1}>
                <Typography variant="subtitle2">{t('library_catalog.fields.description')}</Typography>
                <Typography variant="body2">{book.description ?? '—'}</Typography>
                <Stack direction="row" spacing={3} sx={{ mt: 1 }}>
                  <Typography variant="body2">
                    {t('library_catalog.fields.publisher')}: {book.publisher ?? '—'}
                  </Typography>
                  <Typography variant="body2">
                    {t('library_catalog.fields.reading_level')}: {book.readingLevel ?? '—'}
                  </Typography>
                  <Typography variant="body2">
                    {t('library_catalog.fields.language')}: {book.language ?? '—'}
                  </Typography>
                  <Typography variant="body2">
                    {t('library_catalog.fields.page_count')}: {book.pageCount ?? '—'}
                  </Typography>
                </Stack>
              </Stack>
            </Paper>

            <Paper sx={{ p: 2 }}>
              <Stack spacing={2}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography variant="h6">{t('library_catalog.ratings.title')}</Typography>
                  {book.ratingsCount ? (
                    <>
                      <Rating value={book.averageRating ?? 0} precision={0.1} readOnly />
                      <Typography variant="body2" color="text.secondary">
                        {(book.averageRating ?? 0).toFixed(1)} ({t('library_catalog.ratings.count', { count: book.ratingsCount })})
                      </Typography>
                    </>
                  ) : (
                    <Typography variant="body2" color="text.secondary">
                      {t('library_catalog.ratings.none_yet')}
                    </Typography>
                  )}
                </Stack>

                <Can permission="library_catalog.books.rate">
                  <Stack spacing={1} sx={{ p: 1.5, bgcolor: 'action.hover', borderRadius: 1 }}>
                    <Typography variant="subtitle2">{t('library_catalog.ratings.rate_this_book')}</Typography>
                    <Rating
                      value={myRatingValue}
                      onChange={(_, value) => setMyRatingValue(value)}
                      disabled={ratingBusy}
                    />
                    <TextField
                      label={t('library_catalog.ratings.review_label')}
                      value={myReviewText}
                      onChange={(e) => setMyReviewText(e.target.value)}
                      multiline
                      minRows={2}
                      disabled={ratingBusy}
                      fullWidth
                    />
                    <Stack direction="row" spacing={1}>
                      <Button variant="contained" size="small" onClick={submitMyRating} disabled={ratingBusy || !myRatingValue}>
                        {t('library_catalog.ratings.submit_button')}
                      </Button>
                      {book.myRating ? (
                        <Button size="small" onClick={removeMyRating} disabled={ratingBusy}>
                          {t('library_catalog.ratings.remove_button')}
                        </Button>
                      ) : null}
                    </Stack>
                    {book.myRating?.review && book.myRating.reviewStatus !== 'approved' ? (
                      <Chip
                        size="small"
                        label={t(`library_catalog.ratings.review_status.${book.myRating.reviewStatus}`)}
                        color={book.myRating.reviewStatus === 'rejected' ? 'error' : 'warning'}
                        sx={{ alignSelf: 'flex-start' }}
                      />
                    ) : null}
                  </Stack>
                </Can>

                {book.ratings.length > 0 ? (
                  <Stack spacing={1.5} divider={<Box sx={{ borderBottom: 1, borderColor: 'divider' }} />}>
                    {book.ratings.map((r) => (
                      <Box key={r.id}>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                          <Typography variant="body2" sx={{ fontWeight: 'bold' }}>
                            {r.userName ?? t('library_catalog.ratings.anonymous_reader')}
                          </Typography>
                          <Rating value={r.rating} size="small" readOnly />
                          <Typography variant="caption" color="text.secondary">
                            {formatDateOnly(r.updatedAt, language)}
                          </Typography>
                          {r.reviewStatus !== 'approved' ? (
                            <Chip
                              size="small"
                              label={t(`library_catalog.ratings.review_status.${r.reviewStatus}`)}
                              color={r.reviewStatus === 'rejected' ? 'error' : 'warning'}
                            />
                          ) : null}
                        </Stack>
                        {r.review ? (
                          <Typography variant="body2" sx={{ mt: 0.5 }}>
                            {r.review}
                          </Typography>
                        ) : null}
                      </Box>
                    ))}
                  </Stack>
                ) : null}
              </Stack>
            </Paper>

            {canSeeNotes && book.internalNote ? (
              <Paper sx={{ p: 2, borderInlineStart: 4, borderColor: 'warning.main', borderInlineStartStyle: 'solid' }}>
                <Typography variant="subtitle2">{t('library_catalog.fields.internal_note')}</Typography>
                <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{book.internalNote}</Typography>
                <Typography variant="caption" color="text.secondary">{t('library_catalog.fields.internal_note_hint')}</Typography>
              </Paper>
            ) : null}

            <Typography variant="h6">{t('library_catalog.copies.title')}</Typography>
            <Paginated items={(book.copies ?? [])}>
            {(pageRows) => (
            <TableContainer component={Paper}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('library_catalog.copies.qr_code')}</TableCell>
                    <TableCell>{t('library_catalog.copies.status')}</TableCell>
                    <TableCell>{t('library_catalog.copies.condition')}</TableCell>
                    <TableCell>{t('library_catalog.copies.location')}</TableCell>
                    <TableCell>{t('library_catalog.copies.acquisition_date')}</TableCell>
                    {canSeeNotes ? <TableCell>{t('library_catalog.copies.internal_note')}</TableCell> : null}
                    <TableCell align="right">{t('core.common.actions')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pageRows.map((copy) => (
                    <TableRow
                      key={copy.id}
                      hover
                      selected={copy.id === highlightedCopyId}
                      ref={copy.id === highlightedCopyId ? (el) => el?.scrollIntoView?.({ block: 'center' }) : undefined}
                      sx={copy.id === highlightedCopyId ? { outline: '2px solid', outlineColor: 'warning.main', outlineOffset: -2 } : undefined}
                    >
                      <TableCell>{copy.qrCode}</TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          color={COPY_STATUS_COLOR[copy.status]}
                          label={t(`library_catalog.copy_status.${copy.status}`)}
                        />
                      </TableCell>
                      <TableCell>{copy.condition ?? '—'}</TableCell>
                      <TableCell>{copy.location ?? '—'}</TableCell>
                      <TableCell>
                        {copy.acquisitionDate ? formatDateOnly(copy.acquisitionDate, language) : '—'}
                      </TableCell>
                      {canSeeNotes ? <TableCell sx={{ maxWidth: 240, whiteSpace: 'pre-wrap' }}>{copy.internalNote ?? '—'}</TableCell> : null}
                      <TableCell align="right">
                        <IconButton
                          size="small"
                          onClick={(e) => handleOpenMenu(e, copy)}
                          aria-label={t('core.common.actions')}
                        >
                          <MoreVertIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
            )}
            </Paginated>
          </Stack>
        ) : null}
      </QueryStateGate>

      <Menu anchorEl={menuAnchor} open={menuAnchor !== null} onClose={handleCloseMenu}>
        <MenuItem onClick={() => menuCopy && handleViewHistory(menuCopy)}>
          <HistoryIcon fontSize="small" sx={{ me: 1 }} />
          {t('library_catalog.copies.view_history')}
        </MenuItem>
        <Can permission="library_catalog.copies.print_codes">
          <MenuItem
            onClick={() => {
              if (!menuCopy) return;
              const target = menuCopy;
              handleCloseMenu();
              setStickerCopy(target);
            }}
          >
            <PrintIcon fontSize="small" sx={{ me: 1 }} />
            {t('library_catalog.print_sticker.menu')}
          </MenuItem>
        </Can>
        <Can permission="library_catalog.books.update">
          <MenuItem
            onClick={() => {
              if (!menuCopy) return;
              handleCloseMenu();
              handleEditCopy(menuCopy);
            }}
          >
            <EditIcon fontSize="small" sx={{ me: 1 }} />
            {t('library_catalog.copies.update_status')}
          </MenuItem>
          <MenuItem onClick={() => menuCopy && handleQuickStatus(menuCopy, 'damaged')} disabled={menuCopy?.status === 'damaged'}>
            {t('library_catalog.copies.mark_damaged')}
          </MenuItem>
          <MenuItem onClick={() => menuCopy && handleQuickStatus(menuCopy, 'lost')} disabled={menuCopy?.status === 'lost'}>
            {t('library_catalog.copies.mark_lost')}
          </MenuItem>
          <MenuItem
            onClick={() => menuCopy && handleQuickStatus(menuCopy, 'available')}
            disabled={menuCopy?.status === 'available'}
          >
            {t('library_catalog.copies.mark_available')}
          </MenuItem>
        </Can>
        <Can permission="library_catalog.books.delete">
          <MenuItem
            onClick={() => {
              if (!menuCopy) return;
              const copy = menuCopy;
              handleCloseMenu();
              setPendingRemoveCopy(copy);
            }}
          >
            <DeleteIcon fontSize="small" sx={{ me: 1 }} />
            {t('core.common.delete')}
          </MenuItem>
        </Can>
      </Menu>

      {book ? <PrintStickerDialog open={stickerCopy !== null} book={book} copy={stickerCopy} onClose={() => setStickerCopy(null)} /> : null}

      <Dialog open={historyCopy !== null} onClose={() => setHistoryCopy(null)} maxWidth="sm" fullWidth>
        <DialogTitle>
          {t('library_catalog.copies.history_title', { qrCode: historyCopy?.qrCode ?? '' })}
        </DialogTitle>
        <DialogContent>
          {historyEntries === null ? (
            <Typography variant="body2" color="text.secondary">
              {t('core.common.loading')}
            </Typography>
          ) : historyEntries.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t('library_catalog.copies.no_history')}
            </Typography>
          ) : (
            <List dense>
              {historyEntries
                .slice()
                .reverse()
                .map((entry, index) => (
                  <ListItem key={index} divider>
                    <ListItemText
                      primary={formatDateTime(entry.timestamp, language)}
                      secondary={Object.entries(entry.changes)
                        .map(
                          ([field, change]) =>
                            `${t(`library_catalog.copies.${field}`, field)}: ${change.before ?? '—'} → ${change.after ?? '—'}`,
                        )
                        .join(' · ')}
                    />
                  </ListItem>
                ))}
            </List>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setHistoryCopy(null)}>{t('core.common.close')}</Button>
        </DialogActions>
      </Dialog>

      <BookFormDialog
        open={bookFormOpen}
        book={book ?? null}
        onClose={() => setBookFormOpen(false)}
        onSubmit={async (dto) => {
          await gated('library_catalog.books.update', () => libraryCatalogApi.updateBook(bookId as string, dto as UpdateBookInput));
          reload();
        }}
      />

      <ConfirmDialog
        open={confirmRemoveBook}
        title={t('library_catalog.books.delete_title')}
        description={t('library_catalog.books.delete_confirm', { title: book?.title ?? '' })}
        confirmLabel={t('core.common.delete')}
        confirmColor="error"
        onCancel={() => setConfirmRemoveBook(false)}
        onConfirm={async () => {
          setConfirmRemoveBook(false);
          try {
            await gated('library_catalog.books.delete', () => libraryCatalogApi.removeBook(bookId as string));
            navigate('/library/books');
          } catch (err) {
            // e.g. "still has N registered copies - remove them first"
            setError(extractErrorMessage(err));
          }
        }}
      />

      <ConfirmDialog
        open={pendingRemoveCopy !== null}
        title={t('library_catalog.copies.delete_title')}
        description={t('library_catalog.copies.delete_confirm', { qrCode: pendingRemoveCopy?.qrCode ?? '' })}
        confirmLabel={t('core.common.delete')}
        confirmColor="error"
        onCancel={() => setPendingRemoveCopy(null)}
        onConfirm={handleRemoveCopy}
      />

      <AddCopyDialog
        open={copyDialogOpen}
        copy={editingCopy}
        onClose={() => {
          setCopyDialogOpen(false);
          setEditingCopy(null);
        }}
        onSubmit={async (dto: any) => {
          try {
            if (editingCopy) {
              await gated('library_catalog.books.update', () =>
                libraryCatalogApi.updateCopy(bookId as string, editingCopy.id, dto),
              );
            } else {
              await gated('library_catalog.books.create', () => libraryCatalogApi.createCopy(bookId as string, dto as CreateBookCopyInput));
            }
            setCopyDialogOpen(false);
            setEditingCopy(null);
            reload();
          } catch (submitError) {
            setError(extractErrorMessage(submitError));
          }
        }}
      />
    </Box>
  );
}

function AddCopyDialog({
  open,
  copy,
  onClose,
  onSubmit,
}: {
  open: boolean;
  copy?: LibraryBookCopy | null;
  onClose: () => void;
  onSubmit: (dto: any) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [qrCode, setQrCode] = useState('');
  const [location, setLocation] = useState('');
  const [condition, setCondition] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const canSeeNotes = usePermission('library_catalog.notes.view');
  const [submitting, setSubmitting] = useState(false);

  const isEditing = !!copy;

  const handleOpen = () => {
    if (open && copy) {
      setQrCode(copy.qrCode);
      setLocation(copy.location ?? '');
      setCondition(copy.condition ?? '');
      setInternalNote(copy.internalNote ?? '');
    } else if (open && !copy) {
      // Not pre-filled: blank = the server assigns the next ID; a typed ID is checked for clashes (D39).
      setQrCode('');
      setLocation('');
      setCondition('');
      setInternalNote('');
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      if (isEditing) {
        // The note is sent only by a user who may see it, and only when it changed (blank clears it).
        const noteChanged = canSeeNotes && internalNote !== (copy?.internalNote ?? '');
        await onSubmit({ location: location || undefined, condition: condition || undefined, ...(noteChanged ? { internalNote } : {}) });
      } else {
        // Sent as undefined (never '') when cleared — a present-but-empty
        // qrCode fails @MinLength(1); only a truly OMITTED field triggers
        // server-side auto-generation.
        await onSubmit({ qrCode: qrCode.trim() || undefined, location: location || undefined, condition: condition || undefined, ...(canSeeNotes && internalNote.trim() ? { internalNote } : {}) });
      }
      setQrCode('');
      setLocation('');
      setCondition('');
      setInternalNote('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onTransitionEnter={handleOpen} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{isEditing ? t('core.common.edit') : t('library_catalog.actions.add_copy')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label={t('library_catalog.copies.qr_code')}
            value={qrCode}
            onChange={(e) => setQrCode(e.target.value)}
            autoFocus
            helperText={isEditing ? undefined : t('library_catalog.copies.qr_code_suggested_hint')}
          />
          <TextField
            label={t('library_catalog.copies.condition')}
            value={condition}
            onChange={(e) => setCondition(e.target.value)}
          />
          <TextField
            label={t('library_catalog.copies.location')}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
          {canSeeNotes ? (
            <TextField
              label={t('library_catalog.copies.internal_note')}
              value={internalNote}
              onChange={(e) => setInternalNote(e.target.value)}
              helperText={t('library_catalog.fields.internal_note_hint')}
              multiline
              minRows={2}
              slotProps={{ htmlInput: { maxLength: 5000 } }}
            />
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}>
          {t('core.common.cancel')}
        </Button>
        <Button onClick={handleSubmit} variant="contained" disabled={submitting}>
          {t('core.common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
