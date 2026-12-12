-- 0015 Email + one-time-code sign-in (LOGIN_MODE=email_otp).
-- New login event: the code could not be delivered (SMTP failure, or no SMTP in production). It is logged
-- so the Security Center shows why someone could not sign in.
ALTER TABLE login_events DROP CONSTRAINT IF EXISTS login_events_event_check;
ALTER TABLE login_events ADD CONSTRAINT login_events_event_check
  CHECK (event IN ('password_ok', 'password_fail', 'unknown_account', 'locked',
                   'otp_sent', 'otp_ok', 'otp_fail', 'otp_void', 'otp_rate_limited', 'otp_send_failed',
                   'logout', 'disabled_account'));
