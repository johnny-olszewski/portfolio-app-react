-- Made-up people for local testing. `npm run dev` loads this file.
-- For the real site, copy it to members.sql (ignored by git) and fill in the real emails. See the README.
INSERT OR IGNORE INTO members (email, family, is_admin) VALUES
  ('johnny@example.com', 'Olszewski', 1),
  ('olszewski@example.com', 'Olszewski', 0),
  ('clements@example.com', 'Clements', 0),
  ('clements2@example.com', 'Clements', 0),
  ('cook@example.com', 'Cook', 0),
  ('mayers@example.com', 'Mayers', 0);
