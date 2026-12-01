-- Extends the history guards (0001) to the columns and tables added in 0003.
--
--   call_logs    voiding may also set void_kind (void / undo / correction); nothing else changes
--   lead_skips   insert; void once (an undo)
--   lead_emails  insert; settle a 'sending' row once, to 'sent' or 'failed'
--
-- Rollback: recreate call_logs_void_only with the 0001 argument list, then
-- DROP TRIGGER lead_skips_* ON lead_skips; DROP TRIGGER lead_emails_* ON lead_emails;
-- DROP FUNCTION history_email_settle(); (no data is touched).

DROP TRIGGER call_logs_void_only ON call_logs;
--> statement-breakpoint
CREATE TRIGGER call_logs_void_only BEFORE UPDATE OR DELETE ON call_logs
  FOR EACH ROW EXECUTE FUNCTION history_close_once('voided_at', 'voided_by', 'void_reason', 'void_kind');
--> statement-breakpoint
CREATE TRIGGER lead_skips_void_only BEFORE UPDATE OR DELETE ON lead_skips
  FOR EACH ROW EXECUTE FUNCTION history_close_once('voided_at', 'voided_by', 'void_reason');
--> statement-breakpoint
CREATE TRIGGER lead_skips_no_truncate BEFORE TRUNCATE ON lead_skips
  FOR EACH STATEMENT EXECUTE FUNCTION history_reject();
--> statement-breakpoint
-- An email row is written before the mail server is contacted and settled
-- exactly once afterwards. What was sent, to whom and by whom never changes.
CREATE FUNCTION history_email_settle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_row jsonb := to_jsonb(OLD) - 'status' - 'provider_message_id' - 'error_code' - 'completed_at';
  new_row jsonb := to_jsonb(NEW) - 'status' - 'provider_message_id' - 'error_code' - 'completed_at';
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'history_append_only: DELETE on % is not allowed', TG_TABLE_NAME;
  END IF;
  IF OLD.status <> 'sending' OR NEW.status = 'sending' THEN
    RAISE EXCEPTION 'history_append_only: % on % may only settle a sending row once', TG_OP, TG_TABLE_NAME;
  END IF;
  IF old_row IS DISTINCT FROM new_row THEN
    RAISE EXCEPTION 'history_append_only: % on % changed a recorded column', TG_OP, TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER lead_emails_settle_only BEFORE UPDATE OR DELETE ON lead_emails
  FOR EACH ROW EXECUTE FUNCTION history_email_settle();
--> statement-breakpoint
CREATE TRIGGER lead_emails_no_truncate BEFORE TRUNCATE ON lead_emails
  FOR EACH STATEMENT EXECUTE FUNCTION history_reject();
