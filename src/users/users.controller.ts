import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { AdminGuard, JwtAuthGuard } from '../auth/auth.guards.js';
import { UsersService } from './users.service.js';

@Controller('users')
@UseGuards(JwtAuthGuard, AdminGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  async list() {
    return { users: await this.usersService.listAll() };
  }

  @Get(':id')
  async getOne(@Param('id') id: string) {
    return { user: await this.usersService.findById(id) };
  }
}
