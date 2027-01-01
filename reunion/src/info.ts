export interface DateRange {
  from: string; // YYYY-MM-DD
  to: string;
}

const MAX_RANGES = 10;
const MAX_NOTES = 1000;

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value); // rejects Feb 30
}

/** Returns the ranges in date order, or null if anything is invalid. An empty list clears them. */
export function parseDates(value: unknown): DateRange[] | null {
  if (!Array.isArray(value) || value.length > MAX_RANGES) return null;
  if (!value.every((range) => isDate(range?.from) && isDate(range?.to) && range.from <= range.to)) return null;
  return value.map(({ from, to }) => ({ from, to })).sort((a, b) => a.from.localeCompare(b.from));
}

export function parseNotes(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const notes = value.trim();
  return notes.length <= MAX_NOTES ? notes : null;
}

/** One entry per family, blank for those who haven't added anything. */
export async function loadInfo(db: D1Database) {
  const { results } = await db
    .prepare("SELECT name, dates, notes FROM families LEFT JOIN family_info ON family = name ORDER BY position, name")
    .all<{ name: string; dates: string | null; notes: string | null }>();
  return results.map(({ name, dates, notes }) => ({
    name,
    dates: JSON.parse(dates ?? "[]") as DateRange[],
    notes: notes ?? "",
  }));
}

export async function saveInfo(db: D1Database, family: string, column: "dates" | "notes", value: string, email: string) {
  await db
    .prepare(
      `INSERT INTO family_info (family, ${column}, updated_by) VALUES (?, ?, ?)
       ON CONFLICT (family) DO UPDATE SET ${column} = excluded.${column}, updated_by = excluded.updated_by,
         updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`,
    )
    .bind(family, value, email)
    .run();
}
