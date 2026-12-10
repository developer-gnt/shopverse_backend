import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { AdminGuard, JwtAuthGuard } from '../auth/auth.guards.js';
import { InventoryService } from './inventory.service.js';

@Controller('inventory')
@UseGuards(JwtAuthGuard, AdminGuard)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  async list() {
    return { items: await this.inventoryService.listInventory() };
  }

  @Get('history')
  async history() {
    return { movements: await this.inventoryService.listHistory() };
  }

  @Patch(':productId')
  async update(
    @Param('productId') productId: string,
    @Body() body: { inStock?: boolean; delta?: number; reason?: string },
  ) {
    const product = await this.inventoryService.updateStock(
      productId,
      Boolean(body.inStock),
      Number(body.delta ?? 0),
      body.reason ?? 'Manual adjustment',
    );
    return { product };
  }
}
