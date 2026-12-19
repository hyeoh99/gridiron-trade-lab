const {dataFor} = require('../api/analyze.js');
(async () => {
  const {ranks, projections} = await dataFor('WR','HALF',Number(process.argv[2] || 2026),Number(process.argv[3] || 10));
  if (!projections.some(p => p.stats?.points_half != null)) throw Error('Missing Half-PPR projections.');
  console.log('FantasyPros OK', ranks.length,'rankings and',projections.length,'projections');
})().catch(e=>{ console.error(e.message); process.exitCode=1; });

