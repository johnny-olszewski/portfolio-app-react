import { findExercise, nextWeight } from "../public/plan.js";

export interface LoggedSet {
  id: string;
  w: number | null;
  r: number | null;
  note: string;
}
interface Move {
  id: string;
  name: string;
  planned: string;
  exerciseId: string | null;
  n: number;
  lo: number;
  hi: number;
  sets: LoggedSet[];
}
interface Workout {
  id: string;
  day: string;
  name: string;
  date: string | null;
  blocks: { skip: boolean; moves: Move[] }[];
}
interface Exercise {
  id: string;
  name: string;
  equipment: string;
}
type WorkoutRow = Omit<Workout, "blocks"> & { status: "next" | "done" };
type MoveRow = Omit<Move, "sets"> & { workoutId: string; block: number; skipped: number };
type SetRow = LoggedSet & { moveId: string };

/** Everything the page needs. Writes the next workout first if there isn't one. */
export async function loadState(db: D1Database) {
  const state = await readState(db);
  if (state.now || !state.days.length) return state;
  const { statements } = await planNext(db, state);
  if (!statements.length) return state; // that day has no exercises yet
  // If another request wrote it at the same moment, the database refuses this one and the other is used.
  await db.batch(statements).catch((error) => console.warn("Next workout not written:", error));
  return readState(db);
}

async function readState(db: D1Database) {
  const [days, exercises, requirements, workouts, moves, sets] = (await db.batch([
    db.prepare("SELECT day, name FROM routine_days ORDER BY position, day"),
    db.prepare("SELECT id, name, equipment FROM exercises ORDER BY name"),
    db.prepare("SELECT id, category, text FROM requirements ORDER BY category, position, id"),
    db.prepare(
      `SELECT id, day, name, date, status FROM workouts WHERE status <> 'skipped'
       ORDER BY date DESC, finished_at DESC, id`,
    ),
    db.prepare(
      `SELECT id, workout_id AS workoutId, block, name, planned, exercise_id AS exerciseId,
         sets AS n, low AS lo, high AS hi, skipped
       FROM workout_exercises ORDER BY block, slot`,
    ),
    db.prepare(
      "SELECT id, workout_exercise_id AS moveId, weight AS w, reps AS r, note FROM sets ORDER BY position, id",
    ),
  ])) as [
    D1Result<{ day: string; name: string }>,
    D1Result<Exercise>,
    D1Result<{ id: string; category: string; text: string }>,
    D1Result<WorkoutRow>,
    D1Result<MoveRow>,
    D1Result<SetRow>,
  ];

  const setsOf = Map.groupBy(sets.results, (set) => set.moveId);
  const movesOf = Map.groupBy(moves.results, (move) => move.workoutId);
  const build = ({ status, ...workout }: WorkoutRow): Workout => ({
    ...workout,
    blocks: [...Map.groupBy(movesOf.get(workout.id) ?? [], (move) => move.block).values()].map((block) => ({
      skip: block.every((move) => move.skipped === 1),
      moves: block.map(({ workoutId, block, skipped, ...move }) => ({
        ...move,
        sets: (setsOf.get(move.id) ?? []).map(({ moveId, ...set }) => set),
      })),
    })),
  });
  const next = workouts.results.find(({ status }) => status === "next");
  return {
    days: days.results,
    exercises: exercises.results,
    requirements: requirements.results,
    now: next ? build(next) : null,
    log: workouts.results.filter(({ status }) => status === "done").map(build), // newest first
  };
}

/** The statements that write the workout after the last one, copied from the routine. Nothing if that day is empty. */
async function planNext(
  db: D1Database,
  { days, exercises, log }: Awaited<ReturnType<typeof readState>>,
  after?: string, // the day just finished; otherwise the latest finished or skipped one
) {
  after ??= (
    await db
      .prepare("SELECT day FROM workouts WHERE status <> 'next' ORDER BY finished_at DESC LIMIT 1")
      .all<{ day: string }>()
  ).results[0]?.day;
  const next = days[(days.findIndex(({ day }) => day === after) + 1) % days.length];
  const { results: template } = await db
    .prepare(
      `SELECT block, slot, exercise_id AS exerciseId, name, sets AS n, low AS lo, high AS hi
       FROM routine JOIN exercises ON exercises.id = exercise_id WHERE day = ? ORDER BY block, slot`,
    )
    .bind(next.day)
    .all<Omit<Move, "id" | "planned" | "sets"> & { block: number; slot: number }>();
  if (!template.length) return { statements: [] };

  const workoutId = crypto.randomUUID();
  const statements = [
    db
      .prepare("INSERT INTO workouts (id, day, name, updated_by) VALUES (?, ?, ?, 'app')")
      .bind(workoutId, next.day, next.name),
  ];
  for (const move of template) {
    const moveId = crypto.randomUUID();
    const weight = nextWeight(move, log, exercises);
    statements.push(
      db
        .prepare(
          `INSERT INTO workout_exercises (id, workout_id, block, slot, planned, name, exercise_id, sets, low, high, updated_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'app')`,
        )
        .bind(
          moveId,
          workoutId,
          move.block,
          move.slot,
          move.name,
          move.name,
          move.exerciseId,
          move.n,
          move.lo,
          move.hi,
        ),
      ...Array.from({ length: move.n }, (_, position) =>
        db
          .prepare(
            "INSERT INTO sets (id, workout_exercise_id, position, weight, updated_by) VALUES (?, ?, ?, ?, 'app')",
          )
          .bind(crypto.randomUUID(), moveId, position, weight),
      ),
    );
  }
  return { statements };
}

