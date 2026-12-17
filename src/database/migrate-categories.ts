import 'dotenv/config';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema/index.js';
import { categories, products } from './schema/index.js';
import {
  APPROVED_CATEGORY_HIERARCHY,
  LEGACY_TO_APPROVED_PRODUCT_MAP,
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

export async function runCategoryMigration() {
  const pool = createPool();
  const db = drizzle(pool, { schema });

  try {
    // 1. Deactivate legacy 'cat-appliances' if present (never delete)
    await db
      .update(categories)
      .set({
        isActive: false,
        showInHomeRow: false,
        updatedAt: new Date(),
      })
      .where(eq(categories.id, 'cat-appliances'));

    // 2. Upsert all 13 approved parent categories
    for (const parent of APPROVED_CATEGORY_HIERARCHY) {
      await db
        .insert(categories)
        .values({
          id: parent.id,
          slug: parent.slug,
          name: parent.name,
          descriptor: parent.descriptor,
          description: parent.description,
          productCount: 0,
          imageSrc: parent.imageSrc,
          visualType: 'image',
          showInHomeRow: true,
          sortOrder: parent.sortOrder,
          parentId: null,
          isActive: true,
        })
        .onConflictDoUpdate({
          target: categories.id,
          set: {
            slug: parent.slug,
            name: parent.name,
            descriptor: parent.descriptor,
            description: parent.description,
            imageSrc: parent.imageSrc,
            visualType: 'image',
            showInHomeRow: true,
            sortOrder: parent.sortOrder,
            parentId: null,
            isActive: true,
            updatedAt: new Date(),
          },
        });
    }

    // 3. Upsert all 153 approved subcategories
    const subByParentAndName = new Map<string, { id: string; slug: string; name: string }>();

    for (const parent of APPROVED_CATEGORY_HIERARCHY) {
      for (let i = 0; i < parent.subcategories.length; i += 1) {
        const subName = parent.subcategories[i];
        const subSlug = slugifyCategory(subName);
        // Preserve existing cat-toys ID for "Toys & Games" under Baby, Kids & Toys
        const isLegacyToys = subSlug === 'toys-games' && parent.id === 'cat-baby-kids-toys';
        const subId = isLegacyToys ? 'cat-toys' : `cat-sub-${subSlug}`;

        // Check if a category with this slug already exists under a different ID
        const [existingBySlug] = await db
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.slug, subSlug))
          .limit(1);

        const targetId = existingBySlug?.id ?? subId;

        const subImageSrc = `/images/subcategories/${parent.slug}/${subSlug}.jpg`;

        await db
          .insert(categories)
          .values({
            id: targetId,
            slug: subSlug,
            name: subName,
            descriptor: `${parent.name} — ${subName}`,
            description: `Browse ${subName} in ${parent.name} on ShopVerse.`,
            productCount: 0,
            imageSrc: subImageSrc,
            visualType: 'image',
            showInHomeRow: false,
            sortOrder: i,
            parentId: parent.id,
            isActive: true,
          })
          .onConflictDoUpdate({
            target: categories.id,
            set: {
              slug: subSlug,
              name: subName,
              descriptor: `${parent.name} — ${subName}`,
              description: `Browse ${subName} in ${parent.name} on ShopVerse.`,
              imageSrc: subImageSrc,
              visualType: 'image',
              showInHomeRow: false,
              sortOrder: i,
              parentId: parent.id,
              isActive: true,
              updatedAt: new Date(),
            },
          });

        subByParentAndName.set(`${parent.slug}::${subName}`, {
          id: targetId,
          slug: subSlug,
          name: subName,
        });
      }
    }

    // 4. Map existing products to their approved subcategories without deleting or altering other fields
    const allProducts = await db.select().from(products);
    const parentBySlug = new Map(APPROVED_CATEGORY_HIERARCHY.map((p) => [p.slug, p]));

    for (const prod of allProducts) {
      const mapping = LEGACY_TO_APPROVED_PRODUCT_MAP[prod.id];
      if (!mapping) continue;
      const targetSub = subByParentAndName.get(
        `${mapping.parentSlug}::${mapping.subcategoryName}`,
      );
      const targetParent = parentBySlug.get(mapping.parentSlug);
      if (!targetSub || !targetParent) continue;

      await db
        .update(products)
        .set({
          categoryId: targetSub.id,
          categorySlug: targetSub.slug,
          categoryName: targetParent.name,
          subcategory: targetSub.name,
          updatedAt: new Date(),
        })
        .where(eq(products.id, prod.id));
    }

    // 5. Recompute product counts for subcategories and parent categories
    const updatedProducts = await db.select().from(products);
    const allCats = await db.select().from(categories);
    const directCounts = new Map<string, number>();

    for (const p of updatedProducts) {
      if (!p.isActive || p.isArchived) continue;
      if (p.categoryId) {
        directCounts.set(p.categoryId, (directCounts.get(p.categoryId) ?? 0) + 1);
      }
    }

    for (const cat of allCats) {
      if (cat.parentId) {
        const count = directCounts.get(cat.id) ?? 0;
        await db
          .update(categories)
          .set({ productCount: count })
          .where(eq(categories.id, cat.id));
      }
    }

    for (const parent of APPROVED_CATEGORY_HIERARCHY) {
      const children = allCats.filter((c) => c.parentId === parent.id);
      const totalCount =
        (directCounts.get(parent.id) ?? 0) +
        children.reduce((sum, c) => sum + (directCounts.get(c.id) ?? 0), 0);
      await db
        .update(categories)
        .set({ productCount: totalCount })
        .where(eq(categories.id, parent.id));
    }

    console.log(
      `Category migration complete: ${APPROVED_CATEGORY_HIERARCHY.length} parents, ${subByParentAndName.size} subcategories.`,
    );
  } finally {
    await pool.end();
  }
}

runCategoryMigration().catch((err) => {
  console.error('Category migration failed:', err);
  process.exit(1);
});
