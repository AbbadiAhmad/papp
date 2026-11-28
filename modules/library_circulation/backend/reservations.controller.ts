import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import type { Request } from 'express';
import { CreateReservationDto, CreateReservationForReaderDto } from './dto/create-reservation.dto';
import { ListReservationsDto } from './dto/list-reservations.dto';
import { Audit, AuthenticatedUser, CurrentUser, MustChangePasswordGuard, RequirePermission } from './platform';
import { ReservationsService } from './reservations.service';

const fetchReservationState = (prisma: PrismaClient, req: Request) =>
  prisma.libraryReservation.findUnique({ where: { id: req.params.reservationId as string } });

/**
 * Book reservations (LIBRARY_CIRCULATION-D60). A reader (`reservations.own`) reserves, sees and cancels their OWN
 * reservations; staff (`reservations.manage`) see every queue, reserve for a reader and cancel any reservation.
 * The two sets of routes are separate because this platform allows one static permission per route.
 */
@Controller('api/library-circulation/reservations')
@UseGuards(MustChangePasswordGuard)
export class ReservationsController {
  constructor(private readonly reservations: ReservationsService) {}

  // --- a reader's own -------------------------------------------------------------------------------

  @Get('mine')
  @RequirePermission('library_circulation.reservations.own')
  async mine(@CurrentUser() user: AuthenticatedUser) {
    return this.reservations.listMine(user.userId);
  }

  @Get('book/:bookId/status')
  @RequirePermission('library_circulation.reservations.own')
  async bookStatus(@Param('bookId', new ParseUUIDPipe()) bookId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.reservations.bookStatusForUser(bookId, user.userId);
  }

  @Post('mine')
  @RequirePermission('library_circulation.reservations.own')
  @Audit({ category: 'library_circulation.reservations', entityType: 'LibraryReservation', action: 'create' })
  async reserve(@Body() dto: CreateReservationDto, @CurrentUser() user: AuthenticatedUser) {
    const student = await this.reservations.studentForUser(user.userId);
    return this.reservations.create(dto.bookId, student.id, user.userId);
  }

  @Post('mine/:reservationId/cancel')
  @RequirePermission('library_circulation.reservations.own')
  @Audit({ category: 'library_circulation.reservations', entityType: 'LibraryReservation', action: 'cancel', fetchState: fetchReservationState })
  async cancelMine(@Param('reservationId', new ParseUUIDPipe()) reservationId: string, @CurrentUser() user: AuthenticatedUser) {
    const student = await this.reservations.studentForUser(user.userId);
    return this.reservations.cancel(reservationId, { userId: user.userId, ownStudentId: student.id });
  }

  // --- staff -------------------------------------------------------------------------------------------

  @Get()
  @RequirePermission('library_circulation.reservations.manage')
  async list(@Query() query: ListReservationsDto) {
    return this.reservations.listAll(query);
  }

  @Get('book/:bookId/queue')
  @RequirePermission('library_circulation.reservations.manage')
  async queue(@Param('bookId', new ParseUUIDPipe()) bookId: string) {
    return this.reservations.queueForBook(bookId);
  }

  @Post('for-reader')
  @RequirePermission('library_circulation.reservations.manage')
  @Audit({ category: 'library_circulation.reservations', entityType: 'LibraryReservation', action: 'create_for_reader' })
  async reserveForReader(@Body() dto: CreateReservationForReaderDto, @CurrentUser() user: AuthenticatedUser) {
    return this.reservations.create(dto.bookId, dto.studentId, user.userId);
  }

  @Post(':reservationId/cancel')
  @RequirePermission('library_circulation.reservations.manage')
  @Audit({ category: 'library_circulation.reservations', entityType: 'LibraryReservation', action: 'cancel_by_staff', fetchState: fetchReservationState })
  async cancel(@Param('reservationId', new ParseUUIDPipe()) reservationId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.reservations.cancel(reservationId, { userId: user.userId, ownStudentId: null });
  }
}
