const builder = document.getElementById('builder');
const scoring = document.getElementById('scoring');
const superflex = document.getElementById('sf');
const evaluateButton = document.getElementById('evaluate');
const saveButton = document.getElementById('save');
const result = document.getElementById('result');
const statusMessage = document.getElementById('status');

let players = [];
let playerSearch;
let valueChart;
let trade = null;
const teamA = createTeam('A');
const teamB = createTeam('B');

function createTeam(letter) {
    const panel = document.createElement('section');
    panel.innerHTML = `
        <h2>Team ${letter} receives</h2>
        <label hidden>From roster<select class="roster"></select></label>
        <label>Position
            <select class="position">
                <option value="">All positions</option>
                <option>QB</option><option>RB</option><option>WR</option><option>TE</option>
            </select>
        </label>
        <label>Player search<input type="search" placeholder="Search by name"></label>
        <div class="matches"></div>
        <h3>Selected players</h3>
        <div class="picked"></div>`;
    document.getElementById('sides').append(panel);

    const team = {
        selected: [],
        roster: panel.querySelector('.roster'),
        position: panel.querySelector('.position'),
        search: panel.querySelector('input'),
        matches: panel.querySelector('.matches'),
        picked: panel.querySelector('.picked')
    };
    panel.addEventListener('input', () => showMatches(team));
    return team;
}

async function request(path, body) {
    const options = {};
    if (body) {
        options.method = 'POST';
        options.headers = { 'Content-Type': 'application/json' };
        options.body = JSON.stringify(body);
    }

    const response = await fetch('/api/' + path, options);
    if (response.status === 204) return;
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
        throw new Error(data?.error || 'Check the server route /api/' + path.split('?')[0]);
    }
    return data;
}

// Prevent edits until the server finishes handling the current action.
async function run(message, action) {
    builder.disabled = true;
    saveButton.disabled = true;
    statusMessage.textContent = message;
    try {
        await action();
    } catch (error) {
        statusMessage.textContent = error.message;
    } finally {
        builder.disabled = players.length === 0;
        saveButton.disabled = false;
    }
}

function changeSelection(team, player, selected) {
    if (selected) {
        team.selected = team.selected.filter(item => item.id !== player.id);
    } else {
        team.selected.push(player);
        team.search.value = '';
    }
    resetTrade();
}

function playerRow(team, player, selected) {
    const row = document.createElement('div');
    row.className = 'row';
    row.textContent = `${player.name} · ${player.position} / ${player.team}`;
    if (trade && selected) {
        const scores = team === teamA ? trade.side_a_players : trade.side_b_players;
        const score = scores.find(item => item.id === player.id);
        row.textContent += ' · ' + score.value + ' value';
    }

    const button = document.createElement('button');
    button.textContent = selected ? 'Remove' : '+ Add';
    button.setAttribute('aria-label', button.textContent + ' ' + player.name);
    button.addEventListener('click', () => changeSelection(team, player, selected));
    row.append(button);
    return row;
}

function showMatches(team) {
    team.matches.replaceChildren();
    const name = team.search.value.trim().toLowerCase();
    const position = team.position.value;
    const roster = team.roster.value;
    if (!name && !position && !roster) return;
    if (team.selected.length >= 8) return;

    const rosterIds = roster.split(',');
    const used = teamA.selected.concat(teamB.selected);
    let candidates = players;
    if (name && playerSearch) {
        candidates = playerSearch.search(name).map(result => result.item);
    }
    const matches = candidates.filter(player => {
        if (used.includes(player)) return false;
        if (position && player.position !== position) return false;
        if (roster && !rosterIds.includes(player.id)) return false;
        return Boolean(playerSearch) || player.name.toLowerCase().includes(name);
    });

    if (!matches.length) team.matches.textContent = 'No matching players';
    for (const player of matches.slice(0, 6)) {
        team.matches.append(playerRow(team, player, false));
    }
    if (matches.length > 6) {
        team.matches.append('Showing 6 of ' + matches.length + '. Refine your search.');
    }
}

