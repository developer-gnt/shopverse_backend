import { Injectable, NotFoundException } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { productReviews } from '../database/schema/index.js';

@Injectable()
export class ReviewsService {
  constructor(private readonly database: DatabaseService) {}

  async listAll() {
    return this.database.db
      .select()
      .from(productReviews)
      .orderBy(desc(productReviews.createdAt));
  }

  async remove(id: number) {
    const [existing] = await this.database.db
      .select({ id: productReviews.id })
      .from(productReviews)
      .where(eq(productReviews.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Review not found');
    await this.database.db.delete(productReviews).where(eq(productReviews.id, id));
    return { ok: true };
  }
}
