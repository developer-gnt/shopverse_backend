import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  activityLogs,
  categories,
  generatedReports,
  orderItems,
  orders,
  productVariants,
  products,
  promoCodes,
  returns,
  storeSettings,
  users,
} from '../database/schema/index.js';

const DEFAULT_SETTINGS = {
  storeName: 'ShopVerse',
  legalEntityName: 'ShopVerse Retail Pvt. Ltd.',
  supportEmail: 'support@shopverse.store',
  supportPhone: '+91 80 4123 9900',
  gstin: '29AABCS1429B1ZS',
  businessAddress: '14th Main, Indiranagar, Bengaluru, Karnataka 560038',
  currency: 'INR',
  autoForwardPaidOrders: false,
  notifyOnUnfulfilledOrders: true,
  notifyOnOutOfStock: true,
  notifyOnRtoReturn: true,
  reviewSettings: {
    autoPublishVerified: true,
    minAutoPublishRating: 4,
    allowMediaUploads: true,
  },
  returnPolicy: {
    returnWindowDays: 7,
    autoApproveDamaged: true,
    restockingFeePct: 0,
    policySummary: '7-day easy returns on unused items in original packaging.',
  },
  updatedAt: new Date().toISOString(),
};

@Injectable()
export class AdminService {
  constructor(private readonly database: DatabaseService) {}

  async logActivity(actor: string, action: string, target: string) {
    await this.database.db.insert(activityLogs).values({
      id: `act_${crypto.randomUUID().slice(0, 8)}`,
      actor,
      action,
      target,
    });
  }

  async getActivityLog() {
    const rows = await this.database.db
      .select()
      .from(activityLogs)
      .orderBy(desc(activityLogs.createdAt))
      .limit(50);
    return rows.map((r) => ({
      ...r,
      category: 'admin',
      title: r.action,
      detail: r.target,
      timestamp: r.createdAt.toISOString(),
    }));
  }

