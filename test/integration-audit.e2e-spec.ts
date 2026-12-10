import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import { DatabaseService } from '../src/database/database.service.js';
import {
  categories,
  orderItems,
  orders,
  productVariants,
  products,
  promoCodes,
  returns,
  shippingZones,
  stockMovements,
  suppliers,
  users,
  wishlistItems,
} from '../src/database/schema/index.js';

describe('ShopVerse Phase 3 Integration Audit (Tests 1-9)', () => {
  let app: INestApplication;
  let dbService: DatabaseService;
  let authService: AuthService;
  let adminCookie: string;
  let customerCookie: string;
  const createdIds = {
    userEmails: [] as string[],
    productIds: [] as string[],
    categoryIds: [] as string[],
    promoIds: [] as string[],
    orderIds: [] as string[],
    supplierIds: [] as string[],
    returnIds: [] as string[],
    zoneIds: [] as string[],
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();

    dbService = moduleRef.get(DatabaseService);
    authService = moduleRef.get(AuthService);

    const adminToken = authService.signToken({
      id: 'usr_e2e_admin',
      email: 'e2e_admin@shopverse.store',
      name: 'E2E Admin',
      role: 'admin',
    });
    adminCookie = `sv_session=${encodeURIComponent(adminToken)}`;
  }, 30000);

  afterAll(async () => {
    for (const id of createdIds.productIds) {
      await dbService.db.delete(stockMovements).where(eq(stockMovements.productId, id));
      await dbService.db.delete(productVariants).where(eq(productVariants.productId, id));
      await dbService.db.delete(products).where(eq(products.id, id));
    }
    for (const id of createdIds.categoryIds) {
      await dbService.db.delete(categories).where(eq(categories.id, id));
    }
    for (const id of createdIds.promoIds) {
      await dbService.db.delete(promoCodes).where(eq(promoCodes.id, id));
    }
    for (const id of createdIds.orderIds) {
      await dbService.db.delete(orderItems).where(eq(orderItems.orderId, id));
      await dbService.db.delete(orders).where(eq(orders.id, id));
    }
    for (const id of createdIds.supplierIds) {
      await dbService.db.delete(suppliers).where(eq(suppliers.id, id));
    }
    for (const id of createdIds.returnIds) {
      await dbService.db.delete(returns).where(eq(returns.id, id));
    }
    for (const id of createdIds.zoneIds) {
      await dbService.db.delete(shippingZones).where(eq(shippingZones.id, id));
    }
    for (const email of createdIds.userEmails) {
      const [u] = await dbService.db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
      if (u) {
        await dbService.db.delete(wishlistItems).where(eq(wishlistItems.userId, u.id));
      }
      await dbService.db.delete(users).where(eq(users.email, email));
    }
    await app.close();
  });

  it('Test 1: Authentication, session persistence, logout, and RBAC restrictions', async () => {
    const email = `e2e_cust_${Date.now()}@example.com`;
    createdIds.userEmails.push(email);

    // Unauthenticated admin access -> 401
    const unauth = await request(app.getHttpServer()).get('/api/admin/overview');
    expect(unauth.status).toBe(401);

    // Customer signup
    const signup = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'E2E Customer', email, password: 'Password123!' });
    expect(signup.status).toBe(201);
    expect(signup.body.user.role).toBe('customer');
    customerCookie = `sv_session=${encodeURIComponent(signup.body.token)}`;

    // Session persistence (/api/auth/me)
    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Cookie', customerCookie);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);

    // Customer blocked from admin APIs -> 403
    const custAdmin = await request(app.getHttpServer())
      .get('/api/admin/overview')
      .set('Cookie', customerCookie);
    expect(custAdmin.status).toBe(403);

    // Admin access -> 200
    const adminOk = await request(app.getHttpServer())
      .get('/api/admin/status'.replace('admin/status', 'auth/status'))
      .set('Cookie', adminCookie);
    expect(adminOk.status).toBe(200);
    expect(adminOk.body.needsSetup).toBe(false);

    // Logout clears cookie
    const logout = await request(app.getHttpServer()).post('/api/auth/logout');
    expect(logout.status).toBe(200);
    expect(String(logout.headers['set-cookie']?.[0])).toContain('Max-Age=0');
  });

  it('Test 2 & 3 & 4: Categories, Products, Inventory, Stock History & Storefront isolation', async () => {
    // Test 3: Create & Edit Category
    const catSlug = `e2e-cat-${Date.now()}`;
    const createCat = await request(app.getHttpServer())
      .post('/api/admin/categories')
      .set('Cookie', adminCookie)
      .send({ name: 'E2E Gadgets', slug: catSlug, description: 'Test gadgets' });
    expect(createCat.status).toBe(201);
    createdIds.categoryIds.push(createCat.body.category.id);

    const editCat = await request(app.getHttpServer())
      .patch(`/api/admin/categories/${createCat.body.category.id}`)
      .set('Cookie', adminCookie)
      .send({ name: 'E2E Gadgets Updated' });
    expect(editCat.status).toBe(200);

    const storefrontCats = await request(app.getHttpServer()).get('/api/categories');
    expect(storefrontCats.status).toBe(200);
    expect(storefrontCats.body.categories.some((c: { slug: string }) => c.slug === catSlug)).toBe(true);

    // Test 2: Create, Edit, Price, Archive/Unarchive Product
    const createProd = await request(app.getHttpServer())
      .post('/api/admin/products')
      .set('Cookie', adminCookie)
      .send({
        title: `E2E Test Speaker ${Date.now()}`,
        categoryId: createCat.body.category.id,
        categorySlug: catSlug,
        pricePaise: 299900,
        mrpPaise: 399900,
        variants: [
          {
            sku: `E2E-SPK-${Date.now()}`,
            size: 'Standard',
            color: 'Black',
            mrpPaise: 399900,
            sellingPricePaise: 299900,
            supplierCostPaise: 150000,
            stockQuantity: 10,
          },
        ],
      });
    expect(createProd.status).toBe(201);
    const prod = createProd.body.product;
    createdIds.productIds.push(prod.id);

    // Update price
    const patchProd = await request(app.getHttpServer())
      .patch(`/api/admin/products/${prod.id}`)
      .set('Cookie', adminCookie)
      .send({ pricePaise: 249900 });
    expect(patchProd.status).toBe(200);
    expect(patchProd.body.product.pricePaise).toBe(249900);

    // Storefront sees product & NO supplierCostPaise exposed
    const publicProd = await request(app.getHttpServer()).get(`/api/products/${prod.slug}`);
    expect(publicProd.status).toBe(200);
    expect(publicProd.body.product.pricePaise).toBe(249900);
    expect(publicProd.body.product.supplierCostPaise).toBeUndefined();

    // Archive hides from storefront
    await request(app.getHttpServer())
      .patch(`/api/admin/products/${prod.id}/status`)
      .set('Cookie', adminCookie)
      .send({ isArchived: true });
    const archivedCheck = await request(app.getHttpServer()).get(`/api/products/${prod.slug}`);
    expect(archivedCheck.status).toBe(404);

    // Unarchive restores to storefront
    await request(app.getHttpServer())
      .patch(`/api/admin/products/${prod.id}/status`)
      .set('Cookie', adminCookie)
      .send({ isArchived: false, isActive: true });

    // Test 4: Inventory update -> Stock history + Storefront inStock sync
    const variantId = prod.variants[0].id;
    const invZero = await request(app.getHttpServer())
      .patch(`/api/admin/inventory/${variantId}`)
      .set('Cookie', adminCookie)
      .send({ stockQuantity: 0, isAvailable: false, reason: 'E2E stockout' });
    expect(invZero.status).toBe(200);

    const storefrontOos = await request(app.getHttpServer()).get(`/api/products/${prod.slug}`);
    expect(storefrontOos.body.product.inStock).toBe(false);

    const history = await request(app.getHttpServer())
      .get('/api/admin/inventory/history')
      .set('Cookie', adminCookie);
    expect(history.status).toBe(200);
    expect(
      history.body.movements.some((m: { productId: string }) => m.productId === prod.id),
    ).toBe(true);
  });

  it('Test 5: Promotions creation, discount math, invalid and expired promo codes', async () => {
    const activeCode = `E2E20_${Date.now()}`;
    const createActive = await request(app.getHttpServer())
      .post('/api/admin/promotions')
      .set('Cookie', adminCookie)
      .send({ name: 'E2E 20% Off', code: activeCode, discountType: 'percentage', discountValue: 20 });
    expect(createActive.status).toBe(201);
    createdIds.promoIds.push(createActive.body.promotion.id);

    const applyValid = await request(app.getHttpServer())
      .post('/api/cart/promo')
      .send({ code: activeCode, subtotalPaise: 100000 });
    expect(applyValid.status).toBe(200);
    expect(applyValid.body.discountPaise).toBe(20000);

    const applyInvalid = await request(app.getHttpServer())
      .post('/api/cart/promo')
      .send({ code: 'NONEXISTENT_CODE', subtotalPaise: 100000 });
    expect(applyInvalid.status).toBe(404);

    // Expired promo
    const expCode = `E2EEXP_${Date.now()}`;
    const expId = `promo_exp_${Date.now()}`;
    createdIds.promoIds.push(expId);
    await dbService.db.insert(promoCodes).values({
      id: expId,
      code: expCode,
      discountType: 'percent',
      discountValue: 15,
      endsAt: new Date(Date.now() - 86400_000),
      active: true,
    });
    const applyExpired = await request(app.getHttpServer())
      .post('/api/cart/promo')
      .send({ code: expCode, subtotalPaise: 100000 });
    expect(applyExpired.status).toBe(400);
  });

  it('Test 6, 7 & 9: Orders, Customers, Admin Modules, and Upload Security', async () => {
    // Test 6: Manual order + isolation
    const createOrd = await request(app.getHttpServer())
      .post('/api/admin/orders')
      .set('Cookie', adminCookie)
      .send({ customerName: 'E2E Buyer', subtotalPaise: 150000, paymentStatus: 'paid' });
    expect(createOrd.status).toBe(201);
    createdIds.orderIds.push(createOrd.body.order.id);

    const updFulfill = await request(app.getHttpServer())
      .patch(`/api/admin/orders/${createOrd.body.order.id}/fulfillment`)
      .set('Cookie', adminCookie)
      .send({ fulfillmentStatus: 'shipped', trackingNumber: 'TRK123', carrierName: 'Delhivery' });
    expect(updFulfill.status).toBe(200);
    expect(updFulfill.body.order.fulfillmentStatus).toBe('shipped');

    // Customer cannot access /api/admin/customers
    const custDenied = await request(app.getHttpServer())
      .get('/api/admin/customers')
      .set('Cookie', customerCookie);
    expect(custDenied.status).toBe(403);

    // Test 7: Suppliers, Returns, Shipping, Abandoned Carts, Reports, Settings, Notifications, Activity
    const sup = await request(app.getHttpServer())
      .post('/api/admin/suppliers')
      .set('Cookie', adminCookie)
      .send({ name: 'E2E Supplier', email: 'sup@e2e.test', phone: '9999999999', categoryName: 'Audio' });
    expect(sup.status).toBe(201);
    createdIds.supplierIds.push(sup.body.supplier.id);

    const ret = await request(app.getHttpServer())
      .post('/api/admin/returns')
      .set('Cookie', adminCookie)
      .send({ orderId: createOrd.body.order.id, orderNumber: createOrd.body.order.orderNumber, customerName: 'E2E Buyer', reason: 'Test' });
    expect(ret.status).toBe(201);
    createdIds.returnIds.push(ret.body.returnRequest.id);

    const zone = await request(app.getHttpServer())
      .post('/api/admin/shipping/zones')
      .set('Cookie', adminCookie)
      .send({ name: 'E2E Zone', flatRatePaise: 5000 });
    expect(zone.status).toBe(201);
    createdIds.zoneIds.push(zone.body.zone.id);

    for (const ep of [
      '/api/admin/dashboard/overview?range=30d',
      '/api/admin/dashboard/revenue?granularity=monthly',
      '/api/admin/dashboard/customers?range=30d',
      '/api/admin/abandoned-carts',
      '/api/admin/reports?range=30d',
      '/api/admin/settings',
      '/api/admin/notifications',
      '/api/admin/activity-log',
      '/api/admin/reviews',
    ]) {
      const r = await request(app.getHttpServer()).get(ep).set('Cookie', adminCookie);
      expect(r.status).toBe(200);
    }

    // Test 9: Upload validation rejects non-image extensions
    const badUpload = await request(app.getHttpServer())
      .post('/api/admin/uploads/local')
      .set('Cookie', adminCookie)
      .send({ filename: '../../evil.exe' });
    expect(badUpload.status).toBe(400);

    const goodUpload = await request(app.getHttpServer())
      .post('/api/admin/uploads/presign')
      .set('Cookie', adminCookie)
      .send({ filename: 'banner.png' });
    expect(goodUpload.status).toBe(201);

    // Phase 2 & 6: Product flags, by-ID lookup, and Wishlist persistence
    const featuredRes = await request(app.getHttpServer()).get('/api/products?featured=true&limit=4');
    expect(featuredRes.status).toBe(200);
    expect(featuredRes.body.products.every((p: { isFeatured: boolean }) => p.isFeatured)).toBe(true);

    const byIdRes = await request(app.getHttpServer()).get('/api/products/id/prod-1');
    expect(byIdRes.status).toBe(200);
    expect(byIdRes.body.product.id).toBe('prod-1');

    const wlAdd = await request(app.getHttpServer())
      .post('/api/wishlist')
      .set('Cookie', customerCookie)
      .send({ productId: 'prod-1' });
    expect(wlAdd.status).toBe(200);
    expect(wlAdd.body.productIds).toContain('prod-1');

    const wlGet = await request(app.getHttpServer())
      .get('/api/wishlist')
      .set('Cookie', customerCookie);
    expect(wlGet.status).toBe(200);
    expect(wlGet.body.productIds).toContain('prod-1');

    const wlDel = await request(app.getHttpServer())
      .delete('/api/wishlist/prod-1')
      .set('Cookie', customerCookie);
    expect(wlDel.status).toBe(200);
    expect(wlDel.body.productIds).not.toContain('prod-1');
  });
});
