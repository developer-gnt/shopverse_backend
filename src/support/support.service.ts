import crypto from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { asString } from '../common/string.util.js';
import { activityLogs, complaints, courierPartners, shippingZones, storeSettings } from '../database/schema/index.js';

@Injectable()
export class SupportService {
  constructor(private readonly database: DatabaseService) { }

  async getPublicSupportInfo() {
    const [[settingsRow], zones, couriers] = await Promise.all([
      this.database.db
        .select()
        .from(storeSettings)
        .where(eq(storeSettings.id, 'default'))
        .limit(1),
      this.database.db.select().from(shippingZones),
      this.database.db.select().from(courierPartners),
    ]);

    const data = (settingsRow?.data ?? {}) as Record<string, unknown>;
    const returnPolicy = (data.returnPolicy ?? {}) as {
      returnWindowDays?: number;
      autoApproveDamaged?: boolean;
      restockingFeePct?: number;
      policySummary?: string;
    };

    const storeName = asString(data.storeName) || 'ShopVerse';
    const legalEntityName = asString(data.legalEntityName) || 'ShopVerse Retail Pvt. Ltd.';
    const gstin = asString(data.gstin);
    const supportEmail = asString(data.supportEmail) || 'support@shopverse.store';
    const supportPhone = asString(data.supportPhone) || '+91 80 4123 9900';
    const businessAddress =
      asString(data.businessAddress) || '14th Main, Indiranagar, Bengaluru, Karnataka 560038';
    const returnWindowDays = Number(returnPolicy.returnWindowDays ?? 7);
    const autoApproveDamaged = returnPolicy.autoApproveDamaged !== false;
    const restockingFeePct = Number(returnPolicy.restockingFeePct ?? 0);
    const returnSummary =
      asString(returnPolicy.policySummary) ||
      `${returnWindowDays}-day easy returns on unused items in original packaging.`;

    const activeZones = zones.filter((z) => z.isActive);
    const primaryZone = activeZones[0];
    const freeShippingThresholdPaise = primaryZone?.freeShippingThresholdPaise ?? 99900;
    const flatRatePaise = primaryZone?.flatRatePaise ?? 7900;
    const estimatedDays = primaryZone?.estimatedDays || '3-5 business days';

    return {
      storeName,
      legalEntityName,
      gstin,
      supportEmail,
      supportPhone,
      businessAddress,
      supportHours: 'Mon–Sat, 9:00 AM – 7:00 PM IST',
      shipping: {
        freeShippingThresholdPaise,
        flatRatePaise,
        estimatedDays,
        activeZonesCount: activeZones.length,
        zones: activeZones.map((z) => ({
          id: z.id,
          name: z.name,
          zoneType: z.zoneType,
          regions: z.regions,
          rateType: z.rateType,
          flatRatePaise: z.flatRatePaise,
          perKgRatePaise: z.perKgRatePaise,
          freeShippingThresholdPaise: z.freeShippingThresholdPaise,
          estimatedDays: z.estimatedDays,
        })),
        couriers: couriers
          .filter((c) => c.isActive)
          .map((c) => ({
            id: c.id,
            displayName: c.displayName,
            defaultService: c.defaultService,
          })),
      },
      returns: {
        returnWindowDays,
        autoApproveDamaged,
        restockingFeePct,
        policySummary: returnSummary,
      },
      faqs: [
        {
          id: 'faq-shipping',
          question: 'How long does delivery take and what are the shipping charges?',
          answer: `Standard pan-India delivery takes ${estimatedDays}. Orders of ₹${Math.round(
            freeShippingThresholdPaise / 100,
          )} or more qualify for free shipping; otherwise a flat ₹${Math.round(
            flatRatePaise / 100,
          )} shipping fee applies.`,
        },
        {
          id: 'faq-tracking',
          question: 'How can I track my order?',
          answer:
            'Visit My Account to view your live order status, courier partner, and tracking number. Guest orders can also be looked up by order number.',
        },
        {
          id: 'faq-returns',
          question: 'What is your return and refund policy?',
          answer: `${returnSummary} Approved refunds on prepaid Razorpay orders are credited back to your original payment method.`,
        },
        {
          id: 'faq-payments',
          question: 'Which payment methods are supported?',
          answer:
            'We support prepaid checkout via UPI (GPay, PhonePe, Paytm), Credit/Debit Cards (Visa, Mastercard, RuPay), and Net Banking powered by Razorpay.',
        },
      ],
    };
  }

