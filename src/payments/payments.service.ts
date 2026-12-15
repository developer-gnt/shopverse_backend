import crypto from 'node:crypto';
import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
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
      razorpayMode: isConfigured ? 'live' : 'preview',
    };
  }

  async handleRazorpayWebhook(
    rawBody: string,
    signatureHeader: string | undefined,
    eventIdHeader: string | undefined,
    payload: {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            currency?: string;
          };
        };
      };
    },
  ) {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    const { mode } = this.getPaymentConfig();

    if (mode === 'live_or_test_key' || webhookSecret) {
      if (!webhookSecret || !signatureHeader) {
        throw new UnauthorizedException('Missing Razorpay webhook signature or secret');
      }
      const expected = crypto
        .createHmac('sha256', webhookSecret)
        .update(rawBody)
        .digest('hex');
      const expectedBuf = Buffer.from(expected, 'utf8');
      const actualBuf = Buffer.from(signatureHeader.trim(), 'utf8');
      if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
        throw new UnauthorizedException('Invalid Razorpay webhook signature');
      }
    }

    const eventType = payload.event || '';
    const paymentEntity = payload.payload?.payment?.entity;
    const razorpayOrderId = paymentEntity?.order_id;
    const razorpayPaymentId = paymentEntity?.id;

    if (!razorpayOrderId || !razorpayPaymentId) {
      return { status: 'ignored_event' };
    }

    if (eventType !== 'payment.captured' && eventType !== 'order.paid' && eventType !== 'payment.failed') {
      return { status: 'ignored_event', event: eventType };
    }

    const eventId =
      eventIdHeader?.trim() ||
      `evt_${crypto.createHash('sha256').update(`${eventType}:${razorpayOrderId}:${razorpayPaymentId}`).digest('hex').slice(0, 24)}`;

    return this.database.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(webhookEvents)
        .values({
          eventId,
          eventType,
          razorpayOrderId,
        })
        .onConflictDoNothing()
        .returning({ eventId: webhookEvents.eventId });

      if (inserted.length === 0) {
        return { status: 'duplicate_ignored' };
      }

      const [existingOrder] = await tx
        .select()
        .from(orders)
        .where(eq(orders.razorpayOrderId, razorpayOrderId))
        .limit(1);

      if (!existingOrder) {
        return { status: 'order_not_found' };
      }

      if (eventType === 'payment.failed') {
        if (existingOrder.paymentStatus !== 'paid') {
          await tx
            .update(orders)
            .set({
              paymentStatus: 'failed',
              razorpayPaymentId,
              timeline: [
                ...(existingOrder.timeline ?? []),
                {
                  id: `tl_${crypto.randomUUID().slice(0, 8)}`,
                  status: 'payment_failed',
                  note: 'Razorpay reported payment failure',
                  actorName: 'Razorpay Webhook',
                  createdAt: new Date().toISOString(),
                },
              ],
              updatedAt: new Date(),
            })
            .where(eq(orders.id, existingOrder.id));
        }
        return { status: 'processed_failure', orderId: existingOrder.id };
      }

      if (paymentEntity?.amount !== undefined && Number(paymentEntity.amount) !== existingOrder.totalPaise) {
        throw new BadRequestException('Payment amount mismatch');
      }
      if (paymentEntity?.currency && paymentEntity.currency.toUpperCase() !== 'INR') {
        throw new BadRequestException('Payment currency mismatch');
      }

      if (existingOrder.paymentStatus === 'paid') {
        return { status: 'already_paid', orderId: existingOrder.id };
      }

      await tx
        .update(orders)
        .set({
          paymentStatus: 'paid',
          fulfillmentStatus:
            existingOrder.fulfillmentStatus === 'awaiting_payment'
              ? 'processing'
              : existingOrder.fulfillmentStatus,
          razorpayPaymentId,
          timeline: [
            ...(existingOrder.timeline ?? []),
            {
              id: `tl_${crypto.randomUUID().slice(0, 8)}`,
              status: 'paid',
              note: `Payment captured (${razorpayPaymentId})`,
              actorName: 'Razorpay Webhook',
              createdAt: new Date().toISOString(),
            },
          ],
          updatedAt: new Date(),
        })
        .where(eq(orders.id, existingOrder.id));

      if (existingOrder.userId) {
        await tx.delete(cartItems).where(eq(cartItems.userId, existingOrder.userId));
      }

      return { status: 'processed', orderId: existingOrder.id };
    });
  }
}
