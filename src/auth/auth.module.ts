import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AdminGuard, JwtAuthGuard, OptionalAuthGuard } from './auth.guards.js';
import { AuthService } from './auth.service.js';

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, OptionalAuthGuard, AdminGuard],
  exports: [AuthService, JwtAuthGuard, OptionalAuthGuard, AdminGuard],
})
export class AuthModule {}
