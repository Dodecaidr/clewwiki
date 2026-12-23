CREATE TABLE "space_folders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"space_id" uuid NOT NULL,
	"path" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "space_folders_path_length" CHECK (char_length("space_folders"."path") between 1 and 300)
);
--> statement-breakpoint
ALTER TABLE "space_folders" ADD CONSTRAINT "space_folders_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "space_folders" ADD CONSTRAINT "space_folders_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "space_folders_space_path_key" ON "space_folders" USING btree ("space_id",lower("path"));--> statement-breakpoint
-- The folders that files already name, with those above them.
INSERT INTO "space_folders" ("workspace_id", "space_id", "path")
SELECT DISTINCT ON (f."space_id", lower(p."path")) f."workspace_id", f."space_id", p."path"
FROM "page_files" f
CROSS JOIN LATERAL (
  SELECT array_to_string((string_to_array(f."folder", '/'))[1:depth], '/') AS "path"
  FROM generate_series(1, cardinality(string_to_array(f."folder", '/'))) AS depth
) p
WHERE f."space_id" IS NOT NULL AND f."folder" <> '' AND f."deleted_at" IS NULL
ORDER BY f."space_id", lower(p."path"), p."path"
ON CONFLICT DO NOTHING;
