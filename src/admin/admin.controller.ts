import crypto from 'node:crypto';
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
  localUpload(@Body() body: { filename?: string; dataUrl?: string }) {
    const base = path.basename(body.filename || `${crypto.randomUUID()}.png`);
    if (!/\.(png|jpe?g|webp|gif)$/i.test(base)) {
      throw new BadRequestException('Only png, jpg, jpeg, webp, and gif image uploads are allowed');
    }
    if (body.dataUrl && !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(body.dataUrl)) {
      throw new BadRequestException('Invalid image dataUrl format');
    }
    const url = body.dataUrl || `/uploads/${base.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    return { url };
  }

  // Products
  @Get('products')
  listProducts(
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
  ) {
    return this.catalog.listProducts({ status, search, categoryId });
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
  listCategories(@Query('search') search?: string, @Query('status') status?: string) {
    return this.catalog.listCategories({ search, status });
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
  listInventory() {
    return this.catalog.listInventory();
  }

  @Get('inventory/history')
  getInventoryHistory() {
    return this.catalog.getStockHistory();
  }

  @Post('inventory/bulk')
  bulkUpdateInventory(@Body() body: { variantIds?: string[]; isAvailable?: boolean }) {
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
    @Body() body: { addQuantity?: number; notes?: string },
  ) {
    return { variant: await this.catalog.restockVariant(id, Number(body.addQuantity ?? 10), body.notes) };
  }

  // Promotions
  @Get('promotions')
  listPromotions() {
    return this.catalog.listPromotions();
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
  listReviews() {
    return this.catalog.listReviews();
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
  listOrders(@Query('status') status?: string, @Query('search') search?: string) {
    return this.ops.listOrders({ status, search });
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
  async reconcileOrder(@Param('id') id: string) {
    return { order: await this.ops.reconcileOrder(id) };
  }

  // Customers
  @Get('customers')
  listCustomers() {
    return this.ops.listCustomers();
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
  listSuppliers() {
    return this.ops.listSuppliers();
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
  listReturns() {
    return this.ops.listReturns();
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
  calculateShipping(@Body() body: { orderTotalPaise?: number; weightKg?: number }) {
    const total = Number(body.orderTotalPaise ?? 0);
    const shippingPaise = total >= 99900 ? 0 : 7900;
    return { shippingPaise, estimatedDays: '3-5 business days' };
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
  listAbandonedCarts() {
    return this.ops.listAbandonedCarts();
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
