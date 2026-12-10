import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  categories,
  productReviews,
  productVariants,
  products,
  promoCodes,
  stockMovements,
} from '../database/schema/index.js';
import { AdminService } from './admin.service.js';

@Injectable()
export class AdminCatalogService {
  constructor(
    private readonly database: DatabaseService,
    private readonly adminService: AdminService,
  ) {}

  async listProducts(query: { status?: string; search?: string; categoryId?: string }) {
    const [allProducts, allVariants, allCategories] = await Promise.all([
      this.database.db.select().from(products).orderBy(desc(products.createdAt)),
      this.database.db.select().from(productVariants),
      this.database.db.select().from(categories),
    ]);

    const catById = new Map(allCategories.map((c) => [c.id, c]));
    const catBySlug = new Map(allCategories.map((c) => [c.slug, c]));
    const variantsByProduct = new Map<string, Array<typeof productVariants.$inferSelect>>();
    for (const v of allVariants) {
      const list = variantsByProduct.get(v.productId) ?? [];
      list.push(v);
      variantsByProduct.set(v.productId, list);
    }

    let mapped = allProducts.map((p) => {
      const cat = (p.categoryId ? catById.get(p.categoryId) : undefined) ?? catBySlug.get(p.categorySlug);
      const variants = variantsByProduct.get(p.id) ?? [
        {
          id: `${p.id}-default`,
          productId: p.id,
          sku: p.slug.toUpperCase().slice(0, 12),
          supplierSku: '',
          supplierId: '',
          supplierName: p.brand,
          size: 'Standard',
          color: p.variants[0]?.name || 'Default',
          mrpPaise: p.mrpPaise,
          sellingPricePaise: p.pricePaise,
          supplierCostPaise: Math.round(p.pricePaise * 0.65),
          isAvailable: p.inStock,
          stockQuantity: p.inStock ? 25 : 0,
          minStockThreshold: 5,
          lastStockQuantity: 25,
          outOfStockSince: null,
          imageUrl: p.imageSrc || p.images[0] || '',
          lastAvailabilityUpdate: p.updatedAt,
        },
      ];
      return {
        ...p,
        categoryId: p.categoryId || cat?.id || p.categorySlug,
        categoryName: cat?.name || p.categoryName,
        images: p.images.length > 0 ? p.images : p.imageSrc ? [p.imageSrc] : [],
        variants,
      };
    });

    const allMapped = mapped;
    if (query.status === 'active') mapped = mapped.filter((p) => p.isActive && !p.isArchived);
    if (query.status === 'archived') mapped = mapped.filter((p) => p.isArchived);
    if (query.categoryId) mapped = mapped.filter((p) => p.categoryId === query.categoryId);
    if (query.search?.trim()) {
      const term = query.search.trim().toLowerCase();
      mapped = mapped.filter(
        (p) =>
          p.title.toLowerCase().includes(term) ||
          p.slug.toLowerCase().includes(term) ||
          p.variants.some((v) => v.sku.toLowerCase().includes(term)),
      );
    }

    const categoryCounts: Record<string, number> = {};
    for (const p of allMapped) {
      categoryCounts[p.categoryId] = (categoryCounts[p.categoryId] ?? 0) + 1;
    }

    return {
      products: mapped,
      total: mapped.length,
      summary: {
        total: allMapped.length,
        active: allMapped.filter((p) => p.isActive && !p.isArchived).length,
        inactive: allMapped.filter((p) => !p.isActive || p.isArchived).length,
        outOfStockSkus: allMapped.reduce(
          (acc, p) => acc + p.variants.filter((v) => !v.isAvailable || (v.stockQuantity ?? 0) <= 0).length,
          0,
        ),
        categoryCounts,
      },
    };
  }

