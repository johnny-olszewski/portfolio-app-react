-- Made-up routine for running locally and for tests. Safe to run again: it only fills an empty database.
INSERT INTO exercises (id, name, equipment) VALUES
  ('squat', 'Goblet squat', 'db'), ('press', 'Chest press machine', 'plate'), ('row', 'Cable row', 'stack'),
  ('curl', 'Barbell curl', 'total'), ('pushdown', 'Rope pushdown', 'stack'), ('pullup', 'Pull-up', 'other')
  ON CONFLICT DO NOTHING;

INSERT INTO routine_days (day, position, name) VALUES ('A', 1, 'Lower'), ('B', 2, 'Upper') ON CONFLICT DO NOTHING;

INSERT INTO routine (day, block, slot, exercise_id, sets, low, high) VALUES
  ('A', 1, 0, 'squat', 3, 6, 10), ('A', 2, 0, 'press', 2, 10, 12),
  ('A', 3, 0, 'curl', 2, 10, 15), ('A', 3, 1, 'pushdown', 2, 10, 15),
  ('B', 1, 0, 'press', 3, 6, 10), ('B', 2, 0, 'row', 2, 10, 12), ('B', 3, 0, 'pullup', 2, 5, 10)
  ON CONFLICT DO NOTHING;

INSERT INTO requirements (id, category, position, text) VALUES
  ('r1', 'Gym', 1, 'Add weight only after every set reaches the top of the rep range.'),
  ('r2', 'Gym', 2, 'Keep sessions under an hour.') ON CONFLICT DO NOTHING;
