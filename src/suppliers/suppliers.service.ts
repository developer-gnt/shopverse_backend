import crypto from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { suppliers } from '../database/schema/index.js';

@Injectable()
export class SuppliersService {
  constructor(private readonly database: DatabaseService) {}

  async listAll() {
    return this.database.db.select().from(suppliers).orderBy(desc(suppliers.createdAt));
  }

  async create(input: {
    name?: string;
    email?: string;
    phone?: string;
    category?: string;
    leadTimeDays?: number;
  }) {
    if (!input.name || !input.email || !input.phone || !input.category) {
      throw new BadRequestException('name, email, phone, and category are required');
    }
    const [created] = await this.database.db
      .insert(suppliers)
      .values({
        id: `sup_${crypto.randomUUID().slice(0, 8)}`,
        name: input.name.trim(),
        email: input.email.trim(),
        phone: input.phone.trim(),
        category: input.category.trim(),
        status: 'active',
        leadTimeDays: Number(input.leadTimeDays ?? 3),
      })
      .returning();
    return created;
  }

  async remove(id: string) {
    const [existing] = await this.database.db
      .select({ id: suppliers.id })
      .from(suppliers)
      .where(eq(suppliers.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Supplier not found');
    await this.database.db.delete(suppliers).where(eq(suppliers.id, id));
    return { ok: true };
  }
}
