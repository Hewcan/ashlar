CREATE TYPE "public"."sprint_carryover" AS ENUM('next_sprint', 'backlog');--> statement-breakpoint
CREATE TYPE "public"."sprint_status" AS ENUM('planned', 'active', 'closed');--> statement-breakpoint
CREATE TABLE "sprints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"board_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" "sprint_status" NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"summary" jsonb,
	CONSTRAINT "sprints_board_start_unique" UNIQUE("board_id","starts_at")
);
--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "sprints_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "sprint_carryover" "sprint_carryover" DEFAULT 'next_sprint' NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "sprint_start_day" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "sprint_start_time" text DEFAULT '00:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "sprint_id" uuid;--> statement-breakpoint
ALTER TABLE "sprints" ADD CONSTRAINT "sprints_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sprints_one_active" ON "sprints" USING btree ("board_id") WHERE "sprints"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "sprints_one_planned" ON "sprints" USING btree ("board_id") WHERE "sprints"."status" = 'planned';--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_sprint_id_sprints_id_fk" FOREIGN KEY ("sprint_id") REFERENCES "public"."sprints"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tasks_sprint_idx" ON "tasks" USING btree ("sprint_id");