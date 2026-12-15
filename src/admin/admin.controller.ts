import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard, JwtAuthGuard } from '../auth/auth.guards.js';
import { AdminCatalogService } from './admin-catalog.service.js';
import { AdminOpsService } from './admin-ops.service.js';
import { AdminService } from './admin.service.js';

@Controller('admin')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly catalog: AdminCatalogService,
    private readonly ops: AdminOpsService,
  ) {}

  @Get('overview')
  getOverview() {
    return this.adminService.getOverview();
  }

  @Get('dashboard/overview')
  getDashboardOverview(@Query('range') range?: string) {
    return this.adminService.getDashboardOverview(range);
  }

  @Get('dashboard/revenue')
  getDashboardRevenue(@Query('granularity') granularity?: string) {
    return this.adminService.getRevenueSeries(granularity);
  }

  @Get('dashboard/customers')
  getDashboardCustomers(@Query('range') range?: string) {
    return this.adminService.getCustomerInsights(range);
  }

  @Get('notifications')
  getNotifications() {
    return this.adminService.getNotifications();
  }

  @Get('search')
  search(@Query('q') q?: string) {
    return this.adminService.searchAll(q);
  }

  @Get('settings')
  async getSettings() {
    const settings = await this.adminService.getSettings();
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    return {
      settings,
      integrations: {
        razorpayConfigured: Boolean(keyId && keySecret && !keyId.includes('YOUR_')),
        razorpayWebhookConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET?.trim()),
        storageConfigured: true,
        emailConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
        adminEnvPasscodeActive: false,
      },
    };
  }

  @Patch('settings')
  async updateSettings(@Body() body: Record<string, unknown>) {
    return { settings: await this.adminService.updateSettings(body) };
  }

  @Get('activity-log')
  async getActivityLog() {
    return { entries: await this.adminService.getActivityLog() };
  }

  @Get('reports')
  getReports(@Query('range') range?: string) {
    return this.adminService.getReports(range);
  }

  @Post('reports/generate')
  async generateReport(@Body() body: { name?: string; type?: string; rangeKey?: string }) {
    return { report: await this.adminService.createReport(body, 'Completed') };
  }

  @Post('reports/schedule')
  async scheduleReport(@Body() body: { name?: string; type?: string; rangeKey?: string }) {
    return { report: await this.adminService.createReport(body, 'Scheduled') };
  }

  @Post('uploads/presign')
  presignUpload(@Body() body: { filename?: string }) {
    const base = path.basename(body.filename || 'upload.png');
    if (!/\.(png|jpe?g|webp|gif)$/i.test(base)) {
      throw new BadRequestException('Only png, jpg, jpeg, webp, and gif image uploads are allowed');
    }
    const key = `${Date.now()}-${base.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    return { objectKey: key, url: `/uploads/${key}` };
  }

  @Post('uploads/local')
  async localUpload(@Body() body: { filename?: string; key?: string; dataUrl?: string; dataBase64?: string }) {
    const base = path.basename(body.filename || body.key || `${crypto.randomUUID()}.png`);
    if (!/\.(png|jpe?g|webp|gif)$/i.test(base)) {
      throw new BadRequestException('Only png, jpg, jpeg, webp, and gif image uploads are allowed');
    }
    const dataUrl = body.dataUrl ?? body.dataBase64;
    const safeKey = `${Date.now()}-${base.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    if (dataUrl) {
      const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
      if (!match) {
        throw new BadRequestException('Invalid image dataUrl format');
      }
      const buf = Buffer.from(match[2], 'base64');
      if (buf.length > 5 * 1024 * 1024) {
        throw new BadRequestException('Image exceeds 5MB upload limit');
      }
      const uploadDir = path.resolve(process.cwd(), 'public', 'uploads');
      await fs.mkdir(uploadDir, { recursive: true });
      await fs.writeFile(path.join(uploadDir, safeKey), buf);
    }
    return { url: `/uploads/${safeKey}`, key: safeKey };
  }

  // Products
  @Get('products')
  listProducts(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('availability') availability?: string,
  ) {
    return this.catalog.listProducts({ status, search, categoryId, availability });
  }

  @Post('products')
  async createProduct(@Body() body: Record<string, unknown>) {
    return { product: await this.catalog.createProduct(body) };
  }

  @Patch('products/:id')
  async updateProduct(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { product: await this.catalog.updateProduct(id, body) };
  }

  @Patch('products/:id/status')
  async updateProductStatus(
    @Param('id') id: string,
    @Body() body: { isActive?: boolean; isArchived?: boolean },
  ) {
    return { product: await this.catalog.updateProductStatus(id, body) };
  }

  @Post('products/:id/duplicate')
  async duplicateProduct(@Param('id') id: string) {
    return { product: await this.catalog.duplicateProduct(id) };
  }

  @Delete('products/:id')
  deleteProduct(@Param('id') id: string) {
    return this.catalog.deleteProduct(id);
  }

  // Categories
  @Get('categories')
  listCategories(
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('type') type?: string,
  ) {
    return this.catalog.listCategories({ search, status, type });
  }

  @Post('categories')
  async createCategory(@Body() body: Record<string, unknown>) {
    return { category: await this.catalog.createCategory(body) };
  }

  @Patch('categories/reorder')
  reorderCategories(@Body() body: { orderedIds?: string[] }) {
    return this.catalog.reorderCategories(body.orderedIds ?? []);
  }

  @Patch('categories/:id')
  async updateCategory(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { category: await this.catalog.updateCategory(id, body) };
  }

  @Patch('categories/:id/status')
  async updateCategoryStatus(@Param('id') id: string, @Body() body: { isActive?: boolean }) {
    return { category: await this.catalog.updateCategory(id, body) };
  }

  @Delete('categories/:id')
  deleteCategory(@Param('id') id: string) {
    return this.catalog.deleteCategory(id);
  }

  // Inventory
  @Get('inventory')
  listInventory(
    @Query('stockStatus') stockStatus?: string,
    @Query('categoryId') categoryId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('search') search?: string,
  ) {
    return this.catalog.listInventory({
      stockStatus,
      categoryId,
      supplierId,
      dateFrom,
      dateTo,
      search,
    });
  }

  @Get('inventory/history')
  getInventoryHistory() {
    return this.catalog.getStockHistory();
  }

  @Post('inventory/bulk')
  bulkUpdateInventory(@Body() body: { variantIds?: string[]; isAvailable?: boolean }) {
    return this.catalog.bulkUpdateInventory(body.variantIds ?? [], Boolean(body.isAvailable));
  }

  @Patch('inventory/bulk')
  bulkUpdateInventoryPatch(@Body() body: { variantIds?: string[]; isAvailable?: boolean }) {
    return this.catalog.bulkUpdateInventory(body.variantIds ?? [], Boolean(body.isAvailable));
  }

  @Patch('inventory/:variantId')
  async updateInventory(
    @Param('variantId') variantId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return { variant: await this.catalog.updateInventoryVariant(variantId, body) };
  }

  @Post('inventory/:id/restock')
  async restockInventory(
    @Param('id') id: string,
    @Body()
    body: {
      quantityToAdd?: number;
      addQuantity?: number;
      supplierId?: string;
      referenceNumber?: string;
      notes?: string;
    },
  ) {
    const qty = Number(body.quantityToAdd ?? body.addQuantity ?? 10);
    return {
      variant: await this.catalog.restockVariant(id, qty, body.notes, body.supplierId, body.referenceNumber),
    };
  }

  // Promotions
  @Get('promotions')
  listPromotions(
    @Query('type') type?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.catalog.listPromotions({ type, status, search });
  }

  @Post('promotions')
  async createPromotion(@Body() body: Record<string, unknown>) {
    return { promotion: await this.catalog.createPromotion(body) };
  }

  @Post('promos')
  async createPromoCompat(@Body() body: Record<string, unknown>) {
    return { promo: await this.catalog.createPromotion(body) };
  }

  @Patch('promotions/:id')
  async updatePromotion(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { promotion: await this.catalog.updatePromotion(id, body) };
  }

  @Patch('promotions/:id/status')
  async updatePromotionStatus(@Param('id') id: string, @Body() body: { isActive?: boolean }) {
    return { promotion: await this.catalog.updatePromotion(id, body) };
  }

  @Patch('promos/:id/toggle')
  async togglePromoCompat(@Param('id') id: string) {
    return { promo: await this.catalog.updatePromotion(id, {}) };
  }

  @Post('promotions/:id/duplicate')
  async duplicatePromotion(@Param('id') id: string) {
    return { promotion: await this.catalog.duplicatePromotion(id) };
  }

  @Delete('promotions/:id')
  deletePromotion(@Param('id') id: string) {
    return this.catalog.deletePromotion(id);
  }

  // Reviews
  @Get('reviews')
  listReviews(
    @Query('status') status?: string,
    @Query('rating') rating?: string,
    @Query('productId') productId?: string,
    @Query('verifiedOnly') verifiedOnly?: string,
    @Query('withMedia') withMedia?: string,
    @Query('search') search?: string,
  ) {
    return this.catalog.listReviews({
      status,
      rating,
      productId,
      verifiedOnly,
      withMedia,
      search,
    });
  }

  @Patch('reviews/settings')
  async updateReviewSettings(@Body() body: Record<string, unknown>) {
    const settings = await this.adminService.updateSettings({ reviewSettings: body });
    return { settings: settings.reviewSettings };
  }

  @Patch('reviews/:id/status')
  async updateReviewStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { status?: string },
  ) {
    return { review: await this.catalog.updateReview(id, body) };
  }

  @Patch('reviews/:id')
  async updateReview(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { status?: string; comment?: string; rating?: number },
  ) {
    return { review: await this.catalog.updateReview(id, body) };
  }

  @Delete('reviews/:id')
  deleteReview(@Param('id', ParseIntPipe) id: number) {
    return this.catalog.deleteReview(id);
  }

  // Orders
  @Get('orders')
  listOrders(
    @Query('status') status?: string,
    @Query('paymentStatus') paymentStatus?: string,
    @Query('fulfillmentStatus') fulfillmentStatus?: string,
    @Query('supplierId') supplierId?: string,
    @Query('range') range?: string,
    @Query('search') search?: string,
  ) {
    return this.ops.listOrders({ status, paymentStatus, fulfillmentStatus, supplierId, range, search });
  }

  @Get('orders/:id')
  async getOrder(@Param('id') id: string) {
    return { order: await this.ops.getOrderById(id) };
  }

  @Post('orders')
  async createOrder(@Body() body: Record<string, unknown>) {
    return { order: await this.ops.createManualOrder(body) };
  }

  @Patch('orders/:id/fulfillment')
  async updateFulfillment(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { order: await this.ops.updateOrderFulfillment(id, body) };
  }

  @Post('orders/:id/reconcile')
  async reconcileOrder(
    @Param('id') id: string,
    @Body() body: { razorpayPaymentId?: string; eventId?: string },
  ) {
    return { order: await this.ops.reconcileOrder(id, body) };
  }

  // Customers
  @Get('customers')
  listCustomers(
    @Query('segment') segment?: string,
    @Query('status') status?: string,
    @Query('tier') tier?: string,
    @Query('joinedRange') joinedRange?: string,
    @Query('search') search?: string,
  ) {
    return this.ops.listCustomers({ segment, status, tier, joinedRange, search });
  }

  @Get('customers/:id')
  getCustomer(@Param('id') id: string) {
    return this.ops.getCustomerDetail(id);
  }

  @Post('customers')
  async createCustomer(@Body() body: { name?: string; email?: string; phone?: string }) {
    return { customer: await this.ops.createCustomer(body) };
  }

  @Patch('customers/:id')
  async updateCustomer(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { customer: await this.ops.updateCustomer(id, body) };
  }

  @Delete('customers/:id')
  deleteCustomer(@Param('id') id: string) {
    return this.ops.deleteCustomer(id);
  }

  // Suppliers
  @Get('suppliers')
  listSuppliers(
    @Query('segment') segment?: string,
    @Query('status') status?: string,
    @Query('tier') tier?: string,
    @Query('minRating') minRating?: string,
    @Query('search') search?: string,
  ) {
    return this.ops.listSuppliers({ segment, status, tier, minRating, search });
  }

  @Post('suppliers')
  async createSupplier(@Body() body: Record<string, unknown>) {
    return { supplier: await this.ops.createSupplier(body) };
  }

  @Post('suppliers/dispatch')
  async dispatchSupplier(
    @Body() body: { orderId: string; supplierId: string; channel?: string; notes?: string },
  ) {
    return { dispatch: await this.ops.dispatchToSupplier(body) };
  }

  @Patch('suppliers/:id')
  async updateSupplier(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { supplier: await this.ops.updateSupplier(id, body) };
  }

  @Patch('suppliers/:id/status')
  async updateSupplierStatus(@Param('id') id: string, @Body() body: { isActive?: boolean }) {
    return { supplier: await this.ops.updateSupplier(id, body) };
  }

  // Returns
  @Get('returns')
  listReturns(
    @Query('status') status?: string,
    @Query('requestType') requestType?: string,
    @Query('range') range?: string,
    @Query('search') search?: string,
  ) {
    return this.ops.listReturns({ status, requestType, range, search });
  }

  @Patch('returns/policy')
  async updateReturnPolicy(@Body() body: Record<string, unknown>) {
    const settings = await this.adminService.updateSettings({ returnPolicy: body });
    return { policy: settings.returnPolicy };
  }

  @Post('returns')
  async createReturn(@Body() body: Record<string, unknown>) {
    return { returnRequest: await this.ops.createReturn(body) };
  }

  @Patch('returns/:id/status')
  async updateReturnStatus(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { returnRequest: await this.ops.updateReturn(id, body) };
  }

  @Patch('returns/:id')
  async updateReturn(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { returnRequest: await this.ops.updateReturn(id, body) };
  }

  @Delete('returns/:id')
  deleteReturn(@Param('id') id: string) {
    return this.ops.deleteReturn(id);
  }

  // Shipping
  @Get('shipping')
  getShipping() {
    return this.ops.getShipping();
  }

  @Post('shipping/zones')
  async createShippingZone(@Body() body: Record<string, unknown>) {
    return { zone: await this.ops.createShippingZone(body) };
  }

  @Patch('shipping/zones/:id')
  async updateShippingZone(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { zone: await this.ops.updateShippingZone(id, body) };
  }

  @Delete('shipping/zones/:id')
  deleteShippingZone(@Param('id') id: string) {
    return this.ops.deleteShippingZone(id);
  }

  @Post('shipping/calculate')
  calculateShipping(@Body() body: { orderTotalPaise?: number; weightKg?: number; pincode?: string }) {
    return this.ops.calculateShipping(body);
  }

  @Patch('shipping/couriers/:id')
  async updateCourier(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return { courier: await this.ops.updateCourier(id, body) };
  }

  @Post('shipping/assign-awb')
  assignAwb(@Body() body: { orderIds?: string[]; courierId?: string }) {
    return this.ops.assignAwb(body.orderIds ?? [], body.courierId);
  }

  // Abandoned Carts
  @Get('abandoned-carts')
  listAbandonedCarts(
    @Query('status') status?: string,
    @Query('range') range?: string,
    @Query('search') search?: string,
  ) {
    return this.ops.listAbandonedCarts({ status, range, search });
  }

  @Get('abandoned-carts/:id')
  async getAbandonedCart(@Param('id') id: string) {
    return { cart: await this.ops.getAbandonedCartById(id) };
  }

  @Post('abandoned-carts/:id/remind')
  remindAbandonedCart(@Param('id') id: string) {
    return this.ops.remindAbandonedCart(id);
  }
}