  async createProduct(input: Record<string, unknown>) {
    const title = String(input.title ?? '').trim();
    if (!title) throw new BadRequestException('title is required');

    const allCats = await this.database.db.select().from(categories);
    const cat =
      allCats.find((c) => c.id === input.categoryId || c.slug === input.categorySlug) ?? allCats[0];

    const baseSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const [existingSlug] = await this.database.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.slug, baseSlug))
      .limit(1);

    const slug = existingSlug ? `${baseSlug}-${crypto.randomUUID().slice(0, 4)}` : baseSlug;
    const id = `prod-${crypto.randomUUID().slice(0, 8)}`;

    const inputVariants = Array.isArray(input.variants)
      ? (input.variants as Array<Record<string, unknown>>)
      : [];
    const firstVar = inputVariants[0];
    const pricePaise = Number(input.pricePaise ?? firstVar?.sellingPricePaise ?? 99900);
    const mrpPaise = Number(input.mrpPaise ?? firstVar?.mrpPaise ?? pricePaise);
    const images = Array.isArray(input.images)
      ? (input.images as string[])
      : typeof input.imageSrc === 'string'
        ? [input.imageSrc]
        : [];

    const [created] = await this.database.db
      .insert(products)
      .values({
        id,
        slug,
        title,
        subtitle: String(input.subtitle ?? 'ShopVerse Curated Essential'),
        categoryId: cat?.id ?? String(input.categoryId ?? ''),
        categorySlug: cat?.slug ?? String(input.categorySlug ?? 'electronics'),
        categoryName: cat?.name ?? 'General',
        subcategory: String(input.subcategory ?? 'General'),
        brand: String(input.brand ?? 'ShopVerse'),
        pricePaise,
        mrpPaise,
        gstRatePct: Number(input.gstRatePct ?? 18),
        rating: 4.8,
        reviewCount: 0,
        inStock: typeof input.inStock === 'boolean' ? input.inStock : true,
        isActive: typeof input.isActive === 'boolean' ? input.isActive : true,
        isArchived: false,
        isFeatured: Boolean(input.isFeatured),
        isBestSeller: Boolean(input.isBestSeller),
        isNewArrival: input.isNewArrival !== false,
        isTrending: Boolean(input.isTrending),
        imageSrc: images[0] ?? null,
        images,
        visualType: images[0] ? 'image' : 'more-grid',
        features: Array.isArray(input.features) ? (input.features as string[]) : [],
        description: String(input.description ?? title),
        variants: [{ id: 'v1', name: String(firstVar?.color ?? 'Standard'), colorHex: '#222A27' }],
        specs: [],
      })
      .returning();

    if (inputVariants.length > 0) {
      await this.database.db.insert(productVariants).values(
        inputVariants.map((v, idx) => ({
          id: `var_${crypto.randomUUID().slice(0, 8)}`,
          productId: created.id,
          sku: String(v.sku ?? `${slug.toUpperCase().slice(0, 8)}-${idx + 1}`),
          supplierSku: String(v.supplierSku ?? ''),
          supplierId: String(v.supplierId ?? ''),
          supplierName: String(v.supplierName ?? created.brand),
          size: String(v.size ?? 'Standard'),
          color: String(v.color ?? 'Default'),
          mrpPaise: Number(v.mrpPaise ?? mrpPaise),
          sellingPricePaise: Number(v.sellingPricePaise ?? pricePaise),
          supplierCostPaise: Number(v.supplierCostPaise ?? Math.round(pricePaise * 0.65)),
          isAvailable: v.isAvailable !== false,
          stockQuantity: Number(v.stockQuantity ?? 25),
          minStockThreshold: Number(v.minStockThreshold ?? 5),
          lastStockQuantity: Number(v.stockQuantity ?? 25),
          imageUrl: String(v.imageUrl ?? images[0] ?? ''),
        })),
      );
    }

    await this.adminService.logActivity('Admin', 'Created product', created.title);
    const { products: list } = await this.listProducts({});
    return list.find((p) => p.id === created.id) ?? { ...created, variants: [] };
  }

  async updateProduct(id: string, patch: Record<string, unknown>) {
    const [existing] = await this.database.db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Product not found');

    const images = Array.isArray(patch.images) ? (patch.images as string[]) : existing.images;
    await this.database.db
      .update(products)
      .set({
        title: typeof patch.title === 'string' ? patch.title : existing.title,
        subtitle: typeof patch.subtitle === 'string' ? patch.subtitle : existing.subtitle,
        description: typeof patch.description === 'string' ? patch.description : existing.description,
        pricePaise: typeof patch.pricePaise === 'number' ? patch.pricePaise : existing.pricePaise,
        mrpPaise: typeof patch.mrpPaise === 'number' ? patch.mrpPaise : existing.mrpPaise,
        gstRatePct: typeof patch.gstRatePct === 'number' ? patch.gstRatePct : existing.gstRatePct,
        inStock: typeof patch.inStock === 'boolean' ? patch.inStock : existing.inStock,
        isActive: typeof patch.isActive === 'boolean' ? patch.isActive : existing.isActive,
        isArchived: typeof patch.isArchived === 'boolean' ? patch.isArchived : existing.isArchived,
        images,
        imageSrc: images[0] ?? existing.imageSrc,
        updatedAt: new Date(),
      })
      .where(eq(products.id, id));

    await this.adminService.logActivity('Admin', 'Updated product', existing.title);
    const { products: list } = await this.listProducts({});
    return list.find((p) => p.id === id);
  }

  async updateProductStatus(id: string, patch: { isActive?: boolean; isArchived?: boolean }) {
    return this.updateProduct(id, patch);
  }

  async duplicateProduct(id: string) {
    const { products: list } = await this.listProducts({});
    const source = list.find((p) => p.id === id);
    if (!source) throw new NotFoundException('Product not found');
    return this.createProduct({
      title: `${source.title} (Copy)`,
      subtitle: source.subtitle,
      categoryId: source.categoryId,
      categorySlug: source.categorySlug,
      brand: source.brand,
      pricePaise: source.pricePaise,
      mrpPaise: source.mrpPaise,
      gstRatePct: source.gstRatePct,
      description: source.description,
      images: source.images,
      variants: source.variants.map((v) => ({ ...v, sku: `${v.sku}-COPY` })),
    });
  }

  async deleteProduct(id: string) {
    await this.database.db.delete(productVariants).where(eq(productVariants.productId, id));
    await this.database.db.delete(productReviews).where(eq(productReviews.productId, id));
    await this.database.db.delete(products).where(eq(products.id, id));
    return { ok: true };
  }

  async listCategories(query: { search?: string; status?: string }) {
    const [rows, allProducts] = await Promise.all([
      this.database.db.select().from(categories),
      this.database.db.select().from(products),
    ]);
    const prodCountByCat = new Map<string, number>();
    for (const p of allProducts) {
      const key = p.categoryId || p.categorySlug;
      prodCountByCat.set(key, (prodCountByCat.get(key) ?? 0) + 1);
      prodCountByCat.set(p.categorySlug, (prodCountByCat.get(p.categorySlug) ?? 0) + 1);
    }
    const allMapped = rows
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        description: c.description || c.descriptor,
        imageUrl: c.imageSrc || '',
        sortOrder: c.sortOrder,
        parentId: c.parentId,
        isActive: c.isActive,
        productCount: prodCountByCat.get(c.id) ?? prodCountByCat.get(c.slug) ?? c.productCount,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      }));

    let mapped = allMapped;
    if (query.status === 'active') mapped = mapped.filter((c) => c.isActive);
    if (query.status === 'inactive') mapped = mapped.filter((c) => !c.isActive);
    if (query.search?.trim()) {
      const term = query.search.trim().toLowerCase();
      mapped = mapped.filter(
        (c) => c.name.toLowerCase().includes(term) || c.slug.toLowerCase().includes(term),
      );
    }
    return {
      categories: mapped,
      summary: {
        total: allMapped.length,
        parents: allMapped.filter((c) => !c.parentId).length,
        subcategories: allMapped.filter((c) => Boolean(c.parentId)).length,
        active: allMapped.filter((c) => c.isActive).length,
        inactive: allMapped.filter((c) => !c.isActive).length,
        assignedProducts: allProducts.length,
      },
    };
  }

  async createCategory(input: Record<string, unknown>) {
    const name = String(input.name ?? '').trim();
    const slug = String(input.slug ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).trim();
    const descriptor = String(input.description ?? input.descriptor ?? name).trim();
    if (!name || !slug) throw new BadRequestException('name and slug are required');

    const [existing] = await this.database.db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.slug, slug))
      .limit(1);
    if (existing) throw new ConflictException('Category slug already exists');

    const [created] = await this.database.db
      .insert(categories)
      .values({
        id: `cat-${crypto.randomUUID().slice(0, 8)}`,
        slug,
        name,
        descriptor,
        description: descriptor,
        imageSrc: typeof input.imageUrl === 'string' ? input.imageUrl : null,
        parentId: typeof input.parentId === 'string' ? input.parentId : null,
        isActive: input.isActive !== false,
      })
      .returning();

    return {
      ...created,
      description: created.description || created.descriptor,
      imageUrl: created.imageSrc || '',
    };
  }

  async updateCategory(id: string, patch: Record<string, unknown>) {
    const [existing] = await this.database.db
      .select()
      .from(categories)
      .where(eq(categories.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Category not found');

    const [updated] = await this.database.db
      .update(categories)
      .set({
        name: typeof patch.name === 'string' ? patch.name : existing.name,
        slug: typeof patch.slug === 'string' ? patch.slug : existing.slug,
        description: typeof patch.description === 'string' ? patch.description : existing.description,
        descriptor: typeof patch.description === 'string' ? patch.description : existing.descriptor,
        imageSrc: typeof patch.imageUrl === 'string' ? patch.imageUrl : existing.imageSrc,
        isActive: typeof patch.isActive === 'boolean' ? patch.isActive : existing.isActive,
        updatedAt: new Date(),
      })
      .where(eq(categories.id, id))
      .returning();

    return updated;
  }

  async deleteCategory(id: string) {
    await this.database.db.delete(categories).where(eq(categories.id, id));
    return { ok: true };
  }

  async reorderCategories(orderedIds: string[]) {
    for (let i = 0; i < orderedIds.length; i += 1) {
      await this.database.db
        .update(categories)
        .set({ sortOrder: i })
        .where(eq(categories.id, orderedIds[i]));
    }
    return { ok: true };
  }

  async listInventory() {
    const [allVariants, allProducts] = await Promise.all([
      this.database.db.select().from(productVariants),
      this.database.db.select().from(products),
    ]);
    const prodMap = new Map(allProducts.map((p) => [p.id, p]));
    const items = allVariants.map((v) => {
      const p = prodMap.get(v.productId);
      const stockStatus =
        !v.isAvailable || v.stockQuantity <= 0
          ? 'out_of_stock'
          : v.stockQuantity <= v.minStockThreshold
            ? 'low_stock'
            : 'in_stock';
      return {
        ...v,
        productTitle: p?.title || v.sku,
        categoryName: p?.categoryName || 'General',
        stockStatus,
        leadTimeDays: 3,
      };
    });
    return {
      items,
      summary: {
        total: items.length,
        totalProducts: allProducts.length,
        available: items.filter((i) => i.isAvailable).length,
        inStock: items.filter((i) => i.stockStatus === 'in_stock').length,
        lowStock: items.filter((i) => i.stockStatus === 'low_stock').length,
        outOfStock: items.filter((i) => i.stockStatus === 'out_of_stock').length,
        longLead: 0,
        totalStockUnits: items.reduce((s, i) => s + i.stockQuantity, 0),
      },
    };
  }

  async updateInventoryVariant(variantId: string, patch: Record<string, unknown>) {
    const [existing] = await this.database.db
      .select()
      .from(productVariants)
      .where(eq(productVariants.id, variantId))
      .limit(1);
    if (!existing) throw new NotFoundException('Variant not found');

    const nextQty =
      typeof patch.stockQuantity === 'number' ? patch.stockQuantity : existing.stockQuantity;
    const nextAvail =
      typeof patch.isAvailable === 'boolean' ? patch.isAvailable : nextQty > 0;

    const [updated] = await this.database.db
      .update(productVariants)
      .set({
        stockQuantity: nextQty,
        minStockThreshold:
          typeof patch.minStockThreshold === 'number'
            ? patch.minStockThreshold
            : existing.minStockThreshold,
        isAvailable: nextAvail,
        lastStockQuantity: existing.stockQuantity,
        lastAvailabilityUpdate: new Date(),
      })
      .where(eq(productVariants.id, variantId))
      .returning();

    const delta = nextQty - existing.stockQuantity;
    if (delta !== 0) {
      await this.database.db.insert(stockMovements).values({
        productId: existing.productId,
        variantId: existing.id,
        sku: existing.sku,
        movementType: delta > 0 ? 'stock_added' : 'stock_deducted',
        previousQuantity: existing.stockQuantity,
        delta,
        updatedQuantity: nextQty,
        reason: String(patch.reason ?? 'Inventory update'),
      });
    }

    const siblingVariants = await this.database.db
      .select()
      .from(productVariants)
      .where(eq(productVariants.productId, existing.productId));
    const anyAvailable = siblingVariants.some((v) => v.isAvailable && v.stockQuantity > 0);
    await this.database.db
      .update(products)
      .set({ inStock: anyAvailable, updatedAt: new Date() })
      .where(eq(products.id, existing.productId));

    return updated;
  }

  async bulkUpdateInventory(variantIds: string[], isAvailable: boolean) {
    for (const id of variantIds) {
      await this.database.db
        .update(productVariants)
        .set({ isAvailable, lastAvailabilityUpdate: new Date() })
        .where(eq(productVariants.id, id));
    }
    return { updatedCount: variantIds.length };
  }

  async restockVariant(id: string, addQuantity: number, notes = 'Restock') {
    const [existing] = await this.database.db
      .select()
      .from(productVariants)
      .where(eq(productVariants.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Variant not found');
    const nextQty = existing.stockQuantity + addQuantity;
    return this.updateInventoryVariant(id, {
      stockQuantity: nextQty,
      isAvailable: nextQty > 0,
      reason: notes,
    });
  }

  async getStockHistory() {
    const rows = await this.database.db
      .select()
      .from(stockMovements)
      .orderBy(desc(stockMovements.createdAt));
    return {
      movements: rows.map((m) => ({
        id: String(m.id),
        variantId: m.variantId || m.productId,
        productId: m.productId,
        productTitle: m.productTitle || m.sku || m.productId,
        sku: m.sku || '',
        movementType: m.movementType,
        previousQuantity: m.previousQuantity,
        changedQuantity: m.delta,
        updatedQuantity: m.updatedQuantity,
        referenceNumber: m.referenceNumber,
        notes: m.reason,
        updatedBy: m.updatedBy,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  async listPromotions() {
    const rows = await this.database.db.select().from(promoCodes);
    const promotions = rows.map((p) => ({
      id: p.id,
      name: p.name || p.code,
      code: p.code,
      type: p.type,
      description: p.description,
      discountType: p.discountType === 'percent' ? 'percentage' : 'fixed',
      discountValue: p.discountValue,
      usedCount: p.usedCount,
      usageLimit: p.usageLimit,
      discountGivenPaise: p.discountGivenPaise,
      startsAt: p.startsAt.toISOString(),
      endsAt: (p.endsAt ?? new Date(Date.now() + 90 * 86400_000)).toISOString(),
      isActive: p.active,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));
    const typeCounts: Record<string, number> = {
      coupon: 0,
      discount: 0,
      flash_sale: 0,
      bogo: 0,
      free_shipping: 0,
    };
    for (const pr of promotions) {
      typeCounts[pr.type] = (typeCounts[pr.type] ?? 0) + 1;
    }
    return {
      promotions,
      summary: {
        total: promotions.length,
        active: promotions.filter((p) => p.isActive).length,
        inactive: promotions.filter((p) => !p.isActive).length,
        totalRedemptions: promotions.reduce((s, p) => s + p.usedCount, 0),
        totalDiscountGivenPaise: promotions.reduce((s, p) => s + p.discountGivenPaise, 0),
        typeCounts,
      },
    };
  }

  async createPromotion(input: Record<string, unknown>) {
    const code = String(input.code ?? '').trim().toUpperCase();
    if (!code) throw new BadRequestException('code is required');
    const [existing] = await this.database.db
      .select({ id: promoCodes.id })
      .from(promoCodes)
      .where(eq(promoCodes.code, code))
      .limit(1);
    if (existing) throw new ConflictException('Promo code already exists');

    const rawType = String(input.discountType ?? 'percent');
    const [created] = await this.database.db
      .insert(promoCodes)
      .values({
        id: `promo-${crypto.randomUUID().slice(0, 8)}`,
        name: String(input.name ?? code),
        code,
        type: String(input.type ?? 'coupon'),
        description: String(input.description ?? ''),
        discountType: rawType === 'percentage' || rawType === 'percent' ? 'percent' : 'flat',
        discountValue: Number(input.discountValue ?? 10),
        minOrderPaise: Number(input.minOrderPaise ?? 0),
        usageLimit: typeof input.usageLimit === 'number' ? input.usageLimit : null,
        active: input.isActive !== false && input.active !== false,
      })
      .returning();

    return created;
  }

  async updatePromotion(id: string, patch: Record<string, unknown>) {
    const [existing] = await this.database.db
      .select()
      .from(promoCodes)
      .where(eq(promoCodes.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Promotion not found');

    const [updated] = await this.database.db
      .update(promoCodes)
      .set({
        name: typeof patch.name === 'string' ? patch.name : existing.name,
        description: typeof patch.description === 'string' ? patch.description : existing.description,
        discountValue:
          typeof patch.discountValue === 'number' ? patch.discountValue : existing.discountValue,
        active:
          typeof patch.isActive === 'boolean'
            ? patch.isActive
            : typeof patch.active === 'boolean'
              ? patch.active
              : existing.active,
        updatedAt: new Date(),
      })
      .where(eq(promoCodes.id, id))
      .returning();

    return updated;
  }

  async duplicatePromotion(id: string) {
    const [existing] = await this.database.db
      .select()
      .from(promoCodes)
      .where(eq(promoCodes.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Promotion not found');
    return this.createPromotion({
      name: `${existing.name || existing.code} Copy`,
      code: `${existing.code}_${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
      type: existing.type,
      description: existing.description,
      discountType: existing.discountType,
      discountValue: existing.discountValue,
      minOrderPaise: existing.minOrderPaise,
      isActive: false,
    });
  }

  async deletePromotion(id: string) {
    await this.database.db.delete(promoCodes).where(eq(promoCodes.id, id));
    return { ok: true };
  }

  async listReviews() {
    const [rows, allProducts, settings] = await Promise.all([
      this.database.db.select().from(productReviews).orderBy(desc(productReviews.createdAt)),
      this.database.db.select().from(products),
      this.adminService.getSettings(),
    ]);
    const prodMap = new Map(allProducts.map((p) => [p.id, p]));
    const reviews = rows.map((r) => {
      const p = prodMap.get(r.productId);
      return {
        id: String(r.id),
        productId: r.productId,
        productTitle: p?.title || 'Product',
        sku: r.sku || p?.slug.toUpperCase() || '',
        productImageUrl: p?.imageSrc || '',
        customerId: r.userId,
        customerName: r.author,
        customerEmail: r.customerEmail || '',
        verifiedPurchase: r.verifiedPurchase,
        rating: r.rating,
        comment: r.comment,
        mediaUrls: r.mediaUrls,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    });
    const avgRating =
      reviews.length > 0
        ? Number((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(1))
        : 0;
    return {
      reviews,
      summary: {
        total: reviews.length,
        published: reviews.filter((r) => r.status === 'published').length,
        pending: reviews.filter((r) => r.status === 'pending').length,
        rejected: reviews.filter((r) => r.status === 'rejected').length,
        reported: reviews.filter((r) => r.status === 'reported').length,
        verified: reviews.filter((r) => r.verifiedPurchase).length,
        avgRating,
      },
      settings: settings.reviewSettings,
    };
  }

  async updateReview(id: number, patch: { status?: string; comment?: string; rating?: number }) {
    const [existing] = await this.database.db
      .select()
      .from(productReviews)
      .where(eq(productReviews.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Review not found');

    const [updated] = await this.database.db
      .update(productReviews)
      .set({
        status: patch.status ?? existing.status,
        comment: patch.comment ?? existing.comment,
        rating: patch.rating ?? existing.rating,
        updatedAt: new Date(),
      })
      .where(eq(productReviews.id, id))
      .returning();
    return updated;
  }

  async deleteReview(id: number) {
    await this.database.db.delete(productReviews).where(eq(productReviews.id, id));
    return { ok: true };
  }
}
