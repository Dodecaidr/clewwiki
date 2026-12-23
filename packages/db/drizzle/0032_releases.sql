ALTER TABLE "dev_releases" ADD COLUMN "shipped_by" text;--> statement-breakpoint
ALTER TABLE "dev_releases" ADD COLUMN "ship_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "dev_releases" ADD COLUMN "shipped_items" jsonb;--> statement-breakpoint
ALTER TABLE "dev_releases" ADD COLUMN "cancelled_at" timestamp with time zone;