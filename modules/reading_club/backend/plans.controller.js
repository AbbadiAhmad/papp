"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlansController = void 0;
const common_1 = require("@nestjs/common");
const add_plan_book_dto_1 = require("./dto/add-plan-book.dto");
const create_reader_plan_dto_1 = require("./dto/create-reader-plan.dto");
const plan_queries_dto_1 = require("./dto/plan-queries.dto");
const reorder_plan_dto_1 = require("./dto/reorder-plan.dto");
const platform_1 = require("./platform");
const plans_service_1 = require("./plans.service");
const fetchGroupItemState = (prisma, req) => prisma.readingClubGroupPlanItem.findUnique({ where: { id: req.params.itemId } });
const fetchReaderItemState = (prisma, req) => prisma.readingClubReaderPlanItem.findUnique({ where: { id: req.params.itemId } });
/**
 * Season reading plans (READING_CLUB-D37). Viewing needs `reading_club.plans.view`; every change — to a group's plan or
 * to one reader's plan — needs `reading_club.plans.manage`.
 */
let PlansController = class PlansController {
    plans;
    constructor(plans) {
        this.plans = plans;
    }
    // --- catalog picker + demand ---------------------------------------------------------------
    async searchBooks(query) {
        return this.plans.searchBooks(query.search);
    }
    async demand(query) {
        return this.plans.getDemand(query);
    }
    // --- a group's master plan ---------------------------------------------------------------------
    async groupPlan(groupId) {
        return this.plans.listGroupPlan(groupId);
    }
    async addToGroupPlan(groupId, dto, user) {
        return this.plans.addToGroupPlan(groupId, dto, user.userId);
    }
    async reorderGroupPlan(groupId, dto) {
        return this.plans.reorderGroupPlan(groupId, dto.itemIds);
    }
    async removeFromGroupPlan(groupId, itemId) {
        return this.plans.removeFromGroupPlan(groupId, itemId);
    }
    // --- one reader's plan -----------------------------------------------------------------------------
    async readerPlan(studentId, episodeId) {
        return this.plans.getReaderPlan(studentId, episodeId);
    }
    async createReaderPlan(studentId, dto, user) {
        return this.plans.createReaderPlan(studentId, dto, user.userId);
    }
    async deleteReaderPlan(studentId) {
        await this.plans.deleteReaderPlan(studentId);
    }
    async addToReaderPlan(studentId, dto, user) {
        return this.plans.addToReaderPlan(studentId, dto, user.userId);
    }
    async reorderReaderPlan(studentId, dto) {
        return this.plans.reorderReaderPlan(studentId, dto.itemIds);
    }
    async removeFromReaderPlan(studentId, itemId) {
        await this.plans.removeFromReaderPlan(studentId, itemId);
    }
};
exports.PlansController = PlansController;
__decorate([
    (0, common_1.Get)('plan/books'),
    (0, platform_1.RequirePermission)('reading_club.plans.manage'),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [plan_queries_dto_1.PlanBookSearchDto]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "searchBooks", null);
__decorate([
    (0, common_1.Get)('plan/demand'),
    (0, platform_1.RequirePermission)('reading_club.plans.view'),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [plan_queries_dto_1.PlanDemandQueryDto]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "demand", null);
__decorate([
    (0, common_1.Get)('groups/:groupId/plan'),
    (0, platform_1.RequirePermission)('reading_club.plans.view'),
    __param(0, (0, common_1.Param)('groupId', new common_1.ParseUUIDPipe())),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "groupPlan", null);
__decorate([
    (0, common_1.Post)('groups/:groupId/plan'),
    (0, platform_1.RequirePermission)('reading_club.plans.manage'),
    (0, platform_1.Audit)({ category: 'reading_club.plans', entityType: 'ReadingClubGroupPlanItem', action: 'add_book' }),
    __param(0, (0, common_1.Param)('groupId', new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, platform_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, add_plan_book_dto_1.AddPlanBookDto, Object]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "addToGroupPlan", null);
__decorate([
    (0, common_1.Put)('groups/:groupId/plan/order'),
    (0, platform_1.RequirePermission)('reading_club.plans.manage'),
    (0, platform_1.Audit)({ category: 'reading_club.plans', entityType: 'ReadingClubGroupPlanItem', action: 'reorder' }),
    __param(0, (0, common_1.Param)('groupId', new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, reorder_plan_dto_1.ReorderPlanDto]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "reorderGroupPlan", null);
__decorate([
    (0, common_1.Delete)('groups/:groupId/plan/items/:itemId'),
    (0, platform_1.RequirePermission)('reading_club.plans.manage'),
    (0, platform_1.Audit)({ category: 'reading_club.plans', entityType: 'ReadingClubGroupPlanItem', action: 'remove_book', fetchState: fetchGroupItemState }),
    __param(0, (0, common_1.Param)('groupId', new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Param)('itemId', new common_1.ParseUUIDPipe())),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "removeFromGroupPlan", null);
__decorate([
    (0, common_1.Get)('readers/:studentId/plan'),
    (0, platform_1.RequirePermission)('reading_club.plans.view'),
    __param(0, (0, common_1.Param)('studentId', new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Query)('episodeId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "readerPlan", null);
__decorate([
    (0, common_1.Post)('readers/:studentId/plan'),
    (0, platform_1.RequirePermission)('reading_club.plans.manage'),
    (0, platform_1.Audit)({ category: 'reading_club.plans', entityType: 'ReadingClubReaderPlan', action: 'create' }),
    __param(0, (0, common_1.Param)('studentId', new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, platform_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, create_reader_plan_dto_1.CreateReaderPlanDto, Object]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "createReaderPlan", null);
__decorate([
    (0, common_1.Delete)('readers/:studentId/plan'),
    (0, common_1.HttpCode)(common_1.HttpStatus.NO_CONTENT),
    (0, platform_1.RequirePermission)('reading_club.plans.manage'),
    (0, platform_1.Audit)({ category: 'reading_club.plans', entityType: 'ReadingClubReaderPlan', action: 'delete' }),
    __param(0, (0, common_1.Param)('studentId', new common_1.ParseUUIDPipe())),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "deleteReaderPlan", null);
__decorate([
    (0, common_1.Post)('readers/:studentId/plan/items'),
    (0, platform_1.RequirePermission)('reading_club.plans.manage'),
    (0, platform_1.Audit)({ category: 'reading_club.plans', entityType: 'ReadingClubReaderPlanItem', action: 'add_book' }),
    __param(0, (0, common_1.Param)('studentId', new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, platform_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, add_plan_book_dto_1.AddPlanBookDto, Object]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "addToReaderPlan", null);
__decorate([
    (0, common_1.Put)('readers/:studentId/plan/order'),
    (0, platform_1.RequirePermission)('reading_club.plans.manage'),
    (0, platform_1.Audit)({ category: 'reading_club.plans', entityType: 'ReadingClubReaderPlanItem', action: 'reorder' }),
    __param(0, (0, common_1.Param)('studentId', new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, reorder_plan_dto_1.ReorderPlanDto]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "reorderReaderPlan", null);
__decorate([
    (0, common_1.Delete)('readers/:studentId/plan/items/:itemId'),
    (0, common_1.HttpCode)(common_1.HttpStatus.NO_CONTENT),
    (0, platform_1.RequirePermission)('reading_club.plans.manage'),
    (0, platform_1.Audit)({ category: 'reading_club.plans', entityType: 'ReadingClubReaderPlanItem', action: 'remove_book', fetchState: fetchReaderItemState }),
    __param(0, (0, common_1.Param)('studentId', new common_1.ParseUUIDPipe())),
    __param(1, (0, common_1.Param)('itemId', new common_1.ParseUUIDPipe())),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], PlansController.prototype, "removeFromReaderPlan", null);
exports.PlansController = PlansController = __decorate([
    (0, common_1.Controller)('api/reading-club'),
    (0, common_1.UseGuards)(platform_1.MustChangePasswordGuard),
    __metadata("design:paramtypes", [plans_service_1.PlansService])
], PlansController);
