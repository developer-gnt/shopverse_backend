import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { categories, products } from '../database/schema/index.js';

@Injectable()
export class CategoriesService {
  constructor(private readonly database: DatabaseService) {}

  async listCategories(options?: { parentsOnly?: boolean }) {
    const [allCategories, allProducts] = await Promise.all([
      this.database.db.select().from(categories),
      this.database.db
        .select({
          categoryId: products.categoryId,
          categorySlug: products.categorySlug,
          isActive: products.isActive,
          isArchived: products.isArchived,
        })
        .from(products),
    ]);

    const activeCategories = allCategories.filter((cat) => cat.isActive);

    const directCountsById = new Map<string, number>();
    const directCountsBySlug = new Map<string, number>();
    for (const p of allProducts) {
      if (!p.isActive || p.isArchived) continue;
      if (p.categoryId) {
        directCountsById.set(p.categoryId, (directCountsById.get(p.categoryId) ?? 0) + 1);
      }
      if (p.categorySlug) {
        directCountsBySlug.set(
          p.categorySlug,
          (directCountsBySlug.get(p.categorySlug) ?? 0) + 1,
        );
      }
    }

    const childrenByParentId = new Map<string, typeof activeCategories>();
    for (const cat of activeCategories) {
      if (cat.parentId) {
        const list = childrenByParentId.get(cat.parentId) ?? [];
        list.push(cat);
        childrenByParentId.set(cat.parentId, list);
      }
    }

    const getDirectCount = (cat: (typeof activeCategories)[number]) =>
      directCountsById.get(cat.id) ?? directCountsBySlug.get(cat.slug) ?? 0;

    const mapped = activeCategories
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((cat) => {
        const children = (childrenByParentId.get(cat.id) ?? [])
          .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
          .map((sub) => ({
            id: sub.id,
            slug: sub.slug,
            name: sub.name,
            descriptor: sub.descriptor,
            description: sub.description,
            productCount: getDirectCount(sub),
            imageSrc: sub.imageSrc,
            visualType: sub.visualType,
            parentId: sub.parentId,
            sortOrder: sub.sortOrder,
          }));

        const rolledUpCount =
          getDirectCount(cat) + children.reduce((sum, c) => sum + c.productCount, 0);

        return {
          ...cat,
          productCount: cat.parentId ? getDirectCount(cat) : rolledUpCount,
          subcategories: children,
        };
      });

    if (options?.parentsOnly) {
      return mapped.filter((cat) => !cat.parentId);
    }

    return mapped;
  }

  async listParentCategories() {
    return this.listCategories({ parentsOnly: true });
  }

  async getCategoryBySlug(slug: string) {
    const all = await this.listCategories();
    const found = all.find((c) => c.slug === slug);
    if (!found) {
      throw new NotFoundException('Category not found');
    }
    const parent = found.parentId
      ? all.find((c) => c.id === found.parentId) ?? null
      : null;

    return {
      ...found,
      parent: parent
        ? {
            id: parent.id,
            slug: parent.slug,
            name: parent.name,
            imageSrc: parent.imageSrc,
          }
        : null,
    };
  }

  async getSubcategoriesByParentSlug(parentSlug: string) {
    const all = await this.listCategories();
    const parent = all.find((c) => c.slug === parentSlug && !c.parentId);
    if (!parent) {
      throw new NotFoundException('Parent category not found');
    }
    return {
      parent: {
        id: parent.id,
        slug: parent.slug,
        name: parent.name,
        descriptor: parent.descriptor,
        description: parent.description,
        imageSrc: parent.imageSrc,
      },
      subcategories: parent.subcategories,
    };
  }
}
