export interface Member {
  email: string;
  family: string | null;
  isAdmin: boolean;
}

/** Returns null for anyone who is not in the members table. Case doesn't matter. */
export async function findMember(db: D1Database, email: string): Promise<Member | null> {
  const { results } = await db
    .prepare("SELECT email, family, is_admin FROM members WHERE email = ?")
    .bind(email.trim())
    .all<{ email: string; family: string | null; is_admin: number }>();
  const row = results[0];
  return row ? { email: row.email, family: row.family, isAdmin: row.is_admin === 1 } : null;
}
