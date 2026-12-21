const { createClient } = require('@supabase/supabase-js');
const { analyze } = require('./analyze');

function getDb() {
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) {
        const error = new Error('Supabase is not configured on the server.');
        error.status = 503;
        throw error;
    }
    return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
}

function ids(side) {
    return Array.isArray(side) ? side.map(player => player && player.id) : [];
}

async function handler(req, res) {
    try {
        const db = getDb();

        if (req.method === 'GET') {
            const { data, error } = await db
                .from('saved_trades')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(20);
            if (error) throw error;
            return res.json(data);
        }

        if (req.method === 'POST') {
            const body = req.body || {};
            // Recompute on the server so clients cannot save made-up values.
            const trade = await analyze({
                sideA: ids(body.side_a_players),
                sideB: ids(body.side_b_players),
                scoring: body.scoring,
                superflex: body.superflex
            });
            const { data, error } = await db.from('saved_trades').insert({
                season: trade.season,
                week: trade.week,
                scoring: trade.scoring,
                superflex: trade.superflex,
                side_a: trade.side_a_players,
                side_b: trade.side_b_players,
                side_a_value: trade.side_a_value,
                side_b_value: trade.side_b_value,
                fairness_score: trade.fairness_score
            }).select().single();
            if (error) throw error;
            return res.status(201).json(data);
        }

        return res.status(405).json({ error: 'Use GET or POST.' });
    } catch (error) {
        if (error.status) return res.status(error.status).json({ error: error.message });
        console.error(error);
        return res.status(500).json({ error: 'Could not reach the database.' });
    }
}

module.exports = handler;