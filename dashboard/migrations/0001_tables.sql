-- Routines, workouts and requirements all live here, so they can change without a deploy.
-- Every row says when it last changed and who changed it: the app, Claude in a chat, or the nightly job.
-- The nightly job reads rows changed since its last successful run, skipping its own.

-- Equipment decides what a weight counts: plates per side, one dumbbell, the stack, or the total.
CREATE TABLE exercises (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (name = trim(name) AND name <> ''),
  equipment  TEXT NOT NULL CHECK (equipment IN ('plate', 'db', 'stack', 'total', 'other')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT NOT NULL DEFAULT 'claude' CHECK (updated_by IN ('app', 'claude', 'nightly'))
);

-- The days of the routine, done in order of position, then starting over. The letter also picks the color.
CREATE TABLE routine_days (
  day        TEXT PRIMARY KEY CHECK (day IN ('A', 'B', 'C', 'D')),
  position   INTEGER NOT NULL,
  name       TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT NOT NULL DEFAULT 'claude' CHECK (updated_by IN ('app', 'claude', 'nightly'))
);

-- The template new workouts are copied from. Two rows with the same day and block are a superset.
CREATE TABLE routine (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  day         TEXT NOT NULL REFERENCES routine_days (day) ON DELETE CASCADE,
  block       INTEGER NOT NULL,
  slot        INTEGER NOT NULL DEFAULT 0,
  exercise_id TEXT NOT NULL REFERENCES exercises (id),
  sets        INTEGER NOT NULL CHECK (sets BETWEEN 1 AND 20),
  low         INTEGER NOT NULL CHECK (low > 0),
  high        INTEGER NOT NULL CHECK (high >= low),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT NOT NULL DEFAULT 'claude' CHECK (updated_by IN ('app', 'claude', 'nightly')),
  UNIQUE (day, block, slot)
);

CREATE TABLE workouts (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  day         TEXT NOT NULL,
  name        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'next' CHECK (status IN ('next', 'done', 'skipped')),
  date        TEXT CHECK (date IS date(date)),  -- local day of the first logged set
  finished_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT NOT NULL DEFAULT 'claude' CHECK (updated_by IN ('app', 'claude', 'nightly'))
);
-- Only one workout can be up next.
CREATE UNIQUE INDEX one_next_workout ON workouts (status) WHERE status = 'next';

-- planned is what was prescribed, name is what was done. exercise_id follows name, and is empty until a
-- typed name is matched to an exercise.
CREATE TABLE workout_exercises (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  workout_id  TEXT NOT NULL REFERENCES workouts (id) ON DELETE CASCADE,
  block       INTEGER NOT NULL,
  slot        INTEGER NOT NULL DEFAULT 0,
  planned     TEXT NOT NULL,
  name        TEXT NOT NULL,
  exercise_id TEXT REFERENCES exercises (id),
  sets        INTEGER NOT NULL,
  low         INTEGER NOT NULL,
  high        INTEGER NOT NULL,
  skipped     INTEGER NOT NULL DEFAULT 0 CHECK (skipped IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT NOT NULL DEFAULT 'claude' CHECK (updated_by IN ('app', 'claude', 'nightly')),
  UNIQUE (workout_id, block, slot)
);

-- A set is done once it has a weight and reps. Before that, weight is the prescribed weight.
CREATE TABLE sets (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  workout_exercise_id TEXT NOT NULL REFERENCES workout_exercises (id) ON DELETE CASCADE,
  position   INTEGER NOT NULL,
  weight     REAL CHECK (weight >= 0),
  reps       INTEGER CHECK (reps > 0),
  note       TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT NOT NULL DEFAULT 'claude' CHECK (updated_by IN ('app', 'claude', 'nightly'))
);
CREATE INDEX sets_by_exercise ON sets (workout_exercise_id);

-- What Claude follows when writing plans. Shared by everything the dashboard will cover.
CREATE TABLE requirements (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  category   TEXT NOT NULL,
  position   INTEGER NOT NULL DEFAULT 0,
  text       TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT NOT NULL DEFAULT 'claude' CHECK (updated_by IN ('app', 'claude', 'nightly'))
);

CREATE TABLE job_runs (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  job         TEXT NOT NULL,
  started_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  finished_at TEXT,
  succeeded   INTEGER NOT NULL DEFAULT 0 CHECK (succeeded IN (0, 1)),
  summary     TEXT NOT NULL DEFAULT ''
);

-- Keeps updated_at right even for changes made by hand.
CREATE TRIGGER exercises_touch AFTER UPDATE ON exercises WHEN NEW.updated_at = OLD.updated_at BEGIN
  UPDATE exercises SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
CREATE TRIGGER routine_days_touch AFTER UPDATE ON routine_days WHEN NEW.updated_at = OLD.updated_at BEGIN
  UPDATE routine_days SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE day = NEW.day;
END;
CREATE TRIGGER routine_touch AFTER UPDATE ON routine WHEN NEW.updated_at = OLD.updated_at BEGIN
  UPDATE routine SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
CREATE TRIGGER workouts_touch AFTER UPDATE ON workouts WHEN NEW.updated_at = OLD.updated_at BEGIN
  UPDATE workouts SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
CREATE TRIGGER workout_exercises_touch AFTER UPDATE ON workout_exercises WHEN NEW.updated_at = OLD.updated_at BEGIN
  UPDATE workout_exercises SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
CREATE TRIGGER sets_touch AFTER UPDATE ON sets WHEN NEW.updated_at = OLD.updated_at BEGIN
  UPDATE sets SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
CREATE TRIGGER requirements_touch AFTER UPDATE ON requirements WHEN NEW.updated_at = OLD.updated_at BEGIN
  UPDATE requirements SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.id;
END;
