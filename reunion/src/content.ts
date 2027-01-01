// What the page shows about the trip. All of it is edited in the database, not here.

export interface Listing {
  url: string;
  name: string;
  bedrooms: number;
  rating: string | null;
  price: number; // US dollars for the whole stay
  from: string; // YYYY-MM-DD
  to: string;
  checkedOn: string;
}

export interface TripOption {
  id: string;
  name: string;
  stay: string;
  flyInto: string;
  drive: string;
  weather: string | null;
  kids: string[];
  adults: string[];
  note: string | null;
  listings: Listing[]; // cheapest first
}

type OptionRow = Omit<TripOption, "kids" | "adults" | "listings"> & { kids: string; adults: string };

/** The places currently on the site, in order. */
export async function loadOptions(db: D1Database): Promise<TripOption[]> {
  const [options, listings] = await Promise.all([
    db
      .prepare(
        `SELECT id, name, stay, fly_into AS flyInto, drive, weather, kids, adults, note
         FROM options WHERE active = 1 ORDER BY position, id`,
      )
      .all<OptionRow>(),
    db
      .prepare(
        `SELECT option_id AS optionId, url, name, bedrooms, rating, price,
           price_from AS "from", price_to AS "to", checked_on AS checkedOn
         FROM listings ORDER BY price`,
      )
      .all<Listing & { optionId: string }>(),
  ]);
  return options.results.map((row) => ({
    ...row,
    kids: JSON.parse(row.kids),
    adults: JSON.parse(row.adults),
    listings: listings.results.filter(({ optionId }) => optionId === row.id).map(({ optionId, ...listing }) => listing),
  }));
}

export async function loadRequirements(db: D1Database): Promise<string[]> {
  const { results } = await db.prepare("SELECT text FROM requirements ORDER BY position, id").all<{ text: string }>();
  return results.map((row) => row.text);
}
