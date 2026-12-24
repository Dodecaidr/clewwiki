CREATE TABLE "space_webhooks" (
	"space_id" uuid PRIMARY KEY NOT NULL,
	"url_sealed" text NOT NULL,
	"host" text NOT NULL,
	"secret_sealed" text NOT NULL,
	"topics" text[] NOT NULL,
	"locale" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"sent_until" timestamp with time zone NOT NULL,
	"tried_at" timestamp with time zone,
	"failing_since" timestamp with time zone,
	"last_error" text
);
--> statement-breakpoint
ALTER TABLE "space_webhooks" ADD CONSTRAINT "space_webhooks_space_id_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."spaces"("id") ON DELETE cascade ON UPDATE no action;