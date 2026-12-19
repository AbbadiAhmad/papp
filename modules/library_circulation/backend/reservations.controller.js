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
exports.ReservationsController = void 0;
const common_1 = require("@nestjs/common");
const create_reservation_dto_1 = require("./dto/create-reservation.dto");
const list_reservations_dto_1 = require("./dto/list-reservations.dto");
const platform_1 = require("./platform");
const reservations_service_1 = require("./reservations.service");
const fetchReservationState = (prisma, req) => prisma.libraryReservation.findUnique({ where: { id: req.params.reservationId } });
/**
 * Book reservations (LIBRARY_CIRCULATION-D60). A reader (`reservations.own`) reserves, sees and cancels their OWN
 * reservations; staff (`reservations.manage`) see every queue, reserve for a reader and cancel any reservation.
 * The two sets of routes are separate because this platform allows one static permission per route.
 */
let ReservationsController = class ReservationsController {
    reservations;
    constructor(reservations) {
        this.reservations = reservations;
    }
    // --- a reader's own -------------------------------------------------------------------------------
    async mine(user) {
        return this.reservations.listMine(user.userId);
    }
    async bookStatus(bookId, user) {
        return this.reservations.bookStatusForUser(bookId, user.userId);
    }
    async reserve(dto, user) {
        const student = await this.reservations.studentForUser(user.userId);
        return this.reservations.create(dto.bookId, student.id, user.userId);
    }
    async cancelMine(reservationId, user) {
        const student = await this.reservations.studentForUser(user.userId);
        return this.reservations.cancel(reservationId, { userId: user.userId, ownStudentId: student.id });
    }
    // --- staff -------------------------------------------------------------------------------------------
    async list(query) {
        return this.reservations.listAll(query);
    }
    async queue(bookId) {
        return this.reservations.queueForBook(bookId);
    }
    async reserveForReader(dto, user) {
        return this.reservations.create(dto.bookId, dto.studentId, user.userId);
    }
    async cancel(reservationId, user) {
        return this.reservations.cancel(reservationId, { userId: user.userId, ownStudentId: null });
    }
};
exports.ReservationsController = ReservationsController;
__decorate([
    (0, common_1.Get)('mine'),
    (0, platform_1.RequirePermission)('library_circulation.reservations.own'),
    __param(0, (0, platform_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], ReservationsController.prototype, "mine", null);
__decorate([
    (0, common_1.Get)('book/:bookId/status'),
    (0, platform_1.RequirePermission)('library_circulation.reservations.own'),
    __param(0, (0, common_1.Param)('bookId', new common_1.ParseUUIDPipe())),
    __param(1, (0, platform_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ReservationsController.prototype, "bookStatus", null);
__decorate([
    (0, common_1.Post)('mine'),
    (0, platform_1.RequirePermission)('library_circulation.reservations.own'),
    (0, platform_1.Audit)({ category: 'library_circulation.reservations', entityType: 'LibraryReservation', action: 'create' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, platform_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [create_reservation_dto_1.CreateReservationDto, Object]),
    __metadata("design:returntype", Promise)
], ReservationsController.prototype, "reserve", null);
__decorate([
    (0, common_1.Post)('mine/:reservationId/cancel'),
    (0, platform_1.RequirePermission)('library_circulation.reservations.own'),
    (0, platform_1.Audit)({ category: 'library_circulation.reservations', entityType: 'LibraryReservation', action: 'cancel', fetchState: fetchReservationState }),
    __param(0, (0, common_1.Param)('reservationId', new common_1.ParseUUIDPipe())),
    __param(1, (0, platform_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ReservationsController.prototype, "cancelMine", null);
__decorate([
    (0, common_1.Get)(),
    (0, platform_1.RequirePermission)('library_circulation.reservations.manage'),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [list_reservations_dto_1.ListReservationsDto]),
    __metadata("design:returntype", Promise)
], ReservationsController.prototype, "list", null);
__decorate([
    (0, common_1.Get)('book/:bookId/queue'),
    (0, platform_1.RequirePermission)('library_circulation.reservations.manage'),
    __param(0, (0, common_1.Param)('bookId', new common_1.ParseUUIDPipe())),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], ReservationsController.prototype, "queue", null);
__decorate([
    (0, common_1.Post)('for-reader'),
    (0, platform_1.RequirePermission)('library_circulation.reservations.manage'),
    (0, platform_1.Audit)({ category: 'library_circulation.reservations', entityType: 'LibraryReservation', action: 'create_for_reader' }),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, platform_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [create_reservation_dto_1.CreateReservationForReaderDto, Object]),
    __metadata("design:returntype", Promise)
], ReservationsController.prototype, "reserveForReader", null);
__decorate([
    (0, common_1.Post)(':reservationId/cancel'),
    (0, platform_1.RequirePermission)('library_circulation.reservations.manage'),
    (0, platform_1.Audit)({ category: 'library_circulation.reservations', entityType: 'LibraryReservation', action: 'cancel_by_staff', fetchState: fetchReservationState }),
    __param(0, (0, common_1.Param)('reservationId', new common_1.ParseUUIDPipe())),
    __param(1, (0, platform_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ReservationsController.prototype, "cancel", null);
exports.ReservationsController = ReservationsController = __decorate([
    (0, common_1.Controller)('api/library-circulation/reservations'),
    (0, common_1.UseGuards)(platform_1.MustChangePasswordGuard),
    __metadata("design:paramtypes", [reservations_service_1.ReservationsService])
], ReservationsController);
