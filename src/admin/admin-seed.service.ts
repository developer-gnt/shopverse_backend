import fs from 'node:fs';
import path from 'node:path';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { asString } from '../common/string.util.js';
import {
  abandonedCarts,
  courierPartners,
  generatedReports,
  productVariants,
  products,
  returns,
  shippingZones,
  suppliers,
} from '../database/schema/index.js';

@Injectable()
export class AdminSeedService implements OnModuleInit {
  private readonly logger = new Logger(AdminSeedService.name);

  constructor(private readonly database: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    try {
      await this.seedIfEmpty();
    } catch (err) {
      this.logger.warn(`AdminSeedService skipped: ${(err as Error).message}`);
    }
  }

  private async seedIfEmpty(): Promise<void> {
    const [existingVariants, existingZones, existingCouriers, existingSuppliers] = await Promise.all([
      this.database.db.select({ id: productVariants.id }).from(productVariants).limit(1),
      this.database.db.select({ id: shippingZones.id }).from(shippingZones).limit(1),
      this.database.db.select({ id: courierPartners.id }).from(courierPartners).limit(1),
      this.database.db.select({ id: suppliers.id }).from(suppliers).limit(1),
    ]);

    if (existingVariants.length === 0) {
      const allProducts = await this.database.db.select().from(products);
      if (allProducts.length > 0) {
        await this.database.db.insert(productVariants).values(
          allProducts.map((p) => ({
            id: `${p.id}-v1`,
            productId: p.id,
            sku: p.slug.toUpperCase().replace(/-/g, '').slice(0, 10),
            supplierSku: `SUP-${p.id.toUpperCase()}`,
            supplierId: 'sup_default',
            supplierName: p.brand,
            size: 'Standard',
            color: p.variants[0]?.name || 'Default',
            mrpPaise: p.mrpPaise,
            sellingPricePaise: p.pricePaise,
            supplierCostPaise: Math.round(p.pricePaise * 0.65),
            isAvailable: p.inStock,
            stockQuantity: p.inStock ? 25 : 0,
            minStockThreshold: 5,
            lastStockQuantity: 25,
            imageUrl: p.imageSrc || '',
          })),
        );
      }
    }

    if (existingZones.length === 0) {
      await this.database.db.insert(shippingZones).values([
        {
          id: 'zone_pan_india',
          name: 'Pan-India Standard',
          zoneType: 'domestic',
          regions: ['All India'],
          pincodePrefixes: ['1', '2', '3', '4', '5', '6', '7', '8'],
          rateType: 'flat',
          flatRatePaise: 7900,
          perKgRatePaise: 4000,
          freeShippingThresholdPaise: 99900,
          estimatedDays: '3-5 business days',
          isActive: true,
        },
        {
          id: 'zone_metro_express',
          name: 'Metro Express',
          zoneType: 'domestic',
          regions: ['Bengaluru', 'Mumbai', 'Delhi NCR', 'Hyderabad', 'Chennai'],
          pincodePrefixes: ['560', '400', '110', '500', '600'],
          rateType: 'flat',
          flatRatePaise: 12900,
          perKgRatePaise: 5000,
          freeShippingThresholdPaise: 249900,
          estimatedDays: '1-2 business days',
          isActive: true,
        },
      ]);
    }

    if (existingCouriers.length === 0) {
      await this.database.db.insert(courierPartners).values([
        {
          id: 'cour_delhivery',
          provider: 'delhivery',
          displayName: 'Delhivery Surface',
          mode: 'manual',
          apiConfigured: false,
          defaultService: 'Standard Surface',
          trackingUrlTemplate: 'https://www.delhivery.com/track/package/{trackingNumber}',
          isActive: true,
          isDefault: true,
        },
        {
          id: 'cour_bluedart',
          provider: 'bluedart',
          displayName: 'Blue Dart Express',
          mode: 'manual',
          apiConfigured: false,
          defaultService: 'Air Express',
          trackingUrlTemplate: 'https://www.bluedart.com/tracking?awb={trackingNumber}',
          isActive: true,
          isDefault: false,
        },
      ]);
    }

    const storeJsonPath = path.resolve(
      process.cwd(),
      '..',
      'frontend-shopverse',
      'data',
      'shopverse-store.json',
    );
    if (fs.existsSync(storeJsonPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(storeJsonPath, 'utf-8')) as {
          suppliers?: Array<Record<string, unknown>>;
          returns?: Array<Record<string, unknown>>;
          abandonedCarts?: Array<Record<string, unknown>>;
          generatedReports?: Array<Record<string, unknown>>;
        };
        if (existingSuppliers.length === 0 && raw.suppliers?.length) {
          for (const s of raw.suppliers) {
            await this.database.db
              .insert(suppliers)
              .values({
                id: String(s.id),
                name: String(s.name),
                contactName: asString(s.contactName),
                email: String(s.email),
                phone: String(s.phone),
                city: asString(s.city, 'Mumbai'),
                category: asString(s.categoryName, 'General'),
                dispatchMode: asString(s.dispatchMode, 'manual'),
                tier: asString(s.tier, 'Standard'),
                commissionPct: Number(s.commissionPct ?? 10),
                leadTimeDays: Number(s.leadTimeDays ?? 3),
                isActive: s.isActive !== false,
              })
              .onConflictDoNothing();
          }
        }
        if (raw.returns?.length) {
          const existingRet = await this.database.db
            .select({ id: returns.id })
            .from(returns)
            .limit(1);
          if (existingRet.length === 0) {
            for (const r of raw.returns) {
              await this.database.db
                .insert(returns)
                .values({
                  id: String(r.id),
                  requestNumber: String(r.requestNumber ?? r.id),
                  orderId: asString(r.orderId),
                  orderNumber: asString(r.orderNumber),
                  customerName: asString(r.customerName, 'Customer'),
                  productTitle: asString(r.productTitle, 'Product'),
                  reason: asString(r.reason, 'Return'),
                  requestType: asString(r.requestType, 'return'),
                  status: asString(r.status, 'requested'),
                  refundAmountPaise: Number(r.amountPaise ?? 0),
                })
                .onConflictDoNothing();
            }
          }
        }
        if (raw.abandonedCarts?.length) {
          const existingAc = await this.database.db
            .select({ id: abandonedCarts.id })
            .from(abandonedCarts)
            .limit(1);
          if (existingAc.length === 0) {
            for (const c of raw.abandonedCarts) {
              await this.database.db
                .insert(abandonedCarts)
                .values({
                  id: String(c.id),
                  sessionId: String(c.sessionId ?? c.id),
                  customerName: asString(c.customerName, 'Guest'),
                  customerEmail: asString(c.customerEmail, 'guest@example.com'),
                  customerPhone: asString(c.customerPhone),
                  customerType: asString(c.customerType, 'guest'),
                  recoveryToken: String(c.recoveryToken ?? c.id),
                  status: asString(c.status, 'abandoned'),
                  items: (c.items as Array<Record<string, unknown>>) ?? [],
                  totalPaise: Number(c.totalPaise ?? 0),
                  subtotalPaise: Number(c.subtotalPaise ?? 0),
                  reminders: (c.reminders as Array<Record<string, unknown>>) ?? [],
                })
                .onConflictDoNothing();
            }
          }
        }
        if (raw.generatedReports?.length) {
          const existingRep = await this.database.db
            .select({ id: generatedReports.id })
            .from(generatedReports)
            .limit(1);
          if (existingRep.length === 0) {
            for (const rep of raw.generatedReports) {
              await this.database.db
                .insert(generatedReports)
                .values({
                  id: String(rep.id),
                  name: String(rep.name),
                  type: asString(rep.type, 'sales'),
                  dateRangeLabel: asString(rep.dateRangeLabel, 'Last 30 days'),
                  rangeKey: asString(rep.rangeKey, '30d'),
                  status: asString(rep.status, 'Completed'),
                })
                .onConflictDoNothing();
            }
          }
        }
      } catch (err) {
        this.logger.warn(`Optional JSON seed import error: ${(err as Error).message}`);
      }
    }
  }
}
