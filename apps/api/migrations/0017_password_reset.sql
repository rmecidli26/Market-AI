-- A session opened through "forgot password" (emailed code) may set a new password without the old one.
ALTER TABLE user_sessions ADD COLUMN password_reset boolean NOT NULL DEFAULT false;
