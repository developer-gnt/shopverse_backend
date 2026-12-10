import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { categories, products } from '../database/schema/index.js';

@Injectable()
export class CategoriesService {
  constructor(private readonly database: DatabaseService) {}

  async listCategories() {
    const [allCategories, allProducts] = await Promise.all([
      this.database.db.select().from(categories),
      this.database.db.select({ categorySlug: products.categorySlug }).from(products),
    ]);

    const counts = new Map<string, number>();
    for (const p of allProducts) {
      counts.set(p.categorySlug, (counts.get(p.categorySlug) ?? 0) + 1);
    }

    return allCategories
      .filter((cat) => cat.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((cat) => ({
        ...cat,
        productCount: counts.get(cat.slug) ?? 0,
      }));
  }
}
