-- KaiwaTube Multi-language Support Migration (Idempotent)
-- Adds source_lang and target_lang metadata columns to subtitle tables
-- inside the isolated `kaiwatube` schema. Existing rows default to ja -> vi.

ALTER TABLE kaiwatube.community_subtitles
  ADD COLUMN IF NOT EXISTS source_lang TEXT NOT NULL DEFAULT 'ja';

ALTER TABLE kaiwatube.community_subtitles
  ADD COLUMN IF NOT EXISTS target_lang TEXT NOT NULL DEFAULT 'vi';

ALTER TABLE kaiwatube.user_subtitles
  ADD COLUMN IF NOT EXISTS source_lang TEXT NOT NULL DEFAULT 'ja';

ALTER TABLE kaiwatube.user_subtitles
  ADD COLUMN IF NOT EXISTS target_lang TEXT NOT NULL DEFAULT 'vi';
