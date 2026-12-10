import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guards.js';
import type { AuthenticatedRequest } from '../auth/auth.guards.js';
import { ProductsService } from './products.service.js';
import type { ProductQueryParams } from './products.service.js';

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  async getProducts(@Query() query: ProductQueryParams) {
    return this.productsService.listProducts(query);
  }

  @Get('id/:id')
  async getProductById(@Param('id') id: string) {
    const product = await this.productsService.getProductById(id);
    return { product };
  }

  @Get(':slug')
  async getProduct(@Param('slug') slug: string) {
    const product = await this.productsService.getProductBySlug(slug);
    return { product };
  }

  @Post(':slug/reviews')
  @UseGuards(JwtAuthGuard)
  async postReview(
    @Param('slug') slug: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: { rating?: number; comment?: string },
  ) {
    const product = await this.productsService.addReview(slug, req.authUser!, body);
    return { product };
  }
}
