# Gridiron Trade Lab

[Live site](https://gridiron-trade-lab.vercel.app/) · [Trade Analyzer](https://gridiron-trade-lab.vercel.app/analyzer.html) · [Developer Manual](#developer-manual) · [Manual in docs](docs/developer-manual.md)

**INST377 Final Project** by Hagan Yeoh and Alex Tang

## What it does

Gridiron Trade Lab helps fantasy football managers compare offers for the current NFL week. Choose Standard, Half-PPR or PPR scoring and optionally enable Superflex. You can also enter a Sleeper league ID to import settings and filter by roster.

Add one to eight players per side in the Analyzer. Check the value chart and fairness score, then save the comparison to the shared Dashboard. Everyone can see the latest 20 trades. The About page explains the model and its limits.

## Target browsers

We target current desktop Chrome, Edge, Firefox and Safari. The layout also adapts to narrow screens. See the manual for test coverage.

---

## Developer Manual

### Project layout

Vercel serves static pages from `public/` and runs Node.js functions in `api/`. Browser requests for application data use Fetch through the backend. Only server code accesses Supabase, Sleeper and FantasyPros.

| File | Responsibility |
| --- | --- |
| `public/index.html`, `public/about.html` | Home and scoring guide |
| `public/analyzer.html`, `public/analyzer.js` | League import, player search, comparison and save |
| `public/dashboard.html`, `public/dashboard.js` | Read and refresh shared history |
| `public/analyzer.css` | Shared layout, forms and responsive styles |
| `api/analyze.js` | Player list, league settings, scoring and caching |
| `api/trades.js` | Supabase reads and writes |

The analyzer loads Chart.js 4.4.9 for the horizontal value chart and Fuse.js 7.1.0 for fuzzy player search from jsDelivr. Update integrity hashes when changing versions. If the CDN is unavailable, text totals and substring search remain available.

### Install

Use Node.js 24 with npm, a FantasyPros API key and a Supabase project.

```sh
git clone https://github.com/hyeoh99/gridiron-trade-lab.git
cd gridiron-trade-lab
npm ci
```

Create a git-ignored `.env` in the root. Use your own development project for local writes. Never commit credentials or put secret keys in public scripts.

```dotenv
FANTASYPROS_API_KEY=your-fantasypros-key
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_KEY=your-server-secret
```

The deployed project uses `SUPABASE_URL=https://nvnhrvyhyygyeghpbqtr.supabase.co`. The server uses a privileged secret key. The application exposes recent trades publicly through its own API.

### Database

For a new database, run this once in the Supabase SQL Editor. Skip it if the table already exists.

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

### Run and deploy

Run `npx vercel dev` from the root. Sign in and link to the correct project if prompted. Open the printed address, usually [localhost:3000](http://localhost:3000/). A static file server alone cannot run the API.

For Vercel, use the repository root, Other preset, no build command and `public` as the output directory. Configure the three variables in each environment that needs full functionality. Redeploy after changing variables. Merges into `main` trigger production deployments. Verify the home page, analyzer and dashboard after deployment.

### Tests

Run these from the repository root.

```sh
node --test scripts/analyze.test.cjs
node --env-file=.env scripts/check-key.cjs 2026 15
```

The first command uses fixed API responses to check scoring and invalid input. The second contacts FantasyPros for a specific season and week. Substitute another regular-season week if needed.

For browser tests, install Playwright locally and its Firefox and WebKit builds. Chrome and Edge use installed desktop browsers.

```sh
npm install --no-save playwright
npx playwright install firefox webkit
node scripts/browser-check.cjs
```

Pass browser names to run a subset, for example `node scripts/browser-check.cjs chrome webkit`. The test loads real page files and CDN libraries with simulated backend responses. It checks navigation, search, chart data, saving, dashboard states and horizontal overflow at 1280 and 375 pixels. Chrome and WebKit passed locally. Edge and Firefox closed at startup in the test environment. WebKit coverage does not confirm Safari compatibility.

For a live integration check, use a test database, compare two ranked players, save once and refresh Dashboard. Check that player names, totals and fairness match. Saving writes a real row.

### API reference

Send JSON with `Content-Type: application/json` for POST requests. Errors use `{"error":"message"}`.

| Method and path | Input and result |
| --- | --- |
| GET `/api/analyze` | Returns an array of active QB, RB, WR and TE records with id, name, team and position. |
| GET `/api/analyze?leagueId=123` | Supply a numeric Sleeper ID. Returns league name, scoring, superflex and teams with roster numbers and player IDs. |
| POST `/api/analyze` | Send the body below with one to eight unique Sleeper IDs per side. Returns season, week, scoring, superflex, side_a_players, side_b_players, side_a_value, side_b_value and fairness_score. |
| GET `/api/trades` | Returns up to 20 saved rows ordered by created_at, newest first. Player arrays are stored as side_a and side_b. |
| POST `/api/trades` | Send the entire analysis result. The server extracts IDs, recomputes values and inserts a row. Returns the saved row with HTTP 201. |

Example analysis request using Half-PPR. Other scoring codes are `STD` and `PPR`.

```json
{"sideA":["9488"],"sideB":["7564"],"scoring":"HALF","superflex":false}
```

Invalid trades return 400, unsupported methods return 405 and incomplete weekly player data returns 422. Check database access for 500, upstream availability for 502 and server configuration or season status for 503.

### Scoring

Match players within a position by normalized name and team. Add `60 / sqrt(1 + (rank - 1) / 10)` to `40 * clamp(points, 0, 25) / 25`. Multiply quarterback values by 1.3 in Superflex. Round each player to one decimal before summing. Fairness is the smaller total divided by the larger total, expressed as a rounded percentage.

### Known bugs and limitations

- Live scoring needs a regular-season week. The free FantasyPros account returns ten entries per position per list. The ranking and projection lists can differ.
- Suffixes, team changes and unusual names can prevent a match. Custom reception scoring is unsupported.
- Sleeper players are cached for 24 hours per running instance. Cold starts reset the cache. Provider rate limits can interrupt scoring.
- Saved trades are shared. There are no accounts or private histories.

### Roadmap

1. Add sign-in and restrict trade histories by owner.
2. Store dated projections for offseason comparisons and reduce repeated provider calls.
3. Support custom scoring and dynasty draft picks.
