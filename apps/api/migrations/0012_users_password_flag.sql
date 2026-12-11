-- Accounts created or reset by an admin get a temporary password that must be changed at first sign-in.
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;
