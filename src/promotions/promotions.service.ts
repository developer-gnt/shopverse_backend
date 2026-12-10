import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { promoCodes } from '../database/schema/index.js';

@Injectable()
export class PromotionsService {
  constructor(private readonly database: DatabaseService) {}

  async listAll() {
    return this.database.db.select().from(promoCodes);
  }

  async create(input: {
    code?: string;
    discountType?: 'percent' | 'flat';
    discountValue?: number;
    minOrderPaise?: number;
    active?: boolean;
  }) {
    const code = input.code?.trim().toUpperCase() ?? '';
    if (!code || !input.discountType || !input.discountValue) {
      throw new BadRequestException('code, discountType, and discountValue are required');
    }
    const [existing] = await this.database.db
      .select({ id: promoCodes.id })
      .from(promoCodes)
      .where(eq(promoCodes.code, code))
      .limit(1);
    if (existing) throw new ConflictException('Promo code already exists');

    const [created] = await this.database.db
      .insert(promoCodes)
      .values({
        id: `promo-${crypto.randomUUID().slice(0, 8)}`,
        code,
        discountType: input.discountType,
        discountValue: Number(input.discountValue),
        minOrderPaise: Number(input.minOrderPaise ?? 0),
        active: input.active ?? true,
      })
      .returning();
    return created;
  }

  async toggle(id: string) {
    const [existing] = await this.database.db
      .select()
      .from(promoCodes)
      .where(eq(promoCodes.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Promotion not found');
    const [updated] = await this.database.db
      .update(promoCodes)
      .set({ active: !existing.active })
      .where(eq(promoCodes.id, id))
      .returning();
    return updated;
  }
}
