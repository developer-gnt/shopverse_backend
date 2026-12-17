import { Controller, Get, Param, Query } from '@nestjs/common';
import { CategoriesService } from './categories.service.js';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  async getCategories(@Query('parentsOnly') parentsOnly?: string) {
    return {
      categories: await this.categoriesService.listCategories({
        parentsOnly: parentsOnly === 'true',
      }),
    };
  }

  @Get('parents')
  async getParentCategories() {
    return {
      categories: await this.categoriesService.listParentCategories(),
    };
  }

  @Get(':slug/subcategories')
  async getSubcategoriesByParent(@Param('slug') slug: string) {
    return this.categoriesService.getSubcategoriesByParentSlug(slug);
  }

  @Get(':slug')
  async getCategoryBySlug(@Param('slug') slug: string) {
    return {
      category: await this.categoriesService.getCategoryBySlug(slug),
    };
  }
}
