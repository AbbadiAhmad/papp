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
exports.SettingsController = void 0;
const common_1 = require("@nestjs/common");
const update_loan_policy_dto_1 = require("./dto/update-loan-policy.dto");
const update_reservation_policy_dto_1 = require("./dto/update-reservation-policy.dto");
const update_reader_card_dto_1 = require("./dto/update-reader-card.dto");
const platform_1 = require("./platform");
const settings_service_1 = require("./settings.service");
let SettingsController = class SettingsController {
    settings;
    constructor(settings) {
        this.settings = settings;
    }
    async getLoanPolicy() {
        return this.settings.getLoanPolicy();
    }
    async updateLoanPolicy(dto) {
        return this.settings.updateLoanPolicy(dto);
    }
    async getReservationPolicy() {
        return this.settings.getReservationPolicy();
    }
    async updateReservationPolicy(dto) {
        return this.settings.updateReservationPolicy(dto);
    }
    /** Text printed on reader ID cards — readable by whoever may print cards. */
    async getReaderCard() {
        return this.settings.getReaderCard();
    }
    async updateReaderCard(dto) {
        return this.settings.updateReaderCard(dto);
    }
};
exports.SettingsController = SettingsController;
__decorate([
    (0, common_1.Get)('loan-policy'),
    (0, platform_1.RequirePermission)('library_circulation.settings.update'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "getLoanPolicy", null);
__decorate([
    (0, common_1.Put)('loan-policy'),
    (0, platform_1.RequirePermission)('library_circulation.settings.update'),
    (0, platform_1.Audit)({ category: 'library_circulation.settings', entityType: 'SystemSetting', action: 'update' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [update_loan_policy_dto_1.UpdateLoanPolicyDto]),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "updateLoanPolicy", null);
__decorate([
    (0, common_1.Get)('reservation-policy'),
    (0, platform_1.RequirePermission)('library_circulation.settings.update'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "getReservationPolicy", null);
__decorate([
    (0, common_1.Put)('reservation-policy'),
    (0, platform_1.RequirePermission)('library_circulation.settings.update'),
    (0, platform_1.Audit)({ category: 'library_circulation.settings', entityType: 'SystemSetting', action: 'update' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [update_reservation_policy_dto_1.UpdateReservationPolicyDto]),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "updateReservationPolicy", null);
__decorate([
    (0, common_1.Get)('reader-card'),
    (0, platform_1.RequirePermission)('library_circulation.students.print_cards'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "getReaderCard", null);
__decorate([
    (0, common_1.Put)('reader-card'),
    (0, platform_1.RequirePermission)('library_circulation.settings.update'),
    (0, platform_1.Audit)({ category: 'library_circulation.settings', entityType: 'SystemSetting', action: 'update' }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [update_reader_card_dto_1.UpdateReaderCardDto]),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "updateReaderCard", null);
exports.SettingsController = SettingsController = __decorate([
    (0, common_1.Controller)('api/library-circulation/settings'),
    (0, common_1.UseGuards)(platform_1.MustChangePasswordGuard),
    __metadata("design:paramtypes", [settings_service_1.SettingsService])
], SettingsController);
