export type Ranking = string[]; // option ids, first choice first

/** A ballot must rank every place on the site exactly once. */
export function isValidRanking(value: unknown, optionIds: string[]): value is Ranking {
  return Array.isArray(value) && value.length === optionIds.length && optionIds.every((id) => value.includes(id));
}

/** Borda count: with five places, first is worth 5 points and last is worth 1. */
export function tally(rankings: Ranking[], optionIds: string[]): Record<string, number> {
  const points = Object.fromEntries(optionIds.map((id) => [id, 0]));
  for (const ranking of rankings) {
    ranking.forEach((id, index) => {
      points[id] += optionIds.length - index;
    });
  }
  return points;
}

/**
 * Votes that count, by family. Places can change after voting starts:
 * - one taken off the site is skipped, and the places ranked below it move up;
 * - one added later makes earlier votes incomplete, so they stop counting and those families vote again.
 */
export async function loadVotes(db: D1Database, optionIds: string[]): Promise<Map<string, Ranking>> {
  const { results } = await db.prepare("SELECT family, ranking FROM votes").all<{ family: string; ranking: string }>();
  const votes = new Map<string, Ranking>();
  for (const row of results) {
    const ranking = (JSON.parse(row.ranking) as Ranking).filter((id) => optionIds.includes(id));
    if (isValidRanking(ranking, optionIds)) votes.set(row.family, ranking);
  }
  return votes;
}

/**
 * Returns false if the family already has a vote that counts. The database decides in one statement,
 * so simultaneous votes can't both get through. Only an incomplete vote (see loadVotes) is replaced.
 */
export async function castVote(db: D1Database, family: string, ranking: Ranking, email: string) {
  const { meta } = await db
    .prepare(
      `INSERT INTO votes (family, ranking, submitted_by) VALUES (?, ?, ?)
       ON CONFLICT (family) DO UPDATE SET ranking = excluded.ranking, submitted_by = excluded.submitted_by,
         submitted_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
       WHERE EXISTS (
         SELECT 1 FROM options WHERE active = 1 AND id NOT IN (SELECT value FROM json_each(votes.ranking))
       )`,
    )
    .bind(family, JSON.stringify(ranking), email)
    .run();
  return meta.changes > 0;
}

export async function resetVote(db: D1Database, family: string) {
  await db.prepare("DELETE FROM votes WHERE family = ?").bind(family).run();
}
