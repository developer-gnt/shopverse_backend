import 'dotenv/config';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema/index.js';
import { categories, products, productVariants } from './schema/index.js';
import {
  APPROVED_CATEGORY_HIERARCHY,
  slugifyCategory,
} from './category-hierarchy.js';

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  return new Pool(
    connectionString
      ? {
          connectionString,
          ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
        }
      : {
          host: process.env.DB_HOST ?? 'localhost',
          port: Number(process.env.DB_PORT ?? 5432),
          user: process.env.DB_USER ?? 'postgres',
          password: process.env.DB_PASSWORD ?? 'postgres',
          database: process.env.DB_NAME ?? 'shopverse',
          ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
        },
  );
}

const PARENT_BRANDS: Record<string, [string, string]> = {
  'electronics-gadgets': ['Portronics', 'Sony'],
  'computers-office-equipment': ['Logitech', 'HP'],
  'home-kitchen': ['Prestige', 'Borosil'],
  'home-decor-lighting': ['Lumina', 'Philips'],
  'cleaning-household-supplies': ['Scotch-Brite', 'Gala'],
  'beauty-personal-care': ['Philips', 'Beardo'],
  'sports-fitness': ['Boldfit', 'Nivia'],
  'automobile-motorbike': ['Bergmann', '3M'],
  'fashion-bags-travel': ['Wildcraft', 'Safari'],
  'jewellery-accessories': ['Giva', 'Zaveri'],
  'baby-kids-toys': ['Funskool', 'LuvLap'],
  'books-stationery-education': ['Classmate', 'Parker'],
  'sewing-craft-equipment': ['Singer', 'Usha'],
};

const PARENT_PRICING: Record<string, [number, number]> = {
  'electronics-gadgets': [149900, 299900],
  'computers-office-equipment': [199900, 499900],
  'home-kitchen': [79900, 189900],
  'home-decor-lighting': [99900, 249900],
  'cleaning-household-supplies': [49900, 129900],
  'beauty-personal-care': [69900, 169900],
  'sports-fitness': [89900, 219900],
  'automobile-motorbike': [79900, 199900],
  'fashion-bags-travel': [119900, 249900],
  'jewellery-accessories': [89900, 199900],
  'baby-kids-toys': [59900, 149900],
  'books-stationery-education': [34900, 89900],
  'sewing-craft-equipment': [129900, 449900],
};

function singularize(name: string): string {
  if (name.endsWith('ies')) return `${name.slice(0, -3)}y`;
  if (name.endsWith('s') && !name.endsWith('ss') && !name.endsWith('Supplies')) {
    return name.slice(0, -1);
  }
  return name;
}

