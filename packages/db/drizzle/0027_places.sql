DROP INDEX "page_files_page_name_key";--> statement-breakpoint
ALTER TABLE "page_files" ALTER COLUMN "page_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "page_files" ADD COLUMN "space_id" uuid;--> statement-breakpoint
ALTER TABLE "page_files" ADD COLUMN "folder" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "page_files" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "page_files" ADD COLUMN "deleted_by_type" "actor_type";--> statement-breakpoint
ALTER TABLE "page_files" ADD COLUMN "deleted_by_id" text;--> statement-breakpoint
ALTER TABLE "page_files" ADD COLUMN "deleted_by_label" text;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "deleted_by_type" "actor_type";--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "deleted_by_id" text;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "position" integer;--> statement-breakpoint
ALTER TABLE "page_files" ADD CONSTRAINT "page_files_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "page_files_space_name_key" ON "page_files" USING btree ("space_id",lower("folder"),lower("name")) WHERE "page_files"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "page_files_page_name_key" ON "page_files" USING btree ("page_id",lower("name")) WHERE "page_files"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "page_files" ADD CONSTRAINT "page_files_one_home" CHECK (("page_files"."page_id" is null) <> ("page_files"."space_id" is null));--> statement-breakpoint
ALTER TABLE "page_files" ADD CONSTRAINT "page_files_folder" CHECK (char_length("page_files"."folder") <= 300 and ("page_files"."folder" = '' or "page_files"."page_id" is null));--> statement-breakpoint
-- Who put a page in the trash before this was a column: the audit log knows.
UPDATE "pages" p SET "deleted_by_type" = a."actor_type", "deleted_by_id" = a."actor_id"
FROM (
  SELECT DISTINCT ON ("target") "target", "actor_type", "actor_id" FROM "audit_log"
  WHERE "action" = 'page.deleted' ORDER BY "target", "created_at" DESC
) a
WHERE p."deleted_at" IS NOT NULL AND a."target" = p."id"::text;
