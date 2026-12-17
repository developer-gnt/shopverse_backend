import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema/index.js';
import { products, productVariants } from './schema/index.js';

const OUT_DIR = 'c:/GNT Codebase/Shopverse/shopverse-website/public/images/products';
const SUB_DIR = 'c:/GNT Codebase/Shopverse/shopverse-website/public/images/subcategories';
fs.mkdirSync(OUT_DIR, { recursive: true });

const usedHashes = new Set<string>();
function walkHashes(dir: string) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkHashes(full);
    else if (entry.isFile()) {
      const h = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
      usedHashes.add(h);
    }
  }
}
walkHashes(SUB_DIR);
walkHashes(OUT_DIR);

const usedUrls = new Set<string>();

function createPool(): Pool {
  const cs = process.env.DATABASE_URL;
  return new Pool(
    cs
      ? {
          connectionString: cs,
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

async function fetchUniqueImage(query: string): Promise<Buffer | null> {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=20`;
  const res = await fetch(url, { headers: { 'User-Agent': 'ShopVerse/1.0' } });
  if (!res.ok) return null;
  const data = (await res.json()) as { results?: Array<{ thumbnail?: string; url?: string }> };
  for (const item of data.results || []) {
    const u = item.thumbnail || item.url;
    if (!u || usedUrls.has(u)) continue;
    try {
      const ir = await fetch(u, { headers: { 'User-Agent': 'ShopVerse/1.0' } });
      if (!ir.ok) continue;
      const buf = Buffer.from(await ir.arrayBuffer());
      if (buf.length < 4000) continue;
      const h = crypto.createHash('sha256').update(buf).digest('hex');
      if (usedHashes.has(h)) continue;
      usedUrls.add(u);
      usedHashes.add(h);
      return buf;
    } catch {
      continue;
    }
  }
  return null;
}

async function main() {
  const pool = createPool();
  const db = drizzle(pool, { schema });
  try {
    const allProds = await db.select().from(products);
    const essentialProds = allProds.filter((p) => p.slug.endsWith('-essential'));
    let updated = 0;
    const failed: string[] = [];

    for (let i = 0; i < essentialProds.length; i += 5) {
      const batch = essentialProds.slice(i, i + 5);
      await Promise.all(
        batch.map(async (p) => {
          const fileName = `${p.slug}.jpg`;
          const dest = path.join(OUT_DIR, fileName);
          const publicUrl = `/images/products/${fileName}`;

          if (!fs.existsSync(dest) || fs.statSync(dest).size < 4000) {
            const q1 = `${p.subcategory.replace(/&/g, ' ')} product`;
            const q2 = p.subcategory.replace(/&/g, ' ');
            const q3 = p.categoryName.replace(/&/g, ' ');
            const q4 = p.subcategory.split(' ')[0];
            let buf = await fetchUniqueImage(q1).catch(() => null);
            if (!buf) buf = await fetchUniqueImage(q2).catch(() => null);
            if (!buf) buf = await fetchUniqueImage(q3).catch(() => null);
            if (!buf) buf = await fetchUniqueImage(q4).catch(() => null);
            if (!buf) buf = await fetchUniqueImage('fitness equipment').catch(() => null);
            if (!buf) {
              failed.push(p.slug);
              return;
            }
            fs.writeFileSync(dest, buf);
          }

          await db
            .update(products)
            .set({ imageSrc: publicUrl, images: [publicUrl] })
            .where(eq(products.id, p.id));

          await db
            .update(productVariants)
            .set({ imageUrl: publicUrl })
            .where(eq(productVariants.productId, p.id));

          updated += 1;
        }),
      );
    }

    console.log(`Updated ${updated}/${essentialProds.length} essential products. Failed: ${failed.length}`, failed);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