async function main() {
  const pool = createPool();
  const db = drizzle(pool, { schema });

  try {
    const [allCats, existingProducts] = await Promise.all([
      db.select().from(categories),
      db.select().from(products),
    ]);

    const catBySlug = new Map(allCats.map((c) => [c.slug, c]));
    const existingSlugs = new Set(existingProducts.map((p) => p.slug));
    const countByCatId = new Map<string, number>();

    for (const p of existingProducts) {
      if (!p.isActive || p.isArchived) continue;
      if (p.categoryId) {
        countByCatId.set(p.categoryId, (countByCatId.get(p.categoryId) ?? 0) + 1);
      }
    }

    let createdCount = 0;

    for (const parent of APPROVED_CATEGORY_HIERARCHY) {
      const [brandA, brandB] = PARENT_BRANDS[parent.slug] ?? ['ShopVerse', 'Prime'];
      const [basePriceA, basePriceB] = PARENT_PRICING[parent.slug] ?? [99900, 179900];

      for (let i = 0; i < parent.subcategories.length; i += 1) {
        const subName = parent.subcategories[i];
        const subSlug = slugifyCategory(subName);
        const catRecord = catBySlug.get(subSlug);
        if (!catRecord) continue;

        const currentCount = countByCatId.get(catRecord.id) ?? 0;
        if (currentCount > 0) continue;

        const imgPath = `/images/subcategories/${parent.slug}/${subSlug}.jpg`;
        const itemLabel = singularize(subName);

        const variantsToCreate = [
          {
            suffix: 'pro',
            brand: brandA,
            title: `${brandA} ${itemLabel} Pro`,
            subtitle: `Premium ${subName} designed for daily reliability`,
            pricePaise: basePriceA + (i % 5) * 10000,
            rating: 4.5,
            reviewCount: 42 + (i % 7) * 11,
            color: 'Charcoal',
            colorHex: '#2A332D',
          },
          {
            suffix: 'essential',
            brand: brandB,
            title: `${brandB} Essential ${itemLabel}`,
            subtitle: `Everyday ${subName} built with durable materials`,
            pricePaise: basePriceB + (i % 4) * 15000,
            rating: 4.3,
            reviewCount: 28 + (i % 5) * 9,
            color: 'Matte Black',
            colorHex: '#181C1A',
          },
        ];

        for (const item of variantsToCreate) {
          const slug = `${subSlug}-${item.suffix}`;
          if (existingSlugs.has(slug)) continue;

          const prodId = `prod-${slug}`.slice(0, 48);
          const mrpPaise = Math.round(item.pricePaise * 1.25 / 100) * 100;

          await db.insert(products).values({
            id: prodId,
            slug,
            title: item.title,
            subtitle: item.subtitle,
            categoryId: catRecord.id,
            categorySlug: catRecord.slug,
            categoryName: parent.name,
            subcategory: subName,
            brand: item.brand,
            pricePaise: item.pricePaise,
            mrpPaise,
            gstRatePct: 18,
            rating: item.rating,
            reviewCount: item.reviewCount,
            inStock: true,
            isActive: true,
            isArchived: false,
            isFeatured: false,
            isBestSeller: false,
            isNewArrival: true,
            isTrending: false,
            imageSrc: imgPath,
            images: [imgPath],
            visualType: 'image',
            features: [
              `Authentic ${item.brand} ${subName} quality`,
              'Durable construction for everyday use',
              'Verified supplier dispatch across India',
              '7-day hassle-free return eligibility',
            ],
            description: `${item.title} delivers dependable performance in the ${subName} category under ${parent.name}. Engineered for everyday use with quality-tested materials and backed by ShopVerse support.`,
            variants: [
              { id: `${prodId}-v1`, name: item.color, colorHex: item.colorHex },
              { id: `${prodId}-v2`, name: 'Classic Silver', colorHex: '#B8C0BA' },
            ],
            specs: [
              { label: 'Brand', value: item.brand },
              { label: 'Category', value: parent.name },
              { label: 'Subcategory', value: subName },
              { label: 'Warranty', value: '1 Year Manufacturer Warranty' },
            ],
          }).onConflictDoNothing();

          await db.insert(productVariants).values({
            id: `${prodId}-var-1`,
            productId: prodId,
            sku: `SV-${subSlug.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)}-${item.suffix.toUpperCase().slice(0, 3)}`,
            supplierSku: `SUP-${slug.toUpperCase().slice(0, 12)}`,
            supplierId: 'sup-default',
            supplierName: item.brand,
            size: 'Standard',
            color: item.color,
            mrpPaise,
            sellingPricePaise: item.pricePaise,
            supplierCostPaise: Math.round(item.pricePaise * 0.65),
            isAvailable: true,
            stockQuantity: 25,
            minStockThreshold: 5,
            lastStockQuantity: 25,
            imageUrl: imgPath,
          }).onConflictDoNothing();

          existingSlugs.add(slug);
          createdCount += 1;
        }
      }
    }

    // Recompute product counts across all subcategories and parent categories
    const allUpdatedProducts = await db.select().from(products);
    const directCounts = new Map<string, number>();
    for (const p of allUpdatedProducts) {
      if (!p.isActive || p.isArchived) continue;
      if (p.categoryId) {
        directCounts.set(p.categoryId, (directCounts.get(p.categoryId) ?? 0) + 1);
      }
    }

    for (const cat of allCats) {
      if (cat.parentId) {
        await db
          .update(categories)
          .set({ productCount: directCounts.get(cat.id) ?? 0 })
          .where(eq(categories.id, cat.id));
      }
    }

    for (const parent of APPROVED_CATEGORY_HIERARCHY) {
      const children = allCats.filter((c) => c.parentId === parent.id);
      const total =
        (directCounts.get(parent.id) ?? 0) +
        children.reduce((sum, c) => sum + (directCounts.get(c.id) ?? 0), 0);
      await db
        .update(categories)
        .set({ productCount: total })
        .where(eq(categories.id, parent.id));
    }

    console.log(`Seeded ${createdCount} category-matched products across subcategories!`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
