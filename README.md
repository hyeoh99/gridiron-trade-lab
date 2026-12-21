# Gridiron Trade Lab

A fantasy football trade analyzer, it picks the players on each side of a trade, then you could potentially import your Sleeper league settings if you have one, then you get  score based on the weeks projections and other variables

**Live site:** https://gridiron-trade-lab.vercel.app
**Course:** INST377 Final Project
**Team:** Hagan Yeoh, Alex Tang

## Description

Essentially This helps fantasy football players decide whether or not a trade is fair. You can make the trade from the sleeper player database, and then the app pulls weekly rankings and projected points from fantasy pros for the leageus scoring format, and then calculates a value for each player and then reports it on the side as total value and a fairness percentage, and you can also save trades to a database and review saved ones in your dashboard.

## Target Browsers

Desktop: current versions of Chrome, and Safari

## Developer Manual

See [Developer Manual](#developer-manual) below, also saved at [`docs/developer-manual.md`](docs/developer-manual.md).

---

# Developer Manual

This section is for developers taking over the project, assumeing you know Node.js and web basics

## Tech Stack

- **Front end:** HTML, CSS, vanilla JavaScript (`/public`) using the Fetch API. Libraries: **[Chart.js, second library]**
- **Back end:** Node.js serverless functions (`/api`) deployed on Vercel
- **Database:** Supabase (Postgres)
- **External APIs:** Sleeper (no key) and FantasyPros (API key)

## Project Structure

```
api/analyze.js      Sleeper + FantasyPros logic, player list, league import, trade scoring
api/trades.js       Saves and loads trades in Supabase
public/             Front-end pages, CSS, and JavaScript
scripts/            analyze.test.cjs (tests) and check-key.cjs (FantasyPros key check)
docs/               Documentation
```

## Install

Requirements: Node.js 18 or newer (the code uses the built-in `fetch`), npm, a Supabase project, and a FantasyPros API key

```bash
git clone https://github.com/hyeoh99/gridiron-trade-lab.git
cd gridiron-trade-lab
npm install
```

### Environment variables

Create a `.env` file in the project root (it is git-ignored) and set the same three variables in Vercel under Settings → Environment Variables:

```
FANTASYPROS_API_KEY=your-fantasypros-key
SUPABASE_URL=https://nvnhrvyhyygyeghpbqtr.supabase.co
SUPABASE_KEY=your-supabase-secret-key
```

`SUPABASE_KEY` is the server-side **secret** key. Never expose it in front-end code or commit it

### Database setup

Run this once in the Supabase SQL Editor:

```sql
create table saved_trades (
  id bigint generated always as identity primary key,
  season text,
  week int,
  scoring text,
  superflex boolean,
  side_a jsonb not null,
  side_b jsonb not null,
  side_a_value numeric,
  side_b_value numeric,
  fairness_score int,
  created_at timestamptz default now()
);
alter table saved_trades enable row level security;
grant all on table saved_trades to service_role;
```

Row-level security is on with no policies, so only the server (using the secret key) can read or write the table

## Run the Application


```bash
npx vercel dev
```

Then open http://localhost:3000/analyzer.html. The app is deployed automatically by Vercel when changes are merged to `main`

## Run the Tests

**[Confirm the command.]**

```bash
node scripts/analyze.test.cjs
```

To check that the FantasyPros key works: `node scripts/check-key.cjs`.

## API Reference

All endpoints are under `/api`, Errors return JSON as `{ "error": "message" }`

### `GET /api/analyze`
Returns the list of active NFL players (QB, RB, WR, TE) from Sleeper, as `[{ id, name, team, position }]`, cached on the server for 24 hours

### `GET /api/analyze?leagueId={id}`
Imports a Sleeper league by its numeric ID, returns `{ name, scoring, superflex, teams }`, where `scoring` is `STD`, `HALF`, or `PPR`, leagues with custom reception scoring dont work

### `POST /api/analyze`
Scores a trade. Body:

```json
{ "sideA": ["playerId"], "sideB": ["playerId"], "scoring": "HALF", "superflex": false }
```

Each side takes 1–8 unique player IDs, then returns the week and season, each side's scored players, `side_a_value`, `side_b_value`, and `fairness_score` (0–100)

### `GET /api/trades`
Returns the 20 most recently saved trades from Supabase newest to oldest

### `POST /api/trades`
Saves a trade to Supabase, then it sends the result object returned by `POST /api/analyze`. The server **recomputes** the trade from the player IDs rather than just simply trusting the submitted values, and then it returns the saved row with status 201.

## How Values Are Calculated

For each player: `rankValue = 60 / sqrt(1 + (rank - 1) / 10)` plus `projectionValue = 40 * (min(points, 25) / 25)`. For Superflex leagues the QB values are multiplied by 1.3, and then a side total is the sum of its player values, and the fairness score is the smaller total divided by the larger total in percentage format, and then the players are matched between Sleeper and FantasyPros by a normalized name and team, since the two APIs use different IDs

## Known Bugs and Limitations

- Analysis only works during the regular season, because it uses weekly rankings and projections before playoffs start
- FantasyPros limits each weekly list, so lower-ranked players might return "No complete weekly data."
- Player matching by name and team can miss players with unusual name formats or recent team changes
- Caching is in server memory so it resets on each cold start of a serverless function
- Saved trades are shared and there is no user login

## Roadmap

- User accounts so each person sees only their own saved trades
- Dynasty support: draft pick values using Sleeper's traded picks endpoint
- Past trade context using Sleeper's league transactions
- Custom scoring leagues beyond Standard, Half-PPR, and PPR
- Stored FantasyPros snapshots to keep working in the offseason