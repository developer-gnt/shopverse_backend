CREATE TABLE "abandoned_carts" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" text NOT NULL,
	"customer_id" text,
	"customer_name" text NOT NULL,
	"customer_email" text NOT NULL,
	"customer_phone" text DEFAULT '' NOT NULL,
	"customer_type" text DEFAULT 'guest' NOT NULL,
	"recovery_token" text NOT NULL,
	"status" text DEFAULT 'abandoned' NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subtotal_paise" integer DEFAULT 0 NOT NULL,
	"discount_paise" integer DEFAULT 0 NOT NULL,
	"shipping_paise" integer DEFAULT 0 NOT NULL,
	"tax_paise" integer DEFAULT 0 NOT NULL,
	"total_paise" integer DEFAULT 0 NOT NULL,
	"recovered_order_id" text,
	"recovered_order_number" text,
	"recovered_amount_paise" integer,
	"reminders" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"last_activity_at" timestamp DEFAULT now() NOT NULL,
	"abandoned_at" timestamp,
	"recovered_at" timestamp,
	"expired_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "activity_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "courier_partners" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"display_name" text NOT NULL,
	"mode" text DEFAULT 'manual' NOT NULL,
	"api_configured" boolean DEFAULT false NOT NULL,
	"default_service" text DEFAULT 'Standard Surface' NOT NULL,
	"tracking_url_template" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "generated_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"date_range_label" text NOT NULL,
	"range_key" text DEFAULT '30d' NOT NULL,
	"generated_at" timestamp DEFAULT now() NOT NULL,
	"status" text DEFAULT 'Completed' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_variants" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"sku" text NOT NULL,
	"supplier_sku" text DEFAULT '' NOT NULL,
	"supplier_id" text DEFAULT '' NOT NULL,
	"supplier_name" text DEFAULT '' NOT NULL,
	"size" text DEFAULT 'Standard' NOT NULL,
	"color" text DEFAULT 'Default' NOT NULL,
	"mrp_paise" integer NOT NULL,
	"selling_price_paise" integer NOT NULL,
	"supplier_cost_paise" integer DEFAULT 0 NOT NULL,
	"is_available" boolean DEFAULT true NOT NULL,
	"stock_quantity" integer DEFAULT 25 NOT NULL,
	"min_stock_threshold" integer DEFAULT 5 NOT NULL,
	"last_stock_quantity" integer DEFAULT 25 NOT NULL,
	"out_of_stock_since" timestamp,
	"image_url" text DEFAULT '' NOT NULL,
	"last_availability_update" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shipping_zones" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"zone_type" text DEFAULT 'domestic' NOT NULL,
	"regions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pincode_prefixes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rate_type" text DEFAULT 'flat' NOT NULL,
	"flat_rate_paise" integer DEFAULT 7900 NOT NULL,
	"per_kg_rate_paise" integer DEFAULT 4000 NOT NULL,
	"free_shipping_threshold_paise" integer,
	"estimated_days" text DEFAULT '3-5 business days' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_dispatches" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"order_number" text NOT NULL,
	"supplier_id" text NOT NULL,
	"supplier_name" text NOT NULL,
	"supplier_order_id" text NOT NULL,
	"channel" text DEFAULT 'manual' NOT NULL,
	"po_number" text NOT NULL,
	"item_count" integer DEFAULT 1 NOT NULL,
	"total_supplier_cost_paise" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"dispatched_by" text DEFAULT 'Admin' NOT NULL,
	"dispatched_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "parent_id" text;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "variant_id" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "sku" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "supplier_sku" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "supplier_id" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "supplier_name" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "image_url" text;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "mrp_paise" integer;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "supplier_cost_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "gst_rate_pct" real DEFAULT 18 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_name" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_avatar_url" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "payment_gateway" text DEFAULT 'Razorpay' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "gst_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "supplier_id" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "supplier_name" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "tracking_url" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "tracking_email_sent_at" timestamp;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "timeline" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "customer_email" text;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "sku" text;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "verified_purchase" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "media_urls" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "status" text DEFAULT 'published' NOT NULL;--> statement-breakpoint
ALTER TABLE "product_reviews" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "category_id" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "gst_rate_pct" real DEFAULT 18 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "is_archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "images" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "type" text DEFAULT 'coupon' NOT NULL;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "used_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "usage_limit" integer;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "discount_given_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "starts_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "ends_at" timestamp;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "promo_codes" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "request_number" text;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "customer_id" text;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "customer_phone" text;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "product_id" text;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "product_title" text;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "sku" text;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "product_image_url" text;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "request_type" text DEFAULT 'return' NOT NULL;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "returns" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "variant_id" text;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "product_title" text;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "sku" text;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "movement_type" text DEFAULT 'adjustment' NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "previous_quantity" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "updated_quantity" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "reference_number" text;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "updated_by" text DEFAULT 'Admin' NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "contact_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "city" text DEFAULT 'Mumbai' NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "dispatch_mode" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "api_endpoint" text;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "tier" text DEFAULT 'Standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "commission_pct" real DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "rating" real DEFAULT 4.5 NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "brand_color" text DEFAULT '#A3E635' NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "tier" text DEFAULT 'New' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_url" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "timezone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "language" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "bio" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "two_factor_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "login_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_login_at" timestamp;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;