function showTeams() {
    for (const team of [teamA, teamB]) {
        showMatches(team);
        team.picked.textContent = team.selected.length ? '' : 'No players yet';
        for (const player of team.selected) {
            team.picked.append(playerRow(team, player, true));
        }
    }
    evaluateButton.disabled = !teamA.selected.length || !teamB.selected.length;
}

// An old result can no longer be saved after changing players or scoring.
function resetTrade() {
    trade = null;
    result.hidden = true;
    statusMessage.textContent = '';
    showTeams();
}

async function importLeague() {
    const id = document.getElementById('league').value.trim();
    const league = await request('analyze?leagueId=' + encodeURIComponent(id));
    scoring.value = league.scoring;
    superflex.checked = league.superflex;
    document.getElementById('leagueInfo').textContent =
        `${league.name} · ${league.teams.length} teams · Roster filters are optional.`;

    for (const team of [teamA, teamB]) {
        team.roster.replaceChildren(new Option('All players', ''));
        for (const roster of league.teams) {
            const ids = roster.ids.join(',') || '-';
            team.roster.add(new Option('Roster ' + roster.number, ids));
        }
        team.roster.parentElement.hidden = false;
    }
    resetTrade();
}

function drawChart(totalA, totalB) {
    // The totals above the chart also work when the library is unavailable.
    if (!window.Chart) return;
    document.getElementById('chart').hidden = false;
    if (valueChart) valueChart.destroy();
    valueChart = new Chart(document.querySelector('#chart canvas'), {
        type: 'bar',
        data: {
            labels: ['Team A', 'Team B'],
            datasets: [{
                label: 'Trade value',
                data: [totalA, totalB],
                backgroundColor: ['#07815b', '#6860c2'],
                borderRadius: 5
            }]
        },
        options: {
            indexAxis: 'y',
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { x: { beginAtZero: true } }
        }
    });
}

async function evaluateTrade() {
    trade = await request('analyze', {
        sideA: teamA.selected.map(player => player.id),
        sideB: teamB.selected.map(player => player.id),
        scoring: scoring.value,
        superflex: superflex.checked
    });

    const totalA = trade.side_a_value;
    const totalB = trade.side_b_value;
    const shareA = totalA / (totalA + totalB);
    const percentA = Math.round(shareA * 100);
    document.getElementById('score').textContent =
        `${trade.fairness_score}% fair · Week ${trade.week}, ${trade.season}`;
    document.getElementById('totals').textContent =
        `Team A  ${totalA} (${percentA}%)  /  Team B  ${totalB} (${100 - percentA}%)`;


    const summary = document.getElementById('summary');
    if (totalA === totalB) {
        summary.textContent = 'Both sides receive equal value.';
    } else {
        const winner = totalA > totalB ? 'A' : 'B';
        const difference = Math.abs(totalA - totalB).toFixed(1);
        summary.textContent = `Team ${winner} receives ${difference} more value points.`;
    }
    result.hidden = false;
    drawChart(totalA, totalB);
    saveButton.hidden = false;
    statusMessage.textContent = 'Analysis complete.';
    showTeams();
}

async function saveTrade() {
    await request('trades', trade);
    saveButton.hidden = true;
    statusMessage.textContent = 'Trade saved.';
}

async function loadPlayers() {
    players = await request('analyze');
    if (window.Fuse) {
        playerSearch = new Fuse(players, { keys: ['name'], threshold: 0.3, ignoreLocation: true });
    }
    resetTrade();
    if (!players.length) statusMessage.textContent = 'No players available. Please reload.';
}

scoring.addEventListener('change', resetTrade);
superflex.addEventListener('change', resetTrade);
document.getElementById('import').addEventListener('click', () => run('Loading league…', importLeague));
evaluateButton.addEventListener('click', () => run('Checking weekly values…', evaluateTrade));
saveButton.addEventListener('click', () => run('Saving…', saveTrade));
run('Loading NFL players…', loadPlayers);
