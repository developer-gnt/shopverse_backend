import crypto from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { cartItems, products, promoCodes, savedAddresses, wishlistItems } from '../database/schema/index.js';

export interface CartItemInput {
  productId: string;
  variantName: string;
  quantity: number;
}

@Injectable()
export class CartService {
  constructor(private readonly database: DatabaseService) {}

  async getUserCart(userId: string) {
    const rows = await this.database.db
      .select()
      .from(cartItems)
      .where(eq(cartItems.userId, userId));
    return rows.map((r) => ({
      productId: r.productId,
      variantName: r.variantName,
      quantity: r.quantity,
    }));
  }

  async mergeUserCart(userId: string, guestItems: CartItemInput[]) {
    for (const item of guestItems) {
      const qty = Number(item.quantity);
      if (!item.productId || !item.variantName || !Number.isInteger(qty) || qty <= 0) continue;
      const [prod] = await this.database.db
        .select({
          id: products.id,
          inStock: products.inStock,
          isActive: products.isActive,
          isArchived: products.isArchived,
        })
        .from(products)
        .where(eq(products.id, item.productId))
        .limit(1);
      if (!prod || !prod.isActive || prod.isArchived || !prod.inStock) continue;

      const [existing] = await this.database.db
        .select()
        .from(cartItems)
        .where(
          and(
            eq(cartItems.userId, userId),
            eq(cartItems.productId, item.productId),
            eq(cartItems.variantName, item.variantName),
          ),
        )
        .limit(1);

      if (existing) {
        await this.database.db
          .update(cartItems)
          .set({ quantity: Math.min(99, existing.quantity + qty), updatedAt: new Date() })
          .where(eq(cartItems.id, existing.id));
      } else {
        await this.database.db.insert(cartItems).values({
          userId,
          productId: item.productId,
          variantName: item.variantName,
          quantity: Math.min(99, qty),
        });
      }
    }
    return this.getUserCart(userId);
  }

  async setUserCartItem(userId: string, input: CartItemInput) {
    const qty = Number(input.quantity);
    if (!input.productId || !input.variantName || !Number.isInteger(qty)) {
      throw new BadRequestException('Invalid cart item');
    }
    if (qty > 0) {
      const [prod] = await this.database.db
        .select({
          id: products.id,
          inStock: products.inStock,
          isActive: products.isActive,
          isArchived: products.isArchived,
        })
        .from(products)
        .where(eq(products.id, input.productId))
        .limit(1);
      if (!prod || !prod.isActive || prod.isArchived) {
        throw new NotFoundException('Product not found');
      }
      if (!prod.inStock) {
        throw new BadRequestException('Product is currently out of stock');
      }
    }

    const [existing] = await this.database.db
      .select()
      .from(cartItems)
      .where(
        and(
          eq(cartItems.userId, userId),
          eq(cartItems.productId, input.productId),
          eq(cartItems.variantName, input.variantName),
        ),
      )
      .limit(1);

    if (qty <= 0) {
      if (existing) {
        await this.database.db.delete(cartItems).where(eq(cartItems.id, existing.id));
      }
    } else if (existing) {
      await this.database.db
        .update(cartItems)
        .set({ quantity: Math.min(99, qty), updatedAt: new Date() })
        .where(eq(cartItems.id, existing.id));
    } else {
      await this.database.db.insert(cartItems).values({
        userId,
        productId: input.productId,
        variantName: input.variantName,
        quantity: Math.min(99, qty),
      });
    }

    return this.getUserCart(userId);
  }

  async validatePromo(code?: string, subtotalPaise = 0) {
    const normalized = code?.trim().toUpperCase();
    if (!normalized) {
      throw new BadRequestException('Promo code is required');
    }
    const [promo] = await this.database.db
      .select()
      .from(promoCodes)
      .where(eq(promoCodes.code, normalized))
      .limit(1);

    if (!promo || !promo.active) {
      throw new NotFoundException('Invalid or inactive promo code');
    }
    const now = new Date();
    if (promo.startsAt > now) {
      throw new BadRequestException('This promo code is not active yet');
    }
    if (promo.endsAt && promo.endsAt < now) {
      throw new BadRequestException('This promo code has expired');
    }
    if (promo.usageLimit !== null && promo.usedCount >= promo.usageLimit) {
      throw new BadRequestException('This promo code has reached its usage limit');
    }
    if (subtotalPaise < promo.minOrderPaise) {
      throw new BadRequestException(
        `Minimum order of ₹${Math.round(promo.minOrderPaise / 100)} required for ${promo.code}`,
      );
    }

    const discountPaise =
      promo.discountType === 'percent'
        ? Math.round((subtotalPaise * promo.discountValue) / 100)
        : Math.min(subtotalPaise, promo.discountValue);

    return { promo, discountPaise };
  }

