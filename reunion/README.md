# Family reunion hub

One page where each family ranks the trip options and shares its dates and notes. It is its own Cloudflare Worker with its own
D1 database, separate from the portfolio site in the rest of this repo.

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:8790. The purple bar at the bottom switches between test emails: every family,
the admin, someone not on the list, and signed out. Votes, dates and notes are kept in a local database; `npm run db:wipe`
clears them. `npm test` and `npm run typecheck` check the code.

## Where things are

| File | What it does |
| --- | --- |
| `src/content.ts` | Reading the places, houses and requirements |
| `src/members.ts` | Matching an email to a family |
| `src/app.ts` | The API routes. Add new features to `routes` |
| `src/votes.ts` | Storing votes and adding up points |
| `src/info.ts` | Each family’s dates and notes |
| `src/access.ts` | Verifies the Cloudflare Access token |
| `src/index.ts` / `src/dev.ts` | Production entry point / local entry point with the email switcher |
| `public/` | The page itself, no build step |
| `migrations/` | Database tables. Add a new numbered file for each change |

## Changing things

Everything people see about the trip is in the database. Changes show up within about 10 seconds, with no deploy.

Use the Cloudflare dashboard (Storage & databases, D1, `reunion-db`, Console) or the command line. This adds `--remote`
for the live site; use `--local` to try it on your computer first:

```bash
npx wrangler d1 execute reunion-db --remote --command "UPDATE options SET active = 0 WHERE id = 'mt-hood'"
```

| Table | What it holds |
| --- | --- |
| `options` | The places. Set `active` to 0 to take one off the site |
| `listings` | Example houses and prices for each place. Airbnb and Vrbo links only |
| `requirements` | The "What we need" list |
| `families`, `members` | The families, and which email belongs to which. `is_admin` is 1 for admins |
| `votes`, `family_info` | What families have sent in |

Some common changes:

```sql
UPDATE requirements SET text = '$12,000 or less for the week, before taxes' WHERE position = 2;

UPDATE listings SET price = 7100, checked_on = '2027-02-01' WHERE url = 'https://www.airbnb.com/rooms/53881114';

INSERT INTO listings (option_id, url, name, bedrooms, rating, price, price_from, price_to, checked_on)
VALUES ('lake-hartwell', 'https://www.airbnb.com/rooms/123', 'Blue lake house', 6, '4.9 out of 5 (12 reviews)', 8000, '2027-07-10', '2027-07-17', '2027-02-01');

INSERT INTO options (id, position, name, stay, fly_into, drive, kids, adults)
VALUES ('smokies', 6, 'The Smokies', 'Cabin in Tennessee', 'Knoxville', 'About 1 hour', '["Creek play"]', '["Hiking"]');
```

To type an apostrophe inside SQL text, use ’ or double it (`''`).

Changing places after voting starts:

- **Taking one off** keeps every vote. Places ranked below it move up.
- **Adding one** makes earlier votes incomplete, so they stop counting and those families can vote again.
- **Don't change an `id`.** It counts as taking one place off and adding another.

A new place shows a general picture. Giving it its own (`public/scenes/<id>.svg`) does need a deploy.

## First deploy

Do these **before** merging to main, because merging deploys. Run commands in this folder.

1. **Database:** `npx wrangler d1 create reunion-db`, then put its id in `wrangler.jsonc`.
2. **Access:** in Cloudflare Zero Trust, add a self-hosted application for `reunion.johnnyo.dev` only,
   with one-time PIN login and an Allow policy listing the family emails. Put its AUD tag in `POLICY_AUD`
   and `https://<team>.cloudflareaccess.com` in `TEAM_DOMAIN`, both in `wrangler.jsonc`.
3. **GitHub:** give the token in the `CLOUDFLARE_API_TOKEN` secret the D1 Edit permission.
4. **Emails:** run `npx wrangler d1 migrations apply reunion-db --remote` to create the tables. Copy
   `members.example.sql` to `members.sql` (ignored by git, since this repo is public), replace every made-up
   email with the real ones, then run `npx wrangler d1 execute reunion-db --remote --file members.sql`.

If any of these is missing the site refuses everyone rather than letting people in.

To add an email later, add it to both the Access policy and the `members` table.

`.github/workflows/reunion.yml` deploys this folder only when something in it changes. The portfolio's
`deploy.yml` ignores this folder.

## When the trip is over

1. `npx wrangler delete`, then `npx wrangler d1 delete reunion-db`, and delete the Access application.
2. Delete this folder and `.github/workflows/reunion.yml`.
3. Remove the `paths-ignore` lines in `.github/workflows/deploy.yml` and `"reunion"` from `exclude` in the
   root `tsconfig.json`.
