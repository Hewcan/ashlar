-- The type is rebuilt because migrations share one transaction, where PostgreSQL rejects the
-- use of a value added with ALTER TYPE ... ADD VALUE.
ALTER TYPE "public"."status_category" RENAME TO "status_category_old";--> statement-breakpoint
CREATE TYPE "public"."status_category" AS ENUM('backlog', 'blocked', 'todo', 'in_progress', 'review', 'done');--> statement-breakpoint
ALTER TABLE "statuses" ALTER COLUMN "category" SET DATA TYPE "public"."status_category" USING "category"::text::"public"."status_category";--> statement-breakpoint
DROP TYPE "public"."status_category_old";--> statement-breakpoint
-- Existing boards get the status before their first "todo" one, unless the name is taken.
WITH "target" AS (
	SELECT "board_id", min("position") FILTER (WHERE "category" = 'todo') AS "position"
	FROM "statuses"
	GROUP BY "board_id"
	HAVING bool_or("category" = 'todo') AND NOT bool_or(lower("name") = 'bloqueado')
), "shifted" AS (
	UPDATE "statuses" SET "position" = "statuses"."position" + 1
	FROM "target"
	WHERE "statuses"."board_id" = "target"."board_id" AND "statuses"."position" >= "target"."position"
)
INSERT INTO "statuses" ("board_id", "name", "category", "color", "position")
SELECT "board_id", 'Bloqueado', 'blocked', '#A3302A', "position" FROM "target";
