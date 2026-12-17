import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { desc, eq, or } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { categories, productReviews, products, productVariants } from '../database/schema/index.js';

export interface ProductQueryParams {
  category?: string;
  q?: string;
  subcategories?: string;
  brands?: string;
  maxPrice?: string;
  minRating?: string;
  inStock?: string;
  featured?: string;
  bestSeller?: string;
  newArrival?: string;
  trending?: string;
  sort?: string;
  page?: string;
  limit?: string;
}

@Injectable()
export class ProductsService {
  constructor(private readonly database: DatabaseService) {}

  async listProducts(query: ProductQueryParams) {
    const [all, allCategories] = await Promise.all([
      this.database.db.select().from(products).orderBy(desc(products.createdAt)),
      this.database.db.select({ id: categories.id, slug: categories.slug, parentId: categories.parentId }).from(categories),
    ]);

    const category = query.category?.trim();
    const allowedCategorySlugs = new Set<string>();
    const allowedCategoryIds = new Set<string>();
    if (category) {
      allowedCategorySlugs.add(category);
      const matchedCat = allCategories.find((c) => c.slug === category);
      if (matchedCat) {
        allowedCategoryIds.add(matchedCat.id);
        for (const c of allCategories) {
          if (c.parentId === matchedCat.id) {
            allowedCategorySlugs.add(c.slug);
            allowedCategoryIds.add(c.id);
          }
        }
      }
    }
    const q = query.q?.trim().toLowerCase();
    const subcategories = query.subcategories
      ? query.subcategories.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const brands = query.brands
      ? query.brands.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const maxPrice = Number(query.maxPrice || 0);
    const minRating = Number(query.minRating || 0);
    const inStockOnly = query.inStock === 'true';

    const filtered = all.filter((p) => {
      if (!p.isActive || p.isArchived) return false;
      if (
        category &&
        !allowedCategorySlugs.has(p.categorySlug) &&
        !(p.categoryId && allowedCategoryIds.has(p.categoryId))
      ) {
        return false;
      }
      if (q) {
        const hay = `${p.title} ${p.subtitle} ${p.brand} ${p.categoryName} ${p.subcategory}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (
        subcategories.length > 0 &&
        !subcategories.includes(p.subcategory) &&
        !subcategories.includes(p.categoryName) &&
        !subcategories.includes(p.categorySlug)
      ) {
        return false;
      }
      if (brands.length > 0 && !brands.includes(p.brand)) return false;
      if (maxPrice > 0 && p.pricePaise > maxPrice) return false;
      if (minRating > 0 && p.rating < minRating) return false;
      if (inStockOnly && !p.inStock) return false;
      if (query.featured === 'true' && !p.isFeatured) return false;
      if (query.bestSeller === 'true' && !p.isBestSeller) return false;
      if (query.newArrival === 'true' && !p.isNewArrival) return false;
      if (query.trending === 'true' && !p.isTrending) return false;
      return true;
    });

    const sort = query.sort || 'popular';
    filtered.sort((a, b) => {
      if (sort === 'price-asc') return a.pricePaise - b.pricePaise;
      if (sort === 'price-desc') return b.pricePaise - a.pricePaise;
      if (sort === 'rating') return b.rating - a.rating;
      if (sort === 'newest') return b.createdAt.getTime() - a.createdAt.getTime();
      return b.reviewCount - a.reviewCount;
    });

    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit).map((p) => ({
      ...p,
      reviews: [],
    }));

    return { products: items, total, page, totalPages };
  }

  async getProductById(id: string) {
    const [product] = await this.database.db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);

    if (!product || !product.isActive || product.isArchived) {
      throw new NotFoundException('Product not found');
    }

    return this.getProductBySlug(product.slug);
  }

  async getProductBySlug(slug: string) {
    const [product] = await this.database.db
      .select()
      .from(products)
      .where(or(eq(products.slug, slug), eq(products.id, slug)))
      .limit(1);

    if (!product || !product.isActive || product.isArchived) {
      throw new NotFoundException('Product not found');
    }

    const [reviews, variantRows] = await Promise.all([
      this.database.db
        .select()
        .from(productReviews)
        .where(eq(productReviews.productId, product.id))
        .orderBy(desc(productReviews.createdAt)),
      this.database.db
        .select()
        .from(productVariants)
        .where(eq(productVariants.productId, product.id)),
    ]);

    return {
      ...product,
      variantDetails: variantRows.map((v) => ({
        id: v.id,
        sku: v.sku,
        color: v.color,
        size: v.size,
        mrpPaise: v.mrpPaise,
        sellingPricePaise: v.sellingPricePaise,
        isAvailable: v.isAvailable,
        stockQuantity: v.stockQuantity,
        imageUrl: v.imageUrl || null,
      })),
      reviews: reviews
        .filter((r) => r.status === 'published')
        .map((r) => ({
        id: `rev-${r.id}`,
        author: r.author,
        rating: r.rating,
        date: r.createdAt.toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
        comment: r.comment,
      })),
    };
  }

  async addReview(
    slug: string,
    user: { sub: string; name: string },
    input: { rating?: number; comment?: string },
  ) {
    const rating = Number(input.rating);
    const comment = input.comment?.trim() ?? '';
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length < 3) {
      throw new BadRequestException('Invalid review rating or comment');
    }

    const [product] = await this.database.db
      .select()
      .from(products)
      .where(eq(products.slug, slug))
      .limit(1);

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    await this.database.db.insert(productReviews).values({
      productId: product.id,
      userId: user.sub,
      author: user.name,
      rating,
      comment,
    });

    const nextCount = product.reviewCount + 1;
    const nextRating = Number(
      ((product.rating * product.reviewCount + rating) / nextCount).toFixed(1),
    );

    await this.database.db
      .update(products)
      .set({
        reviewCount: nextCount,
        rating: Math.min(5, Math.max(1, nextRating)),
      })
      .where(eq(products.id, product.id));

    return this.getProductBySlug(slug);
  }
}
