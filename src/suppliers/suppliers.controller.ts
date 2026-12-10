import { Body, Controller, Delete, Get, Param, Post, UseGuards } from '@nestjs/common';
import { AdminGuard, JwtAuthGuard } from '../auth/auth.guards.js';
import { SuppliersService } from './suppliers.service.js';

@Controller('suppliers')
@UseGuards(JwtAuthGuard, AdminGuard)
export class SuppliersController {
  constructor(private readonly suppliersService: SuppliersService) {}

  @Get()
  async list() {
    return { suppliers: await this.suppliersService.listAll() };
  }

  @Post()
  async create(
    @Body()
    body: {
      name?: string;
      email?: string;
      phone?: string;
      category?: string;
      leadTimeDays?: number;
    },
  ) {
    return { supplier: await this.suppliersService.create(body) };
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.suppliersService.remove(id);
  }
}
