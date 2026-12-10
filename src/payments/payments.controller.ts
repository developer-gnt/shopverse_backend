import { Body, Controller, Get, Headers, HttpCode, Post } from '@nestjs/common';
import { PaymentsService } from './payments.service.js';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('config')
  getConfig() {
    return this.paymentsService.getPaymentConfig();
  }

  @Post('razorpay/webhook')
  @HttpCode(200)
  async razorpayWebhook(
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Headers('x-razorpay-event-id') eventId: string | undefined,
    @Body() body: Record<string, unknown>,
  ) {
    return this.paymentsService.handleRazorpayWebhook(
      JSON.stringify(body),
      signature,
      eventId,
      body as Parameters<PaymentsService['handleRazorpayWebhook']>[3],
    );
  }
}
