ALTER TABLE "page_revisions" ADD COLUMN "path" text;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD COLUMN "moved_from" text;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD COLUMN "restored_from" integer;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD COLUMN "contributors" jsonb;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD COLUMN "lines_added" integer;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD COLUMN "lines_removed" integer;