  async getSettings() {
    const [row] = await this.database.db
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.id, 'default'))
      .limit(1);
    if (!row) {
      return DEFAULT_SETTINGS;
    }
    return { ...DEFAULT_SETTINGS, ...row.data, updatedAt: row.updatedAt.toISOString() };
  }

  async updateSettings(patch: Record<string, unknown>, actor = 'Admin') {
    const current = await this.getSettings();
    const next = { ...current, ...patch, updatedAt: new Date().toISOString() };
    await this.database.db
      .insert(storeSettings)
      .values({ id: 'default', data: next, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: storeSettings.id,
        set: { data: next, updatedAt: new Date() },
      });
    await this.logActivity(actor, 'Updated store settings', 'Settings');
    return next;
  }

  async getOverview() {
    const [allOrders, allProducts, allCategories, allPromos] = await Promise.all([
      this.database.db.select().from(orders).orderBy(desc(orders.createdAt)),
      this.database.db.select().from(products).orderBy(desc(products.createdAt)),
      this.database.db.select().from(categories),
      this.database.db.select().from(promoCodes),
    ]);

    const paidRevenuePaise = allOrders
      .filter((o) => o.paymentStatus === 'paid')
      .reduce((sum, o) => sum + o.totalPaise, 0);

    return {
      metrics: {
        totalOrders: allOrders.length,
        paidOrders: allOrders.filter((o) => o.paymentStatus === 'paid').length,
        pendingFulfillment: allOrders.filter(
          (o) =>
            o.paymentStatus === 'paid' &&
            (o.fulfillmentStatus === 'processing' || o.fulfillmentStatus === 'unfulfilled'),
        ).length,
        paidRevenuePaise,
        totalProducts: allProducts.length,
        totalCategories: allCategories.length,
      },
      orders: allOrders,
      products: allProducts,
      categories: allCategories,
      promos: allPromos,
    };
  }

  async getDashboardOverview(range = '30d') {
    const days = range === '7d' ? 7 : range === '90d' ? 90 : range === '1y' ? 365 : 30;
    const cutoff = new Date(Date.now() - days * 86400_000);

    const [allOrders, allCustomers, allOrderItems, openReturns] = await Promise.all([
      this.database.db.select().from(orders),
      this.database.db.select().from(users).where(eq(users.role, 'customer')),
      this.database.db.select().from(orderItems),
      this.database.db.select().from(returns),
    ]);

    const prevCutoff = new Date(cutoff.getTime() - days * 86400_000);
    const ordersInPeriod = allOrders.filter((o) => o.createdAt >= cutoff);
    const ordersInPrevPeriod = allOrders.filter(
      (o) => o.createdAt >= prevCutoff && o.createdAt < cutoff,
    );
    const paidOrders = allOrders.filter((o) => o.paymentStatus === 'paid');
    const paidInPeriod = ordersInPeriod.filter((o) => o.paymentStatus === 'paid');
    const paidInPrevPeriod = ordersInPrevPeriod.filter((o) => o.paymentStatus === 'paid');

    const totalRevenuePaise = paidOrders.reduce((s, o) => s + o.totalPaise, 0);
    const revenueInPeriodPaise = paidInPeriod.reduce((s, o) => s + o.totalPaise, 0);
    const revenueInPrevPaise = paidInPrevPeriod.reduce((s, o) => s + o.totalPaise, 0);
    const paidIds = new Set(paidOrders.map((o) => o.id));
    const totalCostPaise = allOrderItems
      .filter((i) => paidIds.has(i.orderId))
      .reduce((s, i) => s + (i.supplierCostPaise || 0) * i.quantity, 0);

    const fulfilledStatuses = new Set(['sent_to_supplier', 'shipped', 'delivered']);
    const ordersFulfilled = allOrders.filter((o) => fulfilledStatuses.has(o.fulfillmentStatus)).length;
    const fulfilledInPeriod = ordersInPeriod.filter((o) =>
      fulfilledStatuses.has(o.fulfillmentStatus),
    ).length;
    const fulfilledInPrevPeriod = ordersInPrevPeriod.filter((o) =>
      fulfilledStatuses.has(o.fulfillmentStatus),
    ).length;

    const newCustomersInPeriod = allCustomers.filter((c) => c.createdAt >= cutoff).length;
    const newCustomersInPrevPeriod = allCustomers.filter(
      (c) => c.createdAt >= prevCutoff && c.createdAt < cutoff,
    ).length;

    const calcDelta = (cur: number, prev: number) =>
      prev === 0 ? (cur > 0 ? 100 : 0) : Number((((cur - prev) / prev) * 100).toFixed(1));

    const attentionCount = paidOrders.filter(
      (o) => o.fulfillmentStatus === 'unfulfilled' || o.fulfillmentStatus === 'processing',
    ).length;

    return {
      range,
      totalOrders: allOrders.length,
      ordersInPeriod: ordersInPeriod.length,
      ordersDeltaPct: calcDelta(ordersInPeriod.length, ordersInPrevPeriod.length),
      totalCustomers: allCustomers.length,
      newCustomersInPeriod,
      customersDeltaPct: calcDelta(newCustomersInPeriod, newCustomersInPrevPeriod),
      ordersFulfilled,
      fulfilledInPeriod,
      fulfilledDeltaPct: calcDelta(fulfilledInPeriod, fulfilledInPrevPeriod),
      totalRevenuePaise,
      revenueInPeriodPaise,
      grossProfitPaise: Math.max(0, totalRevenuePaise - totalCostPaise),
      revenueDeltaPct: calcDelta(revenueInPeriodPaise, revenueInPrevPaise),
      attentionCount,
      pendingPaymentCount: allOrders.filter((o) => o.paymentStatus === 'pending').length,
      openReturnsCount: openReturns.filter((r) => r.status === 'requested').length,
    };
  }

  async getRevenueSeries(granularity = 'monthly') {
    const [allOrders, allItems] = await Promise.all([
      this.database.db.select().from(orders),
      this.database.db.select().from(orderItems),
    ]);
    const costByOrder = new Map<string, number>();
    for (const item of allItems) {
      costByOrder.set(
        item.orderId,
        (costByOrder.get(item.orderId) ?? 0) + (item.supplierCostPaise || 0) * item.quantity,
      );
    }
    const paid = allOrders.filter((o) => o.paymentStatus === 'paid');
    const buckets = new Map<string, { label: string; revenuePaise: number; costPaise: number; paidOrdersCount: number }>();

    const now = new Date();
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const toLocalDateKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const getWeekStart = (d: Date) => {
      const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const day = copy.getDay();
      const diff = day === 0 ? -6 : 1 - day; // Monday start
      copy.setDate(copy.getDate() + diff);
      return copy;
    };

    const formatBucket = (d: Date): { key: string; label: string } => {
      if (granularity === 'daily') {
        const key = toLocalDateKey(d);
        return { key, label: `${monthNames[d.getMonth()]} ${pad2(d.getDate())}` };
      }
      if (granularity === 'weekly') {
        const ws = getWeekStart(d);
        const key = toLocalDateKey(ws);
        return { key, label: `Wk ${monthNames[ws.getMonth()]} ${pad2(ws.getDate())}` };
      }
      if (granularity === 'yearly') {
        const key = String(d.getFullYear());
        return { key, label: key };
      }
      const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
      return { key, label: `${monthNames[d.getMonth()]} ${d.getFullYear()}` };
    };

    // Pre-seed recent time buckets so the chart always renders a multi-point curve
    if (granularity === 'daily') {
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const { key, label } = formatBucket(d);
        buckets.set(key, { label, revenuePaise: 0, costPaise: 0, paidOrdersCount: 0 });
      }
    } else if (granularity === 'weekly') {
      const currentWeekStart = getWeekStart(now);
      for (let i = 5; i >= 0; i--) {
        const d = new Date(currentWeekStart.getFullYear(), currentWeekStart.getMonth(), currentWeekStart.getDate() - i * 7);
        const { key, label } = formatBucket(d);
        buckets.set(key, { label, revenuePaise: 0, costPaise: 0, paidOrdersCount: 0 });
      }
    } else if (granularity === 'yearly') {
      for (let i = 3; i >= 0; i--) {
        const d = new Date(now.getFullYear() - i, 0, 1);
        const { key, label } = formatBucket(d);
        buckets.set(key, { label, revenuePaise: 0, costPaise: 0, paidOrdersCount: 0 });
      }
    } else {
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const { key, label } = formatBucket(d);
        buckets.set(key, { label, revenuePaise: 0, costPaise: 0, paidOrdersCount: 0 });
      }
    }

    for (const o of paid) {
      const d = new Date(o.createdAt);
      const { key, label } = formatBucket(d);
      const cur = buckets.get(key) ?? { label, revenuePaise: 0, costPaise: 0, paidOrdersCount: 0 };
      cur.revenuePaise += o.totalPaise;
      cur.costPaise += costByOrder.get(o.id) ?? 0;
      cur.paidOrdersCount += 1;
      buckets.set(key, cur);
    }

    const series = Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dateKey, val]) => ({
        label: val.label,
        dateKey,
        revenuePaise: val.revenuePaise,
        profitPaise: Math.max(0, val.revenuePaise - val.costPaise),
        paidOrdersCount: val.paidOrdersCount,
      }));

    return { granularity, series };
  }

  async getCustomerInsights(range = '30d') {
    const days = range === '7d' ? 7 : range === '90d' ? 90 : range === '1y' ? 365 : 30;
    const cutoff = new Date(Date.now() - days * 86400_000);
    const [allCustomers, allOrders] = await Promise.all([
      this.database.db.select().from(users).where(eq(users.role, 'customer')),
      this.database.db.select().from(orders),
    ]);

    const orderCountByUser = new Map<string, number>();
    for (const o of allOrders) {
      if (o.userId) orderCountByUser.set(o.userId, (orderCountByUser.get(o.userId) ?? 0) + 1);
    }

    const returningCustomers = allCustomers.filter((c) => (orderCountByUser.get(c.id) ?? 0) > 1).length;
    const newCustomers = allCustomers.filter(
      (c) => (orderCountByUser.get(c.id) ?? 0) <= 1 && c.createdAt >= cutoff,
    ).length;
    const earlierSignups = allCustomers.length - returningCustomers - newCustomers;
    return {
      totalRegistered: allCustomers.length,
      newCustomers,
      returningCustomers,
      prospectCustomers: earlierSignups,
    };
  }

  async getNotifications() {
    const [allOrders, allVariants] = await Promise.all([
      this.database.db.select().from(orders).orderBy(desc(orders.createdAt)),
      this.database.db.select().from(productVariants),
    ]);

    const notifications: Array<{
      id: string;
      type: string;
      title: string;
      description: string;
      href: string;
      createdAt: string;
    }> = [];

    for (const o of allOrders.slice(0, 5)) {
      if (
        o.paymentStatus === 'paid' &&
        (o.fulfillmentStatus === 'unfulfilled' || o.fulfillmentStatus === 'processing')
      ) {
        notifications.push({
          id: `notif_${o.id}`,
          type: 'unfulfilled_paid',
          title: `Paid order ${o.orderNumber} awaiting fulfillment`,
          description: `Total ₹${Math.round(o.totalPaise / 100)}`,
          href: `/orders/${o.id}`,
          createdAt: o.createdAt.toISOString(),
        });
      }
    }

    for (const v of allVariants) {
      if (!v.isAvailable || v.stockQuantity <= 0) {
        notifications.push({
          id: `notif_oos_${v.id}`,
          type: 'out_of_stock',
          title: `${v.sku} is out of stock`,
          description: `${v.size} / ${v.color}`,
          href: '/inventory',
          createdAt: v.lastAvailabilityUpdate.toISOString(),
        });
      } else if (v.stockQuantity <= v.minStockThreshold) {
        notifications.push({
          id: `notif_low_${v.id}`,
          type: 'low_stock',
          title: `Low stock alert: ${v.sku}`,
          description: `${v.stockQuantity} units remaining`,
          href: '/inventory',
          createdAt: v.lastAvailabilityUpdate.toISOString(),
        });
      }
    }

    return { notifications: notifications.slice(0, 15) };
  }

  async searchAll(q = '') {
    const term = q.trim().toLowerCase();
    if (!term) return { orders: [], products: [], customers: [] };
    const [allOrders, allProducts, allCustomers] = await Promise.all([
      this.database.db.select().from(orders),
      this.database.db.select().from(products),
      this.database.db.select().from(users).where(eq(users.role, 'customer')),
    ]);

    return {
      orders: allOrders
        .filter(
          (o) =>
            o.orderNumber.toLowerCase().includes(term) ||
            (o.customerEmail || '').toLowerCase().includes(term) ||
            (o.customerName || '').toLowerCase().includes(term),
        )
        .slice(0, 8),
      products: allProducts
        .filter((p) => p.title.toLowerCase().includes(term) || p.slug.toLowerCase().includes(term))
        .slice(0, 8),
      customers: allCustomers
        .filter((c) => c.name.toLowerCase().includes(term) || c.email.toLowerCase().includes(term))
        .slice(0, 8),
    };
  }

  async getReports(range = '30d') {
    const [overview, reports, allOrders, allItems, allProducts, allCategories] = await Promise.all([
      this.getDashboardOverview(range),
      this.database.db.select().from(generatedReports).orderBy(desc(generatedReports.generatedAt)),
      this.database.db.select().from(orders),
      this.database.db.select().from(orderItems),
      this.database.db.select().from(products),
      this.database.db.select().from(categories),
    ]);

    const paidOrders = allOrders.filter((o) => o.paymentStatus === 'paid');
    const paidIds = new Set(paidOrders.map((o) => o.id));
    const totalRevenuePaise = paidOrders.reduce((s, o) => s + o.totalPaise, 0);
    const totalSupplierCostPaise = allItems
      .filter((i) => paidIds.has(i.orderId))
      .reduce((s, i) => s + (i.supplierCostPaise || Math.round(i.unitPricePaise * 0.65)) * i.quantity, 0);
    const grossProductMarginPaise = Math.max(0, totalRevenuePaise - totalSupplierCostPaise);
    const grossMarginPct =
      totalRevenuePaise > 0 ? Math.round((grossProductMarginPaise / totalRevenuePaise) * 100) : 0;

    const paymentDistribution = {
      paid: allOrders.filter((o) => o.paymentStatus === 'paid').length,
      pending: allOrders.filter((o) => o.paymentStatus === 'pending').length,
      failed: allOrders.filter((o) => o.paymentStatus === 'failed').length,
      refunded: allOrders.filter((o) => o.paymentStatus === 'refunded').length,
    };

    const fulfillmentDistribution = {
      unfulfilled: allOrders.filter(
        (o) =>
          o.fulfillmentStatus === 'unfulfilled' ||
          o.fulfillmentStatus === 'processing' ||
          o.fulfillmentStatus === 'awaiting_payment',
      ).length,
      sent_to_supplier: allOrders.filter((o) => o.fulfillmentStatus === 'sent_to_supplier').length,
      shipped: allOrders.filter((o) => o.fulfillmentStatus === 'shipped').length,
      delivered: allOrders.filter((o) => o.fulfillmentStatus === 'delivered').length,
      rto_returned: allOrders.filter((o) => o.fulfillmentStatus === 'rto_returned').length,
    };

    const prodMap = new Map(allProducts.map((p) => [p.id, p]));
    const catRev = new Map<string, number>();
    const prodPerfMap = new Map<
      string,
      { productId: string; title: string; sku: string; unitsSold: number; revenuePaise: number; supplierCostPaise: number }
    >();

    for (const item of allItems) {
      if (!paidIds.has(item.orderId)) continue;
      const p = prodMap.get(item.productId);
      const rev = item.unitPricePaise * item.quantity;
      const cost = (item.supplierCostPaise || Math.round(item.unitPricePaise * 0.65)) * item.quantity;
      const catKey = p?.categorySlug || 'general';
      catRev.set(catKey, (catRev.get(catKey) ?? 0) + rev);

      const cur = prodPerfMap.get(item.productId) ?? {
        productId: item.productId,
        title: item.title,
        sku: item.sku || p?.slug.toUpperCase() || item.productId,
        unitsSold: 0,
        revenuePaise: 0,
        supplierCostPaise: 0,
      };
      cur.unitsSold += item.quantity;
      cur.revenuePaise += rev;
      cur.supplierCostPaise += cost;
      prodPerfMap.set(item.productId, cur);
    }

    const salesByCategory = allCategories.map((c) => {
      const rev = catRev.get(c.slug) ?? 0;
      return {
        categoryId: c.id,
        name: c.name,
        revenuePaise: rev,
        sharePct: totalRevenuePaise > 0 ? Math.round((rev / totalRevenuePaise) * 100) : 0,
      };
    });

    const productPerformance = Array.from(prodPerfMap.values()).map((p) => ({
      ...p,
      grossMarginPaise: Math.max(0, p.revenuePaise - p.supplierCostPaise),
    }));

    return {
      range,
      summary: {
        totalPaidOrders: paidOrders.length,
        totalCustomers: overview.totalCustomers,
        totalRevenuePaise,
        avgOrderValuePaise:
          paidOrders.length > 0 ? Math.round(totalRevenuePaise / paidOrders.length) : 0,
        totalSupplierCostPaise,
        grossProductMarginPaise,
        grossMarginPct,
      },
      paymentDistribution,
      fulfillmentDistribution,
      salesByCategory,
      productPerformance,
      recentReports: reports.map((r) => ({
        ...r,
        generatedAt: r.generatedAt.toISOString(),
      })),
    };
  }

  async createReport(
    body: { name?: string; type?: string; rangeKey?: string },
    status: 'Completed' | 'Scheduled',
  ) {
    const rangeKey = body.rangeKey || '30d';
    const [created] = await this.database.db
      .insert(generatedReports)
      .values({
        id: `rep_${crypto.randomUUID().slice(0, 8)}`,
        name: body.name || `${body.type || 'sales'} report (${rangeKey})`,
        type: body.type || 'sales',
        dateRangeLabel: `Last ${rangeKey}`,
        rangeKey,
        status,
      })
      .returning();
    return created;
  }
}
