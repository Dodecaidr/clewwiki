ALTER TABLE "pages" drop column "search_vector";--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('russian', translate(coalesce("title", ''), 'Ёё', 'Ее')), 'A') || setweight(to_tsvector('russian', translate(coalesce("summary", ''), 'Ёё', 'Ее')), 'B') || setweight(to_tsvector('russian', translate(coalesce("body", ''), 'Ёё', 'Ее')), 'C')) STORED;--> statement-breakpoint
-- Dropping the column took its index with it.
CREATE INDEX "pages_search_idx" ON "pages" USING gin ("search_vector");
