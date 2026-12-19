const el = id => document.getElementById(id);
const statusText = message => el('status').textContent = message;
let players = [], trade;
const sides = ['A','B'].map(letter => {
  const panel = document.createElement('section');
  panel.innerHTML = `<h2>Team ${letter} receives</h2>
    <label>From roster<select hidden><option value="">All players</option></select></label>
    <label>Position<select><option value="">All positions</option><option>QB</option><option>RB</option><option>WR</option><option>TE</option></select></label>
    <label>Player search<input type="search" placeholder="Search by name"></label>
    <div class="matches"></div><h3>Selected players</h3><div class="picked"></div>`;
  el('sides').append(panel);
  const [roster,pos] = panel.querySelectorAll('select');
  roster.parentElement.hidden = true;
  const search = panel.querySelector('input');
  panel.oninput = render;
  return {panel,roster,pos,search,picked:[]};
});

async function request(path, body) {
  const response = await fetch('/api/'+path,body ? {
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  } : {});
  const data = await response.json().catch(()=>null);
  if (!response.ok || (!data && response.status!==204))
    throw Error(data?.error || 'Check the server route /api/'+path.split('?')[0]);
  return data;
}
function reset() {
  trade = null;
  el('result').hidden = true;
  statusText('');
  render();
}
function render() {
  const used = sides.flatMap(s=>s.picked);
  const values = [...(trade?.side_a_players || []),...(trade?.side_b_players || [])];
  for(const {panel,roster,pos,search,picked} of sides) {
    const matches = panel.querySelector('.matches'), selected = panel.querySelector('.picked');
    matches.replaceChildren();
    selected.textContent = picked.length ? '' : 'No players yet';
    function row(p, added) {
      const div = document.createElement('div'), button = document.createElement('button');
      div.className = 'row';
      const value = values.find(v=>v.id===p.id);
      div.textContent = p.name+' · '+p.position+' / '+p.team+(value ? ' · '+value.value+' value' : '');
      button.textContent = added ? 'Remove' : '+ Add';
      button.setAttribute('aria-label',button.textContent+' '+p.name);
      button.onclick = () => {
        if(added) picked.splice(picked.indexOf(p),1);
        else { picked.push(p); search.value=''; }
        reset();
      };
      div.append(button);
      (added ? selected : matches).append(div);
    }
    picked.forEach(p=>row(p,true));
    const query = search.value.trim().toLowerCase();
    const ids = roster.value.split(',');
    if ((query || roster.value || pos.value) && picked.length<8) {
      const found = players.filter(p=>!used.includes(p) && (!pos.value || p.position===pos.value)
        && (!roster.value || ids.includes(p.id)) && p.name.toLowerCase().includes(query));
      if(!found.length) matches.textContent='No matching players';
      found.slice(0,6).forEach(p=>row(p,false));
      if(found.length>6) matches.append('Showing 6 of '+found.length+'. Refine your search.');
    }
  }
  el('evaluate').disabled = sides.some(s=>!s.picked.length);
}
async function run(message, action) {
  el('builder').disabled = true;
  el('save').disabled = true;
  statusText(message);
  try { await action(); }
  catch(error) { statusText(error.message); }
  finally {
    el('builder').disabled = false;
    el('save').disabled = false;
  }
}
el('scoring').onchange = el('sf').onchange = reset;
el('import').onclick = () => run('Loading league…',async()=>{
  const data = await request('analyze?leagueId='+encodeURIComponent(el('league').value.trim()));
  el('scoring').value = data.scoring;
  el('sf').checked = data.superflex;
  el('leagueInfo').textContent = data.name+' · '+data.teams.length+' teams · Roster filters are optional.';
  for(const {roster} of sides) {
    roster.replaceChildren(new Option('All players',''));
    for(const t of data.teams) roster.add(new Option('Roster '+t.number,t.ids.join(',') || '-'));
    roster.hidden = roster.parentElement.hidden = false;
  }
  reset();
});
el('evaluate').onclick = () => run('Checking weekly values…',async()=>{
  reset();
  statusText('Checking weekly values…');
  const [sideA,sideB] = sides.map(s=>s.picked.map(p=>p.id));
  trade = await request('analyze',{sideA,sideB,scoring:el('scoring').value,superflex:el('sf').checked});
  const {side_a_value:a,side_b_value:b} = trade;
  el('score').textContent = trade.fairness_score+'% fair · Week '+trade.week+', '+trade.season;
  el('totals').textContent = 'Team A  '+a+' ('+Math.round(100*a/(a+b))+'%)  /  Team B  '+b+' ('+(100-Math.round(100*a/(a+b)))+'%)';
  document.querySelector('meter').value = a/(a+b);
  el('summary').textContent = a===b ? 'Both sides receive equal value.' :
    'Team '+(a>b?'A':'B')+' receives '+Math.abs(a-b).toFixed(1)+' more value points.';
  el('result').hidden = el('save').hidden = false;
  statusText('Analysis complete.');
  render();
});
el('save').onclick = () => run('Saving…',async()=>{
  await request('trades',trade);
  el('save').hidden = true;
  statusText('Trade saved.');
});
run('Loading NFL players…',async()=>{
  players = await request('analyze');
  reset();
}).finally(()=>{ if(!players.length) el('builder').disabled=true; });
