import { Module } from '@nestjs/common';
import { AdminCatalogService } from './admin-catalog.service.js';
import { AdminController } from './admin.controller.js';
import { AdminOpsService } from './admin-ops.service.js';
import { AdminSeedService } from './admin-seed.service.js';
import { AdminService } from './admin.service.js';

@Module({
  controllers: [AdminController],
  providers: [AdminService, AdminCatalogService, AdminOpsService, AdminSeedService],
})
export class AdminModule {}
