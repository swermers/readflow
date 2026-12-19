-- Migration 046: per-user Send to Kindle email address
-- Stores the user's @kindle.com (or regional Kindle) email address for
-- one-tap Send to Kindle delivery of issues and ebooks.

ALTER TABLE public.profile_preferences
  ADD COLUMN IF NOT EXISTS kindle_email TEXT;
