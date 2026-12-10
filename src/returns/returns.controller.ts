import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AdminGuard, JwtAuthGuard } from '../auth/auth.guards.js';
import { ReturnsService } from './returns.service.js';

@Controller('returns')
@UseGuards(JwtAuthGuard, AdminGuard)
export class ReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Get()
  async list() {
    return { returns: await this.returnsService.listAll() };
  }

  @Post()
  async create(
    @Body()
    body: {
      orderId?: string;
      orderNumber?: string;
      customerName?: string;
      reason?: string;
      refundAmountPaise?: number;
    },
  ) {
    return { returnRequest: await this.returnsService.create(body) };
  }

  @Patch(':id/status')
  async updateStatus(@Param('id') id: string, @Body() body: { status?: string }) {
    return { returnRequest: await this.returnsService.updateStatus(id, body.status) };
  }
}
