import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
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
        saveAddress?: boolean;
      };
      paymentMethod?: 'upi' | 'card' | 'netbanking';
      promoCode?: string | null;
      customerEmail?: string;
    },
  ) {
    return this.ordersService.createOrder(req.authUser, body);
  }

  @Post('checkout/preview-verify')
  @UseGuards(OptionalAuthGuard)
  @HttpCode(200)
  async previewVerify(
    @Req() req: AuthenticatedRequest,
    @Body() body: { razorpayOrderId?: string },
  ) {
    return this.ordersService.previewVerify(body.razorpayOrderId, req.authUser);
  }

  @Post('checkout/verify')
  @UseGuards(OptionalAuthGuard)
  @HttpCode(200)
  async verifyPayment(
    @Req() req: AuthenticatedRequest,
    @Body()
    body: {
      razorpayOrderId?: string;
      razorpayPaymentId?: string;
      razorpaySignature?: string;
    },
  ) {
    return this.ordersService.verifyLivePayment(body, req.authUser);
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
    @Query('email') email: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    const order = await this.ordersService.getOrderByNumber(orderNumber, req.authUser, email);
    return { order };
  }
}
