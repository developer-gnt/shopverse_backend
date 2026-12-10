import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AdminGuard, JwtAuthGuard } from '../auth/auth.guards.js';
import { PromotionsService } from './promotions.service.js';

@Controller('promotions')
@UseGuards(JwtAuthGuard, AdminGuard)
export class PromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  @Get()
  async list() {
    return { promotions: await this.promotionsService.listAll() };
  }

  @Post()
  async create(
    @Body()
    body: {
      code?: string;
      discountType?: 'percent' | 'flat';
      discountValue?: number;
      minOrderPaise?: number;
      active?: boolean;
    },
  ) {
    return { promotion: await this.promotionsService.create(body) };
  }

  @Patch(':id/toggle')
  async toggle(@Param('id') id: string) {
    return { promotion: await this.promotionsService.toggle(id) };
  }
}
