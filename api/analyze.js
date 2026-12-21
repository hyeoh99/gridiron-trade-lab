const sleeper = 'https://api.sleeper.app/v1';
const positions = ['QB', 'RB', 'WR', 'TE'];
const pointFields = { STD: 'points', HALF: 'points_half', PPR: 'points_ppr' };
const cache = {};

function fail(message, status = 400) {
    const error = new Error(message);
    error.status = status;
    throw error;
}

async function fetchData(url) {
    const headers = {};
    if (url.startsWith('https://api.fantasypros.com/')) {
        if (!process.env.FANTASYPROS_API_KEY) {
            fail('FantasyPros key missing on server.', 503);
        }
        headers['x-api-key'] = process.env.FANTASYPROS_API_KEY;
    }

    const response = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
    if (!response.ok) {
        fail(new URL(url).hostname + ' returned HTTP ' + response.status, 502);
    }
    return response.json();
}

// Share one request between visitors on this server. Retry failed requests next time.
async function cachedData(url, minutes) {
    const saved = cache[url];
    if (saved && saved.expires > Date.now()) {
        return saved.request;
    }

    const request = fetchData(url);
    cache[url] = { request, expires: Date.now() + minutes * 60000 };
    try {
        return await request;
    } catch (error) {
        delete cache[url];
        throw error;
    }
}

async function getPlayers() {
    const data = await cachedData(sleeper + '/players/nfl', 1440);
    const players = [];
    for (const player of Object.values(data)) {
        if (!player.team || !player.full_name || player.active === false) continue;
        if (!positions.includes(player.position)) continue;

        players.push({
            id: String(player.player_id),
            name: player.full_name,
            team: player.team,
            position: player.position
        });
    }
    return players.sort((a, b) => a.name.localeCompare(b.name));
}

async function getLeague(id) {
    if (typeof id !== 'string' || !/^\d{1,22}$/.test(id)) {
        fail('Enter a numeric Sleeper league ID.');
    }
    const url = sleeper + '/league/' + id;
    const league = await fetchData(url);
    if (!league?.scoring_settings) fail('League not found.', 404);

    const formats = { 0: 'STD', 0.5: 'HALF', 1: 'PPR' };
    const scoring = formats[league.scoring_settings.rec ?? 0];
    if (!scoring) fail('Custom reception scoring is unsupported.');

    const rosters = await fetchData(url + '/rosters');
    if (!Array.isArray(rosters)) fail('No rosters available.', 502);
    return {
        name: league.name,
        scoring,
        superflex: league.roster_positions.includes('SUPER_FLEX'),
        teams: rosters.map(team => ({ number: team.roster_id, ids: team.players || [] }))
    };
}

// Sleeper and FantasyPros use different IDs and sometimes different suffixes.
function playerKey(name, team) {
    const cleanName = String(name).toLowerCase()
        .replace(/[^a-z0-9]/g, '').replace(/(jr|sr|iii|ii|iv)$/, '');
    if (team === 'JAC') team = 'JAX';
    return cleanName + '/' + team;
}

async function dataFor(position, scoring, season, week) {
    const base = 'https://api.fantasypros.com/public/v2/json/nfl/' + season + '/';
    const query = `?position=${position}&scoring=${scoring}&week=${week}`;
    const [rankings, projections] = await Promise.all([
        cachedData(base + 'consensus-rankings' + query + '&type=weekly', 30),
        cachedData(base + 'projections' + query, 30)
    ]);

    if (!rankings.players?.length || !projections.players?.length ||
        Number(rankings.week) !== week || Number(projections.week) !== week) {
        fail(`Weekly data unavailable for ${position} in week ${week}.`, 502);
    }
    return { ranks: rankings.players, projections: projections.players };
}

function calculateValue(rank, points, position, superflex) {
    // First place earns 60 points. A projection of 25 or higher earns another 40.
    const rankValue = 60 / Math.sqrt(1 + (rank - 1) / 10);
    const cappedPoints = Math.min(25, Math.max(0, points));
    const projectionValue = 40 * (cappedPoints / 25);
    let value = rankValue + projectionValue;
    if (superflex && position === 'QB') value *= 1.3;
    return Math.round(value * 10) / 10;
}

function scorePlayer(player, stats, scoring, superflex) {
    const key = playerKey(player.name, player.team);
    const ranking = stats.ranks.find(row => playerKey(row.player_name, row.player_team_id) === key);
    const projection = stats.projections.find(row => playerKey(row.name, row.team_id) === key);
    // Use the format-specific field even when the response is labeled STD.
    const rawPoints = projection?.stats?.[pointFields[scoring]];
    const points = Number(rawPoints);
    if (!ranking || rawPoints == null || rawPoints === '' || !Number.isFinite(points)) {
        fail(`No complete weekly data for ${player.name}. FantasyPros limits each list to 10 per position. Try another player.`, 422);
    }

    const rank = Number(ranking.rank_ecr) || stats.ranks.indexOf(ranking) + 1;
    const value = calculateValue(rank, points, player.position, superflex);
    return { ...player, rank, points, value };
}

function totalValue(players) {
    let total = 0;
    for (const player of players) total += player.value;
    return Math.round(total * 10) / 10;
}

async function analyze(body) {
    const { sideA, sideB, scoring, superflex } = body || {};
    if (typeof scoring !== 'string' || !Object.hasOwn(pointFields, scoring) || typeof superflex !== 'boolean') {
        fail('Invalid settings.');
    }
    for (const side of [sideA, sideB]) {
        if (!Array.isArray(side) || side.length < 1 || side.length > 8) {
            fail('Choose 1–8 players per side.');
        }
    }
    const ids = sideA.concat(sideB);
    if (new Set(ids).size !== ids.length) fail('Players must be unique.');

    const players = await getPlayers();
    const selected = ids.map(id => players.find(player => player.id === id));
    if (selected.includes(undefined)) fail('Unknown player.');

    const state = await cachedData(sleeper + '/state/nfl', 60);
    const week = Number(state.week);
    const season = state.season;
    if (state.season_type !== 'regular' || !Number.isInteger(week) || week < 1 || week > 18) {
        fail('Weekly analysis requires an active regular season.', 503);
    }

    // Request each position once, even when both teams receive the same position.
    const needed = positions.filter(position => selected.some(player => player.position === position));
    const requests = needed.map(position => dataFor(position, scoring, season, week));
    const weeklyData = await Promise.all(requests);
    const scored = selected.map(player => {
        const index = needed.indexOf(player.position);
        return scorePlayer(player, weeklyData[index], scoring, superflex);
    });

    const teamA = scored.slice(0, sideA.length);
    const teamB = scored.slice(sideA.length);
    const totalA = totalValue(teamA);
    const totalB = totalValue(teamB);
    const fairness = Math.min(totalA, totalB) / Math.max(totalA, totalB);
    return {
        season, week, scoring, superflex,
        side_a_players: teamA,
        side_b_players: teamB,
        side_a_value: totalA,
        side_b_value: totalB,
        fairness_score: Math.round(fairness * 100)
    };
}

async function handler(req, res) {
    try {
        if (req.method === 'POST') return res.json(await analyze(req.body));
        if (req.method !== 'GET') fail('Use GET or POST.', 405);
        if (req.query.leagueId !== undefined) return res.json(await getLeague(req.query.leagueId));
        return res.json(await getPlayers());
    } catch (error) {
        if (error.status) return res.status(error.status).json({ error: error.message });
        return res.status(502).json({ error: 'Data provider unavailable. Try again shortly.' });
    }
}

module.exports = handler;
module.exports.dataFor = dataFor;
module.exports.analyze = analyze;
