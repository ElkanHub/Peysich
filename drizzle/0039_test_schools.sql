-- Test schools: their money, students and messages never count in the console.
ALTER TABLE "schools" ADD COLUMN "is_test" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- St. Mary's is the test account. Reversible: Console → the school → "This is a test school".
UPDATE "schools" SET "is_test" = true WHERE "name" ILIKE 'st%mary%';
