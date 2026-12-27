-- Previous capabilities are hash-only and cannot be recovered. Keep them valid.
ALTER TABLE crew_links ADD COLUMN stages TEXT;
ALTER TABLE crew_links ADD COLUMN token TEXT;