  async listAddresses(userId: string) {
    return this.database.db
      .select()
      .from(savedAddresses)
      .where(eq(savedAddresses.userId, userId))
      .orderBy(desc(savedAddresses.createdAt));
  }

  async saveAddress(
    userId: string,
    input: {
      fullName?: string;
      phone?: string;
      address?: string;
      city?: string;
      state?: string;
      pincode?: string;
    },
  ) {
    if (!input.fullName || !input.phone || !input.address || !input.city || !input.state || !input.pincode) {
      throw new BadRequestException('All address fields are required');
    }
    if (!/^(\+91[\s-]?)?[6-9]\d{9}$/.test(input.phone.trim())) {
      throw new BadRequestException('Enter a valid 10-digit Indian phone number');
    }
    if (!/^\d{6}$/.test(input.pincode.trim())) {
      throw new BadRequestException('Enter a valid 6-digit pincode');
    }
    const [created] = await this.database.db
      .insert(savedAddresses)
      .values({
        id: `addr_${crypto.randomUUID().slice(0, 8)}`,
        userId,
        fullName: input.fullName.trim(),
        phone: input.phone.trim(),
        address: input.address.trim(),
        city: input.city.trim(),
        state: input.state.trim(),
        pincode: input.pincode.trim(),
      })
      .returning();
    return created;
  }

  async updateAddress(
    userId: string,
    addressId: string,
    input: {
      fullName?: string;
      phone?: string;
      address?: string;
      city?: string;
      state?: string;
      pincode?: string;
    },
  ) {
    const [existing] = await this.database.db
      .select()
      .from(savedAddresses)
      .where(and(eq(savedAddresses.id, addressId), eq(savedAddresses.userId, userId)))
      .limit(1);
    if (!existing) throw new NotFoundException('Address not found');

    const [updated] = await this.database.db
      .update(savedAddresses)
      .set({
        fullName: input.fullName?.trim() || existing.fullName,
        phone: input.phone?.trim() || existing.phone,
        address: input.address?.trim() || existing.address,
        city: input.city?.trim() || existing.city,
        state: input.state?.trim() || existing.state,
        pincode: input.pincode?.trim() || existing.pincode,
      })
      .where(and(eq(savedAddresses.id, addressId), eq(savedAddresses.userId, userId)))
      .returning();
    return updated;
  }

  async deleteAddress(userId: string, addressId: string) {
    const deleted = await this.database.db
      .delete(savedAddresses)
      .where(and(eq(savedAddresses.id, addressId), eq(savedAddresses.userId, userId)))
      .returning({ id: savedAddresses.id });
    if (deleted.length === 0) throw new NotFoundException('Address not found');
    return { ok: true };
  }

  async setDefaultAddress(userId: string, addressId: string) {
    const [updated] = await this.database.db
      .update(savedAddresses)
      .set({ createdAt: new Date() })
      .where(and(eq(savedAddresses.id, addressId), eq(savedAddresses.userId, userId)))
      .returning();
    if (!updated) throw new NotFoundException('Address not found');
    return updated;
  }

  async getWishlist(userId: string): Promise<string[]> {
    const rows = await this.database.db
      .select({ productId: wishlistItems.productId })
      .from(wishlistItems)
      .where(eq(wishlistItems.userId, userId));
    return rows.map((r) => r.productId);
  }

  async addWishlistItem(userId: string, productId?: string): Promise<string[]> {
    if (!productId) throw new BadRequestException('productId is required');
    const [prod] = await this.database.db
      .select({ id: products.id, isActive: products.isActive, isArchived: products.isArchived })
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);
    if (!prod || !prod.isActive || prod.isArchived) {
      throw new NotFoundException('Product not found');
    }
    const [existing] = await this.database.db
      .select({ id: wishlistItems.id })
      .from(wishlistItems)
      .where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.productId, productId)))
      .limit(1);
    if (!existing) {
      await this.database.db.insert(wishlistItems).values({ userId, productId });
    }
    return this.getWishlist(userId);
  }

  async removeWishlistItem(userId: string, productId: string): Promise<string[]> {
    await this.database.db
      .delete(wishlistItems)
      .where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.productId, productId)));
    return this.getWishlist(userId);
  }
}
