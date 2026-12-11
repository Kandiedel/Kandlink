-- Case-insensitive text for unique email addresses and user names. citext is a trusted
-- extension, so the database owner can install it without superuser rights.
CREATE EXTENSION IF NOT EXISTS citext;
