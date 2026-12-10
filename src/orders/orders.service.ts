import crypto from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { desc, eq, inArray } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  cartItems,
  orderItems,
  orders,
  products,
  promoCodes,
  savedAddresses,
} from '../database/schema/index.js';

const FREE_SHIPPING_THRESHOLD_PAISE = 99900;
const FLAT_SHIPPING_PAISE = 7900;

@Injectable()
export class OrdersService {
  constructor(private readonly database: DatabaseService) {}

  getCheckoutConfig() {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim() || null;
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || null;
    const isConfigured = Boolean(keyId && keySecret && !keyId.includes('YOUR_'));
    return {
      razorpayKeyId: isConfigured ? keyId : 'rzp_test_preview',
      mode: isConfigured ? 'live_or_test_key' : 'preview_simulation',
      freeShippingThresholdPaise: FREE_SHIPPING_THRESHOLD_PAISE,
      flatShippingPaise: FLAT_SHIPPING_PAISE,
    };
  }

  async createOrder(
    user: { sub: string; email: string } | undefined,
    body: {
      items?: Array<{ productId: string; variantName: string; quantity: number }>;
      shippingAddress?: {
        fullName: string;
        phone: string;
        address: string;
        city: string;
        state: string;
        pincode: string;
      };
      paymentMethod?: 'upi' | 'card' | 'netbanking';
      promoCode?: string;
      customerEmail?: string;
    },
  ) {
    if (!body.items?.length || !body.shippingAddress || !body.paymentMethod) {
      throw new BadRequestException('Items, shipping address, and payment method are required');
    }

    const productIds = [...new Set(body.items.map((i) => i.productId))];
    const dbProducts = await this.database.db
      .select()
      .from(products)
      .where(inArray(products.id, productIds));
    const productMap = new Map(dbProducts.map((p) => [p.id, p]));

    const authoritativeItems = body.items.map((reqItem) => {
      const product = productMap.get(reqItem.productId);
      if (!product) {
        throw new BadRequestException(`Product ${reqItem.productId} not found`);
      }
      if (!product.inStock) {
        throw new BadRequestException(`${product.title} is currently out of stock`);
      }
      return {
        productId: product.id,
        title: product.title,
        variantName: reqItem.variantName,
        quantity: Math.max(1, Math.min(99, reqItem.quantity)),
        unitPricePaise: product.pricePaise,
      };
    });

    const subtotalPaise = authoritativeItems.reduce(
      (sum, item) => sum + item.unitPricePaise * item.quantity,
      0,
    );

    let discountPaise = 0;
    let appliedPromoCode: string | null = null;
    if (body.promoCode?.trim()) {
      const code = body.promoCode.trim().toUpperCase();
      const [promo] = await this.database.db
        .select()
        .from(promoCodes)
        .where(eq(promoCodes.code, code))
        .limit(1);
      if (promo && promo.active && subtotalPaise >= promo.minOrderPaise) {
        appliedPromoCode = promo.code;
        discountPaise =
          promo.discountType === 'percent'
            ? Math.round((subtotalPaise * promo.discountValue) / 100)
            : Math.min(subtotalPaise, promo.discountValue);
        await this.database.db
          .update(promoCodes)
          .set({
            usedCount: promo.usedCount + 1,
            discountGivenPaise: promo.discountGivenPaise + discountPaise,
            updatedAt: new Date(),
          })
          .where(eq(promoCodes.id, promo.id));
      }
    }

    const afterDiscount = Math.max(0, subtotalPaise - discountPaise);
    const shippingPaise = afterDiscount >= FREE_SHIPPING_THRESHOLD_PAISE ? 0 : FLAT_SHIPPING_PAISE;
    const totalPaise = afterDiscount + shippingPaise;

    const orderId = `ord_${crypto.randomUUID().slice(0, 12)}`;
    const orderNumber = `SV-${Math.floor(100000 + Math.random() * 900000)}`;
    const razorpayOrderId = `order_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

    if (user) {
      await this.database.db.insert(savedAddresses).values({
        id: `addr_${crypto.randomUUID().slice(0, 8)}`,
        userId: user.sub,
        ...body.shippingAddress,
      });
    }

    const [created] = await this.database.db
      .insert(orders)
      .values({
        id: orderId,
        orderNumber,
        userId: user?.sub ?? null,
        customerEmail: user?.email ?? body.customerEmail?.trim().toLowerCase() ?? null,
        shippingAddress: body.shippingAddress,
        paymentMethod: body.paymentMethod,
        paymentStatus: 'pending',
        fulfillmentStatus: 'awaiting_payment',
        razorpayOrderId,
        razorpayPaymentId: null,
        subtotalPaise,
        discountPaise,
        shippingPaise,
        totalPaise,
        appliedPromoCode,
        supplierReference: null,
        trackingNumber: null,
        carrierName: null,
      })
      .returning();

    await this.database.db.insert(orderItems).values(
      authoritativeItems.map((item) => ({
        orderId: created.id,
        ...item,
      })),
    );

    return {
      order: {
        ...created,
        items: authoritativeItems,
      },
      razorpayOrder: {
        id: razorpayOrderId,
        amount: totalPaise,
        currency: 'INR',
      },
      mode: this.getCheckoutConfig().mode,
    };
  }

  async previewVerify(razorpayOrderId?: string) {
    if (!razorpayOrderId) {
      throw new BadRequestException('razorpayOrderId is required');
    }
    const [existing] = await this.database.db
      .select()
      .from(orders)
      .where(eq(orders.razorpayOrderId, razorpayOrderId))
      .limit(1);

    if (!existing) {
      throw new NotFoundException('Order not found');
    }

    const [updated] = await this.database.db
      .update(orders)
      .set({
        paymentStatus: 'paid',
        fulfillmentStatus:
          existing.fulfillmentStatus === 'awaiting_payment'
            ? 'processing'
            : existing.fulfillmentStatus,
        razorpayPaymentId:
          existing.razorpayPaymentId ?? `pay_preview_${crypto.randomUUID().slice(0, 10)}`,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, existing.id))
      .returning();

    if (existing.userId) {
      await this.database.db.delete(cartItems).where(eq(cartItems.userId, existing.userId));
    }

    const items = await this.database.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, existing.id));

    return { order: { ...updated, items } };
  }

  async listUserOrders(userId: string) {
    const userOrders = await this.database.db
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.createdAt));
    return this.attachItems(userOrders);
  }

  async getOrderByNumber(orderNumber: string, user?: { sub: string; role: string }) {
    const [order] = await this.database.db
      .select()
      .from(orders)
      .where(eq(orders.orderNumber, orderNumber))
      .limit(1);

    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.userId && (!user || (user.sub !== order.userId && user.role !== 'admin'))) {
      throw new ForbiddenException('You do not have access to this order');
    }

    const items = await this.database.db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id));
    return { ...order, items };
  }

  private async attachItems(orderRows: Array<typeof orders.$inferSelect>) {
    if (orderRows.length === 0) return [];
    const orderIds = orderRows.map((o) => o.id);
    const allItems = await this.database.db
      .select()
      .from(orderItems)
      .where(inArray(orderItems.orderId, orderIds));
    const map = new Map<string, Array<typeof orderItems.$inferSelect>>();
    for (const item of allItems) {
      const list = map.get(item.orderId) ?? [];
      list.push(item);
      map.set(item.orderId, list);
    }
    return orderRows.map((o) => ({
      ...o,
      items: map.get(o.id) ?? [],
    }));
  }
}
