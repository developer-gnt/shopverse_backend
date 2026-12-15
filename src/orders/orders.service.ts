import crypto from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNull, lte, lt, or, sql } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import {
  cartItems,
  orderItems,
  orders,
  products,
  productVariants,
  promoCodes,
  savedAddresses,
  stockMovements,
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
      razorpayMode: isConfigured ? 'live' : 'preview',
      freeShippingThresholdPaise: FREE_SHIPPING_THRESHOLD_PAISE,
      flatShippingPaise: FLAT_SHIPPING_PAISE,
    };
  }

  private async createGatewayOrder(amountPaise: number, receipt: string): Promise<string> {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret || keyId.includes('YOUR_')) {
      return `order_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    }
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const resp = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt,
      }),
    });
    if (!resp.ok) {
      let reason = '';
      try {
        const errBody = (await resp.json()) as { error?: { description?: string; code?: string } };
        reason = errBody?.error?.description || errBody?.error?.code || '';
      } catch {
        // ignore parse failure
      }
      throw new BadRequestException(
        reason
          ? `Unable to initialize Razorpay payment order (${reason})`
          : 'Unable to initialize Razorpay payment order',
      );
    }
    const data = (await resp.json()) as { id?: string };
    if (!data.id) {
      throw new BadRequestException('Invalid Razorpay order response');
    }
    return data.id;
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
        saveAddress?: boolean;
      };
      paymentMethod?: 'upi' | 'card' | 'netbanking';
      promoCode?: string | null;
      customerEmail?: string;
    },
  ) {
    if (!body.items?.length || !body.shippingAddress || !body.paymentMethod) {
      throw new BadRequestException('Items, shipping address, and payment method are required');
    }

    const { fullName, phone, address, city, state, pincode } = body.shippingAddress;
    if (!fullName?.trim() || !phone?.trim() || !address?.trim() || !city?.trim() || !state?.trim() || !pincode?.trim()) {
      throw new BadRequestException('Complete shipping address is required');
    }
    if (!/^(\+91[\s-]?)?[6-9]\d{9}$/.test(phone.trim())) {
      throw new BadRequestException('Enter a valid 10-digit Indian phone number');
    }
    if (!/^\d{6}$/.test(pincode.trim())) {
      throw new BadRequestException('Enter a valid 6-digit pincode');
    }

    const productIds = [...new Set(body.items.map((i) => i.productId))];
    const [dbProducts, dbVariants] = await Promise.all([
      this.database.db.select().from(products).where(inArray(products.id, productIds)),
      this.database.db.select().from(productVariants).where(inArray(productVariants.productId, productIds)),
    ]);
    const productMap = new Map(dbProducts.map((p) => [p.id, p]));
    const variantsByProduct = new Map<string, Array<typeof productVariants.$inferSelect>>();
    for (const v of dbVariants) {
      const list = variantsByProduct.get(v.productId) ?? [];
      list.push(v);
      variantsByProduct.set(v.productId, list);
    }

    const authoritativeItems = body.items.map((reqItem) => {
      const qty = Number(reqItem.quantity);
      if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
        throw new BadRequestException('Quantity must be an integer between 1 and 99');
      }
      const product = productMap.get(reqItem.productId);
      if (!product || !product.isActive || product.isArchived) {
        throw new BadRequestException(`Product ${reqItem.productId} not found`);
      }
      if (!product.inStock) {
        throw new BadRequestException(`${product.title} is currently out of stock`);
      }

      const pVariants = variantsByProduct.get(product.id) ?? [];
      const matchedVariant =
        pVariants.find(
          (v) =>
            v.color.toLowerCase() === (reqItem.variantName || '').toLowerCase() ||
            v.size.toLowerCase() === (reqItem.variantName || '').toLowerCase(),
        ) ?? pVariants[0];

      if (matchedVariant) {
        if (!matchedVariant.isAvailable || matchedVariant.stockQuantity < qty) {
          throw new BadRequestException(`Insufficient stock for ${product.title}`);
        }
      }

      return {
        productId: product.id,
        variantId: matchedVariant?.id ?? null,
        title: product.title,
        variantName: reqItem.variantName || matchedVariant?.color || 'Standard',
        sku: matchedVariant?.sku ?? null,
        supplierSku: matchedVariant?.supplierSku ?? null,
        supplierId: matchedVariant?.supplierId ?? null,
        supplierName: matchedVariant?.supplierName ?? product.brand,
        imageUrl: matchedVariant?.imageUrl || product.imageSrc || null,
        quantity: qty,
        mrpPaise: matchedVariant?.mrpPaise ?? product.mrpPaise,
        unitPricePaise: matchedVariant?.sellingPricePaise ?? product.pricePaise,
        supplierCostPaise: matchedVariant?.supplierCostPaise ?? Math.round(product.pricePaise * 0.65),
        gstRatePct: product.gstRatePct,
      };
    });

    const subtotalPaise = authoritativeItems.reduce(
      (sum, item) => sum + item.unitPricePaise * item.quantity,
      0,
    );

    const cfg = this.getCheckoutConfig();
    const orderId = `ord_${crypto.randomUUID().slice(0, 12)}`;
    const orderNumber = `SV-${Math.floor(100000 + Math.random() * 900000)}`;

    const result = await this.database.db.transaction(async (tx) => {
      let discountPaise = 0;
      let appliedPromoCode: string | null = null;

      if (body.promoCode?.trim()) {
        const code = body.promoCode.trim().toUpperCase();
        const now = new Date();
        const [promo] = await tx
          .select()
          .from(promoCodes)
          .where(eq(promoCodes.code, code))
          .limit(1);

        if (!promo || !promo.active) {
          throw new BadRequestException('Invalid or inactive promo code');
        }
        if (promo.startsAt > now) {
          throw new BadRequestException('Promo code is not active yet');
        }
        if (promo.endsAt && promo.endsAt < now) {
          throw new BadRequestException('Promo code has expired');
        }
        if (subtotalPaise < promo.minOrderPaise) {
          throw new BadRequestException(`Minimum order of ₹${Math.round(promo.minOrderPaise / 100)} required`);
        }

        discountPaise =
          promo.discountType === 'percent'
            ? Math.round((subtotalPaise * promo.discountValue) / 100)
            : Math.min(subtotalPaise, promo.discountValue);

        const updatedPromo = await tx
          .update(promoCodes)
          .set({
            usedCount: sql`${promoCodes.usedCount} + 1`,
            discountGivenPaise: sql`${promoCodes.discountGivenPaise} + ${discountPaise}`,
            updatedAt: now,
          })
          .where(
            and(
              eq(promoCodes.id, promo.id),
              eq(promoCodes.active, true),
              lte(promoCodes.startsAt, now),
              or(isNull(promoCodes.usageLimit), lt(promoCodes.usedCount, promoCodes.usageLimit)),
            ),
          )
          .returning({ id: promoCodes.id });

        if (updatedPromo.length === 0) {
          throw new BadRequestException('Promo code usage limit reached');
        }
        appliedPromoCode = promo.code;
      }

      const afterDiscount = Math.max(0, subtotalPaise - discountPaise);
      const shippingPaise = afterDiscount >= FREE_SHIPPING_THRESHOLD_PAISE ? 0 : FLAT_SHIPPING_PAISE;
      const totalPaise = afterDiscount + shippingPaise;

      for (const item of authoritativeItems) {
        if (!item.variantId) continue;
        const [updatedVar] = await tx
          .update(productVariants)
          .set({
            stockQuantity: sql`${productVariants.stockQuantity} - ${item.quantity}`,
            lastStockQuantity: sql`${productVariants.stockQuantity}`,
            lastAvailabilityUpdate: new Date(),
          })
          .where(
            and(
              eq(productVariants.id, item.variantId),
              eq(productVariants.isAvailable, true),
              gte(productVariants.stockQuantity, item.quantity),
            ),
          )
          .returning();

        if (!updatedVar) {
          throw new BadRequestException(`Insufficient stock for ${item.title}`);
        }

        if (updatedVar.stockQuantity === 0) {
          await tx
            .update(productVariants)
            .set({ isAvailable: false, outOfStockSince: new Date() })
            .where(eq(productVariants.id, updatedVar.id));
        }

        await tx.insert(stockMovements).values({
          productId: item.productId,
          variantId: item.variantId,
          productTitle: item.title,
          sku: item.sku,
          movementType: 'order',
          previousQuantity: updatedVar.stockQuantity + item.quantity,
          delta: -item.quantity,
          updatedQuantity: updatedVar.stockQuantity,
          referenceNumber: orderNumber,
          reason: `Order ${orderNumber}`,
          updatedBy: user?.email ?? 'checkout',
        });
      }

      if (user && body.shippingAddress!.saveAddress !== false) {
        const existingAddrs = await tx
          .select()
          .from(savedAddresses)
          .where(eq(savedAddresses.userId, user.sub));
        const duplicate = existingAddrs.some(
          (a) =>
            a.address.trim().toLowerCase() === address.trim().toLowerCase() &&
            a.pincode.trim() === pincode.trim() &&
            a.phone.trim() === phone.trim(),
        );
        if (!duplicate) {
          await tx.insert(savedAddresses).values({
            id: `addr_${crypto.randomUUID().slice(0, 8)}`,
            userId: user.sub,
            fullName: fullName.trim(),
            phone: phone.trim(),
            address: address.trim(),
            city: city.trim(),
            state: state.trim(),
            pincode: pincode.trim(),
          });
        }
      }

      const razorpayOrderId = await this.createGatewayOrder(totalPaise, orderNumber);

      const [created] = await tx
        .insert(orders)
        .values({
          id: orderId,
          orderNumber,
          userId: user?.sub ?? null,
          customerName: fullName.trim(),
          customerEmail: user?.email ?? body.customerEmail?.trim().toLowerCase() ?? null,
          shippingAddress: {
            fullName: fullName.trim(),
            phone: phone.trim(),
            address: address.trim(),
            city: city.trim(),
            state: state.trim(),
            pincode: pincode.trim(),
          },
          paymentMethod: body.paymentMethod!,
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
          timeline: [
            {
              id: `tl_${crypto.randomUUID().slice(0, 8)}`,
              status: 'order_created',
              note: 'Order created awaiting payment',
              actorName: user?.email ?? 'Guest Checkout',
              createdAt: new Date().toISOString(),
            },
          ],
        })
        .returning();

      await tx.insert(orderItems).values(
        authoritativeItems.map((item) => ({
          orderId: created.id,
          ...item,
        })),
      );

      return { created, razorpayOrderId, totalPaise };
    });

    return {
      order: {
        ...result.created,
        items: authoritativeItems,
      },
      razorpayOrder: {
        id: result.razorpayOrderId,
        amount: result.totalPaise,
        currency: 'INR' as const,
      },
      razorpay: {
        id: result.razorpayOrderId,
        amount: result.totalPaise,
        currency: 'INR' as const,
        mode: cfg.razorpayMode,
        keyId: cfg.razorpayKeyId,
      },
      mode: cfg.mode,
    };
  }

  async previewVerify(razorpayOrderId?: string, user?: { sub: string; role: string }) {
    const cfg = this.getCheckoutConfig();
    if (cfg.mode !== 'preview_simulation') {
      throw new ForbiddenException('Preview payment verification is disabled when live keys are configured');
    }
    if (!razorpayOrderId) {
      throw new BadRequestException('razorpayOrderId is required');
    }

    return this.database.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(orders)
        .where(eq(orders.razorpayOrderId, razorpayOrderId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Order not found');
      }
      if (existing.userId && (!user || (user.sub !== existing.userId && user.role !== 'admin'))) {
        throw new ForbiddenException('You do not have access to verify this order');
      }

      const [updated] = await tx
        .update(orders)
        .set({
          paymentStatus: 'paid',
          fulfillmentStatus:
            existing.fulfillmentStatus === 'awaiting_payment'
              ? 'processing'
              : existing.fulfillmentStatus,
          razorpayPaymentId:
            existing.razorpayPaymentId ?? `pay_preview_${crypto.randomUUID().slice(0, 10)}`,
          timeline: [
            ...(existing.timeline ?? []),
            {
              id: `tl_${crypto.randomUUID().slice(0, 8)}`,
              status: 'paid',
              note: 'Preview payment verified',
              actorName: 'Preview Checkout',
              createdAt: new Date().toISOString(),
            },
          ],
          updatedAt: new Date(),
        })
        .where(eq(orders.id, existing.id))
        .returning();

      if (existing.userId) {
        await tx.delete(cartItems).where(eq(cartItems.userId, existing.userId));
      }

      const items = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, existing.id));

      return { order: { ...updated, items } };
    });
  }

  async verifyLivePayment(
    body: {
      razorpayOrderId?: string;
      razorpayPaymentId?: string;
      razorpaySignature?: string;
    },
    user?: { sub: string; role: string },
  ) {
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keySecret || keySecret.includes('YOUR_')) {
      throw new BadRequestException('Razorpay secret key is not configured');
    }
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = body;
    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      throw new BadRequestException('razorpayOrderId, razorpayPaymentId, and razorpaySignature are required');
    }

    const expected = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(razorpaySignature.trim(), 'utf8');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new UnauthorizedException('Invalid Razorpay payment signature');
    }

    return this.database.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(orders)
        .where(eq(orders.razorpayOrderId, razorpayOrderId))
        .limit(1);

      if (!existing) {
        throw new NotFoundException('Order not found');
      }
      if (existing.userId && (!user || (user.sub !== existing.userId && user.role !== 'admin'))) {
        throw new ForbiddenException('You do not have access to this order');
      }

      if (existing.paymentStatus === 'paid') {
        const items = await tx
          .select()
          .from(orderItems)
          .where(eq(orderItems.orderId, existing.id));
        return { order: { ...existing, items } };
      }

      const [updated] = await tx
        .update(orders)
        .set({
          paymentStatus: 'paid',
          fulfillmentStatus:
            existing.fulfillmentStatus === 'awaiting_payment'
              ? 'processing'
              : existing.fulfillmentStatus,
          razorpayPaymentId,
          timeline: [
            ...(existing.timeline ?? []),
            {
              id: `tl_${crypto.randomUUID().slice(0, 8)}`,
              status: 'paid',
              note: `Razorpay payment verified (${razorpayPaymentId})`,
              actorName: 'Razorpay Checkout',
              createdAt: new Date().toISOString(),
            },
          ],
          updatedAt: new Date(),
        })
        .where(eq(orders.id, existing.id))
        .returning();

      if (existing.userId) {
        await tx.delete(cartItems).where(eq(cartItems.userId, existing.userId));
      }

      const items = await tx
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, existing.id));

      return { order: { ...updated, items } };
    });
  }

  async listUserOrders(userId: string) {
    const userOrders = await this.database.db
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.createdAt));
    return this.attachItems(userOrders);
  }

  async getOrderByNumber(orderNumber: string, user?: { sub: string; role: string }, email?: string) {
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

    if (!order.userId && user?.role !== 'admin') {
      const emailMatches =
        Boolean(email?.trim()) &&
        Boolean(order.customerEmail) &&
        email!.trim().toLowerCase() === order.customerEmail!.toLowerCase();
      if (!emailMatches) {
        return {
          ...order,
          customerName: null,
          customerEmail: null,
          shippingAddress: null,
          items,
        };
      }
    }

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
