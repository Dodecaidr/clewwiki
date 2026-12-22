ALTER TABLE "agent_tokens" ADD COLUMN "binding" text DEFAULT 'standalone' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_tokens" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "can_create_spaces" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "can_connect_agents" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "space_members" ADD COLUMN "role" text DEFAULT 'editor' NOT NULL;--> statement-breakpoint
ALTER TABLE "spaces" ADD COLUMN "default_role" text DEFAULT 'editor' NOT NULL;--> statement-breakpoint
ALTER TABLE "spaces" ADD COLUMN "created_by_token" uuid;--> statement-breakpoint
ALTER TABLE "agent_tokens" ADD CONSTRAINT "agent_tokens_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spaces" ADD CONSTRAINT "spaces_created_by_token_agent_tokens_id_fk" FOREIGN KEY ("created_by_token") REFERENCES "public"."agent_tokens"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- A token whose issuer runs the workspace today is given that person as its
-- owner: an administrator can do everything any token can, so nothing changes
-- for it now, and it stops working on the day they leave. Every other token
-- (issuer gone, or since demoted) stays exactly as it was.
UPDATE "agent_tokens" AS t
SET "binding" = 'owner', "owner_id" = t."created_by"
FROM "memberships" AS m
WHERE m."user_id" = t."created_by"
  AND m."workspace_id" = t."workspace_id"
  AND m."role" = 'admin'
  AND t."revoked_at" IS NULL;
