const historyList = document.getElementById('history');
const message = document.getElementById('message');
const refresh = document.getElementById('refresh');
const formats = { HALF: 'Half-PPR', STD: 'Standard', PPR: 'PPR' };

function showPlayers(list, players) {
    for (const player of players) {
        const item = document.createElement('li');
        item.textContent = `${player.name} · ${player.position} / ${player.team} · ${player.value}`;
        list.append(item);
    }
}

function tradeCard(trade) {
    const card = document.getElementById('card').content.cloneNode(true);
    const date = new Date(trade.created_at).toLocaleDateString('en-US', { dateStyle: 'medium' });
    const format = formats[trade.scoring] + (trade.superflex ? ' · Superflex' : '');
    card.querySelector('.eyebrow').textContent = `${date} · Week ${trade.week}, ${trade.season} · ${format}`;
    card.querySelector('h2').textContent = trade.fairness_score + '% fair';
    const lists = card.querySelectorAll('ul');
    showPlayers(lists[0], trade.side_a);
    showPlayers(lists[1], trade.side_b);
    card.querySelector('p').textContent = `Team A total: ${trade.side_a_value} · Team B total: ${trade.side_b_value}`;
    return card;
}

async function loadTrades() {
    refresh.disabled = true;
    message.textContent = 'Loading trades…';
    try {
        const response = await fetch('/api/trades', { cache: 'no-store' });
        if (!response.ok) throw new Error('Request failed');
        const trades = await response.json();
        historyList.replaceChildren(...trades.map(tradeCard));
        message.textContent = trades.length ? '' : 'No saved trades yet. Build a trade and select Save trade.';
    } catch {
        message.textContent = 'Could not load saved trades. Select Refresh to try again.';
    } finally {
        refresh.disabled = false;
    }
}

refresh.addEventListener('click', loadTrades);
loadTrades();
