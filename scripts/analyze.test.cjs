const test = require('node:test');
const assert = require('node:assert/strict');
const analyze = require('../api/analyze.js');

// Small, fixed responses keep these tests independent of API keys and weekly rankings.
const players = [
    { player_id: '1', full_name: 'Test One', position: 'QB', team: 'JAX' },
    { player_id: '2', full_name: 'Test Two', position: 'WR', team: 'DET' },
    { player_id: '3', full_name: 'Test Three', position: 'WR', team: 'DET' },
    { player_id: '4', full_name: 'Missing Player', position: 'WR', team: 'DET' }
];

function sampleData(url) {
    if (url.endsWith('/players/nfl')) return players;
    if (url.endsWith('/state/nfl')) return { season: '2026', season_type: 'regular', week: 15 };

    const position = new URL(url).searchParams.get('position');
    const rows = players.slice(0, 3).filter(player => player.position === position);
    const data = rows.map((player, index) => {
        const team = player.team === 'JAX' ? 'JAC' : player.team;
        if (url.includes('consensus-rankings')) {
            return { player_name: player.full_name, player_team_id: team, rank_ecr: index + 1 };
        }
        return {
            name: player.full_name, team_id: team,
            stats: { points: 0, points_half: 12.5, points_ppr: 30 }
        };
    });
    return { week: 15, players: data };
}

async function evaluate(settings = {}) {
    const body = { sideA: ['1'], sideB: ['2'], scoring: 'HALF', superflex: false, ...settings };
    const response = {
        statusCode: 200,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(data) {
            return { status: this.statusCode, data };
        }
    };
    return analyze({ method: 'POST', body }, response);
}

test('weekly trade analysis', async context => {
    process.env.FANTASYPROS_API_KEY = 'test-only';
    context.mock.method(global, 'fetch', async url => Response.json(sampleData(url)));

    for (const [scoring, expected] of [['STD', 60], ['HALF', 80], ['PPR', 100]]) {
        const { status, data } = await evaluate({ scoring });
        assert.equal(status, 200);
        assert.equal(data.side_a_value, expected);
        assert.equal(data.fairness_score, 100);
    }

    const { data } = await evaluate({ superflex: true, sideB: ['2', '3'] });
    assert.equal(data.side_a_value, 104);
    assert.equal(data.side_b_value, 157.2);
    assert.equal(data.fairness_score, 66);

    assert.equal((await evaluate({ sideA: [] })).status, 400);
    assert.equal((await evaluate({ sideA: ['2'] })).status, 400);
    assert.equal((await evaluate({ sideA: ['99'] })).status, 400);
    assert.equal((await evaluate({ scoring: 'custom' })).status, 400);
    assert.equal((await evaluate({ sideB: ['4'] })).status, 422);
});
