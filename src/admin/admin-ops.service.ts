import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { desc, eq, inArray } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { asString } from '../common/string.util.js';
import {
  abandonedCarts,
  courierPartners,
  orderItems,
  orders,
  returns,
  shippingZones,
  supplierDispatches,
  suppliers,
  users,
} from '../database/schema/index.js';
import { AdminService } from './admin.service.js';

@Injectable()
export class AdminOpsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly adminService: AdminService,
  ) {}

  async listOrders(query: {
    status?: string;
    paymentStatus?: string;
    fulfillmentStatus?: string;
    supplierId?: string;
    range?: string;
    search?: string;
  }) {
    const allOrders = await this.database.db
      .select()
      .from(orders)
      .orderBy(desc(orders.createdAt));

    const orderIds = allOrders.map((o) => o.id);
    const items =
      orderIds.length > 0
        ? await this.database.db
            .select()
            .from(orderItems)
            .where(inArray(orderItems.orderId, orderIds))
        : [];

    const itemsMap = new Map<string, Array<typeof orderItems.$inferSelect>>();
    for (const item of items) {
      const list = itemsMap.get(item.orderId) ?? [];
      list.push(item);
      itemsMap.set(item.orderId, list);
    }

    let hydrated = allOrders.map((o) => ({
      ...o,
      fulfillmentStatus:
        o.fulfillmentStatus === 'processing' || o.fulfillmentStatus === 'awaiting_payment'
          ? 'unfulfilled'
          : o.fulfillmentStatus,
      customerName:
        o.customerName ||
        (o.shippingAddress as { fullName?: string; recipientName?: string })?.recipientName ||
        (o.shippingAddress as { fullName?: string })?.fullName ||
        'Customer',
      items: (itemsMap.get(o.id) ?? []).map((i) => ({
        ...i,
        id: String(i.id),
        productTitle: i.title,
        variantLabel: i.variantName,
        sellingPricePaise: i.unitPricePaise,
      })),
    }));

    const allHydrated = hydrated;
    if (query.status && query.status !== 'all') {
      hydrated = hydrated.filter(
        (o) => o.fulfillmentStatus === query.status || o.paymentStatus === query.status,
      );
    }
    if (query.paymentStatus && query.paymentStatus !== 'all') {
      hydrated = hydrated.filter((o) => o.paymentStatus === query.paymentStatus);
    }
    if (query.fulfillmentStatus && query.fulfillmentStatus !== 'all') {
      hydrated = hydrated.filter((o) => o.fulfillmentStatus === query.fulfillmentStatus);
    }
    if (query.supplierId && query.supplierId !== 'all') {
      hydrated = hydrated.filter((o) => o.supplierId === query.supplierId);
    }
    if (query.range && query.range !== 'all') {
      const days = query.range === '7d' ? 7 : query.range === '90d' ? 90 : query.range === '1y' ? 365 : 30;
      const cutoff = new Date(Date.now() - days * 86400_000);
      hydrated = hydrated.filter((o) => o.createdAt >= cutoff);
    }
    if (query.search?.trim()) {
      const term = query.search.trim().toLowerCase();
      hydrated = hydrated.filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(term) ||
          (o.customerEmail || '').toLowerCase().includes(term) ||
          o.customerName.toLowerCase().includes(term),
      );
    }

    return {
      orders: hydrated,
      total: hydrated.length,
      summary: {
        all: allHydrated.length,
        unfulfilled: allHydrated.filter((o) => o.fulfillmentStatus === 'unfulfilled').length,
        sent_to_supplier: allHydrated.filter((o) => o.fulfillmentStatus === 'sent_to_supplier').length,
        shipped: allHydrated.filter((o) => o.fulfillmentStatus === 'shipped').length,
        delivered: allHydrated.filter((o) => o.fulfillmentStatus === 'delivered').length,
        rto_returned: allHydrated.filter((o) => o.fulfillmentStatus === 'rto_returned').length,
        pendingPayment: allHydrated.filter((o) => o.paymentStatus === 'pending').length,
      },
    };
  }

  async getOrderById(id: string) {
    const { orders: all } = await this.listOrders({});
    const found = all.find((o) => o.id === id);
    if (!found) throw new NotFoundException('Order not found');
    return found;
  }

  async createManualOrder(input: Record<string, unknown>) {
    const orderId = `ord_${crypto.randomUUID().slice(0, 12)}`;
    const orderNumber = `SV-${Math.floor(100000 + Math.random() * 900000)}`;
    const subtotalPaise = Number(input.subtotalPaise ?? 100000);
    const shippingPaise = Number(input.shippingPaise ?? 0);
    const totalPaise = Number(input.totalPaise ?? subtotalPaise + shippingPaise);

    const [created] = await this.database.db
      .insert(orders)
      .values({
        id: orderId,
        orderNumber,
        userId: typeof input.customerId === 'string' ? input.customerId : null,
        customerName: asString(input.customerName, 'Manual Customer'),
        customerEmail: typeof input.customerEmail === 'string' ? input.customerEmail : null,
        shippingAddress: (input.shippingAddress as Record<string, unknown>) ?? {
          recipientName: asString(input.customerName, 'Manual Customer'),
          phone: '9999999999',
          line1: 'Manual Order',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
          country: 'India',
        },
        paymentMethod: 'upi',
        paymentStatus: asString(input.paymentStatus, 'paid'),
        fulfillmentStatus: asString(input.fulfillmentStatus, 'unfulfilled'),
        razorpayOrderId: `order_manual_${crypto.randomUUID().slice(0, 10)}`,
        subtotalPaise,
        shippingPaise,
        totalPaise,
      })
      .returning();

    return { ...created, items: [] };
  }

  async updateOrderFulfillment(orderId: string, patch: Record<string, unknown>) {
    const [existing] = await this.database.db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!existing) throw new NotFoundException('Order not found');

    const nextStatus = asString(patch.fulfillmentStatus, existing.fulfillmentStatus);
    if (
      existing.paymentStatus !== 'paid' &&
      ['sent_to_supplier', 'shipped', 'delivered'].includes(nextStatus)
    ) {
      throw new BadRequestException('Cannot fulfill an unpaid order');
    }

    const timeline = [
      ...(existing.timeline || []),
      {
        id: `tl_${crypto.randomUUID().slice(0, 8)}`,
        status: nextStatus,
        note: asString(patch.note, `Updated status to ${nextStatus}`),
        actorName: 'Admin',
        createdAt: new Date().toISOString(),
      },
    ];

    await this.database.db
      .update(orders)
      .set({
        fulfillmentStatus: nextStatus,
        supplierId: typeof patch.supplierId === 'string' ? patch.supplierId : existing.supplierId,
        supplierName:
          typeof patch.supplierName === 'string' ? patch.supplierName : existing.supplierName,
        supplierReference:
          typeof patch.supplierReference === 'string'
            ? patch.supplierReference
            : typeof patch.supplierOrderId === 'string'
              ? patch.supplierOrderId
              : existing.supplierReference,
        trackingNumber:
          typeof patch.trackingNumber === 'string' ? patch.trackingNumber : existing.trackingNumber,
        trackingUrl:
          typeof patch.trackingUrl === 'string' ? patch.trackingUrl : existing.trackingUrl,
        carrierName:
          typeof patch.carrierName === 'string'
            ? patch.carrierName
            : typeof patch.courierName === 'string'
              ? patch.courierName
              : existing.carrierName,
        timeline,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId));

    return this.getOrderById(orderId);
  }

  async reconcileOrder(orderId: string, _body?: { razorpayPaymentId?: string; eventId?: string }) {
    const [existing] = await this.database.db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!existing) throw new NotFoundException('Order not found');

    if (existing.paymentStatus === 'paid') {
      return this.getOrderById(orderId);
    }

    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret || keyId.includes('YOUR_')) {
      throw new BadRequestException('Razorpay credentials are not configured for reconciliation');
    }
    if (!existing.razorpayOrderId || !existing.razorpayOrderId.startsWith('order_')) {
      throw new BadRequestException('Order does not have a valid Razorpay order ID');
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const resp = await fetch(
      `https://api.razorpay.com/v1/orders/${encodeURIComponent(existing.razorpayOrderId)}/payments`,
      {
        headers: { Authorization: `Basic ${auth}` },
      },
    );
    if (!resp.ok) {
      throw new BadRequestException('Unable to fetch Razorpay payment status');
    }
    const data = (await resp.json()) as {
      items?: Array<{
        id?: string;
        status?: string;
        amount?: number;
        currency?: string;
        error_description?: string | null;
      }>;
    };
    const paymentList = data.items ?? [];
    const captured = paymentList.find(
      (p) =>
        p.status === 'captured' &&
        Number(p.amount) === existing.totalPaise &&
        (!p.currency || p.currency.toUpperCase() === 'INR') &&
        Boolean(p.id),
    );

    if (!captured || !captured.id) {
      const failed = paymentList.find((p) => p.status === 'failed');
      if (failed && existing.paymentStatus !== 'failed') {
        await this.database.db
          .update(orders)
          .set({
            paymentStatus: 'failed',
            razorpayPaymentId: failed.id ?? existing.razorpayPaymentId,
            timeline: [
              ...(existing.timeline ?? []),
              {
                id: `tl_${crypto.randomUUID().slice(0, 8)}`,
                status: 'payment_failed',
                note: failed.error_description || 'Razorpay reported payment failure',
                actorName: 'Razorpay Reconciliation',
                createdAt: new Date().toISOString(),
              },
            ],
            updatedAt: new Date(),
          })
          .where(eq(orders.id, orderId));
      }
      throw new BadRequestException('No captured Razorpay payment found for this order');
    }

    await this.database.db
      .update(orders)
      .set({
        paymentStatus: 'paid',
        fulfillmentStatus:
          existing.fulfillmentStatus === 'awaiting_payment'
            ? 'processing'
            : existing.fulfillmentStatus,
        razorpayPaymentId: captured.id,
        timeline: [
          ...(existing.timeline ?? []),
          {
            id: `tl_${crypto.randomUUID().slice(0, 8)}`,
            status: 'paid',
            note: `Reconciled captured Razorpay payment (${captured.id})`,
            actorName: 'Razorpay Reconciliation',
            createdAt: new Date().toISOString(),
          },
        ],
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId));

    return this.getOrderById(orderId);
  }

  async listCustomers(query?: {
    segment?: string;
    status?: string;
    tier?: string;
    joinedRange?: string;
    search?: string;
  }) {
    const [customerRows, orderRows] = await Promise.all([
      this.database.db.select().from(users).where(eq(users.role, 'customer')),
      this.database.db.select().from(orders),
    ]);

    const customers = customerRows.map((c) => {
      const custOrders = orderRows.filter((o) => o.userId === c.id || o.customerEmail === c.email);
      const paidOrders = custOrders.filter((o) => o.paymentStatus === 'paid');
      return {
        id: c.id,
        name: c.name,
        email: c.email,
        phone: c.phone || '',
        role: c.role,
        status: c.status,
        tier: c.tier,
        ordersCount: custOrders.length,
        totalOrders: custOrders.length,
        totalSpentPaise: paidOrders.reduce((sum, o) => sum + o.totalPaise, 0),
        lastOrderAt: custOrders[0]?.createdAt.toISOString() ?? null,
        lastOrderDate: custOrders[0]?.createdAt.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      };
    });
    const cutoff = new Date(Date.now() - 30 * 86400_000);
    let filtered = customers;
    if (query?.segment && query.segment !== 'all') {
      if (query.segment === 'active') {
        filtered = filtered.filter((c) => c.status === 'active');
      } else if (query.segment === 'inactive') {
        filtered = filtered.filter((c) => c.status === 'inactive' || c.status === 'blocked');
      } else if (query.segment === 'blocked') {
        filtered = filtered.filter((c) => c.status === 'blocked');
      } else if (query.segment === 'repeat') {
        filtered = filtered.filter((c) => c.ordersCount > 1);
      } else if (query.segment === 'new') {
        filtered = filtered.filter((c) => new Date(c.createdAt) >= cutoff);
      }
    }
    if (query?.status && query.status !== 'all') {
      filtered = filtered.filter((c) => c.status === query.status);
    }
    if (query?.tier && query.tier !== 'all') {
      filtered = filtered.filter((c) => c.tier.toLowerCase() === query.tier!.toLowerCase());
    }
    if (query?.joinedRange && query.joinedRange !== 'all') {
      const days = query.joinedRange === '7d' ? 7 : query.joinedRange === '90d' ? 90 : 30;
      const rangeCutoff = new Date(Date.now() - days * 86400_000);
      filtered = filtered.filter((c) => new Date(c.createdAt) >= rangeCutoff);
    }
    if (query?.search?.trim()) {
      const term = query.search.trim().toLowerCase();
      filtered = filtered.filter(
        (c) =>
          c.name.toLowerCase().includes(term) ||
          c.email.toLowerCase().includes(term) ||
          (c.phone || '').toLowerCase().includes(term),
      );
    }
    return {
      customers: filtered,
      summary: {
        total: customers.length,
        active: customers.filter((c) => c.status === 'active').length,
        inactive: customers.filter((c) => c.status === 'inactive').length,
        blocked: customers.filter((c) => c.status === 'blocked').length,
        repeat: customers.filter((c) => c.ordersCount > 1).length,
        newCustomers: customers.filter((c) => new Date(c.createdAt) >= cutoff).length,
      },
    };
  }

  async getCustomerDetail(id: string) {
    const { customers } = await this.listCustomers();
    const customer = customers.find((c) => c.id === id);
    if (!customer) throw new NotFoundException('Customer not found');
    const { orders: allOrders } = await this.listOrders({});
    return {
      customer,
      orders: allOrders.filter((o) => o.userId === id || o.customerEmail === customer.email),
    };
  }

  async createCustomer(input: { name?: string; email?: string; phone?: string }) {
    const name = input.name?.trim() ?? '';
    const email = input.email?.trim().toLowerCase() ?? '';
    if (!name || !email) throw new BadRequestException('name and email are required');

    const [existing] = await this.database.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (existing) throw new ConflictException('Email already exists');

    const [created] = await this.database.db
      .insert(users)
      .values({
        id: `usr_${crypto.randomUUID().slice(0, 12)}`,
        name,
        email,
        phone: input.phone?.trim() ?? '',
        passwordHash: '',
        role: 'customer',
      })
      .returning();
    return created;
  }

  async updateCustomer(id: string, patch: Record<string, unknown>) {
    const [existing] = await this.database.db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Customer not found');

    const [updated] = await this.database.db
      .update(users)
      .set({
        name: typeof patch.name === 'string' ? patch.name : existing.name,
        phone: typeof patch.phone === 'string' ? patch.phone : existing.phone,
        status: typeof patch.status === 'string' ? patch.status : existing.status,
        tier: typeof patch.tier === 'string' ? patch.tier : existing.tier,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning();
    return updated;
  }

  async deleteCustomer(id: string) {
    const [existing] = await this.database.db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Customer not found');
    if (existing.role !== 'customer') {
      throw new BadRequestException('Cannot delete an administrator account via customer endpoint');
    }
    await this.database.db.delete(users).where(eq(users.id, id));
    return { ok: true };
  }

  async listSuppliers(query?: {
    segment?: string;
    status?: string;
    tier?: string;
    minRating?: string;
    search?: string;
  }) {
    const [supplierRows, dispatches, { orders: allOrders }] = await Promise.all([
      this.database.db.select().from(suppliers).orderBy(desc(suppliers.createdAt)),
      this.database.db.select().from(supplierDispatches).orderBy(desc(supplierDispatches.dispatchedAt)),
      this.listOrders({}),
    ]);

    const enriched = supplierRows.map((s) => {
      const supDispatches = dispatches.filter((d) => d.supplierId === s.id);
      return {
        ...s,
        categoryName: s.category || 'General',
        linkedVariantsCount: 0,
        linkedVariants: [],
        linkedOrdersCount: supDispatches.length,
        dispatches: supDispatches.map((d) => ({
          ...d,
          dispatchedAt: d.dispatchedAt.toISOString(),
        })),
        createdAt: s.createdAt.toISOString(),
      };
    });

    const avgRating =
      enriched.length > 0
        ? Number((enriched.reduce((sum, s) => sum + (s.rating || 4.5), 0) / enriched.length).toFixed(1))
        : 0;

    let filtered = enriched;
    if (query?.segment && query.segment !== 'all') {
      if (query.segment === 'active') filtered = filtered.filter((s) => s.isActive);
      else if (query.segment === 'inactive') filtered = filtered.filter((s) => !s.isActive);
      else if (query.segment === 'preferred') filtered = filtered.filter((s) => s.tier === 'Preferred');
      else if (query.segment === 'new') filtered = filtered.filter((s) => s.tier === 'New');
    }
    if (query?.status && query.status !== 'all') {
      const wantActive = query.status === 'active';
      filtered = filtered.filter((s) => s.isActive === wantActive);
    }
    if (query?.tier && query.tier !== 'all') {
      filtered = filtered.filter((s) => s.tier === query.tier);
    }
    if (query?.minRating && Number(query.minRating) > 0) {
      const min = Number(query.minRating);
      filtered = filtered.filter((s) => (s.rating || 0) >= min);
    }
    if (query?.search?.trim()) {
      const q = query.search.trim().toLowerCase();
      filtered = filtered.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          (s.contactName || '').toLowerCase().includes(q) ||
          (s.email || '').toLowerCase().includes(q) ||
          (s.city || '').toLowerCase().includes(q) ||
          s.categoryName.toLowerCase().includes(q),
      );
    }

    return {
      suppliers: filtered,
      summary: {
        total: enriched.length,
        active: enriched.filter((s) => s.isActive).length,
        inactive: enriched.filter((s) => !s.isActive).length,
        preferred: enriched.filter((s) => s.tier === 'Preferred').length,
        newCount: enriched.filter((s) => s.tier === 'New').length,
        totalListings: enriched.reduce((sum, s) => sum + s.linkedVariantsCount, 0),
        avgRating,
      },
      eligibleOrders: allOrders.filter(
        (o) => o.paymentStatus === 'paid' && o.fulfillmentStatus === 'unfulfilled',
      ),
      dispatchHistory: dispatches.map((d) => ({
        ...d,
        dispatchedAt: d.dispatchedAt.toISOString(),
      })),
    };
  }

  async createSupplier(input: Record<string, unknown>) {
    const [created] = await this.database.db
      .insert(suppliers)
      .values({
        id: `sup_${crypto.randomUUID().slice(0, 8)}`,
        name: asString(input.name, 'Supplier'),
        contactName: asString(input.contactName),
        email: asString(input.email, 'supplier@example.com'),
        phone: asString(input.phone, '+91 98000 00000'),
        city: asString(input.city, 'Mumbai'),
        category: asString(input.categoryName ?? input.category, 'General'),
        dispatchMode: asString(input.dispatchMode, 'manual'),
        tier: asString(input.tier, 'Standard'),
        commissionPct: Number(input.commissionPct ?? 10),
        leadTimeDays: Number(input.leadTimeDays ?? 3),
        isActive: input.isActive !== false,
      })
      .returning();
    return created;
  }

  async updateSupplier(id: string, patch: Record<string, unknown>) {
    const [existing] = await this.database.db
      .select()
      .from(suppliers)
      .where(eq(suppliers.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Supplier not found');
    const [updated] = await this.database.db
      .update(suppliers)
      .set({
        name: typeof patch.name === 'string' ? patch.name : existing.name,
        contactName: typeof patch.contactName === 'string' ? patch.contactName : existing.contactName,
        email: typeof patch.email === 'string' ? patch.email : existing.email,
        phone: typeof patch.phone === 'string' ? patch.phone : existing.phone,
        city: typeof patch.city === 'string' ? patch.city : existing.city,
        isActive: typeof patch.isActive === 'boolean' ? patch.isActive : existing.isActive,
        status: typeof patch.isActive === 'boolean' ? (patch.isActive ? 'active' : 'inactive') : existing.status,
      })
      .where(eq(suppliers.id, id))
      .returning();
    return updated;
  }

  async dispatchToSupplier(input: {
    orderId: string;
    supplierId: string;
    channel?: string;
    notes?: string;
  }) {
    const [order, [sup]] = await Promise.all([
      this.getOrderById(input.orderId),
      this.database.db.select().from(suppliers).where(eq(suppliers.id, input.supplierId)).limit(1),
    ]);
    if (!sup) throw new NotFoundException('Supplier not found');
    if (order.paymentStatus !== 'paid') {
      throw new BadRequestException('Cannot dispatch an unpaid order');
    }

    const [dispatch] = await this.database.db
      .insert(supplierDispatches)
      .values({
        id: `disp_${crypto.randomUUID().slice(0, 8)}`,
        orderId: order.id,
        orderNumber: order.orderNumber,
        supplierId: sup.id,
        supplierName: sup.name,
        supplierOrderId: `SUP-${Math.floor(10000 + Math.random() * 90000)}`,
        channel: input.channel ?? sup.dispatchMode,
        poNumber: `PO-${Math.floor(10000 + Math.random() * 90000)}`,
        itemCount: order.items.length || 1,
        notes: input.notes,
      })
      .returning();

    await this.updateOrderFulfillment(order.id, {
      fulfillmentStatus: 'sent_to_supplier',
      supplierId: sup.id,
      supplierName: sup.name,
      supplierReference: dispatch.supplierOrderId,
    });

    return dispatch;
  }

  async listReturns(query?: {
    status?: string;
    requestType?: string;
    range?: string;
    search?: string;
  }) {
    const [rows, settings] = await Promise.all([
      this.database.db.select().from(returns).orderBy(desc(returns.createdAt)),
      this.adminService.getSettings(),
    ]);
    const mappedReturns = rows.map((r) => ({
      ...r,
      requestNumber: r.requestNumber || r.id.toUpperCase(),
      amountPaise: r.refundAmountPaise,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));

    let filtered = mappedReturns;
    if (query?.status && query.status !== 'all') {
      filtered = filtered.filter((r) => r.status === query.status);
    }
    if (query?.requestType && query.requestType !== 'all') {
      filtered = filtered.filter((r) => r.requestType === query.requestType);
    }
    if (query?.range && query.range !== 'all') {
      const days = query.range === '7d' ? 7 : query.range === '90d' ? 90 : 30;
      const cutoff = new Date(Date.now() - days * 86400_000);
      filtered = filtered.filter((r) => new Date(r.createdAt) >= cutoff);
    }
    if (query?.search?.trim()) {
      const q = query.search.trim().toLowerCase();
      filtered = filtered.filter(
        (r) =>
          r.requestNumber.toLowerCase().includes(q) ||
          r.orderNumber.toLowerCase().includes(q) ||
          r.customerName.toLowerCase().includes(q) ||
          (r.productTitle || '').toLowerCase().includes(q) ||
          r.reason.toLowerCase().includes(q),
      );
    }

    return {
      returns: filtered,
      summary: {
        total: mappedReturns.length,
        requested: mappedReturns.filter((r) => r.status === 'requested').length,
        requestedCount: mappedReturns.filter((r) => r.status === 'requested').length,
        approved: mappedReturns.filter((r) => r.status === 'approved').length,
        approvedCount: mappedReturns.filter((r) => r.status === 'approved').length,
        in_transit: mappedReturns.filter((r) => r.status === 'in_transit').length,
        inTransitCount: mappedReturns.filter((r) => r.status === 'in_transit').length,
        refunded: mappedReturns.filter((r) => r.status === 'refunded').length,
        refundedCount: mappedReturns.filter((r) => r.status === 'refunded').length,
        rejected: mappedReturns.filter((r) => r.status === 'rejected').length,
        rejectedCount: mappedReturns.filter((r) => r.status === 'rejected').length,
        totalRefundPaise: mappedReturns
          .filter((r) => r.status === 'refunded')
          .reduce((s, r) => s + r.amountPaise, 0),
        totalRefundAmountPaise: mappedReturns
          .filter((r) => r.status === 'refunded')
          .reduce((s, r) => s + r.amountPaise, 0),
      },
      policy: settings.returnPolicy,
    };
  }

  async createReturn(input: Record<string, unknown>) {
    const [created] = await this.database.db
      .insert(returns)
      .values({
        id: `ret_${crypto.randomUUID().slice(0, 8)}`,
        requestNumber: `RET-${Math.floor(1000 + Math.random() * 9000)}`,
        orderId: asString(input.orderId),
        orderNumber: asString(input.orderNumber),
        customerId: typeof input.customerId === 'string' ? input.customerId : null,
        customerName: asString(input.customerName, 'Customer'),
        customerPhone: typeof input.customerPhone === 'string' ? input.customerPhone : '',
        productId: typeof input.productId === 'string' ? input.productId : null,
        productTitle: typeof input.productTitle === 'string' ? input.productTitle : 'Product',
        reason: asString(input.reason, 'Defective item'),
        requestType: asString(input.requestType, 'return'),
        status: asString(input.status, 'requested'),
        refundAmountPaise: Number(input.amountPaise ?? input.refundAmountPaise ?? 0),
        notes: typeof input.notes === 'string' ? input.notes : null,
      })
      .returning();
    return created;
  }

  async updateReturn(id: string, patch: Record<string, unknown>) {
    const [existing] = await this.database.db
      .select()
      .from(returns)
      .where(eq(returns.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Return request not found');
    const [updated] = await this.database.db
      .update(returns)
      .set({
        status: typeof patch.status === 'string' ? patch.status : existing.status,
        notes: typeof patch.notes === 'string' ? patch.notes : existing.notes,
        refundAmountPaise:
          typeof patch.amountPaise === 'number'
            ? patch.amountPaise
            : existing.refundAmountPaise,
        updatedAt: new Date(),
      })
      .where(eq(returns.id, id))
      .returning();
    return updated;
  }

  async deleteReturn(id: string) {
    await this.database.db.delete(returns).where(eq(returns.id, id));
    return { ok: true };
  }

  async getShipping() {
    const [zones, couriers, { orders: allOrders }] = await Promise.all([
      this.database.db.select().from(shippingZones),
      this.database.db.select().from(courierPartners),
      this.listOrders({}),
    ]);
    return {
      zones,
      couriers,
      dispatchOrders: allOrders.filter(
        (o) => o.paymentStatus === 'paid' && o.fulfillmentStatus !== 'delivered',
      ),
    };
  }

  async createShippingZone(input: Record<string, unknown>) {
    const [created] = await this.database.db
      .insert(shippingZones)
      .values({
        id: `zone_${crypto.randomUUID().slice(0, 8)}`,
        name: asString(input.name, 'Zone'),
        zoneType: asString(input.zoneType, 'domestic'),
        regions: Array.isArray(input.regions) ? (input.regions as string[]) : [],
        pincodePrefixes: Array.isArray(input.pincodePrefixes)
          ? (input.pincodePrefixes as string[])
          : [],
        rateType: asString(input.rateType, 'flat'),
        flatRatePaise: Number(input.flatRatePaise ?? 7900),
        perKgRatePaise: Number(input.perKgRatePaise ?? 4000),
        freeShippingThresholdPaise:
          typeof input.freeShippingThresholdPaise === 'number'
            ? input.freeShippingThresholdPaise
            : null,
        estimatedDays: asString(input.estimatedDays, '3-5 business days'),
        isActive: input.isActive !== false,
      })
      .returning();
    return created;
  }

  async updateShippingZone(id: string, patch: Record<string, unknown>) {
    const [existing] = await this.database.db
      .select()
      .from(shippingZones)
      .where(eq(shippingZones.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Shipping zone not found');
    const [updated] = await this.database.db
      .update(shippingZones)
      .set({
        name: typeof patch.name === 'string' ? patch.name : existing.name,
        flatRatePaise:
          typeof patch.flatRatePaise === 'number' ? patch.flatRatePaise : existing.flatRatePaise,
        estimatedDays:
          typeof patch.estimatedDays === 'string' ? patch.estimatedDays : existing.estimatedDays,
        isActive: typeof patch.isActive === 'boolean' ? patch.isActive : existing.isActive,
        updatedAt: new Date(),
      })
      .where(eq(shippingZones.id, id))
      .returning();
    return updated;
  }

  async deleteShippingZone(id: string) {
    await this.database.db.delete(shippingZones).where(eq(shippingZones.id, id));
    return { ok: true };
  }

  async updateCourier(id: string, patch: Record<string, unknown>) {
    const [existing] = await this.database.db
      .select()
      .from(courierPartners)
      .where(eq(courierPartners.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Courier partner not found');
    const [updated] = await this.database.db
      .update(courierPartners)
      .set({
        isActive: typeof patch.isActive === 'boolean' ? patch.isActive : existing.isActive,
        isDefault: typeof patch.isDefault === 'boolean' ? patch.isDefault : existing.isDefault,
        updatedAt: new Date(),
      })
      .where(eq(courierPartners.id, id))
      .returning();
    return updated;
  }

  async assignAwb(orderIds: string[], courierId?: string) {
    const [courier] = courierId
      ? await this.database.db
          .select()
          .from(courierPartners)
          .where(eq(courierPartners.id, courierId))
          .limit(1)
      : [];
    for (const orderId of orderIds) {
      await this.database.db
        .update(orders)
        .set({
          trackingNumber: `AWB${Math.floor(10000000 + Math.random() * 90000000)}`,
          carrierName: courier?.displayName ?? 'Delhivery',
          fulfillmentStatus: 'shipped',
          updatedAt: new Date(),
        })
        .where(eq(orders.id, orderId));
    }
    return { updatedCount: orderIds.length };
  }

  async listAbandonedCarts(query?: { status?: string; range?: string; search?: string }) {
    const carts = await this.database.db
      .select()
      .from(abandonedCarts)
      .orderBy(desc(abandonedCarts.lastActivityAt));
    const abandonedOnly = carts.filter((c) => c.status === 'abandoned');
    const reminderSent = carts.filter((c) => c.status === 'reminder_sent');
    const recovered = carts.filter((c) => c.status === 'recovered');
    const active = carts.filter((c) => c.status === 'active');
    const expired = carts.filter((c) => c.status === 'expired');
    const abandonedValuePaise = [...abandonedOnly, ...reminderSent].reduce(
      (s, c) => s + c.totalPaise,
      0,
    );
    const recoveryRevenuePaise = recovered.reduce(
      (s, c) => s + (c.recoveredAmountPaise ?? c.totalPaise),
      0,
    );
    const totalPool = abandonedOnly.length + reminderSent.length + recovered.length;

    let filtered = carts;
    if (query?.status && query.status !== 'all') {
      filtered = filtered.filter((c) => c.status === query.status);
    }
    if (query?.range && query.range !== 'all') {
      const days = query.range === '7d' ? 7 : query.range === '90d' ? 90 : 30;
      const cutoff = new Date(Date.now() - days * 86400_000);
      filtered = filtered.filter((c) => new Date(c.lastActivityAt) >= cutoff);
    }
    if (query?.search?.trim()) {
      const q = query.search.trim().toLowerCase();
      filtered = filtered.filter(
        (c) =>
          (c.customerName || '').toLowerCase().includes(q) ||
          (c.customerEmail || '').toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q),
      );
    }

    return {
      carts: filtered,
      summary: {
        totalAbandoned: abandonedOnly.length + reminderSent.length,
        abandonedValuePaise,
        recoveredCount: recovered.length,
        recoveryRevenuePaise,
        recoveryRatePct: totalPool > 0 ? Math.round((recovered.length / totalPool) * 100) : 0,
        abandonedDeltaPct: 0,
        recoveredDeltaPct: 0,
        activeCount: active.length,
        abandonedOnlyCount: abandonedOnly.length,
        reminderSentCount: reminderSent.length,
        expiredCount: expired.length,
      },
    };
  }

  async getAbandonedCartById(id: string) {
    const [cart] = await this.database.db
      .select()
      .from(abandonedCarts)
      .where(eq(abandonedCarts.id, id))
      .limit(1);
    if (!cart) throw new NotFoundException('Abandoned cart not found');
    return cart;
  }

  async remindAbandonedCart(id: string) {
    const cart = await this.getAbandonedCartById(id);
    const resendKey = process.env.RESEND_API_KEY?.trim();
    const fromEmail = process.env.STORE_FROM_EMAIL?.trim() || 'onboarding@resend.dev';
    const emailConfigured = Boolean(resendKey);
    let deliveryStatus: 'sent' | 'failed' | 'not_configured' = 'not_configured';

    if (resendKey && cart.customerEmail) {
      try {
        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [cart.customerEmail],
            subject: 'You left items in your ShopVerse cart',
            html: `<p>Hi ${cart.customerName || 'there'},</p><p>Complete your ShopVerse checkout anytime using your saved cart.</p>`,
          }),
        });
        deliveryStatus = resp.ok ? 'sent' : 'failed';
      } catch {
        deliveryStatus = 'failed';
      }
    }

    const reminder = {
      id: `rem_${crypto.randomUUID().slice(0, 8)}`,
      cartId: cart.id,
      reminderNumber: (cart.reminders?.length ?? 0) + 1,
      channel: 'email',
      recipientEmail: cart.customerEmail,
      deliveryStatus,
      reminderType: 'manual',
      sentBy: 'Admin',
      sentAt: new Date().toISOString(),
    };
    const nextReminders = [...(cart.reminders || []), reminder];
    const [updated] = await this.database.db
      .update(abandonedCarts)
      .set({
        status: deliveryStatus === 'sent' ? 'reminder_sent' : cart.status,
        reminders: nextReminders,
      })
      .where(eq(abandonedCarts.id, id))
      .returning();
    return { cart: updated, reminder, deliveryStatus, emailConfigured };
  }

  async calculateShipping(body: { orderTotalPaise?: number; weightKg?: number; pincode?: string }) {
    const total = Number(body.orderTotalPaise ?? 0);
    const weightKg = Math.max(0.5, Number(body.weightKg ?? 1));
    const pincode = body.pincode?.trim() || '';
    const zones = await this.database.db.select().from(shippingZones);
    const activeZones = zones.filter((z) => z.isActive);
    const matchedZone =
      (pincode
        ? activeZones.find((z) =>
            (z.pincodePrefixes || []).some((prefix) => pincode.startsWith(prefix)),
          )
        : undefined) ?? activeZones[0];

    if (!matchedZone) {
      return {
        serviceable: false,
        zone: null,
        shippingPaise: 0,
        freeShippingApplied: false,
        estimatedDays: 'Unavailable',
        reason: 'No active shipping zones configured',
      };
    }

    const freeShippingApplied =
      matchedZone.freeShippingThresholdPaise !== null &&
      total >= matchedZone.freeShippingThresholdPaise;
    const rawCharge =
      matchedZone.rateType === 'weight'
        ? Math.round(matchedZone.perKgRatePaise * weightKg)
        : matchedZone.flatRatePaise;
    const shippingPaise = freeShippingApplied ? 0 : rawCharge;

    return {
      serviceable: true,
      zone: matchedZone.name,
      shippingPaise,
      freeShippingApplied,
      estimatedDays: matchedZone.estimatedDays,
      reason: freeShippingApplied
        ? `Free shipping unlocked above ₹${Math.round((matchedZone.freeShippingThresholdPaise ?? 0) / 100)}`
        : `${matchedZone.name} (${matchedZone.rateType} rate)`,
    };
  }
}
