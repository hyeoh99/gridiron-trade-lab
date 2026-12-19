const base = 'https://api.sleeper.app/v1';
const cache = new Map();
const positions = ['QB','RB','WR','TE'];
const fields = {STD:'points', HALF:'points_half', PPR:'points_ppr'};

function check(valid, message, status = 400) {
  if (!valid) throw Object.assign(new Error(message), {status});
}

async function load(url, minutes, transform = x => x) {
  const old = cache.get(url);
  if (old?.until > Date.now()) return old.promise;
  const headers = {};
  if (url.startsWith('https://api.fantasypros.com/')) {
    check(process.env.FANTASYPROS_API_KEY, 'FantasyPros key missing on server.', 503);
    headers['x-api-key'] = process.env.FANTASYPROS_API_KEY;
  }
  const promise = (async () => {
    const response = await fetch(url, {headers, signal:AbortSignal.timeout(12000)});
    check(response.ok, new URL(url).hostname + ' returned HTTP ' + response.status, 502);
    return transform(await response.json());
  })();
  if (minutes) cache.set(url, {promise, until:Date.now()+minutes*60000});
  try { return await promise; }
  catch (error) { cache.delete(url); throw error; }
}

function players() {
  return load(base+'/players/nfl', 1440, data => Object.values(data)
    .filter(p => p.team && p.full_name && positions.includes(p.position) && p.active !== false)
    .map(p => ({id:String(p.player_id), name:p.full_name, team:p.team, position:p.position}))
    .sort((a,b) => a.name.localeCompare(b.name)));
}

async function league(id) {
  check(typeof id === 'string' && /^\d{1,22}$/.test(id), 'Enter a numeric Sleeper league ID.');
  const url = base+'/league/'+id;
  const info = await load(url,0);
  check(info?.scoring_settings, 'League not found.',404);
  const scoring = ({0:'STD',0.5:'HALF',1:'PPR'})[info.scoring_settings.rec ?? 0];
  check(scoring,'Custom reception scoring is unsupported.');
  const teams = await load(url+'/rosters',0);
  check(Array.isArray(teams),'No rosters available.',502);
  return {name:info.name, scoring, superflex:info.roster_positions.includes('SUPER_FLEX'),
    teams:teams.map(t => ({number:t.roster_id, ids:t.players || []}))};
}

function key(name, team) {
  return String(name).toLowerCase().replace(/[^a-z0-9]/g,'').replace(/(jr|sr|iii|ii|iv)$/,'')
    + '/' + (team === 'JAC' ? 'JAX' : team);
}

async function dataFor(position, scoring, season, week) {
  const root = 'https://api.fantasypros.com/public/v2/json/nfl/'+season+'/';
  const query = '?position='+position+'&scoring='+scoring+'&week='+week;
  const [r,p] = await Promise.all([
    load(root+'consensus-rankings'+query+'&type=weekly',30),
    load(root+'projections'+query,30)
  ]);
  check(r.players?.length && p.players?.length && Number(r.week)===week && Number(p.week)===week,
    'Weekly data unavailable for '+position+' in week '+week+'.',502);
  return {ranks:r.players, projections:p.players};
}

async function analyze(body) {
  const {sideA,sideB,scoring,superflex} = body || {};
  check(typeof scoring==='string' && Object.hasOwn(fields,scoring) && typeof superflex==='boolean','Invalid settings.');
  check([sideA,sideB].every(s => Array.isArray(s) && s.length>=1 && s.length<=8),'Choose 1–8 players per side.');
  const ids = [...sideA,...sideB];
  check(new Set(ids).size===ids.length,'Players must be unique.');
  const list = await players();
  const selected = ids.map(id => list.find(p => p.id===id));
  check(selected.every(Boolean),'Unknown player.');
  const state = await load(base+'/state/nfl',60);
  const week = Number(state.week), season = state.season;
  check(state.season_type==='regular' && week>=1 && week<=18,'Weekly analysis requires an active regular season.',503);
  const stats = new Map();
  await Promise.all([...new Set(selected.map(p=>p.position))].map(async pos =>
    stats.set(pos,await dataFor(pos,scoring,season,week))));
  const valued = selected.map(player => {
    const {ranks,projections} = stats.get(player.position);
    const match = key(player.name,player.team);
    const rankRow = ranks.find(r=>key(r.player_name,r.player_team_id)===match);
    const projection = projections.find(p=>key(p.name,p.team_id)===match);
    const points = projection?.stats?.[fields[scoring]];
    check(rankRow && points!=null && points!=='' && Number.isFinite(Number(points)),
      'Missing weekly data for '+player.name+'. Check bye weeks or choose another player.',422);
    const rank = Number(rankRow.rank_ecr) || ranks.indexOf(rankRow)+1;
    // Position rank decays with distance from first. 25 projected points earns full projection credit.
    const bonus = superflex && player.position==='QB' ? 1.3 : 1;
    const value = Math.round((60/Math.sqrt(1+(rank-1)/10)+40*Math.min(1,Math.max(0,points/25)))*bonus*10)/10;
    return {...player,rank,points:Number(points),value};
  });
  const side_a_players = valued.slice(0,sideA.length), side_b_players = valued.slice(sideA.length);
  const sum = rows => Math.round(rows.reduce((n,p)=>n+p.value,0)*10)/10;
  const a=sum(side_a_players), b=sum(side_b_players);
  return {season,week,scoring,superflex,side_a_players,side_b_players,side_a_value:a,side_b_value:b,
    fairness_score:Math.round(100*Math.min(a,b)/Math.max(a,b))};
}

async function handler(req,res) {
  try {
    if(req.method==='GET') return res.json(req.query.leagueId!==undefined ? await league(req.query.leagueId) : await players());
    check(req.method==='POST','Use GET or POST.',405);
    return res.json(await analyze(req.body));
  } catch(error) {
    return res.status(error.status || 502).json({error:error.status ? error.message : 'Data provider unavailable. Try again shortly.'});
  }
}
module.exports = handler;
module.exports.dataFor = dataFor;
