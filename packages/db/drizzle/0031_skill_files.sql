CREATE TABLE "skill_files" (
	"skill_id" uuid NOT NULL,
	"path" text NOT NULL,
	"data" "bytea" NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	CONSTRAINT "skill_files_skill_id_path_pk" PRIMARY KEY("skill_id","path"),
	CONSTRAINT "skill_files_path_length" CHECK (char_length("skill_files"."path") between 1 and 400),
	CONSTRAINT "skill_files_size" CHECK ("skill_files"."size" <= 1048576)
);
--> statement-breakpoint
ALTER TABLE "skill_files" ADD CONSTRAINT "skill_files_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;