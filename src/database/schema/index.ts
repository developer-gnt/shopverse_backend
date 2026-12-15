import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('customer'),
  phone: text('phone'),
  status: text('status').notNull().default('active'),
  tier: text('tier').notNull().default('New'),
  avatarUrl: text('avatar_url'),
  timezone: text('timezone'),
  language: text('language'),
  bio: text('bio'),
  twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
  loginCount: integer('login_count').notNull().default(0),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const categories = pgTable('categories', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  descriptor: text('descriptor').notNull(),
  description: text('description'),
  productCount: integer('product_count').notNull().default(0),
  imageSrc: text('image_src'),
  visualType: text('visual_type').notNull().default('more-grid'),
  showInHomeRow: boolean('show_in_home_row').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  parentId: text('parent_id'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const products = pgTable('products', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull(),
  categoryId: text('category_id'),
  categorySlug: text('category_slug').notNull(),
  categoryName: text('category_name').notNull(),
  subcategory: text('subcategory').notNull(),
  brand: text('brand').notNull(),
  pricePaise: integer('price_paise').notNull(),
  mrpPaise: integer('mrp_paise').notNull(),
  gstRatePct: real('gst_rate_pct').notNull().default(18),
  rating: real('rating').notNull().default(4.5),
  reviewCount: integer('review_count').notNull().default(0),
  inStock: boolean('in_stock').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  isArchived: boolean('is_archived').notNull().default(false),
  isFeatured: boolean('is_featured').notNull().default(false),
  isBestSeller: boolean('is_best_seller').notNull().default(false),
  isNewArrival: boolean('is_new_arrival').notNull().default(false),
  isTrending: boolean('is_trending').notNull().default(false),
  imageSrc: text('image_src'),
  images: jsonb('images').$type<string[]>().notNull().default([]),
  visualType: text('visual_type').notNull().default('image'),
  features: jsonb('features').$type<string[]>().notNull().default([]),
  description: text('description').notNull(),
  variants: jsonb('variants')
    .$type<Array<{ id: string; name: string; colorHex: string }>>()
    .notNull()
    .default([]),
  specs: jsonb('specs')
    .$type<Array<{ label: string; value: string }>>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const productVariants = pgTable('product_variants', {
  id: text('id').primaryKey(),
  productId: text('product_id').notNull(),
  sku: text('sku').notNull(),
  supplierSku: text('supplier_sku').notNull().default(''),
  supplierId: text('supplier_id').notNull().default(''),
  supplierName: text('supplier_name').notNull().default(''),
  size: text('size').notNull().default('Standard'),
  color: text('color').notNull().default('Default'),
  mrpPaise: integer('mrp_paise').notNull(),
  sellingPricePaise: integer('selling_price_paise').notNull(),
  supplierCostPaise: integer('supplier_cost_paise').notNull().default(0),
  isAvailable: boolean('is_available').notNull().default(true),
  stockQuantity: integer('stock_quantity').notNull().default(25),
  minStockThreshold: integer('min_stock_threshold').notNull().default(5),
  lastStockQuantity: integer('last_stock_quantity').notNull().default(25),
  outOfStockSince: timestamp('out_of_stock_since'),
  imageUrl: text('image_url').notNull().default(''),
  lastAvailabilityUpdate: timestamp('last_availability_update').defaultNow().notNull(),
}, (t) => [
  index('product_variants_product_id_idx').on(t.productId),
  index('product_variants_sku_idx').on(t.sku),
]);

export const productReviews = pgTable('product_reviews', {
  id: serial('id').primaryKey(),
  productId: text('product_id').notNull(),
  userId: text('user_id').notNull(),
  author: text('author').notNull(),
  customerEmail: text('customer_email'),
  sku: text('sku'),
  verifiedPurchase: boolean('verified_purchase').notNull().default(true),
  rating: integer('rating').notNull(),
  comment: text('comment').notNull(),
  mediaUrls: jsonb('media_urls').$type<string[]>().notNull().default([]),
  status: text('status').notNull().default('published'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  index('product_reviews_product_id_idx').on(t.productId),
]);

export const cartItems = pgTable('cart_items', {
  id: serial('id').primaryKey(),
  userId: text('user_id').notNull(),
  productId: text('product_id').notNull(),
  variantName: text('variant_name').notNull(),
  quantity: integer('quantity').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  index('cart_items_user_id_idx').on(t.userId),
]);

export const wishlistItems = pgTable('wishlist_items', {
  id: serial('id').primaryKey(),
  userId: text('user_id').notNull(),
  productId: text('product_id').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [
  index('wishlist_items_user_id_idx').on(t.userId),
]);

export const savedAddresses = pgTable('saved_addresses', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  address: text('address').notNull(),
  city: text('city').notNull(),
  state: text('state').notNull(),
  pincode: text('pincode').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [
  index('saved_addresses_user_id_idx').on(t.userId),
]);

export const promoCodes = pgTable('promo_codes', {
  id: text('id').primaryKey(),
  name: text('name'),
  code: text('code').notNull().unique(),
  type: text('type').notNull().default('coupon'),
  description: text('description').notNull().default(''),
  discountType: text('discount_type').notNull(),
  discountValue: integer('discount_value').notNull(),
  minOrderPaise: integer('min_order_paise').notNull().default(0),
  usedCount: integer('used_count').notNull().default(0),
  usageLimit: integer('usage_limit'),
  discountGivenPaise: integer('discount_given_paise').notNull().default(0),
  startsAt: timestamp('starts_at').defaultNow().notNull(),
  endsAt: timestamp('ends_at'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const orders = pgTable('orders', {
  id: text('id').primaryKey(),
  orderNumber: text('order_number').notNull().unique(),
  userId: text('user_id'),
  customerName: text('customer_name'),
  customerEmail: text('customer_email'),
  customerAvatarUrl: text('customer_avatar_url'),
  shippingAddress: jsonb('shipping_address')
    .$type<Record<string, unknown>>()
    .notNull(),
  paymentMethod: text('payment_method').notNull(),
  paymentGateway: text('payment_gateway').notNull().default('Razorpay'),
  paymentStatus: text('payment_status').notNull().default('pending'),
  fulfillmentStatus: text('fulfillment_status').notNull().default('awaiting_payment'),
  razorpayOrderId: text('razorpay_order_id').notNull(),
  razorpayPaymentId: text('razorpay_payment_id'),
  subtotalPaise: integer('subtotal_paise').notNull(),
  gstPaise: integer('gst_paise').notNull().default(0),
  discountPaise: integer('discount_paise').notNull().default(0),
  shippingPaise: integer('shipping_paise').notNull().default(0),
  totalPaise: integer('total_paise').notNull(),
  appliedPromoCode: text('applied_promo_code'),
  supplierId: text('supplier_id'),
  supplierName: text('supplier_name'),
  supplierReference: text('supplier_reference'),
  trackingNumber: text('tracking_number'),
  trackingUrl: text('tracking_url'),
  trackingEmailSentAt: timestamp('tracking_email_sent_at'),
  carrierName: text('carrier_name'),
  timeline: jsonb('timeline')
    .$type<Array<{ id: string; status: string; note: string; actorName: string; createdAt: string }>>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  index('orders_user_id_idx').on(t.userId),
  index('orders_razorpay_order_id_idx').on(t.razorpayOrderId),
]);

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: text('order_id').notNull(),
  productId: text('product_id').notNull(),
  variantId: text('variant_id'),
  title: text('title').notNull(),
  variantName: text('variant_name').notNull(),
  sku: text('sku'),
  supplierSku: text('supplier_sku'),
  supplierId: text('supplier_id'),
  supplierName: text('supplier_name'),
  imageUrl: text('image_url'),
  quantity: integer('quantity').notNull(),
  mrpPaise: integer('mrp_paise'),
  unitPricePaise: integer('unit_price_paise').notNull(),
  supplierCostPaise: integer('supplier_cost_paise').notNull().default(0),
  gstRatePct: real('gst_rate_pct').notNull().default(18),
}, (t) => [
  index('order_items_order_id_idx').on(t.orderId),
]);

export const webhookEvents = pgTable('webhook_events', {
  eventId: text('event_id').primaryKey(),
  eventType: text('event_type').notNull(),
  razorpayOrderId: text('razorpay_order_id'),
  processedAt: timestamp('processed_at').defaultNow().notNull(),
});

export const suppliers = pgTable('suppliers', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  contactName: text('contact_name').notNull().default(''),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  city: text('city').notNull().default('Mumbai'),
  category: text('category').notNull(),
  dispatchMode: text('dispatch_mode').notNull().default('manual'),
  apiEndpoint: text('api_endpoint'),
  tier: text('tier').notNull().default('Standard'),
  commissionPct: real('commission_pct').notNull().default(10),
  rating: real('rating').notNull().default(4.5),
  brandColor: text('brand_color').notNull().default('#A3E635'),
  status: text('status').notNull().default('active'),
  isActive: boolean('is_active').notNull().default(true),
  leadTimeDays: integer('lead_time_days').notNull().default(3),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supplierDispatches = pgTable('supplier_dispatches', {
  id: text('id').primaryKey(),
  orderId: text('order_id').notNull(),
  orderNumber: text('order_number').notNull(),
  supplierId: text('supplier_id').notNull(),
  supplierName: text('supplier_name').notNull(),
  supplierOrderId: text('supplier_order_id').notNull(),
  channel: text('channel').notNull().default('manual'),
  poNumber: text('po_number').notNull(),
  itemCount: integer('item_count').notNull().default(1),
  totalSupplierCostPaise: integer('total_supplier_cost_paise').notNull().default(0),
  notes: text('notes'),
  dispatchedBy: text('dispatched_by').notNull().default('Admin'),
  dispatchedAt: timestamp('dispatched_at').defaultNow().notNull(),
});

export const returns = pgTable('returns', {
  id: text('id').primaryKey(),
  requestNumber: text('request_number'),
  orderId: text('order_id').notNull(),
  orderNumber: text('order_number').notNull(),
  customerId: text('customer_id'),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone'),
  productId: text('product_id'),
  productTitle: text('product_title'),
  sku: text('sku'),
  productImageUrl: text('product_image_url'),
  reason: text('reason').notNull(),
  requestType: text('request_type').notNull().default('return'),
  status: text('status').notNull().default('requested'),
  refundAmountPaise: integer('refund_amount_paise').notNull().default(0),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const stockMovements = pgTable('stock_movements', {
  id: serial('id').primaryKey(),
  productId: text('product_id').notNull(),
  variantId: text('variant_id'),
  productTitle: text('product_title'),
  sku: text('sku'),
  movementType: text('movement_type').notNull().default('adjustment'),
  previousQuantity: integer('previous_quantity').notNull().default(0),
  delta: integer('delta').notNull(),
  updatedQuantity: integer('updated_quantity').notNull().default(0),
  referenceNumber: text('reference_number'),
  reason: text('reason').notNull(),
  updatedBy: text('updated_by').notNull().default('Admin'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [
  index('stock_movements_variant_id_idx').on(t.variantId),
]);

export const shippingZones = pgTable('shipping_zones', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  zoneType: text('zone_type').notNull().default('domestic'),
  regions: jsonb('regions').$type<string[]>().notNull().default([]),
  pincodePrefixes: jsonb('pincode_prefixes').$type<string[]>().notNull().default([]),
  rateType: text('rate_type').notNull().default('flat'),
  flatRatePaise: integer('flat_rate_paise').notNull().default(7900),
  perKgRatePaise: integer('per_kg_rate_paise').notNull().default(4000),
  freeShippingThresholdPaise: integer('free_shipping_threshold_paise'),
  estimatedDays: text('estimated_days').notNull().default('3-5 business days'),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const courierPartners = pgTable('courier_partners', {
  id: text('id').primaryKey(),
  provider: text('provider').notNull(),
  displayName: text('display_name').notNull(),
  mode: text('mode').notNull().default('manual'),
  apiConfigured: boolean('api_configured').notNull().default(false),
  defaultService: text('default_service').notNull().default('Standard Surface'),
  trackingUrlTemplate: text('tracking_url_template').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  isDefault: boolean('is_default').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const abandonedCarts = pgTable('abandoned_carts', {
  id: text('id').primaryKey(),
  sessionId: text('session_id').notNull(),
  customerId: text('customer_id'),
  customerName: text('customer_name').notNull(),
  customerEmail: text('customer_email').notNull(),
  customerPhone: text('customer_phone').notNull().default(''),
  customerType: text('customer_type').notNull().default('guest'),
  recoveryToken: text('recovery_token').notNull(),
  status: text('status').notNull().default('abandoned'),
  items: jsonb('items').$type<Array<Record<string, unknown>>>().notNull().default([]),
  subtotalPaise: integer('subtotal_paise').notNull().default(0),
  discountPaise: integer('discount_paise').notNull().default(0),
  shippingPaise: integer('shipping_paise').notNull().default(0),
  taxPaise: integer('tax_paise').notNull().default(0),
  totalPaise: integer('total_paise').notNull().default(0),
  recoveredOrderId: text('recovered_order_id'),
  recoveredOrderNumber: text('recovered_order_number'),
  recoveredAmountPaise: integer('recovered_amount_paise'),
  reminders: jsonb('reminders').$type<Array<Record<string, unknown>>>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  lastActivityAt: timestamp('last_activity_at').defaultNow().notNull(),
  abandonedAt: timestamp('abandoned_at'),
  recoveredAt: timestamp('recovered_at'),
  expiredAt: timestamp('expired_at'),
});

export const generatedReports = pgTable('generated_reports', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  dateRangeLabel: text('date_range_label').notNull(),
  rangeKey: text('range_key').notNull().default('30d'),
  generatedAt: timestamp('generated_at').defaultNow().notNull(),
  status: text('status').notNull().default('Completed'),
});

export const storeSettings = pgTable('store_settings', {
  id: text('id').primaryKey(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const activityLogs = pgTable('activity_logs', {
  id: text('id').primaryKey(),
  actor: text('actor').notNull(),
  action: text('action').notNull(),
  target: text('target').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const complaints = pgTable('complaints', {
  id: text('id').primaryKey(),
  ticketNumber: text('ticket_number').notNull().unique(),
  customerName: text('customer_name').notNull(),
  customerEmail: text('customer_email').notNull(),
  orderNumber: text('order_number'),
  category: text('category').notNull().default('General Inquiry'),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('open'),
  priority: text('priority').notNull().default('medium'),
  adminNotes: text('admin_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  index('complaints_status_idx').on(t.status),
  index('complaints_created_at_idx').on(t.createdAt),
]);
