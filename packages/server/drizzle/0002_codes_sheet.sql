CREATE TYPE "public"."code_kind" AS ENUM('supplier', 'cash', 'account', 'rep', 'place', 'driver');--> statement-breakpoint
ALTER TYPE "public"."price_unit" ADD VALUE 'm3';--> statement-breakpoint
ALTER TYPE "public"."price_unit" ADD VALUE 'ton';--> statement-breakpoint
ALTER TYPE "public"."price_unit" ADD VALUE 'piece';--> statement-breakpoint
ALTER TYPE "public"."price_unit" ADD VALUE 'trip';--> statement-breakpoint
CREATE TABLE "codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "code_kind" NOT NULL,
	"name" text NOT NULL,
	"name_key" text NOT NULL,
	"group_name" text DEFAULT '' NOT NULL,
	"phone1" text,
	"phone2" text,
	"notes" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"project_id" uuid,
	"name" text DEFAULT '' NOT NULL,
	"role" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "name_aliases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"alias_key" text NOT NULL,
	"alias" text NOT NULL,
	"target_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "customers_name_uq";--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "name_key" text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE "customers" SET "name_key" = lower(regexp_replace(btrim("name"), '\s+', ' ', 'g'));--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "name_key" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "phone1" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "phone2" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "rep" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "name_key" text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE "items" SET "name_key" = lower(regexp_replace(btrim("name"), '\s+', ' ', 'g'));--> statement-breakpoint
ALTER TABLE "items" ALTER COLUMN "name_key" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "group_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "notes" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "codes_kind_name_key_uq" ON "codes" USING btree ("kind","name_key");--> statement-breakpoint
CREATE INDEX "codes_kind_idx" ON "codes" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "contacts_customer_idx" ON "contacts" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "contacts_project_idx" ON "contacts" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "name_aliases_kind_key_uq" ON "name_aliases" USING btree ("kind","alias_key");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_name_key_uq" ON "customers" USING btree ("name_key");--> statement-breakpoint
CREATE UNIQUE INDEX "items_name_key_uq" ON "items" USING btree ("name_key");