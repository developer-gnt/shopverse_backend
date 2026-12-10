import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { AuthService, AuthTokenPayload } from './auth.service.js';

export interface AuthenticatedRequest extends Request {
  authUser?: AuthTokenPayload;
}

@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.authService.extractToken(req);
    if (token) {
      req.authUser = this.authService.verifyToken(token) ?? undefined;
    }
    return true;
  }
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.authService.extractToken(req);
    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }
    const payload = this.authService.verifyToken(token);
    if (!payload) {
      throw new UnauthorizedException('Invalid or expired session');
    }
    req.authUser = payload;
    return true;
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.authUser) {
      throw new UnauthorizedException('Authentication required');
    }
    if (req.authUser.role !== 'admin') {
      throw new ForbiddenException('Admin access required');
    }
    return true;
  }
}
