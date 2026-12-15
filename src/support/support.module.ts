import { Module } from '@nestjs/common';
import { AdminComplaintsController, SupportController } from './support.controller.js';
import { SupportService } from './support.service.js';

@Module({
  controllers: [SupportController, AdminComplaintsController],
  providers: [SupportService],
})
export class SupportModule {}