  async submitSupportTicket(input: {
    name?: string;
    email?: string;
    orderNumber?: string;
    category?: string;
    subject?: string;
    message?: string;
  }) {
    const name = input.name?.trim() ?? '';
    const email = input.email?.trim().toLowerCase() ?? '';
    const category = input.category?.trim() || 'General Inquiry';
    const subject = input.subject?.trim() ?? '';
    const message = input.message?.trim() ?? '';
    const orderNumber = input.orderNumber?.trim() || null;

    if (name.length < 2) {
      throw new BadRequestException('Please enter your full name');
    }
    if (!email.includes('@')) {
      throw new BadRequestException('Please enter a valid email address');
    }
    if (subject.length < 3) {
      throw new BadRequestException('Please enter a subject');
    }
    if (message.length < 10) {
      throw new BadRequestException('Please provide at least 10 characters in your message');
    }

    const ticketId = `SUP-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const targetSummary = [
      `[${ticketId}]`,
      category,
      orderNumber ? `Order ${orderNumber}` : null,
      `${subject}: ${message.slice(0, 120)}`,
    ]
      .filter(Boolean)
      .join(' · ');

    const [complaint] = await this.database.db
      .insert(complaints)
      .values({
        id: `cmp_${crypto.randomUUID().slice(0, 8)}`,
        ticketNumber: ticketId,
        customerName: name,
        customerEmail: email,
        orderNumber,
        category,
        subject,
        message,
        status: 'open',
        priority: category === 'Payment & Billing' || category === 'Returns & Refunds' ? 'high' : 'medium',
      })
      .returning();

    await this.database.db.insert(activityLogs).values({
      id: `act_${crypto.randomUUID().slice(0, 8)}`,
      actor: `${name} <${email}>`,
      action: 'Support ticket submitted',
      target: targetSummary,
    });

    const info = await this.getPublicSupportInfo();
    const resendKey = process.env.RESEND_API_KEY?.trim();
    const fromEmail = process.env.STORE_FROM_EMAIL?.trim() || 'onboarding@resend.dev';
    let emailSent = false;

    if (resendKey) {
      try {
        const resp = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [info.supportEmail],
            reply_to: email,
            subject: `[${ticketId}] ${category}: ${subject}`,
            html: `<p><strong>Ticket:</strong> ${ticketId}</p><p><strong>From:</strong> ${name} (${email})</p>${orderNumber ? `<p><strong>Order:</strong> ${orderNumber}</p>` : ''
              }<p><strong>Message:</strong></p><p>${message}</p>`,
          }),
        });
        emailSent = resp.ok;
      } catch {
        emailSent = false;
      }
    }

    return {
      ok: true,
      ticketId,
      complaint,
      supportEmail: info.supportEmail,
      emailConfigured: Boolean(resendKey),
      emailSent,
    };
  }

  async listComplaints(query: { status?: string; priority?: string; search?: string }) {
    const rows = await this.database.db
      .select()
      .from(complaints)
      .orderBy(desc(complaints.createdAt));

    let filtered = rows;
    if (query.status && query.status !== 'all') {
      filtered = filtered.filter((c) => c.status === query.status);
    }
    if (query.priority && query.priority !== 'all') {
      filtered = filtered.filter((c) => c.priority === query.priority);
    }
    if (query.search?.trim()) {
      const term = query.search.trim().toLowerCase();
      filtered = filtered.filter(
        (c) =>
          c.ticketNumber.toLowerCase().includes(term) ||
          c.customerName.toLowerCase().includes(term) ||
          c.customerEmail.toLowerCase().includes(term) ||
          c.subject.toLowerCase().includes(term) ||
          (c.orderNumber || '').toLowerCase().includes(term),
      );
    }

    return {
      complaints: filtered.map((c) => ({
        ...c,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      })),
      summary: {
        total: rows.length,
        open: rows.filter((c) => c.status === 'open').length,
        in_progress: rows.filter((c) => c.status === 'in_progress').length,
        resolved: rows.filter((c) => c.status === 'resolved').length,
        closed: rows.filter((c) => c.status === 'closed').length,
      },
    };
  }

  async updateComplaint(
    id: string,
    patch: { status?: string; priority?: string; adminNotes?: string },
  ) {
    const [existing] = await this.database.db
      .select()
      .from(complaints)
      .where(eq(complaints.id, id))
      .limit(1);
    if (!existing) throw new NotFoundException('Complaint not found');

    const allowedStatuses = new Set(['open', 'in_progress', 'resolved', 'closed']);
    const allowedPriorities = new Set(['low', 'medium', 'high']);

    const nextStatus =
      patch.status && allowedStatuses.has(patch.status) ? patch.status : existing.status;
    const nextPriority =
      patch.priority && allowedPriorities.has(patch.priority) ? patch.priority : existing.priority;

    const [updated] = await this.database.db
      .update(complaints)
      .set({
        status: nextStatus,
        priority: nextPriority,
        adminNotes: typeof patch.adminNotes === 'string' ? patch.adminNotes : existing.adminNotes,
        updatedAt: new Date(),
      })
      .where(eq(complaints.id, id))
      .returning();

    return {
      ...updated,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async deleteComplaint(id: string) {
    const deleted = await this.database.db
      .delete(complaints)
      .where(eq(complaints.id, id))
      .returning({ id: complaints.id });
    if (deleted.length === 0) throw new NotFoundException('Complaint not found');
    return { ok: true };
  }
}
