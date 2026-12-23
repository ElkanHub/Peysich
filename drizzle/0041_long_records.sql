-- Records over many years: the lookups that had no index, and a "something
-- changed" counter that moves once per save instead of once per row.
CREATE INDEX IF NOT EXISTS "pay_invoice" ON "fee_payments" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inv_school_term" ON "fee_invoices" USING btree ("school_id","term_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "att_school_date" ON "attendance_records" USING btree ("school_id","date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_school_term" ON "report_cards" USING btree ("school_id","term_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sg_guardian" ON "student_guardians" USING btree ("guardian_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "asg_school_due" ON "assignments" USING btree ("school_id","due_date");--> statement-breakpoint
CREATE OR REPLACE FUNCTION peysich_bump_pulse_stmt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sid text;
BEGIN
  FOR sid IN
    SELECT DISTINCT coalesce(r->>'school_id', (SELECT s.school_id FROM students s WHERE s.id = r->>'student_id'))
    FROM (SELECT to_jsonb(c) AS r FROM changed c) q
  LOOP
    IF sid IS NOT NULL THEN
      INSERT INTO school_pulse (school_id, version, updated_at) VALUES (sid, 1, now())
      ON CONFLICT (school_id) DO UPDATE SET version = school_pulse.version + 1, updated_at = now();
    END IF;
  END LOOP;
  RETURN NULL;
END $$;--> statement-breakpoint
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tgrelid::regclass AS tbl FROM pg_trigger WHERE tgname = 'bump_pulse' AND NOT tgisinternal LOOP
    EXECUTE format('DROP TRIGGER bump_pulse ON %s', t.tbl);
    EXECUTE format('CREATE TRIGGER bump_pulse_i AFTER INSERT ON %s REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION peysich_bump_pulse_stmt()', t.tbl);
    EXECUTE format('CREATE TRIGGER bump_pulse_u AFTER UPDATE ON %s REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION peysich_bump_pulse_stmt()', t.tbl);
    EXECUTE format('CREATE TRIGGER bump_pulse_d AFTER DELETE ON %s REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION peysich_bump_pulse_stmt()', t.tbl);
  END LOOP;
END $$;
