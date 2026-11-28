import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import type { Request } from 'express';
import { AddPlanBookDto } from './dto/add-plan-book.dto';
import { CreateReaderPlanDto } from './dto/create-reader-plan.dto';
import { PlanBookSearchDto, PlanDemandQueryDto } from './dto/plan-queries.dto';
import { ReorderPlanDto } from './dto/reorder-plan.dto';
import { Audit, AuthenticatedUser, CurrentUser, MustChangePasswordGuard, RequirePermission } from './platform';
import { PlansService } from './plans.service';

const fetchGroupItemState = (prisma: PrismaClient, req: Request) =>
  prisma.readingClubGroupPlanItem.findUnique({ where: { id: req.params.itemId as string } });
const fetchReaderItemState = (prisma: PrismaClient, req: Request) =>
  prisma.readingClubReaderPlanItem.findUnique({ where: { id: req.params.itemId as string } });

/**
 * Season reading plans (READING_CLUB-D37). Viewing needs `reading_club.plans.view`; every change — to a group's plan or
 * to one reader's plan — needs `reading_club.plans.manage`.
 */
@Controller('api/reading-club')
@UseGuards(MustChangePasswordGuard)
export class PlansController {
  constructor(private readonly plans: PlansService) {}

  // --- catalog picker + demand ---------------------------------------------------------------

  @Get('plan/books')
  @RequirePermission('reading_club.plans.manage')
  async searchBooks(@Query() query: PlanBookSearchDto) {
    return this.plans.searchBooks(query.search);
  }

  @Get('plan/demand')
  @RequirePermission('reading_club.plans.view')
  async demand(@Query() query: PlanDemandQueryDto) {
    return this.plans.getDemand(query);
  }

  // --- a group's master plan ---------------------------------------------------------------------

  @Get('groups/:groupId/plan')
  @RequirePermission('reading_club.plans.view')
  async groupPlan(@Param('groupId', new ParseUUIDPipe()) groupId: string) {
    return this.plans.listGroupPlan(groupId);
  }

  @Post('groups/:groupId/plan')
  @RequirePermission('reading_club.plans.manage')
  @Audit({ category: 'reading_club.plans', entityType: 'ReadingClubGroupPlanItem', action: 'add_book' })
  async addToGroupPlan(@Param('groupId', new ParseUUIDPipe()) groupId: string, @Body() dto: AddPlanBookDto, @CurrentUser() user: AuthenticatedUser) {
    return this.plans.addToGroupPlan(groupId, dto, user.userId);
  }

  @Put('groups/:groupId/plan/order')
  @RequirePermission('reading_club.plans.manage')
  @Audit({ category: 'reading_club.plans', entityType: 'ReadingClubGroupPlanItem', action: 'reorder' })
  async reorderGroupPlan(@Param('groupId', new ParseUUIDPipe()) groupId: string, @Body() dto: ReorderPlanDto) {
    return this.plans.reorderGroupPlan(groupId, dto.itemIds);
  }

  @Delete('groups/:groupId/plan/items/:itemId')
  @RequirePermission('reading_club.plans.manage')
  @Audit({ category: 'reading_club.plans', entityType: 'ReadingClubGroupPlanItem', action: 'remove_book', fetchState: fetchGroupItemState })
  async removeFromGroupPlan(@Param('groupId', new ParseUUIDPipe()) groupId: string, @Param('itemId', new ParseUUIDPipe()) itemId: string) {
    return this.plans.removeFromGroupPlan(groupId, itemId);
  }

  // --- one reader's plan -----------------------------------------------------------------------------

  @Get('readers/:studentId/plan')
  @RequirePermission('reading_club.plans.view')
  async readerPlan(@Param('studentId', new ParseUUIDPipe()) studentId: string, @Query('episodeId') episodeId?: string) {
    return this.plans.getReaderPlan(studentId, episodeId);
  }

  @Post('readers/:studentId/plan')
  @RequirePermission('reading_club.plans.manage')
  @Audit({ category: 'reading_club.plans', entityType: 'ReadingClubReaderPlan', action: 'create' })
  async createReaderPlan(@Param('studentId', new ParseUUIDPipe()) studentId: string, @Body() dto: CreateReaderPlanDto, @CurrentUser() user: AuthenticatedUser) {
    return this.plans.createReaderPlan(studentId, dto, user.userId);
  }

  @Delete('readers/:studentId/plan')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('reading_club.plans.manage')
  @Audit({ category: 'reading_club.plans', entityType: 'ReadingClubReaderPlan', action: 'delete' })
  async deleteReaderPlan(@Param('studentId', new ParseUUIDPipe()) studentId: string): Promise<void> {
    await this.plans.deleteReaderPlan(studentId);
  }

  @Post('readers/:studentId/plan/items')
  @RequirePermission('reading_club.plans.manage')
  @Audit({ category: 'reading_club.plans', entityType: 'ReadingClubReaderPlanItem', action: 'add_book' })
  async addToReaderPlan(@Param('studentId', new ParseUUIDPipe()) studentId: string, @Body() dto: AddPlanBookDto, @CurrentUser() user: AuthenticatedUser) {
    return this.plans.addToReaderPlan(studentId, dto, user.userId);
  }

  @Put('readers/:studentId/plan/order')
  @RequirePermission('reading_club.plans.manage')
  @Audit({ category: 'reading_club.plans', entityType: 'ReadingClubReaderPlanItem', action: 'reorder' })
  async reorderReaderPlan(@Param('studentId', new ParseUUIDPipe()) studentId: string, @Body() dto: ReorderPlanDto) {
    return this.plans.reorderReaderPlan(studentId, dto.itemIds);
  }

  @Delete('readers/:studentId/plan/items/:itemId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('reading_club.plans.manage')
  @Audit({ category: 'reading_club.plans', entityType: 'ReadingClubReaderPlanItem', action: 'remove_book', fetchState: fetchReaderItemState })
  async removeFromReaderPlan(@Param('studentId', new ParseUUIDPipe()) studentId: string, @Param('itemId', new ParseUUIDPipe()) itemId: string): Promise<void> {
    await this.plans.removeFromReaderPlan(studentId, itemId);
  }
}
