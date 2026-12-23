ALTER TABLE "mentions" DROP CONSTRAINT "mentions_one_source";--> statement-breakpoint
ALTER TABLE "mentions" ADD COLUMN "page_id" uuid;--> statement-breakpoint
ALTER TABLE "mentions" ADD COLUMN "page_version" integer;--> statement-breakpoint
ALTER TABLE "mentions" ADD COLUMN "review_id" uuid;--> statement-breakpoint
ALTER TABLE "mentions" ADD CONSTRAINT "mentions_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mentions" ADD CONSTRAINT "mentions_review_id_page_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."page_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mentions_page_actor_key" ON "mentions" USING btree ("page_id","actor_type","actor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mentions_review_actor_key" ON "mentions" USING btree ("review_id","actor_type","actor_id");--> statement-breakpoint
ALTER TABLE "mentions" ADD CONSTRAINT "mentions_page_version" CHECK (("mentions"."page_id" is null) = ("mentions"."page_version" is null));--> statement-breakpoint
ALTER TABLE "mentions" ADD CONSTRAINT "mentions_one_source" CHECK (num_nonnulls("mentions"."message_id", "mentions"."comment_id", "mentions"."page_id", "mentions"."review_id") = 1);