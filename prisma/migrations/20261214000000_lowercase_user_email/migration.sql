-- Login lowercases the email before looking it up (#16), so every stored address must be
-- lowercase too, or its owner could never log in again.
--
-- Wrapped in a transaction on purpose: if two existing addresses differ only in case, lowercasing
-- them violates "User_email_key" and the whole migration rolls back. Merge or rename those
-- accounts by hand, then run it again.
BEGIN;

UPDATE "User" SET "email" = lower("email") WHERE "email" <> lower("email");

-- Enforced here rather than only in the API, so no code path can store a mixed-case address.
ALTER TABLE "User" ADD CONSTRAINT "User_email_lowercase" CHECK ("email" = lower("email"));

COMMIT;
