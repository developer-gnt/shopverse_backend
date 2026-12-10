import { Injectable, NotFoundException } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { products, stockMovements } from '../database/schema/index.js';

@Injectable()
export class InventoryService {
  constructor(private readonly database: DatabaseService) {}

  async listInventory() {
    return this.database.db
      .select({
        id: products.id,
        slug: products.slug,
        title: products.title,
        brand: products.brand,
        categoryName: products.categoryName,
        inStock: products.inStock,
        pricePaise: products.pricePaise,
      })
      .from(products);
  }

  async listHistory() {
    return this.database.db
      .select()
      .from(stockMovements)
      .orderBy(desc(stockMovements.createdAt));
  }

  async updateStock(productId: string, inStock: boolean, delta = 0, reason = 'Manual adjustment') {
    const [existing] = await this.database.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);

    if (!existing) throw new NotFoundException('Product not found');

    const [updated] = await this.database.db
      .update(products)
      .set({ inStock })
      .where(eq(products.id, productId))
      .returning();

    await this.database.db.insert(stockMovements).values({
      productId,
      delta,
      reason,
    });

    return updated;
  }
}
