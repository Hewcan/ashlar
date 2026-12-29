ALTER TYPE "public"."activity_action" ADD VALUE 'deleted';--> statement-breakpoint
ALTER TYPE "public"."activity_action" ADD VALUE 'restored';--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "deleted_at" timestamp with time zone;
