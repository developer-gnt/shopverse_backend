import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AdminGuard, JwtAuthGuard } from '../auth/auth.guards.js';
import { SupportService } from './support.service.js';

@Controller('support')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Get('info')
  getSupportInfo() {
    return this.supportService.getPublicSupportInfo();
  }

  @Post('tickets')
  @HttpCode(201)
  submitTicket(
    @Body()
    body: {
      name?: string;
      email?: string;
      orderNumber?: string;
      category?: string;
      subject?: string;
      message?: string;
    },
  ) {
    return this.supportService.submitSupportTicket(body);
  }
}

@Controller('admin/complaints')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminComplaintsController {
  constructor(private readonly supportService: SupportService) {}

  @Get()
  listComplaints(
    @Query('status') status?: string,
    @Query('priority') priority?: string,
    @Query('search') search?: string,
  ) {
    return this.supportService.listComplaints({ status, priority, search });
  }

  @Post()
  @HttpCode(201)
  createComplaint(
    @Body()
    body: {
      name?: string;
      email?: string;
      orderNumber?: string;
      category?: string;
      subject?: string;
      message?: string;
    },
  ) {
    return this.supportService.submitSupportTicket(body);
  }

  @Patch(':id')
  async updateComplaint(
    @Param('id') id: string,
    @Body() body: { status?: string; priority?: string; adminNotes?: string },
  ) {
    return { complaint: await this.supportService.updateComplaint(id, body) };
  }

  @Delete(':id')
  deleteComplaint(@Param('id') id: string) {
    return this.supportService.deleteComplaint(id);
  }
}
