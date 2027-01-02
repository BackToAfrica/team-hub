// A made-up Haven match in the shape riot-sync stores for match replays (positions in game units).
(function () {
  const DB = window.__MOCKDB__;
  DB.replays = []; DB.replay_notes = [];
  const gen = (seed0, rid, daysAgo, winners) => {
  let seed = seed0; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const spots = [[3100, -4684], [3439, -6260], [6210, -6901], [6309, -9226], [1885, -9231], [1966, -10665], [-1642, -5720], [-3357, -5991], [-2378, -9011], [151, -6263], [1822, -6713], [1950, -5568], [-10, -8993]];
  const agents = [['Jett', 'add6443a-41bd-e414-f6ad-e58d267f4e95'], ['Omen', '8e253930-4c05-31dd-1b6c-968525494517'], ['Sova', '320b2a48-4d9b-a075-30f1-1f93a9b638fa'], ['Killjoy', '1e58de9c-4950-5125-93e9-a0aee9f98746'], ['Breach', '5f8d3a7f-467b-97f3-062c-13acf203c006']];
  const names = [['Fear', 'NA1'], ['Kai', 'NA1'], ['Nova', '777'], ['Rook', 'AAA'], ['Pip', '0001'], ['Vex', 'EU1'], ['Lumo', 'XX'], ['Brask', 'TTV'], ['Iko', 'KR1'], ['Dune', 'GG']];
  const players = names.map((n, i) => ({ id: 'p' + i, n: n[0], tg: n[1], t: i < 5 ? 'Blue' : 'Red', a: agents[i % 5][0], ai: agents[i % 5][1], rank: 'Gold 2', s: 0, k: 0, d: 0, as: 0, hs: 0, bs: 0, ls: 0, dd: 0, dr: 0 }));
  const rounds = [], kills = [];
  for (let r = 0; r < winners.length; r++) {
    const w = winners[r] === 'B' ? 'Blue' : 'Red';
    const alive = new Set(players.map(p => p.id));
    const pos = {}; players.forEach(p => { const s = pick(spots); pos[p.id] = [s[0] + (rnd() - .5) * 900, s[1] + (rnd() - .5) * 900]; });
    let t = 15000 + rnd() * 20000; const n = 5 + Math.floor(rnd() * 4);
    for (let j = 0; j < n; j++) {
      const loser = j % 2 === 0 ? (w === 'Blue' ? 'Red' : 'Blue') : (rnd() < .6 ? (w === 'Blue' ? 'Red' : 'Blue') : w);
      const vs = players.filter(p => p.t === loser && alive.has(p.id)), ks = players.filter(p => p.t !== loser && alive.has(p.id));
      if (!vs.length || !ks.length) break;
      const v = (j === 0 && loser === 'Blue' && vs.some(p => p.id === 'p0') && rnd() < .7) ? vs.find(p => p.id === 'p0') : pick(vs), k = pick(ks); // p0 (Fear) dies first a lot, on purpose
      players.forEach(p => { if (alive.has(p.id)) { pos[p.id][0] += (rnd() - .5) * 700; pos[p.id][1] += (rnd() - .5) * 700; } });
      const kp = pos[k.id], vp = pos[v.id];
      const pl = players.filter(p => alive.has(p.id)).map(p => [p.id, Math.round(pos[p.id][0]), Math.round(pos[p.id][1]),
        p.id === k.id ? +Math.atan2(vp[1] - kp[1], vp[0] - kp[0]).toFixed(3) : p.id === v.id ? +(Math.atan2(kp[1] - vp[1], kp[0] - vp[0]) + (rnd() < .4 ? 2.4 : 0.1)).toFixed(3) : +(rnd() * 6.28).toFixed(3)]);
      kills.push({ r, t: Math.round(t), k: k.id, v: v.id, as: rnd() < .4 ? [pick(ks).id] : [], w: pick(['Vandal', 'Phantom', 'Operator', 'Sheriff']), wt: 'Weapon', sec: 0, vl: [Math.round(vp[0]), Math.round(vp[1])], pl });
      alive.delete(v.id); t += 1500 + rnd() * 9000;
    }
    const planted = rnd() < .55;
    const atk = r < 12 ? 'Red' : 'Blue';
    const planter = players.find(p => p.t === atk && alive.has(p.id)) || players.find(p => p.t === atk);
    rounds.push({ w, e: planted && w === atk ? 'Bomb detonated' : planted ? 'Bomb defused' : 'Eliminated', c: '',
      pl: planted ? { t: Math.round(t - 4000), s: pick(['A', 'B', 'C']), at: [6309, -9226], by: planter.id, pl: [] } : null,
      df: planted && w !== atk ? { t: Math.round(t + 2000), s: null, at: [6309, -9226], by: players.find(p => p.t !== atk).id, pl: [] } : null,
      ps: players.map(p => ({ id: p.id, s: Math.round(rnd() * 400), k: 0, hs: Math.round(rnd() * 3), bs: Math.round(rnd() * 6), ls: Math.round(rnd() * 2),
        dmg: [[pick(players.filter(x => x.t !== p.t)).id, Math.round(rnd() * 250), 1, 2, 0]], lv: r === 0 || r === 12 ? 800 : Math.round(1000 + rnd() * 4000), rem: 500, sp: 3000,
        wp: r === 0 || r === 12 ? 'Classic' : pick(['Vandal', 'Phantom', 'Spectre']), ar: 'Heavy Shields', ab: [1, 1, 0, 0], afk: 0 })) });
  }
  const bw = winners.split('').filter(c => c === 'B').length, rw = winners.length - bw;
  const data = { v: 1, region: 'na', match_id: '0fb192ab-93cd-4f19-a61a-38ca487545d' + rid, map: 'Haven', started_at: new Date(Date.now() - daysAgo * 86400000).toISOString(), queue: 'Custom Game', version: 'release-13.11',
    teams: [{ t: 'Blue', w: bw, l: rw }, { t: 'Red', w: rw, l: bw }], players, rounds, kills };
  DB.replays.push({ id: rid, team_id: 1, match_id: data.match_id, uploaded_by: 'u-fear', title: null, map: 'Haven', queue: 'Custom Game', started_at: data.started_at, score: bw + '-' + rw, our_team: 'Blue', data, created_at: data.started_at });
  };
  gen(7, 1, 1, 'BRBBRBBRBBRB' + 'RBBRBRBBBB');
  gen(11, 2, 3, 'RRBBRBBRRBRB' + 'BBRBRRBBBB');
  gen(23, 3, 6, 'BBRRBBRBBRBB' + 'RRBBRBB');
  gen(31, 4, 2, 'RBRRBRRBRRBR' + 'BRRBRRRR');
  DB.replays.forEach(r => { r.kind = 'team'; r.source = r.id === 1 ? 'upload' : 'auto'; r.opponent = r.id === 2 ? 'Ghost Gaming' : null; r.their_team = null; });
  // replay 4: one of Ghost Gaming's own games, pulled by scouting (they were Red)
  const sc = DB.replays.find(r => r.id === 4); Object.assign(sc, { kind: 'scout', source: 'scout', opponent: 'Ghost Gaming', their_team: 'Red', our_team: null });
  DB.replay_utils = [{ id: 1, replay_id: 1, team_id: 1, user_id: 'u-coach', round: 0, ms: 20000, kind: 'smoke', dur: 15000, x: 1822, y: -6713, x2: null, y2: null, side: 'them', label: null }];
  DB.replay_notes = [{ id: 1, replay_id: 1, team_id: 1, user_id: 'u-coach', round: 0, ms: 30000, kind: 'bad', body: 'Nobody checks Long here', created_at: new Date().toISOString() }];
})();
// With ?maps=1, answer valorant-api.com's map list with a stand-in Haven (the test machine can't reach the real site)
if (/[?&]maps=1/.test(location.search)) {
  const realFetch = window.fetch.bind(window);
  const icon = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="10" y="10" width="80" height="80" fill="#667" /></svg>');
  const haven = { displayName: 'Haven', uuid: '2bee0dc9-4ffe-519b-1cbd-7fbe763a6047', xMultiplier: 0.000075, yMultiplier: -0.000075, xScalarToAdd: 1.09345, yScalarToAdd: 0.642728, displayIcon: icon,
    callouts: [['A', 'Long', 6210, -6901], ['A', 'Site', 6309, -9226], ['B', 'Site', 1885, -9231], ['C', 'Site', -2378, -9011], ['Mid', 'Courtyard', 1822, -6713], ['C', 'Long', -3357, -5991], ['Attacker Side', 'Spawn', 1742, -2643]]
      .map(([s, r, x, y]) => ({ superRegionName: s, regionName: r, location: { x, y } })) };
  window.fetch = (u, o) => /valorant-api\.com\/v1\/maps/.test(String(u)) ? Promise.resolve(new Response(JSON.stringify({ data: [haven] }), { headers: { 'Content-Type': 'application/json' } })) : realFetch(u, o);
}
