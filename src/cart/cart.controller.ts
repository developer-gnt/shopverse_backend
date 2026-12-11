import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guards.js';
import type { AuthenticatedRequest } from '../auth/auth.guards.js';
import { CartService } from './cart.service.js';
import type { CartItemInput } from './cart.service.js';

@Controller()
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get('cart')
  @UseGuards(JwtAuthGuard)
  async getCart(@Req() req: AuthenticatedRequest) {
    const items = await this.cartService.getUserCart(req.authUser!.sub);
    return { items };
  }

  @Post('cart/merge')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async mergeCart(
    @Req() req: AuthenticatedRequest,
    @Body() body: { items?: CartItemInput[] },
  ) {
    const items = await this.cartService.mergeUserCart(req.authUser!.sub, body.items ?? []);
    return { items };
  }

  @Put('cart/items')
  @UseGuards(JwtAuthGuard)
  async setCartItem(
    @Req() req: AuthenticatedRequest,
    @Body() body: CartItemInput,
  ) {
    const items = await this.cartService.setUserCartItem(req.authUser!.sub, body);
    return { items };
  }

  @Post('cart/promo')
  @HttpCode(200)
  async applyPromo(@Body() body: { code?: string; subtotalPaise?: number }) {
    return this.cartService.validatePromo(body.code, Number(body.subtotalPaise ?? 0));
  }

  @Get('addresses')
  @UseGuards(JwtAuthGuard)
  async getAddresses(@Req() req: AuthenticatedRequest) {
    const addresses = await this.cartService.listAddresses(req.authUser!.sub);
    return { addresses };
  }

  @Post('addresses')
  @UseGuards(JwtAuthGuard)
  async createAddress(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      fullName?: string;
      phone?: string;
      address?: string;
      city?: string;
      state?: string;
      pincode?: string;
    },
  ) {
    const address = await this.cartService.saveAddress(req.authUser!.sub, body);
    return { address };
  }

  @Patch('addresses/:id')
  @UseGuards(JwtAuthGuard)
  async updateAddress(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body()
    body: {
      fullName?: string;
      phone?: string;
      address?: string;
      city?: string;
      state?: string;
      pincode?: string;
    },
  ) {
    const address = await this.cartService.updateAddress(req.authUser!.sub, id, body);
    return { address };
  }

  @Delete('addresses/:id')
  @UseGuards(JwtAuthGuard)
  async deleteAddress(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.cartService.deleteAddress(req.authUser!.sub, id);
  }

  @Patch('addresses/:id/default')
  @UseGuards(JwtAuthGuard)
  async setDefaultAddress(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    const address = await this.cartService.setDefaultAddress(req.authUser!.sub, id);
    return { address };
  }

  @Get('wishlist')
  @UseGuards(JwtAuthGuard)
  async getWishlist(@Req() req: AuthenticatedRequest) {
    const productIds = await this.cartService.getWishlist(req.authUser!.sub);
    return { productIds };
  }

  @Post('wishlist')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async addWishlist(
    @Req() req: AuthenticatedRequest,
    @Body() body: { productId?: string },
  ) {
    const productIds = await this.cartService.addWishlistItem(req.authUser!.sub, body.productId);
    return { productIds };
  }

  @Delete('wishlist/:productId')
  @UseGuards(JwtAuthGuard)
  async removeWishlist(
    @Req() req: AuthenticatedRequest,
    @Param('productId') productId: string,
  ) {
    const productIds = await this.cartService.removeWishlistItem(req.authUser!.sub, productId);
    return { productIds };
  }
}