export interface SetInput {
  id: string;
  exerciseId: string;
  position: number;
  weight: number | null;
  reps: number | null;
  note: string;
  date: string;
}

/** Adds the set or updates it. Returns false if its exercise is gone. */
export async function saveSet(db: D1Database, set: SetInput): Promise<boolean> {
  const [saved] = await db.batch([
    db
      .prepare(
        `INSERT INTO sets (id, workout_exercise_id, position, weight, reps, note, updated_by)
         SELECT ?, id, ?, ?, ?, ?, 'app' FROM workout_exercises WHERE id = ?
         ON CONFLICT (id) DO UPDATE SET weight = excluded.weight, reps = excluded.reps, note = excluded.note, updated_by = 'app'`,
      )
      .bind(set.id, set.position, set.weight, set.reps, set.note, set.exerciseId),
    // A workout belongs to the day its first set was logged, even if it's finished after midnight.
    db
      .prepare(
        `UPDATE workouts SET updated_by = 'app', date = CASE WHEN EXISTS (
           SELECT 1 FROM sets JOIN workout_exercises e ON e.id = workout_exercise_id
           WHERE e.workout_id = workouts.id AND weight IS NOT NULL AND reps IS NOT NULL
         ) THEN coalesce(date, ?) END
         WHERE status = 'next' AND id = (SELECT workout_id FROM workout_exercises WHERE id = ?)`,
      )
      .bind(set.date, set.exerciseId),
  ]);
  return saved.meta.changes > 0;
}

/** Only for undoing an added set. Clearing a set keeps its row. */
export async function removeSet(db: D1Database, id: string) {
  await db.prepare("DELETE FROM sets WHERE id = ?").bind(id).run();
}

/** Keeps the typed name as is, and links it to an exercise when it matches one. */
export async function renameExercise(db: D1Database, id: string, name: string): Promise<boolean> {
  const { results } = await db.prepare("SELECT id, name, equipment FROM exercises").all<Exercise>();
  const { meta } = await db
    .prepare("UPDATE workout_exercises SET name = ?, exercise_id = ?, updated_by = 'app' WHERE id = ?")
    .bind(name, findExercise(name, results)?.id ?? null, id)
    .run();
  return meta.changes > 0;
}

export async function skipExercise(db: D1Database, id: string, skipped: boolean): Promise<boolean> {
  const { meta } = await db
    .prepare("UPDATE workout_exercises SET skipped = ?, updated_by = 'app' WHERE id = ?")
    .bind(Number(skipped), id)
    .run();
  return meta.changes > 0;
}

/** Closes the workout and writes the one after it, together or not at all. Returns false if it doesn't exist. */
export async function finishWorkout(db: D1Database, id: string, status: "done" | "skipped", date: string | null) {
  const { results } = await db
    .prepare("SELECT status, day FROM workouts WHERE id = ?")
    .bind(id)
    .all<{ status: string; day: string }>();
  if (!results.length) return false;
  if (results[0].status !== "next") return true; // already handled

  const state = await readState(db);
  if (status === "done" && state.now) state.log.unshift(state.now);
  const { statements } = await planNext(db, state, results[0].day);
  await db.batch([
    db
      .prepare(
        `UPDATE workouts SET status = ?, date = coalesce(date, ?), updated_by = 'app',
           finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
      )
      .bind(status, date, id),
    ...statements,
  ]);
  return true;
}

/** Undoes finishing or skipping the latest workout, unless something is already logged in the next one. */
export async function reopenWorkout(db: D1Database, id: string): Promise<boolean> {
  const { results } = await db
    .prepare(
      `SELECT id, status FROM workouts WHERE status = 'next'
       UNION ALL SELECT * FROM (SELECT id, status FROM workouts WHERE status <> 'next' ORDER BY finished_at DESC LIMIT 1)`,
    )
    .all<{ id: string; status: string }>();
  if (results.some((row) => row.id === id && row.status === "next")) return true; // already open
  if (!results.some((row) => row.id === id)) return false;
  const { results: started } = await db
    .prepare(
      `SELECT 1 FROM workouts JOIN workout_exercises e ON e.workout_id = workouts.id JOIN sets ON workout_exercise_id = e.id
       WHERE status = 'next' AND (reps IS NOT NULL OR note <> '') LIMIT 1`,
    )
    .all();
  if (started.length) return false;
  await db.batch([
    db.prepare("DELETE FROM workouts WHERE status = 'next'"),
    db.prepare("UPDATE workouts SET status = 'next', finished_at = NULL, updated_by = 'app' WHERE id = ?").bind(id),
  ]);
  return true;
}
