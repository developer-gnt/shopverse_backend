import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard, OptionalAuthGuard } from './auth.guards.js';
import type { AuthenticatedRequest } from './auth.guards.js';
import { AuthService } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Get('me')
  @UseGuards(OptionalAuthGuard)
  me(@Req() req: AuthenticatedRequest) {
    if (!req.authUser) {
      return { user: null };
    }
    return {
      user: {
        id: req.authUser.sub,
        name: req.authUser.name,
        email: req.authUser.email,
        role: req.authUser.role,
      },
    };
  }

  @Get('status')
  @UseGuards(OptionalAuthGuard)
  async status(@Req() req: AuthenticatedRequest) {
    const adminClaimed = await this.authService.hasAdminUser();
    const user = req.authUser
      ? await this.authService.getPublicUserById(req.authUser.sub)
      : null;
    return {
      needsSetup: !adminClaimed,
      envPasscodeActive: false,
      user,
    };
  }

  @Get('admin-status')
  async adminStatus() {
    const adminClaimed = await this.authService.hasAdminUser();
    return { adminClaimed };
  }

  @Post('claim-admin')
  async claimAdmin(
    @Body() body: { name?: string; email?: string; password?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.claimAdmin(body);
    this.authService.setAuthCookie(res, result.token);
    return result;
  }

  @Post('setup-admin')
  async setupAdmin(
    @Body() body: { name?: string; email?: string; password?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.claimAdmin(body);
    this.authService.setAuthCookie(res, result.token);
    return result;
  }

  @Patch('profile')
  @UseGuards(JwtAuthGuard)
  async updateProfile(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      name?: string;
      email?: string;
      phone?: string;
      timezone?: string;
      language?: string;
      bio?: string;
      twoFactorEnabled?: boolean;
    },
  ) {
    const user = await this.authService.updateProfile(req.authUser!.sub, body);
    return { user };
  }

  @Post('change-password')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async changePassword(
    @Req() req: AuthenticatedRequest,
    @Body() body: { currentPassword?: string; newPassword?: string },
  ) {
    return this.authService.changePassword(
      req.authUser!.sub,
      body.currentPassword,
      body.newPassword,
    );
  }

  @Post('forgot-password')
  @HttpCode(200)
  async forgotPassword(@Body() body: { email?: string }) {
    return this.authService.forgotPassword(body.email);
  }

  @Post('reset-password')
  @HttpCode(200)
  async resetPassword(@Body() body: { token?: string; newPassword?: string }) {
    return this.authService.resetPassword(body.token, body.newPassword);
  }

  @Post('signup')
  async signup(
    @Body() body: { name?: string; email?: string; password?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.signup(body);
    this.authService.setAuthCookie(res, result.token);
    return result;
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: { email?: string; password?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(body);
    this.authService.setAuthCookie(res, result.token);
    return result;
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) {
    this.authService.clearAuthCookie(res);
    return { ok: true };
  }
}
