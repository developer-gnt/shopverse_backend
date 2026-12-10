import crypto from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { returns } from '../database/schema/index.js';

@Injectable()
export class ReturnsService {
  constructor(private readonly database: DatabaseService) {}

  async listAll() {
    return this.database.db.select().from(returns).orderBy(desc(returns.createdAt));
  }

  async create(input: {
    orderId?: string;
    orderNumber?: string;
    customerName?: string;
    reason?: string;
    refundAmountPaise?: number;
  }) {
    if (!input.orderId || !input.orderNumber || !input.customerName || !input.reason) {
      throw new BadRequestException('orderId, orderNumber, customerName, and reason are required');
    }
    const [created] = await this.database.db
      .insert(returns)
      .values({
        id: `ret_${crypto.randomUUID().slice(0, 8)}`,
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        customerName: input.customerName.trim(),
        reason: input.reason.trim(),
        status: 'requested',
        refundAmountPaise: Number(input.refundAmountPaise ?? 0),
      })
      .returning();
    return created;
  }

  async updateStatus(id: string, status?: string) {
    if (!status) throw new BadRequestException('status is required');
    const [existing] = await this.database.db
      .select({ id: returns.id })
      .from(returns)
      .where(eq(returns.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Return request not found');
    const [updated] = await this.database.db
      .update(returns)
      .set({ status })
      .where(eq(returns.id, id))
      .returning();
    return updated;
  }
}
