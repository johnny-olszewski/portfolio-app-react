// Rules for reading past sets and choosing weights. Used by both the page and the Worker.

/** What the number in the weight box counts, by equipment. */
const UNITS = { plate: "lb per side", db: "lb each", stack: "lb on stack", total: "lb total", other: "lb" };

/** Spacing, capitals and punctuation don't matter when matching a typed name. */
export const norm = (name) =>
  name
    .toLowerCase()
    .replace(/dumbbell/g, "db")
    .replace(/[^a-z0-9]/g, "");

export const findExercise = (name, exercises) => exercises.find((exercise) => norm(exercise.name) === norm(name));

const exerciseOf = (move, exercises) =>
  exercises.find(({ id }) => id === move.exerciseId) ?? findExercise(move.name, exercises);

export function unitOf(move, exercises) {
  const known = exerciseOf(move, exercises);
  if (known) return UNITS[known.equipment];
  if (/\b(db|dumbbells?)\b/i.test(move.name)) return UNITS.db;
  return /\bcable\b/i.test(move.name) ? UNITS.stack : UNITS.other;
}

/** A set is done once it has a weight and whole reps. Zero is a real weight, for bodyweight exercises. */
export const isLogged = ({ w, r }) =>
  w !== "" && w != null && Number(w) >= 0 && Number(r) > 0 && Number.isInteger(Number(r));

const sameExercise = (a, b) =>
  a.exerciseId && b.exerciseId ? a.exerciseId === b.exerciseId : norm(a.name) === norm(b.name);

/** The latest time this exercise was done. The log is newest first. */
export function lastTime(move, log) {
  for (const workout of log) {
    for (const block of workout.blocks) {
      if (block.skip) continue;
      for (const past of block.moves) {
        const sets = past.sets.filter(isLogged);
        if (!sets.length || !sameExercise(past, move)) continue;
        const notes = [...new Set(past.sets.map(({ note }) => note.trim()).filter(Boolean))].join(", ");
        return { notes, sets: sets.map(({ w, r }) => [Number(w), Number(r)]) };
      }
    }
  }
  return null;
}

/**
 * The weight to prescribe until the nightly job looks at it, or null with no history: the heaviest one that
 * stayed in the rep range, and a step up once every set at it reached the top.
 */
export function nextWeight(move, log, exercises) {
  const last = lastTime(move, log);
  if (!last) return null;
  const at = (weight) => last.sets.filter(([w]) => w === weight);
  const weights = [...new Set(last.sets.map(([w]) => w))].sort((a, b) => b - a);
  const weight = weights.find((w) => at(w).every(([, reps]) => reps >= move.lo)) ?? weights.at(-1);
  const ready = at(weight).length >= move.n && at(weight).every(([, reps]) => reps >= move.hi);
  if (!ready || weight === 0) return weight;
  return weight + (unitOf(move, exercises) === UNITS.stack ? 10 : 5);
}
