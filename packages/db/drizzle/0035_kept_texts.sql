CREATE TABLE "former_members" (
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"removed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "former_members_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "page_unsaved_texts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"page_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"base_version" integer NOT NULL,
	"state" "bytea" NOT NULL,
	"typed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "page_unsaved_texts_size" CHECK (octet_length("page_unsaved_texts"."state") <= 33554432)
);
--> statement-breakpoint
CREATE TABLE "skill_blobs" (
	"skill_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"data" "bytea" NOT NULL,
	CONSTRAINT "skill_blobs_skill_id_sha256_pk" PRIMARY KEY("skill_id","sha256")
);
--> statement-breakpoint
CREATE TABLE "skill_revisions" (
	"skill_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"body" text NOT NULL,
	"version" text,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"restored_from" integer,
	"author_type" "actor_type" NOT NULL,
	"author_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skill_revisions_skill_id_number_pk" PRIMARY KEY("skill_id","number")
);
--> statement-breakpoint
ALTER TABLE "former_members" ADD CONSTRAINT "former_members_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_unsaved_texts" ADD CONSTRAINT "page_unsaved_texts_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_unsaved_texts" ADD CONSTRAINT "page_unsaved_texts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_blobs" ADD CONSTRAINT "skill_blobs_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_revisions" ADD CONSTRAINT "skill_revisions_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "page_unsaved_texts_page_idx" ON "page_unsaved_texts" USING btree ("page_id","typed_at");--> statement-breakpoint
CREATE INDEX "page_unsaved_texts_workspace_idx" ON "page_unsaved_texts" USING btree ("workspace_id");--> statement-breakpoint
-- Every skill starts its history with what it is now.
INSERT INTO "skill_blobs" ("skill_id", "sha256", "data")
SELECT DISTINCT ON ("skill_id", "sha256") "skill_id", "sha256", "data" FROM "skill_files";--> statement-breakpoint
INSERT INTO "skill_revisions" ("skill_id", "number", "slug", "name", "description", "body", "version", "tags", "files", "author_type", "author_id", "created_at")
SELECT s."id", 1, s."slug", s."name", s."description", s."body", s."version", s."tags",
  coalesce((SELECT jsonb_agg(jsonb_build_object('path', f."path", 'size', f."size", 'sha256', f."sha256") ORDER BY f."path") FROM "skill_files" f WHERE f."skill_id" = s."id"), '[]'::jsonb),
  s."updated_by_type", s."updated_by_id", s."updated_at"
FROM "skills" s;--> statement-breakpoint
-- People removed earlier: a comment still carries the name of whoever wrote it.
INSERT INTO "former_members" ("workspace_id", "user_id", "name")
SELECT DISTINCT ON (c."workspace_id", c."author_id") c."workspace_id", c."author_id", c."author_label"
FROM "page_comments" c
WHERE c."author_type" = 'user' AND c."author_label" <> '' AND NOT EXISTS (SELECT 1 FROM "user" u WHERE u."id" = c."author_id")
ORDER BY c."workspace_id", c."author_id", c."created_at" DESC;
