# Dashboard

A private dashboard, starting with gym workouts: see what's planned, log sets, look back at past days. It is its own Cloudflare
Worker with its own D1 database, separate from the rest of this repo.

**This repo is public.** The real routine, workouts and sign-in emails live only in Cloudflare. Never commit them.

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:8791. It uses a local database with the made-up routine in `example.sql`. Delete `.wrangler/` to start over.
`npm test` and `npm run typecheck` check the code.

## Where things are

| File | What it does |
| --- | --- |
| `src/app.ts` | The API routes. Add new features to `routes` |
| `src/workouts.ts` | Reading and saving workouts, and writing the next one |
| `src/access.ts` | Verifies the Cloudflare Access token |
| `src/index.ts` / `src/dev.ts` | Production entry point / local entry point, always signed in |
| `public/store.js` | The phone's copy of the data, and sending changes when there is signal |
| `public/home.js`, `public/workout.js` | The week and month, and the workout page |
| `public/plan.js` | Choosing weights and matching exercise names. Used by the page and the Worker |
| `public/sw.js` | Opens the page without signal. List new files here |
| `migrations/` | Database tables. Add a new numbered file for each change |

## How workouts work

- One workout is up next at a time. Finishing or skipping it copies the next day of the `routine`, with weights from a simple
  rule in `plan.js`. The nightly job can then adjust them.
- A set is done once it has a weight and reps. Clearing one blanks the row and never deletes it.
- Renaming an exercise changes only that workout, never the `routine`.

## Changing the data by hand

Everything is in the database, so nothing here needs a deploy. For anyone editing it, including Claude:

- Set `updated_by` to `claude` or `nightly` on every row you change. `updated_at` takes care of itself.
- Never change a workout that has reps logged, except to fix a mistake.
- After changing the `routine`, change the workout with `status = 'next'` too if it hasn't been started.
- Record every nightly run in `job_runs`. The next run reads rows with `updated_at` after the `started_at` of the last
  successful one, skipping rows where `updated_by` is `nightly`.

## First deploy

Do these **before** merging to main, because merging deploys.

1. **Database:** create `dashboard-db` and put its id in `wrangler.jsonc`.
2. **Access:** add a self-hosted application for `dashboard.johnnyo.dev` with an Allow policy for the right emails. Put its AUD
   tag in `POLICY_AUD`.
3. **Data:** apply the migrations, then fill in `exercises`, `routine_days`, `routine` and `requirements`. `example.sql` shows how.

Without the Access application the site refuses everyone.
