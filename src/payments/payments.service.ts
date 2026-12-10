import crypto from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { cartItems, orders, webhookEvents } from '../database/schema/index.js';

@Injectable()
export class PaymentsService {
  constructor(private readonly database: DatabaseService) {}

  getPaymentConfig() {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim() || null;
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || null;
    const isConfigured = Boolean(keyId && keySecret && !keyId.includes('YOUR_'));
    return {
      provider: 'razorpay',
      razorpayKeyId: isConfigured ? keyId : 'rzp_test_preview',
      mode: isConfigured ? 'live_or_test_key' : 'preview_simulation',
    };
  }

  async handleRazorpayWebhook(
    rawBody: string,
    signatureHeader: string | undefined,
    eventIdHeader: string | undefined,
    payload: {
      event?: string;
      payload?: { payment?: { entity?: { id?: string; order_id?: string } } };
    },
  ) {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (webhookSecret && signatureHeader) {
      const expected = crypto
        .createHmac('sha256', webhookSecret)
        .update(rawBody)
        .digest('hex');
      if (expected !== signatureHeader) {
        throw new BadRequestException('Invalid Razorpay webhook signature');
      }
    }

    const eventId = eventIdHeader || `evt_${crypto.randomUUID().slice(0, 12)}`;
    const [already] = await this.database.db
      .select()
      .from(webhookEvents)
      .where(eq(webhookEvents.eventId, eventId))
      .limit(1);

    if (already) {
      return { status: 'duplicate_ignored' };
    }

    const razorpayOrderId = payload.payload?.payment?.entity?.order_id;
    const razorpayPaymentId = payload.payload?.payment?.entity?.id;
    if (!razorpayOrderId || !razorpayPaymentId) {
      return { status: 'ignored_event' };
    }

    const [existingOrder] = await this.database.db
      .select()
      .from(orders)
      .where(eq(orders.razorpayOrderId, razorpayOrderId))
      .limit(1);

    if (!existingOrder) {
      return { status: 'order_not_found' };
    }

    await this.database.db.insert(webhookEvents).values({
      eventId,
      eventType: payload.event || 'payment.captured',
      razorpayOrderId,
    });

    await this.database.db
      .update(orders)
      .set({
        paymentStatus: 'paid',
        fulfillmentStatus:
          existingOrder.fulfillmentStatus === 'awaiting_payment'
            ? 'processing'
            : existingOrder.fulfillmentStatus,
        razorpayPaymentId,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, existingOrder.id));

    if (existingOrder.userId) {
      await this.database.db.delete(cartItems).where(eq(cartItems.userId, existingOrder.userId));
    }

    return { status: 'processed', orderId: existingOrder.id };
  }
}
