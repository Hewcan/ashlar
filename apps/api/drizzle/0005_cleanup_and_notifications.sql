ALTER TYPE "public"."activity_action" ADD VALUE 'branch_cleaned';--> statement-breakpoint
CREATE TABLE "branch_cleanups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"branch" text NOT NULL,
	"local" text NOT NULL,
	"remote" text NOT NULL,
	"reason" text,
	"actor" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"endpoint" text PRIMARY KEY NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "cleanup_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "cleanup_after_days" integer DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "cleanup_delete_unmerged" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "cleanup_time" text DEFAULT '03:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "cleanup_checked_on" date;--> statement-breakpoint
ALTER TABLE "branch_cleanups" ADD CONSTRAINT "branch_cleanups_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "branch_cleanups_task_idx" ON "branch_cleanups" USING btree ("task_id","created_at");