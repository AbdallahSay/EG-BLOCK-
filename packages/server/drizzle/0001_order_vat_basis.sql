ALTER TABLE "supply_orders" ADD COLUMN "prices_include_vat" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "supply_orders" ADD COLUMN "vat_bp" integer DEFAULT 1400 NOT NULL;