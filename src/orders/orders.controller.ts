import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, OptionalAuthGuard } from '../auth/auth.guards.js';
import type { AuthenticatedRequest } from '../auth/auth.guards.js';
import { OrdersService } from './orders.service.js';

@Controller()
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get('checkout/config')
  getCheckoutConfig() {
    return this.ordersService.getCheckoutConfig();
  }

  @Post('checkout/create-order')
  @UseGuards(OptionalAuthGuard)
  async createOrder(
    @Req() req: AuthenticatedRequest,
    @Body()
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
    return this.ordersService.createOrder(req.authUser, body);
  }

  @Post('checkout/preview-verify')
  @HttpCode(200)
  async previewVerify(@Body() body: { razorpayOrderId?: string }) {
    return this.ordersService.previewVerify(body.razorpayOrderId);
  }

  @Get('orders')
  @UseGuards(JwtAuthGuard)
  async listOrders(@Req() req: AuthenticatedRequest) {
    const orders = await this.ordersService.listUserOrders(req.authUser!.sub);
    return { orders };
  }

  @Get('orders/:orderNumber')
  @UseGuards(OptionalAuthGuard)
  async getOrder(
    @Param('orderNumber') orderNumber: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const order = await this.ordersService.getOrderByNumber(orderNumber, req.authUser);
    return { order };
  }
}
