import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { desc, eq, inArray } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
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

  async listOrders(query: { status?: string; search?: string }) {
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
        customerName: String(input.customerName ?? 'Manual Customer'),
        customerEmail: typeof input.customerEmail === 'string' ? input.customerEmail : null,
        shippingAddress: (input.shippingAddress as Record<string, unknown>) ?? {
          recipientName: String(input.customerName ?? 'Manual Customer'),
          phone: '9999999999',
          line1: 'Manual Order',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
          country: 'India',
        },
        paymentMethod: 'upi',
        paymentStatus: String(input.paymentStatus ?? 'paid'),
        fulfillmentStatus: String(input.fulfillmentStatus ?? 'unfulfilled'),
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

    const nextStatus = String(patch.fulfillmentStatus ?? existing.fulfillmentStatus);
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
        note: String(patch.note ?? `Updated status to ${nextStatus}`),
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

  async reconcileOrder(orderId: string) {
    const [existing] = await this.database.db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!existing) throw new NotFoundException('Order not found');

    await this.database.db
      .update(orders)
      .set({
        paymentStatus: 'paid',
        fulfillmentStatus:
          existing.fulfillmentStatus === 'awaiting_payment'
            ? 'unfulfilled'
            : existing.fulfillmentStatus,
        razorpayPaymentId:
          existing.razorpayPaymentId ?? `pay_reconciled_${crypto.randomUUID().slice(0, 8)}`,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, orderId));

    return this.getOrderById(orderId);
  }

  async listCustomers() {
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
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      };
    });
    const cutoff = new Date(Date.now() - 30 * 86400_000);
    return {
      customers,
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
    await this.database.db.delete(users).where(eq(users.id, id));
    return { ok: true };
  }

  async listSuppliers() {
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

    return {
      suppliers: enriched,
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
        name: String(input.name ?? 'Supplier'),
        contactName: String(input.contactName ?? ''),
        email: String(input.email ?? 'supplier@example.com'),
        phone: String(input.phone ?? '+91 98000 00000'),
        city: String(input.city ?? 'Mumbai'),
        category: String(input.categoryName ?? input.category ?? 'General'),
        dispatchMode: String(input.dispatchMode ?? 'manual'),
        tier: String(input.tier ?? 'Standard'),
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

  async listReturns() {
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
    return {
      returns: mappedReturns,
      summary: {
        total: mappedReturns.length,
        requested: mappedReturns.filter((r) => r.status === 'requested').length,
        approved: mappedReturns.filter((r) => r.status === 'approved').length,
        in_transit: mappedReturns.filter((r) => r.status === 'in_transit').length,
        refunded: mappedReturns.filter((r) => r.status === 'refunded').length,
        rejected: mappedReturns.filter((r) => r.status === 'rejected').length,
        totalRefundPaise: mappedReturns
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
        orderId: String(input.orderId ?? ''),
        orderNumber: String(input.orderNumber ?? ''),
        customerId: typeof input.customerId === 'string' ? input.customerId : null,
        customerName: String(input.customerName ?? 'Customer'),
        customerPhone: typeof input.customerPhone === 'string' ? input.customerPhone : '',
        productId: typeof input.productId === 'string' ? input.productId : null,
        productTitle: typeof input.productTitle === 'string' ? input.productTitle : 'Product',
        reason: String(input.reason ?? 'Defective item'),
        requestType: String(input.requestType ?? 'return'),
        status: String(input.status ?? 'requested'),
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
        name: String(input.name ?? 'Zone'),
        zoneType: String(input.zoneType ?? 'domestic'),
        regions: Array.isArray(input.regions) ? (input.regions as string[]) : [],
        pincodePrefixes: Array.isArray(input.pincodePrefixes)
          ? (input.pincodePrefixes as string[])
          : [],
        rateType: String(input.rateType ?? 'flat'),
        flatRatePaise: Number(input.flatRatePaise ?? 7900),
        perKgRatePaise: Number(input.perKgRatePaise ?? 4000),
        freeShippingThresholdPaise:
          typeof input.freeShippingThresholdPaise === 'number'
            ? input.freeShippingThresholdPaise
            : null,
        estimatedDays: String(input.estimatedDays ?? '3-5 business days'),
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

  async listAbandonedCarts() {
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
    return {
      carts,
      summary: {
        totalAbandoned: abandonedOnly.length + reminderSent.length,
        abandonedValuePaise,
        recoveredCount: recovered.length,
        recoveryRevenuePaise,
        recoveryRatePct: totalPool > 0 ? Math.round((recovered.length / totalPool) * 100) : 0,
        abandonedDeltaPct: -4.2,
        recoveredDeltaPct: 9.5,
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
    const nextReminders = [
      ...(cart.reminders || []),
      {
        id: `rem_${crypto.randomUUID().slice(0, 8)}`,
        cartId: cart.id,
        reminderNumber: (cart.reminders?.length ?? 0) + 1,
        channel: 'email',
        recipientEmail: cart.customerEmail,
        deliveryStatus: 'sent',
        reminderType: 'manual',
        sentBy: 'Admin',
        sentAt: new Date().toISOString(),
      },
    ];
    const [updated] = await this.database.db
      .update(abandonedCarts)
      .set({ status: 'reminder_sent', reminders: nextReminders })
      .where(eq(abandonedCarts.id, id))
      .returning();
    return { cart: updated, deliveryStatus: 'sent' };
  }
}
