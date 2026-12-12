-- The venue has exactly 100 seats. Idempotent so it is safe to re-apply.
INSERT INTO "seats" ("id")
SELECT generate_series(1, 100)
ON CONFLICT ("id") DO NOTHING;
