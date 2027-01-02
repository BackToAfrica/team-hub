/* Team Hub — single-file app. Talks to Supabase (auth + database). */
(function () {
'use strict';

const CFG = window.TEAM_CONFIG || {};
const TEAM = CFG.TEAM_NAME || 'Team Hub';
document.title = TEAM;

// ---------------------------------------------------------------- helpers
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function toast(msg, ms) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms || 2600);
}
function todayISO() {
  const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function isoOf(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function addDays(iso, n) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d); }
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(String(iso).slice(0, 10) + 'T12:00:00');
  if (isNaN(d)) return esc(iso);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
function pct(v) { return v == null || v === '' || isNaN(v) ? '–' : Math.round(Number(v) * 100) + '%'; }
function num(v, dp) { return v == null || v === '' || isNaN(v) ? '–' : Number(v).toFixed(dp == null ? 0 : dp); }
function normName(n) { return String(n || '').replace(/\s*\*\s*trial\s*$/i, '').trim().toLowerCase(); }
function isTrialName(n) { return /\*\s*trial\s*$/i.test(String(n || '')); }

// "[text](url)" or a bare url -> link html
function linkHtml(v, fallbackText) {
  if (!v) return '';
  const s = String(v).trim();
  const m = s.match(/^\[([^\]]*)\]\((https?:[^)]+)\)$/);
  if (m) return '<a href="' + esc(m[2]) + '" target="_blank" rel="noopener">' + esc(m[1] || fallbackText || 'Open') + '</a>';
  if (/^https?:\/\//i.test(s)) return '<a href="' + esc(s) + '" target="_blank" rel="noopener">' + esc(fallbackText || shortUrl(s)) + '</a>';
  return inlineMd(s);
}
function shortUrl(u) { try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + (x.pathname.length > 1 ? '/…' : ''); } catch (e) { return u; } }

// --------------------------------------------------------------- markdown
function inlineMd(s) {
  let h = esc(s);
  h = h.replace(/\\([\[\]\*_\\])/g, '$1');
  h = h.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  h = h.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return h;
}
function md(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  let out = '', i = 0;
  const isTableRow = l => /^\s*\|.*\|\s*$/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { const n = Math.min(m[1].length + 1, 4); out += '<h' + n + '>' + inlineMd(m[2]) + '</h' + n + '>'; i++; continue; }
    if (isTableRow(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const cells = r => r.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(c => c.trim());
      const head = cells(l); i += 2;
      let t = '<div class="tablewrap"><table><thead><tr>' + head.map(c => '<th>' + inlineMd(c) + '</th>').join('') + '</tr></thead><tbody>';
      while (i < lines.length && isTableRow(lines[i])) { t += '<tr>' + cells(lines[i]).map(c => '<td>' + inlineMd(c) + '</td>').join('') + '</tr>'; i++; }
      out += t + '</tbody></table></div>'; continue;
    }
    if (/^\s*[-*]\s+/.test(l)) {
      out += '<ul>'; while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) { out += '<li>' + inlineMd(lines[i].replace(/^\s*[-*]\s+/, '')) + '</li>'; i++; } out += '</ul>'; continue;
    }
    if (/^\s*\d+[.)]\s+/.test(l)) {
      out += '<ol>'; while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { out += '<li>' + inlineMd(lines[i].replace(/^\s*\d+[.)]\s+/, '')) + '</li>'; i++; } out += '</ol>'; continue;
    }
    let p = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s/.test(lines[i]) && !isTableRow(lines[i]) && !/^\s*([-*]|\d+[.)])\s+/.test(lines[i])) { p.push(lines[i]); i++; }
    out += '<p>' + p.map(inlineMd).join('<br>') + '</p>';
  }
  return '<div class="md">' + out + '</div>';
}

// ------------------------------------------------------------ data model
const ROLES = ['Duelist', 'Initiator', 'Controller', 'Sentinel', 'Flex'];
const MAPS = ['Abyss', 'Ascent', 'Bind', 'Breeze', 'Corrode', 'Fracture', 'Haven', 'Icebox', 'Lotus', 'Pearl', 'Split', 'Summit', 'Sunset'];
const SECTIONS = {
  checkin: 'Daily check-in',
  my_stats: 'My stats',
  team_stats: 'Team stats & leaderboard',
  playbook: 'Playbook (set plays & pistols)',
  comms: 'Comms guide',
  reviews: 'VOD reviews & work-on list',
  scouting: 'Scouting & comp notes',
  comp_checker: 'Comp Checker & agent counters',
  patch_notes: 'Patch notes'
};

function F(k, label, type, aliases, extra) { return Object.assign({ k: k, label: label, type: type || 'text', aliases: aliases || [label] }, extra || {}); }

// Each table: label, sheet tab name in the coach's workbook, fields (with sheet header aliases), required key.
const TABLES = {
  announcements: { label: 'Announcements', builtin: true, order: 'created_at', req: 'title', fields: [
    F('title', 'Title'), F('body', 'Message', 'long'), F('pinned', 'Pinned', 'bool')] },
  drills: { label: 'Daily drills', builtin: true, sheet: 'Daily Routine', order: 'sort', asc: true, req: 'drill', fields: [
    F('role', 'Role', 'select', ['Role'], { options: ['Everyone', 'Duelist', 'Initiator', 'Controller', 'Sentinel', 'Flex', 'IGL'] }),
    F('block', 'Block'), F('minutes', 'Minutes'), F('drill', 'Drill'), F('how', 'How to do it', 'long'), F('success', 'Success looks like', 'long'), F('sort', 'Order', 'int', ['Order', 'Sort'])] },
  matches: { label: 'Matches', sheet: 'Matches', order: 'date', req: 'map', fields: [
    F('date', 'Date', 'date'), F('event', 'Event'), F('opponent', 'Opponent'), F('map', 'Map'), F('rounds_won', 'Rounds won', 'int'), F('rounds_lost', 'Rounds lost', 'int'),
    F('start_side', 'Start side'), F('type', 'Type', 'select', ['Type'], { options: ['Scrim', 'Official'] }), F('atk_won', 'Attack rounds won', 'int'), F('atk_lost', 'Attack rounds lost', 'int'),
    F('def_won', 'Defense rounds won', 'int'), F('def_lost', 'Defense rounds lost', 'int'), F('pistols_won', 'Pistols won (0-2)', 'int', ['Pistols won']), F('vod_link', 'VOD link', 'link'), F('notes', 'Notes', 'long')] },
  player_stats: { label: 'Player stats', sheet: 'Player Stats', order: 'date', req: 'player', fields: [
    F('date', 'Date', 'date'), F('map', 'Map'), F('player', 'Player'), F('agent', 'Agent'), F('rounds', 'Rounds', 'int'), F('kills', 'Kills', 'int'), F('deaths', 'Deaths', 'int'),
    F('assists', 'Assists', 'int'), F('kd', 'K/D', 'num'), F('hs_kills', 'Headshot kills', 'int'), F('hs_kill_pct', 'Headshot kill %', 'pct'), F('true_hs_pct', 'True HS %', 'pct'),
    F('first_kills', 'First kills', 'int'), F('first_deaths', 'First deaths', 'int'), F('trades', 'Trade kills', 'int', ['Trades', 'Trade kills']), F('traded_deaths', 'Deaths traded', 'int', ['Deaths traded']),
    F('grade', 'Grade', 'text', ['Grade']), F('review_id', 'VOD review #', 'int'), F('source', 'Source'), F('notes', 'Notes', 'long')] },
  utility_usage: { label: 'Utility usage', sheet: 'Utility Usage', order: 'date', req: 'player', fields: [
    F('date', 'Date', 'date'), F('map', 'Map'), F('player', 'Player'), F('agent', 'Agent'), F('rounds', 'Rounds', 'int'), F('util_per_round', 'Util per round', 'num'),
    F('q_casts', 'Ability 1 (Q)', 'int'), F('e_casts', 'Ability 2 (E)', 'int'), F('c_casts', 'Grenade (C)', 'int'), F('ults_used', 'Ults used', 'int'), F('ults_available', 'Ults available', 'int'),
    F('died_with_util', 'Died with util left', 'int'), F('util_before_fight', 'Util before first fight', 'pct'), F('source', 'Source'), F('notes', 'Notes', 'long')] },
  set_plays: { label: 'Set plays', sheet: 'Set Plays', order: 'map', asc: true, req: 'play_name', fields: [
    F('play_name', 'Play name'), F('map', 'Map'), F('side', 'Side'), F('type', 'Type'), F('valoplant', 'ValoPlant', 'link', ['Valoplant link', 'ValoPlant link', 'ValoPlant']), F('site', 'Site'),
    F('how', 'How it works', 'long'), F('duelist_job', 'Duelist job', 'long'), F('initiator_job', 'Initiator job', 'long'), F('controller_job', 'Controller job', 'long'),
    F('sentinel_job', 'Sentinel job', 'long'), F('flex_job', 'Flex job', 'long'), F('seen_in', 'Seen in', 'link', ['Seen in (VOD + time)', 'Seen in']), F('taken_from', 'Taken from')] },
  pistol_rounds: { label: 'Pistol rounds', sheet: 'Pistol Rounds', order: 'date', req: 'team', fields: [
    F('date', 'Date', 'date'), F('team', 'Team that ran it', 'text', ['Team that ran it (vs)', 'Team that ran it']), F('map', 'Map'), F('side', 'Side'), F('round', 'Round'), F('result', 'Result'),
    F('loadouts', 'Loadouts', 'long', ['Loadouts (each player)', 'Loadouts']), F('setup', 'Setup', 'long', ['Setup (start positions)', 'Setup']),
    F('utility', 'Utility used', 'long', ['Utility used (who / what / where / when)', 'Utility used']), F('timeline', 'How it played out', 'long', ['How it played out (timeline)', 'How it played out']),
    F('why', 'Why it won', 'long', ['Why it won (or lost)', 'Why it won']), F('how_we_run', 'How we run it', 'long', ['How we run it (role by role)', 'How we run it']),
    F('how_to_beat', 'How to beat it', 'long'), F('set_play', 'Set Play name'), F('valoplant', 'ValoPlant', 'link'), F('watch', 'Watch it', 'link'), F('taken_from', 'Taken from')] },
  guides: { label: 'Guides (comms etc.)', builtin: true, order: 'sort', asc: true, req: 'title', fields: [
    F('title', 'Title'), F('section', 'Shown in', 'select', ['Section'], { options: ['comms', 'playbook', 'reviews', 'scouting'] }), F('body', 'Text (markdown)', 'long'), F('sort', 'Order', 'int')] },
  reviews: { label: 'VOD reviews', sheet: 'VOD Queue', order: 'date', req: 'vod', keep: r => !!(r.summary || r.body), fix: r => { if (!r.title) r.title = [r.opponent, r.type].filter(Boolean).join(' · ') || 'VOD review'; return r; }, fields: [
    F('date', 'Date', 'date'), F('title', 'Title'), F('opponent', 'Opponent / teams', 'text', ['Opponent']), F('type', 'Type'), F('map', 'Map'), F('score', 'Final score'), F('team_a_name', 'Team A name'), F('team_b_name', 'Team B name'), F('team_a_score', 'Team A score', 'int'), F('team_b_score', 'Team B score', 'int'), F('our_score', 'Our team score', 'int'), F('opponent_score', 'Opponent score', 'int'), F('match_result', 'Result', 'select', ['Result'], { options: ['Win', 'Loss', 'Draw'] }), F('match_duration_seconds', 'Duration (seconds)', 'int'), F('vod', 'VOD link', 'link'),
    F('starts_at', 'Starts at'), F('pov', 'POV player'), F('whose', 'Whose POV', 'select', ['Whose POV'], { options: ['Our team', 'Opponent (vs us)', 'Other teams'] }),
    F('summary', 'Key takeaways', 'long', ['Notes from Claude', 'Key takeaways']), F('body', 'Notes & tips for players (markdown, timestamps like 12:34 become clickable)', 'long', ['Player notes (shown in app)', 'Player notes']),
    F('link', 'Coach-only doc link', 'link', ['Review'])] },
  work_on: { label: 'Work on', sheet: 'Work On', order: 'date', req: 'issue', fields: [
    F('date', 'Date', 'date'), F('source', 'From VOD', 'text', ['From VOD', 'Source', 'Scrim']), F('area', 'Area', 'select', ['Area'], { options: ['Comms', 'Utility', 'Trades', 'Opening duels', 'Executes', 'Retakes', 'Post-plant', 'Defense setups', 'Rotations', 'Economy', 'Positioning', 'Aim / mechanics', 'Mid-round calls'] }),
    F('player', 'Player (or Team)', 'text', ['Player']), F('issue', 'What we need to work on', 'long', ['What we need to work on', 'Issue']), F('tip', 'How to fix it', 'long', ['How to fix it', 'Tip']),
    F('priority', 'Priority', 'select', ['Priority'], { options: ['High', 'Medium', 'Low'] }), F('status', 'Status', 'select', ['Status'], { options: ['Open', 'Working on it', 'Fixed'] }),
    F('watch', 'Watch it', 'link', ['Watch it']), F('drill', 'Drill', 'long', ['Drill']),
    F('metric', 'Track with a stat (optional)', 'select', ['Track with'], { options: ['', 'First deaths per round', 'First kills per round', 'Opening duel win %', 'K/D', 'Deaths traded %', 'Trade kills per round', 'Headshot %', 'Performance score',
      'Team: pistol win %', 'Team: attack round win %', 'Team: defense round win %', 'Team: rounds 2–3 after a won pistol', 'Team: first kill is ours %', 'Team: anti-eco win %'] }),
    F('target', 'Target for that stat (optional, e.g. 0.12 or 60%)', 'num', ['Target'])], keepOnAdd: ['review_id'] },
  opponent_scouting: { label: 'Opponent scouting', sheet: 'Opponent Scouting', order: 'date', req: 'opponent', fields: [
    F('date', 'Date', 'date'), F('opponent', 'Opponent'), F('map', 'Map'), F('veto', 'Their veto'), F('source', 'Source'), F('pistol_plan', 'Pistol plan (attack)', 'long'),
    F('fav_attack_site', 'Favorite attack site'), F('defense_setup', 'Defense setup', 'long'), F('after_losing', 'After losing a round', 'long'),
    F('first_fights', 'Takes first fights'), F('star_player', 'Star player'), F('weakness', 'Weakness to attack', 'long'), F('notes', 'Notes', 'long')] },
  comp_notes: { label: 'Comp notes', sheet: 'Comp Notes', order: 'date', req: 'a1', fields: [
    F('date', 'Date', 'date'), F('a1', 'Agent 1'), F('a2', 'Agent 2'), F('a3', 'Agent 3'), F('a4', 'Agent 4'), F('a5', 'Agent 5'), F('map', 'Map'),
    F('team', 'Team that ran it'), F('result', 'Result vs it'), F('weaknesses', 'Weaknesses seen / what beat it', 'long'), F('watch', 'Watch it', 'link')] },
  agent_counters: { label: 'Agent counters', shared: true, sheet: 'Agent Counters', order: 'agent', asc: true, req: 'agent', fields: [
    F('agent', 'Agent'), F('role', 'Role'), F('brings', 'What they bring', 'long'), F('weaknesses', 'Weaknesses', 'long'),
    F('beat_attack', 'Beat them when they attack', 'long', ['Beat them when THEY attack (we defend)', 'Beat them when they attack']),
    F('beat_defense', 'Beat them when they defend', 'long', ['Beat them when THEY defend (we attack)', 'Beat them when they defend']),
    F('counters', 'Best counters', 'long', ['Best counters (util / agents)', 'Best counters']),
    F('smokes', 'Smokes'), F('flash', 'Flash'), F('recon', 'Recon'), F('stall', 'Stall', 'text', ['Stall / flank', 'Stall']), F('entry', 'Entry'), F('heal', 'Heal'),
    F('seen', 'Seen in VODs', 'long'), F('updated', 'Last updated')] },
  roster: { label: 'Roster slots', sheet: 'Roster', order: 'name', asc: true, req: 'name', merge: true, fields: [
    F('name', 'Name', 'text', ['Player (IGN)', 'Player', 'Name']), F('ign', 'In-game name', 'text', ['Player (IGN)', 'IGN', 'In-game name']), F('discord', 'Discord username', 'text', ['Discord username', 'Discord']),
    F('role', 'Role', 'select', ['Role'], { options: ROLES }), F('is_igl', 'IGL', 'bool', ['IGL?', 'IGL']), F('is_trial', 'Trial', 'bool', ['Trial', 'Trial player']), F('status', 'Status', 'select', ['Status'], { options: ['Active', 'Bench'] })] },
  game_plans: { label: 'Game plans', order: 'match_date', req: 'opponent', keepOnAdd: ['scrim_id'], fields: [
    F('opponent', 'Opponent'), F('match_date', 'Match date', 'date'), F('maps', 'Maps (comma separated)'), F('their_tendencies', 'Their tendencies (how they play)', 'long'),
    F('comp', 'Our comp (per map)', 'long'), F('attack_plan', 'Attack plan', 'long'), F('defense_plan', 'Defense plan', 'long'), F('pistols', 'Pistol rounds', 'long'),
    F('anti_strat', 'Anti-strat (if they do X, we do Y)', 'long'), F('notes', 'Notes', 'long'), F('published', 'Players can see it', 'bool')] },
  patch_notes: { label: 'Patch notes', shared: true, sheet: 'Patch Notes', order: 'date', req: 'changed', fields: [
    F('patch', 'Patch'), F('date', 'Date', 'date'), F('category', 'Category'), F('item', 'Agent / item'), F('effect', 'Effect'), F('changed', 'What changed', 'long'), F('coach_notes', 'Coach notes', 'long')] }
};

// --------------------------------------------------------------- database
let sb = null;
const S = { session: null, me: null, team: null, route: 'home', cache: {} };
function teamName() { return (S.team && S.team.name) || TEAM; }
// can this person edit a table (shared tables: owner only)
// Assistant coaches and analysts can add and edit these (not the roster, members, team settings or map picks)
const STAFF_TABLES = ['reviews', 'work_on', 'matches', 'player_stats', 'utility_usage', 'set_plays', 'pistol_rounds', 'opponent_scouting', 'comp_notes', 'game_plans'];
// Other teams' coaches can read these, so always filter them to our own team
const CROSS_TABLES = ['matches', 'player_stats', 'utility_usage', 'reviews', 'comp_notes'];
const STAFF_ROLES = ['Assistant coach', 'Analyst'];
function isStaff() { return !!(S.me && (S.me.is_coach || S.me.staff_role)); }
function staffLabel(m) { return m.staff_role || (m.is_coach ? 'Head coach' : ''); }
// coach types: the first three have full access (run the team); the last two are staff access
const COACH_TYPES = ['Head coach', 'Team owner', 'Manager', 'Assistant coach', 'Analyst'];
const FULL_COACH = ['Head coach', 'Team owner', 'Manager'];
function canEdit(table) { return !!(S.me && ((S.me.is_coach && (!(TABLES[table] || {}).shared || S.me.is_admin)) || (S.me.staff_role && STAFF_TABLES.includes(table)))); }

const db = {
  async list(table, opts) {
    opts = opts || {};
    const cfg = TABLES[table] || {};
    const source = table === 'reviews' && !isStaff() ? 'player_reviews' : table;
    const columns = table === 'reviews' && isStaff()
      ? 'id,created_at,date,title,opponent,type,map,vod,summary,body,team_id,starts_at,pov,whose,published,our_score,opponent_score,match_result,match_duration_seconds,score,team_a_name,team_b_name,team_a_score,team_b_score'
      : '*';
    let q = sb.from(source).select(columns);
    if (opts.eq) for (const k in opts.eq) q = q.eq(k, opts.eq[k]);
    if (opts.gte) for (const k in opts.gte) q = q.gte(k, opts.gte[k]);
    if (CROSS_TABLES.includes(table) && S.me && S.me.team_id && !(opts.eq && 'team_id' in opts.eq)) q = q.eq('team_id', S.me.team_id);
    const order = opts.order || cfg.order || 'id';
    q = q.order(order, { ascending: opts.asc != null ? opts.asc : !!cfg.asc, nullsFirst: false });
    if (order !== 'id') q = q.order('id', { ascending: true });
    q = q.limit(opts.limit || 2000);
    const { data, error } = await q;
    if (error) { console.warn(table, error); return []; }
    return data || [];
  },
  async insert(table, rows) {
    const { error } = await sb.from(table).insert(rows);
    if (error) throw error;
  },
  async update(table, id, patch) {
    const { error } = await sb.from(table).update(patch).eq('id', id);
    if (error) throw error;
  },
  async remove(table, id) {
    const { error } = await sb.from(table).delete().eq('id', id);
    if (error) throw error;
  },
  async clear(table) {
    let q = sb.from(table).delete().gt('id', 0);
    if (!(TABLES[table] || {}).shared) q = q.eq('team_id', S.me.team_id); // never touch other teams or built-in rows
    const { error } = await q;
    if (error) throw error;
  }
};

function can(sec) {
  const me = S.me; if (!me || !me.approved) return false;
  if (me.is_coach || me.staff_role) return true;
  const v = me.visibility || {};
  return v[sec] !== false;
}

// ------------------------------------------------------------------ boot
// Where the sign-in is kept. Some browsers (privacy settings, cleaner extensions) block or wipe this site's saved data,
// which used to drop the sign-in straight after Discord and loop back to "Sign in". Keep it in memory too, and fall back to
// per-tab storage, so the player stays signed in; S.storageBlocked shows them how to fix their browser for next time.
const AUTH_MEM = {};
const authStorage = {
  getItem(k) {
    if (k in AUTH_MEM) return AUTH_MEM[k];
    try { const v = localStorage.getItem(k); if (v != null) return v; } catch (e) {}
    try { const v = sessionStorage.getItem(k); if (v != null) return v; } catch (e) {}
    return null;
  },
  setItem(k, v) {
    AUTH_MEM[k] = v;
    let ok = false;
    try { localStorage.setItem(k, v); ok = localStorage.getItem(k) === v; } catch (e) {}
    if (!ok) { S.storageBlocked = true; try { sessionStorage.setItem(k, v); } catch (e) {} }
  },
  removeItem(k) {
    delete AUTH_MEM[k];
    try { localStorage.removeItem(k); } catch (e) {}
    try { sessionStorage.removeItem(k); } catch (e) {}
  }
};
function storageWarn() {
  if (!S.storageBlocked || S.storageWarned) return;
  S.storageWarned = true;
  toast('Your browser is blocking this site from saving your sign-in, so you\'ll have to sign in again next time. In Chrome: click the icon left of the web address → Site settings → allow Cookies and site data (or turn off cleaner/privacy extensions for this site).', 12000);
}
async function boot() {
  if (!CFG.SUPABASE_URL || /PASTE_/.test(CFG.SUPABASE_URL) || !CFG.SUPABASE_ANON_KEY || /PASTE_/.test(CFG.SUPABASE_ANON_KEY)) {
    $('#app').innerHTML = '<div class="auth"><div class="card stack"><h1>' + esc(TEAM) + '</h1>' +
      '<p>This app isn\'t connected to its database yet.</p><p class="muted">Open <b>config.js</b> and paste your Supabase Project URL and anon public key (Supabase → Project Settings → API), then deploy again. The setup guide (README) walks through it.</p></div></div>';
    return;
  }
  if (!window.supabase || !window.supabase.createClient) {
    $('#app').innerHTML = '<div class="auth"><div class="card"><h1>Can\'t load</h1><p>Couldn\'t load the Supabase library. Check your internet connection and refresh.</p></div></div>';
    return;
  }
  // Remember what the sign-in redirect brought back, so a failed Discord sign-in says why instead of silently showing "Sign in" again.
  const qs = new URLSearchParams(location.search), hs = new URLSearchParams(location.hash.replace(/^#/, ''));
  S.authReturn = { code: qs.get('code') || hs.get('access_token'), error: qs.get('error_description') || hs.get('error_description') || qs.get('error') || hs.get('error') };
  const jm = location.hash.match(/^#\/join\/([A-Za-z0-9]+)/);
  if (jm) { try { localStorage.setItem('th_join', jm[1].toUpperCase()); } catch (e) {} location.hash = '#/home'; }
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { flowType: 'implicit', detectSessionInUrl: true, persistSession: true, storage: authStorage } });
  if (/^#\/t\//.test(location.hash)) { // public team page: no sign-in
    window.addEventListener('hashchange', () => { if (/^#\/t\//.test(location.hash)) renderPublic(); else location.reload(); });
    await renderPublic(); return;
  }
  // Implicit sign-in (not PKCE): Discord can finish in a different browser or app than the one that started it, and that browser still gets signed in.
  // Keep the auth-state callback synchronous. Supabase holds an internal
  // auth lock while notifying listeners; awaiting database work (start/loadMe)
  // inside this callback can deadlock sign-in on some clients.
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') { S.session = session; renderSetPassword(); return; }
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
      const had = S.session && S.session.user && S.session.user.id;
      S.session = session;
      if (event !== 'SIGNED_IN' || had !== (session && session.user && session.user.id)) {
        setTimeout(() => {
          start().catch(err => {
            console.error('Team Hub failed to refresh after an auth change:', err);
            const app = $('#app');
            if (app) app.innerHTML = '<div class="auth"><div class="card error">Could not load your account. Please refresh and try again.</div></div>';
          });
        }, 0);
      }
    }
  });
  const { data, error: sessErr } = await sb.auth.getSession();
  S.session = data.session;
  if (!S.session && (S.authReturn.code || S.authReturn.error)) {
    const why = S.authReturn.error || (sessErr && sessErr.message) || '';
    S.authMsg = { text: 'Discord sign-in didn\'t finish' + (why ? ' (' + why + ')' : '') + '. Open the invite link in the same browser you sign in to Discord with (not inside the Discord app), then press Continue with Discord again.' };
  }
  if (S.authReturn.code || S.authReturn.error) { try { history.replaceState(null, '', location.pathname + (location.hash && !/^#(error|access_token)/.test(location.hash) ? location.hash : '#/home')); } catch (e) {} }
  window.addEventListener('hashchange', () => { S.route = (location.hash.slice(2) || 'home').split('/')[0]; render(); });
  await start();
}

async function loadMe() {
  if (!S.session) { S.me = null; return; }
  const { data } = await sb.from('profiles').select('*').eq('id', S.session.user.id).limit(1);
  S.me = (data && data[0]) || null;
  S.team = null;
  if (S.me && S.me.team_id) {
    const { data: t } = await sb.from('teams').select('*').eq('id', S.me.team_id).limit(1);
    S.team = (t && t[0]) || null;
    if (S.me.is_admin) { S.me.is_coach = true; S.me.approved = true; } // the app owner can run any team they open
  }
}

async function start() {
  if (!S.session) { renderAuth('signin', S.authMsg); S.authMsg = null; return; }
  await loadMe();
  S.cache = {};
  S.route = (location.hash.slice(2) || 'home').split('/')[0];
  render();
  storageWarn();
  // quietly refresh this player's Riot games once per visit (the server skips it if it ran in the last 5 minutes)
  if (S.me && S.me.team_id && !S.riotTried) { S.riotTried = true;
    sb.from('riot_links').select('user_id').eq('user_id', S.me.id).maybeSingle().then(({ data }) => { if (data) riotCall({ action: 'sync' }).then(r => { if (r && r.new_games) { S.cache = {}; } }).catch(() => {}); }).catch(() => {}); }
}

// ------------------------------------------------------------------ auth
const DISCORD_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.4 18.4 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.6-13.7ZM8.3 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm7.4 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z"/></svg>';
async function discordLogin() {
  const { error } = await sb.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo: location.origin + location.pathname, scopes: 'identify email' } });
  if (error) toast(error.message);
}
function savedInvite() { try { return localStorage.getItem('th_join') || ''; } catch (e) { return ''; } }
function renderAuth(mode, msg) {
  if (!CFG.ALLOW_EMAIL_LOGIN && mode !== 'email') {
    $('#app').innerHTML = '<div class="auth"><h1>' + esc(TEAM) + '</h1><div class="card stack" style="text-align:center">' +
      '<h2>Sign in</h2>' + (savedInvite() ? '<div class="ok" style="margin-bottom:10px">You\'ve been invited to join a team (code <b>' + esc(savedInvite()) + '</b>). Sign in with Discord, then press <b>Join</b>.</div>' : '<p class="muted">Use your Discord account. New here? After signing in you can register your team, or join your team with the code your coach gives you.</p>') +
      '<button class="btn discord" id="dlogin" style="width:100%">' + DISCORD_SVG + ' Continue with Discord</button>' +
      (msg ? '<div class="' + (msg.ok ? 'ok' : 'error') + '">' + esc(msg.text) + '</div>' : '') + '</div></div>';
    $('#dlogin').onclick = discordLogin;
    return;
  }
  if (mode === 'email') mode = 'signin';
  const signup = mode === 'signup', forgot = mode === 'forgot';
  $('#app').innerHTML =
    '<div class="auth"><h1>' + esc(TEAM) + '</h1><div class="card">' +
    '<h2>' + (signup ? 'Create your account' : forgot ? 'Reset password' : 'Sign in') + '</h2>' +
    '<form id="authform">' +
    (signup ? '<label class="f"><span>Your name</span><input name="display_name" required autocomplete="name"></label>' +
      '<label class="f"><span>In-game name (exactly as in Valorant, without the #tag)</span><input name="ign" required></label>' +
      '<label class="f"><span>Main role</span><select name="role">' + ROLES.map(r => '<option>' + r + '</option>').join('') + '</select></label>' : '') +
    '<label class="f"><span>Email</span><input name="email" type="email" required autocomplete="email"></label>' +
    (forgot ? '' : '<label class="f"><span>Password</span><input name="password" type="password" required minlength="6" autocomplete="' + (signup ? 'new-password' : 'current-password') + '"></label>') +
    '<div id="authmsg" class="' + (msg && msg.ok ? 'ok' : 'error') + '">' + esc(msg ? msg.text : '') + '</div>' +
    '<button class="btn" style="width:100%;margin-top:10px">' + (signup ? 'Create account' : forgot ? 'Email me a reset link' : 'Sign in') + '</button>' +
    '</form><button class="btn discord" id="dlogin" style="width:100%;margin-top:12px">' + DISCORD_SVG + ' Continue with Discord</button><div class="row spread small" style="margin-top:14px">' +
    (signup || forgot ? '<a href="#" data-mode="signin">Back to sign in</a>' : '<a href="#" data-mode="signup">New here? Create an account</a><a href="#" data-mode="forgot">Forgot password?</a>') +
    '</div></div></div>';
  $$('[data-mode]').forEach(a => a.onclick = e => { e.preventDefault(); renderAuth(a.dataset.mode === 'signin' ? 'email' : a.dataset.mode); });
  $('#dlogin').onclick = discordLogin;
  $('#authform').onsubmit = async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const out = $('#authmsg'); out.className = 'error'; out.textContent = '';
    try {
      if (signup) {
        const { data, error } = await sb.auth.signUp({ email: fd.email, password: fd.password,
          options: { data: { display_name: fd.display_name, ign: fd.ign, role: fd.role }, emailRedirectTo: location.origin + location.pathname } });
        if (error) throw error;
        if (!data.session) { renderAuth('signin', { ok: true, text: 'Account created. Check your email to confirm it, then sign in.' }); return; }
      } else if (forgot) {
        const { error } = await sb.auth.resetPasswordForEmail(fd.email, { redirectTo: location.origin + location.pathname });
        if (error) throw error;
        out.className = 'ok'; out.textContent = 'If that email has an account, a reset link is on its way.';
      } else {
        const { error } = await sb.auth.signInWithPassword({ email: fd.email, password: fd.password });
        if (error) throw error;
      }
    } catch (err) { out.textContent = err.message || String(err); }
    btn.disabled = false;
  };
}

function renderSetPassword() {
  $('#app').innerHTML = '<div class="auth"><h1>' + esc(TEAM) + '</h1><div class="card"><h2>Choose a new password</h2>' +
    '<form id="pwform"><label class="f"><span>New password</span><input name="p" type="password" minlength="6" required></label>' +
    '<div id="pwmsg" class="error"></div><button class="btn" style="width:100%">Save password</button></form></div></div>';
  $('#pwform').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: e.target.p.value });
    if (error) { $('#pwmsg').textContent = error.message; return; }
    toast('Password saved'); location.hash = '#/home'; start();
  };
}

// ---------------------------------------------------------------- layout
const ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.5c2.6.2 4.4 2 5 5"/>',
  check: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M8 12.5l3 3 5-6"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  book: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 21.5V4.5"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  shield: '<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/>',
  play: '<rect x="2.5" y="4.5" width="19" height="15" rx="3"/><path d="M10 9v6l5-3z"/>',
  doc: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  globe: '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c2.6 2.6 3.9 5.8 3.9 9.5s-1.3 6.9-3.9 9.5c-2.6-2.6-3.9-5.8-3.9-9.5S9.4 5.1 12 2.5z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.2-6 8-6s7 2 8 6"/>',
  target: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.5"/>',
  cal: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  map: '<path d="M9 4L3 6.5v13.5L9 17.5l6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  swap: '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>',
  cross: '<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  pin: '<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>'
};
function icon(n) { return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[n] || '') + '</svg>'; }
const NAV = [
  { r: 'home', label: 'Home', sec: null, i: 'home', g: 'Overview' },
  { r: 'team', label: 'Team', sec: null, i: 'users', g: 'Team' },
  { r: 'schedule', label: 'Schedule', sec: null, i: 'cal', g: 'Team' },
  { r: 'checkin', label: 'My check-ins', sec: 'checkin', i: 'check', g: 'Performance' },
  { r: 'stats', label: 'My stats', sec: 'my_stats', i: 'chart', g: 'Performance' },
  { r: 'workon', label: 'Work on', sec: 'reviews', i: 'target', g: 'Performance' },
  { r: 'practice', label: 'Practice plan', sec: null, i: 'route', g: 'Development' },
  { r: 'goals', label: 'Season goals', sec: null, i: 'flag', g: 'Development' },
  { r: 'live', label: 'Live match', sec: 'scouting', i: 'bolt', g: 'Match prep' },
  { r: 'prep', label: 'Match prep center', sec: 'scouting', i: 'target', g: 'Match prep' },
  { r: 'plans', label: 'Game plans', sec: 'scouting', i: 'flag', g: 'Match prep' },
  { r: 'veto', label: 'Veto simulator', sec: 'team_stats', i: 'swap', g: 'Match prep', staff: true },
  { r: 'maps', label: 'Map pool', sec: 'team_stats', i: 'map', g: 'Match prep' },
  { r: 'analytics', label: 'Scrim analytics', sec: 'team_stats', i: 'chart', g: 'Performance', staff: true },
  { r: 'killmap', label: 'Kill maps', sec: 'team_stats', i: 'pin', g: 'Performance', staff: true },
  { r: 'strats', label: 'Strat board', sec: 'playbook', i: 'route', g: 'Match prep' },
  { r: 'playbook', label: 'Playbook', sec: ['playbook', 'comms'], i: 'book', g: 'Match prep' },
  { r: 'lineups', label: 'Lineups', sec: 'playbook', i: 'pin', g: 'Match prep' },
  { r: 'comms', label: 'Comms', sec: 'comms', i: 'mic', g: 'Match prep' },
  { r: 'scouting', label: 'Scouting', sec: 'scouting', i: 'eye', g: 'Match prep' },
  { r: 'comps', label: 'Comp Checker', sec: 'comp_checker', i: 'shield', g: 'Match prep' },
  { r: 'reviews', label: 'VOD reviews', sec: 'reviews', i: 'play', g: 'Match prep' },
  { r: 'replays', label: 'Match replays', sec: null, i: 'play', g: 'Match prep' },
  { r: 'clips', label: 'Clip library', sec: null, i: 'play', g: 'Match prep' },
  { r: 'patches', label: 'Patch notes', sec: 'patch_notes', i: 'doc', g: 'Match prep' },
  { r: 'games', label: 'My games', sec: null, i: 'chart', g: 'Development' },
  { r: 'aim', label: 'Aim tracker', sec: null, i: 'cross', g: 'Development' },
  { r: 'paths', label: 'Training path', sec: null, i: 'route', g: 'Development' },
  { r: 'streaks', label: 'Streaks & goals', sec: null, i: 'flag', g: 'Development' },
  { r: 'notes', label: '1-on-1', sec: null, i: 'chat', g: 'Development' },
  { r: 'attendance', label: 'Attendance', sec: null, i: 'check', g: 'Team', staff: true },
  { r: 'agents', label: 'Agents', sec: null, i: 'shield', g: 'Development' },
];
// The menu: each item is a hub; pages in the same hub share a tab strip at the top.
const HUBS = [
  { label: 'Home', i: 'home', g: 'Overview', pages: ['home'] },
  { label: 'Team', i: 'users', g: 'Team', pages: ['team'] },
  { label: 'Schedule', i: 'cal', g: 'Team', pages: ['schedule', 'attendance'] },
  { label: 'VOD review', i: 'play', g: 'Get better', pages: ['reviews', 'replays', 'clips', 'comms'] },
  { label: 'Improve', i: 'target', g: 'Get better', pages: ['workon', 'practice', 'paths'] },
  { label: 'Agents', i: 'shield', g: 'Get better', pages: ['agents'] },
  { label: 'My stats', i: 'chart', g: 'Get better', pages: ['stats', 'games'] },
  { label: 'My progress', i: 'flag', g: 'Get better', pages: ['checkin', 'streaks', 'goals', 'aim'] },
  { label: '1-on-1', i: 'chat', g: 'Get better', pages: ['notes'] },
  { label: 'Playbook', i: 'book', g: 'Prepare', pages: ['playbook', 'strats', 'lineups'] },
  { label: 'Opponents', i: 'eye', g: 'Prepare', pages: ['prep', 'plans', 'scouting', 'veto', 'comps', 'live'] },
  { label: 'Maps & analytics', i: 'map', g: 'Prepare', pages: ['maps', 'analytics', 'killmap'] }
];
const HUB_TAB = { reviews: 'VODs', replays: 'Match replays', clips: 'Clips', comms: 'Comms', workon: 'Work on', practice: 'Practice plan', paths: 'Skills', stats: 'Stats', games: 'My Riot games',
  checkin: 'Check-ins', streaks: 'Streaks', goals: 'Season goals', aim: 'Aim', playbook: 'Plays & comms', strats: 'Strat board', lineups: 'Lineups',
  prep: 'Overview', plans: 'Game plans', scouting: 'Scouting', veto: 'Veto', comps: 'Comps', live: 'Live match', maps: 'Map pool', analytics: 'Scrim analytics', killmap: 'Kill maps',
  schedule: 'Availability', attendance: 'Attendance' };
function hubPages(h) { return h.pages.filter(r => { const n = NAV.find(x => x.r === r); return n && navAllowed(n); }); }
function hubOf(route) { return HUBS.find(h => h.pages.includes(route)) || null; }
function hubTabsHtml(route) {
  const h = hubOf(route); if (!h) return '';
  const pages = hubPages(h); if (pages.length < 2) return '';
  return '<nav class="tabs hubtabs" aria-label="' + esc(h.label) + '">' + pages.map(r => '<a href="#/' + r + '"' + (r === route ? ' class="active" aria-current="page"' : '') + '>' + esc(HUB_TAB[r] || (NAV.find(x => x.r === r) || {}).label || r) + '</a>').join('') + '</nav>';
}
function navAllowed(n) {
  if (n.staff && !isStaff()) return false; // coach tools: veto, analytics, VOD reviews
  if (!n.sec) return true;
  if (isStaff() && !S.me.ign && (n.r === 'checkin' || n.r === 'stats')) return false; // coach without an IGN doesn't need these
  return Array.isArray(n.sec) ? n.sec.some(can) : can(n.sec);
}

// One page view per page per hour per person, for the owner's Health page.
function trackView(route) {
  try {
    const k = 'th_pv_' + route, now = Date.now(), last = Number(sessionStorage.getItem(k) || 0);
    if (now - last < 3600000) return;
    sessionStorage.setItem(k, String(now));
    sb.from('page_views').insert([{ route: route }]).then(() => null, () => null);
  } catch (e) { /* counting is optional */ }
}
function render() {
  const me = S.me;
  if (me && !me.team_id) { renderOnboard(); return; }
  if (!me || !me.approved) { renderPending(); return; }
  const items = NAV.filter(navAllowed);
  if (!items.some(n => n.r === S.route) && S.route !== 'player' && !((S.route === 'coach' || S.route === 'explore' || S.route === 'report' || S.route === 'tryouts' || S.route === 'finder') && isStaff()) && S.route !== 'card' && !((S.route === 'owner' || S.route === 'health') && me.is_admin) && S.route !== 'account') S.route = 'home';
  const ownerView = me.is_admin && S.team && S.team.owner_id !== me.id;
  const link = (r, label, i) => '<a href="#/' + r + '" class="' + (S.route === r ? 'active' : '') + '">' + icon(i) + '<span>' + esc(label) + '</span></a>';
  const hubLink = h => { const pages = hubPages(h); if (!pages.length) return ''; const on = pages.includes(S.route); const to = on ? S.route : pages[0];
    return '<a href="#/' + to + '" class="' + (on ? 'active' : '') + '">' + icon(h.i) + '<span>' + esc(h.label) + '</span></a>'; };
  const navHtml = groupBy(HUBS, 'g').map(([g, list]) => { const inner = list.map(hubLink).join(''); return inner ? '<div class="nav-g">' + esc(g) + '</div>' + inner : ''; }).join('') +
    (isStaff() || me.is_admin ? '<div class="nav-g">Manage</div>' : '') +
    (isStaff() ? link('coach', me.is_coach ? 'Coach panel' : 'Staff panel', 'gear') + link('report', 'Weekly report', 'doc') + link('tryouts', 'Tryouts', 'users') : '') +
    (me.is_admin ? link('owner', 'All teams', 'globe') + link('health', 'Health', 'bolt') : '') + installLinkHtml();
  $('#app').innerHTML =
    '<div class="topbar"><button id="menubtn" aria-label="Menu">☰</button><span class="topbar-mark">TH</span><div class="topbar-title"><b>' + esc(teamName()) + '</b><span class="small muted">Competitive workspace</span></div><a class="topbar-profile" href="#/account">' + avatar(me, 30) + '<span>' + esc(firstName(me)) + '</span></a></div>' +
    '<div class="layout"><aside class="sidebar" id="sidebar"><div class="brand"><span class="dot"></span><span class="bn">' + esc(teamName()) + '</span>' + (S.team && S.team.tag ? '<span class="tag">' + esc(S.team.tag) + '</span>' : '') + '</div>' +
    (ownerView ? '<a href="#/owner" class="ownerbar">Owner view: another team.<br><b>Back to all teams</b></a>' : '') +
    '<nav class="nav">' + navHtml + '</nav>' +
    '<a href="#/account" class="me' + (S.route === 'account' ? ' active' : '') + '">' + avatar(me, 34) + '<div class="grow"><div class="t">' + esc(nameOf(me)) + '</div><div class="small muted">' +
      esc([me.discord ? '@' + me.discord : '', isStaff() ? staffLabel(me) : me.role].filter(Boolean).join(' · ')) + '</div></div></a></aside>' +
    '<main class="main">' + hubTabsHtml(S.route) + '<div id="main"><div class="muted">Loading…</div></div></main></div>';
  $('#menubtn').onclick = () => $('#sidebar').classList.toggle('open');
  $$('#sidebar a').forEach(a => a.addEventListener('click', () => $('#sidebar').classList.remove('open')));
  window.scrollTo(0, 0);
  trackView(S.route);
  const page = PAGES[S.route] || PAGES.home;
  const seq = S.renderSeq = (S.renderSeq || 0) + 1;
  Promise.resolve(page($('#main'))).catch(err => { if (seq !== S.renderSeq) return; /* a newer render replaced this page */ $('#main').innerHTML = '<div class="card error">Something went wrong: ' + esc(err.message || err) + '</div>'; console.error(err); logError('[' + S.route + '] ' + (err.message || err), err && err.stack); });
}

async function renderOnboard() {
  const me = S.me;
  let invites = [];
  try { const { data } = await sb.rpc('my_invites'); invites = data || []; } catch (e) { invites = []; }
  let saved = ''; try { saved = localStorage.getItem('th_join') || ''; } catch (e) {}
  const who = nameOf(me);
  $('#app').innerHTML = '<div class="auth" style="max-width:520px"><h1>' + esc(TEAM) + '</h1>' +
    '<div class="card stack"><h2>Welcome, ' + esc(nameOf(me)) + '</h2><p class="muted small">Signed in as <b>' + esc(who) + '</b>.</p>' +
    (invites.length ? '<div class="stack"><b>You\'ve been added to a roster</b>' + invites.map((v, i) =>
      '<button class="check" style="width:100%;text-align:left;color:inherit;font:inherit" data-inv="' + i + '"><div><div class="t">Join ' + esc(v.team_name) + (v.team_tag ? ' [' + esc(v.team_tag) + ']' : '') + '</div><div class="small muted">as ' + esc(v.slot_name) + '</div></div></button>').join('') + '</div>' : '') +
    '<form id="joinf" class="stack"><b>Join your team</b><p class="small muted">Ask your coach for the team code (Coach panel → Team &amp; invites).</p>' +
    '<div class="row"><input name="code" placeholder="Team code, e.g. 4F9A2C" value="' + esc(saved) + '" style="max-width:220px;text-transform:uppercase" required>' +
    '<label class="row small" style="gap:6px">Joining as <select name="as"><option value="">Player</option>' + COACH_TYPES.map(r => '<option>' + r + '</option>').join('') + '</select></label><button class="btn">Join</button></div>' +
    '<p class="small muted" style="margin:0">Coaches and staff wait for the head coach to approve them.</p></form>' +
    '<div class="sep" style="border-top:1px solid var(--line);margin:6px 0"></div>' +
    '<form id="createf" class="stack"><b>Register a new team</b><p class="small muted">You\'ll run the team and get a code to invite your players and staff. Each team\'s data is private to that team (the app owner can also open it to run and support the app).</p>' +
    '<label class="f"><span>Your role</span><select name="title">' + FULL_COACH.map(r => '<option>' + r + '</option>').join('') + '</select></label>' +
    '<label class="f"><span>Team name</span><input name="name" required minlength="2" maxlength="40"></label>' +
    '<label class="f"><span>Tag (optional)</span><input name="tag" maxlength="6" style="max-width:120px;text-transform:uppercase"></label>' +
    '<button class="btn">Create team</button></form>' +
    '<div id="obmsg" class="error"></div><button class="btn ghost" id="out">Sign out</button></div></div>';
  const fail = err => { $('#obmsg').textContent = (err && err.message) || String(err); };
  $('#out').onclick = () => sb.auth.signOut();
  $$('[data-inv]').forEach(b => b.onclick = async () => {
    const v = invites[Number(b.dataset.inv)];
    const { data, error } = await sb.rpc('claim_roster', { rid: v.slot_id });
    if (error) return fail(error);
    if (data !== 'approved' && data !== 'pending') return fail('Couldn\'t join (' + data + '). Ask your coach to check your Discord name on the roster.');
    toast('Welcome to ' + v.team_name + '!'); start();
  });
  $('#joinf').onsubmit = async e => {
    e.preventDefault();
    const as = e.target.as.value || null;
    const { data, error } = await sb.rpc('join_team', { p_code: e.target.code.value.trim().toUpperCase(), p_as: as });
    if (error) return fail(error);
    try { localStorage.removeItem('th_join'); } catch (er) {}
    toast(as ? 'Asked to join ' + data + ' as ' + as : 'Joined ' + data); S._autoTried = false; start();
  };
  $('#createf').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.rpc('create_team', { p_name: e.target.name.value, p_tag: e.target.tag.value || null, p_title: e.target.title.value });
    if (error) return fail(error);
    toast('Team created'); location.hash = '#/coach/team'; start();
  };
}

async function renderPending() {
  const me = S.me;
  $('#app').innerHTML = '<div class="auth"><h1>' + esc(TEAM) + '</h1><div class="card"><p class="muted">Loading…</p></div></div>';
  if (me && me.staff_role) {
    $('#app').innerHTML = '<div class="auth"><h1>' + esc(teamName()) + '</h1><div class="card"><h2>Waiting for the head coach</h2><p>You asked to join as <b>' + esc(me.staff_role) + '</b>. The head coach approves you in Coach panel → Members, then you\'re in.</p>' +
      '<div class="row" style="margin-top:14px"><button class="btn" id="refresh">Refresh</button><button class="btn ghost" id="leave">Wrong team? Leave</button><button class="btn ghost" id="out">Sign out</button></div><div id="claimmsg" class="error" style="margin-top:8px"></div></div></div>';
    $('#refresh').onclick = () => start();
    $('#leave').onclick = async () => { if (!confirm('Leave ' + teamName() + '?')) return; const { error } = await sb.rpc('leave_team'); if (error) { $('#claimmsg').textContent = error.message; return; } start(); };
    $('#out').onclick = () => sb.auth.signOut();
    return;
  }
  let roster = [];
  try {
    if (me && !S._autoTried) { S._autoTried = true; const { data } = await sb.rpc('auto_claim'); if (data === 'approved') { await start(); return; } }
    const { data } = await sb.from('roster').select('*').order('name'); roster = data || [];
  } catch (e) { roster = []; }
  const mine = me ? roster.find(r => r.claimed_by === me.id) : null;
  const open = roster.filter(r => !r.claimed_by);
  const who = me ? nameOf(me) : '';
  let body;
  if (mine) {
    body = '<h2>Waiting for the coach</h2><p>You picked <b>' + esc(mine.name) + '</b>' + (mine.role ? ' (' + esc(mine.role) + ')' : '') + '. The coach just needs to confirm it\'s you (signed in as <b>' + esc(who) + '</b>).</p>' +
      '<p class="muted small">Picked the wrong name? Choose another below.</p>';
  } else {
    body = '<h2>Which player are you?</h2><p>Signed in as <b>' + esc(who) + '</b>. Tap your name to claim your profile.</p>';
  }
  const list = open.length ? '<div class="stack" style="margin-top:12px">' + open.map(r =>
      '<button class="check" style="width:100%;text-align:left;color:inherit;font:inherit" data-claim="' + r.id + '"><div><div class="t">' + esc(r.name) + '</div>' +
      '<div class="small muted">' + esc([r.ign && r.ign !== r.name ? 'IGN ' + r.ign : '', r.role, r.is_igl ? 'IGL' : '', r.is_trial ? 'Trial' : ''].filter(Boolean).join(' · ')) + '</div></div></button>').join('') + '</div>'
    : (mine ? '' : '<p class="muted">There are no open spots on ' + esc(teamName()) + '\'s roster yet. Ask your coach to add you (Coach panel → Members → Roster slots), then tap refresh.</p>');
  $('#app').innerHTML = '<div class="auth"><h1>' + esc(teamName()) + '</h1><div class="card">' + body + list +
    '<div id="claimmsg" class="error" style="margin-top:8px"></div>' +
    '<div class="row" style="margin-top:14px"><button class="btn" id="refresh">Refresh</button><button class="btn ghost" id="leave">Wrong team? Leave</button><button class="btn ghost" id="out">Sign out</button></div></div></div>';
  $('#refresh').onclick = () => { S._autoTried = false; start(); };
  $('#leave').onclick = async () => { if (!confirm('Leave ' + teamName() + '?')) return; const { error } = await sb.rpc('leave_team'); if (error) { $('#claimmsg').textContent = error.message; return; } start(); };
  $('#out').onclick = () => sb.auth.signOut();
  $$('[data-claim]').forEach(b => b.onclick = async () => {
    const r = open.find(x => x.id === Number(b.dataset.claim));
    if (!confirm('Claim "' + r.name + '" as your profile?')) return;
    const { data, error } = await sb.rpc('claim_roster', { rid: r.id });
    if (error) { $('#claimmsg').textContent = error.message; return; }
    if (data === 'taken') { $('#claimmsg').textContent = 'Someone already claimed that spot. If it\'s you, tell your coach.'; return; }
    if (data === 'already_linked') { $('#claimmsg').textContent = 'Your account is already linked to a player.'; return; }
    toast(data === 'approved' ? 'Welcome, ' + r.name + '!' : 'Claimed — waiting for the coach to confirm');
    await start();
  });
}

// ------------------------------------------------------- generic display
function fieldVal(f, v) {
  if (v == null || v === '') return '';
  switch (f.type) {
    case 'date': return fmtDate(v);
    case 'pct': return pct(v);
    case 'num': return num(v, 2);
    case 'int': return esc(v);
    case 'link': return linkHtml(v, /watch|seen|vod/i.test(f.label) ? 'Watch' : /valoplant/i.test(f.label) ? 'Open in ValoPlant' : null);
    case 'bool': return v ? 'Yes' : 'No';
    case 'long': return inlineMd(v);
    default: return esc(v);
  }
}
function detailFields(cfg, row, skip) {
  return cfg.fields.filter(f => !(skip || []).includes(f.k) && row[f.k] != null && row[f.k] !== '')
    .map(f => '<div class="field"><div class="lbl">' + esc(f.label) + '</div><div class="val">' + fieldVal(f, row[f.k]) + '</div></div>').join('');
}
function sidePill(s) { return s ? '<span class="pill ' + (/att/i.test(s) ? 'red' : /def/i.test(s) ? 'blue' : '') + '">' + esc(s) + '</span>' : ''; }

function filterBar(rows, keys, onChange) {
  const wrap = document.createElement('div'); wrap.className = 'row'; wrap.style.marginBottom = '12px';
  const state = { q: '' };
  const search = document.createElement('input'); search.placeholder = 'Search…'; search.style.maxWidth = '240px';
  search.oninput = () => { state.q = search.value.toLowerCase(); onChange(state); };
  wrap.appendChild(search);
  keys.forEach(k => {
    const vals = Array.from(new Set(rows.map(r => r[k]).filter(Boolean))).sort();
    if (vals.length < 2) return;
    const sel = document.createElement('select'); sel.style.maxWidth = '180px';
    sel.innerHTML = '<option value="">All ' + esc(k.replace(/_/g, ' ')) + 's</option>' + vals.map(v => '<option>' + esc(v) + '</option>').join('');
    sel.onchange = () => { state[k] = sel.value; onChange(state); };
    wrap.appendChild(sel);
  });
  return { el: wrap, apply: list => list.filter(r => keys.every(k => !state[k] || r[k] === state[k]) && (!state.q || JSON.stringify(r).toLowerCase().includes(state.q))) };
}

async function cached(table, opts) {
  const key = table + JSON.stringify(opts || {});
  if (S.cache[key]) return S.cache[key];
  // Cache the in-flight request as well as its result so parallel page
  // renders share one query instead of racing each other.
  const pending = db.list(table, opts).then(rows => {
    S.cache[key] = rows;
    return rows;
  }).catch(err => {
    delete S.cache[key];
    throw err;
  });
  S.cache[key] = pending;
  return pending;
}

// ------------------------------------------------------------------ pages
const PAGES = {};

// ---- small UI helpers
const ROLE_PILL = { Duelist: 'red', Initiator: 'green', Controller: 'purple', Sentinel: 'blue', IGL: 'yellow' };
function rolePill(r) { return r ? '<span class="pill ' + (ROLE_PILL[r] || '') + '">' + esc(r) + '</span>' : ''; }
function avatar(p, size) {
  size = size || 36;
  const name = (p && (p.ign || p.name || p.discord)) || '?';
  const st = 'width:' + size + 'px;height:' + size + 'px;font-size:' + Math.round(size * 0.4) + 'px';
  if (p && p.avatar_url) return '<img class="av" src="' + esc(p.avatar_url) + '" alt="" style="' + st + '">';
  const ini = String(name).trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  return '<span class="av" style="' + st + '">' + esc(ini) + '</span>';
}
function panel(title, right, body, cls) {
  return '<section class="card panel ' + (cls || '') + '"><div class="card-h"><h2>' + title + '</h2>' + (right || '') + '</div>' + body + '</section>';
}
function nameOf(p) { return (p && (p.ign || p.name || (p.discord ? '@' + p.discord : ''))) || 'Player'; }
function firstName(p) { return nameOf(p); }
function empty(text, action) { return '<div class="empty"><p>' + text + '</p>' + (action || '') + '</div>'; }
function statLine(n, l) { return '<div class="hs"><div class="v">' + n + '</div><div class="l">' + esc(l) + '</div></div>'; }
function checkStatus(r) {
  if (!r) return { label: 'Not yet', cls: '' };
  if (r.warmup === 'Done' && (r.role_drills === 'Done' || r.role_drills == null)) return { label: 'Done', cls: 'green' };
  return { label: 'Partial', cls: 'yellow' };
}
// one entry per player: roster slot + their account (if linked)
async function riotSummaries() {
  const key = 'riot_summary';
  if (S.cache[key]) return S.cache[key];
  const { data, error } = await sb.from('riot_summary').select('*');
  const rows = error ? [] : (data || []);
  S.cache[key] = rows; return rows;
}
// 5v5 modes that count toward Riot stats (no deathmatch / team deathmatch / arcade)
const RIOT_STD = ['competitive', 'unrated', 'premier', 'custom', 'swiftplay'];
const RIOT_QUEUE = { custom: 'Custom', competitive: 'Competitive', unrated: 'Unrated', premier: 'Premier', swiftplay: 'Swiftplay', deathmatch: 'Deathmatch', teamdeathmatch: 'Team DM', hurm: 'Team DM', spikerush: 'Spike Rush', abilitydraftarena: 'Arcade', ggteam: 'Escalation', onefa: 'Replication', snowball: 'Snowball' };
function riotAgents(rs) { return (Array.isArray(rs && rs.top_agents) ? rs.top_agents : []).filter(a => a && a.agent); }
function riotLine(rs, withRank) {
  if (!rs || !rs.games) return withRank && rs && rs.rank ? '<div class="rsline">' + rankPill(rs.rank, true) + '</div>' : '';
  const ag = riotAgents(rs);
  return '<div class="rsline" title="Last ' + rs.games + ' 5v5 games from Riot' + (rs.updated_at ? ', updated ' + fmtDate(String(rs.updated_at).slice(0, 10)) : '') + '">' +
    '<div>K/D <b>' + num(Number(rs.kd), 2) + '</b> · HS <b>' + pct(rs.hs_pct == null ? null : Number(rs.hs_pct)) + '</b>' +
    (rs.win_pct != null ? ' · Win <b>' + pct(Number(rs.win_pct)) + '</b>' : '') + ' · <span class="muted">' + rs.games + ' games</span></div>' +
    (ag.length || rs.main_role || (withRank && rs.rank) ? '<div class="rsagents">' + (withRank && rs.rank ? rankPill(rs.rank, true) + ' ' : '') + (rs.main_role ? rolePill(rs.main_role) + ' ' : '') +
      (ag.length ? '<span class="muted">' + ag.map(a => esc(a.agent)).join(' · ') + '</span>' : '') + '</div>' : '') + '</div>';
}
async function teamPlayers() {
  let [roster, members, rsum] = await Promise.all([cached('roster'), cached('profiles_list'), riotSummaries()]);
  const rsBy = new Map((rsum || []).map(x => [x.user_id, x]));
  roster = roster || []; members = members || [];
  const byId = new Map(members.map(m => [m.id, m]));
  const out = roster.map(r => {
    const m = r.claimed_by ? byId.get(r.claimed_by) : null;
    return { key: 'r' + r.id, name: r.ign || (m && m.ign) || r.name, ign: r.ign || (m && m.ign), role: r.role || (m && m.role), is_igl: r.is_igl, is_trial: r.is_trial,
      discord: r.discord || (m && m.discord), avatar_url: m && m.avatar_url, rank: m && m.rank, rank_rr: m && m.rank_rr, peak_rank: m && m.peak_rank, riot_id: m && m.riot_id, rank_updated: m && m.rank_updated, user_id: m ? m.id : null, joined: !!(m && r.claim_status === 'approved'), rid: r.id, bench: r.status === 'Bench', coachSlot: r.status === 'Coach' };
  });
  members.forEach(m => { if (!m.is_coach && !m.staff_role && !roster.some(r => r.claimed_by === m.id)) out.push({ key: 'u' + m.id, name: nameOf(m), ign: m.ign, role: m.role, is_igl: m.is_igl, is_trial: m.is_trial, discord: m.discord, avatar_url: m.avatar_url, rank: m.rank, rank_rr: m.rank_rr, peak_rank: m.peak_rank, riot_id: m.riot_id, rank_updated: m.rank_updated, user_id: m.id, joined: true }); });
  const staffIds = new Set(members.filter(m => m.is_coach || m.staff_role).map(m => m.id));
  const coaches = members.filter(m => m.is_coach).concat(members.filter(m => !m.is_coach && m.staff_role));
  out.forEach(p => {
    if (!p.user_id) return;
    p.rs = rsBy.get(p.user_id) || null;
    // rank pulled from Riot wins over the hand-entered one
    if (p.rs && RANKS.includes(p.rs.rank)) { p.rank = p.rs.rank; p.rank_rr = p.rs.rank_rr; p.rankAuto = true; if (RANKS.includes(p.rs.peak_rank)) p.peak_rank = p.rs.peak_rank; }
  });
  const slotCoaches = out.filter(p => p.coachSlot);
  return { slotCoaches: slotCoaches, players: out.filter(p => !p.coachSlot).sort((a, b) => (a.is_trial ? 1 : 0) - (b.is_trial ? 1 : 0) || String(a.name).localeCompare(String(b.name))), coaches: coaches };
}
async function kickPlayer(p, done) {
  if (!confirm('Kick ' + p.name + ' from ' + teamName() + '?\n\nThey lose access to the team and their roster spot is removed. Their past stats stay.')) return;
  if (p.user_id) { const { error } = await sb.rpc('remove_member', { uid: p.user_id }); if (error) { toast(error.message); return; } }
  if (p.rid) await sb.from('roster').delete().eq('id', p.rid);
  S.cache = {}; toast(p.name + ' was removed from the team'); if (done) done();
}
async function setBench(p, bench, done) { return setSlotStatus(p, bench ? 'Bench' : 'Active', done); }
async function setSlotStatus(p, status, done) {
  if (!p.rid) { toast('Add ' + p.name + ' to the roster first (Coach panel → Members)'); return; }
  const { error } = await sb.from('roster').update({ status: status }).eq('id', p.rid);
  const msg = { Bench: ' moved to the bench', Active: ' is on the active roster', Coach: ' moved to coaches' }[status];
  S.cache = {}; toast(error ? error.message : p.name + msg); if (done) done();
}
function statsFor(ps, ign) {
  const rows = ps.filter(r => normName(r.player) === normName(ign));
  if (!rows.length) return null;
  const k = sum(rows, 'kills'), d = sum(rows, 'deaths'), hs = sum(rows, 'hs_kills');
  const graded = rows.map(perfScore).filter(x => x != null);
  return { maps: rows.length, k: k, kd: d ? k / d : k, hs: k ? hs / k : null, ths: avg(rows, 'true_hs_pct'), fk: sum(rows, 'first_kills'), fd: sum(rows, 'first_deaths'), a: sum(rows, 'assists'),
    tr: sum(rows, 'trades'), trd: sum(rows, 'traded_deaths'), score: graded.length ? graded.reduce((x, y) => x + y, 0) / graded.length : null };
}
// ---- Performance grade (one map). About 72-75 = an even game (C/C+), 84+ = B+, 90+ = A.
// Per round: kills and deaths count most, then assists, opening duels, trade kills and headshot rate.
function perfScore(r) {
  const R = Number(r.rounds), k = Number(r.kills), d = Number(r.deaths);
  if (!(R > 0) || isNaN(k) || isNaN(d)) return null;
  const a = Number(r.assists) || 0, fk = Number(r.first_kills) || 0, fd = Number(r.first_deaths) || 0, tr = Number(r.trades) || 0;
  const hsp = r.hs_kill_pct != null && r.hs_kill_pct !== '' ? Number(r.hs_kill_pct) : (k && r.hs_kills != null ? Number(r.hs_kills) / k : null);
  let s = 70 + 35 * (k - d) / R + 15 * a / R + 30 * (fk - fd) / R + 20 * tr / R + (hsp == null || isNaN(hsp) ? 0 : Math.max(-4, Math.min(4, 10 * (hsp - 0.3))));
  return Math.max(0, Math.min(100, s));
}
const GRADES = [[95, 'A+'], [90, 'A'], [87, 'A-'], [84, 'B+'], [80, 'B'], [77, 'B-'], [74, 'C+'], [70, 'C'], [67, 'C-'], [64, 'D+'], [60, 'D'], [0, 'F']];
function letterOf(score) { if (score == null) return ''; return (GRADES.find(g => score >= g[0]) || GRADES[GRADES.length - 1])[1]; }
function gradePill(r, score) {
  const sc = score != null ? score : perfScore(r); const g = (r && r.grade) || letterOf(sc);
  if (!g) return '<span class="muted">–</span>';
  const c = { A: 'green', B: 'blue', C: 'yellow', D: 'red', F: 'red' }[g[0]] || '';
  return '<span class="pill grade ' + c + '" title="' + (sc != null ? 'Score ' + Math.round(sc) + '/100' : '') + '">' + esc(g) + '</span>';
}
function scrimStatsPanel(rows, title) {
  if (!rows.length) return '';
  const list = rows.slice().sort((a, b) => (perfScore(b) || 0) - (perfScore(a) || 0));
  const hsOf = r => r.hs_kill_pct != null && r.hs_kill_pct !== '' ? Number(r.hs_kill_pct) : (Number(r.kills) && r.hs_kills != null ? Number(r.hs_kills) / Number(r.kills) : null);
  return panel(title || 'Player stats', '<span class="small muted">' + esc([rows[0].map, rows[0].rounds ? rows[0].rounds + ' rounds' : ''].filter(Boolean).join(' · ')) + '</span>',
    '<div class="tablewrap"><table><thead><tr><th>Player</th><th>Agent</th><th class="num">K / D / A</th><th class="num">K/D</th><th class="num">HS %</th><th class="num">First K / D</th><th class="num">Trade kills</th><th class="num">Deaths traded</th><th class="num">Grade</th>' + (canEdit('player_stats') ? '<th></th>' : '') + '</tr></thead><tbody>' +
    list.map(r => '<tr><td><b>' + esc(String(r.player).replace(/\s*\*\s*trial\s*$/i, '')) + '</b>' + (isTrialName(r.player) ? ' <span class="pill yellow">Trial</span>' : '') + '</td><td>' + esc(r.agent || '–') + '</td>' +
      '<td class="num">' + (r.kills ?? '–') + ' / ' + (r.deaths ?? '–') + ' / ' + (r.assists ?? '–') + '</td><td class="num"><b>' + num(Number(r.deaths) ? r.kills / r.deaths : r.kills, 2) + '</b></td>' +
      '<td class="num">' + pct(hsOf(r)) + '</td><td class="num">' + (r.first_kills ?? '–') + ' / ' + (r.first_deaths ?? '–') + '</td><td class="num">' + (r.trades ?? '–') + '</td>' +
      '<td class="num">' + (r.traded_deaths == null ? '–' : r.traded_deaths + (r.deaths ? ' <span class="muted small">of ' + r.deaths + '</span>' : '')) + '</td><td class="num">' + gradePill(r) + '</td>' + (canEdit('player_stats') ? '<td class="num" style="white-space:nowrap">' + rowActions('player_stats', r) + '</td>' : '') + '</tr>').join('') +
    '</tbody></table></div>' + (list.some(r => r.notes) ? '<div class="small" style="margin-top:8px">' + list.filter(r => r.notes).map(r => '<div><b>' + esc(String(r.player).replace(/\s*\*\s*trial\s*$/i, '')) + ':</b> ' + esc(r.notes) + '</div>').join('') + '</div>' : '') +
    '<p class="small muted" style="margin:8px 0 0">Grade = performance score out of 100 from kills, deaths, assists, opening duels, trade kills and headshot rate per round (an even game is about a C/C+). Hover a grade for the score.</p>');
}

function pcard(p, ps) {
  const s = ps && p.ign ? statsFor(ps, p.ign) : null;
  const key = p.rid ? 'r' + p.rid : 'u' + p.user_id;
  return '<div class="pcard' + (p.bench ? ' bench' : '') + '">' + avatar(p, 52) + '<div class="nm">' + (p.ign || p.name ? playerLink(p.name) : esc(p.name)) + '</div>' +
    '<div class="sub">' + esc([p.ign && p.ign !== p.name ? p.ign : '', p.discord ? '@' + p.discord : ''].filter(Boolean).join(' · ')) + '</div>' +
    '<div class="row" style="justify-content:center;gap:4px">' + rolePill(p.role) + (p.is_igl ? '<span class="pill yellow">IGL</span>' : '') + (p.is_trial ? '<span class="pill yellow">Trial</span>' : '') + (p.bench ? '<span class="pill">Bench</span>' : '') + (p.coachSlot ? '<span class="pill blue">Coach</span>' : '') + (!p.user_id ? '<span class="pill">Not joined</span>' : '') + '</div>' +
    (p.rank ? '<div style="margin-top:6px">' + rankPill(p.rank, true) + '</div>' : '') + riotLine(p.rs) +
    (ps ? '<div class="pstats">' + (s ? '<div><b>' + num(s.kd, 2) + '</b><span>K/D</span></div><div><b>' + pct(s.hs) + '</b><span>HS%</span></div><div><b>' + s.maps + '</b><span>Maps</span></div>' : '<div class="muted small" style="grid-column:1/-1">No stats yet</div>') + '</div>' : '') +
    (S.me.is_coach ? '<div class="pact">' + (p.coachSlot ? '<button class="btn small ghost" data-slot="' + key + '|Active">Make player</button>'
      : '<button class="btn small ghost" data-bench="' + key + '">' + (p.bench ? 'Make active' : 'Bench') + '</button>') +
      (p.rid ? '<button class="btn small ghost" data-redit="roster:' + p.rid + '">Edit</button>' : '') + '<button class="btn small ghost danger-t" data-kick="' + key + '">Kick</button></div>' : '') + '</div>';
}

// ---- Daily check-in form (used on Home and the Check-ins page)
async function checkinForm(box, day, onSaved) {
  const me = S.me;
  const [drills, existing] = await Promise.all([cached('drills'), db.list('checkins', { eq: { user_id: me.id, day: day } })]);
  const roles = ['Everyone', me.role || 'Flex'].concat(me.is_igl ? ['IGL'] : []);
  const mine = drills.filter(d => roles.includes(d.role));
  const row = existing[0] || {};
  const done = new Set((row.drills_done || []).map(String));
  let rating = row.rating || 0;
  const v = x => esc(x == null ? '' : x);
  box.innerHTML = '<form class="ciform">' +
    (mine.length ? groupBy(mine, 'role').map(([role, list]) => '<div class="grp"><div class="grp-h">' + esc(role === 'Everyone' ? 'Warm-up & basics' : role + ' drills') + '</div>' +
      list.map(d => '<label class="check' + (done.has(String(d.id)) ? ' done' : '') + '"><input type="checkbox" name="d" value="' + d.id + '"' + (done.has(String(d.id)) ? ' checked' : '') + '>' +
        '<div class="grow"><div class="t">' + esc(d.drill) + '</div>' + (d.how ? '<div class="small muted how">' + esc(d.how) + '</div>' : '') + '</div>' +
        (d.minutes ? '<span class="pill">' + esc(d.minutes) + (/^\d+$/.test(d.minutes) ? ' min' : '') + '</span>' : '') + '</label>').join('') + '</div>').join('')
      : '<p class="muted small">No drills set for your role yet — just fill in the rest.</p>') +
    '<div class="ci-grid"><label class="f"><span>Minutes practised</span><input name="minutes" type="number" min="0" inputmode="numeric" value="' + v(row.minutes) + '"></label>' +
    '<label class="f"><span>Games played</span><input name="games" type="number" min="0" inputmode="numeric" value="' + v(row.games) + '"></label></div>' +
    '<label class="f"><span>How focused were you? <span class="muted">1 = distracted · 5 = locked in</span></span><div class="rating">' + [1, 2, 3, 4, 5].map(n => '<button type="button" data-r="' + n + '" class="' + (rating === n ? 'on' : '') + '">' + n + '</button>').join('') + '</div></label>' +
    '<label class="f"><span>What I worked on</span><input name="worked_on" placeholder="e.g. crosshair placement on Ascent A main" value="' + v(row.worked_on) + '"></label>' +
    '<label class="f"><span>One takeaway for the coach</span><textarea name="takeaway" rows="2" placeholder="What did you learn or notice today?">' + v(row.takeaway) + '</textarea></label>' +
    '<div class="row"><button class="btn">' + (row.id ? 'Update check-in' : 'Submit check-in') + '</button>' + (row.id ? '<span class="pill green">✓ Submitted</span>' : '') + '</div></form>';
  $$('.check input', box).forEach(c => c.onchange = () => c.closest('.check').classList.toggle('done', c.checked));
  $$('.rating button', box).forEach(b => b.onclick = () => { rating = Number(b.dataset.r); $$('.rating button', box).forEach(x => x.classList.toggle('on', x === b)); });
  $('form', box).onsubmit = async e => {
    e.preventDefault();
    const f = e.target, btn = $('button.btn', f); btn.disabled = true;
    const ids = $$('input[name=d]:checked', f).map(c => Number(c.value));
    const status = list => { const n = list.filter(d => ids.includes(d.id)).length; return !list.length ? null : n === 0 ? 'Skipped' : n === list.length ? 'Done' : 'Partial'; };
    const rec = {
      user_id: me.id, day: day, drills_done: ids,
      warmup: status(mine.filter(d => d.role === 'Everyone')),
      role_drills: status(mine.filter(d => d.role !== 'Everyone')),
      minutes: f.minutes.value === '' ? null : Number(f.minutes.value),
      games: f.games.value === '' ? null : Number(f.games.value),
      rating: rating || null, worked_on: f.worked_on.value || null, takeaway: f.takeaway.value || null
    };
    try {
      if (row.id) await db.update('checkins', row.id, rec); else await db.insert('checkins', [rec]);
      toast('Check-in saved'); if (onSaved) onSaved();
    } catch (err) { toast('Couldn\'t save: ' + err.message); btn.disabled = false; }
  };
}

// ---- Home
PAGES.home = async function (el) {
  const me = S.me, coach = isStaff(), head = me.is_coach;
  const doCheckin = can('checkin') && !(coach && !me.ign);
  const today = todayISO();
  const [ann, team, myHist, todayRows, ps, work, nxt, avail, plans, matches, drills, aimLogs, reviewRows] = await Promise.all([
    cached('announcements'), teamPlayers(),
    doCheckin ? db.list('checkins', { eq: { user_id: me.id }, order: 'day', asc: false, limit: 60 }) : Promise.resolve([]),
    coach ? db.list('checkins', { eq: { day: today } }) : Promise.resolve([]),
    can('my_stats') || can('team_stats') ? cached('player_stats') : Promise.resolve([]),
    can('reviews') ? cached('work_on') : Promise.resolve([]),
    nextScrim().catch(() => null), db.list('availability', { eq: { user_id: me.id } }).catch(() => []),
    can('scouting') ? db.list('game_plans', { limit: 200 }).catch(() => []) : Promise.resolve([]),
    can('team_stats') ? cached('matches') : Promise.resolve([]),
    can('my_stats') ? cached('drills') : Promise.resolve([]),
    can('my_stats') ? db.list('aim_logs', { eq: { user_id: me.id }, order: 'date', asc: false, limit: 100 }).catch(() => []) : Promise.resolve([]),
    coach && can('reviews') ? cached('reviews') : Promise.resolve([])
  ]);
  const doneToday = myHist.some(h => String(h.day).slice(0, 10) === today);
  const streak = calcStreak(myHist.map(h => h.day));
  const players = team.players;
  const matchRows = (matches || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const matchWins = matchRows.filter(isWin).length;
  const matchLosses = matchRows.length - matchWins;
  const matchWinRate = matchRows.length ? Math.round(matchWins / matchRows.length * 100) : null;
  const roundsFor = sum(matchRows, 'rounds_won'), roundsAgainst = sum(matchRows, 'rounds_lost');
  const roundDiff = roundsFor - roundsAgainst;
  const mapCount = new Set(matchRows.map(m => m.map).filter(Boolean)).size;
  const recentForm = matchRows.slice(0, 5);
  const canSeeTeamStats = can('team_stats');
  const performanceHtml = S.me && S.me.approved
    ? (canSeeTeamStats
    ? '<section class="command-center"><div class="command-head"><div><div class="eyebrow">TEAM PERFORMANCE</div><h2>Command center</h2><p class="muted small">' + (matchRows.length ? 'A quick read on your recorded match results.' : 'Your team overview will build as results are logged.') + '</p></div><a class="btn small ghost" href="#/team/matches">Match history →</a></div>' +
      (matchRows.length
        ? '<div class="command-kpis">' +
          '<div class="command-stat"><span>Match record</span><b>' + matchWins + '<i>W</i> · ' + matchLosses + '<i>L</i></b><small>' + matchWinRate + '% win rate</small></div>' +
          '<div class="command-stat"><span>Maps recorded</span><b>' + matchRows.length + '</b><small>Across ' + mapCount + ' unique maps</small></div>' +
          '<div class="command-stat"><span>Round differential</span><b class="' + (roundDiff > 0 ? 'up' : roundDiff < 0 ? 'down' : '') + '">' + (roundDiff > 0 ? '+' : '') + roundDiff + '</b><small>' + roundsFor + ' for · ' + roundsAgainst + ' against</small></div>' +
          '<div class="command-stat command-form"><span>Recent form</span><div class="form-dots">' + recentForm.map(m => '<span class="fdot ' + (isWin(m) ? 'w' : 'l') + '" title="' + esc((m.opponent || 'Opponent') + ' · ' + m.rounds_won + '–' + m.rounds_lost) + '"></span>').join('') + '</div><small>Last ' + recentForm.length + ' maps</small></div>' +
          '</div>'
        : '<div class="command-empty"><div><b>No match results yet</b><p class="small muted">Log your first map result to unlock win rate, round differential, and recent form.</p></div>' + (isStaff() ? '<a class="btn small" href="#/coach/data">Add match results</a>' : '') + '</div>') +
      '</section>'
    : '<section class="command-center"><div class="command-head"><div><div class="eyebrow">TEAM HUB</div><h2>Command center</h2><p class="muted small">Your team dashboard is ready. Performance analytics are hidden by your team visibility settings.</p></div></div></section>')
    : '';
  const byUser = new Map(todayRows.map(r => [r.user_id, r]));
  const joined = players.filter(p => p.user_id);
  const doneCount = joined.filter(p => byUser.has(p.user_id)).length;

  // announcements, newest pinned first, duplicates hidden
  const seen = new Set();
  const anns = ann.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || String(b.created_at).localeCompare(String(a.created_at)))
    .filter(a => { const k = (a.title || '') + '|' + (a.body || ''); if (seen.has(k)) return false; seen.add(k); return true; });

  const hr = new Date().getHours(), greet = hr < 5 ? 'Late session' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const hstat = (v, l) => '<div><b>' + esc(String(v)) + '</b><span>' + esc(l) + '</span></div>';
  const hero = '<header class="home-head"><div class="grow"><div class="home-date">' + esc(new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })) + ' · ' + esc(teamName()) + '</div>' +
    '<h1>' + greet + ', ' + esc(firstName(me)) + '</h1><p>' +
    (coach ? (joined.length ? doneCount + ' of ' + joined.length + ' players have checked in today.' : 'Add your players and send them the invite link to get started.')
      : doneToday ? 'Today\'s check-in is done — nice work. Keep the streak going.' : 'Start with today\'s check-in below. It takes about 30 seconds.') + '</p></div>' +
    '<div class="home-stats">' + (doCheckin ? hstat(streak, 'day streak') : '') + hstat(players.length, 'players') +
    (coach ? hstat(joined.length ? Math.round(doneCount / joined.length * 100) + '%' : '–', 'checked in today') : '') + '</div></header>';

  // coach: today's check-ins
  let coachHtml = '';
  if (coach) {
    const list = players.map(p => {
      const r = p.user_id ? byUser.get(p.user_id) : null; const s = checkStatus(r);
      return '<div class="prow">' + avatar(p, 36) + '<div class="grow"><div class="t">' + esc(p.name) + ' ' + rolePill(p.role) + (p.is_trial ? ' <span class="pill yellow">Trial</span>' : '') + (p.bench ? ' <span class="pill">Bench</span>' : '') + '</div>' +
        (r ? '<div class="small muted">' + esc([r.minutes != null ? r.minutes + ' min' : '', r.games != null ? r.games + ' games' : '', r.rating ? 'focus ' + r.rating + '/5' : ''].filter(Boolean).join(' · ')) + '</div>' +
          (r.takeaway || r.worked_on ? '<div class="small quote">' + esc(r.takeaway || r.worked_on) + '</div>' : '')
          : '<div class="small muted">' + (p.user_id ? 'No check-in yet today' : 'Hasn\'t joined the app yet') + '</div>') +
        '</div>' + (p.user_id ? '<span class="pill ' + s.cls + '">' + s.label + '</span>' : '<span class="pill">Invite</span>') + '</div>';
    }).join('');
    coachHtml = panel('Today\'s check-ins', '<a class="btn small ghost" href="#/coach/checkins">Week view</a>',
      (joined.length ? '<div class="progress"><div style="width:' + Math.round(doneCount / joined.length * 100) + '%"></div></div>' : '') +
      (players.length ? '<div class="plist">' + list + '</div>' : empty('No players on the roster yet.', '<a class="btn small" href="#/coach/members">Add players</a>'))) +
      (head ? '<div class="quick">' +
      '<a href="#/coach/team" class="qa"><b>Invite players</b><span>Team code &amp; link</span></a>' +
      '<a href="#/coach/members" class="qa"><b>Roster</b><span>Slots, roles, access</span></a>' +
      '<a href="#/coach/announce" class="qa"><b>Post an update</b><span>Announcement</span></a>' +
      '<a href="#/coach/data" class="qa"><b>Import sheet</b><span>Stats, plays, reviews</span></a></div>' : '<div class="quick"><a href="#/reviews" class="qa"><b>Add a VOD review</b><span>VOD reviews</span></a><a href="#/coach/work" class="qa"><b>Work on</b><span>Suggestions to approve</span></a><a href="#/coach/data" class="qa"><b>Import sheet</b><span>Stats, reviews</span></a><a href="#/explore" class="qa"><b>Other teams</b><span>Results &amp; stats</span></a></div>');
  }

  // my stats
  let statsHtml = '';
  if (can('my_stats') && me.ign) {
    const s = statsFor(ps, me.ign);
    statsHtml = panel('My stats', '<a class="small" href="#/stats">All →</a>', s ? '<div class="mini-kpis">' + kpi(num(s.kd, 2), 'K/D') + kpi(pct(s.hs), 'HS kill %') + kpi(s.maps, 'Maps') + '</div>' : '<p class="muted small">No stats logged for you yet. They show up after the coach reviews scrims.</p>');
  }
  // roster
  const rosterHtml = panel('The team', '<a class="small" href="#/team">Roster &amp; stats →</a>',
    (team.coaches.length ? '<div class="small muted" style="margin-bottom:6px">Coaching staff: ' + team.coaches.map(c => esc(nameOf(c)) + ' <span class="muted">(' + esc(staffLabel(c)) + ')</span>').join(', ') + '</div>' : '') +
    (players.length ? '<div class="plist compact">' + players.slice().sort((a, b) => (a.bench ? 1 : 0) - (b.bench ? 1 : 0)).map(p => '<div class="prow' + (p.bench ? ' benched' : '') + '">' + avatar(p, 28) + '<div class="grow t">' + esc(p.name) + (p.is_igl ? ' <span class="pill yellow">IGL</span>' : '') + (p.is_trial ? ' <span class="pill yellow">Trial</span>' : '') + (p.bench ? ' <span class="pill">Bench</span>' : '') + riotLine(p.rs, true).replace('class="rsline"', 'class="rsline" style="margin-top:2px"') + '</div>' + rolePill(p.role) + '</div>').join('') + '</div>' : '<p class="muted small">No players yet.</p>'));
  const annHtml = panel('From the coach', coach ? '<a class="small" href="#/coach/announce">Post →</a>' : '',
    anns.length ? anns.slice(0, 5).map(a => '<div class="ann">' + (a.pinned ? '<span class="pill red">Pinned</span> ' : '') + '<b>' + esc(a.title) + '</b> <span class="muted small">' + fmtDate(a.created_at) + '</span>' + rowActions('announcements', a, { cls: 'inline' }) + '<div class="md">' + md(a.body) + '</div></div>').join('') : '<p class="muted small">Nothing posted yet.</p>');

  const order = { High: 0, Medium: 1, Low: 2 };
  let focusHtml = '';
  if (can('reviews')) {
    if (coach) {
      const pend = work.filter(w => !w.approved).length;
      if (pend) focusHtml = '<a class="card alert" href="#/coach/work"><b>' + pend + ' work-on suggestion' + (pend === 1 ? '' : 's') + ' from VOD reviews</b><span class="small muted">Approve what each player should work on →</span></a>';
    } else {
      const mineW = work.filter(w => w.approved && w.status !== 'Fixed' && (isMine(w) || isTeamWide(w))).sort((a, b) => (isMine(b) ? 1 : 0) - (isMine(a) ? 1 : 0) || (order[a.priority] ?? 1) - (order[b.priority] ?? 1));
      focusHtml = panel('My focus from VODs', '<a class="small" href="#/workon">All →</a>', mineW.length ? mineW.slice(0, 3).map(w => '<div class="focus"><div class="row" style="gap:6px">' + (w.priority ? '<span class="pill ' + (PRIO[w.priority] || '') + '">' + esc(w.priority) + '</span>' : '') + (w.area ? '<span class="pill blue">' + esc(w.area) + '</span>' : '') + (isTeamWide(w) ? '<span class="pill">Whole team</span>' : '') + '</div><div class="t">' + inlineMd(w.issue || '') + '</div>' + (w.tip ? '<div class="small muted">→ ' + inlineMd(w.tip) + '</div>' : '') + '</div>').join('') + (mineW.length > 3 ? '<a class="small" href="#/workon">+' + (mineW.length - 3) + ' more</a>' : '') : '<p class="muted small">Nothing right now. Your coach adds things to work on from VOD reviews.</p>');
    }
  }
  // next scrim + "fill in your times" nudge
  let schedHtml = '';
  {
    const plan = nxt && (plans.find(p => p.scrim_id === nxt.id) || plans.find(p => sameOpp(p.opponent, nxt.opponent) && p.match_date && String(p.match_date).slice(0, 10) === isoOf(new Date(nxt.starts_at))));
    const mySlots = new Set(((avail[0] || {}).slots) || []);
    const mon = weekMonday(0), mon2 = weekMonday(1);
    const filled = m => DAYS.some((_, d) => SCHED_HOURS.some(h => mySlots.has(slotKey(slotDate(m, d, h)))));
    const nudge = !coach && !filled(mon) && !filled(mon2) ? '<a class="card alert" href="#/schedule" style="margin-bottom:14px"><b>When can you play this week?</b><span class="small muted">Mark your free times so the coach can book scrims →</span></a>' : '';
    schedHtml = nudge + (nxt ? panel('Next scrim', '<a class="small" href="#/schedule">Schedule →</a>', '<div class="nextscrim"><div class="sdate"><b>' + new Date(nxt.starts_at).toLocaleDateString(undefined, { weekday: 'short' }) + '</b><span>' + new Date(nxt.starts_at).getDate() + '</span></div><div class="grow">' +
      '<div class="t">vs ' + esc(nxt.opponent || 'TBD') + '</div><div class="small muted">' + esc(fmtWhen(nxt.starts_at)) + ' · ' + relDays(nxt.starts_at) + '</div><div class="row small" style="gap:6px;margin-top:4px">' + mapList(nxt.maps).map(m => '<span class="pill">' + esc(m) + '</span>').join('') + '</div></div>' +
      (plan ? '<a class="btn small" href="#/plans/' + plan.id + '">Game plan</a>' : '') + '</div>') : (coach ? panel('Next scrim', '<a class="small" href="#/schedule">Schedule →</a>', '<p class="muted small">Nothing booked. See when everyone is free and book one.</p>') : ''));
  }
  let roleDrills = [];
  let playerGrowthHtml = '';
  if (!coach && can('my_stats')) {
    const role = String(me.role || 'Flex');
    roleDrills = (drills || []).filter(d => !d.role || d.role === 'Everyone' || d.role === role).sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0));
    const recentAim = (aimLogs || []).filter(x => String(x.date || '') >= addDays(todayISO(), -13));
    const activeWork = (work || []).filter(w => w.approved && w.status !== 'Fixed' && (isMine(w) || isTeamWide(w)));
    const drillCards = roleDrills.slice(0, 3).map(d => '<div class="growth-drill"><div><span class="pill">' + esc(d.block || d.role || 'Practice') + '</span> <span class="muted small">' + esc(d.minutes || '—') + ' min</span></div><b>' + esc(d.drill) + '</b>' + (d.how ? '<p class="small muted">' + esc(d.how) + '</p>' : '') + (d.success ? '<p class="small growth-success">Success: ' + esc(d.success) + '</p>' : '') + '</div>').join('');
    playerGrowthHtml = '<section class="growth-hub"><div class="growth-head"><div><div class="eyebrow">PLAYER DEVELOPMENT</div><h2>Your improvement plan</h2><p class="muted small">A focused view of your assigned work, role drills, and practice consistency.</p></div><a class="btn small ghost" href="#/aim/me">Practice log →</a></div>' +
      '<div class="growth-metrics"><a href="#/workon"><b>' + activeWork.length + '</b><span>Open focus items</span></a><a href="#/aim/me"><b>' + recentAim.length + '</b><span>Aim sessions · 14d</span></a><a href="#/checkin"><b>' + myHist.filter(h => String(h.day || '') >= addDays(todayISO(), -6)).length + '/7</b><span>Check-ins this week</span></a></div>' +
      '<div class="growth-columns"><div><div class="growth-subhead">Role practice · ' + esc(role) + '</div>' + (drillCards || '<p class="small muted">Your coach has not added role drills yet.</p>') + (roleDrills.length > 3 ? '<a class="small" href="#/aim/me">View practice tools →</a>' : '') + '</div><div><div class="growth-subhead">Your current focus</div>' + (activeWork.length ? activeWork.slice(0, 2).map(w => '<div class="growth-focus"><span class="pill ' + (PRIO[w.priority] || '') + '">' + esc(w.priority || 'Focus') + '</span><b>' + inlineMd(w.issue || 'Development item') + '</b>' + (w.tip ? '<p class="small muted">' + inlineMd(w.tip) + '</p>' : '') + '</div>').join('') : '<p class="small muted">No open coach-approved focus items. Keep building good habits.</p>') + '</div></div></section>';
  }
  let coachOpsHtml = '';
  if (coach) {
    const pendingWork = (work || []).filter(w => !w.approved).length;
    const totalReviews = (reviewRows || []).length;
    const todaysPct = joined.length ? Math.round(doneCount / joined.length * 100) : 0;
    const upcomingPlan = nxt && plans.find(p => p.scrim_id === nxt.id);
    coachOpsHtml = '<section class="coach-ops"><div class="growth-head"><div><div class="eyebrow">COACH WORKSPACE</div><h2>Staff action center</h2><p class="muted small">The items that need coaching attention today.</p></div><a class="btn small ghost" href="#/coach">Open coach panel →</a></div><div class="coach-actions">' +
      '<a href="#/coach/work"><b>' + pendingWork + '</b><span>Work-on items awaiting approval</span><i>Review queue →</i></a>' +
      '<a href="#/reviews"><b>' + totalReviews + '</b><span>VOD reviews in library</span><i>Open reviews →</i></a>' +
      '<a href="#/coach/checkins"><b>' + doneCount + '/' + joined.length + '</b><span>Players checked in today · ' + todaysPct + '%</span><i>Attendance →</i></a>' +
      '<a href="' + (upcomingPlan ? '#/plans/' + upcomingPlan.id : '#/prep') + '"><b>' + (upcomingPlan ? 'Ready' : 'Prepare') + '</b><span>' + (nxt ? 'Next opponent: ' + esc(nxt.opponent || 'TBD') : 'No upcoming scrim linked') + '</span><i>Match prep →</i></a>' +
      '</div></section>';
  }
  const ciHtml = doCheckin ? panel('Today\'s check-in', '<span class="muted small">' + new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }) + '</span>', '<div id="ci-box"><p class="muted">Loading…</p></div>', 'ci-panel') : '';
  el.innerHTML = '<div class="home-dashboard">' + hero + performanceHtml +
    '<div class="home-section-label"><span>YOUR TEAM WORKSPACE</span><i></i></div>' +
    (coach ? coachOpsHtml : playerGrowthHtml) + '<div class="home-grid"><div class="col">' + (coach ? focusHtml : '') + coachHtml + ciHtml + '</div><div class="col">' + schedHtml + (coach ? '' : focusHtml) + '<div id="home-onboard"></div><div id="home-goals"></div><div id="home-practice"></div>' + annHtml + statsHtml + rosterHtml + '</div></div></div>';
  homePractice($('#home-practice', el)).catch(() => {});
  homeGoals($('#home-goals', el)).catch(() => {});
  homeOnboarding($('#home-onboard', el)).catch(() => {});
  if (doCheckin) {
    const mineToday = myHist.find(h => String(h.day).slice(0, 10) === today);
    const showForm = () => checkinForm($('#ci-box'), today, () => { S.cache = {}; render(); });
    if (mineToday) {
      const r = mineToday;
      $('#ci-box').innerHTML = '<div class="done-box"><div class="big">✓</div><div class="grow"><b>Checked in for today</b><div class="small muted">' +
        esc([r.minutes != null ? r.minutes + ' min practised' : '', r.games != null ? r.games + ' games' : '', r.rating ? 'focus ' + r.rating + '/5' : ''].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="row" style="gap:6px;margin-top:6px">' + (r.warmup ? '<span class="small muted">Warm-up</span> ' + statusPill(r.warmup) : '') + (r.role_drills ? ' <span class="small muted">Role drills</span> ' + statusPill(r.role_drills) : '') + '</div>' +
        (r.takeaway ? '<div class="small quote" style="margin-top:8px">' + esc(r.takeaway) + '</div>' : '') + '</div><button class="btn small ghost" id="ci-edit">Edit</button></div>';
      $('#ci-edit').onclick = showForm;
    } else await showForm();
  }
};
function sum(rows, k) { return rows.reduce((s, r) => s + (Number(r[k]) || 0), 0); }
function avg(rows, k) { const v = rows.map(r => r[k]).filter(x => x != null && x !== '' && !isNaN(x)).map(Number); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
function kpi(v, l) { return '<div class="kpi"><div class="v">' + v + '</div><div class="l">' + esc(l) + '</div></div>'; }

// ---- My check-ins (any day + history)
PAGES.checkin = async function (el) {
  const me = S.me;
  const day = (location.hash.split('/')[2]) || todayISO();
  const history = await db.list('checkins', { eq: { user_id: me.id }, order: 'day', asc: false, limit: 60 });
  const streak = calcStreak(history.map(h => h.day));
  const last7 = []; for (let i = 6; i >= 0; i--) last7.push(addDays(todayISO(), -i));
  const has = new Set(history.map(h => String(h.day).slice(0, 10)));
  el.innerHTML = '<div class="page-h"><div><h1>My check-ins</h1><p class="muted">Fill in today from the Home page, or pick another day here.</p></div></div>' +
    '<div class="kpis">' + kpi(streak, 'Day streak') + kpi(history.filter(h => String(h.day).slice(0, 10) >= addDays(todayISO(), -6)).length + '/7', 'This week') +
    kpi(sum(history.slice(0, 7), 'minutes') || 0, 'Minutes (last 7)') + '</div>' +
    '<div class="week">' + last7.map(d => '<a href="#/checkin/' + d + '" class="day' + (has.has(d) ? ' on' : '') + (d === day ? ' sel' : '') + '"><span>' + new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' }) + '</span><b>' + Number(d.slice(8)) + '</b></a>').join('') + '</div>' +
    panel('Check-in for ' + fmtDate(day), '<input type="date" id="day" value="' + day + '" max="' + todayISO() + '" style="width:auto">', '<div id="ci-box"></div>') +
    panel('History', '', history.length ? '<div class="tablewrap"><table><thead><tr><th>Date</th><th>Warm-up</th><th>Role drills</th><th class="num">Min</th><th class="num">Games</th><th class="num">Focus</th><th>Takeaway</th></tr></thead><tbody>' +
      history.slice(0, 30).map(h => '<tr><td><a href="#/checkin/' + h.day + '">' + fmtDate(h.day) + '</a></td><td>' + statusPill(h.warmup) + '</td><td>' + statusPill(h.role_drills) + '</td><td class="num">' + esc(h.minutes == null ? '' : h.minutes) + '</td><td class="num">' + esc(h.games == null ? '' : h.games) + '</td><td class="num">' + esc(h.rating || '') + '</td><td>' + esc(h.takeaway || '') + '</td></tr>').join('') +
      '</tbody></table></div>' : '<p class="muted small">No check-ins yet.</p>');
  $('#day').onchange = e => { location.hash = '#/checkin/' + e.target.value; };
  await checkinForm($('#ci-box'), day, () => render());
};
function statusPill(s) { return s ? '<span class="pill ' + (s === 'Done' ? 'green' : s === 'Partial' ? 'yellow' : 'red') + '">' + esc(s) + '</span>' : ''; }
function groupBy(list, k) { const m = new Map(); list.forEach(x => { const g = x[k] || 'Other'; if (!m.has(g)) m.set(g, []); m.get(g).push(x); }); return Array.from(m.entries()); }
function calcStreak(days) {
  const set = new Set(days.map(d => String(d).slice(0, 10)));
  let d = todayISO(); if (!set.has(d)) d = addDays(d, -1);
  let n = 0; while (set.has(d)) { n++; d = addDays(d, -1); }
  return n;
}

// ---- My stats
PAGES.stats = async function (el) {
  const me = S.me;
  if (!me.ign) { el.innerHTML = '<div class="page-h"><h1>My stats</h1></div>' + empty('Your in-game name isn\'t set yet. Ask the coach to add it (Coach panel → Members) so your stats can be matched to you.'); return; }
  const [ps, uu] = await Promise.all([cached('player_stats'), cached('utility_usage')]);
  const mine = ps.filter(r => normName(r.player) === normName(me.ign));
  const util = uu.filter(r => normName(r.player) === normName(me.ign));
  const k = sum(mine, 'kills'), d = sum(mine, 'deaths'), hs = sum(mine, 'hs_kills');
  const recent = mine.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 5);
  const agents = groupBy(mine, 'agent').filter(([name]) => name).map(([agent, rows]) => ({ agent, maps: rows.length, kills: sum(rows, 'kills'), deaths: sum(rows, 'deaths'), kd: sum(rows, 'deaths') ? sum(rows, 'kills') / sum(rows, 'deaths') : sum(rows, 'kills'), hs: sum(rows, 'kills') ? sum(rows, 'hs_kills') / sum(rows, 'kills') : null })).sort((a, b) => b.maps - a.maps);
  el.innerHTML = '<div class="page-h"><div><h1>My stats</h1><p class="muted">Matched to in-game name <b>' + esc(me.ign) + '</b>. Stats come from reviewed scrims and matches.</p></div></div>' +
    (mine.length || util.length ? '' : empty('No stats logged for you yet.')) +
    '<div class="kpis">' + kpi(num(d ? k / d : k, 2), 'K/D') + kpi(k, 'Kills') + kpi(pct(k ? hs / k : null), 'Headshot kill %') + kpi(pct(avg(mine, 'true_hs_pct')), 'True HS %') +
    kpi(sum(mine, 'first_kills') + ' / ' + sum(mine, 'first_deaths'), 'First kills / deaths') + kpi(num(avg(util, 'util_per_round'), 1), 'Util per round') +
    kpi(pct(avg(util, 'util_before_fight')), 'Util before first fight') + kpi(mine.length, 'Maps') + kpi(sum(mine, 'trades'), 'Trade kills') +
    (function () { const g = mine.map(perfScore).filter(x => x != null); return g.length ? '<div class="kpi"><div class="v">' + gradePill(null, g.reduce((a, b) => a + b, 0) / g.length) + '</div><div class="l">Average grade</div></div>' : ''; })() + '</div>' +
    (recent.length ? panel('Recent form · last ' + recent.length + ' maps', '', '<div class="kpis compact-kpis">' + kpi(num(avg(recent, 'kd'), 2), 'Average K/D') + kpi(sum(recent, 'first_kills') + ' / ' + sum(recent, 'first_deaths'), 'First kills / deaths') + kpi(pct(sum(recent, 'kills') ? sum(recent, 'hs_kills') / sum(recent, 'kills') : null), 'Headshot kill %') + '</div>') : '') +
    (agents.length ? panel('Agent performance', '', '<div class="tablewrap"><table><thead><tr><th>Agent</th><th class="num">Maps</th><th class="num">K/D</th><th class="num">HS kill %</th></tr></thead><tbody>' + agents.map(a => '<tr><td><b>' + esc(a.agent) + '</b></td><td class="num">' + a.maps + '</td><td class="num">' + num(a.kd, 2) + '</td><td class="num">' + pct(a.hs) + '</td></tr>').join('') + '</tbody></table></div>') : '') +
    (mine.length ? panel('Map by map', '', statsTable(mine, ['date', 'map', 'agent', 'kills', 'deaths', 'assists', 'kd', 'hs_kill_pct', 'true_hs_pct', 'first_kills', 'first_deaths', 'trades', 'traded_deaths', 'grade', 'notes'], TABLES.player_stats)) : '') +
    (util.length ? panel('Utility usage', '', statsTable(util, ['date', 'map', 'agent', 'rounds', 'util_per_round', 'q_casts', 'e_casts', 'c_casts', 'ults_used', 'ults_available', 'died_with_util', 'util_before_fight', 'source', 'notes'], TABLES.utility_usage)) : '');
};
function statsTable(rows, keys, cfg) {
  const fs = keys.map(k => cfg.fields.find(f => f.k === k)).filter(Boolean);
  return '<div class="tablewrap"><table><thead><tr>' + fs.map(f => '<th class="' + (/int|num|pct/.test(f.type) ? 'num' : '') + '">' + esc(f.label) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map(r => '<tr>' + fs.map(f => '<td class="' + (/int|num|pct/.test(f.type) ? 'num' : '') + '">' + (fieldVal(f, r[f.k]) || '<span class="muted">–</span>') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}

// ---- Team: roster, leaderboard, matches
PAGES.team = async function (el) {
  const showStats = can('team_stats');
  const tab = location.hash.split('/')[2] || 'roster';
  const [team, ps, uu, matches] = await Promise.all([teamPlayers(), showStats ? cached('player_stats') : [], showStats ? cached('utility_usage') : [], showStats ? cached('matches') : []]);
  const tabs = [['roster', 'Roster']].concat(showStats ? [['leaderboard', 'Leaderboard'], ['matches', 'Matches']] : []).concat([['ranks', 'Ranks']]);
  const won = matches.filter(m => Number(m.rounds_won) > Number(m.rounds_lost)).length;
  const rw = sum(matches, 'rounds_won'), rl = sum(matches, 'rounds_lost');
  let body = '';
  if (tab === 'ranks') {
    body = await ranksTab();
  } else if (tab === 'roster' || !showStats) {
    const slotIds = new Set(team.slotCoaches.map(p => p.user_id).filter(Boolean));
    const chipCoaches = team.coaches.filter(c => !slotIds.has(c.id));
    const linked = team.players.filter(p => p.rs && p.rs.games).length;
    body = (isStaff() ? '<div class="row small" style="margin:0 0 10px;gap:10px"><span class="muted">' + linked + ' of ' + team.players.filter(p => p.user_id).length + ' players linked their Riot account. Their rank, K/D, HS%, win % and main agents from recent games show on their card.</span><button class="btn small ghost" id="rsall">Update Riot stats</button></div>' + rsSyncReport(S.lastRiotSync) : '') +
      (team.slotCoaches.length ? '<div class="sec-h"><h2>Coaches <span class="muted small">' + team.slotCoaches.length + '</span></h2><span class="small muted">Coaches don\'t count in check-ins or player stats.</span></div><div class="pcards" style="margin-bottom:24px">' + team.slotCoaches.map(p => pcard(p, null)).join('') + '</div>' : '') +
      (chipCoaches.length ? '<div class="small muted" style="margin:4px 0 12px">Coaching staff: ' + chipCoaches.map(c => '<span class="chip">' + avatar(c, 20) + esc(nameOf(c)) + ' <span class="muted">' + esc(staffLabel(c)) + '</span></span>').join(' ') + '</div>' : '') +
      (team.players.length ? ['Active roster', 'Bench'].map(sec => { const list = team.players.filter(p => (sec === 'Bench') === !!p.bench);
        if (sec === 'Bench' && !list.length && !S.me.is_coach) return '';
        return '<div class="sec-h"><h2>' + sec + ' <span class="muted small">' + list.length + '</span></h2>' + (sec === 'Bench' ? '<span class="small muted">Bench players keep their access and check-ins.</span>' : '') + '</div>' +
          (list.length ? '<div class="pcards">' + list.map(p => pcard(p, showStats ? ps : null)).join('') + '</div>' : '<p class="muted small">' + (sec === 'Bench' ? 'Nobody on the bench. Use “Bench” on a player to move them here.' : 'No active players.') + '</p>'); }).join('')
        : empty('No players on the roster yet.', S.me.is_coach ? '<a class="btn small" href="#/coach/members">Add players</a>' : ''));
  } else if (tab === 'leaderboard') {
    const names = new Map();
    ps.forEach(r => { const n = normName(r.player); if (n && !names.has(n)) names.set(n, String(r.player).replace(/\s*\*\s*trial\s*$/i, '')); });
    const byIgn = new Map(team.players.filter(p => p.ign).map(p => [normName(p.ign), p]));
    const lb = Array.from(names.entries()).map(([n, name]) => { const s = statsFor(ps, name); const p = byIgn.get(n); const u = uu.filter(r => normName(r.player) === n);
      return Object.assign(s, { name: p ? p.name : name, p: p || { name: name }, trial: (p && p.is_trial) || ps.some(r => normName(r.player) === n && isTrialName(r.player)), role: p ? p.role : '', upr: avg(u, 'util_per_round'), ubf: avg(u, 'util_before_fight') }); })
      .sort((a, b) => b.kd - a.kd);
    body = lb.length ? '<div class="tablewrap"><table><thead><tr><th>#</th><th>Player</th><th class="num">Maps</th><th class="num">K/D</th><th class="num">Kills</th><th class="num">Assists</th><th class="num">HS kill %</th><th class="num">True HS %</th><th class="num">First K / D</th><th class="num">Trade kills</th><th class="num">Grade</th><th class="num">Util / round</th><th class="num">Util before fight</th></tr></thead><tbody>' +
      lb.map((p, i) => '<tr><td><span class="rank r' + (i + 1) + '">' + (i + 1) + '</span></td><td><div class="row" style="gap:8px;flex-wrap:nowrap">' + avatar(p.p, 26) + '<b>' + esc(p.name) + '</b> ' + rolePill(p.role) + (p.trial ? ' <span class="pill yellow">Trial</span>' : '') + '</div></td><td class="num">' + p.maps + '</td><td class="num"><b>' + num(p.kd, 2) + '</b></td><td class="num">' + p.k + '</td><td class="num">' + p.a + '</td><td class="num">' + pct(p.hs) + '</td><td class="num">' + pct(p.ths) + '</td><td class="num">' + p.fk + ' / ' + p.fd + '</td><td class="num">' + (p.tr || '–') + '</td><td class="num">' + (p.score != null ? gradePill(null, p.score) : '<span class="muted">–</span>') + '</td><td class="num">' + num(p.upr, 1) + '</td><td class="num">' + pct(p.ubf) + '</td></tr>').join('') +
      '</tbody></table></div><p class="small muted">Sorted by K/D. Stats come from reviewed scrims and matches.</p>' : empty('No player stats logged yet. Import them from your sheet (Coach panel → Content & import).');
  } else {
    const maps = groupBy(matches, 'map').map(([m, list]) => { const w = list.filter(x => Number(x.rounds_won) > Number(x.rounds_lost)).length; return { m: m, n: list.length, w: w, rw: sum(list, 'rounds_won'), rl: sum(list, 'rounds_lost') }; }).sort((a, b) => b.n - a.n);
    const atkW = sum(matches, 'atk_won'), atkL = sum(matches, 'atk_lost'), defW = sum(matches, 'def_won'), defL = sum(matches, 'def_lost');
    const pistolWins = sum(matches, 'pistols_won'), pistolMapsLogged = matches.filter(m => m.pistols_won != null && m.pistols_won !== '').length;
    body = matches.length ? '<div class="kpis">' + kpi(won + '–' + (matches.length - won), 'Map record') + kpi(pct(rw + rl ? rw / (rw + rl) : null), 'Round win %') + kpi(matches.length, 'Maps played') + kpi(atkW + atkL ? pct(atkW / (atkW + atkL)) : '—', 'Attack round win %') + kpi(defW + defL ? pct(defW / (defW + defL)) : '—', 'Defense round win %') + kpi(pistolMapsLogged ? pistolWins + ' / ' + (pistolMapsLogged * 2) : '—', 'Pistol rounds won') + '</div>' +
      panel('By map', '', '<div class="tablewrap"><table><thead><tr><th>Map</th><th class="num">Played</th><th class="num">Won</th><th class="num">Win %</th><th class="num">Rounds</th></tr></thead><tbody>' +
        maps.map(x => '<tr><td><b>' + esc(x.m) + '</b></td><td class="num">' + x.n + '</td><td class="num">' + x.w + '</td><td class="num">' + pct(x.n ? x.w / x.n : null) + '</td><td class="num">' + x.rw + '–' + x.rl + '</td></tr>').join('') + '</tbody></table></div>') +
      panel('All matches', '', statsTable(matches, ['date', 'event', 'opponent', 'map', 'rounds_won', 'rounds_lost', 'start_side', 'vod_link', 'notes'], TABLES.matches))
      : empty('No matches logged yet.');
  }
  el.innerHTML = '<div class="page-h"><div><h1>' + esc(teamName()) + '</h1><p class="muted">' + team.players.length + ' player' + (team.players.length === 1 ? '' : 's') +
    (showStats && matches.length ? ' · ' + won + '–' + (matches.length - won) + ' on maps' : '') + '</p></div></div>' +
    (tabs.length > 1 ? '<div class="tabs">' + tabs.map(t => '<a href="#/team/' + t[0] + '" class="' + ((tab === t[0] || (t[0] === 'roster' && !tabs.some(x => x[0] === tab))) ? 'active' : '') + '">' + t[1] + '</a>').join('') + '</div>' : '') + body;
  const find = k => team.players.concat(team.slotCoaches).find(p => (p.rid ? 'r' + p.rid : 'u' + p.user_id) === k);
  $$('[data-bench]', el).forEach(b => b.onclick = () => { const p = find(b.dataset.bench); setBench(p, !p.bench, render); });
  $$('[data-slot]', el).forEach(b => b.onclick = () => { const [k, st] = b.dataset.slot.split('|'); const p = find(k); if (p) setSlotStatus(p, st, render); });
  if ($('#rsall', el)) $('#rsall', el).onclick = async () => { const b = $('#rsall', el); b.disabled = true; b.textContent = 'Updating…'; try { const r = await riotCall({ action: 'sync_team' }); toast('Updated ' + r.synced + ' linked player' + (r.synced === 1 ? '' : 's') + (r.failed ? ' · ' + r.failed + ' failed' : '')); S.lastRiotSync = r; S.cache = {}; render(); } catch (err) { toast(err.message); b.disabled = false; b.textContent = 'Update Riot stats'; } };
  $$('[data-kick]', el).forEach(b => b.onclick = () => kickPlayer(find(b.dataset.kick), render));
};

// ---- Playbook
PAGES.playbook = async function (el) {
  const tabs = [];
  if (can('playbook')) tabs.push(['plays', 'Set plays'], ['pistols', 'Pistol rounds']);
  if (can('comms')) tabs.push(['comms', 'Comms guide']);
  const sub = location.hash.split('/')[2] || tabs[0][0];
  el.innerHTML = '<div class="page-h"><h1>Playbook</h1></div><div class="tabs">' + tabs.map(t => '<button data-t="' + t[0] + '" class="' + (t[0] === sub ? 'active' : '') + '">' + t[1] + '</button>').join('') + '</div><div id="pb"></div>';
  $$('.tabs button', el).forEach(b => b.onclick = () => { location.hash = '#/playbook/' + b.dataset.t; });
  const box = $('#pb');
  if (sub === 'comms') {
    const g = (await cached('guides')).filter(x => (x.section || 'comms') === 'comms');
    box.innerHTML = (canEdit('guides') ? '<div class="row" style="margin-bottom:10px">' + addButton('guides', 'Add a comms guide section', { section: 'comms' }) + '</div>' : '') +
      (g.length ? g.map(x => '<div class="card" style="margin-bottom:12px"><div class="row spread"><h2>' + esc(x.title) + '</h2>' + rowActions('guides', x) + '</div>' + md(x.body) + '</div>').join('') : '<p class="muted">No comms guide yet.</p>');
    return;
  }
  const table = sub === 'pistols' ? 'pistol_rounds' : 'set_plays';
  const cfg = TABLES[table];
  const rows = await cached(table);
  if (canEdit(table)) box.insertAdjacentHTML('beforeend', '<div class="row" style="margin-bottom:10px">' + addButton(table, sub === 'pistols' ? 'Add a pistol round' : 'Add a set play') + '</div>');
  if (!rows.length) { box.insertAdjacentHTML('beforeend', '<p class="muted">Nothing here yet. The coach adds ' + (sub === 'pistols' ? 'pistol breakdowns' : 'set plays') + ' from VOD reviews.</p>'); return; }
  const fb = filterBar(rows, sub === 'pistols' ? ['map', 'side'] : ['map', 'side', 'type'], () => draw());
  box.appendChild(fb.el);
  const list = document.createElement('div'); box.appendChild(list);
  function draw() {
    list.innerHTML = fb.apply(rows).map(r => {
      const title = sub === 'pistols' ? esc(r.team || '') + ' — ' + esc(r.map || '') + ' R' + esc(r.round || '') : esc(r.play_name);
      const meta = [r.map && sub !== 'pistols' ? '<span class="pill">' + esc(r.map) + '</span>' : '', sidePill(r.side), r.type ? '<span class="pill purple">' + esc(r.type) + '</span>' : '',
        r.result ? '<span class="pill ' + (r.result === 'Won' ? 'green' : 'red') + '">' + esc(r.result) + '</span>' : '', r.valoplant ? linkHtml(r.valoplant, 'Open in ValoPlant') : ''].join(' ');
      return '<details class="item"><summary><div class="t">' + title + '</div><div class="row small" style="margin-top:4px">' + meta + '</div></summary><div class="body">' +
        detailFields(cfg, r, sub === 'pistols' ? ['team', 'map', 'side', 'round', 'result'] : ['play_name', 'map', 'side', 'type']) + rowActions(table, r, { cls: 'end' }) + '</div></details>';
    }).join('') || '<p class="muted">No matches for that filter.</p>';
  }
  draw();
};

// ---- Scouting
PAGES.scouting = async function (el) {
  const sub = location.hash.split('/')[2] || 'teams';
  if (sub === 'team') return opponentProfile(el, decodeURIComponent(location.hash.split('/').slice(3).join('/') || ''));
  el.innerHTML = '<div class="page-h"><h1>Scouting</h1></div><div class="tabs"><button data-t="teams" class="' + (sub === 'teams' ? 'active' : '') + '">Teams we play</button><button data-t="opponents" class="' + (sub === 'opponents' ? 'active' : '') + '">Scouting reports</button><button data-t="comps" class="' + (sub === 'comps' ? 'active' : '') + '">Comp notes</button></div><div id="sc"></div>';
  $$('.tabs button', el).forEach(b => b.onclick = () => { location.hash = '#/scouting/' + b.dataset.t; });
  const box = $('#sc');
  if (sub === 'teams') return opponentsTab(box);
  const table = sub === 'comps' ? 'comp_notes' : 'opponent_scouting';
  const cfg = TABLES[table];
  const rows = await cached(table);
  if (canEdit(table)) box.insertAdjacentHTML('beforeend', '<div class="row" style="margin-bottom:10px">' + addButton(table, sub === 'comps' ? 'Add comp notes' : 'Add a scouting report', { date: todayISO() }) + '</div>');
  if (!rows.length) { box.insertAdjacentHTML('beforeend', '<p class="muted">Nothing here yet.</p>'); return; }
  const fb = filterBar(rows, sub === 'comps' ? ['map', 'team'] : ['opponent', 'map'], () => draw());
  box.appendChild(fb.el);
  const list = document.createElement('div'); box.appendChild(list);
  function draw() {
    list.innerHTML = fb.apply(rows).map(r => {
      const title = sub === 'comps' ? esc(r.team || '') + ' — ' + [r.a1, r.a2, r.a3, r.a4, r.a5].filter(Boolean).map(esc).join(', ') : esc(r.opponent || '') + (r.opponent ? ' <a class="small" href="#/scouting/team/' + encodeURIComponent(r.opponent) + '">profile →</a>' : '');
      const meta = [r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '', r.date ? '<span class="muted">' + fmtDate(r.date) + '</span>' : '', r.result ? '<span class="pill">' + esc(r.result) + '</span>' : ''].join(' ');
      return '<details class="item"><summary><div class="t">' + title + '</div><div class="row small" style="margin-top:4px">' + meta + '</div></summary><div class="body">' +
        detailFields(cfg, r, sub === 'comps' ? ['a1', 'a2', 'a3', 'a4', 'a5', 'team', 'map', 'date', 'result'] : ['opponent', 'map', 'date']) + rowActions(table, r, { cls: 'end' }) + '</div></details>';
    }).join('') || '<p class="muted">No matches for that filter.</p>';
  }
  draw();
};

// ---- Comp Checker
const COMP_RULES = [
  { test: c => c.smokes === 0, text: 'NO SMOKES: they can\'t block sightlines. Take long-range fights, hold long angles and the Operator, and make them dry-peek you on executes and retakes.' },
  { test: c => c.smokes === 1, text: c => 'ONE SMOKER (' + c.smokers[0] + '): kill them first or bait their smokes early. Once their smokes are gone or they\'re dead, they can\'t execute or retake through smoke — hit or retake then.' },
  { test: c => c.smokes >= 2, text: 'DOUBLE SMOKES: strong executes and retakes but less firepower. Take space early before smokes go down, punish slow defaults, and play post-plant from spots their smokes don\'t cover.' },
  { test: c => c.flash === 0, text: 'NO FLASHES: they have to dry-swing or use other util to take fights. Hold tight angles and off-angles in crossfires and swing back after they peek.' },
  { test: c => c.recon === 0, text: 'NO RECON: they only learn where you are by contact. Fakes, lurks, stacks and off-angles work; stay quiet and don\'t show early.' },
  { test: c => c.stall === 0, text: 'NO STALL / FLANK WATCH: lurk behind them and hit their backs. On defense their sites are held by bodies only, so fast hits and splits overwhelm them.' },
  { test: c => c.entry >= 2, text: c => 'AIM-HEAVY (' + c.entry + ' entry agents): light on team util. Don\'t take 1v1 dry duels — use util to win fights 2v1, play retakes and trades.' },
  { test: c => c.entry === 0, text: 'NO ENTRY: their site takes are slow. Use early aggression and info on defense, and stack the site they lean on — they struggle to make space.' },
  { test: c => c.heal === 0, text: 'NO HEALS: damage sticks. Play for chip damage (spam smokes, wallbang common spots) and fight them after they\'ve taken damage.' }
];
function compAnalysis(agentRows) {
  const Y = k => agentRows.filter(a => String(a[k] || '').toUpperCase().startsWith('Y'));
  const c = { smokes: Y('smokes').length, smokers: Y('smokes').map(a => a.agent), flash: Y('flash').length, recon: Y('recon').length, recons: Y('recon').map(a => a.agent),
    stall: Y('stall').length, entry: Y('entry').length, heal: Y('heal').length };
  const notes = COMP_RULES.filter(r => r.test(c)).map(r => typeof r.text === 'function' ? r.text(c) : r.text);
  notes.push('KILL PRIORITY: ' + (c.smokes === 1 ? c.smokers[0] + ' (their only smokes)' : c.recon === 1 ? c.recons[0] + ' (their only info)' : 'their entry — trade them instantly'));
  return notes;
}
PAGES.comps = async function (el) {
  const agents = await cached('agent_counters');
  const notes = can('scouting') ? await cached('comp_notes') : [];
  const names = agents.map(a => a.agent).filter(Boolean).sort();
  const sel = JSON.parse(sessionStorage.getItem('compSel') || '{"a":["","","","",""],"side":"Attacking"}');
  el.innerHTML = '<div class="page-h"><h1>Comp Checker</h1></div><p class="muted">Pick the enemy comp and your side. It shows each agent\'s weakness, how to beat it, and what the whole comp is missing.</p>' +
    '<div class="card"><div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(150px,1fr))">' +
    sel.a.map((v, i) => '<label class="f"><span>Enemy ' + (i + 1) + '</span><select data-i="' + i + '"><option value="">—</option>' + names.map(n => '<option' + (n === v ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></label>').join('') +
    '<label class="f"><span>We are</span><select id="side"><option' + (sel.side === 'Attacking' ? ' selected' : '') + '>Attacking</option><option' + (sel.side === 'Defending' ? ' selected' : '') + '>Defending</option></select></label></div></div>' +
    '<div id="cc" style="margin-top:16px"></div>' +
    '<h2 style="margin-top:28px">Agent counters</h2><div id="ac"></div>';
  const out = $('#cc');
  function draw() {
    sessionStorage.setItem('compSel', JSON.stringify(sel));
    const picked = sel.a.filter(Boolean).map(n => agents.find(a => a.agent === n)).filter(Boolean);
    if (picked.length < 5) { out.innerHTML = '<p class="muted">Pick all 5 enemy agents.</p>'; return; }
    const beatKey = sel.side === 'Defending' ? 'beat_attack' : 'beat_defense';
    const lc = new Set(picked.map(a => a.agent.toLowerCase()));
    let best = null;
    notes.forEach(n => { const s = [n.a1, n.a2, n.a3, n.a4, n.a5].filter(x => x && lc.has(String(x).toLowerCase())).length; if (s >= 3 && (!best || s > best.s)) best = { s: s, n: n }; });
    out.innerHTML = '<h2>Whole-comp weaknesses to exploit</h2>' + compAnalysis(picked).map(t => '<div class="warnbox">' + esc(t) + '</div>').join('') +
      '<h2 style="margin-top:18px">Each agent</h2><div class="tablewrap"><table><thead><tr><th>Agent</th><th>Weakness</th><th>How we beat it (' + (sel.side === 'Defending' ? 'we defend' : 'we attack') + ')</th><th>Smk</th><th>Fls</th><th>Rec</th><th>Stl</th><th>Ent</th><th>Heal</th></tr></thead><tbody>' +
      picked.map(a => '<tr><td><b>' + esc(a.agent) + '</b><div class="muted small">' + esc(a.role || '') + '</div></td><td>' + inlineMd(a.weaknesses || '') + '</td><td>' + inlineMd(a[beatKey] || '') + '</td>' +
        ['smokes', 'flash', 'recon', 'stall', 'entry', 'heal'].map(k => '<td><span class="flag ' + (String(a[k] || 'N').toUpperCase().startsWith('Y') ? 'Y' : 'N') + '">' + (String(a[k] || 'N').toUpperCase().startsWith('Y') ? 'Y' : 'N') + '</span></td>').join('') + '</tr>').join('') +
      '</tbody></table></div>' +
      (can('scouting') ? '<h2 style="margin-top:18px">Seen before in our VODs</h2>' + (best ? '<div class="card"><b>' + best.s + '/5 agents match</b> — ' + esc(best.n.team || '') + ' on ' + esc(best.n.map || '') + ' (' + esc(best.n.result || '') + ')' + '<div style="margin-top:6px">' + inlineMd(best.n.weaknesses || '') + '</div>' + (best.n.watch ? '<div style="margin-top:6px">' + linkHtml(best.n.watch, 'Watch') + '</div>' : '') + '</div>' : '<p class="muted">No similar comp in our notes yet.</p>') : '');
  }
  $$('select[data-i]', el).forEach(s => s.onchange = () => { sel.a[Number(s.dataset.i)] = s.value; draw(); });
  $('#side').onchange = e => { sel.side = e.target.value; draw(); };
  draw();
  $('#ac').innerHTML = agents.map(a => '<details class="item"><summary><div class="t">' + esc(a.agent) + ' <span class="pill">' + esc(a.role || '') + '</span></div></summary><div class="body">' + detailFields(TABLES.agent_counters, a, ['agent', 'role', 'smokes', 'flash', 'recon', 'stall', 'entry', 'heal']) + '</div></details>').join('');
};

// ---- Reviews
// ---- video helpers (YouTube + Twitch)
function urlOf(v) { if (!v) return null; const s = String(v); const m = s.match(/\]\((https?:[^)\s]+)\)/) || s.match(/https?:\/\/[^\s)\]]+/); return m ? (m[1] || m[0]) : null; }
function tsToSec(t) {
  if (t == null || t === '') return 0; t = String(t).replace(/^'/, '').trim();
  if (/^\d+$/.test(t)) return Number(t);
  if (/[hms]/i.test(t)) { const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i); if (m) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0); }
  const p = t.split(':').map(Number); if (p.some(isNaN)) return 0; return p.reduce((a, b) => a * 60 + b, 0);
}
function fmtTs(sec) { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s2 = sec % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s2).padStart(2, '0'); }
function videoInfo(v) {
  const u = urlOf(v); if (!u) return null; let x; try { x = new URL(u); } catch (e) { return null; }
  const h = x.hostname.replace(/^(www|m)\./, '');
  if (h === 'youtu.be') return { kind: 'yt', id: x.pathname.slice(1), t: tsToSec(x.searchParams.get('t')), url: u };
  if (h.endsWith('youtube.com')) { const id = x.searchParams.get('v') || (x.pathname.match(/\/(?:embed|live|shorts)\/([\w-]+)/) || [])[1]; if (id) return { kind: 'yt', id: id, t: tsToSec(x.searchParams.get('t') || x.searchParams.get('start')), url: u }; }
  if (h.endsWith('twitch.tv')) { const m = x.pathname.match(/\/videos\/(\d+)/); if (m) return { kind: 'tw', id: m[1], t: tsToSec(x.searchParams.get('t')), url: u }; }
  return { kind: 'link', url: u };
}
function embedSrc(vi, sec) {
  sec = Math.max(0, Math.round(sec || 0));
  if (vi.kind === 'yt') return 'https://www.youtube.com/embed/' + vi.id + '?rel=0&enablejsapi=1&origin=' + encodeURIComponent(location.origin) + '&start=' + sec + (sec ? '&autoplay=1' : '');
  if (vi.kind === 'tw') return 'https://player.twitch.tv/?video=v' + vi.id + '&parent=' + location.hostname + '&time=' + Math.floor(sec / 3600) + 'h' + Math.floor(sec % 3600 / 60) + 'm' + (sec % 60) + 's&autoplay=' + (sec ? 'true' : 'false');
  return null;
}
function thumbHtml(vi) {
  if (vi && vi.kind === 'yt') return '<div class="thumb" style="background-image:url(https://i.ytimg.com/vi/' + encodeURIComponent(vi.id) + '/hqdefault.jpg)"><span class="play">▶</span></div>';
  return '<div class="thumb ph' + (vi && vi.kind === 'tw' ? ' tw' : '') + '"><span class="play">▶</span><span class="src">' + (vi && vi.kind === 'tw' ? 'Twitch' : 'VOD') + '</span></div>';
}
function sameVideo(a, b) { const x = videoInfo(a), y = videoInfo(b); return !!(x && y && x.id && x.kind === y.kind && x.id === y.id); }
function isOurs(r) { return r.whose === 'Our team' || r.whose === 'Opponent (vs us)' || (!r.whose && /scrim|premier|tournament|qualifier/i.test(r.type || '')); }
function workFor(r, items) {
  return items.filter(w => (w.review_id && w.review_id === r.id) || (r.vod && w.watch && sameVideo(w.watch, r.vod)) || (r.date && w.date && String(w.date).slice(0, 10) === String(r.date).slice(0, 10) && w.source && r.opponent && normName(w.source).includes(normName(r.opponent).split(/[ ,(]/)[0])));
}
const PRIO = { High: 'red', Medium: 'yellow', Low: '' };
const WSTAT = { Open: '', 'Working on it': 'yellow', Fixed: 'green' };
function isMine(w) { const me = S.me; return !!(w.player && me && [me.ign, me.display_name].filter(Boolean).some(n => normName(n) === normName(w.player))); }
function isTeamWide(w) { return !w.player || /^(team|whole team|everyone|all)$/i.test(String(w.player).trim()); }
function workCard(w, opts) {
  opts = opts || {};
  const canMark = !opts.coachView && w.approved && isMine(w);
  const vi = videoInfo(w.watch);
  return '<div class="wcard' + (w.status === 'Fixed' ? ' fixed' : '') + '" data-w="' + w.id + '">' +
    '<div class="row" style="gap:6px;margin-bottom:6px">' + (w.priority ? '<span class="pill ' + (PRIO[w.priority] || '') + '">' + esc(w.priority) + '</span>' : '') +
      (w.area ? '<span class="pill blue">' + esc(w.area) + '</span>' : '') + '<span class="pill">' + esc(isTeamWide(w) ? 'Whole team' : w.player) + '</span>' +
      (opts.coachView && !w.approved ? '<span class="pill purple">Needs approval</span>' : '') + '<span class="grow"></span>' +
      (canMark || opts.coachView ? '<select class="wstat" data-wid="' + w.id + '">' + ['Open', 'Working on it', 'Fixed'].map(x => '<option' + (x === (w.status || 'Open') ? ' selected' : '') + '>' + x + '</option>').join('') + '</select>' : '<span class="pill ' + (WSTAT[w.status] || '') + '">' + esc(w.status || 'Open') + '</span>') + '</div>' +
    '<div class="wi"><span class="lbl">Mistake</span>' + inlineMd(w.issue || '') + '</div>' +
    (w.tip ? '<div class="wt"><span class="lbl">How to avoid it</span>' + inlineMd(w.tip) + '</div>' : '') +
    (w.drill ? '<div class="small muted" style="margin-top:6px">Drill: ' + inlineMd(w.drill) + '</div>' : '') + workProgressHtml(w) + workMetricHtml(w, S.trackCtx) +
    '<div class="small muted row" style="margin-top:8px;gap:10px">' + (w.date ? '<span>' + fmtDate(w.date) + '</span>' : '') + (w.source ? (w.review_id && !opts.onSeek && isStaff() ? '<a href="#/reviews/' + w.review_id + '">' + esc(w.source) + '</a>' : '<span>' + esc(w.source) + '</span>') : (w.review_id && !opts.onSeek ? '<a href="#/reviews/' + w.review_id + '">From VOD review</a>' : '')) +
      (vi ? (opts.onSeek && vi.id ? '<button type="button" class="linkbtn" data-seek="' + (vi.t || 0) + '">▶ Watch ' + fmtTs(vi.t || 0) + '</button>' : '<a href="' + esc(vi.url) + '" target="_blank" rel="noopener">▶ Watch the moment</a>') : '') + '</div>' +
    (opts.coachView ? '<div class="row" style="margin-top:10px;gap:6px">' + (!w.approved ? '<button class="btn small" data-wapprove="' + w.id + '">Approve for ' + esc(isTeamWide(w) ? 'team' : w.player) + '</button>' : '<button class="btn small ghost" data-wunapprove="' + w.id + '">Hide from player</button>') +
      (w.approved ? '<button class="btn small ghost" data-wseen="' + w.id + '" title="This mistake showed up again">Seen again</button>' : '') + '<button class="btn small ghost" data-wedit="' + w.id + '">Edit</button><button class="btn small ghost" data-wdel="' + w.id + '">' + (w.approved ? 'Delete' : 'Dismiss') + '</button></div>' : '') + '</div>';
}
function wireWork(box, items, refresh) {
  $$('.wstat', box).forEach(sel => sel.onchange = async () => {
    const { error } = await sb.rpc('set_work_status', { wid: Number(sel.dataset.wid), new_status: sel.value });
    toast(error ? error.message : sel.value === 'Fixed' ? 'Nice — marked fixed' : 'Updated'); S.cache = {}; if (refresh) refresh();
  });
  $$('[data-wapprove]', box).forEach(b => b.onclick = async () => { await db.update('work_on', Number(b.dataset.wapprove), { approved: true }); S.cache = {}; toast('Approved — the player can see it now'); refresh(); });
  $$('[data-wunapprove]', box).forEach(b => b.onclick = async () => { await db.update('work_on', Number(b.dataset.wunapprove), { approved: false }); S.cache = {}; toast('Hidden from the player'); refresh(); });
  $$('[data-wedit]', box).forEach(b => b.onclick = () => editRow('work_on', items.find(w => w.id === Number(b.dataset.wedit)), () => { S.cache = {}; refresh(); }));
  $$('[data-wseen]', box).forEach(b => b.onclick = () => seenAgain(items.find(w => w.id === Number(b.dataset.wseen)), refresh));
  $$('[data-wdel]', box).forEach(b => b.onclick = async () => { if (!confirm('Remove this item?')) return; await db.remove('work_on', Number(b.dataset.wdel)); S.cache = {}; refresh(); });
}

// ---- VOD reviews: list + one review with the video beside the notes
PAGES.reviews = async function (el) {
  const id = Number(location.hash.split('/')[2]) || null;
  const [rows, work] = await Promise.all([cached('reviews'), cached('work_on')]);
  if (id) return reviewDetail(el, rows.find(r => r.id === id), work);
  const f = location.hash.split('/')[3] || '';
  const filt = f === 'ours' ? rows.filter(isOurs) : f === 'pro' ? rows.filter(r => !isOurs(r)) : rows;
  const needsWork = rows.reduce((n, r) => n + workFor(r, work).filter(w => w.status !== 'Fixed').length, 0);
  const thisMonth = rows.filter(r => String(r.date || '').slice(0,7) === todayISO().slice(0,7)).length;
  el.innerHTML = '<div class="vod-workspace">' +
    '<section class="vod-hero"><div class="vod-hero-copy"><div class="eyebrow">VIDEO INTELLIGENCE / TEAM REVIEW</div><h1>VOD workspace</h1><p>Bring a scrim or match recording into Team Hub, review key moments, and turn observations into player development work.</p><div class="vod-hero-actions">' + (isStaff() ? '<button class="btn" id="uploadvod">＋ Add a VOD</button><button class="btn ghost" id="addrev">Create review notes</button>' : '<button class="btn" id="myvod">＋ Upload my VOD</button><span class="pill">Only you and your coaches see your uploads</span>') + '</div></div><div class="vod-hero-art"><div class="vod-play">▶</div><span>REVIEW · LEARN · REPEAT</span></div></section>' +
    '<div class="vod-provider-status"><div><div class="eyebrow">AI VIDEO ANALYSIS</div><b>TwelveLabs connection</b><span id="vod-provider-state">Not checked yet · API key stays server-side</span></div>' + (isStaff() ? '<button class="btn ghost small" id="checkvodprovider">Test connection</button>' : '') + '</div>' +
    '<div class="vod-overview"><div><b>' + rows.length + '</b><span>Videos in library</span></div><div><b>' + thisMonth + '</b><span>Added this month</span></div><div><b>' + needsWork + '</b><span>Open development items</span></div></div>' +
    '<div class="vod-content"><div class="vod-library-head"><div><div class="eyebrow">TEAM VIDEO LIBRARY</div><h2>Review library</h2><p class="muted small">' + (isStaff() ? 'Filter your team&#39;s scrims, official matches, and pro reference VODs.' : 'Watch the VODs your coaches have shared, with timestamps and player notes.') + '</p></div><div class="tabs"><a href="#/reviews" class="' + (!f ? 'active' : '') + '">All videos</a><a href="#/reviews/0/ours" class="' + (f === 'ours' ? 'active' : '') + '">Our team</a><a href="#/reviews/0/pro" class="' + (f === 'pro' ? 'active' : '') + '">Reference VODs</a></div></div>' +
    (filt.length ? '<div class="vgrid">' + filt.map(r => { const vi = videoInfo(r.vod); const n = workFor(r, work).filter(w => w.status !== 'Fixed').length;
      return '<a class="vcard" href="#/reviews/' + r.id + '">' + thumbHtml(vi) + '<div class="vb"><div class="t">' + esc(r.title || 'VOD review') + '</div>' +
        '<div class="row small" style="gap:6px;margin-top:6px">' + (r.date ? '<span class="muted">' + fmtDate(r.date) + '</span>' : '') + (r.opponent ? '<span class="muted">vs ' + esc(r.opponent) + '</span>' : '') + (r.type ? '<span class="pill">' + esc(r.type) + '</span>' : '') + (r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '') + (r.score ? '<span class="pill green">' + esc(r.score) + '</span>' : '') +
        (isStaff() ? '<span class="pill ' + (r.published ? 'green' : '') + '">' + (r.published ? 'Shared with players' : r.owner_id && r.owner_id !== S.me.id ? 'Player upload' : 'Coach only') + '</span>' : r.owner_id === S.me.id && !r.published ? '<span class="pill">My VOD · private</span>' : '') +
        (n ? '<span class="pill red">' + n + ' to work on</span>' : '') + '</div></div></a>'; }).join('') + '</div>'
      : '<div class="vod-empty"><div class="vod-empty-icon">▶</div><h3>' + (isStaff() ? 'Your video library starts here' : 'No shared VOD reviews yet') + '</h3><p>' + (isStaff() ? 'Paste a YouTube, Twitch, or direct video link. Team Hub will create a review room so your staff can add notes, timestamps, and player action items.' : 'Upload a recording of your own game, or paste its YouTube link, to watch it here and save notes at the moments that matter. VODs your coaches share will show up here too.') + '</p>' + (isStaff() ? '<button class="btn" id="uploadvod-empty">Add your first VOD</button>' : '<button class="btn" id="myvod-empty">Upload my first VOD</button>') + '</div>') +
    '</div></div>';
  const launch = () => vodUploadModal();
  if ($('#uploadvod')) $('#uploadvod').onclick = launch;
  if ($('#uploadvod-empty')) $('#uploadvod-empty').onclick = launch;
  if ($('#myvod')) $('#myvod').onclick = playerVodModal;
  if ($('#myvod-empty')) $('#myvod-empty').onclick = playerVodModal;
  if ($('#addrev')) $('#addrev').onclick = () => editRow('reviews', null, () => { S.cache = {}; render(); });
  if ($('#checkvodprovider')) $('#checkvodprovider').onclick = async () => {
    const btn = $('#checkvodprovider'), state = $('#vod-provider-state');
    btn.disabled = true; btn.textContent = 'Checking…'; state.textContent = 'Verifying the server-side API key with TwelveLabs…';
    try {
      const { data, error } = await sb.functions.invoke('youtube-vod-ingest', { body: { action: 'provider_status' } });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || 'Provider connection failed');
      state.textContent = 'Connected · API key verified · ' + (data.index_count ?? '—') + ' indexes available';
      toast('TwelveLabs connection verified');
    } catch (err) { state.textContent = 'Connection check failed · ' + (err.message || 'Check function secrets'); toast('TwelveLabs check failed: ' + (err.message || 'Unknown error')); }
    finally { btn.disabled = false; btn.textContent = 'Test connection'; }
  };
};
async function uploadVodFile(file, storagePath, onProgress) {
  if (!window.tus || !window.tus.Upload) throw new Error('The resumable upload component did not load. Refresh the page and try again.');
  const { data, error } = await sb.auth.getSession();
  if (error || !data?.session?.access_token) throw new Error('Your sign-in session expired. Sign in again before uploading.');
  return await new Promise((resolve, reject) => {
    const upload = new window.tus.Upload(file, {
      endpoint: 'https://' + new URL(CFG.SUPABASE_URL).hostname.replace('.supabase.co', '.storage.supabase.co') + '/storage/v1/upload/resumable',
      retryDelays: [0, 3000, 5000, 10000, 20000],
      chunkSize: 6 * 1024 * 1024,
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      headers: {
        authorization: 'Bearer ' + data.session.access_token,
        apikey: CFG.SUPABASE_ANON_KEY,
        'x-upsert': 'false'
      },
      metadata: {
        bucketName: 'team-vods',
        objectName: storagePath,
        contentType: file.type || 'video/mp4',
        cacheControl: '3600'
      },
      onError: reject,
      onProgress: (sent, total) => { if (onProgress) onProgress(Math.round((sent / total) * 100)); },
      onSuccess: () => resolve(upload.url)
    });
    upload.start();
  });
}

function vodUploadModal() {
  openModal('<div class="vod-upload-modal"><div class="eyebrow">AI MATCH IMPORT</div><h2>Upload a scrim VOD</h2>' + vodSourceTabs('file', true) + '<p class="muted small">Upload the actual video file and Team Hub will scan the recording for the match details. You can review everything before sharing it with players.</p><form id="vodupload" class="stack">' +
    '<label class="f"><span>VOD file *</span><input type="file" name="video" accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/x-msvideo,.mp4,.mov,.webm,.mkv,.avi" required></label>' +
    '<div class="vod-provider-hint">Supported formats: MP4, MOV, WebM, MKV, AVI · Maximum file size: 2 GB. The original recording is stored privately for your team.</div>' +
    '<div id="vod-upload-progress" class="small muted" aria-live="polite" style="min-height:18px"></div>' +
    '<label class="f"><span>Our team name (helps identify our final score)</span><input name="our_team_name" placeholder="Enter your team name"></label>' +
    '<div class="vod-form-grid"><label class="f"><span>Recording type</span><select name="type"><option>Scrim</option><option>Official match</option><option>Practice</option><option>Pro reference</option></select></label><label class="f"><span>POV player (optional)</span><input name="pov" placeholder="Player IGN"></label></div>' +
    '<div class="vod-upload-note"><b>What AI will look for</b><span>Match title, opponent, date when visible, map, team names, final score, match result, duration, and a short match summary. Anything unclear stays blank for the coach to correct. AI video analysis uses your connected TwelveLabs account and may consume its video-analysis allowance.</span></div>' +
    '<div class="row"><button class="btn" type="submit">Upload &amp; analyze VOD</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form></div>', m => {
      wireVodSourceTabs(m, true);
      $('#vodupload', m).onsubmit = async e => {
        e.preventDefault();
        const form = e.target, file = form.video.files && form.video.files[0];
        if (!file) { toast('Choose a VOD file first'); return; }
        if (file.size > 2147483648) { toast('VOD files must be 2 GB or smaller'); return; }
        if (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|mkv|avi)$/i.test(file.name)) { toast('Choose a supported video file'); return; }
        if (!S.me || !S.me.team_id) { toast('Your account is not linked to a team'); return; }
        const submit = $('button[type="submit"]', form);
        submit.disabled = true;
        try {
          submit.textContent = 'Uploading video…';
          const cleanName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-140) || 'match-vod.mp4';
          const storagePath = String(S.me.team_id) + '/' + S.me.id + '/' + Date.now() + '-' + cleanName;
          const progress = $('#vod-upload-progress', form);
          await uploadVodFile(file, storagePath, percent => {
            if (progress) progress.textContent = 'Uploading securely… ' + percent + '%';
            submit.textContent = 'Uploading… ' + percent + '%';
          });
          if (progress) progress.textContent = 'Upload complete · starting AI analysis…';
          submit.textContent = 'Starting AI match analysis…';
          let data = null, aiErr = null;
          try {
            const res = await sb.functions.invoke('youtube-vod-ingest', { body: {
              action: 'ingest_upload', storage_path: storagePath, file_name: file.name,
              file_size: file.size, type: form.type.value, pov: form.pov.value.trim(),
              our_team_name: form.our_team_name.value.trim()
            }});
            data = res.data;
            if (res.error) aiErr = res.error.message || 'AI analysis unavailable';
            else if (!data || !data.ok) aiErr = data?.error || 'AI analysis unavailable';
          } catch (er) { aiErr = er.message || 'AI analysis unavailable'; }
          let reviewId = data && data.review_id;
          if (!reviewId) {
            // AI couldn't start: still keep the video so it can be watched and noted
            const add = await sb.rpc('add_my_vod', { p_path: storagePath, p_title: file.name.replace(/\.[^.]+$/, ''), p_type: form.type.value, p_map: null, p_date: null, p_pov: form.pov.value.trim() || null, p_opponent: null });
            if (add.error) throw add.error;
            reviewId = add.data;
          }
          S.cache = {};
          closeModal();
          toast(aiErr ? 'VOD uploaded. AI analysis didn\'t run (' + aiErr + '), but you can watch it and add notes.' : 'VOD uploaded · AI is extracting match details', aiErr ? 9000 : undefined);
          location.hash = '#/reviews/' + reviewId;
          render();
        } catch (err) {
          submit.disabled = false; submit.textContent = 'Upload & analyze VOD';
          toast(vodUploadErr(err), 12000);
        }
      };
    });
}

function playerVodModal() {
  if (!S.me || !S.me.team_id || !S.me.approved) { toast('Join your team before uploading VODs'); return; }
  openModal('<div class="vod-upload-modal"><div class="eyebrow">MY VODS</div><h2>Upload a VOD</h2>' + vodSourceTabs('file', false) + '<p class="muted small">Upload a recording of your game to watch it here and save notes at the exact moments that matter. Only you and your coaches can see it.</p><form id="myvodf" class="stack">' +
    '<label class="f"><span>Video file *</span><input type="file" name="video" accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.mov,.webm,.mkv" required></label>' +
    '<div class="vod-provider-hint">MP4 plays best in every browser · Max 2 GB. Keep this window open until the upload finishes.</div>' +
    '<label class="f"><span>Title</span><input name="title" maxlength="120" placeholder="e.g. Ascent ranked: retakes on B"></label>' +
    '<div class="vod-form-grid"><label class="f"><span>Type</span><select name="type"><option>Ranked</option><option>Scrim</option><option>Official match</option><option>Practice</option></select></label><label class="f"><span>Map</span><input name="map" maxlength="40" placeholder="Ascent"></label></div>' +
    '<div class="vod-form-grid"><label class="f"><span>Date played</span><input type="date" name="date" value="' + todayISO() + '"></label><label class="f"><span>Opponent (optional)</span><input name="opponent" maxlength="80"></label></div>' +
    '<div id="myvodprog" class="small muted" aria-live="polite" style="min-height:18px"></div>' +
    '<div class="row"><button class="btn" type="submit">Upload VOD</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form></div>', m => {
    wireVodSourceTabs(m, false);
    $('#myvodf', m).onsubmit = async e => {
      e.preventDefault();
      const form = e.target, file = form.video.files && form.video.files[0];
      if (!file) { toast('Choose a video file first'); return; }
      if (file.size > 2147483648) { toast('Videos must be 2 GB or smaller'); return; }
      if (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|mkv)$/i.test(file.name)) { toast('Choose a video file (MP4, MOV, WebM or MKV)'); return; }
      const submit = $('button[type="submit"]', form), prog = $('#myvodprog', form);
      submit.disabled = true;
      try {
        const cleanName = file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(-140) || 'my-vod.mp4';
        const path = String(S.me.team_id) + '/' + S.me.id + '/' + Date.now() + '-' + cleanName;
        await uploadVodFile(file, path, pct => { prog.textContent = 'Uploading… ' + pct + '%'; submit.textContent = 'Uploading… ' + pct + '%'; });
        prog.textContent = 'Saving…';
        const { data, error } = await sb.rpc('add_my_vod', { p_path: path, p_title: form.title.value.trim() || file.name.replace(/\.[^.]+$/, ''), p_type: form.type.value, p_map: form.map.value.trim() || null, p_date: form.date.value || null, p_pov: S.me.ign || nameOf(S.me), p_opponent: form.opponent.value.trim() || null });
        if (error) throw error;
        S.cache = {}; closeModal(); toast('VOD uploaded. Press play and add notes as you watch.');
        location.hash = '#/reviews/' + data; render();
      } catch (err) {
        submit.disabled = false; submit.textContent = 'Upload VOD'; prog.textContent = '';
        toast(vodUploadErr(err), 12000);
      }
    };
  });
}

// Timestamped notes on a VOD: private to the writer and team staff.
const VNOTE_KINDS = { good: ['<i class="vk good"></i>', 'Keep doing'], bad: ['<i class="vk bad"></i>', 'Don\'t do this'], note: ['<i class="vk note"></i>', 'Note'] };
async function vodNotesPanel(el, r, seek) {
  const host = $('.ncol', el); if (!host) return;
  const box = document.createElement('div'); host.prepend(box);
  const nowSec = () => { const v = $('#vodfile', el); if (v && !isNaN(v.currentTime)) return v.currentTime; return ytNow(); };
  const names = new Map();
  try { const { data } = await sb.from('profiles').select('*').eq('team_id', S.me.team_id); (data || []).forEach(p => names.set(p.id, nameOf(p))); } catch (e) { /* names are optional */ }
  let kind = 'note';
  const load = async () => {
    const { data, error } = await sb.from('vod_notes').select('*').eq('review_id', r.id).order('t', { ascending: true });
    if (error) { box.innerHTML = panel('My timestamped notes', '', '<p class="small muted" style="margin:0">Couldn\'t load notes: ' + esc(error.message) + '</p>'); return; }
    const all = data || [], rows = all.filter(n => !n.reply_to), mine = rows.filter(n => n.user_id === S.me.id), others = rows.filter(n => n.user_id !== S.me.id);
    const replies = id => all.filter(x => x.reply_to === id).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const who = id => id === S.me.id ? 'You' : (names.get(id) || 'Player');
    const line = n => '<div style="padding:7px 0;border-top:1px solid var(--line)"><div class="row small" style="gap:8px;align-items:baseline;flex-wrap:nowrap">' +
      '<button type="button" class="linkbtn" data-nseek="' + n.t + '" title="Jump to this moment">' + fmtTs(n.t) + '</button>' +
      '<span title="' + esc(VNOTE_KINDS[n.kind][1]) + '">' + VNOTE_KINDS[n.kind][0] + '</span><span class="grow" style="white-space:pre-wrap">' + esc(n.note) + '</span>' +
      (n.user_id !== S.me.id ? '<span class="muted">' + esc(who(n.user_id)) + '</span>' : '') +
      '<button type="button" class="linkbtn" data-nreply="' + n.id + '" title="Reply">Reply</button>' +
      (n.user_id === S.me.id ? '<button type="button" class="linkbtn danger-t" data-ndel="' + n.id + '" title="Delete note">✕</button>' : '') + '</div>' +
      replies(n.id).map(x => '<div class="small" style="margin:5px 0 0 46px;white-space:pre-wrap">↳ <b>' + esc(who(x.user_id)) + ':</b> ' + esc(x.note) +
        (x.user_id === S.me.id ? ' <button type="button" class="linkbtn danger-t" data-ndel="' + x.id + '" title="Delete reply">✕</button>' : '') + '</div>').join('') + '</div>';
    box.innerHTML = panel('My timestamped notes', '<span class="small muted">' + (isStaff() ? 'Players see your replies to their notes' : 'Only you and your coaches see these') + '</span>',
      '<div class="row" style="gap:4px;flex-wrap:wrap;margin-bottom:6px">' + Object.keys(VNOTE_KINDS).map(k => '<button type="button" class="tagchip' + (k === kind ? ' on' : '') + '" data-nkind="' + k + '">' + VNOTE_KINDS[k][0] + ' ' + esc(VNOTE_KINDS[k][1]) + '</button>').join('') + '</div>' +
      '<form id="nform" class="row" style="gap:6px;flex-wrap:wrap"><input id="ntime" placeholder="mm:ss (blank = now)" style="max-width:150px"><input id="ntext" class="grow" maxlength="1000" placeholder="What happened, and what should you do?" required><button class="btn small">Save note</button></form>' +
      '<p class="small muted" style="margin:6px 0 0">Pause where something happens and press Save note: it saves the exact time. Click a time to jump back to it.</p>' +
      (mine.length ? '<div style="margin-top:8px">' + mine.map(line).join('') + '</div>' : '<p class="small muted" style="margin:10px 0 0">No notes yet.</p>') +
      (isStaff() && others.length ? '<h4 style="margin:14px 0 4px">Players\' notes</h4><div>' + others.map(line).join('') + '</div>' : ''));
    $$('[data-nkind]', box).forEach(b => b.onclick = () => { kind = b.dataset.nkind; $$('[data-nkind]', box).forEach(x => x.classList.toggle('on', x === b)); });
    $$('[data-nseek]', box).forEach(b => b.onclick = () => seek(Number(b.dataset.nseek)));
    $$('[data-nreply]', box).forEach(b => b.onclick = async () => {
      const parent = all.find(x => x.id === Number(b.dataset.nreply)); if (!parent) return;
      const text = (prompt('Reply to the note at ' + fmtTs(parent.t) + ':', '') || '').trim(); if (!text) return;
      const { error: e3 } = await sb.from('vod_notes').insert([{ review_id: r.id, t: parent.t, kind: 'note', note: text.slice(0, 1000), reply_to: parent.id }]);
      if (e3) { toast('Couldn\'t save the reply: ' + e3.message); return; }
      toast('Reply saved'); load();
    });
    $$('[data-ndel]', box).forEach(b => b.onclick = async () => { if (!confirm('Delete this note?')) return; const { error: e1 } = await sb.from('vod_notes').delete().eq('id', Number(b.dataset.ndel)); if (e1) toast(e1.message); load(); });
    $('#nform', box).onsubmit = async e => {
      e.preventDefault();
      const typed = $('#ntime', box).value.trim(); const t = typed ? tsToSec(typed) : nowSec();
      if (t == null || isNaN(t)) { toast('Play the video, or type the time (mm:ss)'); return; }
      const note = $('#ntext', box).value.trim(); if (!note) return;
      const { error: e2 } = await sb.from('vod_notes').insert([{ review_id: r.id, t: Math.round(t), kind, note }]);
      if (e2) { toast('Couldn\'t save the note: ' + e2.message); return; }
      toast('Note saved at ' + fmtTs(Math.round(t))); load();
    };
  };
  await load();
}

async function reviewDetail(el, r, work) {
  if (!r) { el.innerHTML = empty('That review isn\'t here any more.', '<a class="btn small" href="#/reviews">All reviews</a>'); return; }
  if (isStaff()) {
    const { data: privateLink, error: privateLinkError } = await sb.rpc('get_review_private_link', { p_review_id: r.id });
    if (!privateLinkError) r.link = privateLink;
  }
  let playbackUrl = null;
  if (String(r.vod || '').startsWith('storage://team-vods/')) {
    const { data: mediaData, error: mediaError } = await sb.functions.invoke('youtube-vod-ingest', { body: { action: 'get_media_url', review_id: r.id } });
    if (!mediaError && mediaData?.ok) playbackUrl = mediaData.url;
  }
  await loadTrackCtx().catch(() => null);
  const vi = playbackUrl ? { kind: 'file', url: playbackUrl } : videoInfo(r.vod), items = workFor(r, work), individualItems = items.filter(w => !isTeamWide(w)), teamItems = items.filter(isTeamWide), start = vi ? (vi.t || tsToSec(r.starts_at)) : 0;
  const vodJob = isStaff() ? await db.list('vod_analysis_jobs', { eq: { review_id: r.id }, limit: 1 }).then(rows => rows[0] || null).catch(() => null) : null;
  const revStats = (can('team_stats') || can('my_stats') || isStaff()) ? await db.list('player_stats', { eq: { review_id: r.id }, limit: 50 }).catch(() => []) : [];
  const canEmbed = vi && (vi.kind === 'yt' || vi.kind === 'tw');
  el.innerHTML = '<div class="page-h"><div><a href="#/reviews" class="small">← All reviews</a><h1 style="margin-top:6px">' + esc(r.title || 'VOD review') + '</h1>' +
    '<div class="row small" style="gap:6px">' + (r.date ? '<span class="muted">' + fmtDate(r.date) + '</span>' : '') + (r.type ? '<span class="pill">' + esc(r.type) + '</span>' : '') + (r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '') +
    (r.pov ? '<span class="pill">POV: ' + esc(r.pov) + '</span>' : '') + (r.score ? '<span class="pill green">Final score: ' + esc(r.score) + '</span>' : '') + (r.match_result ? '<span class="pill">' + esc(r.match_result) + '</span>' : '') + (r.whose ? '<span class="pill ' + (isOurs(r) ? 'green' : '') + '">' + esc(r.whose) + '</span>' : '') + '</div></div>' +
    '<div class="row">' + (vi ? '<a class="btn small ghost" href="' + esc(vi.url) + '" target="_blank" rel="noopener">Open on ' + (vi.kind === 'tw' ? 'Twitch' : vi.kind === 'yt' ? 'YouTube' : 'site') + '</a>' : '') +
    (isStaff() && r.link ? linkHtml(r.link, 'Full review (coach)').replace('<a ', '<a class="btn small ghost" ') : '') + (isStaff() ? '<button class="btn small ' + (r.published ? 'ghost' : '') + '" id="togglepublish">' + (r.published ? 'Unshare from players' : 'Share with players') + '</button><button class="btn small ghost" id="editrev">Edit</button>' : '') + (canEdit('reviews') ? '<button class="btn small ghost danger-t" id="delrev">Delete</button>' : !isStaff() && r.owner_id === S.me.id ? '<button class="btn small ghost danger-t" id="delmyvod">Delete my VOD</button>' : '') + '</div></div>' +
    (vodJob ? panel('AI match analysis', '<span class="pill">' + esc(vodJob.status.replace(/_/g, ' ')) + '</span>', '<div class="vod-job-progress"><div class="vod-job-track"><i style="width:' + Math.max(0, Math.min(100, Number(vodJob.progress) || 0)) + '%"></i></div><div class="row small" style="justify-content:space-between"><span>' + esc(String(vodJob.stage || 'Queued').replace(/_/g, ' ')) + '</span><b>' + Math.max(0, Math.min(100, Number(vodJob.progress) || 0)) + '%</b></div>' + (vodJob.source === 'upload' && vodJob.status !== 'completed' && vodJob.status !== 'failed' ? '<button class="btn small ghost" id="refreshvodanalysis">Check analysis status</button>' : '') + (vodJob.status === 'completed' ? '<p class="small muted">Metadata extraction is complete. Please verify the title, date, map, opponent, and final score before sharing this review.</p>' : '') + (vodJob.status === 'awaiting_media' ? '<p class="small muted">The YouTube link is registered, but YouTube share links cannot be analyzed as raw video files. Upload the recording file to extract match details.</p>' : '') + (vodJob.error_message ? '<p class="small" style="color:#ff858f">' + esc(vodJob.error_message) + '</p>' : '') + '</div>') : '') +
    '<div class="review-grid"><div class="vcol"><div class="player">' + (vi && vi.kind === 'file' ? '<video id="vodfile" controls playsinline preload="metadata" src="' + esc(vi.url) + '" style="width:100%;height:100%;max-height:72vh;background:#000"></video>' : canEmbed ? '<iframe id="vplayer" src="' + esc(embedSrc(vi, start)) + '" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>' : '<div class="noembed">' + (vi ? '<a class="btn" href="' + esc(vi.url) + '" target="_blank" rel="noopener">Watch the VOD</a>' : 'No video link on this review, or secure playback is unavailable.') + '</div>') + '</div>' +
      (start ? '<div class="small muted" style="margin-top:6px">Game starts at <button class="linkbtn" data-seek="' + start + '">' + fmtTs(start) + '</button></div>' : '') + '</div>' +
    '<div class="ncol">' +
      scrimStatsPanel(revStats, 'Player stats from this VOD') +
      (r.summary ? panel('Key takeaways', '', '<div class="md takeaways">' + md(String(r.summary).replace(/\s(\d\))\s/g, '\n$1 ')) + '</div>') : '') +
      (individualItems.length || isStaff() ? panel(isStaff() ? 'Individual player feedback' : 'Your individual feedback',
        '<div class="row" style="gap:10px">' + (isStaff() ? '<button class="btn small" id="addindividual">＋ Add player feedback</button>' : '') + '<a class="small" href="#/workon">Work on board →</a></div>',
        (isStaff() ? '<p class="small muted" style="margin:0 0 8px">Write feedback for one player at a time. Only that player and team staff can see their individual notes.</p>' : '<p class="small muted" style="margin:0 0 8px">Your coach’s personal feedback from this scrim. Other players cannot see these notes.</p>') +
        (individualItems.length ? individualItems.map(w => workCard(w, { onSeek: true, coachView: isStaff() })).join('') : '<p class="small muted" style="margin:0">No individual feedback has been added for this scrim yet.</p>')) : '') +
      (teamItems.length || isStaff() ? panel('Team-wide work on', '<div class="row" style="gap:10px">' + (isStaff() ? '<button class="btn small" id="addwork">＋ Add team note</button>' : '') + '<a class="small" href="#/workon">Work on board →</a></div>',
        (isStaff() ? '<p class="small muted" style="margin:0 0 8px">Shared focus areas for the whole team from this VOD' + (r.summary ? ', or press <b>→ Work on</b> next to a takeaway' : '') + '.</p>' : '') +
        (teamItems.length ? teamItems.map(w => workCard(w, { onSeek: true, coachView: isStaff() })).join('') : '<p class="small muted" style="margin:0">No team-wide action items from this VOD yet.</p>')) : '') +
      (r.body ? panel('Notes &amp; tips', '', '<div class="md notes">' + md(r.body) + '</div>') : (!r.summary && !items.length && !revStats.length ? empty('No notes on this review yet.') : '')) +
    '</div></div>';
  // timestamps in the notes become buttons that seek the video
  if (canEmbed) {
    $$('.notes, .takeaways', el).forEach(box => {
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(n => { if (n.parentNode.closest('a,button') || !/\b\d{1,2}:\d{2}(?::\d{2})?\b/.test(n.nodeValue)) return;
        const span = document.createElement('span');
        span.innerHTML = esc(n.nodeValue).replace(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g, (m0, t) => '<button type="button" class="ts" data-seek="' + tsToSec(t) + '">' + t + '</button>');
        n.parentNode.replaceChild(span, n); });
      $$('a', box).forEach(a => { const v2 = videoInfo(a.href); if (v2 && v2.id && v2.id === vi.id) { a.dataset.seek = v2.t || 0; } });
    });
    el.addEventListener('click', e => { const t = e.target.closest('[data-seek]'); if (!t) return; e.preventDefault();
      const fr = $('#vplayer'); fr.src = embedSrc(vi, Number(t.dataset.seek)); ytListen(fr); fr.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
  }
  wireWork(el, items, () => render());
  if (canEmbed) ytListen($('#vplayer'));
  const seekTo = sec => { if (vi && vi.kind === 'file') { const player = $('#vodfile'); if (player) { player.currentTime = Math.max(0, Number(sec) || 0); player.play().catch(() => {}); player.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } return; } if (!canEmbed) { if (vi) window.open(vi.kind === 'yt' ? 'https://www.youtube.com/watch?v=' + vi.id + '&t=' + Math.round(sec) + 's' : vi.url, '_blank', 'noopener'); return; }
    const fr = $('#vplayer'); fr.src = embedSrc(vi, sec); ytListen(fr); fr.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
  el.addEventListener('click', e => { const t = e.target.closest('[data-vodseek]'); if (t) { e.preventDefault(); seekTo(Number(t.dataset.vodseek)); } });
  if (isOurs(r) || isStaff()) reviewRoundsPanel(el, r, vi, seekTo).catch(err => console.warn('rounds', err));
  if (isStaff()) clipsPanel(el, r, seekTo).catch(err => console.warn('clips', err));
  if (isStaff()) vodStatsTools(el, r, vi, vodJob, revStats, seekTo).catch(err => console.warn('vod stats', err));
  vodNotesPanel(el, r, seekTo).catch(err => console.warn('notes', err));
  if ($('#delmyvod')) $('#delmyvod').onclick = async () => {
    if (!confirm('Delete "' + (r.title || 'this VOD') + '" and your notes on it? This can\'t be undone.')) return;
    const { data: path, error } = await sb.rpc('delete_my_vod', { p_id: r.id });
    if (error) { toast(error.message); return; }
    if (path) await sb.storage.from('team-vods').remove([path]).catch(() => null);
    S.cache = {}; toast('VOD deleted'); location.hash = '#/reviews';
  };
  if (S.clipSeek != null) { const t = S.clipSeek; S.clipSeek = null; setTimeout(() => seekTo(t), 400); }
  if (isStaff()) {
    // new Work on item tied to this review (shows on the Work on board right away)
    const addWork = issue => editRow('work_on', { review_id: r.id, issue: issue || '', date: r.date || todayISO(), source: r.title || [r.opponent, r.type].filter(Boolean).join(' · ') || 'VOD review',
      watch: r.vod || '', player: 'Team', priority: 'Medium', status: 'Open', approved: true }, () => { S.cache = {}; render(); });
    if ($('#addwork')) $('#addwork').onclick = () => addWork('');
    if ($('#addindividual')) $('#addindividual').onclick = () => individualWorkModal(r, () => { S.cache = {}; render(); });
    $$('.takeaways li, .takeaways p', el).filter(x => !x.closest('li')).forEach(li => {
      const txt = li.textContent.replace(/\s+/g, ' ').trim(); if (txt.length < 8) return;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'linkbtn tk2w'; b.textContent = '→ Work on'; b.title = 'Add this to the Work on board';
      b.onclick = e => { e.preventDefault(); e.stopPropagation(); addWork(txt.replace(/^\d+[).]\s*/, '')); };
      li.appendChild(document.createTextNode(' ')); li.appendChild(b);
    });
  }
  if ($('#refreshvodanalysis')) $('#refreshvodanalysis').onclick = async () => {
    const btn = $('#refreshvodanalysis'); btn.disabled = true; btn.textContent = 'Checking…';
    try {
      const { data, error } = await sb.functions.invoke('youtube-vod-ingest', { body: { action: 'poll_upload_analysis', review_id: r.id } });
      if (error) throw error;
      if (data?.status === 'completed') toast('AI match details extracted — verify them before sharing');
      else if (data?.status === 'failed') toast(data.error || 'AI analysis failed');
      else toast('Analysis is still processing');
      S.cache = {}; render();
    } catch (err) { btn.disabled = false; btn.textContent = 'Check analysis status'; toast('Could not check analysis: ' + (err.message || 'Unknown error')); }
  };
  if ($('#togglepublish')) $('#togglepublish').onclick = async () => {
    const next = !r.published;
    const btn = $('#togglepublish'); btn.disabled = true;
    try {
      await db.update('reviews', r.id, { published: next });
      S.cache = {}; toast(next ? 'Review shared with your players' : 'Review hidden from players'); render();
    } catch (err) { btn.disabled = false; toast('Could not update sharing: ' + err.message); }
  };
  if ($('#editrev')) $('#editrev').onclick = () => editRow('reviews', r, () => { S.cache = {}; render(); });
  if ($('#delrev')) $('#delrev').onclick = async () => { if (!confirm('Delete the review "' + (r.title || 'VOD review') + '"? Work on items made from it stay on the board.')) return;
    try { await db.remove('reviews', r.id); S.cache = {}; toast('Review deleted'); location.hash = '#/reviews'; } catch (err) { toast('Couldn\'t delete: ' + err.message); } };
}

// Coach workflow: create a private, player-specific action item directly from a scrim review.
async function individualWorkModal(review, refresh) {
  const roster = await teamPlayers();
  const players = (roster.players || []).filter(p => p.user_id && p.ign && p.joined !== false);
  if (!players.length) {
    openModal('<h2>No linked players yet</h2><p class="muted">Add players to the roster and make sure each player has an in-game name (IGN) and an approved Team Hub account. Individual notes are matched to that IGN so only the right player can see them.</p><button class="btn" data-close>Close</button>');
    return;
  }
  const areas = ['Comms', 'Utility', 'Trades', 'Opening duels', 'Executes', 'Retakes', 'Post-plant', 'Defense setups', 'Rotations', 'Economy', 'Positioning', 'Aim / mechanics', 'Mid-round calls'];
  openModal('<div class="eyebrow">PLAYER DEVELOPMENT / SCRIM REVIEW</div><h2>Add individual feedback</h2><p class="small muted">This note is assigned to one player. It will appear in that player’s Work on list; teammates cannot see it.</p>' +
    '<form id="individualwork" class="stack">' +
    '<label class="f"><span>Player</span><select name="player" required>' + players.map(p => '<option value="' + esc(p.ign) + '">' + esc(p.name || p.ign) + (p.name && p.name !== p.ign ? ' · ' + esc(p.ign) : '') + '</option>').join('') + '</select></label>' +
    '<div class="row" style="gap:8px"><label class="f grow"><span>Focus area</span><select name="area"><option value="">Choose an area</option>' + areas.map(a => '<option>' + esc(a) + '</option>').join('') + '</select></label><label class="f" style="width:130px"><span>Priority</span><select name="priority"><option>Medium</option><option>High</option><option>Low</option></select></label></div>' +
    '<label class="f"><span>What did they need to improve? *</span><textarea name="issue" rows="4" required placeholder="Example: Took the first duel without waiting for the flash…"></textarea></label>' +
    '<label class="f"><span>What should they do differently?</span><textarea name="tip" rows="3" placeholder="Example: Hold the angle until the initiator utility lands, then swing together…"></textarea></label>' +
    '<label class="f"><span>Practice drill (optional)</span><textarea name="drill" rows="2" placeholder="A specific drill or habit to practise"></textarea></label>' +
    '<div class="row"><button class="btn" type="submit">Save feedback for player</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form>', m => {
      $('#individualwork', m).onsubmit = async e => {
        e.preventDefault();
        const form = e.target, submit = $('button[type="submit"]', form);
        submit.disabled = true; submit.textContent = 'Saving…';
        try {
          await db.insert('work_on', [{
            team_id: S.me.team_id, review_id: review.id, date: review.date || todayISO(),
            source: review.title || [review.opponent, review.type].filter(Boolean).join(' · ') || 'Scrim review',
            player: form.player.value, area: form.area.value || null, issue: form.issue.value.trim(),
            tip: form.tip.value.trim() || null, drill: form.drill.value.trim() || null,
            priority: form.priority.value, status: 'Open', approved: true, watch: review.vod || null
          }]);
          closeModal(); S.cache = {}; toast('Private feedback saved for ' + form.player.value); if (refresh) refresh();
        } catch (err) {
          submit.disabled = false; submit.textContent = 'Save feedback for player';
          toast('Could not save feedback: ' + (err.message || 'Unknown error'));
        }
      };
    });
}

// ---- Work on: mistakes from VODs and how to avoid them
PAGES.workon = async function (el) {
  const me = S.me, coach = isStaff();
  const [allItems] = await Promise.all([cached('work_on'), loadTrackCtx()]);
  const items = allItems.filter(w => coach ? w.approved : true);
  const who = location.hash.split('/')[2] || (coach ? 'all' : 'me');
  const showFixed = location.hash.split('/')[3] === 'fixed';
  const players = Array.from(new Set(items.filter(w => !isTeamWide(w)).map(w => String(w.player).trim()))).sort();
  let list = who === 'me' ? items.filter(w => isMine(w) || isTeamWide(w)) : who === 'team' ? items.filter(isTeamWide) : who === 'all' ? items : items.filter(w => normName(w.player) === normName(decodeURIComponent(who)));
  const open = list.filter(w => w.status !== 'Fixed'), fixed = list.filter(w => w.status === 'Fixed');
  const order = { High: 0, Medium: 1, Low: 2 };
  open.sort((a, b) => (order[a.priority] ?? 1) - (order[b.priority] ?? 1) || String(b.date || '').localeCompare(String(a.date || '')));
  const tab = (k, l) => '<a href="#/workon/' + encodeURIComponent(k) + '" class="' + (who === k ? 'active' : '') + '">' + esc(l) + '</a>';
  el.innerHTML = '<div class="page-h"><div><h1>Work on</h1><p class="muted">Mistakes from our VODs and how to avoid them next time. ' + (coach ? 'Players see the items you approve (Coach panel → Work on).' : 'Mark yours as you work on them.') + '</p></div>' +
    (coach ? '<a class="btn small" href="#/coach/work">Review suggestions</a>' : '') + '</div>' +
    workSummary(list, coach && who === 'all') +
    '<div class="tabs">' + (coach ? '' : tab('me', 'Mine')) + tab('all', 'Everything') + tab('team', 'Whole team') + players.map(p => tab(p, p)).join('') + '</div>' +
    (open.length ? '<div class="wgrid">' + open.map(w => workCard(w, { coachView: coach })).join('') + '</div>' : empty(list.length ? 'Everything here is fixed. 💪' : (coach ? 'Nothing approved yet. Approve suggestions from the VOD reviews in Coach panel → Work on.' : 'Nothing to work on right now. Your coach adds items from VOD reviews.'))) +
    (fixed.length ? '<details class="item" style="margin-top:16px"' + (showFixed ? ' open' : '') + '><summary><span class="t">Fixed (' + fixed.length + ')</span></summary><div class="body"><div class="wgrid">' + fixed.map(w => workCard(w, { coachView: coach })).join('') + '</div></div></details>' : '');
  wireWork(el, items, () => render());
};

// Coach: approve what each player sees
async function coachWork(box) {
  const [items] = await Promise.all([db.list('work_on', { order: 'date' }), loadTrackCtx()]);
  const pending = items.filter(w => !w.approved), live = items.filter(w => w.approved && w.status !== 'Fixed');
  const byPlayer = groupBy(pending, 'player');
  box.innerHTML = '<div class="row spread" style="margin-bottom:10px"><p class="muted small" style="margin:0;max-width:720px">Mistakes found in VOD reviews land here first. <b>Approve</b> the ones you want each player to work on (you can edit the wording), and <b>dismiss</b> the rest. Players only ever see approved items, on their Home page and in Work on.</p>' +
    '<button class="btn small" id="addw">Add an item</button></div>' +
    '<h2>Waiting for approval <span class="pill purple">' + pending.length + '</span></h2>' +
    (pending.length ? byPlayer.map(([p, list]) => '<h3 style="margin-top:14px">' + esc(isTeamWide({ player: p === 'Other' ? '' : p }) ? 'Whole team' : p) + ' <span class="muted small">' + list.length + '</span>' +
      (list.length > 1 ? ' <button class="btn small ghost" data-approveall="' + esc(p) + '">Approve all ' + list.length + '</button>' : '') + '</h3><div class="wgrid">' + list.map(w => workCard(w, { coachView: true })).join('') + '</div>').join('')
      : empty('Nothing waiting. New suggestions arrive when you import the Work On tab from your sheet (Content & import).')) +
    '<h2 style="margin-top:24px">Live for players <span class="pill green">' + live.length + '</span></h2>' +
    (live.length ? '<div class="wgrid">' + live.map(w => workCard(w, { coachView: true })).join('') + '</div>' : '<p class="muted small">None yet.</p>');
  wireWork(box, items, () => COACH.work(box));
  $$('[data-approveall]', box).forEach(b => b.onclick = async () => { const p = b.dataset.approveall;
    for (const w of pending.filter(x => (x.player || 'Other') === p)) await db.update('work_on', w.id, { approved: true });
    S.cache = {}; toast('Approved'); COACH.work(box); });
  $('#addw').onclick = () => editRow('work_on', { approved: true, status: 'Open', priority: 'Medium', date: todayISO() }, () => { S.cache = {}; COACH.work(box); });
};

// ---- Patch notes
PAGES.patches = async function (el) {
  const rows = await cached('patch_notes');
  el.innerHTML = '<div class="page-h"><h1>Patch notes</h1>' + addButton('patch_notes', 'Add a change', { date: todayISO() }) + '</div>' + (rows.length ? '' : '<p class="muted">No patch notes yet.</p>');
  groupBy(rows, 'patch').forEach(([p, list]) => {
    el.insertAdjacentHTML('beforeend', '<div class="card" style="margin-bottom:12px"><h2>Patch ' + esc(p) + ' <span class="muted small">' + fmtDate(list[0].date) + '</span></h2>' +
      list.map(r => '<div style="margin:8px 0"><span class="pill ' + ({ Buff: 'green', Nerf: 'red', New: 'purple', Mixed: 'yellow' }[r.effect] || '') + '">' + esc(r.effect || r.category || '') + '</span> <b>' + esc(r.item || '') + '</b> — ' + esc(r.changed || '') +
        (r.coach_notes ? '<div class="small muted">Coach: ' + esc(r.coach_notes) + '</div>' : '') + rowActions('patch_notes', r, { cls: 'inline' }) + '</div>').join('') + '</div>');
  });
};

// ---- Account
PAGES.account = async function (el) {
  const me = S.me;
  el.innerHTML = '<div class="page-h"><h1>Account</h1></div><div class="card stack" style="max-width:520px"><div><b>' + esc(nameOf(me)) + '</b></div>' +
    '<div class="small">In-game name: <b>' + esc(me.ign || '—') + '</b> · Role: <b>' + esc(me.role || '—') + '</b>' + (me.is_igl ? ' · IGL' : '') + '</div>' +
    '<div class="small">Team: <b>' + esc(teamName()) + '</b>' + (me.is_coach ? ' · Coach' : '') + '</div>' +
    '<p class="muted small">The coach manages your name, role and what you can see.</p>' +
    '<form id="pw" class="stack"><label class="f"><span>New password</span><input name="p" type="password" minlength="6" required></label><button class="btn ghost">Change password</button></form>' +
    '<div class="row"><button class="btn danger" id="so">Sign out</button><button class="btn ghost" id="lt">Leave ' + esc(teamName()) + '</button></div></div>' +
    '<div class="card" style="max-width:520px;margin-top:14px"><h2>Riot account</h2><div id="riotbox"><p class="muted small">Loading…</p></div></div>' +
    '<div class="card" style="max-width:520px;margin-top:14px"><h2>Rank</h2><div id="rkbox"></div></div>' +
    '<div class="card" style="max-width:520px;margin-top:14px"><b>Install the app</b><p class="small muted">Phone: open this site in Safari (iPhone) or Chrome (Android) → Share / menu → <b>Add to Home Screen</b>. Computer: in Chrome or Edge click the install icon at the right end of the address bar.</p></div>';
  rankForm($('#rkbox'), () => PAGES.account(el));
  riotPanel($('#riotbox'));
  $('#so').onclick = () => sb.auth.signOut();
  $('#lt').onclick = async () => {
    if (!confirm('Leave ' + teamName() + '? You\'ll lose access to its data until a coach lets you back in.')) return;
    const { error } = await sb.rpc('leave_team'); if (error) { toast(error.message); return; }
    location.hash = '#/home'; start();
  };
  $('#pw').onsubmit = async e => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: e.target.p.value }); toast(error ? error.message : 'Password changed'); e.target.reset(); };
};

// ------------------------------------------------------------ coach panel
PAGES.coach = async function (el) {
  if (!isStaff()) { el.innerHTML = '<p>Coaches only.</p>'; return; }
  const head = S.me.is_coach;
  const tabs = head ? [['members', 'Members'], ['work', 'Work on'], ['team', 'Team & invites'], ['publicpage', 'Public page & maps'], ['checkins', 'Check-ins'], ['announce', 'Announcements'], ['names', 'Player names'], ['data', 'Content & import']]
    : [['work', 'Work on'], ['checkins', 'Check-ins'], ['names', 'Player names'], ['data', 'Content & import']];
  let sub = location.hash.split('/')[2] || tabs[0][0];
  if (!tabs.some(t => t[0] === sub)) sub = tabs[0][0];
  el.innerHTML = '<div class="page-h"><div><h1>' + (head ? 'Coach panel' : 'Staff panel') + '</h1>' + (head ? '' : '<p class="muted">You\'re ' + esc(S.me.staff_role === 'Analyst' ? 'an analyst' : 'an assistant coach') + ': you can add VOD reviews, work-on items, stats and plays. Members, the roster, invites and map picks are managed by the head coach.</p>') + '</div></div><div class="tabs">' + tabs.map(t => '<button data-t="' + t[0] + '" class="' + (t[0] === sub ? 'active' : '') + '">' + t[1] + '</button>').join('') + '</div><div id="cp"></div>';
  $$('.tabs button', el).forEach(b => b.onclick = () => { location.hash = '#/coach/' + b.dataset.t; });
  await (COACH[sub] || COACH[tabs[0][0]])($('#cp'));
};

const COACH = {};
COACH.work = coachWork;

COACH.members = async function (box) {
  const [{ data: members }, { data: rosterData }] = await Promise.all([
    sb.from('profiles').select('*').order('created_at', { ascending: true }),
    sb.from('roster').select('*').order('name')
  ]);
  const list = members || [];
  const roster = rosterData || [];
  const slotOf = id => roster.find(r => r.claimed_by === id);
  const pending = list.filter(m => !m.approved);
  box.innerHTML = '<h2>Roster slots</h2><p class="muted small">Add a slot for each player (and trialist) with their <b>Discord username</b>. When they sign in with that Discord account the slot is linked to them automatically. If the Discord name doesn\'t match, they can still claim it and you confirm it below.</p>' +
    rosterTable(roster, list) +
    '<h2 style="margin-top:24px">Accounts</h2><p class="muted small">Everyone who has signed in. Set in-game name (must match your stats sheet), role, and what they can see.</p>' +
    (pending.length ? '<div class="warnbox">' + pending.length + ' waiting for approval</div>' : '') +
    list.map(m => memberCard(m, slotOf(m.id))).join('') +
    '<div class="card" style="margin-top:14px"><b>Set what everyone sees</b><p class="small muted">Applies to every player (not you). You can still change single players above.</p>' +
    '<div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr))">' + Object.keys(SECTIONS).map(k => '<label class="row small"><input type="checkbox" data-all="' + k + '" checked> ' + esc(SECTIONS[k]) + '</label>').join('') + '</div>' +
    '<button class="btn ghost" id="applyall" style="margin-top:10px">Apply to all players</button></div>';
  $$('form.member', box).forEach(f => f.onsubmit = async e => {
    e.preventDefault();
    const id = f.dataset.id;
    const vis = {}; Object.keys(SECTIONS).forEach(k => vis[k] = !!f.querySelector('[data-vis="' + k + '"]').checked);
    const patch = { ign: f.ign.value || null, role: f.role.value, is_igl: f.is_igl.checked, is_trial: f.is_trial.checked, approved: f.approved.checked, visibility: vis };
    if (f.coach_type && f.coach_type.value) { patch.staff_role = f.coach_type.value; patch.is_coach = FULL_COACH.includes(f.coach_type.value); }
    const { error } = await sb.from('profiles').update(patch).eq('id', id);
    toast(error ? 'Error: ' + error.message : 'Saved'); S.cache = {};
    if (!error && id === S.me.id) await loadMe();
  });
  $$('[data-approve]', box).forEach(b => b.onclick = async e => {
    e.preventDefault(); e.stopPropagation();
    const { error } = await sb.from('profiles').update({ approved: true }).eq('id', b.dataset.approve);
    if (!error) await sb.from('roster').update({ claim_status: 'approved' }).eq('claimed_by', b.dataset.approve);
    toast(error ? error.message : 'Approved'); COACH.members(box);
  });
  wireRoster(box, roster, () => COACH.members(box));
  $$('[data-remove]', box).forEach(b => b.onclick = async () => {
    if (!confirm('Remove this person from the team? They lose access to the team (they can join again with the code if you approve them).')) return;
    const { error } = await sb.rpc('remove_member', { uid: b.dataset.remove });
    toast(error ? error.message : 'Removed'); COACH.members(box);
  });
  if (!box.isConnected) return; // page was re-rendered while loading
  $('#applyall', box).onclick = async () => {
    const vis = {}; $$('[data-all]', box).forEach(c => vis[c.dataset.all] = c.checked);
    const { error } = await sb.from('profiles').update({ visibility: vis }).eq('is_coach', false);
    toast(error ? error.message : 'Updated everyone'); COACH.members(box);
  };
};
function memberCard(m, slot) {
  const me = m.id === S.me.id;
  const vis = m.visibility || {};
  return '<details class="item"' + (!m.approved ? ' open' : '') + '><summary><div class="row spread"><div><span class="t">' + esc(nameOf(m)) + '</span> ' +
    (m.is_coach ? '<span class="pill red">' + esc(staffLabel(m)) + '</span> ' : '') + (!m.is_coach && m.staff_role ? '<span class="pill purple">' + esc(m.staff_role) + '</span> ' : '') + (!m.approved ? '<span class="pill yellow">Waiting</span> ' : '') + (m.is_trial ? '<span class="pill yellow">Trial</span> ' : '') +
    '<span class="muted small">' + esc([m.discord ? '@' + m.discord : '', m.ign || 'no IGN', m.role || '', m.is_igl ? 'IGL' : ''].filter(Boolean).join(' · ')) + '</span>' +
    (m.staff_role ? '' : slot ? ' <span class="pill ' + (slot.claim_status === 'approved' ? 'green' : 'yellow') + '">' + (slot.claim_status === 'approved' ? 'Linked to ' : 'Claims ') + esc(slot.name) + '</span>' : (m.is_coach ? '' : ' <span class="pill">No roster slot</span>')) + '</div>' +
    (!m.approved ? '<button class="btn small" data-approve="' + m.id + '">' + (slot ? 'Confirm' : 'Approve') + '</button>' : '') + '</div></summary>' +
    '<div class="body"><form class="member" data-id="' + m.id + '"><div class="muted small" style="margin-bottom:8px">' + esc(m.discord ? 'Discord @' + m.discord : '') + ' · joined ' + fmtDate(m.created_at) + '</div>' +
    '<div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(200px,1fr))">' +
        '<label class="f"><span>In-game name (matches stats)</span><input name="ign" value="' + esc(m.ign || '') + '"></label>' +
    '<label class="f"><span>Role</span><select name="role">' + ROLES.map(r => '<option' + (r === m.role ? ' selected' : '') + '>' + r + '</option>').join('') + '</select></label></div>' +
    '<div class="row" style="margin-bottom:10px">' +
    '<label class="row small"><input type="checkbox" name="approved"' + (m.approved ? ' checked' : '') + (me ? ' disabled' : '') + '> Approved</label>' +
    '<label class="row small"><input type="checkbox" name="is_igl"' + (m.is_igl ? ' checked' : '') + '> IGL</label>' +
    '<label class="row small"><input type="checkbox" name="is_trial"' + (m.is_trial ? ' checked' : '') + '> Trial player</label>' +
    '</div>' +
    ((m.is_coach || m.staff_role) && !me && !(S.team && S.team.owner_id === m.id) ? '<label class="f" style="max-width:320px"><span>Coach type</span><select name="coach_type">' + COACH_TYPES.map(r => '<option' + (r === staffLabel(m) ? ' selected' : '') + '>' + r + '</option>').join('') + '</select>' +
      '<span class="small muted">Head coach, Team owner and Manager can run the team. Assistant coach and Analyst add reviews, stats and plays.</span></label>' : '') +
    '<div class="lbl small muted" style="margin-bottom:6px">CAN SEE</div><div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:4px">' +
    Object.keys(SECTIONS).map(k => '<label class="row small"><input type="checkbox" data-vis="' + k + '"' + (vis[k] !== false ? ' checked' : '') + (m.is_coach ? ' disabled' : '') + '> ' + esc(SECTIONS[k]) + '</label>').join('') + '</div>' +
    '<div class="row" style="margin-top:12px"><button class="btn small">Save</button>' + (me ? '' : '<button type="button" class="btn small danger" data-remove="' + m.id + '">Kick from team</button>') + '</div></form></div></details>';
}

function rosterTable(roster, members) {
  const byId = new Map(members.map(m => [m.id, m]));
  // accounts on the team with no roster slot yet, staff included (an owner or coach who also plays)
  const free = members.filter(m => m.team_id === S.me.team_id && m.approved && !roster.some(r => r.claimed_by === m.id));
  const row = r => {
    const who = r.claimed_by ? byId.get(r.claimed_by) : null;
    const status = !r.claimed_by ? '<span class="pill">Open</span>' : r.claim_status === 'approved' ? '<span class="pill green">Linked</span>' : '<span class="pill yellow">Waiting for you</span>';
    return '<tr data-rid="' + (r.id || '') + '">' +
      '<td><input data-f="ign" value="' + esc(r.ign || '') + '" placeholder="In-game name"></td>' +
      '<td><input data-f="discord" value="' + esc(r.discord || '') + '" placeholder="discord username"></td>' +
      '<td><select data-f="role">' + ROLES.map(x => '<option' + (x === (r.role || 'Flex') ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></td>' +
      '<td style="text-align:center"><input type="checkbox" data-f="is_igl"' + (r.is_igl ? ' checked' : '') + '></td>' +
      '<td style="text-align:center"><input type="checkbox" data-f="is_trial"' + (r.is_trial ? ' checked' : '') + '></td>' +
      '<td><select data-f="status" style="min-width:96px">' + ['Active', 'Bench'].concat(r.status === 'Coach' ? ['Coach'] : []).map(x => '<option' + (x === (r.status || 'Active') ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></td>' +
      '<td>' + (r.id ? status + (who ? '<div class="small muted">' + esc(nameOf(who)) + '</div>' : '') : '') + '</td>' +
      '<td style="white-space:nowrap">' + (r.id && !r.claimed_by && free.length ? '<select data-rlink style="max-width:150px;margin-right:6px"><option value="">Link account…</option>' + free.map(m => '<option value="' + esc(m.id) + '">' + esc(nameOf(m)) + (m.is_coach || m.staff_role ? ' (' + esc(m.staff_role || 'Coach') + ')' : '') + '</option>').join('') + '</select>' : '') +
        (r.id ? '<button class="btn small ghost" data-rsave>Save</button> ' + (r.claimed_by ? '<button class="btn small ghost" data-rriot title="Link this player\'s Riot account">Riot ID</button> <button class="btn small ghost" data-runlink>Unlink</button> <button class="btn small danger" data-rkick>Kick</button>' : '<button class="btn small danger" data-rdel title="Delete slot">×</button>') : '<button class="btn small" data-rsave>Add</button>') + '</td></tr>';
  };
  return '<div class="tablewrap"><table><thead><tr><th>In-game name</th><th>Discord username</th><th>Role</th><th>IGL</th><th>Trial</th><th>Roster</th><th>Status</th><th></th></tr></thead><tbody>' +
    roster.map(row).join('') + row({}) + '</tbody></table></div>';
}
function wireRoster(box, roster, refresh) {
  const read = tr => {
    const v = {}; $$('[data-f]', tr).forEach(i => v[i.dataset.f] = i.type === 'checkbox' ? i.checked : (i.value.trim() || null));
    if (v.discord) v.discord = v.discord.replace(/^@/, '').replace(/#0+$/, '');
    return v;
  };
  $$('[data-rsave]', box).forEach(b => b.onclick = async () => {
    const tr = b.closest('tr'); const v = read(tr); const id = Number(tr.dataset.rid);
    v.name = v.ign || v.discord; if (!v.name) { toast('Add an in-game name or Discord username'); return; }
    const res = id ? await sb.from('roster').update(v).eq('id', id) : await sb.from('roster').insert([v]);
    if (!res.error && id) { const r = roster.find(x => x.id === id); if (r && r.claimed_by) await sb.from('profiles').update({ ign: v.ign, role: v.role, is_igl: v.is_igl, is_trial: v.is_trial }).eq('id', r.claimed_by); }
    toast(res.error ? res.error.message : 'Saved'); S.cache = {}; refresh();
  });
  $$('[data-rlink]', box).forEach(s => s.onchange = async () => {
    if (!s.value) return;
    const id = Number(s.closest('tr').dataset.rid);
    const { error } = await sb.rpc('link_roster_slot', { p_rid: id, p_user: s.value });
    toast(error ? error.message : 'Linked. They now show as a player and keep any staff role.'); S.cache = {}; refresh();
  });
  $$('[data-rriot]', box).forEach(b => b.onclick = async () => {
    const r = roster.find(x => x.id === Number(b.closest('tr').dataset.rid)); if (!r || !r.claimed_by) return;
    const rid = (prompt('Riot ID for ' + (r.ign || r.name) + ' (Name#TAG):', '') || '').trim(); if (!rid) return;
    b.disabled = true; b.textContent = 'Linking…';
    try { const res = await riotCall({ action: 'link_for', user_id: r.claimed_by, riot_id: rid }); toast('Riot account linked' + (res.new_games ? ' · ' + res.new_games + ' games pulled' : '')); S.cache = {}; refresh(); }
    catch (e) { toast(e.message); b.disabled = false; b.textContent = 'Riot ID'; }
  });
  $$('[data-runlink]', box).forEach(b => b.onclick = async () => {
    const id = Number(b.closest('tr').dataset.rid); const r = roster.find(x => x.id === id);
    if (!confirm('Unlink this slot from its account? That account loses access until it claims a slot again.')) return;
    await sb.from('roster').update({ claimed_by: null, claim_status: null }).eq('id', id);
    if (r && r.claimed_by) await sb.from('profiles').update({ approved: false }).eq('id', r.claimed_by).eq('is_coach', false);
    toast('Unlinked'); refresh();
  });
  $$('[data-rkick]', box).forEach(b => b.onclick = () => { const r = roster.find(x => x.id === Number(b.closest('tr').dataset.rid));
    kickPlayer({ name: nameOf(r), rid: r.id, user_id: r.claimed_by }, refresh); });
  $$('[data-rdel]', box).forEach(b => b.onclick = async () => {
    if (!confirm('Delete this roster slot?')) return;
    await sb.from('roster').delete().eq('id', Number(b.closest('tr').dataset.rid)); toast('Deleted'); refresh();
  });
}

COACH.team = async function (box) {
  const t = S.team || {};
  const link = location.origin + location.pathname + '#/join/' + (t.join_code || '');
  box.innerHTML = '<div class="card stack" style="max-width:620px"><h2>Invite players</h2>' +
    '<p class="small muted">Send players this link or the code. After they sign in with Discord they land on your team and pick their roster slot. If you put their Discord username on a roster slot (Members tab) they\'re let in automatically; otherwise you approve them.</p>' +
    '<p class="small muted"><b>Coaches and staff</b> use the same link and pick what they are under "Joining as" (Head coach, Team owner, Manager, Assistant coach or Analyst). You approve them in the Members tab.</p>' +
    '<div class="row"><div class="kpi"><div class="v" style="letter-spacing:3px">' + esc(t.join_code || '—') + '</div><div class="l">Team code</div></div></div>' +
    '<div class="row"><input id="jl" value="' + esc(link) + '" readonly><button class="btn small" id="cp1">Copy link</button></div>' +
    '<div><button class="btn ghost small" id="nc">Make a new code</button> <span class="small muted">Old code and link stop working.</span></div></div>' +
    '<div class="card stack" style="max-width:620px;margin-top:14px"><h2>Team details</h2><form id="tf" class="stack">' +
    '<label class="f"><span>Team name</span><input name="name" value="' + esc(t.name || '') + '" required minlength="2" maxlength="40"></label>' +
    '<label class="f"><span>Tag</span><input name="tag" value="' + esc(t.tag || '') + '" maxlength="6" style="max-width:120px;text-transform:uppercase"></label>' +
    '<button class="btn">Save</button></form><p class="small muted">Only your team can see your team\'s data. Other teams using the app can\'t see it. The app owner can open any team to run and support the app.</p></div>' +
    ((t.owner_id === S.me.id || S.me.is_admin || (S.me.is_coach && (!S.me.staff_role || S.me.staff_role === 'Head coach' || S.me.staff_role === 'Team owner'))) ? '<div class="card stack" style="max-width:620px;margin-top:14px;border-color:rgba(255,70,85,.45)"><h2>Delete team</h2>' +
      '<p class="small muted">If the team has broken up, you can delete it. This removes the team and <b>all of its data</b> (roster, stats, VOD reviews, check-ins, strats, schedule). Everyone on it goes back to the join screen and can join or start another team. This can\'t be undone.</p>' +
      '<div><button class="btn danger" id="tdel">Delete this team</button></div></div>' : '');
  $('#cp1').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Link copied'); } catch (e) { $('#jl').select(); toast('Press Ctrl+C to copy'); } };
  $('#nc').onclick = async () => {
    if (!confirm('Make a new code? Anyone with the old code or link won\'t be able to join with it.')) return;
    const { error } = await sb.rpc('new_join_code'); if (error) { toast(error.message); return; }
    await loadMe(); COACH.team(box);
  };
  $('#tf').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.from('teams').update({ name: e.target.name.value.trim(), tag: e.target.tag.value.trim().toUpperCase() || null }).eq('id', t.id);
    toast(error ? error.message : 'Saved'); if (!error) { await loadMe(); render(); }
  };
  if ($('#tdel', box)) $('#tdel', box).onclick = async () => {
    const typed = prompt('Delete "' + t.name + '" and ALL its data? Everyone on the team is removed from it. This can\'t be undone.\n\nType the team name to confirm:');
    if (typed == null) return;
    if (typed.trim() !== t.name) { toast('Name didn\'t match. Nothing was deleted.'); return; }
    const { error } = await sb.rpc('delete_my_team', { p_name: typed.trim() });
    if (error) { toast(error.message); return; }
    toast('Team deleted'); S.cache = {}; location.hash = '#/home'; start();
  };
};

PAGES.owner = async function (el) {
  if (!S.me.is_admin) { el.innerHTML = '<p>Owner only.</p>'; return; }
  const { data, error } = await sb.rpc('admin_teams');
  if (error) { el.innerHTML = '<div class="card error">' + esc(error.message) + '</div>'; return; }
  const teams = data || [];
  el.innerHTML = '<div class="page-h"><h1>All teams</h1></div><p class="muted small">Every team registered on the app. Open one to see it exactly as its coach does (you count as a coach there). You\'re currently in <b>' + esc(teamName()) + '</b>.</p>' +
    '<div class="kpis">' + kpi(teams.length, 'Teams') + kpi(teams.reduce((s, t) => s + Number(t.members || 0), 0), 'Members') + kpi(teams.reduce((s, t) => s + Number(t.checkins_7d || 0), 0), 'Check-ins (7 days)') + '</div>' +
    (teams.length ? '<div class="tablewrap" style="margin-top:14px"><table><thead><tr><th>Team</th><th>Created by</th><th class="num">Coaches</th><th class="num">Members</th><th class="num">Waiting</th><th class="num">Check-ins 7d</th><th>Last check-in</th><th>Created</th><th></th></tr></thead><tbody>' +
      teams.map(t => '<tr' + (S.team && t.id === S.team.id ? ' style="background:rgba(255,70,85,.08)"' : '') + '><td><b>' + esc(t.name) + '</b>' + (t.tag ? ' <span class="pill">' + esc(t.tag) + '</span>' : '') + '<div class="small muted">code ' + esc(t.join_code) + '</div></td><td>' + esc(t.owner || '—') + '</td>' +
        '<td class="num">' + t.coaches + '</td><td class="num">' + t.members + '</td><td class="num">' + t.waiting + '</td><td class="num">' + t.checkins_7d + '</td><td>' + (t.last_checkin ? fmtDate(t.last_checkin) : '—') + '</td><td>' + fmtDate(t.created_at) + '</td>' +
        '<td style="white-space:nowrap">' + (S.team && t.id === S.team.id ? '<span class="pill green">Open now</span>' : '<button class="btn small" data-open="' + t.id + '">Open</button>') + ' <button class="btn small danger" data-tdel="' + t.id + '">Delete</button></td></tr>').join('') +
      '</tbody></table></div>' : '<p class="muted">No teams yet.</p>') +
    '<p class="small muted" style="margin-top:14px">To make a team of your own, open your team and use it as normal. Deleting a team removes all of its data and sends its members back to the join screen.</p>';
  $$('[data-open]', el).forEach(b => b.onclick = async () => {
    const { error: e2 } = await sb.rpc('admin_open_team', { tid: Number(b.dataset.open) });
    if (e2) { toast(e2.message); return; }
    location.hash = '#/home'; start();
  });
  $$('[data-tdel]', el).forEach(b => b.onclick = async () => {
    const t = teams.find(x => x.id === Number(b.dataset.tdel));
    const typed = prompt('This deletes "' + t.name + '" and ALL its data (stats, reviews, check-ins…). It can\'t be undone.\n\nType the team name to confirm:');
    if (typed == null) return;
    if (typed.trim() !== t.name) { toast('Name didn\'t match — nothing deleted'); return; }
    const { error: e3 } = await sb.rpc('admin_delete_team', { tid: t.id });
    toast(e3 ? e3.message : 'Team deleted'); await loadMe(); if (!S.me.team_id) { start(); return; } PAGES.owner(el);
  });
};

COACH.checkins = async function (box) {
  const [{ data: members }, rows] = await Promise.all([
    sb.from('profiles').select('*').eq('approved', true).order('display_name'),
    db.list('checkins', { order: 'day', asc: false, gte: { day: addDays(todayISO(), -30) } })
  ]);
  const days = []; for (let i = 6; i >= 0; i--) days.push(addDays(todayISO(), -i));
  const byKey = new Map(rows.map(r => [r.user_id + '|' + String(r.day).slice(0, 10), r]));
  const players = (members || []).filter(m => (!m.is_coach && !m.staff_role) || rows.some(r => r.user_id === m.id));
  const name = id => { const m = (members || []).find(x => x.id === id); return m ? nameOf(m) : 'Unknown'; };
  box.innerHTML = '<div class="row spread"><h2>Last 7 days</h2><button class="btn ghost small" id="csv">Download CSV (for the sheet)</button></div>' +
    '<div class="card" style="overflow-x:auto"><div class="daygrid"><div></div>' + days.map(d => '<div class="muted small" style="text-align:center">' + new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short' }) + '</div>').join('') +
    players.map(m => '<div>' + esc(nameOf(m)) + (m.is_trial ? ' <span class="pill yellow">Trial</span>' : '') + '</div>' + days.map(d => { const r = byKey.get(m.id + '|' + d); return '<div class="c ' + (r ? (r.role_drills === 'Done' && r.warmup === 'Done' ? 'y' : 'p') : '') + '">' + (r ? (r.minutes ? r.minutes + 'm' : '✓') : '–') + '</div>'; }).join('')).join('') +
    '</div><p class="small muted">Green = warm-up and role drills done · amber = partial · – = no check-in.</p></div>' +
    '<h2 style="margin-top:20px">Latest takeaways</h2>' +
    (rows.length ? '<div class="tablewrap"><table><thead><tr><th>Date</th><th>Player</th><th>Warm-up</th><th>Role drills</th><th class="num">Min</th><th class="num">Games</th><th class="num">Focus</th><th>Worked on</th><th>Takeaway</th></tr></thead><tbody>' +
      rows.slice(0, 60).map(r => '<tr><td>' + fmtDate(r.day) + '</td><td>' + esc(name(r.user_id)) + '</td><td>' + statusPill(r.warmup) + '</td><td>' + statusPill(r.role_drills) + '</td><td class="num">' + esc(r.minutes == null ? '' : r.minutes) + '</td><td class="num">' + esc(r.games == null ? '' : r.games) + '</td><td class="num">' + esc(r.rating || '') + '</td><td>' + esc(r.worked_on || '') + '</td><td>' + esc(r.takeaway || '') + '</td></tr>').join('') +
      '</tbody></table></div>' : '<p class="muted">No check-ins in the last 30 days.</p>');
  $('#csv').onclick = async () => {
    const all = await db.list('checkins', { order: 'day', asc: true, limit: 5000 });
    const head = ['Date', 'Player', 'Warm-up', 'Role drills', 'Minutes', 'Games played', 'What I worked on', 'One takeaway', 'Focus (1-5)'];
    const lines = [head].concat(all.map(r => [String(r.day).slice(0, 10), name(r.user_id), r.warmup || '', r.role_drills || '', r.minutes == null ? '' : r.minutes, r.games == null ? '' : r.games, r.worked_on || '', r.takeaway || '', r.rating || '']));
    download('check-ins.csv', lines.map(l => l.map(csvCell).join(',')).join('\n'));
  };
};
function csvCell(v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function download(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}

async function discordPost(id) { return discordCall({ action: 'post', id: id }); }
async function discordCall(body) {
  const { data, error } = await sb.functions.invoke('discord-announce', { body: body });
  if (error) { let msg = error.message; try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep */ } throw new Error(msg); }
  if (data && data.error) throw new Error(data.error);
}
async function discordPanel(box, after) {
  const { data: st } = await sb.rpc('discord_status');
  const s = st || { connected: false };
  const mentionSel = '<select id="dcm">' + [['', 'No ping'], ['@here', '@here'], ['@everyone', '@everyone']].map(([v, l]) => '<option value="' + v + '"' + ((s.mention || '') === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>';
  box.innerHTML = s.connected
    ? '<div class="row spread"><div><b>Discord connected</b> <span class="pill green">On</span><div class="small muted">Webhook link ending …' + esc(s.hint || '') + '. Announcements and reminders post to that channel.</div></div>' +
      '<div class="row" style="gap:6px"><label class="small row" style="gap:6px">Ping ' + mentionSel + '</label><button class="btn small ghost" id="dctest">Send test</button><button class="btn small ghost" id="dcchange">Change channel</button><button class="btn small ghost danger-t" id="dcoff">Disconnect</button></div></div><div id="dcform"></div>'
    : '<b>Post announcements to Discord</b><p class="small muted" style="margin:4px 0 10px">In Discord: <b>Server Settings → Integrations → Webhooks → New Webhook</b>, pick the channel (e.g. #announcements), then <b>Copy Webhook URL</b> and paste it here. The link is stored so only the server can read it. Players never see it.</p><div id="dcform"></div>';
  const form = () => {
    $('#dcform', box).innerHTML = '<form id="dcf" class="row" style="gap:6px;margin-top:8px"><input name="url" class="grow" placeholder="https://discord.com/api/webhooks/…" autocomplete="off" required>' + (s.connected ? '' : '<label class="small row" style="gap:6px">Ping ' + mentionSel.replace('id="dcm"', 'name="m"') + '</label>') + '<button class="btn small">Connect</button></form>';
    $('#dcf', box).onsubmit = async e => { e.preventDefault(); const f = e.target;
      const { error } = await sb.rpc('set_discord_webhook', { p_url: f.url.value.trim(), p_mention: f.m ? f.m.value : (s.mention || '') });
      if (error) { toast(error.message); return; }
      try { await discordCall({ action: 'test' }); toast('Connected. A test message was sent to Discord'); } catch (err) { toast('Saved, but the test failed: ' + err.message); }
      discordPanel(box, after); if (after) after(); };
  };
  if (!s.connected) { form(); return; }
  $('#dcchange', box).onclick = form;
  $('#dcm', box).onchange = async e => { const { error } = await sb.rpc('set_discord_mention', { p_mention: e.target.value }); toast(error ? error.message : 'Saved'); };
  $('#dctest', box).onclick = async () => { try { await discordCall({ action: 'test' }); toast('Test sent. Check your Discord channel'); } catch (err) { toast(err.message); } };
  $('#dcoff', box).onclick = async () => { if (!confirm('Stop posting announcements to Discord?')) return; const { error } = await sb.rpc('set_discord_webhook', { p_url: '', p_mention: '' }); toast(error ? error.message : 'Disconnected'); discordPanel(box, after); if (after) after(); };
}
COACH.announce = async function (box) {
  const [rows, dst] = await Promise.all([db.list('announcements'), sb.rpc('discord_status').then(r => r.data || {}, () => ({}))]);
  const dOn = !!dst.connected;
  box.innerHTML = '<div class="card" id="dcbox" style="margin-bottom:12px"></div><div class="card"><form id="an"><label class="f"><span>Title</span><input name="title" required></label>' +
    '<label class="f"><span>Message (you can use **bold**, lists and links)</span><textarea name="body"></textarea></label>' +
    '<label class="row small" style="margin-bottom:10px"><input type="checkbox" name="pinned"> Pin to the top</label>' +
    (S.me.is_admin ? '<label class="row small" style="margin-bottom:10px"><input type="checkbox" name="everyone"> Show to every team (owner)</label>' : '') +
    (dOn ? '<label class="row small" style="margin-bottom:10px"><input type="checkbox" name="discord" checked> Also post in Discord</label>' : '') + '<button class="btn">Post</button></form></div>' +
    '<h2 style="margin-top:18px">Posted</h2>' + (rows.length ? rows.map(a => '<div class="card row spread" style="margin-bottom:8px"><div><b>' + esc(a.title) + '</b> ' + (a.pinned ? '<span class="pill red">Pinned</span>' : '') + (a.team_id == null ? ' <span class="pill">All teams</span>' : '') + (a.discord_sent_at ? ' <span class="pill blue" title="Posted to Discord ' + esc(new Date(a.discord_sent_at).toLocaleString()) + '">In Discord</span>' : '') + '<div class="small muted">' + fmtDate(a.created_at) + '</div></div>' +
      '<div class="row" style="gap:6px">' + (dOn ? '<button class="btn small ghost" data-dc="' + a.id + '">' + (a.discord_sent_at ? 'Send again' : 'Send to Discord') + '</button>' : '') + (a.team_id == null && !S.me.is_admin ? '' : '<button class="btn small danger" data-del="' + a.id + '">Delete</button><button class="btn small ghost" data-redit="announcements:' + a.id + '">Edit</button>') + '</div></div>').join('') : '<p class="muted">Nothing yet.</p>');
  discordPanel($('#dcbox', box), () => COACH.announce(box));
  $$('[data-dc]', box).forEach(b => b.onclick = async () => { b.disabled = true; b.textContent = 'Sending…'; try { await discordPost(Number(b.dataset.dc)); toast('Posted to Discord'); S.cache = {}; COACH.announce(box); } catch (err) { toast(err.message); b.disabled = false; b.textContent = 'Send to Discord'; } });
  $('#an').onsubmit = async e => {
    e.preventDefault();
    const rec = { title: e.target.title.value, body: e.target.body.value, pinned: e.target.pinned.checked };
    if (e.target.everyone && e.target.everyone.checked) rec.team_id = null;
    const toDiscord = e.target.discord && e.target.discord.checked;
    try {
      const { data: made, error } = await sb.from('announcements').insert([rec]).select('id').single();
      if (error) throw error;
      let msg = 'Posted';
      if (toDiscord && made) { try { await discordPost(made.id); msg = 'Posted here and in Discord'; } catch (err) { msg = 'Posted here, but Discord failed: ' + err.message; } }
      S.cache = {}; toast(msg); COACH.announce(box);
    }
    catch (err) { toast(err.message); }
  };
  $$('[data-del]', box).forEach(b => b.onclick = async () => { if (!confirm('Delete this announcement?')) return; await db.remove('announcements', Number(b.dataset.del)); S.cache = {}; COACH.announce(box); });
};

// ---- Content manager + workbook import
COACH.data = async function (box) {
  const keys = Object.keys(TABLES).filter(canEdit);
  const counts = await Promise.all(keys.map(async k => { let q = sb.from(k).select('id', { count: 'exact', head: true }); if (CROSS_TABLES.includes(k)) q = q.eq('team_id', S.me.team_id); const { count } = await q; return count || 0; }));
  const cur = location.hash.split('/')[3] || '';
  box.innerHTML = '<div class="card"><h2>Import from your coaching workbook</h2>' +
    '<p class="small muted">Download your Team Hub sheet as an Excel file (.xlsx) and pick it here. Tabs with these names are read: ' +
    keys.filter(k => TABLES[k].sheet).map(k => '<b>' + esc(TABLES[k].sheet) + '</b>').join(', ') + '. You choose per tab whether to replace what\'s in the app or add to it.</p>' +
    '<input type="file" id="wb" accept=".xlsx,.xls,.csv" style="max-width:360px"><div id="wbout" style="margin-top:12px"></div></div>' +
    '<h2 style="margin-top:20px">Edit content</h2><div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(210px,1fr))">' +
    keys.map((k, i) => '<a class="card" style="text-decoration:none;color:inherit' + (k === cur ? ';border-color:var(--accent)' : '') + '" href="#/coach/data/' + k + '"><b>' + esc(TABLES[k].label) + '</b><div class="muted small">' + counts[i] + ' rows</div></a>').join('') +
    '</div><div id="tm" style="margin-top:18px"></div>';
  $('#wb').onchange = e => { const f = e.target.files[0]; if (f) importFile(f, $('#wbout'), () => COACH.data(box)); };
  if (cur && TABLES[cur] && canEdit(cur)) await tableManager(cur, $('#tm'), () => COACH.data(box));
};

async function tableManager(table, box, refresh) {
  const cfg = TABLES[table];
  const rows = await db.list(table);
  const show = cfg.fields.slice(0, 4);
  box.innerHTML = '<div class="row spread"><h2>' + esc(cfg.label) + '</h2><div class="row"><button class="btn small" id="add">Add row</button>' +
    '<button class="btn small ghost" id="clr">Delete all</button></div></div>' +
    (rows.length ? '<div class="tablewrap"><table><thead><tr>' + show.map(f => '<th>' + esc(f.label) + '</th>').join('') + '<th></th></tr></thead><tbody>' +
      rows.map(r => '<tr>' + show.map(f => '<td>' + (fieldVal(f, r[f.k]) || '') + '</td>').join('') + '<td style="white-space:nowrap">' +
        (cfg.builtin && r.team_id == null && !S.me.is_admin ? '<span class="pill" title="Shown to every team; add your own rows to customise">Built-in</span>' :
          (cfg.builtin && r.team_id == null ? '<span class="pill">Built-in</span> ' : '') + '<button class="btn small ghost" data-edit="' + r.id + '">Edit</button> <button class="btn small danger" data-del="' + r.id + '">×</button>') + '</td></tr>').join('') +
      '</tbody></table></div>' : '<p class="muted">Empty.</p>');
  $('#add').onclick = () => editRow(table, null, refresh);
  const mineCount = cfg.shared ? rows.length : rows.filter(r => r.team_id != null).length;
  $('#clr').onclick = async () => { if (!confirm('Delete ALL ' + mineCount + ' of your team\'s rows in ' + cfg.label + (cfg.builtin ? ' (built-in rows stay)' : '') + '? This can\'t be undone.')) return; await db.clear(table); S.cache = {}; toast('Cleared'); refresh(); };
  $$('[data-edit]', box).forEach(b => b.onclick = () => editRow(table, rows.find(r => r.id === Number(b.dataset.edit)), refresh));
  $$('[data-del]', box).forEach(b => b.onclick = async () => { if (!confirm('Delete this row?')) return; await db.remove(table, Number(b.dataset.del)); S.cache = {}; refresh(); });
}

// Edit / Delete buttons for any row a coach can change. Clicks are handled once, for the whole app (below).
function canEditRow(table, row) { const cfg = TABLES[table] || {}; return !!(row && row.id && canEdit(table) && !(cfg.builtin && row.team_id == null && !S.me.is_admin)); }
function rowActions(table, row, opts) {
  if (!canEditRow(table, row)) return '';
  S.rowReg = S.rowReg || {}; S.rowReg[table + ':' + row.id] = row;
  return '<span class="ract' + (opts && opts.cls ? ' ' + opts.cls : '') + '"><button type="button" class="btn small ghost" data-redit="' + table + ':' + row.id + '">Edit</button>' +
    (opts && opts.noDelete ? '' : '<button type="button" class="btn small ghost danger-t" data-rdel="' + table + ':' + row.id + '">Delete</button>') + '</span>';
}
function addButton(table, label, preset) {
  if (!canEdit(table)) return '';
  S.rowPreset = S.rowPreset || {}; S.rowPreset[table] = preset || {};
  return '<button type="button" class="btn small" data-radd="' + table + '">＋ ' + esc(label || 'Add') + '</button>';
}
async function rowFor(key) {
  if (S.rowReg && S.rowReg[key]) return S.rowReg[key];
  const [t, id] = key.split(':'); const rows = await db.list(t, { eq: { id: id }, limit: 1 }); return rows[0] || null;
}
document.addEventListener('click', async e => {
  const ed = e.target.closest('[data-redit]'), del = e.target.closest('[data-rdel]'), add = e.target.closest('[data-radd]');
  if (!ed && !del && !add) return;
  e.preventDefault(); e.stopPropagation();
  const done = () => { S.cache = {}; render(); };
  if (add) { const t = add.dataset.radd; editRow(t, Object.assign({}, (S.rowPreset || {})[t] || {}), done); return; }
  const key = (ed || del).dataset[ed ? 'redit' : 'rdel'], table = key.split(':')[0];
  const row = await rowFor(key); if (!row) { toast('That item is gone — refreshing'); done(); return; }
  if (ed) { editRow(table, row, done); return; }
  const what = row.title || row.play_name || row.opponent || row.player || row.name || row.agent || row.item || (TABLES[table] || {}).label || 'this item';
  if (!confirm('Delete "' + String(what).slice(0, 60) + '"? This can\'t be undone.')) return;
  try { await db.remove(table, row.id); toast('Deleted'); done(); } catch (err) { toast('Couldn\'t delete: ' + err.message); }
}, true);
function editRow(table, row, refresh) {
  const cfg = TABLES[table];
  row = row || {};
  const input = f => {
    const v = row[f.k];
    if (f.type === 'long') return '<textarea name="' + f.k + '" rows="' + (f.k === 'body' ? 14 : 4) + '">' + esc(v || '') + '</textarea>';
    if (f.type === 'bool') return '<input type="checkbox" name="' + f.k + '"' + (v ? ' checked' : '') + '>';
    if (f.type === 'select') return '<select name="' + f.k + '">' + f.options.map(o => '<option value="' + esc(o) + '"' + (o === (v || '') ? ' selected' : '') + '>' + esc(o || '—') + '</option>').join('') + '</select>';
    if (f.type === 'date') return '<input type="date" name="' + f.k + '" value="' + esc(v ? String(v).slice(0, 10) : '') + '">';
    if (f.type === 'pct') return '<input name="' + f.k + '" placeholder="e.g. 45%" value="' + esc(v == null ? '' : Math.round(v * 1000) / 10 + '%') + '">';
    if (/int|num/.test(f.type)) return '<input name="' + f.k + '" inputmode="decimal" value="' + esc(v == null ? '' : v) + '">';
    return '<input name="' + f.k + '" value="' + esc(v || '') + '">';
  };
  openModal('<h2>' + (row.id ? 'Edit' : 'Add') + ' — ' + esc(cfg.label) + '</h2><form id="er">' +
    cfg.fields.map(f => '<label class="f"><span>' + esc(f.label) + (f.type === 'link' ? ' (link)' : '') + '</span>' + input(f) + '</label>').join('') +
    '<div class="row"><button class="btn">Save</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>', m => {
    $('#er', m).onsubmit = async e => {
      e.preventDefault();
      const rec = {};
      cfg.fields.forEach(f => { const el = e.target[f.k]; rec[f.k] = f.type === 'bool' ? el.checked : coerce(f, el.value); });
      if (!row.id && table === 'work_on') rec.approved = row.approved !== false;
      if (!row.id) (cfg.keepOnAdd || []).forEach(k => { if (row[k] != null) rec[k] = row[k]; });
      try { if (row.id) await db.update(table, row.id, rec); else await db.insert(table, [rec]); S.cache = {}; closeModal(); toast('Saved'); refresh(); }
      catch (err) { toast('Error: ' + err.message); }
    };
  });
}

function openModal(html, wire) {
  const root = $('#modal-root');
  root.innerHTML = '<div class="modal-bg"><div class="modal">' + html + '</div></div>';
  const m = $('.modal', root);
  $('.modal-bg', root).onclick = e => { if (e.target.classList.contains('modal-bg')) closeModal(); };
  $$('[data-close]', m).forEach(b => b.onclick = closeModal);
  if (wire) wire(m);
}
function closeModal() { $('#modal-root').innerHTML = ''; }

// ----- value coercion shared by forms and the importer
function excelSerialToISO(n) { const d = new Date(Math.round((n - 25569) * 86400 * 1000)); return d.toISOString().slice(0, 10); }
function coerce(f, v) {
  if (v instanceof Date) return f.type === 'date' ? isoOf(v) : isoOf(v);
  if (v == null) return null;
  if (typeof v === 'string') { v = v.trim(); if (v === '') return null; }
  switch (f.type) {
    case 'date': {
      if (typeof v === 'number') return v > 20000 && v < 80000 ? excelSerialToISO(v) : null;
      const s = String(v).replace(/^'/, '');
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
      const d = new Date(s); return isNaN(d) ? null : isoOf(d);
    }
    case 'int': { const n = parseFloat(String(v).replace(/[^\d.\-]/g, '')); return isNaN(n) ? null : Math.round(n); }
    case 'num': { const n = parseFloat(String(v).replace(/[^\d.\-]/g, '')); return isNaN(n) ? null : n; }
    case 'pct': {
      if (typeof v === 'number') return v > 1.5 ? v / 100 : v;
      const s = String(v); const n = parseFloat(s.replace(/[^\d.\-]/g, '')); if (isNaN(n)) return null;
      return s.includes('%') || n > 1.5 ? n / 100 : n;
    }
    case 'bool': return /^(y|yes|true|1|x|✓)$/i.test(String(v));
    default: return String(v).replace(/^'/, '');
  }
}

// ----- workbook / CSV import
// grids: { sheetName: [[{v, l}...], ...] }  ->  plan: [{table, rows, header}]
function planImport(grids) {
  const plan = [];
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  Object.keys(TABLES).forEach(table => {
    const cfg = TABLES[table]; if (!cfg.sheet) return;
    const sheetName = Object.keys(grids).find(n => norm(n) === norm(cfg.sheet));
    if (!sheetName) return;
    const grid = grids[sheetName];
    let best = -1, bestScore = 0;
    for (let r = 0; r < Math.min(8, grid.length); r++) {
      const cells = (grid[r] || []).map(c => norm(c && c.v));
      const score = cfg.fields.filter(f => f.aliases.some(a => cells.includes(norm(a)))).length;
      if (score > bestScore) { bestScore = score; best = r; }
    }
    if (best < 0 || bestScore < 2) return;
    const head = (grid[best] || []).map(c => norm(c && c.v));
    const colOf = {};
    cfg.fields.forEach(f => { const i = head.findIndex(h => f.aliases.some(a => norm(a) === h)); if (i >= 0) colOf[f.k] = i; });
    const rows = [];
    for (let r = best + 1; r < grid.length; r++) {
      const line = grid[r] || [];
      const rec = {}; let any = false;
      cfg.fields.forEach(f => {
        if (colOf[f.k] == null) return;
        const cell = line[colOf[f.k]] || {};
        let v = cell.v;
        if (f.type === 'link' && cell.l) { const text = v == null ? '' : String(v).trim(); v = text && text !== cell.l ? '[' + text + '](' + cell.l + ')' : cell.l; }
        const c = coerce(f, v);
        rec[f.k] = c; if (c != null && c !== false) any = true;
      });
      if (!any || rec[cfg.req] == null) continue;
      if (cfg.keep && !cfg.keep(rec)) continue;
      rows.push(cfg.fix ? cfg.fix(rec) : rec);
    }
    plan.push({ table: table, sheet: sheetName, rows: rows, matched: Object.keys(colOf).length, total: cfg.fields.length });
  });
  return plan;
}

function parseCSV(text) {
  const out = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); out.push(row); }
  return out.map(r => r.map(v => ({ v: v })));
}

function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Couldn\'t load ' + src)); document.head.appendChild(s); });
}

async function readWorkbook(file) {
  if (/\.csv$/i.test(file.name)) {
    const text = await file.text();
    const name = prompt('Which tab is this CSV? Type its sheet name (e.g. Player Stats):', file.name.replace(/\.csv$/i, '')) || file.name;
    const g = {}; g[name] = parseCSV(text); return g;
  }
  if (!window.XLSX) await loadScript('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js');
  const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const grids = {};
  wb.SheetNames.forEach(n => {
    const ws = wb.Sheets[n]; if (!ws['!ref']) return;
    const range = window.XLSX.utils.decode_range(ws['!ref']);
    const grid = [];
    for (let r = range.s.r; r <= Math.min(range.e.r, 5000); r++) {
      const line = [];
      for (let c = range.s.c; c <= Math.min(range.e.c, 60); c++) {
        const cell = ws[window.XLSX.utils.encode_cell({ r: r, c: c })];
        line.push(cell ? { v: cell.v, l: cell.l && cell.l.Target ? cell.l.Target : null } : {});
      }
      grid.push(line);
    }
    grids[n] = grid;
  });
  return grids;
}

async function mergeRoster(rows) {
  const { data } = await sb.from('roster').select('*');
  const have = data || [];
  for (const r of rows) {
    if (/^player \d+$/i.test(r.name || '')) continue; // skip placeholder names
    const ex = have.find(h => (h.ign && r.ign && normName(h.ign) === normName(r.ign)) || normName(h.name) === normName(r.name));
    const v = {}; Object.keys(r).forEach(k => { if (r[k] != null && r[k] !== '') v[k] = r[k]; });
    if (ex) await sb.from('roster').update(v).eq('id', ex.id); else await sb.from('roster').insert([Object.assign({ role: 'Flex' }, v)]);
  }
}
async function mergeWork(rows) {
  const have = await db.list('work_on', { limit: 5000 });
  const key = r => String(r.date || '').slice(0, 10) + '|' + normName(r.player) + '|' + String(r.issue || '').toLowerCase().replace(/\W+/g, ' ').trim().slice(0, 80);
  const seen = new Set(have.map(key));
  // same player + same mistake on a different date = it came up again: log it on the existing item instead of adding a duplicate
  const same = r => normName(r.player) + '|' + String(r.issue || '').toLowerCase().replace(/\W+/g, ' ').trim().slice(0, 80);
  const fresh = [];
  for (const r of rows) {
    if (seen.has(key(r))) continue;
    const ex = have.find(h => h.approved && same(h) === same(r));
    const d = r.date ? String(r.date).slice(0, 10) : null;
    if (ex && d) {
      const t = workTrack(ex);
      if (!t.dates.includes(d)) {
        const patch = { seen: (Array.isArray(ex.seen) ? ex.seen : []).concat([{ date: d, source: r.source || null }]) };
        if (ex.status === 'Fixed' && (!t.fixedAt || d > t.fixedAt)) { patch.status = 'Open'; patch.came_back = true; }
        await db.update('work_on', ex.id, patch); Object.assign(ex, patch);
      }
      seen.add(key(r)); continue;
    }
    fresh.push(Object.assign({ status: 'Open', priority: 'Medium' }, r, { approved: false })); seen.add(key(r));
  }
  for (let j = 0; j < fresh.length; j += 400) await db.insert('work_on', fresh.slice(j, j + 400));
  return fresh.length;
}
async function importFile(file, out, done) {
  out.innerHTML = '<p class="muted">Reading ' + esc(file.name) + '…</p>';
  let plan;
  try { plan = planImport(await readWorkbook(file)).filter(p => canEdit(p.table)); } catch (err) { out.innerHTML = '<p class="error">' + esc(err.message) + '</p>'; return; }
  if (!plan.length) { out.innerHTML = '<p class="error">Didn\'t find any tabs I recognise. Tab names need to match (e.g. "Player Stats", "Set Plays").</p>'; return; }
  out.innerHTML = '<div class="tablewrap"><table><thead><tr><th>Import?</th><th>Tab</th><th>Goes to</th><th class="num">Rows</th><th>Mode</th></tr></thead><tbody>' +
    plan.map((p, i) => '<tr><td><input type="checkbox" data-i="' + i + '"' + (p.rows.length ? ' checked' : '') + '></td><td>' + esc(p.sheet) + '</td><td>' + esc(TABLES[p.table].label) +
      '<div class="muted small">' + p.matched + '/' + p.total + ' columns matched</div></td><td class="num">' + p.rows.length + '</td><td>' + (p.table === 'roster' || p.table === 'work_on' ? '<span class="small muted">Adds new ones, keeps yours</span><select data-m="' + i + '" hidden><option value="append"></option></select>' : '<select data-m="' + i + '"><option value="replace">Replace what\'s in the app</option><option value="append">Add to it</option></select>') + '</td></tr>').join('') +
    '</tbody></table></div><button class="btn" id="go" style="margin-top:10px">Import selected</button> <span class="muted small">"Replace" is best when your sheet has everything.</span>';
  $('#go', out).onclick = async () => {
    const btn = $('#go', out); btn.disabled = true;
    const log = [];
    for (let i = 0; i < plan.length; i++) {
      if (!$('[data-i="' + i + '"]', out).checked) continue;
      const p = plan[i], mode = $('[data-m="' + i + '"]', out).value;
      try {
        if (p.table === 'roster') { await mergeRoster(p.rows); log.push('✓ Roster slots: ' + p.rows.length + ' merged (claims kept)'); continue; }
        if (p.table === 'work_on') { const n = await mergeWork(p.rows); log.push('✓ Work on: ' + n + ' new suggestion' + (n === 1 ? '' : 's') + ' waiting for your approval (Coach panel → Work on)'); continue; }
        if (mode === 'replace') await db.clear(p.table);
        for (let j = 0; j < p.rows.length; j += 400) await db.insert(p.table, p.rows.slice(j, j + 400));
        log.push('✓ ' + TABLES[p.table].label + ': ' + p.rows.length + ' rows');
      } catch (err) { log.push('✗ ' + TABLES[p.table].label + ': ' + err.message); }
    }
    S.cache = {};
    out.innerHTML = '<div class="card">' + log.map(esc).join('<br>') + '</div>';
    toast('Import finished');
    setTimeout(done, 1500);
  };
}


// =====================================================================
//  Scrim scheduler, map pool, game plans, work-on progress
// =====================================================================
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SCHED_HOURS = [];
for (let h = 10; h <= 25; h++) SCHED_HOURS.push(h); // 10am .. 1am (next day)
let SCHED_STOP = null;
document.addEventListener('pointerup', () => { if (SCHED_STOP) SCHED_STOP(); });
document.addEventListener('pointerdown', e => { window.__lastPointer = e.pointerType; }, true);
function weekMonday(offset) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7 * (offset || 0)); return d; }
function slotDate(monday, day, hour) { const d = new Date(monday); d.setDate(d.getDate() + day); d.setHours(hour, 0, 0, 0); return d; }
function slotKey(d) { return d.toISOString().slice(0, 13) + ':00Z'; }
function hourLabel(h) { h = h % 24; return (h % 12 || 12) + (h < 12 ? 'am' : 'pm'); }
function fmtWhen(iso) { const d = new Date(iso); return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); }
function relDays(iso) {
  const d = new Date(iso), now = new Date(); const a = new Date(d); a.setHours(0, 0, 0, 0); const b = new Date(now); b.setHours(0, 0, 0, 0);
  const n = Math.round((a - b) / 86400000);
  if (n === 0) return d > now ? 'today' : 'today'; if (n === 1) return 'tomorrow'; if (n === -1) return 'yesterday';
  return n > 0 ? 'in ' + n + ' days' : Math.abs(n) + ' days ago';
}
function myTZ() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } }
function sameOpp(a, b) { const x = normName(a), y = normName(b); return !!(x && y && (x === y || x.includes(y) || y.includes(x))); }
function mapList(s) { return String(s || '').split(/[,/+&]| and /i).map(x => x.trim()).filter(Boolean).map(x => MAPS.find(m => m.toLowerCase() === x.toLowerCase()) || x); }
function matchType(m) { return m.type || (/scrim/i.test(m.event || '') ? 'Scrim' : m.event ? 'Official' : 'Scrim'); }
function isWin(m) { return Number(m.rounds_won) > Number(m.rounds_lost); }
async function listScrims() { return db.list('scrims', { order: 'starts_at', asc: true, limit: 500 }); }
async function nextScrim() { const now = Date.now() - 3 * 3600000; return (await listScrims()).find(s => s.status === 'Planned' && new Date(s.starts_at).getTime() > now) || null; }

// ---- Schedule page
PAGES.schedule = async function (el) {
  const me = S.me, coach = isStaff();
  const off = Number(location.hash.split('/')[2]) || 0;
  const monday = weekMonday(off);
  const [avail, scrims, team, plans] = await Promise.all([db.list('availability', { limit: 200 }), listScrims(), teamPlayers(),
    can('scouting') ? db.list('game_plans', { limit: 500 }) : Promise.resolve([])]);
  const people = new Map(); // user_id -> display
  team.players.filter(p => p.user_id).forEach(p => people.set(p.user_id, p));
  team.coaches.forEach(c => { if (!people.has(c.id)) people.set(c.id, Object.assign({ coach: true }, c)); });
  const counted = new Set(team.players.filter(p => p.user_id && !p.bench).map(p => p.user_id)); // active players
  let mine = avail.find(a => a.user_id === me.id);
  const mySlots = new Set((mine && mine.slots) || []);
  const byKey = new Map();
  avail.forEach(a => (a.slots || []).forEach(k => { if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(a.user_id); }));
  const total = counted.size;
  const nowMs = Date.now();
  const upcoming = scrims.filter(s => s.status !== 'Cancelled' && new Date(s.starts_at).getTime() > nowMs - 3 * 3600000 && s.status === 'Planned');
  const past = scrims.filter(s => !upcoming.includes(s)).reverse().slice(0, 8);
  const planFor = s => plans.find(p => p.scrim_id === s.id) || plans.find(p => p.match_date && String(p.match_date).slice(0, 10) === isoOf(new Date(s.starts_at)) && sameOpp(p.opponent, s.opponent));
  const scrimRow = s => { const plan = planFor(s); const d = new Date(s.starts_at);
    return '<div class="srow' + (s.status === 'Cancelled' ? ' cancelled' : '') + '"><div class="sdate"><b>' + d.toLocaleDateString(undefined, { weekday: 'short' }) + '</b><span>' + d.getDate() + '</span></div>' +
      '<div class="grow"><div class="t">vs ' + esc(s.opponent || 'TBD') + ' <span class="muted small">' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + ' · ' + relDays(s.starts_at) + '</span></div>' +
      '<div class="row small" style="gap:6px;margin-top:4px">' + mapList(s.maps).map(m => '<span class="pill">' + esc(m) + '</span>').join('') + (s.format ? '<span class="muted">' + esc(s.format) + '</span>' : '') +
      (s.status !== 'Planned' ? '<span class="pill ' + (s.status === 'Done' ? 'green' : '') + '">' + esc(s.status) + '</span>' : '') + '</div>' +
      (s.notes ? '<div class="small muted" style="margin-top:4px">' + inlineMd(s.notes) + '</div>' : '') + '</div>' +
      '<div class="row" style="gap:6px;justify-content:flex-end">' + (plan ? '<a class="btn small ghost" href="#/plans/' + plan.id + '">Game plan</a>' : (coach && s.status === 'Planned' ? '<button class="btn small ghost" data-plan="' + s.id + '">Make game plan</button>' : '')) +
      (coach ? (s.status === 'Planned' ? '<button class="btn small" data-result="' + s.id + '">Log result</button>' : '') + '<button class="btn small ghost" data-sedit="' + s.id + '">Edit</button>' : '') + '</div></div>'; };

  // best times: blocks of consecutive hours where (almost) everyone is free
  const need = total ? Math.min(5, total) : 1;
  const blocks = [];
  for (let d = 0; d < 7; d++) {
    let cur = null;
    SCHED_HOURS.forEach(h => { const k = slotKey(slotDate(monday, d, h)); const n = (byKey.get(k) || []).filter(u => counted.has(u)).length;
      if (n >= need && slotDate(monday, d, h).getTime() > nowMs) { if (cur && cur.end === h) { cur.end = h + 1; cur.min = Math.min(cur.min, n); } else { cur = { d: d, start: h, end: h + 1, min: n }; blocks.push(cur); } } else cur = null; });
  }
  blocks.sort((a, b) => b.min - a.min || (b.end - b.start) - (a.end - a.start));
  const bestHtml = blocks.length ? blocks.slice(0, 6).map(b => '<div class="best"><div class="grow"><b>' + DAYS[b.d] + ' ' + slotDate(monday, b.d, 0).getDate() + '</b> · ' + hourLabel(b.start) + '–' + hourLabel(b.end) +
      ' <span class="pill green">' + b.min + '/' + total + ' free</span></div>' + (coach ? '<button class="btn small ghost" data-book="' + slotDate(monday, b.d, b.start).toISOString() + '">Book scrim</button>' : '') + '</div>').join('')
    : '<p class="muted small">' + (total ? 'No time this week where ' + need + ' players are free yet. Ask everyone to fill in their times.' : 'Add players to the roster first.') + '</p>';
  const missing = Array.from(counted).filter(u => { const a = avail.find(x => x.user_id === u); const keys = new Set((a && a.slots) || []);
    return !DAYS.some((_, d) => SCHED_HOURS.some(h => keys.has(slotKey(slotDate(monday, d, h))))); }).map(u => nameOf(people.get(u)));

  const head = '<tr><th></th>' + DAYS.map((d, i) => { const dt = slotDate(monday, i, 0); const today = isoOf(dt) === todayISO();
    return '<th class="' + (today ? 'today' : '') + '">' + d + '<span>' + dt.getDate() + '</span></th>'; }).join('') + '</tr>';
  const rows = SCHED_HOURS.map(h => '<tr><th class="hl">' + hourLabel(h) + '</th>' + DAYS.map((_, d) => { const dt = slotDate(monday, d, h); const k = slotKey(dt);
    const who = (byKey.get(k) || []); const n = who.filter(u => counted.has(u)).length; const lvl = total ? Math.min(4, Math.round(n / total * 4)) : 0;
    const names = who.map(u => nameOf(people.get(u) || {})).join(', ');
    return '<td class="cell l' + lvl + (mySlots.has(k) ? ' mine' : '') + (dt.getTime() < nowMs ? ' past' : '') + '" data-k="' + k + '" title="' + esc(names || 'Nobody yet') + '">' + (n ? '<span>' + n + '</span>' : '') + '</td>'; }).join('') + '</tr>').join('');

  el.innerHTML = '<div class="page-h"><div><h1>Schedule</h1><p class="muted">Mark when you can play, and see when the whole team is free. Times are in your time zone' + (myTZ() ? ' (' + esc(myTZ().replace(/_/g, ' ')) + ')' : '') + '.</p></div>' +
    '<div class="row"><button class="btn small ghost" id="calsync">📅 Add to my calendar</button>' + (coach ? '<button class="btn small" id="book">Book a scrim</button>' : '') + '</div></div>' +
    panel('Upcoming scrims', '', upcoming.length ? '<div class="slist">' + upcoming.map(scrimRow).join('') + '</div>' : empty(coach ? 'No scrims booked. Use “Best times” below to find when everyone is free.' : 'No scrims booked yet.')) +
    '<div class="sched-grid">' +
    '<section class="card panel"><div class="card-h"><h2>When are you free?</h2><div class="row" style="gap:6px"><a class="btn small ghost" href="#/schedule/' + (off - 1) + '">←</a><b class="small">' +
      (off === 0 ? 'This week' : off === 1 ? 'Next week' : off === -1 ? 'Last week' : 'Week of ' + monday.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) +
      '</b><a class="btn small ghost" href="#/schedule/' + (off + 1) + '">→</a></div></div>' +
      '<p class="small muted" style="margin-top:0">Click or drag over the hours you can play. Darker = more of the team is free; the number is how many players. Hover to see who.</p>' +
      '<div class="tablewrap"><table class="avail"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="row" style="margin-top:10px"><button class="btn small ghost" id="copyprev">Copy my times from last week</button><button class="btn small ghost" id="clearwk">Clear my week</button><span class="small muted" id="savest"></span></div></section>' +
    '<div class="col">' + panel('Best times this week', '', bestHtml) +
      (missing.length ? panel('Haven\'t filled in this week', '', '<p class="small">' + missing.map(esc).join(', ') + '</p>') : '') + '</div></div>' +
    (past.length ? '<details class="item" style="margin-top:16px"><summary><span class="t">Past &amp; cancelled scrims (' + past.length + ')</span></summary><div class="body"><div class="slist">' + past.map(scrimRow).join('') + '</div></div></details>' : '');

  // painting availability
  let painting = null, timer = null;
  const status = t => { const s = $('#savest'); if (s) s.textContent = t; };
  async function save() {
    const cutoff = Date.now() - 21 * 86400000;
    const slots = Array.from(mySlots).filter(k => new Date(k).getTime() > cutoff).sort();
    status('Saving…');
    try {
      if (mine && mine.id) await db.update('availability', mine.id, { slots: slots, updated_at: new Date().toISOString() });
      else { await db.insert('availability', [{ slots: slots, user_id: me.id }]); const again = await db.list('availability', { eq: { user_id: me.id } }); if (again[0]) mine = again[0]; }
      status('Saved ✓');
    } catch (err) { status('Couldn\'t save: ' + err.message); }
  }
  const queue = () => { clearTimeout(timer); timer = setTimeout(save, 700); status('…'); };
  const setCell = (td, on) => { const k = td.dataset.k; if (on) mySlots.add(k); else mySlots.delete(k); td.classList.toggle('mine', on);
    const who = (byKey.get(k) || []).filter(u => u !== me.id).concat(on ? [me.id] : []); byKey.set(k, who);
    const n = who.filter(u => counted.has(u)).length;
    td.innerHTML = n ? '<span>' + n + '</span>' : ''; td.className = td.className.replace(/\bl\d\b/, 'l' + (total ? Math.min(4, Math.round(n / total * 4)) : 0));
    td.title = who.map(u => nameOf(people.get(u) || {})).join(', ') || 'Nobody yet';
    queue(); };
  $$('td.cell', el).forEach(td => {
    td.addEventListener('pointerdown', e => { if (td.classList.contains('past') || e.pointerType === 'touch') return; e.preventDefault(); painting = !td.classList.contains('mine'); setCell(td, painting); });
    td.addEventListener('click', e => { if (td.classList.contains('past') || e.pointerType === 'mouse' || painting !== null) return; if (td.__lastToggle && Date.now() - td.__lastToggle < 300) return; td.__lastToggle = Date.now(); if (window.__lastPointer === 'touch') setCell(td, !td.classList.contains('mine')); });
    td.addEventListener('pointerenter', () => { if (painting === null || td.classList.contains('past')) return; if (td.classList.contains('mine') !== painting) setCell(td, painting); });
  });
  SCHED_STOP = () => { painting = null; };
  $('#copyprev').onclick = () => { const prev = weekMonday(off - 1); let n = 0;
    DAYS.forEach((_, d) => SCHED_HOURS.forEach(h => { const a = slotKey(slotDate(prev, d, h)); const b = slotDate(monday, d, h); if (mySlots.has(a) && b.getTime() > Date.now()) { mySlots.add(slotKey(b)); n++; } }));
    if (!n) { toast('Nothing to copy from last week'); return; } save().then(() => render()); };
  $('#clearwk').onclick = () => { DAYS.forEach((_, d) => SCHED_HOURS.forEach(h => mySlots.delete(slotKey(slotDate(monday, d, h))))); save().then(() => render()); };
  if ($('#book')) $('#book').onclick = () => scrimForm(null, null);
  $('#calsync').onclick = () => calendarModal();
  if (location.hash.split('/')[2] === 'cal') { history.replaceState(null, '', '#/schedule'); calendarModal(); }
  $$('[data-book]', el).forEach(b => b.onclick = () => scrimForm(null, b.dataset.book));
  $$('[data-sedit]', el).forEach(b => b.onclick = () => scrimForm(scrims.find(s => s.id === Number(b.dataset.sedit))));
  $$('[data-result]', el).forEach(b => b.onclick = () => scrimResult(scrims.find(s => s.id === Number(b.dataset.result))));
  $$('[data-plan]', el).forEach(b => b.onclick = () => { const s = scrims.find(x => x.id === Number(b.dataset.plan)); newPlanFrom(s); });
};

function mapChecks(selected) {
  const sel = new Set(mapList(selected).map(m => m.toLowerCase()));
  return '<div class="mapchecks">' + MAPS.map(m => '<label><input type="checkbox" name="maps" value="' + m + '"' + (sel.has(m.toLowerCase()) ? ' checked' : '') + '> ' + m + '</label>').join('') + '</div>';
}
function scrimForm(s, startIso) {
  s = s || {};
  const d = s.starts_at ? new Date(s.starts_at) : startIso ? new Date(startIso) : (() => { const x = new Date(); x.setDate(x.getDate() + 1); x.setHours(19, 0, 0, 0); return x; })();
  const time = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  openModal('<h2>' + (s.id ? 'Edit scrim' : 'Book a scrim') + '</h2><form id="sf">' +
    '<div class="row"><label class="f grow"><span>Date</span><input type="date" name="date" required value="' + isoOf(d) + '"></label><label class="f grow"><span>Start time (your time)</span><input type="time" name="time" required value="' + time + '"></label></div>' +
    '<label class="f"><span>Opponent</span><input name="opponent" required value="' + esc(s.opponent || '') + '" placeholder="Team name"></label>' +
    '<div class="f"><span>Maps</span>' + mapChecks(s.maps) + '</div>' +
    '<label class="f"><span>Format</span><input name="format" value="' + esc(s.format || '') + '" placeholder="e.g. 2 maps, 24 rounds each"></label>' +
    '<label class="f"><span>Notes (lobby, contact, what to practise)</span><textarea name="notes" rows="3">' + esc(s.notes || '') + '</textarea></label>' +
    (s.id ? '<label class="f"><span>Status</span><select name="status">' + ['Planned', 'Done', 'Cancelled'].map(x => '<option' + (x === s.status ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label>' : '') +
    '<div class="row"><button class="btn">' + (s.id ? 'Save' : 'Book it') + '</button><button type="button" class="btn ghost" data-close>Cancel</button>' + (s.id ? '<span class="grow"></span><button type="button" class="btn small danger" id="sdel">Delete</button>' : '') + '</div></form>', m => {
    $('#sf', m).onsubmit = async e => {
      e.preventDefault(); const f = e.target;
      const rec = { starts_at: new Date(f.date.value + 'T' + f.time.value).toISOString(), opponent: f.opponent.value.trim(), maps: $$('[name=maps]:checked', f).map(c => c.value).join(', ') || null,
        format: f.format.value.trim() || null, notes: f.notes.value.trim() || null };
      if (f.status) rec.status = f.status.value;
      try { if (s.id) await db.update('scrims', s.id, rec); else await db.insert('scrims', [Object.assign({ status: 'Planned' }, rec)]); closeModal(); toast(s.id ? 'Saved' : 'Scrim booked'); S.cache = {}; render(); }
      catch (err) { toast('Error: ' + err.message); }
    };
    if ($('#sdel', m)) $('#sdel', m).onclick = async () => { if (!confirm('Delete this scrim?')) return; await db.remove('scrims', s.id); closeModal(); S.cache = {}; render(); };
  });
}
function scrimResult(s) {
  const maps = mapList(s.maps); if (!maps.length) maps.push('');
  const block = (m, i) => '<div class="resmap" data-i="' + i + '"><div class="row"><label class="f grow"><span>Map</span><select name="map' + i + '"><option value="">—</option>' + MAPS.map(x => '<option' + (x === m ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label>' +
    '<label class="f"><span>Rounds won</span><input name="rw' + i + '" inputmode="numeric" style="width:90px"></label><label class="f"><span>Rounds lost</span><input name="rl' + i + '" inputmode="numeric" style="width:90px"></label>' +
    '<label class="f"><span>Started on</span><select name="ss' + i + '"><option></option><option>Attack</option><option>Defense</option></select></label></div>' +
    '<div class="row small"><label class="f"><span>Attack rounds W–L</span><span class="row" style="gap:4px"><input name="aw' + i + '" style="width:60px">–<input name="al' + i + '" style="width:60px"></span></label>' +
    '<label class="f"><span>Defense rounds W–L</span><span class="row" style="gap:4px"><input name="dw' + i + '" style="width:60px">–<input name="dl' + i + '" style="width:60px"></span></label>' +
    '<label class="f"><span>Pistols won</span><select name="pw' + i + '"><option value=""></option><option>0</option><option>1</option><option>2</option></select></label></div></div>';
  openModal('<h2>Result vs ' + esc(s.opponent || '') + '</h2><p class="small muted">Saved as matches, so they count in the Map pool and on the Team page. Attack/defense and pistols are optional.</p><form id="rf"><div id="resmaps">' +
    maps.map(block).join('') + '</div><button type="button" class="btn small ghost" id="addmap">+ Another map</button><label class="f" style="margin-top:10px"><span>Notes</span><textarea name="notes" rows="2"></textarea></label>' +
    '<div class="row"><button class="btn">Save result</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>', m => {
    let n = maps.length;
    $('#addmap', m).onclick = () => { $('#resmaps', m).insertAdjacentHTML('beforeend', block('', n++)); };
    $('#rf', m).onsubmit = async e => {
      e.preventDefault(); const f = e.target; const int = v => v === '' || v == null || isNaN(v) ? null : parseInt(v, 10);
      const rows = [];
      for (let i = 0; i < n; i++) { if (!f['map' + i] || !f['map' + i].value) continue;
        rows.push({ date: isoOf(new Date(s.starts_at)), event: 'Scrim', type: 'Scrim', opponent: s.opponent, map: f['map' + i].value, rounds_won: int(f['rw' + i].value), rounds_lost: int(f['rl' + i].value),
          start_side: f['ss' + i].value || null, atk_won: int(f['aw' + i].value), atk_lost: int(f['al' + i].value), def_won: int(f['dw' + i].value), def_lost: int(f['dl' + i].value),
          pistols_won: int(f['pw' + i].value), notes: f.notes.value.trim() || null, scrim_id: s.id }); }
      if (!rows.length) { toast('Pick at least one map'); return; }
      if (rows.some(r => r.rounds_won == null || r.rounds_lost == null)) { toast('Enter rounds won and lost for each map'); return; }
      try { await db.insert('matches', rows); await db.update('scrims', s.id, { status: 'Done' }); closeModal(); S.cache = {}; toast('Result saved'); render(); }
      catch (err) { toast('Error: ' + err.message); }
    };
  });
}

// ---- Map pool
const POOL = ['Main pick', 'In pool', 'Practising', 'Ban'];
const POOL_PILL = { 'Main pick': 'green', 'In pool': 'blue', Practising: 'yellow', Ban: 'red' };
function mapStats(list) {
  const n = list.length, w = list.filter(isWin).length;
  const rw = sum(list, 'rounds_won'), rl = sum(list, 'rounds_lost');
  const atk = list.filter(m => m.atk_won != null || m.atk_lost != null), def = list.filter(m => m.def_won != null || m.def_lost != null);
  const aw = sum(atk, 'atk_won'), al = sum(atk, 'atk_lost'), dw = sum(def, 'def_won'), dl = sum(def, 'def_lost');
  const pist = list.filter(m => m.pistols_won != null && m.pistols_won !== '');
  const sorted = list.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || a.id - b.id);
  return { n: n, w: w, l: n - w, wp: n ? w / n : null, rw: rw, rl: rl, rp: rw + rl ? rw / (rw + rl) : null,
    ap: aw + al ? aw / (aw + al) : null, aw: aw, al: al, dp: dw + dl ? dw / (dw + dl) : null, dw: dw, dl: dl,
    pw: sum(pist, 'pistols_won'), pn: pist.length * 2, last: sorted.length ? sorted[sorted.length - 1].date : null, form: sorted.slice(-5) };
}
PAGES.maps = async function (el) {
  const coach = S.me.is_coach;
  const parts = location.hash.split('/'); const typ = parts[2] || 'all', per = parts[3] || 'all';
  const [allMatches, pool, ps] = await Promise.all([cached('matches'), db.list('map_pool', { limit: 100 }), cached('player_stats')]);
  const since = per === '30' ? addDays(todayISO(), -30) : per === '90' ? addDays(todayISO(), -90) : null;
  const matches = allMatches.filter(m => m.map && (typ === 'all' || matchType(m).toLowerCase() === typ) && (!since || String(m.date || '') >= since));
  const names = Array.from(new Set(MAPS.concat(matches.map(m => m.map)).concat(pool.map(p => p.map))));
  const poolOf = m => pool.find(p => p.map.toLowerCase() === m.toLowerCase()) || {};
  const cards = names.map(m => { const list = matches.filter(x => String(x.map).toLowerCase() === m.toLowerCase()); return Object.assign({ map: m, pool: poolOf(m) }, mapStats(list),
    { best: bestOnMap(ps.filter(r => String(r.map || '').toLowerCase() === m.toLowerCase() && (!since || String(r.date || '') >= since))) }); });
  const rank = c => { const i = POOL.indexOf(c.pool.status); return i < 0 ? (c.n ? 3.5 : 5) : i === 3 ? 6 : i; };
  cards.sort((a, b) => rank(a) - rank(b) || b.n - a.n || a.map.localeCompare(b.map));
  const all = mapStats(matches);
  const played = cards.filter(c => c.n >= 2);
  const best = played.slice().sort((a, b) => b.wp - a.wp || b.rp - a.rp)[0], worst = played.slice().sort((a, b) => a.wp - b.wp || a.rp - b.rp)[0];
  const picks = cards.filter(c => c.pool.status !== 'Ban' && c.n >= 2 && c.wp >= .5).sort((a, b) => b.wp - a.wp || b.n - a.n).slice(0, 2);
  const bans = cards.filter(c => c.pool.status === 'Ban').concat(cards.filter(c => c.pool.status !== 'Ban' && c.n >= 2 && c.wp < .5).sort((a, b) => a.wp - b.wp)).slice(0, 2);
  const tab = (href, label, on) => '<a href="' + href + '" class="' + (on ? 'active' : '') + '">' + label + '</a>';
  const dots = c => c.form.map(m => '<span class="fdot ' + (isWin(m) ? 'w' : 'l') + '" title="' + esc((m.date ? fmtDate(m.date) + ' · ' : '') + (m.opponent || '') + ' ' + m.rounds_won + '–' + m.rounds_lost) + '"></span>').join('');
  const card = c => '<div class="mapcard' + (c.pool.status === 'Ban' ? ' ban' : '') + '"><div class="row spread"><h3>' + esc(c.map) + '</h3>' +
      (coach ? '<select class="poolsel" data-map="' + esc(c.map) + '"><option value="">Not set</option>' + POOL.map(p => '<option' + (p === c.pool.status ? ' selected' : '') + '>' + p + '</option>').join('') + '</select>'
        : (c.pool.status ? '<span class="pill ' + POOL_PILL[c.pool.status] + '">' + esc(c.pool.status) + '</span>' : '')) + '</div>' +
    (c.n ? '<div class="mbig"><b>' + pct(c.wp) + '</b><span class="muted small">' + c.w + 'W – ' + c.l + 'L · ' + c.n + ' played</span></div>' +
      '<div class="bar"><div style="width:' + Math.round((c.wp || 0) * 100) + '%"></div></div>' +
      '<div class="mgrid"><div><span>Rounds</span><b>' + pct(c.rp) + '</b><i>' + c.rw + '–' + c.rl + '</i></div><div><span>Attack</span><b>' + pct(c.ap) + '</b><i>' + (c.ap == null ? 'not logged' : c.aw + '–' + c.al) + '</i></div>' +
      '<div><span>Defense</span><b>' + pct(c.dp) + '</b><i>' + (c.dp == null ? 'not logged' : c.dw + '–' + c.dl) + '</i></div><div><span>Pistols</span><b>' + (c.pn ? c.pw + '/' + c.pn : '–') + '</b><i>' + (c.pn ? pct(c.pw / c.pn) : 'not logged') + '</i></div></div>' +
      '<div class="row small" style="margin-top:10px;gap:8px"><span class="muted">Form</span>' + dots(c) + '<span class="grow"></span><span class="muted">Last ' + (c.last ? fmtDate(c.last) : '–') + '</span></div>' +
      (c.best ? '<div class="small" style="margin-top:6px"><span class="muted">Top fragger:</span> <b>' + esc(c.best.name) + '</b> ' + num(c.best.kd, 2) + ' K/D</div>' : '')
      : '<p class="muted small" style="margin:10px 0">Not played' + (since ? ' in this period' : ' yet') + '.</p>') +
    (coach ? '<input class="poolnote" data-map="' + esc(c.map) + '" placeholder="Coach note (e.g. need a B retake)" value="' + esc(c.pool.notes || '') + '">' : (c.pool.notes ? '<div class="small quote" style="margin-top:8px">' + esc(c.pool.notes) + '</div>' : '')) + '</div>';
  el.innerHTML = '<div class="page-h"><div><h1>Map pool</h1><p class="muted">How we do on every map, from logged scrims and matches.' + (coach ? ' Set each map\'s status to plan your pool and veto.' : '') + '</p></div>' +
    (isStaff() ? '<button class="btn small" id="logm">Log a match</button>' : '') + '</div>' +
    '<div class="row spread" style="margin-bottom:6px"><div class="tabs" style="margin:0">' + tab('#/maps/all/' + per, 'All games', typ === 'all') + tab('#/maps/scrim/' + per, 'Scrims', typ === 'scrim') + tab('#/maps/official/' + per, 'Official', typ === 'official') + '</div>' +
    '<div class="tabs" style="margin:0">' + tab('#/maps/' + typ + '/all', 'All time', per === 'all') + tab('#/maps/' + typ + '/90', '90 days', per === '90') + tab('#/maps/' + typ + '/30', '30 days', per === '30') + '</div></div>' +
    '<div class="kpis">' + kpi(all.w + '–' + all.l, 'Map record') + kpi(pct(all.wp), 'Map win %') + kpi(pct(all.rp), 'Round win %') + kpi(best ? esc(best.map) : '–', 'Best map') + kpi(worst && worst !== best ? esc(worst.map) : '–', 'Weakest map') + '</div>' +
    (matches.length ? panel('Veto helper', '', '<div class="row" style="gap:18px;align-items:flex-start"><div class="grow"><div class="lbl small muted">PICK</div>' + (picks.length ? picks.map(c => '<div><b>' + esc(c.map) + '</b> <span class="small muted">' + pct(c.wp) + ' over ' + c.n + '</span></div>').join('') : '<div class="small muted">Need 2+ games on a map with a winning record.</div>') + '</div>' +
      '<div class="grow"><div class="lbl small muted">BAN</div>' + (bans.length ? bans.map(c => '<div><b>' + esc(c.map) + '</b> <span class="small muted">' + (c.pool.status === 'Ban' ? 'set as ban' : pct(c.wp) + ' over ' + c.n) + '</span></div>').join('') : '<div class="small muted">No weak maps yet.</div>') + '</div>' +
      '<div class="grow"><div class="lbl small muted">NOT PLAYED</div><div class="small">' + (cards.filter(c => !c.n && c.pool.status !== 'Ban').map(c => esc(c.map)).join(', ') || '—') + '</div></div></div>') : '') +
    (matches.length || coach ? '<div class="mapgrid">' + cards.filter(c => c.n || c.pool.status).map(card).join('') + '</div>' +
      (cards.some(c => !c.n && !c.pool.status) ? '<details class="item" style="margin-top:14px"' + (matches.length ? '' : ' open') + '><summary><span class="t">Other maps (' + cards.filter(c => !c.n && !c.pool.status).length + ')</span> <span class="muted small">not played' + (since ? ' in this period' : ' yet') + '</span></summary><div class="body"><div class="mapgrid">' +
        cards.filter(c => !c.n && !c.pool.status).map(card).join('') + '</div></div></details>' : '') : empty('No matches logged yet. Results show up here after the coach logs scrim results (Schedule → Log result) or imports the Matches tab.')) +
    (isStaff() ? '<div class="card panel" style="margin-top:16px" id="riotimp"><div class="card-h"><h2>Scrims from Riot</h2><button class="btn small ghost" id="riotlist">Find scrims</button></div>' +
      '<p class="small muted" style="margin:0">Custom games show up here once players link their Riot account. A game is imported automatically when 3 or more linked teammates played on the same side. ' +
      'Imports count the real result: if you played out all rounds, rounds after a team reached 13 are left out. You can also import any game below by hand.</p><div id="riotgames"></div></div>' : '') +
    (matches.length ? gamesPanel(matches, canEdit('matches')) : '');
  if ($('#riotlist', el)) $('#riotlist', el).onclick = async () => {
    const box = $('#riotgames', el); box.innerHTML = '<p class="small muted">Looking…</p>';
    const { data, error } = await sb.functions.invoke('riot-sync', { body: { action: 'scrim_candidates' } });
    let msg = data && data.error; if (error) { msg = error.message; try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep */ } }
    if (msg) { box.innerHTML = '<p class="small muted">' + esc(msg) + '</p>'; return; }
    const games = (data && data.games) || [];
    box.innerHTML = games.length ? '<div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>When</th><th>Map</th><th class="num">Score*</th><th class="num">Teammates linked</th><th></th></tr></thead><tbody>' +
      games.map(g => '<tr><td>' + esc(new Date(g.started_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '</td><td><b>' + esc(g.map || '–') + '</b></td><td class="num">' + esc((g.score || []).join('–')) + '</td><td class="num">' + g.players + '</td>' +
        '<td class="num">' + (g.imported ? '<span class="pill green">Imported</span>' : '<button class="btn small" data-rimp="' + esc(g.match_id) + '">Import</button>') + '</td></tr>').join('') +
      '</tbody></table></div><p class="small muted">*Score as played (all rounds). Importing works out the real result.</p>' : '<p class="small muted">No custom games yet. Players need to link their Riot account (Account page), then play the scrim as a custom game.</p>';
    $$('[data-rimp]', box).forEach(b => b.onclick = async () => {
      const opp = prompt('Opponent name for this scrim?', '') ; if (opp === null) return;
      b.disabled = true; b.textContent = 'Importing…';
      const { data: d2, error: e2 } = await sb.functions.invoke('riot-sync', { body: { action: 'import_scrim', match_id: b.dataset.rimp, opponent: opp } });
      let m2 = d2 && d2.error; if (e2) { m2 = e2.message; try { const j = await e2.context.json(); if (j && j.error) m2 = j.error; } catch (e) { /* keep */ } }
      if (m2 || (d2 && d2.skipped)) { toast(m2 || d2.skipped); b.disabled = false; b.textContent = 'Import'; return; }
      toast('Imported: ' + (d2.map || '') + ' ' + (d2.result || '')); S.cache = {}; render();
    });
  };
  const gf = $('#gmap', el);
  if (gf) gf.onchange = () => { $$('#games tbody tr', el).forEach(tr => { tr.style.display = !gf.value || tr.dataset.map === gf.value.toLowerCase() ? '' : 'none'; }); };
  $$('[data-gedit]', el).forEach(b => b.onclick = () => { const m = allMatches.find(x => x.id === Number(b.dataset.gedit)); if (m) editRow('matches', m, () => { S.cache = {}; render(); }); });
  $$('[data-gdel]', el).forEach(b => b.onclick = async () => { const m = allMatches.find(x => x.id === Number(b.dataset.gdel)); if (!m || !confirm('Delete the ' + m.map + ' game' + (m.opponent ? ' vs ' + m.opponent : '') + (m.date ? ' on ' + fmtDate(m.date) : '') + '? This can\'t be undone.')) return;
    try { await db.remove('matches', m.id); S.cache = {}; toast('Deleted'); render(); } catch (err) { toast('Error: ' + err.message); } });
  async function savePool(map, patch) {
    const ex = poolOf(map);
    try { if (ex.id) await db.update('map_pool', ex.id, patch); else { await db.insert('map_pool', [Object.assign({ map: map }, patch)]); const again = await db.list('map_pool', { limit: 100 }); pool.splice(0, pool.length, ...again); } toast('Saved'); }
    catch (err) { toast('Error: ' + err.message); }
  }
  $$('.poolsel', el).forEach(s => s.onchange = async () => { await savePool(s.dataset.map, { status: s.value || null }); render(); });
  $$('.poolnote', el).forEach(i => i.onchange = () => savePool(i.dataset.map, { notes: i.value.trim() || null }));
  if ($('#logm')) $('#logm').onclick = () => editRow('matches', { date: todayISO(), type: 'Scrim', event: 'Scrim' }, () => { S.cache = {}; render(); });
};
// round-by-round strip: one block per counted round (pistols ringed, half-time gap)
const ROUND_END = { elim: 'Elimination', det: 'Spike detonated', defuse: 'Spike defused', time: 'Time ran out', ff: 'Surrender' };
function roundStrip(rounds) {
  const rs = Array.isArray(rounds) ? rounds : [];
  if (!rs.length) return '';
  return '<span class="rstrip">' + rs.map((r, i) => (i === 12 ? '<span class="rgap"></span>' : '') +
    '<i class="r ' + (r.w ? 'w' : 'l') + (i === 0 || i === 12 ? ' p' : '') + (r.side === 'A' ? ' atk' : ' def') + '" title="' +
    esc('R' + (r.n || i + 1) + ' · ' + (r.side === 'A' ? 'Attack' : 'Defense') + ' · ' + (r.w ? 'Won' : 'Lost') + (r.end ? ' · ' + (ROUND_END[r.end] || r.end) : '') + (i === 0 || i === 12 ? ' · Pistol' : '')) + '"></i>').join('') + '</span>';
}
function gamesPanel(matches, edit) {
  const list = matches.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || b.id - a.id);
  const maps = Array.from(new Set(list.map(m => m.map))).sort();
  const side = (w, l) => w == null && l == null ? '–' : (Number(w) || 0) + '–' + (Number(l) || 0);
  return '<div class="card panel" style="margin-top:16px"><div class="card-h"><h2>Logged games <span class="muted small">' + list.length + '</span></h2>' +
    '<select id="gmap" style="width:auto;padding:5px 8px"><option value="">All maps</option>' + maps.map(m => '<option>' + esc(m) + '</option>').join('') + '</select></div>' +
    (edit ? '<p class="small muted" style="margin-top:-6px">Fix a score, map or opponent with Edit. Changes update every map card above.</p>' : '') +
    '<div class="tablewrap" id="games"><table><thead><tr><th>Date</th><th>Opponent</th><th>Map</th><th class="num">Score</th><th>Rounds</th><th>Type</th><th class="num">Atk</th><th class="num">Def</th><th class="num">Pistols</th><th></th>' + (edit ? '<th></th>' : '') + '</tr></thead><tbody>' +
    list.map(m => '<tr data-map="' + esc(String(m.map).toLowerCase()) + '"><td>' + (m.date ? fmtDate(m.date) : '–') + '</td><td>' + esc(m.opponent || '–') + '</td><td><b>' + esc(m.map) + '</b></td>' +
      '<td class="num"><span class="fdot ' + (isWin(m) ? 'w' : 'l') + '"></span> ' + (Number(m.rounds_won) || 0) + '–' + (Number(m.rounds_lost) || 0) + '</td><td>' + (roundStrip(m.rounds) || '<span class="muted small">–</span>') + '</td><td>' + esc(matchType(m)) + (m.source === 'riot' ? ' <span class="pill blue" title="Imported from Riot: exact rounds and player stats">Riot</span>' : '') + '</td>' +
      '<td class="num">' + side(m.atk_won, m.atk_lost) + '</td><td class="num">' + side(m.def_won, m.def_lost) + '</td><td class="num">' + (m.pistols_won == null ? '–' : m.pistols_won + '/2') + '</td><td>' + gameVodLink(m) + '</td>' +
      (edit ? '<td class="num" style="white-space:nowrap"><button class="btn small ghost" data-gedit="' + m.id + '">Edit</button> <button class="btn small ghost danger-t" data-gdel="' + m.id + '">Delete</button></td>' : '') + '</tr>').join('') +
    '</tbody></table></div></div>';
}
function bestOnMap(rows) {
  const by = new Map(); rows.forEach(r => { const n = normName(r.player); if (!n) return; if (!by.has(n)) by.set(n, { name: String(r.player).replace(/\s*\*\s*trial\s*$/i, ''), k: 0, d: 0 }); const x = by.get(n); x.k += Number(r.kills) || 0; x.d += Number(r.deaths) || 0; });
  const list = Array.from(by.values()).filter(x => x.k + x.d > 0).map(x => Object.assign(x, { kd: x.d ? x.k / x.d : x.k })).sort((a, b) => b.kd - a.kd);
  return list[0] || null;
}

// ---- Game plans
const PLAN_SECTIONS = [['their_tendencies', 'Their tendencies'], ['comp', 'Our comp'], ['attack_plan', 'Attack plan'], ['defense_plan', 'Defense plan'], ['pistols', 'Pistol rounds'], ['anti_strat', 'Anti-strat'], ['notes', 'Notes']];
function newPlanFrom(s) {
  editRow('game_plans', { opponent: s.opponent, match_date: isoOf(new Date(s.starts_at)), maps: s.maps, scrim_id: s.id, published: true }, () => { S.cache = {}; render(); });
}
PAGES.plans = async function (el) {
  const id = Number(location.hash.split('/')[2]) || null;
  const coach = isStaff();
  const plans = await db.list('game_plans', { order: 'match_date', asc: false, limit: 500 });
  if (id) return planDetail(el, plans.find(p => p.id === id));
  const today = todayISO();
  const up = plans.filter(p => !p.match_date || String(p.match_date).slice(0, 10) >= today).reverse(), old = plans.filter(p => !up.includes(p));
  const card = p => '<a class="plancard" href="#/plans/' + p.id + '"><div class="row spread"><div class="t">vs ' + esc(p.opponent) + '</div>' + (!p.published ? '<span class="pill purple">Draft</span>' : '') + '</div>' +
    '<div class="row small" style="gap:6px;margin-top:6px">' + (p.match_date ? '<span class="muted">' + fmtDate(p.match_date) + ' · ' + relDays(p.match_date + 'T12:00:00') + '</span>' : '<span class="muted">No date</span>') +
    mapList(p.maps).map(m => '<span class="pill">' + esc(m) + '</span>').join('') + '</div>' +
    '<div class="small muted" style="margin-top:8px">' + PLAN_SECTIONS.filter(s => p[s[0]]).map(s => s[1]).join(' · ') + '</div></a>';
  el.innerHTML = '<div class="page-h"><div><h1>Game plans</h1><p class="muted">One page per opponent: how they play, our comp, our plan, and what to do if it goes wrong. Read it before the match.</p></div>' +
    (coach ? '<button class="btn small" id="newplan">New game plan</button>' : '') + '</div>' +
    '<h2>Coming up</h2>' + (up.length ? '<div class="plangrid">' + up.map(card).join('') + '</div>' : empty(coach ? 'No game plans yet. Make one from a booked scrim (Schedule) or with “New game plan”.' : 'No game plans for upcoming matches yet.')) +
    (old.length ? '<h2 style="margin-top:22px">Past</h2><div class="plangrid">' + old.map(card).join('') + '</div>' : '');
  if ($('#newplan')) $('#newplan').onclick = () => editRow('game_plans', { published: true }, () => { S.cache = {}; render(); });
};
async function planDetail(el, p) {
  if (!p) { el.innerHTML = empty('That game plan isn\'t here any more.', '<a class="btn small" href="#/plans">All game plans</a>'); return; }
  const coach = isStaff();
  const [scout, comps, matches, scrims, team] = await Promise.all([can('scouting') ? cached('opponent_scouting') : [], can('scouting') ? cached('comp_notes') : [], can('team_stats') ? cached('matches') : [], p.scrim_id ? listScrims() : [], teamPlayers()]);
  const sc = scout.filter(r => sameOpp(r.opponent, p.opponent)), cn = comps.filter(r => sameOpp(r.team, p.opponent));
  const vs = matches.filter(m => sameOpp(m.opponent, p.opponent));
  const scrim = scrims.find(s => s.id === p.scrim_id);
  const maps = mapList(p.maps);
  const lineupMaps = maps.length ? maps : Object.keys(p.starting_lineup || {}).length ? Object.keys(p.starting_lineup) : MAPS;
  let lineupMap = lineupMaps[0];
  const lineupPlayers = team.players.filter(x => !x.bench);
  const savedFive = map => (p.starting_lineup || {})[map] || [];
  const savedAgents = map => (p.agent_comps || {})[map] || [];
  const lineupView = map => { const five = savedFive(map), agents = savedAgents(map); return five.length === 5 ? '<div class="match-five">' + five.map((x, i) => '<div class="match-slot-view"><span class="slot-n">' + (i + 1) + '</span><b>' + esc(x.player || 'Player') + '</b><span class="pill">' + esc(agents[i] || x.agent || 'Agent TBD') + '</span>' + (x.role ? '<small class="muted">' + esc(x.role) + '</small>' : '') + '</div>').join('') + '</div>' : '<p class="muted small">No starting five saved for ' + esc(map) + ' yet.</p>'; };
  const lineupFields = map => {
    const five = savedFive(map), agents = savedAgents(map);
    return Array.from({ length: 5 }, (_, i) => {
      const slot = five[i] || {}, agent = agents[i] || slot.agent || '';
      return '<div class="match-slot"><span class="slot-n">' + (i + 1) + '</span><label class="f grow"><span>Player</span><select data-lineup-player="' + i + '"><option value="">Choose player</option>' +
        lineupPlayers.map(x => '<option value="' + esc(x.key) + '"' + (slot.player_key === x.key ? ' selected' : '') + '>' + esc(x.name) + (x.role ? ' · ' + esc(x.role) : '') + '</option>').join('') + '</select></label>' +
        '<label class="f grow"><span>Agent</span><select data-lineup-agent="' + i + '"><option value="">Choose agent</option>' + AGENTS.map(a => '<option' + (a === agent ? ' selected' : '') + '>' + esc(a) + '</option>').join('') + '</select></label></div>';
    }).join('');
  };
  const lineupPanel = () => {
    const view = lineupView(lineupMap);
    return '<section class="card panel match-lineup-panel"><div class="card-h"><div><h2>Starting five &amp; agent composition</h2><p class="small muted">Assign one active roster player and one agent to each slot for each map.</p></div>' +
      (coach ? '<span class="pill purple">Coach edit</span>' : '') + '</div>' +
      '<label class="f match-map-select"><span>Map</span><select id="lineup-map">' + lineupMaps.map(m => '<option' + (m === lineupMap ? ' selected' : '') + '>' + esc(m) + '</option>').join('') + '</select></label>' +
      (coach ? '<div id="lineup-fields">' + lineupFields(lineupMap) + '</div><div class="row"><button class="btn small" id="save-lineup">Save starting five</button><span class="small muted">Saved to this game plan for the whole team.</span></div>' : '<div id="lineup-fields">' + view + '</div>') +
      '</section>';
  };
  const intel = [];
  if (vs.length) { const st = mapStats(vs); intel.push(panel('Our record vs them', '', '<div class="mini-kpis">' + kpi(st.w + '–' + st.l, 'Maps') + kpi(pct(st.rp), 'Rounds') + '</div>' +
    vs.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 6).map(m => '<div class="small row" style="gap:8px"><span class="fdot ' + (isWin(m) ? 'w' : 'l') + '"></span><b>' + esc(m.map) + '</b> ' + m.rounds_won + '–' + m.rounds_lost + '<span class="muted">' + (m.date ? fmtDate(m.date) : '') + '</span></div>').join(''))); }
  if (maps.length && can('team_stats')) intel.push(panel('Our form on these maps', '<a class="small" href="#/maps">Map pool →</a>', maps.map(m => { const st = mapStats(matches.filter(x => String(x.map).toLowerCase() === m.toLowerCase()));
    return '<div class="row small" style="gap:8px;margin:4px 0"><b style="min-width:80px">' + esc(m) + '</b>' + (st.n ? '<span>' + pct(st.wp) + ' win</span><span class="muted">' + st.w + '–' + st.l + ' · atk ' + pct(st.ap) + ' · def ' + pct(st.dp) + '</span>' : '<span class="muted">not played yet</span>') + '</div>'; }).join('')));
  if (sc.length) intel.push(panel('Scouting notes', '<a class="small" href="#/scouting">All →</a>', sc.map(r => '<div class="scout"><div class="row small" style="gap:6px">' + (r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '') + (r.date ? '<span class="muted">' + fmtDate(r.date) + '</span>' : '') + '</div>' +
    [['veto', 'Veto'], ['fav_attack_site', 'Favourite attack site'], ['defense_setup', 'Defense setup'], ['pistol_plan', 'Pistol plan'], ['after_losing', 'After losing a round'], ['star_player', 'Star player'], ['weakness', 'Weakness to attack']]
      .filter(k => r[k[0]]).map(k => '<div class="small"><span class="muted">' + k[1] + ':</span> ' + inlineMd(r[k[0]]) + '</div>').join('') + '</div>').join('')));
  if (cn.length) intel.push(panel('Comps they ran', '', cn.map(r => '<div class="small" style="margin:4px 0"><b>' + [r.a1, r.a2, r.a3, r.a4, r.a5].filter(Boolean).map(esc).join(', ') + '</b>' + (r.map ? ' <span class="pill">' + esc(r.map) + '</span>' : '') + (r.weaknesses ? '<div class="muted">' + inlineMd(r.weaknesses) + '</div>' : '') + '</div>').join('')));
  const secs = PLAN_SECTIONS.filter(s => p[s[0]]);
  el.innerHTML = '<div class="page-h"><div><a href="#/plans" class="small">← All game plans</a><h1 style="margin-top:6px">Game plan vs ' + esc(p.opponent) + '</h1>' +
    '<div class="row small" style="gap:6px">' + (p.match_date ? '<span class="muted">' + fmtDate(p.match_date) + ' · ' + relDays(p.match_date + 'T12:00:00') + '</span>' : '') + (scrim ? '<span class="muted">' + esc(fmtWhen(scrim.starts_at)) + '</span>' : '') +
    maps.map(m => '<span class="pill">' + esc(m) + '</span>').join('') + (!p.published ? '<span class="pill purple">Draft — players can\'t see this yet</span>' : '') + '</div></div>' +
    (coach ? '<div class="row"><button class="btn small ghost" id="pub">' + (p.published ? 'Hide from players' : 'Publish to players') + '</button><button class="btn small" id="pedit">Edit</button><button class="btn small danger" id="pdel">Delete</button></div>' : '') + '</div>' +
    '<div class="plan-grid"><div class="col">' + (secs.length ? secs.map(s => panel(s[1], '', '<div class="md">' + md(p[s[0]]) + '</div>')).join('') : empty('This plan is empty so far.' + (coach ? ' Click Edit to fill it in.' : ''))) + '</div>' +
    '<div class="col">' + (intel.length ? intel.join('') : panel('Intel', '', '<p class="muted small">No scouting notes or past games vs ' + esc(p.opponent) + ' yet. Scouting notes with the same opponent name show up here automatically.</p>')) + '</div></div>' + lineupPanel();
  $('#lineup-map').onchange = e => { lineupMap = e.target.value; $('#lineup-fields').innerHTML = coach ? lineupFields(lineupMap) : lineupView(lineupMap); };
  if (coach) {
    $('#save-lineup').onclick = async () => {
      const selected = Array.from({ length: 5 }, (_, i) => {
        const key = $('[data-lineup-player="' + i + '"]', el).value;
        const agent = $('[data-lineup-agent="' + i + '"]', el).value;
        const player = lineupPlayers.find(x => x.key === key);
        return player && agent ? { player_key: player.key, player: player.name, role: player.role || null } : null;
      });
      const agents = Array.from({ length: 5 }, (_, i) => $('[data-lineup-agent="' + i + '"]', el).value);
      if (selected.some(x => !x) || agents.some(x => !x)) { toast('Choose five players and five agents before saving.'); return; }
      if (new Set(selected.map(x => x.player_key)).size !== 5) { toast('Each starting slot must use a different player.'); return; }
      const starting = Object.assign({}, p.starting_lineup || {});
      const compsByMap = Object.assign({}, p.agent_comps || {});
      starting[lineupMap] = selected;
      compsByMap[lineupMap] = agents;
      try {
        await db.update('game_plans', p.id, { starting_lineup: starting, agent_comps: compsByMap });
        p.starting_lineup = starting; p.agent_comps = compsByMap;
        toast('Starting five and agent composition saved for ' + lineupMap);
        await planDetail(el, p);
      } catch (err) { toast('Could not save lineup: ' + err.message); }
    };
    $('#pedit').onclick = () => editRow('game_plans', p, () => { S.cache = {}; render(); });
    $('#pub').onclick = async () => { await db.update('game_plans', p.id, { published: !p.published }); toast(p.published ? 'Hidden from players' : 'Published'); render(); };
    $('#pdel').onclick = async () => { if (!confirm('Delete this game plan?')) return; await db.remove('game_plans', p.id); location.hash = '#/plans'; };
  }
}


 
// ---- Match preparation command center
PAGES.prep = async function (el) {
  const coach = isStaff();
  const [scrim, plans, scouting, comps, matches, pool, lineupRows, team] = await Promise.all([
    nextScrim().catch(() => null),
    can('scouting') ? db.list('game_plans', { order: 'match_date', asc: true, limit: 300 }) : [],
    can('scouting') ? cached('opponent_scouting') : [],
    can('scouting') ? cached('comp_notes') : [],
    can('team_stats') ? cached('matches') : [],
    can('team_stats') ? db.list('map_pool', { limit: 100 }) : [],
    can('playbook') ? db.list('lineups', { order: 'created_at', asc: false, limit: 1000 }) : [],
    teamPlayers()
  ]);
  const opponent = scrim && scrim.opponent ? String(scrim.opponent) : '';
  const plan = (scrim && plans.find(p => p.scrim_id === scrim.id)) ||
    (opponent && plans.find(p => sameOpp(p.opponent, opponent))) ||
    plans.find(p => p.match_date && String(p.match_date).slice(0, 10) >= todayISO()) || null;
  const scoutRows = opponent ? scouting.filter(s => sameOpp(s.opponent, opponent)) : [];
  const compRows = opponent ? comps.filter(s => sameOpp(s.team, opponent)) : [];
  const h2h = opponent ? matches.filter(m => sameOpp(m.opponent, opponent)) : [];
  const maps = mapList((scrim && scrim.maps) || (plan && plan.maps) || '');
  const activePlayers = team.players.filter(p => !p.bench);
  const vetoState = localStore('th_veto') || {};
  const vetoMatches = !!(opponent && sameOpp(vetoState.opp, opponent));
  const ready = [
    { label: 'Opponent scouting', done: scoutRows.length > 0, href: '#/scouting', detail: scoutRows.length ? scoutRows.length + ' report(s) saved' : 'No opponent report linked yet' },
    { label: 'Game plan', done: !!plan, href: '#/plans', detail: plan ? 'Plan ' + (plan.published ? 'published' : 'draft') : 'No plan linked to this match' },
    isStaff() && { label: 'Map veto', done: vetoMatches && (vetoState.steps || []).length > 0, href: '#/veto', detail: vetoMatches && (vetoState.steps || []).length ? 'Veto progress saved for this opponent on this device' : 'No veto progress for this opponent on this device' },
    { label: 'Agent compositions', done: maps.length > 0 && !!plan && maps.every(m => ((plan.agent_comps || {})[m] || []).length === 5), href: '#/plans' + (plan ? '/' + plan.id : ''), detail: plan && Object.keys(plan.agent_comps || {}).length ? Object.keys(plan.agent_comps).length + ' map composition(s) saved' : 'No five-agent compositions saved' },
    { label: 'Starting five', done: maps.length > 0 && !!plan && maps.every(m => ((plan.starting_lineup || {})[m] || []).length === 5), href: '#/plans' + (plan ? '/' + plan.id : ''), detail: plan && Object.keys(plan.starting_lineup || {}).length ? Object.keys(plan.starting_lineup).length + ' map lineup(s) saved' : 'No starting five saved' },
    { label: 'Utility lineups', done: maps.length > 0 && maps.every(m => lineupRows.some(x => String(x.map || '').toLowerCase() === m.toLowerCase())), href: '#/lineups', detail: lineupRows.length ? lineupRows.length + ' lineup(s) in library' : 'No lineups saved' }
  ];
  ready.splice(0, ready.length, ...ready.filter(Boolean));
  const done = ready.filter(x => x.done).length;
  const linkCard = (href, title, desc, action) => '<a class="prep-link" href="' + href + '"><div><b>' + title + '</b><p class="small muted">' + desc + '</p></div><span>' + action + ' →</span></a>';
  const opponentLabel = opponent ? 'vs ' + esc(opponent) : 'No upcoming opponent';
  const mapStatsHtml = maps.length ? maps.map(m => {
    const rows = matches.filter(x => String(x.map || '').toLowerCase() === m.toLowerCase());
    const w = rows.filter(isWin).length, l = rows.length - w;
    return '<div class="prep-map"><b>' + esc(m) + '</b><span>' + (rows.length ? w + '–' + l + ' · ' + pct(w / rows.length) : 'No results logged') + '</span></div>';
  }).join('') : '<p class="muted small">Add maps to the upcoming scrim or game plan to see map-specific preparation here.</p>';
  el.innerHTML = '<div class="page-h"><div><div class="eyebrow">Team operations</div><h1>Match preparation center</h1><p class="muted">One place to prepare the opponent, map veto, comps, utility, and match-day plan.</p></div>' +
    (coach ? '<a class="btn small" href="#/plans">Create game plan</a>' : '') + '</div>' +
    '<section class="prep-hero"><div><div class="eyebrow">Next scheduled match</div><h2>' + opponentLabel + '</h2><p class="muted">' +
      (scrim ? esc(fmtWhen(scrim.starts_at)) + (scrim.format ? ' · ' + esc(scrim.format) : '') : 'No upcoming planned scrim found. Add one in Schedule to build a match-specific checklist.') +
      '</p><div class="row" style="gap:7px;margin-top:12px">' + maps.map(m => '<span class="pill">' + esc(m) + '</span>').join('') + '</div></div>' +
      '<div class="prep-progress"><b>' + done + '/' + ready.length + '</b><span>prep areas ready</span><div class="bar"><div style="width:' + Math.round(done / ready.length * 100) + '%"></div></div></div></section>' +
    '<div class="kpis">' + kpi(activePlayers.length, 'Active roster') + kpi(plan ? 'Ready' : 'Missing', 'Game plan') + kpi(scoutRows.length, 'Scouting reports') + kpi(h2h.length, 'Past maps vs opponent') + '</div>' +
    '<div class="prep-grid"><section class="card panel"><div class="card-h"><h2>Preparation checklist</h2><span class="small muted">' + done + ' of ' + ready.length + ' complete</span></div>' +
      '<div class="prep-checks">' + ready.map(x => '<a class="prep-check" href="' + x.href + '"><span class="prep-check-icon ' + (x.done ? 'done' : '') + '">' + (x.done ? '✓' : '•') + '</span><span class="grow"><b>' + x.label + '</b><small>' + x.detail + '</small></span><span class="muted">→</span></a>').join('') + '</div></section>' +
      '<section class="card panel"><div class="card-h"><h2>Match-day tools</h2></div><div class="prep-tools">' +
        (isStaff() ? linkCard('#/veto', 'Map veto simulator', 'Build a BO1 or BO3 veto using map results and opponent intel.', 'Open') : '') +
        linkCard('#/comps', 'Agent comp checker', 'Review saved compositions and counter notes.', 'Open') +
        linkCard('#/lineups', 'Utility lineup library', 'Find map, agent, side, and site-specific utility.', 'Open') +
        linkCard('#/live', 'Live match mode', 'Round score, timeout cards, and the active game plan.', 'Open') +
        linkCard('#/scouting', 'Opponent scouting', 'Track tendencies, star players, weaknesses, and pistol plans.', 'Open') +
        linkCard('#/plans', 'Game plans', 'Publish the match plan and anti-strat for players.', 'Open') +
      '</div></section></div>' +
    '<section class="card panel"><div class="card-h"><h2>Map preparation</h2><a class="small" href="#/maps">Full map pool →</a></div><div class="prep-maps">' + mapStatsHtml + '</div></section>' +
    (opponent && h2h.length ? '<section class="card panel"><div class="card-h"><h2>Head-to-head vs ' + esc(opponent) + '</h2><span class="small muted">' + h2h.length + ' map(s) logged</span></div>' +
      '<div class="tablewrap"><table><thead><tr><th>Date</th><th>Map</th><th>Score</th><th>Result</th></tr></thead><tbody>' +
      h2h.slice().sort((a,b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0,8).map(m => '<tr><td>' + (m.date ? fmtDate(m.date) : '—') + '</td><td>' + esc(m.map || '—') + '</td><td>' + esc(m.rounds_won) + '–' + esc(m.rounds_lost) + '</td><td><span class="pill ' + (isWin(m) ? 'green' : 'red') + '">' + (isWin(m) ? 'Win' : 'Loss') + '</span></td></tr>').join('') +
      '</tbody></table></div></section>' : '') +
    '<p class="small muted">Preparation status is based on saved Team Hub records. Veto progress is currently stored in this browser; the other modules use your team database and existing permissions.</p>';
};

// ---- Work on: is the mistake coming back?
function workTrack(w) {
  const seen = Array.isArray(w.seen) ? w.seen : [];
  const dates = [w.date].concat(seen.map(s => s.date)).filter(Boolean).map(d => String(d).slice(0, 10)).sort();
  const last = dates[dates.length - 1] || null;
  const fixedAt = w.fixed_at ? String(w.fixed_at).slice(0, 10) : null;
  return { times: Math.max(1, dates.length), dates: dates, last: last, fixedAt: fixedAt, cameBack: !!w.came_back, cleanSince: w.status === 'Fixed' && fixedAt && !(last > fixedAt) };
}
function workProgressHtml(w) {
  const t = workTrack(w);
  const bits = [];
  if (t.cameBack) bits.push('<span class="pill red">Came back</span>');
  if (t.times > 1) bits.push('<span class="pill ' + (t.times >= 3 ? 'red' : 'yellow') + '">Seen ' + t.times + '×</span>');
  const dots = t.dates.length > 1 ? '<span class="tdots">' + t.dates.map(d => '<span class="fdot l" title="' + esc(fmtDate(d)) + '"></span>').join('') + (t.cleanSince ? '<span class="fdot w" title="Fixed"></span>' : '') + '</span>' : '';
  const txt = t.cleanSince ? 'Fixed ' + fmtDate(t.fixedAt) + ' · not seen since ✓' : t.times > 1 && t.last ? 'Last seen ' + relDays(t.last + 'T12:00:00') : '';
  if (!bits.length && !txt) return '';
  return '<div class="wprog row small">' + bits.join('') + dots + (txt ? '<span class="muted">' + txt + '</span>' : '') + '</div>';
}
function seenAgain(w, refresh) {
  openModal('<h2>Seen again</h2><p class="small muted">Log that this mistake showed up again. ' + (w.status === 'Fixed' ? 'It\'s marked fixed, so it will reopen and be flagged “Came back”.' : 'The player sees how often it keeps happening.') + '</p>' +
    '<div class="quote small" style="margin-bottom:12px">' + inlineMd(w.issue || '') + '</div><form id="sa"><label class="f"><span>Date</span><input type="date" name="date" value="' + todayISO() + '" required></label>' +
    '<label class="f"><span>Where (VOD / scrim)</span><input name="source" placeholder="e.g. Scrim vs Night Owls, Lotus"></label><div class="row"><button class="btn">Save</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>', m => {
    $('#sa', m).onsubmit = async e => {
      e.preventDefault();
      const seen = (Array.isArray(w.seen) ? w.seen : []).concat([{ date: e.target.date.value, source: e.target.source.value.trim() || null }]);
      const patch = { seen: seen };
      if (w.status === 'Fixed') { patch.status = 'Open'; patch.came_back = true; }
      try { await db.update('work_on', w.id, patch); closeModal(); S.cache = {}; toast(patch.came_back ? 'Reopened — flagged as came back' : 'Logged'); refresh(); } catch (err) { toast('Error: ' + err.message); }
    };
  });
}
function workSummary(items, coach) {
  const month = addDays(todayISO(), -30);
  const fixedRecent = items.filter(w => w.status === 'Fixed' && w.fixed_at && String(w.fixed_at).slice(0, 10) >= month).length;
  const back = items.filter(w => w.came_back && w.status !== 'Fixed').length;
  const repeat = items.filter(w => w.status !== 'Fixed' && workTrack(w).times >= 3).length;
  let html = '<div class="kpis">' + kpi(items.filter(w => w.status !== 'Fixed' && w.status !== 'Working on it').length, 'Open') + kpi(items.filter(w => w.status === 'Working on it').length, 'Working on it') +
    kpi(fixedRecent, 'Fixed (30 days)') + kpi(back, 'Came back') + kpi(repeat, 'Seen 3+ times') + '</div>';
  if (coach) {
    const by = groupBy(items.filter(w => !isTeamWide(w)), 'player');
    if (by.length) html += panel('Progress by player', '', '<div class="tablewrap"><table><thead><tr><th>Player</th><th class="num">Open</th><th class="num">Working</th><th class="num">Fixed (30d)</th><th class="num">Came back</th><th>Keeps happening</th></tr></thead><tbody>' +
      by.map(([p, list]) => { const rep = list.filter(w => w.status !== 'Fixed').map(w => [w, workTrack(w).times]).sort((a, b) => b[1] - a[1])[0];
        return '<tr><td><a href="#/workon/' + encodeURIComponent(p) + '"><b>' + esc(p) + '</b></a></td><td class="num">' + list.filter(w => w.status !== 'Fixed' && w.status !== 'Working on it').length + '</td><td class="num">' + list.filter(w => w.status === 'Working on it').length +
          '</td><td class="num">' + list.filter(w => w.status === 'Fixed' && w.fixed_at && String(w.fixed_at).slice(0, 10) >= month).length + '</td><td class="num">' + list.filter(w => w.came_back && w.status !== 'Fixed').length + '</td><td class="small">' +
          (rep && rep[1] > 1 ? esc(String(rep[0].issue || '').slice(0, 70)) + ' <span class="pill ' + (rep[1] >= 3 ? 'red' : 'yellow') + '">' + rep[1] + '×</span>' : '<span class="muted">—</span>') + '</td></tr>'; }).join('') + '</tbody></table></div>');
  }
  return html;
}


// ---- Other teams (coaches & staff): read-only results, stats, VODs and comps. Map picks, plans, playbook stay private.
PAGES.explore = async function (el) {
  if (!isStaff()) { el.innerHTML = '<p>Coaches only.</p>'; return; }
  const parts = location.hash.split('/'); const tid = Number(parts[2]) || null; const tab = parts[3] || 'results';
  const { data: teams, error } = await sb.rpc('team_directory');
  if (error) { el.innerHTML = '<div class="card error">' + esc(error.message) + '</div>'; return; }
  const others = (teams || []).filter(t => t.id !== S.me.team_id);
  const note = '<p class="small muted">Read only. Each team\'s map pool &amp; picks, game plans, playbook, scouting, work-on list, check-ins and schedule stay private.</p>';
  if (!tid) {
    el.innerHTML = '<div class="page-h"><div><h1>Other teams</h1><p class="muted">Results, player stats, VOD reviews and comps from other teams using Team Hub.</p></div></div>' + note +
      (others.length ? '<div class="plangrid">' + others.map(t => '<a class="plancard" href="#/explore/' + t.id + '"><div class="row spread"><div class="t">' + esc(t.name) + '</div>' + (t.tag ? '<span class="pill">' + esc(t.tag) + '</span>' : '') + '</div>' +
        '<div class="small muted" style="margin-top:6px">' + t.players + ' player' + (t.players == 1 ? '' : 's') + ' · ' + t.maps_played + ' maps logged' + (t.last_match ? ' · last ' + fmtDate(t.last_match) : '') + '</div></a>').join('') + '</div>'
        : empty('No other teams yet.'));
    return;
  }
  const t = (teams || []).find(x => x.id === tid);
  if (!t) { el.innerHTML = empty('That team isn\'t here.', '<a class="btn small" href="#/explore">All teams</a>'); return; }
  const eq = { eq: { team_id: tid } };
  const [rosterRes, matches, ps, uu, reviews, comps] = await Promise.all([sb.rpc('team_public_roster', { tid: tid }), db.list('matches', eq), db.list('player_stats', eq), db.list('utility_usage', eq), db.list('reviews', eq), db.list('comp_notes', eq)]);
  const roster = rosterRes.data || [];
  const tabs = [['results', 'Results'], ['players', 'Players'], ['vods', 'VOD reviews'], ['comps', 'Comps']];
  let body = '';
  if (tab === 'players') {
    const names = new Map();
    roster.forEach(r => names.set(normName(r.ign || r.name), r.ign || r.name));
    ps.forEach(r => { const n = normName(r.player); if (n && !names.has(n)) names.set(n, String(r.player).replace(/\s*\*\s*trial\s*$/i, '')); });
    const rows = Array.from(names.entries()).map(([n, name]) => { const s = statsFor(ps, name); const r = roster.find(x => normName(x.ign || x.name) === n); const u = uu.filter(x => normName(x.player) === n);
      return { name: name, r: r, s: s, upr: avg(u, 'util_per_round') }; }).sort((a, b) => (b.s ? b.s.kd : -1) - (a.s ? a.s.kd : -1));
    body = rows.length ? '<div class="tablewrap"><table><thead><tr><th>Player</th><th>Role</th><th class="num">Maps</th><th class="num">K/D</th><th class="num">HS kill %</th><th class="num">First K / D</th><th class="num">Util / round</th></tr></thead><tbody>' +
      rows.map(x => '<tr><td><b>' + esc(x.name) + '</b>' + (x.r && x.r.is_igl ? ' <span class="pill yellow">IGL</span>' : '') + (x.r && x.r.status === 'Bench' ? ' <span class="pill">Bench</span>' : '') + (x.r && x.r.status === 'Coach' ? ' <span class="pill blue">Coach</span>' : '') + '</td><td>' + rolePill(x.r && x.r.role) + '</td>' +
        (x.s ? '<td class="num">' + x.s.maps + '</td><td class="num"><b>' + num(x.s.kd, 2) + '</b></td><td class="num">' + pct(x.s.hs) + '</td><td class="num">' + x.s.fk + ' / ' + x.s.fd + '</td>' : '<td class="num">–</td><td class="num">–</td><td class="num">–</td><td class="num">–</td>') +
        '<td class="num">' + num(x.upr, 1) + '</td></tr>').join('') + '</tbody></table></div>' : empty('No players or stats yet.');
  } else if (tab === 'vods') {
    body = reviews.length ? '<div class="vgrid">' + reviews.map(r => { const vi = videoInfo(r.vod);
      return '<div class="vcard">' + thumbHtml(vi) + '<div class="vb"><div class="t">' + esc(r.title || 'VOD review') + '</div><div class="row small" style="gap:6px;margin-top:6px">' + (r.date ? '<span class="muted">' + fmtDate(r.date) + '</span>' : '') + (r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '') + (r.type ? '<span class="pill">' + esc(r.type) + '</span>' : '') + '</div>' +
        (vi ? '<a class="small" href="' + esc(vi.url) + '" target="_blank" rel="noopener">▶ Watch</a>' : '') +
        (r.summary || r.body ? '<details style="margin-top:6px"><summary class="small">Notes</summary><div class="md small">' + md(r.summary || '') + md(r.body || '') + '</div></details>' : '') + '</div></div>'; }).join('') + '</div>' : empty('No VOD reviews yet.');
  } else if (tab === 'comps') {
    body = comps.length ? comps.map(r => '<div class="card" style="margin-bottom:10px"><div class="row" style="gap:6px"><b>' + esc(r.team || '') + '</b>' + (r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '') + (r.date ? '<span class="muted small">' + fmtDate(r.date) + '</span>' : '') + '</div>' +
      '<div style="margin-top:4px">' + [r.a1, r.a2, r.a3, r.a4, r.a5].filter(Boolean).map(esc).join(', ') + '</div>' + (r.result ? '<div class="small muted">' + esc(r.result) + '</div>' : '') + (r.weaknesses ? '<div class="small" style="margin-top:4px">' + inlineMd(r.weaknesses) + '</div>' : '') + '</div>').join('') : empty('No comp notes yet.');
  } else {
    const all = mapStats(matches);
    const maps = groupBy(matches.filter(m => m.map), 'map').map(([m, list]) => Object.assign({ map: m }, mapStats(list))).sort((a, b) => b.n - a.n);
    body = matches.length ? '<div class="kpis">' + kpi(all.w + '–' + all.l, 'Map record') + kpi(pct(all.wp), 'Map win %') + kpi(pct(all.rp), 'Round win %') + kpi(matches.length, 'Maps logged') + '</div>' +
      panel('By map', '', '<div class="tablewrap"><table><thead><tr><th>Map</th><th class="num">Played</th><th class="num">W–L</th><th class="num">Win %</th><th class="num">Rounds</th></tr></thead><tbody>' +
        maps.map(x => '<tr><td><b>' + esc(x.map) + '</b></td><td class="num">' + x.n + '</td><td class="num">' + x.w + '–' + x.l + '</td><td class="num">' + pct(x.wp) + '</td><td class="num">' + x.rw + '–' + x.rl + '</td></tr>').join('') + '</tbody></table></div>') +
      panel('Recent matches', '', '<div class="tablewrap"><table><thead><tr><th>Date</th><th>Event</th><th>Opponent</th><th>Map</th><th class="num">Score</th></tr></thead><tbody>' +
        matches.slice(0, 30).map(m => '<tr><td>' + (m.date ? fmtDate(m.date) : '') + '</td><td>' + esc(m.event || matchType(m)) + '</td><td>' + esc(m.opponent || '') + '</td><td>' + esc(m.map || '') + '</td><td class="num"><span class="fdot ' + (isWin(m) ? 'w' : 'l') + '"></span> ' + (m.rounds_won ?? '') + '–' + (m.rounds_lost ?? '') + '</td></tr>').join('') + '</tbody></table></div>')
      : empty('No matches logged yet.');
  }
  el.innerHTML = '<div class="page-h"><div><a href="#/explore" class="small">← Other teams</a><h1 style="margin-top:6px">' + esc(t.name) + (t.tag ? ' <span class="pill">' + esc(t.tag) + '</span>' : '') + '</h1>' +
    '<p class="muted">' + roster.filter(r => (r.status || 'Active') === 'Active').map(r => esc(r.name) + (r.role ? ' <span class="small">(' + esc(r.role) + ')</span>' : '')).join(' · ') + '</p></div></div>' + note +
    '<div class="tabs">' + tabs.map(x => '<a href="#/explore/' + tid + '/' + x[0] + '" class="' + (x[0] === tab ? 'active' : '') + '">' + x[1] + '</a>').join('') + '</div>' + body;
};


// =====================================================================
//  Live match mode, veto simulator, lineups, aim tracker, training paths,
//  comms recordings, 1-on-1 notes, public team page, ranks
// =====================================================================
const RANKS = ['Iron 1', 'Iron 2', 'Iron 3', 'Bronze 1', 'Bronze 2', 'Bronze 3', 'Silver 1', 'Silver 2', 'Silver 3', 'Gold 1', 'Gold 2', 'Gold 3',
  'Platinum 1', 'Platinum 2', 'Platinum 3', 'Diamond 1', 'Diamond 2', 'Diamond 3', 'Ascendant 1', 'Ascendant 2', 'Ascendant 3', 'Immortal 1', 'Immortal 2', 'Immortal 3', 'Radiant'];
const RANK_CLR = { Iron: '#6f7378', Bronze: '#a5733f', Silver: '#b8c0c4', Gold: '#e7b64b', Platinum: '#3fb6c8', Diamond: '#c08af2', Ascendant: '#3ec28f', Immortal: '#e2526b', Radiant: '#f5e9a8' };
function rankPill(r, small) {
  if (!r) return '';
  const c = RANK_CLR[String(r).split(' ')[0]] || '#8796a5';
  return '<span class="rankpill' + (small ? ' sm' : '') + '" style="--rk:' + c + '">' + esc(r) + '</span>';
}
function rankIdx(r) { return RANKS.indexOf(r); }
function trackerUrl(riot) { return riot && riot.includes('#') ? 'https://tracker.gg/valorant/profile/riot/' + encodeURIComponent(riot.replace('#', '#')) + '/overview' : null; }
function localStore(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
const AGENTS = ['Astra', 'Breach', 'Brimstone', 'Chamber', 'Clove', 'Cypher', 'Deadlock', 'Fade', 'Gekko', 'Harbor', 'Hush', 'Iso', 'Jett', 'KAY/O', 'Killjoy', 'Miks', 'Neon', 'Omen', 'Phoenix', 'Raze', 'Reyna', 'Sage', 'Skye', 'Sova', 'Tejo', 'Veto', 'Viper', 'Vyse', 'Waylay', 'Yoru'];

// ---------------------------------------------------------------- Ranks
// ---- Riot account link (stats pulled by the riot-sync Edge Function; the Riot ID stays private to the player)
async function riotCall(body) {
  const { data, error } = await sb.functions.invoke('riot-sync', { body: body });
  if (error) { let msg = error.message; try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) { /* keep message */ } throw new Error(msg); }
  if (data && data.error) throw new Error(data.error);
  return data || {};
}
async function riotPanel(box) {
  const { data } = await sb.from('riot_links').select('riot_name,riot_tag,region,synced_at').eq('user_id', S.me.id).maybeSingle();
  if (!data) {
    box.innerHTML = '<p class="small muted" style="margin-top:0">Link your Riot account to pull your games automatically: K/D, headshot %, first kills and deaths, trades and a grade for every game. ' +
      'Only you can see your Riot ID and your games. Your team just sees a short line under your name (rank, K/D, HS%, win %, main agents and role). No password needed.</p>' +
      '<form id="rl" class="row"><input name="rid" placeholder="Name#TAG" autocomplete="off" class="grow" required><button class="btn small">Link</button></form><p class="small error" id="rlerr"></p>';
    $('#rl', box).onsubmit = async e => { e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Linking…'; $('#rlerr', box).textContent = '';
      try { const r = await riotCall({ action: 'link', riot_id: e.target.rid.value.trim() }); toast('Linked' + (r.new_games ? ' · ' + r.new_games + ' games pulled' : '')); S.cache = {}; riotPanel(box); }
      catch (err) { $('#rlerr', box).textContent = err.message; b.disabled = false; b.textContent = 'Link'; } };
    return;
  }
  box.innerHTML = '<div class="row spread"><div><b>' + esc(data.riot_name) + '#' + esc(data.riot_tag) + '</b> <span class="pill">' + esc(String(data.region).toUpperCase()) + '</span>' +
    '<div class="small muted">Only you can see this. ' + (data.synced_at ? 'Last updated ' + new Date(data.synced_at).toLocaleString() : 'Not updated yet') + '</div></div>' +
    '<div class="row"><a class="btn small ghost" href="#/games">My games</a><button class="btn small ghost" id="rsync">Update now</button><button class="btn small ghost danger-t" id="runlink">Unlink</button></div></div>';
  $('#rsync', box).onclick = async () => { try { const r = await riotCall({ action: 'sync', force: true }); toast(r.new_games ? r.new_games + ' games updated' : 'Up to date'); S.cache = {}; riotPanel(box); } catch (err) { toast(err.message); } };
  $('#runlink', box).onclick = async () => { if (!confirm('Unlink your Riot account? Your pulled games are removed from Team Hub.')) return; try { await riotCall({ action: 'unlink' }); S.cache = {}; toast('Unlinked'); riotPanel(box); } catch (err) { toast(err.message); } };
}
function riotRowAsStats(m) {
  const hits = (Number(m.headshots) || 0) + (Number(m.bodyshots) || 0) + (Number(m.legshots) || 0);
  return { rounds: m.rounds, kills: m.kills, deaths: m.deaths, assists: m.assists, first_kills: m.first_kills, first_deaths: m.first_deaths, trades: m.trades, hs_kill_pct: hits ? m.headshots / hits : null };
}
PAGES.games = async function (el) {
  const [{ data: link }, { data: rows }, { data: mySum }] = await Promise.all([sb.from('riot_links').select('riot_name,riot_tag').eq('user_id', S.me.id).maybeSingle(), sb.from('riot_matches').select('*').eq('user_id', S.me.id).order('started_at', { ascending: false }).limit(60), sb.from('riot_summary').select('*').eq('user_id', S.me.id).maybeSingle()]);
  const list = rows || [];
  const sel = Number(location.hash.split('/')[2]) || null;
  if (sel) { const m = list.find(x => x.id === sel); return gameDetail(el, m); }
  const qOf = m => RIOT_QUEUE[m.queue] || (m.queue || '–');
  const isStd = m => RIOT_STD.includes(m.queue || '');
  const real = list.filter(isStd);
  const decided = real.filter(m => m.won != null), ag = riotAgents(mySum);
  const k = sum(real, 'kills'), d = sum(real, 'deaths'), hs = sum(real, 'headshots'), hits = hs + sum(real, 'bodyshots') + sum(real, 'legshots'), rn = sum(real, 'rounds');
  const scores = real.map(m => perfScore(riotRowAsStats(m))).filter(x => x != null);
  el.innerHTML = '<div class="page-h"><div><h1>My games</h1><p class="muted">Pulled from Riot for ' + (link ? '<b>' + esc(link.riot_name) + '#' + esc(link.riot_tag) + '</b> (only you see this list)' : 'your linked account') + '. Your team only sees your rank, K/D, HS%, win % and main agents.</p></div>' +
    '<div class="row">' + (link ? '<button class="btn small ghost" id="gsync">Update now</button>' : '<a class="btn small" href="#/account">Link Riot account</a>') + '</div></div>' +
    (!link ? empty('Link your Riot account on the Account page to see your games here.') : !list.length ? empty('No games pulled yet. Play a game, then press “Update now”.') :
      '<div class="kpis">' + (mySum && mySum.rank ? '<div class="kpi"><div class="v">' + rankPill(mySum.rank) + '</div><div class="l">Rank' + (mySum.rank_rr != null ? ' · ' + mySum.rank_rr + ' RR' : '') + (mySum.peak_rank ? ' · peak ' + esc(mySum.peak_rank) : '') + '</div></div>' : '') +
      kpi(num(d ? k / d : k, 2), 'K/D') + kpi(pct(hits ? hs / hits : null), 'Headshot %') + kpi(pct(decided.length ? decided.filter(m => m.won).length / decided.length : null), 'Win %') +
      (ag.length ? '<div class="kpi"><div class="v" style="font-size:1rem">' + ag.map(a => esc(a.agent)).join(', ') + '</div><div class="l">Main agents' + (mySum.main_role ? ' · ' + esc(mySum.main_role) : '') + '</div></div>' : '') +
      kpi(rn ? Math.round(sum(real, 'score') / rn) : '–', 'ACS') + kpi(rn ? Math.round(sum(real, 'damage') / rn) : '–', 'ADR') +
      kpi(sum(real, 'first_kills') + ' / ' + sum(real, 'first_deaths'), 'First kills / deaths') + kpi(sum(real, 'trades'), 'Trade kills') +
      (scores.length ? '<div class="kpi"><div class="v">' + gradePill(null, scores.reduce((a, b) => a + b, 0) / scores.length) + '</div><div class="l">Average grade</div></div>' : '') + kpi(real.length, 'Games') + '</div>' +
      '<div class="tablewrap"><table><thead><tr><th>Date</th><th>Mode</th><th>Map</th><th>Agent</th><th>Result</th><th class="num">K / D / A</th><th class="num">K/D</th><th class="num">HS %</th><th class="num">ACS</th><th class="num">ADR</th><th class="num">First K / D</th><th class="num">Trades</th><th class="num">Grade</th></tr></thead><tbody>' +
      list.map(m => { const st = riotRowAsStats(m); return '<tr class="clickrow" data-g="' + m.id + '"><td>' + (m.started_at ? fmtDate(String(m.started_at).slice(0, 10)) : '–') + '</td><td>' + esc(qOf(m)) + '</td><td><b>' + esc(m.map || '–') + '</b></td><td>' + esc(m.agent || '–') + '</td>' +
        '<td>' + (m.won == null ? '–' : '<span class="pill ' + (m.won ? 'green' : 'red') + '">' + (m.won ? 'W' : 'L') + ' ' + (m.rounds_won ?? '') + '–' + (m.rounds_lost ?? '') + '</span>') + '</td>' +
        '<td class="num">' + m.kills + ' / ' + m.deaths + ' / ' + m.assists + '</td><td class="num"><b>' + num(m.deaths ? m.kills / m.deaths : m.kills, 2) + '</b></td><td class="num">' + pct(st.hs_kill_pct) + '</td>' +
        '<td class="num">' + (m.rounds ? Math.round(m.score / m.rounds) : '–') + '</td><td class="num">' + (m.rounds ? Math.round(m.damage / m.rounds) : '–') + '</td><td class="num">' + m.first_kills + ' / ' + m.first_deaths + '</td><td class="num">' + m.trades + '</td><td class="num">' + (!isStd(m) ? '–' : gradePill(st)) + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="small muted">Stats at the top count 5v5 games only (no deathmatch, team deathmatch or arcade). HS % = headshots out of all hits. Trades = kills within 3 s of a teammate dying to that enemy. Grade = performance score (an even game is about a C/C+).</p>');
  $$('[data-g]', el).forEach(tr => tr.onclick = () => { location.hash = '#/games/' + tr.dataset.g; });
  if ($('#gsync')) $('#gsync').onclick = async () => { const b = $('#gsync'); b.disabled = true; b.textContent = 'Updating…'; try { const r = await riotCall({ action: 'sync', force: true }); toast(r.new_games ? r.new_games + ' games updated' : 'Up to date'); S.cache = {}; render(); } catch (err) { toast(err.message); b.disabled = false; b.textContent = 'Update now'; } };
};
function gameDetail(el, m) {
  if (!m) { el.innerHTML = empty('That game isn\'t here any more.', '<a class="btn small" href="#/games">My games</a>'); return; }
  const ps = ((m.detail || {}).players || []).slice().sort((a, b) => String(a.team).localeCompare(String(b.team)) || (b.s || 0) - (a.s || 0));
  const mine = ps.find(p => p.me); const myTeam = mine ? mine.team : null;
  const rows = t => ps.filter(p => (p.team === myTeam) === t).map(p => '<tr' + (p.me ? ' style="background:var(--accent-soft)"' : '') + '><td><b>' + esc(p.n || '') + '</b></td><td>' + esc(p.agent || '') + '</td><td class="num">' + (m.rounds ? Math.round((p.s || 0) / m.rounds) : '–') + '</td><td class="num">' + p.k + ' / ' + p.d + ' / ' + p.a + '</td></tr>').join('');
  el.innerHTML = '<div class="page-h"><div><a href="#/games" class="small">← My games</a><h1 style="margin-top:6px">' + esc(m.map || 'Game') + ' · ' + esc(m.agent || '') + '</h1><p class="muted">' + (m.started_at ? new Date(m.started_at).toLocaleString() : '') + ' · ' + esc(m.queue || '') + (m.won == null ? '' : ' · ' + (m.won ? 'Win ' : 'Loss ') + m.rounds_won + '–' + m.rounds_lost) + '</p></div></div>' +
    scrimStatsPanel([Object.assign({ player: 'You', agent: m.agent, map: m.map, hs_kills: m.headshots, kills: m.kills, deaths: m.deaths, assists: m.assists, first_kills: m.first_kills, first_deaths: m.first_deaths, trades: m.trades, traded_deaths: m.traded_deaths, rounds: m.rounds }, { hs_kill_pct: riotRowAsStats(m).hs_kill_pct })], 'Your game') +
    (ps.length ? panel('Scoreboard', '', '<div class="tablewrap"><table><thead><tr><th>Your team</th><th>Agent</th><th class="num">ACS</th><th class="num">K / D / A</th></tr></thead><tbody>' + rows(true) + '</tbody></table></div><div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>Enemy team</th><th>Agent</th><th class="num">ACS</th><th class="num">K / D / A</th></tr></thead><tbody>' + rows(false) + '</tbody></table></div>') : '');
}
async function rankForm(box, after) {
  const me = S.me;
  box.innerHTML = '<form id="rk" class="stack"><label class="f"><span>Riot ID <span class="muted">(optional, shown to your team for the tracker.gg link)</span></span><input name="riot" placeholder="Name#TAG" value="' + esc(me.riot_id || '') + '"></label>' +
    '<div class="row"><label class="f grow"><span>Current rank</span><select name="rank"><option value="">—</option>' + RANKS.map(r => '<option' + (r === me.rank ? ' selected' : '') + '>' + r + '</option>').join('') + '</select></label>' +
    '<label class="f"><span>RR</span><input name="rr" inputmode="numeric" style="width:80px" value="' + esc(me.rank_rr == null ? '' : me.rank_rr) + '"></label></div>' +
    '<label class="f"><span>Peak rank</span><select name="peak"><option value="">—</option>' + RANKS.map(r => '<option' + (r === me.peak_rank ? ' selected' : '') + '>' + r + '</option>').join('') + '</select></label>' +
    '<div class="row"><button class="btn small">Save rank</button>' + (trackerUrl(me.riot_id) ? '<a class="small" href="' + esc(trackerUrl(me.riot_id)) + '" target="_blank" rel="noopener">Check on tracker.gg →</a>' : '') + '</div>' +
    '<p class="small muted" style="margin:0">Update it whenever your rank changes. Your history shows on the Team page.</p></form>';
  $('#rk', box).onsubmit = async e => {
    e.preventDefault(); const f = e.target;
    const rr = f.rr.value === '' ? null : parseInt(f.rr.value, 10);
    const { error } = await sb.rpc('set_my_rank', { p_riot_id: f.riot.value.trim(), p_rank: f.rank.value, p_rr: isNaN(rr) ? null : rr, p_peak: f.peak.value });
    if (error) { toast(error.message); return; }
    toast('Rank saved'); await loadMe(); S.cache = {}; if (after) after();
  };
}
async function ranksTab() {
  const [team, hist] = await Promise.all([teamPlayers(), db.list('rank_history', { order: 'date', asc: true, limit: 2000 })]);
  const rows = team.players.filter(p => p.user_id).map(p => ({ p: p, h: hist.filter(h => h.user_id === p.user_id) })).sort((a, b) => rankIdx(b.p.rank) - rankIdx(a.p.rank));
  const spark = h => { if (h.length < 2) return ''; const w = 120, hgt = 28, xs = h.map((x, i) => i / (h.length - 1) * w), ys = h.map(x => hgt - (Math.max(0, rankIdx(x.rank)) + (x.rr || 0) / 100) / RANKS.length * hgt);
    return '<svg width="' + w + '" height="' + hgt + '" class="spark"><polyline fill="none" stroke="var(--accent-2)" stroke-width="2" points="' + xs.map((x, i) => x.toFixed(1) + ',' + ys[i].toFixed(1)).join(' ') + '"/></svg>'; };
  return (S.me.rank || S.me.riot_id ? '' : '<div class="card alert" style="margin-bottom:12px"><b>Add your rank</b><span class="small muted">Account → Rank, so it shows here and on your player card.</span></div>') +
    (rows.length ? '<div class="tablewrap"><table><thead><tr><th>Player</th><th>Current</th><th>Peak</th><th>Riot ID</th><th>Trend</th><th>Updated</th></tr></thead><tbody>' +
      rows.map(x => '<tr><td><div class="row" style="gap:8px;flex-wrap:nowrap">' + avatar(x.p, 26) + '<b>' + esc(x.p.name) + '</b> ' + rolePill(x.p.role) + '</div></td><td>' + (x.p.rank ? rankPill(x.p.rank) + (x.p.rank_rr != null ? ' <span class="small muted">' + x.p.rank_rr + ' RR</span>' : '') : '<span class="muted small">not set</span>') + '</td>' +
        '<td>' + rankPill(x.p.peak_rank, true) + '</td><td class="small">' + (x.p.riot_id ? (trackerUrl(x.p.riot_id) ? '<a href="' + esc(trackerUrl(x.p.riot_id)) + '" target="_blank" rel="noopener">' + esc(x.p.riot_id) + '</a>' : esc(x.p.riot_id)) : '<span class="muted">—</span>') + '</td>' +
        '<td>' + spark(x.h) + '</td><td class="small muted">' + (x.p.rank_updated ? fmtDate(x.p.rank_updated) : '—') + '</td></tr>').join('') + '</tbody></table></div>' : empty('No players have joined the app yet.')) +
    '<p class="small muted">Players set their own Riot ID and rank in Account. Riot doesn\'t let apps read ranks automatically without an approved API key, so the tracker.gg link is there to double-check.</p>';
}

// ---------------------------------------------------------------- Live match mode
const DEFAULT_CARDS = [
  { category: 'Mid-round', title: 'Slow it down', body: 'Default, take info, don\'t give free picks. Hit with 40 seconds left on the site with fewer players.' },
  { category: 'Mid-round', title: 'They\'re stacking a site', body: 'Fake the stacked site with util, then hit the other site fast. Lurk one player to punish rotations.' },
  { category: 'Mid-round', title: 'We\'re losing opening duels', body: 'Stop dry peeking. Swing off util in pairs, trade within 2 seconds. Play for picks with the team close.' },
  { category: 'Economy', title: 'Save properly', body: 'Full save: nobody buys, nobody forces alone. Play for info and exit frags. Next round full buy together.' },
  { category: 'Economy', title: 'Force together', body: 'All five force (Spectre / Bulldog / Sheriff + util). Stack one site and play close angles.' },
  { category: 'Mental', title: 'Reset', body: 'Forget the last rounds. One round at a time. Calm voices, short calls. Next plan only.' },
  { category: 'Mental', title: 'Close it out', body: 'Don\'t play scared. Same plan that got us here, same discipline. Trade, play together, no hero plays.' },
  { category: 'Anti-strat', title: 'They rush every round', body: 'Hold off-angles back, delay with util on their entry, stack 3 on their favorite site, crossfire after the first contact.' }
];
PAGES.live = async function (el) {
  const parts = location.hash.split('/'); let pid = Number(parts[2]) || null; let mapSel = decodeURIComponent(parts[3] || '');
  const [plans, cards, matches, nxt] = await Promise.all([can('scouting') ? db.list('game_plans', { order: 'match_date', asc: false, limit: 100 }) : [], db.list('timeout_cards', { order: 'sort', asc: true, limit: 200 }), can('team_stats') ? cached('matches') : [], nextScrim().catch(() => null)]);
  if (!pid) { const p = (nxt && plans.find(x => x.scrim_id === nxt.id)) || plans.find(x => !x.match_date || String(x.match_date).slice(0, 10) >= todayISO()) || plans[0]; pid = p ? p.id : null; }
  const plan = plans.find(p => p.id === pid);
  const maps = plan ? mapList(plan.maps) : (nxt ? mapList(nxt.maps) : []);
  if (!mapSel && maps.length) mapSel = maps[0];
  const liveFive = plan && mapSel ? (plan.starting_lineup || {})[mapSel] || [] : [];
  const liveAgents = plan && mapSel ? (plan.agent_comps || {})[mapSel] || [] : [];
  const key = 'th_live_' + (pid || 0) + '_' + mapSel;
  const score = localStore(key) || { us: 0, them: 0, to: 2 };
  const st = mapSel ? mapStats(matches.filter(m => String(m.map).toLowerCase() === mapSel.toLowerCase())) : null;
  const sec = (title, txt) => txt ? '<section class="livesec"><h3>' + title + '</h3><div class="md">' + md(txt) + '</div></section>' : '';
  const allCards = cards.concat(DEFAULT_CARDS.filter(d => !cards.some(c => c.title === d.title)));
  el.innerHTML = '<div class="live">' +
    '<div class="row spread"><div><div class="eyebrow">Live match</div><h1 style="margin:0">' + (plan ? 'vs ' + esc(plan.opponent) : nxt ? 'vs ' + esc(nxt.opponent || 'TBD') : 'Match day') + '</h1></div>' +
    (plans.length ? '<select id="lplan" style="max-width:220px">' + plans.map(p => '<option value="' + p.id + '"' + (p.id === pid ? ' selected' : '') + '>vs ' + esc(p.opponent) + (p.match_date ? ' · ' + fmtDate(p.match_date) : '') + '</option>').join('') + '</select>' : '') + '</div>' +
    (maps.length ? '<div class="tabs" style="margin-top:10px">' + maps.map(m => '<a href="#/live/' + (pid || 0) + '/' + encodeURIComponent(m) + '" class="' + (m === mapSel ? 'active' : '') + '">' + esc(m) + '</a>').join('') + '</div>' : '') +
    '<div class="score"><div class="sc"><span>US</span><b id="sus">' + score.us + '</b><div><button class="btn small" data-sc="us,1">+1</button><button class="btn small ghost" data-sc="us,-1">−</button></div></div>' +
      '<div class="mid"><div class="small muted">Round ' + (score.us + score.them + 1) + ' · ' + ((score.us + score.them) < 12 ? 'first half' : 'second half') + '</div>' +
      '<div class="small">Timeouts left: <b>' + score.to + '</b> <button class="linkbtn" data-sc="to,-1">use one</button></div><button class="linkbtn small" data-sc="reset">Reset score</button></div>' +
      '<div class="sc"><span>THEM</span><b>' + score.them + '</b><div><button class="btn small" data-sc="them,1">+1</button><button class="btn small ghost" data-sc="them,-1">−</button></div></div></div>' +
    (st && st.n ? '<div class="livestats small"><b>' + esc(mapSel) + '</b> for us: ' + pct(st.wp) + ' win (' + st.w + '–' + st.l + ') · attack ' + pct(st.ap) + ' · defense ' + pct(st.dp) + ' · pistols ' + (st.pn ? st.pw + '/' + st.pn : '–') + '</div>' : '') +
    (plan ? sec('Our comp', plan.comp) + (liveFive.length === 5 ? '<section class="livesec"><h3>Starting five · ' + esc(mapSel) + '</h3><div class="match-five">' + liveFive.map((x, i) => '<div class="match-slot-view"><span class="slot-n">' + (i + 1) + '</span><b>' + esc(x.player || 'Player') + '</b><span class="pill">' + esc(liveAgents[i] || 'Agent TBD') + '</span></div>').join('') + '</div></section>' : '') + sec('Pistol rounds', plan.pistols) + sec('Attack', plan.attack_plan) + sec('Defense', plan.defense_plan) + sec('Their tendencies', plan.their_tendencies) + sec('Anti-strat', plan.anti_strat)
      : '<div class="card" style="margin-top:12px"><p class="muted" style="margin:0">No game plan for this match yet.' + (isStaff() ? ' <a href="#/plans">Make one in Game plans</a> and it shows here.' : '') + '</p></div>') +
    '<div class="row spread" style="margin-top:18px"><h2 style="margin:0">Timeout cards</h2>' + (isStaff() ? '<button class="btn small ghost" id="addcard">Add a card</button>' : '') + '</div>' +
    '<div class="tcards">' + allCards.map((c, i) => '<button class="tcard" data-card="' + i + '"><span class="pill">' + esc(c.category || 'Call') + '</span><b>' + esc(c.title) + '</b></button>').join('') + '</div></div>';
  const saveScore = () => { localStore(key, score); render(); };
  $$('[data-sc]', el).forEach(b => b.onclick = () => { const [k, d] = b.dataset.sc.split(','); if (k === 'reset') { score.us = 0; score.them = 0; score.to = 2; } else score[k] = Math.max(0, score[k] + Number(d)); saveScore(); });
  if ($('#lplan')) $('#lplan').onchange = e => { location.hash = '#/live/' + e.target.value; };
  $$('[data-card]', el).forEach(b => b.onclick = () => { const c = allCards[Number(b.dataset.card)];
    openModal('<div class="bigcard"><span class="pill">' + esc(c.category || 'Call') + '</span><h1>' + esc(c.title) + '</h1><div class="md">' + md(c.body || '') + '</div></div><div class="row"><button class="btn" data-close>Close</button>' +
      (isStaff() && c.id ? '<button class="btn ghost" id="edcard">Edit</button><button class="btn danger" id="delcard">Delete</button>' : '') + '</div>', m => {
      if ($('#edcard', m)) $('#edcard', m).onclick = () => cardForm(c);
      if ($('#delcard', m)) $('#delcard', m).onclick = async () => { await db.remove('timeout_cards', c.id); closeModal(); render(); };
    }); });
  if ($('#addcard')) $('#addcard').onclick = () => cardForm({});
};
function cardForm(c) {
  openModal('<h2>' + (c.id ? 'Edit' : 'Add') + ' timeout card</h2><form id="cf"><label class="f"><span>Category</span><select name="category">' + ['Mid-round', 'Economy', 'Mental', 'Anti-strat'].map(x => '<option' + (x === c.category ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label>' +
    '<label class="f"><span>Title (what you tap)</span><input name="title" required value="' + esc(c.title || '') + '"></label><label class="f"><span>What to say</span><textarea name="body" rows="5">' + esc(c.body || '') + '</textarea></label>' +
    '<div class="row"><button class="btn">Save</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>', m => {
    $('#cf', m).onsubmit = async e => { e.preventDefault(); const rec = { category: e.target.category.value, title: e.target.title.value.trim(), body: e.target.body.value.trim() };
      try { if (c.id) await db.update('timeout_cards', c.id, rec); else await db.insert('timeout_cards', [rec]); closeModal(); toast('Saved'); render(); } catch (err) { toast('Error: ' + err.message); } };
  });
}

// ---------------------------------------------------------------- Veto simulator
PAGES.veto = async function (el) {
  const [matches, pool, scout, dir] = await Promise.all([cached('matches'), db.list('map_pool', { limit: 100 }), can('scouting') ? cached('opponent_scouting') : [], isStaff() ? sb.rpc('team_directory').then(r => r.data || []).catch(() => []) : Promise.resolve([])]);
  const st = localStore('th_veto') || { opp: '', tid: '', fmt: 'BO1', first: 'us', steps: [] };
  let active = (S.team && S.team.active_maps && S.team.active_maps.length) ? S.team.active_maps : Array.from(new Set(pool.filter(p => p.status !== null).map(p => p.map).concat(matches.map(m => m.map)))).filter(Boolean);
  if (active.length < 3) active = MAPS.slice(0, 7);
  let theirMatches = [];
  if (st.tid) theirMatches = await db.list('matches', { eq: { team_id: Number(st.tid) } });
  const vsThem = matches.filter(m => st.opp && sameOpp(m.opponent, st.opp));
  const theirBans = scout.filter(s => st.opp && sameOpp(s.opponent, st.opp)).map(s => String(s.veto || '')).join(' ').toLowerCase();
  const POOLB = { 'Main pick': .15, 'In pool': .05, Practising: -.05, Ban: -.3 };
  const rate = list => (list.filter(isWin).length + 1) / (list.length + 2);
  const score = m => {
    const ours = matches.filter(x => String(x.map).toLowerCase() === m.toLowerCase());
    const p = pool.find(x => x.map.toLowerCase() === m.toLowerCase());
    const theirs = theirMatches.filter(x => String(x.map).toLowerCase() === m.toLowerCase());
    const h2h = vsThem.filter(x => String(x.map).toLowerCase() === m.toLowerCase());
    let s = rate(ours) + (p ? POOLB[p.status] || 0 : 0) - (theirs.length ? rate(theirs) - .5 : 0) + (h2h.length ? (rate(h2h) - .5) * .5 : 0) + (theirBans.includes(m.toLowerCase()) ? .1 : 0);
    return { m: m, s: s, ours: ours, theirs: theirs, h2h: h2h, status: p && p.status };
  };
  const seq = st.fmt === 'BO3' ? ['ban', 'ban', 'pick', 'pick', 'ban', 'ban', 'decider'] : ['ban', 'ban', 'ban', 'ban', 'ban', 'ban', 'decider'];
  const who = i => seq[i] === 'decider' ? 'decider' : ((i % 2 === 0) === (st.first === 'us') ? 'us' : 'them');
  const used = new Set(st.steps.map(s => s.map));
  const remaining = active.filter(m => !used.has(m));
  const i = st.steps.length;
  const scored = remaining.map(score).sort((a, b) => b.s - a.s);
  let advice = '';
  if (i < seq.length && remaining.length) {
    const act = seq[i], w = who(i);
    if (act === 'decider' || remaining.length === 1) advice = 'Decider: <b>' + esc(remaining[0]) + '</b>';
    else if (w === 'us') { const pick = act === 'ban' ? scored[scored.length - 1] : scored[0]; advice = 'Our ' + act + ': <b>' + esc(pick.m) + '</b> <span class="muted">— ' + (act === 'ban' ? 'our weakest of what\'s left' : 'our strongest of what\'s left') + '</span>'; }
    else advice = 'Their ' + act + ' — click the map they ' + (act === 'ban' ? 'banned' : 'picked') + '. They\'ll likely ' + act + ' <b>' + esc((act === 'ban' ? scored[0] : scored[scored.length - 1]).m) + '</b>.';
  }
  const card = x => '<button class="vmap" data-vm="' + esc(x.m) + '"><b>' + esc(x.m) + '</b>' + (x.status ? ' <span class="pill ' + (POOL_PILL[x.status] || '') + '">' + esc(x.status) + '</span>' : '') +
    '<div class="small muted">Us ' + (x.ours.length ? x.ours.filter(isWin).length + '–' + (x.ours.length - x.ours.filter(isWin).length) : 'unplayed') + (st.tid ? ' · them ' + (x.theirs.length ? x.theirs.filter(isWin).length + '–' + (x.theirs.length - x.theirs.filter(isWin).length) : 'unplayed') : '') + (x.h2h.length ? ' · vs them ' + x.h2h.filter(isWin).length + '–' + (x.h2h.length - x.h2h.filter(isWin).length) : '') + '</div>' +
    '<div class="bar"><div style="width:' + Math.round(Math.max(0, Math.min(1, x.s)) * 100) + '%"></div></div></button>';
  el.innerHTML = '<div class="page-h"><div><h1>Veto simulator</h1><p class="muted">Picks and bans suggested from our results, map pool and what we know about the opponent.</p></div></div>' +
    '<div class="card stack" style="margin-bottom:14px"><div class="row"><label class="f grow"><span>Opponent</span><input id="vopp" list="voppl" value="' + esc(st.opp) + '" placeholder="Team name"><datalist id="voppl">' + dir.filter(t => t.id !== S.me.team_id).map(t => '<option value="' + esc(t.name) + '">').join('') + '</datalist></label>' +
      '<label class="f"><span>Format</span><select id="vfmt"><option' + (st.fmt === 'BO1' ? ' selected' : '') + '>BO1</option><option' + (st.fmt === 'BO3' ? ' selected' : '') + '>BO3</option></select></label>' +
      '<label class="f"><span>First ban</span><select id="vfirst"><option value="us"' + (st.first === 'us' ? ' selected' : '') + '>Us</option><option value="them"' + (st.first === 'them' ? ' selected' : '') + '>Them</option></select></label></div>' +
      '<div class="small muted">' + (st.tid ? 'Using their logged results from Team Hub. ' : st.opp ? 'They\'re not on Team Hub (or not matched), so only our results' + (vsThem.length ? ' and past games vs them' : '') + ' are used. ' : '') +
      'Map pool: ' + active.map(esc).join(', ') + (S.me.is_coach ? ' · <a href="#/coach/publicpage">change</a>' : '') + '</div></div>' +
    '<div class="vetosteps">' + seq.map((a, k) => { const s = st.steps[k]; return '<div class="vstep' + (k === i ? ' now' : '') + (s ? ' done ' + a : '') + '"><span>' + (a === 'decider' ? 'Decider' : (who(k) === 'us' ? 'Us' : 'Them') + ' ' + a) + '</span><b>' + (s ? esc(s.map) : k === seq.length - 1 && remaining.length === 1 && i === k ? esc(remaining[0]) : '—') + '</b></div>'; }).join('') + '</div>' +
    (advice ? '<div class="card alert" style="margin:12px 0"><span>' + advice + '</span></div>' : '<div class="card" style="margin:12px 0"><b>Veto done.</b> Maps: ' + st.steps.filter(s => s.act !== 'ban').map(s => esc(s.map)).join(', ') + '</div>') +
    '<div class="vmaps">' + scored.map(card).join('') + '</div>' +
    '<div class="row" style="margin-top:12px"><button class="btn small ghost" id="vundo"' + (i ? '' : ' disabled') + '>Undo</button><button class="btn small ghost" id="vreset">Start over</button>' +
      (isStaff() ? '<a class="btn small ghost" href="#/plans">Make a game plan</a>' : '') + '</div>';
  const save = () => { localStore('th_veto', st); render(); };
  $('#vopp').onchange = e => { st.opp = e.target.value.trim(); const t = dir.find(x => x.name.toLowerCase() === st.opp.toLowerCase() && x.id !== S.me.team_id); st.tid = t ? t.id : ''; save(); };
  $('#vfmt').onchange = e => { st.fmt = e.target.value; st.steps = []; save(); };
  $('#vfirst').onchange = e => { st.first = e.target.value; st.steps = []; save(); };
  $$('[data-vm]', el).forEach(b => b.onclick = () => { if (i >= seq.length) return; st.steps.push({ map: b.dataset.vm, act: seq[i], by: who(i) });
    const left = active.filter(m => !st.steps.some(s => s.map === m)); if (st.steps.length === seq.length - 1 && left.length === 1) st.steps.push({ map: left[0], act: 'decider', by: 'decider' }); save(); });
  $('#vundo').onclick = () => { const last = st.steps.pop(); if (last && last.act === 'decider') st.steps.pop(); save(); };
  $('#vreset').onclick = () => { st.steps = []; save(); };
};

// ---------------------------------------------------------------- Lineup library
PAGES.lineups = async function (el) {
  const [rows, learned, team] = await Promise.all([db.list('lineups', { order: 'created_at', asc: false, limit: 1000 }), sb.from('lineup_learned').select('*').eq('team_id', S.me.team_id).then(r => r.data || []), teamPlayers()]);
  const f = localStore('th_lu') || {}; const maps2 = await valMaps().catch(() => ({}));
  const mine = new Set(learned.filter(l => l.user_id === S.me.id).map(l => l.lineup_id));
  const players = team.players.filter(p => p.user_id);
  const opts = (k, list) => '<select data-lf="' + k + '"><option value="">All ' + k + 's</option>' + list.map(x => '<option' + (f[k] === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select>';
  const agents = Array.from(new Set(rows.map(r => r.agent).filter(Boolean))).sort(), maps = Array.from(new Set(rows.map(r => r.map).filter(Boolean))).sort();
  const list = rows.filter(r => (!f.agent || r.agent === f.agent) && (!f.map || r.map === f.map) && (!f.show || (f.show === 'todo' ? !mine.has(r.id) : mine.has(r.id))));
  const card = r => { const vi = videoInfo(r.link); const who = learned.filter(l => l.lineup_id === r.id).map(l => players.find(p => p.user_id === l.user_id)).filter(Boolean);
    return '<div class="lcard' + (mine.has(r.id) ? ' got' : '') + '"><div class="lview" data-lview="' + r.id + '" title="Show me how">' + (r.image ? '<img src="' + esc(r.image) + '" alt="" loading="lazy">' : vi ? thumbHtml(vi) : r.pos ? lineupMapHtml(r, maps2) : '<div class="thumb ph"><span class="play">▶</span><span class="src">How to</span></div>') + '</div>' +
      '<div class="lb"><div class="row" style="gap:6px">' + (r.agent ? '<span class="pill purple">' + esc(r.agent) + '</span>' : '') + (r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '') + sidePill(r.side) + (r.site ? '<span class="pill">' + esc(r.site) + '</span>' : '') + '</div>' +
      '<div class="t"><button class="linkbtn lt" data-lview="' + r.id + '">' + esc(r.title) + '</button>' + (r.ability ? ' <span class="muted small">· ' + esc(r.ability) + '</span>' : '') + '</div>' + (r.purpose ? '<div class="small">' + inlineMd(r.purpose) + '</div>' : '') +
      (r.stand ? '<div class="small"><span class="muted">Stand:</span> ' + inlineMd(r.stand) + '</div>' : '') + (r.aim ? '<div class="small"><span class="muted">Aim / throw:</span> ' + inlineMd(r.aim) + '</div>' : '') +
      '<div class="row small" style="margin-top:8px;gap:8px"><button class="btn small" data-lview="' + r.id + '">▶ Show me how</button>' +
        '<button class="btn small ' + (mine.has(r.id) ? '' : 'ghost') + '" data-learn="' + r.id + '">' + (mine.has(r.id) ? '✓ I know it' : 'I learned this') + '</button>' +
        ((isStaff() || r.created_by === S.me.id) ? '<button class="linkbtn" data-led="' + r.id + '">Edit</button>' : '') + '</div>' +
      (who.length ? '<div class="small muted" style="margin-top:6px">Knows it: ' + who.map(p => esc(p.name)).join(', ') + '</div>' : '') + '</div></div>'; };
  el.innerHTML = '<div class="page-h"><div><h1>Lineup library</h1><p class="muted">Utility lineups for our agents and maps. Mark the ones you\'ve learned; the coach sees who knows what.</p></div><button class="btn small" id="addlu">Add a lineup</button></div>' +
    '<div class="row" style="margin-bottom:12px">' + opts('agent', agents) + opts('map', maps) + '<select data-lf="show"><option value="">All lineups</option><option value="todo"' + (f.show === 'todo' ? ' selected' : '') + '>Not learned yet</option><option value="done"' + (f.show === 'done' ? ' selected' : '') + '>Learned</option></select>' +
    '<span class="small muted">You know ' + mine.size + ' of ' + rows.length + '</span></div>' +
    (isStaff() && rows.length && players.length ? '<details class="item" style="margin-bottom:12px"><summary><span class="t">Who knows what</span></summary><div class="body"><div class="tablewrap"><table><thead><tr><th>Player</th><th class="num">Learned</th><th>Missing (first 4)</th></tr></thead><tbody>' +
      players.map(p => { const got = new Set(learned.filter(l => l.user_id === p.user_id).map(l => l.lineup_id)); const rel = rows.filter(r => !p.role || !r.agent || true);
        return '<tr><td><b>' + esc(p.name) + '</b> ' + rolePill(p.role) + '</td><td class="num">' + got.size + ' / ' + rel.length + '</td><td class="small">' + rel.filter(r => !got.has(r.id)).slice(0, 4).map(r => esc(r.title)).join(', ') + '</td></tr>'; }).join('') + '</tbody></table></div></div></details>' : '') +
    (list.length ? '<div class="lgrid">' + list.map(card).join('') + '</div>' : empty(rows.length ? 'Nothing matches that filter.' : 'No lineups yet. Add the first one: agent, map, where to stand, where to aim, and a clip or screenshot link.'));
  $$('[data-lf]', el).forEach(s => s.onchange = () => { f[s.dataset.lf] = s.value; localStore('th_lu', f); render(); });
  $$('[data-learn]', el).forEach(b => b.onclick = async () => { const id = Number(b.dataset.learn);
    const { error } = mine.has(id) ? await sb.from('lineup_learned').delete().eq('lineup_id', id).eq('user_id', S.me.id) : await sb.from('lineup_learned').insert([{ lineup_id: id, user_id: S.me.id }]);
    if (error) toast(error.message); render(); });
  $('#addlu').onclick = () => lineupForm({});
  $$('[data-lview]', el).forEach(b => b.onclick = () => lineupView(Number(b.dataset.lview), list, mine));
  $$('[data-led]', el).forEach(b => b.onclick = () => lineupForm(rows.find(r => r.id === Number(b.dataset.led))));
};
function lineupForm(r) {
  const sel = (n, list, v) => '<select name="' + n + '"><option value=""></option>' + list.map(x => '<option' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select>';
  openModal('<h2>' + (r.id ? 'Edit' : 'Add') + ' lineup</h2><form id="lf"><label class="f"><span>Name</span><input name="title" required value="' + esc(r.title || '') + '" placeholder="e.g. Viper A main molly for post-plant"></label>' +
    '<div class="row"><label class="f grow"><span>Agent</span>' + sel('agent', AGENTS, r.agent) + '</label><label class="f grow"><span>Ability</span><input name="ability" value="' + esc(r.ability || '') + '" placeholder="Snake Bite"></label></div>' +
    '<div class="row"><label class="f grow"><span>Map</span>' + sel('map', MAPS, r.map) + '</label><label class="f"><span>Side</span>' + sel('side', ['Attack', 'Defense'], r.side) + '</label><label class="f"><span>Site</span><input name="site" style="width:90px" value="' + esc(r.site || '') + '" placeholder="A"></label></div>' +
    '<div class="f"><span>Show it on the map <span class="muted">(click where you stand, then where it lands)</span></span><div class="lupick"></div></div>' +
    '<label class="f"><span>What it\'s for</span><input name="purpose" value="' + esc(r.purpose || '') + '" placeholder="Stops the defuse on default plant"></label>' +
    '<label class="f"><span>Where to stand</span><input name="stand" value="' + esc(r.stand || '') + '"></label><label class="f"><span>Where to aim / how to throw</span><input name="aim" value="' + esc(r.aim || '') + '" placeholder="Top of the pillar, jump throw"></label>' +
    '<label class="f"><span>Clip link (YouTube, Medal, Twitch…)</span><input name="link" value="' + esc(r.link || '') + '"></label><label class="f"><span>Screenshot link (optional)</span><input name="image" value="' + esc(r.image || '') + '" placeholder="https://i.imgur.com/…"></label>' +
    '<div class="row"><button class="btn">Save</button><button type="button" class="btn ghost" data-close>Cancel</button>' + (r.id ? '<span class="grow"></span><button type="button" class="btn small danger" id="ldel">Delete</button>' : '') + '</div></form>', m => {
    let pos = r.pos ? JSON.parse(JSON.stringify(r.pos)) : null; const pick = $('.lupick', m);
    const drawPick = async () => { const cals = await valMaps().catch(() => ({})); const mp = $('#lf', m).map.value;
      if (!mp) { pick.innerHTML = '<p class="small muted" style="margin:0">Pick a map first.</p>'; return; }
      pick.innerHTML = lineupMapHtml({ map: mp, pos: pos, side: $('#lf', m).side.value }, cals, true) + '<div class="row small" style="gap:8px;margin-top:4px"><span class="muted">' + (!pos || !pos.s ? 'Click where you stand.' : !pos.l ? 'Now click where it lands.' : 'Done. Click again to start over.') + '</span>' + (pos ? '<button type="button" class="linkbtn" id="lupclr">Clear</button>' : '') + '</div>';
      const svg = $('svg', pick); svg.onclick = e => { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const q = pt.matrixTransform(svg.getScreenCTM().inverse()); const xy = [Math.round(q.x), Math.round(q.y)];
        if (!pos || pos.l) pos = { s: xy }; else pos.l = xy; drawPick(); };
      if ($('#lupclr', pick)) $('#lupclr', pick).onclick = () => { pos = null; drawPick(); }; };
    $('#lf', m).map.addEventListener('change', () => { pos = null; drawPick(); }); $('#lf', m).side.addEventListener('change', drawPick); drawPick();
    $('#lf', m).onsubmit = async e => { e.preventDefault(); const f = e.target; const rec = {}; ['title', 'agent', 'ability', 'map', 'side', 'site', 'purpose', 'stand', 'aim', 'link', 'image'].forEach(k => rec[k] = f[k].value.trim() || null); rec.pos = pos && pos.s ? pos : null;
      try { if (r.id) await db.update('lineups', r.id, rec); else await db.insert('lineups', [Object.assign({ created_by: S.me.id }, rec)]); closeModal(); toast('Saved'); render(); } catch (err) { toast('Error: ' + err.message); } };
    if ($('#ldel', m)) $('#ldel', m).onclick = async () => { if (!confirm('Delete this lineup?')) return; await db.remove('lineups', r.id); closeModal(); render(); };
  });
}

// ---------------------------------------------------------------- Aim tracker
const AIM_KINDS = ['Aim Lab', 'Kovaak\'s', 'Deathmatch', 'Team Deathmatch', 'Range'];
PAGES.aim = async function (el) {
  const who = location.hash.split('/')[2] || (isStaff() && !S.me.ign ? 'team' : 'me');
  const [logs, team] = await Promise.all([db.list('aim_logs', { order: 'date', asc: true, limit: 5000 }), teamPlayers()]);
  const players = team.players.filter(p => p.user_id);
  const nameOfId = id => { const p = players.find(x => x.user_id === id); return p ? p.name : (id === S.me.id ? nameOf(S.me) : 'Player'); };
  const tab = (k, l) => '<a href="#/aim/' + k + '" class="' + (who === k ? 'active' : '') + '">' + esc(l) + '</a>';
  let body = '';
  if (who === 'team') {
    const recent = addDays(todayISO(), -14);
    body = players.length ? '<div class="tablewrap"><table><thead><tr><th>Player</th><th class="num">Sessions (14 days)</th><th>Last logged</th><th>Best improvement</th></tr></thead><tbody>' +
      players.map(p => { const mine = logs.filter(l => l.user_id === p.user_id); const n = mine.filter(l => String(l.date) >= recent).length; const imp = bestImprovement(mine);
        return '<tr><td><a href="#/aim/' + p.user_id + '"><b>' + esc(p.name) + '</b></a></td><td class="num">' + n + '</td><td class="small">' + (mine.length ? fmtDate(mine[mine.length - 1].date) : '—') + '</td><td class="small">' + (imp ? esc(imp.scenario) + ' <b class="' + (imp.pct >= 0 ? 'up' : 'down') + '">' + (imp.pct >= 0 ? '+' : '') + Math.round(imp.pct * 100) + '%</b>' : '<span class="muted">—</span>') + '</td></tr>'; }).join('') +
      '</tbody></table></div>' : empty('No players yet.');
  } else {
    const uid = who === 'me' ? S.me.id : who;
    const mine = logs.filter(l => l.user_id === uid);
    const groups = groupBy(mine, 'scenario');
    body = (uid === S.me.id ? '<div class="card" style="margin-bottom:14px"><form id="aimf" class="row" style="align-items:flex-end">' +
      '<label class="f"><span>Date</span><input type="date" name="date" value="' + todayISO() + '"></label><label class="f"><span>Type</span><select name="kind">' + AIM_KINDS.map(k => '<option>' + esc(k) + '</option>').join('') + '</select></label>' +
      '<label class="f grow"><span>Scenario</span><input name="scenario" list="aimsc" required placeholder="Gridshot, Range hard 30 bots, DM kills…"><datalist id="aimsc">' + groups.map(g => '<option value="' + esc(g[0]) + '">').join('') + '</datalist></label>' +
      '<label class="f"><span>Score</span><input name="score" inputmode="decimal" style="width:110px" required></label><label class="f"><span>Accuracy %</span><input name="acc" inputmode="decimal" style="width:90px"></label>' +
      '<button class="btn">Log</button></form></div>' : '<h2>' + esc(nameOfId(uid)) + '</h2>') +
      (groups.length ? '<div class="aimgrid">' + groups.map(([sc, list]) => { const first = Number(list[0].score), last = Number(list[list.length - 1].score), best = Math.max.apply(null, list.map(x => Number(x.score)));
        return '<div class="card"><div class="row spread"><b>' + esc(sc) + '</b><span class="pill">' + esc(list[0].kind || '') + '</span></div>' + aimChart(list) +
          '<div class="row small" style="gap:14px"><span>Best <b>' + num(best, 0) + '</b></span><span>Last <b>' + num(last, 0) + '</b></span>' + (list.length > 1 && first ? '<span class="' + (last >= first ? 'up' : 'down') + '">' + (last >= first ? '+' : '') + Math.round((last - first) / first * 100) + '% since first</span>' : '') + '<span class="muted">' + list.length + ' sessions</span></div></div>'; }).join('') + '</div>'
        : empty('No scores logged yet. Log your aim trainer or deathmatch scores after each session to see your progress.'));
  }
  el.innerHTML = '<div class="page-h"><div><h1>Aim tracker</h1><p class="muted">Log aim trainer and deathmatch scores and watch them climb.</p></div></div>' +
    '<div class="tabs">' + (S.me.ign || !isStaff() ? tab('me', 'Mine') : '') + (isStaff() ? tab('team', 'Team') : '') + (isStaff() ? players.map(p => tab(p.user_id, p.name)).join('') : '') + '</div>' + body;
  if ($('#aimf')) $('#aimf').onsubmit = async e => { e.preventDefault(); const f = e.target; const acc = f.acc.value === '' ? null : Number(f.acc.value) / 100;
    try { await db.insert('aim_logs', [{ user_id: S.me.id, date: f.date.value, kind: f.kind.value, scenario: f.scenario.value.trim(), score: Number(f.score.value), accuracy: acc }]); toast('Logged'); render(); } catch (err) { toast('Error: ' + err.message); } };
};
function bestImprovement(logs) {
  let best = null; groupBy(logs, 'scenario').forEach(([sc, list]) => { if (list.length < 2) return; const a = Number(list[0].score), b = Number(list[list.length - 1].score); if (!a) return; const p = (b - a) / a; if (!best || p > best.pct) best = { scenario: sc, pct: p }; }); return best;
}
function aimChart(list) {
  const w = 300, h = 90, pad = 4; const v = list.map(x => Number(x.score)); const mn = Math.min.apply(null, v), mx = Math.max.apply(null, v); const rng = mx - mn || 1;
  const pts = v.map((y, i) => [pad + (list.length === 1 ? (w - 2 * pad) / 2 : i / (list.length - 1) * (w - 2 * pad)), h - pad - (y - mn) / rng * (h - 2 * pad)]);
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" class="aimchart" preserveAspectRatio="none"><polyline fill="none" stroke="var(--accent-2)" stroke-width="2" points="' + pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + '"/>' +
    pts.map((p, i) => '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3" fill="var(--accent)"><title>' + esc(fmtDate(list[i].date) + ': ' + list[i].score) + '</title></circle>').join('') + '</svg>';
}

// ---------------------------------------------------------------- Role training paths
const PATHS = {
  Everyone: [['xhair', 'Crosshair placement', 'Crosshair at head height on every angle you clear, never on the floor.'], ['strafe', 'Counter-strafing', 'Stop fully before the first bullet; tap the opposite key.'],
    ['trade', 'Trade within 2 seconds', 'Be close enough that when a teammate dies, you kill the enemy who got him.'], ['callout', 'Clean callouts', 'Number + spot + health, every time ("two B main, one\'s one-shot").'],
    ['eco', 'Buy discipline', 'Follow the team buy: save together, force together, no solo buys.']],
  Duelist: [['entry', 'Entry off utility', 'Only take the first fight after a flash, dash or smoke — never dry.'], ['space', 'Create space on the take', 'Clear close angles fast so the team can follow in.'],
    ['pair', 'Swing with the initiator', 'Peek on their flash/recon timing ("flash on 3").'], ['early', 'Early map control', 'Take space safely at round start without dying first.'],
    ['retake', 'Retake with util', 'Use your movement util to re-enter sites, not to run in alone.']],
  Initiator: [['flashtime', 'Flash timing for the entry', 'Pop flashes so the duelist can swing instantly; call the timing.'], ['info', 'Round-start info', 'Use recon early to find where they are before the team commits.'],
    ['clear', 'Clear common angles with util', 'Use util on the angles the entry can\'t check.'], ['saveutil', 'Save util for retakes', 'Keep one info/flash ability for the retake on defense.'],
    ['postplant', 'Post-plant denial', 'Stun / recon / flash on the defuser.'], ['call', 'Call what your util found', 'Every recon or flash hit = an instant callout.']],
  Controller: [['oneway', 'One-way smokes on every site', 'Know at least one one-way smoke per site on each map in our pool.'], ['exec', 'Smoke timing on executes', 'Smokes land together on the call, not early.'],
    ['ppsmoke', 'Post-plant smokes and mollies', 'Molly or smoke the spike to stop the defuse.'], ['midround', 'Mid-round smokes', 'Keep a smoke to cut rotations or cover a retake.'],
    ['alive', 'Stay alive', 'Play behind the team; a dead controller means no smokes.'], ['retakesmoke', 'Retake smokes', 'Smoke off angles that cover the spike on retakes.']],
  Sentinel: [['setup', 'Site setups on every map', 'A setup per site per map (trips, cams, alarms) that you can place in seconds.'], ['flank', 'Flank watch on attack', 'Watch the flank and call when it\'s clear.'],
    ['anchor', 'Anchor without dying', 'Delay on site and fall back; buy time for the rotate.'], ['reposition', 'Change setups after rounds', 'Don\'t leave the same setup every round.'],
    ['retakeutil', 'Retake utility', 'Use your util to win the retake, not just to hold.']],
  IGL: [['default', 'Defaults and mid-round calls', 'One clear plan in the buy phase, one call mid-round.'], ['econcall', 'Economy calls', 'Call buy/save/force for the team every round.'],
    ['timeout', 'Timeouts with a fix', 'Every timeout ends with one concrete change.'], ['anti', 'Anti-strat adjustments', 'Spot their pattern and adjust within 3 rounds.'], ['calm', 'Short, calm comms', 'Same voice when losing; no blame mid-match.']]
};
PAGES.paths = async function (el) {
  const [prog, team] = await Promise.all([db.list('skill_progress', { order: 'updated_at', limit: 5000 }), teamPlayers()]);
  const players = team.players.filter(p => p.user_id);
  const sub = location.hash.split('/')[2] || (isStaff() && !S.me.ign ? 'team' : 'me');
  const tab = (k, l) => '<a href="#/paths/' + k + '" class="' + (sub === k ? 'active' : '') + '">' + esc(l) + '</a>';
  const pathFor = p => ['Everyone', (p && p.role && PATHS[p.role]) ? p.role : null, p && p.is_igl ? 'IGL' : null].filter(Boolean);
  let body = '';
  if (sub === 'team') {
    body = players.length ? '<div class="tablewrap"><table><thead><tr><th>Player</th><th>Path</th><th class="num">Practising</th><th class="num">Can do</th><th class="num">Verified</th><th>Progress</th></tr></thead><tbody>' +
      players.map(p => { const keys = pathFor(p).flatMap(r => PATHS[r].map(s => r + ':' + s[0])); const mine = prog.filter(x => x.user_id === p.user_id && keys.includes(x.skill));
        const v = mine.filter(x => x.verified).length, c = mine.filter(x => x.status === 'I can do it').length, pr = mine.filter(x => x.status === 'Practising' && !x.verified).length;
        return '<tr><td><a href="#/paths/' + p.user_id + '"><b>' + esc(p.name) + '</b></a></td><td>' + rolePill(p.role) + (p.is_igl ? ' <span class="pill yellow">IGL</span>' : '') + '</td><td class="num">' + pr + '</td><td class="num">' + c + '</td><td class="num">' + v + '</td><td style="min-width:140px"><div class="bar"><div style="width:' + Math.round(v / (keys.length || 1) * 100) + '%"></div></div><span class="small muted">' + v + ' / ' + keys.length + ' verified</span></td></tr>'; }).join('') +
      '</tbody></table></div>' : empty('No players yet.');
  } else {
    const uid = sub === 'me' ? S.me.id : sub;
    const p = uid === S.me.id ? { role: S.me.role, is_igl: S.me.is_igl, name: nameOf(S.me), user_id: S.me.id } : players.find(x => x.user_id === uid);
    const canSelf = uid === S.me.id, canVerify = isStaff();
    body = !p ? empty('Player not found.') : pathFor(p).map(r => { const skills = PATHS[r]; const done = skills.filter(s => (prog.find(x => x.user_id === uid && x.skill === r + ':' + s[0]) || {}).verified).length;
      return '<section class="card panel"><div class="card-h"><h2>' + esc(r === 'Everyone' ? 'Core skills (everyone)' : r) + '</h2><span class="small muted">' + done + ' / ' + skills.length + ' verified</span></div>' +
        skills.map(s => { const k = r + ':' + s[0]; const x = prog.find(y => y.user_id === uid && y.skill === k) || {};
          const state = x.verified ? 'verified' : x.status === 'I can do it' ? 'can' : x.status ? 'practising' : 'todo';
          return '<div class="skill ' + state + '"><div class="sk-ic">' + (state === 'verified' ? '★' : state === 'can' ? '✓' : state === 'practising' ? '…' : '') + '</div><div class="grow"><b>' + esc(s[1]) + '</b><div class="small muted">' + esc(s[2]) + '</div>' + (x.note ? '<div class="small quote">' + esc(x.note) + '</div>' : '') + '</div>' +
            '<div class="row" style="gap:6px;justify-content:flex-end">' + (canSelf ? '<select class="skst" data-k="' + k + '"><option value=""' + (!x.status ? ' selected' : '') + '>Not started</option><option' + (x.status === 'Practising' ? ' selected' : '') + '>Practising</option><option' + (x.status === 'I can do it' ? ' selected' : '') + '>I can do it</option></select>' : '<span class="pill ' + (state === 'can' ? 'green' : state === 'practising' ? 'yellow' : '') + '">' + esc(x.status || 'Not started') + '</span>') +
            (canVerify ? '<button class="btn small ' + (x.verified ? '' : 'ghost') + '" data-ver="' + k + '">' + (x.verified ? '★ Verified' : 'Verify (seen in scrim)') + '</button>' : (x.verified ? '<span class="pill green">★ Coach verified</span>' : '')) + '</div></div>'; }).join('') + '</section>'; }).join('');
  }
  el.innerHTML = '<div class="page-h"><div><h1>Training path</h1><p class="muted">Skills for each role. Mark what you\'re practising and what you can do; the coach verifies it once they see it in a scrim.</p></div></div>' +
    '<div class="tabs">' + (S.me.ign || !isStaff() ? tab('me', 'Mine') : '') + (isStaff() ? tab('team', 'Team') + players.map(p => tab(p.user_id, p.name)).join('') : '') + '</div>' + body;
  const uidNow = sub === 'me' ? S.me.id : sub;
  const upsert = async (k, patch) => { const x = prog.find(y => y.user_id === uidNow && y.skill === k);
    const res = x ? await sb.from('skill_progress').update(patch).eq('id', x.id) : await sb.from('skill_progress').insert([Object.assign({ user_id: uidNow, skill: k, status: 'Practising' }, patch)]);
    if (res.error) toast(res.error.message); else toast('Saved'); render(); };
  $$('.skst', el).forEach(s => s.onchange = () => s.value ? upsert(s.dataset.k, { status: s.value }) : (async () => { const x = prog.find(y => y.user_id === uidNow && y.skill === s.dataset.k); if (x && !x.verified) await sb.from('skill_progress').delete().eq('id', x.id); render(); })());
  $$('[data-ver]', el).forEach(b => b.onclick = () => { const x = prog.find(y => y.user_id === uidNow && y.skill === b.dataset.ver) || {}; upsert(b.dataset.ver, { verified: !x.verified, verified_by: S.me.id }); });
};

// ---------------------------------------------------------------- Comms recordings
const COMMS_RATINGS = [['clarity', 'Clarity'], ['brevity', 'Brevity'], ['calm', 'Calm'], ['info', 'Info'], ['calls', 'Calls']];
PAGES.comms = async function (el) {
  const id = Number(location.hash.split('/')[2]) || null;
  const [rows, guides] = await Promise.all([db.list('comms_recordings', { order: 'date', asc: false, limit: 500 }), cached('guides')]);
  const guide = guides.find(g => /clean comms/i.test(g.title || ''));
  if (id) return commsDetail(el, rows.find(r => r.id === id), guide);
  if (!isStaff()) return commsPlayer(el, rows, guide);
  const avgR = k => { const v = rows.map(r => Number((r.ratings || {})[k])).filter(x => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  el.innerHTML = '<div class="page-h"><div><h1>Comms</h1><p class="muted">Recordings of our voice comms with notes on what to clean up, plus how we want our comms to sound.</p></div>' + (isStaff() ? '<button class="btn small" id="addcm">Add a recording</button>' : '') + '</div>' +
    (rows.length ? '<div class="kpis">' + COMMS_RATINGS.map(([k, l]) => kpi(avgR(k) ? num(avgR(k), 1) + '/5' : '–', l)).join('') + '</div>' : '') +
    '<div class="home-grid"><div class="col">' + panel('Recordings', '', rows.length ? '<div class="slist">' + rows.map(r => { const sc = COMMS_RATINGS.map(([k]) => Number((r.ratings || {})[k])).filter(x => x > 0);
      return '<a class="srow" href="#/comms/' + r.id + '" style="color:inherit;text-decoration:none"><div class="grow"><div class="t">' + esc(r.title) + (!r.published ? ' <span class="pill purple">Draft</span>' : '') + (r.for_player ? ' <span class="pill blue">For ' + esc(r.for_player) + '</span>' : '') + '</div><div class="row small" style="gap:6px;margin-top:4px">' + (r.date ? '<span class="muted">' + fmtDate(r.date) + '</span>' : '') + (r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '') + (r.opponent ? '<span class="muted">vs ' + esc(r.opponent) + '</span>' : '') + '</div></div>' +
        (sc.length ? '<span class="pill ' + (sc.reduce((a, b) => a + b, 0) / sc.length >= 4 ? 'green' : sc.reduce((a, b) => a + b, 0) / sc.length >= 3 ? 'yellow' : 'red') + '">' + num(sc.reduce((a, b) => a + b, 0) / sc.length, 1) + '/5</span>' : '') + '</a>'; }).join('') + '</div>'
      : empty('No recordings yet. Record comms in Discord (e.g. with Craig bot or OBS), upload to YouTube (unlisted) or Google Drive, and add the link here.')) + '</div>' +
    '<div class="col">' + (guide ? panel('How we want our comms', '', '<div class="md small">' + md(guide.body) + '</div>') : '') + '</div></div>';
  if ($('#addcm')) $('#addcm').onclick = () => commsForm({ date: todayISO(), published: true });
};
async function commsDetail(el, r, guide) {
  if (!r) { el.innerHTML = empty('That recording isn\'t here.', '<a class="btn small" href="#/comms">All recordings</a>'); return; }
  const vi = videoInfo(r.link), audio = r.link && /\.(mp3|m4a|ogg|wav|webm|aac)(\?|$)/i.test(r.link);
  const canEmbed = vi && (vi.kind === 'yt' || vi.kind === 'tw');
  el.innerHTML = '<div class="page-h"><div><a href="#/comms" class="small">← Comms</a><h1 style="margin-top:6px">' + esc(r.title) + '</h1><div class="row small" style="gap:6px">' + (r.date ? '<span class="muted">' + fmtDate(r.date) + '</span>' : '') + (r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '') + (r.opponent ? '<span class="muted">vs ' + esc(r.opponent) + '</span>' : '') + (r.vod ? linkHtml(r.vod, 'Gameplay VOD') : '') + '</div></div>' +
    (isStaff() ? '<button class="btn small ghost" id="edcm">Edit</button>' : '') + '</div>' +
    '<div class="review-grid"><div class="vcol"><div class="player' + (audio ? ' audio' : '') + '">' + (audio ? '<audio id="cplayer" controls src="' + esc(r.link) + '"></audio>' : canEmbed ? '<iframe id="vplayer" src="' + esc(embedSrc(vi, vi.t || 0)) + '" allow="autoplay; fullscreen" allowfullscreen></iframe>' : '<div class="noembed">' + (r.link ? '<a class="btn" href="' + esc(r.link) + '" target="_blank" rel="noopener">Open the recording</a>' : 'No recording link.') + '</div>') + '</div>' +
      (!isStaff() ? '' : '<div class="ratings">') + (!isStaff() ? [] : COMMS_RATINGS).map(([k, l]) => { const v = Number((r.ratings || {})[k]) || 0; return '<div><span>' + l + '</span><b>' + (v ? '★'.repeat(v) + '<i>' + '★'.repeat(5 - v) + '</i>' : '<i>not rated</i>') + '</b></div>'; }).join('') + (isStaff() ? '</div>' : '') + '</div>' +
    '<div class="ncol">' + panel('How to clean up our comms', '', r.notes ? '<div class="md notes">' + md(r.notes) + '</div>' : '<p class="muted small">No notes yet.</p>') + '</div></div>';
  // timestamps jump the recording
  $$('.notes', el).forEach(box => { const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(n => { if (n.parentNode.closest('a,button') || !/\b\d{1,2}:\d{2}(?::\d{2})?\b/.test(n.nodeValue)) return; const span = document.createElement('span');
      span.innerHTML = esc(n.nodeValue).replace(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g, (m0, t) => '<button type="button" class="ts" data-seek="' + tsToSec(t) + '">' + t + '</button>'); n.parentNode.replaceChild(span, n); }); });
  el.addEventListener('click', e => { const t = e.target.closest('[data-seek]'); if (!t) return; const sec = Number(t.dataset.seek);
    if ($('#cplayer')) { $('#cplayer').currentTime = sec; $('#cplayer').play(); } else if ($('#vplayer')) $('#vplayer').src = embedSrc(vi, sec); });
  if ($('#edcm')) $('#edcm').onclick = () => commsForm(r);
}
// Players: only the notes the coach wrote for the team or for them (the database filters the rest)
function commsPlayer(el, rows, guide) {
  const me = S.me, mine = n => [me.ign, me.display_name].filter(Boolean).some(x => normName(x) === normName(n));
  const list = rows.filter(r => r.published !== false && (!r.for_player || mine(r.for_player)));
  el.innerHTML = '<div class="page-h"><div><h1>Comms</h1><p class="muted">Notes from your coach on our voice comms' + (list.some(r => r.for_player) ? ', including ones just for you' : '') + '.</p></div></div>' +
    '<div class="home-grid"><div class="col">' + panel('Coach notes', '', list.length ? '<div class="slist">' + list.map(r => '<a class="srow" href="#/comms/' + r.id + '" style="color:inherit;text-decoration:none"><div class="grow"><div class="t">' + esc(r.title) +
      (r.for_player ? ' <span class="pill blue">For you</span>' : '') + '</div><div class="row small muted" style="gap:6px;margin-top:4px">' + (r.date ? fmtDate(r.date) : '') + (r.map ? ' · ' + esc(r.map) : '') + (r.opponent ? ' · vs ' + esc(r.opponent) : '') + '</div></div></a>').join('') + '</div>'
      : empty('No comms notes from your coach yet.')) + '</div>' +
    '<div class="col">' + (guide ? panel('How we want our comms', '', '<div class="md small">' + md(guide.body) + '</div>') : '') + '</div></div>';
}
async function commsForm(r) {
  try { const t = await teamPlayers(); S._commsPeople = t.players.map(p => p.ign || p.name).filter(Boolean); } catch (e) { S._commsPeople = []; }
  if (r.for_player && !S._commsPeople.includes(r.for_player)) S._commsPeople.push(r.for_player);
  const tpl = '## What went well\n- \n\n## Where comms broke down\n- 0:00 — \n\n## Fix for next time\n- ';
  openModal('<h2>' + (r.id ? 'Edit' : 'Add') + ' comms recording</h2><form id="cmf"><div class="row"><label class="f grow"><span>Title</span><input name="title" required value="' + esc(r.title || '') + '" placeholder="Scrim vs Night Owls — Lotus"></label><label class="f"><span>Date</span><input type="date" name="date" value="' + esc(r.date ? String(r.date).slice(0, 10) : '') + '"></label></div>' +
    '<div class="row"><label class="f grow"><span>Opponent</span><input name="opponent" value="' + esc(r.opponent || '') + '"></label><label class="f grow"><span>Map</span><select name="map"><option value=""></option>' + MAPS.map(m => '<option' + (m === r.map ? ' selected' : '') + '>' + m + '</option>').join('') + '</select></label></div>' +
    '<label class="f"><span>Recording link (YouTube / Twitch / Drive / .mp3)</span><input name="link" value="' + esc(r.link || '') + '"></label><label class="f"><span>Gameplay VOD link (optional)</span><input name="vod" value="' + esc(r.vod || '') + '"></label>' +
    '<div class="f"><span>Ratings (1–5)</span><div class="row">' + COMMS_RATINGS.map(([k, l]) => '<label class="small">' + l + ' <select name="r_' + k + '"><option value=""></option>' + [1, 2, 3, 4, 5].map(n => '<option' + (Number((r.ratings || {})[k]) === n ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>').join('') + '</div></div>' +
    '<label class="f"><span>Notes on how to improve (timestamps like 12:34 become buttons)</span><textarea name="notes" rows="10">' + esc(r.notes || tpl) + '</textarea></label>' +
    '<label class="f"><span>Who sees these notes</span><select name="for_player"><option value="">Whole team</option>' + (S._commsPeople || []).map(n => '<option' + (n === r.for_player ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></label>' +
    '<label class="row small"><input type="checkbox" name="published"' + (r.published !== false ? ' checked' : '') + '> Players can see it</label>' +
    '<div class="row" style="margin-top:10px"><button class="btn">Save</button><button type="button" class="btn ghost" data-close>Cancel</button>' + (r.id ? '<span class="grow"></span><button type="button" class="btn small danger" id="cmdel">Delete</button>' : '') + '</div></form>', m => {
    $('#cmf', m).onsubmit = async e => { e.preventDefault(); const f = e.target; const ratings = {}; COMMS_RATINGS.forEach(([k]) => { if (f['r_' + k].value) ratings[k] = Number(f['r_' + k].value); });
      const rec = { for_player: f.for_player ? (f.for_player.value || null) : r.for_player || null, title: f.title.value.trim(), date: f.date.value || null, opponent: f.opponent.value.trim() || null, map: f.map.value || null, link: f.link.value.trim() || null, vod: f.vod.value.trim() || null, ratings: ratings, notes: f.notes.value.trim() || null, published: f.published.checked };
      try { if (r.id) await db.update('comms_recordings', r.id, rec); else await db.insert('comms_recordings', [rec]); closeModal(); toast('Saved'); render(); } catch (err) { toast('Error: ' + err.message); } };
    if ($('#cmdel', m)) $('#cmdel', m).onclick = async () => { if (!confirm('Delete this recording?')) return; await db.remove('comms_recordings', r.id); closeModal(); location.hash = '#/comms'; };
  });
}

// ---------------------------------------------------------------- 1-on-1 notes
const NOTE_KINDS = ['Note', 'Goal', 'Feedback', 'Concern'];
const NOTE_PILL = { Goal: 'blue', Feedback: 'green', Concern: 'red', Note: '' };
PAGES.notes = async function (el) {
  const head = S.me.is_coach;
  const team = await teamPlayers();
  const players = team.players.filter(p => p.user_id);
  let uid = location.hash.split('/')[2] || null;
  if (!head) uid = S.me.id;
  const notes = await db.list('one_on_one', { order: 'created_at', asc: true, limit: 2000 });
  if (head && !uid) {
    el.innerHTML = '<div class="page-h"><div><h1>1-on-1 notes</h1><p class="muted">Private notes between you and each player. Only you and that player can see them.</p></div></div>' +
      (players.length ? '<div class="plist">' + players.map(p => { const mine = notes.filter(n => n.player_id === p.user_id); const last = mine[mine.length - 1]; const goals = mine.filter(n => n.kind === 'Goal' && !n.done).length;
        return '<a class="prow" href="#/notes/' + p.user_id + '" style="color:inherit;text-decoration:none">' + avatar(p, 36) + '<div class="grow"><div class="t">' + esc(p.name) + ' ' + rolePill(p.role) + '</div><div class="small muted">' + (last ? fmtDate(last.created_at) + ' · ' + esc(String(last.body).slice(0, 80)) : 'No notes yet') + '</div></div>' + (goals ? '<span class="pill blue">' + goals + ' open goal' + (goals > 1 ? 's' : '') + '</span>' : '') + '</a>'; }).join('') + '</div>' : empty('No players have joined yet.'));
    return;
  }
  const p = uid === S.me.id ? { name: nameOf(S.me) } : players.find(x => x.user_id === uid) || { name: 'Player' };
  const thread = notes.filter(n => n.player_id === uid);
  const coachIds = new Set(team.coaches.filter(c => c.is_coach).map(c => c.id));
  el.innerHTML = '<div class="page-h"><div>' + (head ? '<a href="#/notes" class="small">← All players</a>' : '') + '<h1 style="margin-top:6px">' + (head ? '1-on-1 with ' + esc(p.name) : 'My 1-on-1 with the coach') + '</h1><p class="muted">Private: only ' + (head ? esc(p.name) + ' and you' : 'you and the head coach') + ' can see this.</p></div></div>' +
    '<div class="thread">' + (thread.length ? thread.map(n => '<div class="msg ' + (n.author_id === S.me.id ? 'me' : '') + (n.done ? ' done' : '') + '"><div class="row small" style="gap:6px"><span class="pill ' + (NOTE_PILL[n.kind] || '') + '">' + esc(n.kind || 'Note') + '</span><b>' + (coachIds.has(n.author_id) ? 'Coach' : esc(p.name)) + '</b><span class="muted">' + fmtDate(n.created_at) + '</span>' +
        (n.kind === 'Goal' ? '<button class="linkbtn" data-done="' + n.id + '">' + (n.done ? '✓ Done' : 'Mark done') + '</button>' : '') + (n.author_id === S.me.id ? '<button class="linkbtn" data-ndel="' + n.id + '">Delete</button>' : '') + '</div><div class="md">' + md(n.body) + '</div></div>').join('') : '<p class="muted">Nothing here yet. ' + (head ? 'Write the first note: feedback, a goal, or something to talk about.' : 'Write something for your coach: a goal, a question or anything on your mind.') + '</p>') + '</div>' +
    '<form id="nf" class="card stack" style="margin-top:14px"><div class="row"><select name="kind" style="max-width:160px">' + NOTE_KINDS.map(k => '<option>' + k + '</option>').join('') + '</select></div><textarea name="body" rows="3" required placeholder="Write a note…"></textarea><div><button class="btn small">Add note</button></div></form>';
  $('#nf').onsubmit = async e => { e.preventDefault(); try { await db.insert('one_on_one', [{ player_id: uid, author_id: S.me.id, kind: e.target.kind.value, body: e.target.body.value.trim() }]); render(); } catch (err) { toast('Error: ' + err.message); } };
  $$('[data-done]', el).forEach(b => b.onclick = async () => { const n = thread.find(x => x.id === Number(b.dataset.done)); await db.update('one_on_one', n.id, { done: !n.done }); render(); });
  $$('[data-ndel]', el).forEach(b => b.onclick = async () => { if (!confirm('Delete this note?')) return; await db.remove('one_on_one', Number(b.dataset.ndel)); render(); });
};

// ---------------------------------------------------------------- Public team page (no sign-in)
async function renderPublic() {
  const slug = decodeURIComponent((location.hash.match(/^#\/t\/([^/?]+)/) || [])[1] || '');
  $('#app').innerHTML = '<div class="pub"><p class="muted">Loading…</p></div>';
  const { data, error } = await sb.rpc('public_team', { p_slug: slug });
  if (error || !data) { $('#app').innerHTML = '<div class="pub"><div class="card"><h1>Team not found</h1><p class="muted">This team page doesn\'t exist or isn\'t public.</p><a class="btn small" href="' + esc(location.pathname) + '">Team Hub</a></div></div>'; return; }
  const t = data, L = t.links || {};
  const linkBtn = (k, label) => L[k] ? '<a class="btn small ghost" href="' + esc(L[k]) + '" target="_blank" rel="noopener">' + label + '</a>' : '';
  const res = t.results || []; const w = res.filter(m => Number(m.rounds_won) > Number(m.rounds_lost)).length;
  document.title = t.name + ' — Team Hub';
  $('#app').innerHTML = '<div class="pub"><div class="pubhero"><div class="dot"></div><div class="grow"><h1>' + esc(t.name) + (t.tag ? ' <span class="pill">' + esc(t.tag) + '</span>' : '') + '</h1>' + (t.bio ? '<p>' + esc(t.bio) + '</p>' : '') +
    '<div class="row">' + linkBtn('twitter', 'X / Twitter') + linkBtn('twitch', 'Twitch') + linkBtn('youtube', 'YouTube') + linkBtn('discord', 'Discord') + linkBtn('website', 'Website') + linkBtn('vlr', 'VLR.gg') + '</div></div>' +
    (res.length ? '<div class="hero-stats">' + statLine(w + '–' + (res.length - w), 'recent maps') + '</div>' : '') + '</div>' +
    '<h2>Roster</h2><div class="pcards">' + (t.roster || []).map(p => '<div class="pcard"><span class="av" style="width:52px;height:52px;font-size:21px">' + esc(String(p.ign || '?').slice(0, 2).toUpperCase()) + '</span><div class="nm">' + esc(p.ign || '') + '</div>' +
      '<div class="row" style="justify-content:center;gap:4px">' + rolePill(p.role) + (p.igl ? '<span class="pill yellow">IGL</span>' : '') + '</div>' + (p.rank ? '<div style="margin-top:8px">' + rankPill(p.rank) + '</div>' : '') + (p.peak ? '<div class="small muted">Peak ' + esc(p.peak) + '</div>' : '') + (p.riot_id ? '<div class="small muted">' + esc(p.riot_id) + '</div>' : '') + '</div>').join('') + '</div>' +
    ((t.staff || []).length ? '<p class="small muted" style="margin-top:10px">Staff: ' + t.staff.map(s => esc(s.name) + ' (' + esc(s.role) + ')').join(', ') + '</p>' : '') +
    (res.length ? '<h2 style="margin-top:20px">Recent results</h2><div class="tablewrap"><table><thead><tr><th>Date</th><th>Event</th><th>Opponent</th><th>Map</th><th class="num">Score</th></tr></thead><tbody>' +
      res.map(m => '<tr><td>' + (m.date ? fmtDate(m.date) : '') + '</td><td>' + esc(m.event || '') + '</td><td>' + esc(m.opponent || '') + '</td><td>' + esc(m.map || '') + '</td><td class="num"><span class="fdot ' + (Number(m.rounds_won) > Number(m.rounds_lost) ? 'w' : 'l') + '"></span> ' + (m.rounds_won ?? '') + '–' + (m.rounds_lost ?? '') + '</td></tr>').join('') + '</tbody></table></div>' : '') +
    '<p class="small muted" style="margin-top:24px">Powered by Team Hub · <a href="' + esc(location.pathname) + '">Run your team on Team Hub</a></p></div>';
}
COACH.publicpage = async function (box) {
  const t = S.team || {}; const L = t.public_links || {};
  const url = location.origin + location.pathname + '#/t/' + encodeURIComponent(t.public_slug || '');
  box.innerHTML = '<div class="card stack" style="max-width:640px"><h2>Public team page</h2><p class="small muted">A page anyone can open without signing in: roster (in-game names, roles, ranks), staff, bio, links and recent official results. Scrims, stats, plans and everything else stay private.</p>' +
    '<form id="pf" class="stack"><label class="row"><input type="checkbox" name="on"' + (t.public_enabled ? ' checked' : '') + '> <b>Page is public</b></label>' +
    '<label class="f"><span>Page address</span><div class="row"><span class="small muted">' + esc(location.host) + '/#/t/</span><input name="slug" value="' + esc(t.public_slug || '') + '" placeholder="' + esc(String(t.tag || t.name || 'team').toLowerCase().replace(/[^a-z0-9]+/g, '')) + '" style="max-width:200px" pattern="[A-Za-z0-9-]{2,30}"></div></label>' +
    '<label class="f"><span>Bio</span><textarea name="bio" rows="3" placeholder="NA Valorant team chasing VCT. Looking for scrims.">' + esc(t.public_bio || '') + '</textarea></label>' +
    ['twitter', 'twitch', 'youtube', 'discord', 'website', 'vlr'].map(k => '<label class="f"><span>' + ({ twitter: 'X / Twitter', twitch: 'Twitch', youtube: 'YouTube', discord: 'Discord invite', website: 'Website', vlr: 'VLR.gg team page' })[k] + '</span><input name="l_' + k + '" value="' + esc(L[k] || '') + '" placeholder="https://…"></label>').join('') +
    '<label class="row small"><input type="checkbox" name="results"' + (L.show_results !== false ? ' checked' : '') + '> Show recent official results (scrims are never shown)</label>' +
    '<label class="row small"><input type="checkbox" name="riot"' + (L.show_riot_ids ? ' checked' : '') + '> Show players\' Riot IDs</label>' +
    '<div class="row"><button class="btn">Save</button>' + (t.public_enabled && t.public_slug ? '<a class="btn ghost small" href="' + esc(url) + '" target="_blank" rel="noopener">Open page</a><button type="button" class="btn ghost small" id="cpp">Copy link</button>' : '') + '</div></form></div>' +
    '<div class="card stack" style="max-width:640px;margin-top:14px"><h2>Map pool for the veto simulator</h2><p class="small muted">The maps currently in competitive rotation. Used by the Veto simulator.</p><div id="am">' + mapChecks((t.active_maps || []).join(', ')) + '</div><div><button class="btn small" id="amsave">Save map pool</button></div></div>';
  $('#pf').onsubmit = async e => { e.preventDefault(); const f = e.target; const links = {}; ['twitter', 'twitch', 'youtube', 'discord', 'website', 'vlr'].forEach(k => { const v = f['l_' + k].value.trim(); if (v) links[k] = v; });
    links.show_results = f.results.checked; links.show_riot_ids = f.riot.checked;
    const slug = f.slug.value.trim().toLowerCase();
    if (f.on.checked && !slug) { toast('Pick a page address first'); return; }
    const { error } = await sb.from('teams').update({ public_enabled: f.on.checked, public_slug: slug || null, public_bio: f.bio.value.trim() || null, public_links: links }).eq('id', t.id);
    if (error) { toast(/duplicate|unique/i.test(error.message) ? 'That address is taken — try another' : error.message); return; }
    toast('Saved'); await loadMe(); COACH.publicpage(box); };
  if ($('#cpp')) $('#cpp').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { toast(url); } };
  $('#amsave').onclick = async () => { const maps = $$('#am [name=maps]:checked').map(c => c.value); const { error } = await sb.from('teams').update({ active_maps: maps.length ? maps : null }).eq('id', t.id); toast(error ? error.message : 'Saved'); if (!error) await loadMe(); };
};

// ----- cached member list for the leaderboard (names/roles of teammates)
const _origCached = cached;
cached = async function (table, opts) {
  if (table === 'profiles_list') {
    if (!S.me || !S.me.team_id) return [];
    if (!S.cache.profiles_list) {
      // Never load every approved account into a team's roster view. Only
      // profiles belonging to the active team may be joined to its roster.
      const pending = sb.from('profiles')
        .select('id,display_name,ign,role,is_igl,is_trial,is_coach,staff_role,approved,discord,avatar_url,riot_id,rank,rank_rr,peak_rank,rank_updated')
        .eq('approved', true)
        .eq('team_id', S.me.team_id)
        .then(({ data, error }) => {
          if (error) throw error;
          const rows = data || [];
          S.cache.profiles_list = rows;
          return rows;
        }).catch(err => {
          delete S.cache.profiles_list;
          throw err;
        });
      S.cache.profiles_list = pending;
    }
    return S.cache.profiles_list;
  }
  return _origCached(table, opts);
};


// =============================================================== ANALYTICS
// Everything here works from the round-by-round data on each logged game (matches.rounds).
// Riot-imported scrims also carry first kills (fk), buys (buy / obuy) and the plant site.
const BUYS = ['pistol', 'eco', 'semi', 'full'];
const BUY_LABEL = { pistol: 'Pistol', eco: 'Eco', semi: 'Force / half buy', full: 'Full buy' };
const END_LABEL = { elim: 'Elimination', det: 'Spike detonated', defuse: 'Spike defused', time: 'Time ran out', ff: 'Surrender' };
function roundsOf(m) { return Array.isArray(m && m.rounds) ? m.rounds.filter(r => r && typeof r.w === 'boolean') : []; }
function rateOf(list) { const n = list.length, w = list.filter(r => r.w).length; return { w: w, l: n - w, n: n, p: n ? w / n : null }; }
function teamAnalytics(matches) {
  const games = (matches || []).filter(m => roundsOf(m).length);
  const R = [];
  games.forEach(m => roundsOf(m).forEach((r, i) => R.push(Object.assign({ i: i, map: m.map, mid: m.id }, r))));
  const after = won => { const out = []; games.forEach(m => { const rs = roundsOf(m); [0, 12].forEach(p => { if (!rs[p] || rs[p].w !== won) return; [p + 1, p + 2].forEach(j => { if (rs[j] && j < p + 12) out.push(rs[j]); }); }); }); return rateOf(out); };
  const fkR = R.filter(r => r.fk === 'us' || r.fk === 'them');
  const ends = {};
  R.forEach(r => { if (!r.end) return; const k = (r.side === 'A' ? 'A' : 'D') + (r.w ? 'W' : 'L'); ends[k] = ends[k] || {}; ends[k][r.end] = (ends[k][r.end] || 0) + 1; });
  let longest = 0; games.forEach(m => { let cur = 0; roundsOf(m).forEach(r => { cur = r.w ? 0 : cur + 1; longest = Math.max(longest, cur); }); });
  const maps = groupBy(R, 'map').map(([map, list]) => ({ map: map, games: new Set(list.map(r => r.mid)).size, all: rateOf(list), atk: rateOf(list.filter(r => r.side === 'A')), def: rateOf(list.filter(r => r.side === 'D')),
    pistols: rateOf(list.filter(r => r.i === 0 || r.i === 12)), fk: fkR.filter(r => r.map === map).length ? rateOf(fkR.filter(r => r.map === map).map(r => ({ w: r.fk === 'us' }))) : null }))
    .sort((a, b) => b.all.n - a.all.n);
  const sites = {}; R.filter(r => r.side === 'A' && r.site).forEach(r => { const k = r.map + ' ' + r.site; sites[k] = sites[k] || []; sites[k].push(r); });
  return {
    games: games.length, rounds: R.length, all: rateOf(R), atk: rateOf(R.filter(r => r.side === 'A')), def: rateOf(R.filter(r => r.side === 'D')),
    pistols: rateOf(R.filter(r => r.i === 0 || r.i === 12)), conv: after(true), comeback: after(false),
    fkRounds: fkR.length, fkShare: fkR.length ? fkR.filter(r => r.fk === 'us').length / fkR.length : null,
    afterFkUs: rateOf(fkR.filter(r => r.fk === 'us')), afterFkThem: rateOf(fkR.filter(r => r.fk === 'them')),
    econRounds: R.filter(r => r.buy).length,
    byBuy: BUYS.map(b => Object.assign({ b: b }, rateOf(R.filter(r => r.buy === b)))),
    vsBuy: BUYS.map(b => Object.assign({ b: b }, rateOf(R.filter(r => r.obuy === b)))),
    antiEco: rateOf(R.filter(r => r.obuy === 'eco' && (r.buy === 'full' || r.buy === 'semi'))),
    upsets: rateOf(R.filter(r => (r.buy === 'eco' || r.buy === 'semi') && r.obuy === 'full')),
    fullVsFull: rateOf(R.filter(r => r.buy === 'full' && r.obuy === 'full')),
    ends: ends, longestLosing: longest, maps: maps,
    sites: Object.keys(sites).map(k => Object.assign({ k: k }, rateOf(sites[k]))).sort((a, b) => b.n - a.n)
  };
}
function playerAnalytics(ps) {
  const by = new Map();
  (ps || []).forEach(r => { const n = normName(r.player); if (!n) return; if (!by.has(n)) by.set(n, { name: String(r.player).replace(/\s*\*\s*trial\s*$/i, ''), rows: [] }); by.get(n).rows.push(r); });
  return Array.from(by.values()).map(p => {
    const rows = p.rows, R = sum(rows, 'rounds'), k = sum(rows, 'kills'), d = sum(rows, 'deaths');
    const withOpen = rows.filter(r => r.first_kills != null || r.first_deaths != null), oR = sum(withOpen, 'rounds');
    const fk = sum(withOpen, 'first_kills'), fd = sum(withOpen, 'first_deaths');
    const withTr = rows.filter(r => r.traded_deaths != null), trD = sum(withTr, 'deaths');
    const grades = rows.map(perfScore).filter(x => x != null);
    return { name: p.name, maps: rows.length, rounds: R, kd: d ? k / d : (k || null), kpr: R ? k / R : null, dpr: R ? d / R : null, apr: R ? sum(rows, 'assists') / R : null,
      fk: fk, fd: fd, openMaps: withOpen.length, fkpr: oR ? fk / oR : null, fdpr: oR ? fd / oR : null, open: fk + fd ? fk / (fk + fd) : null,
      trades: sum(withTr, 'trades'), tradedPct: trD ? sum(withTr, 'traded_deaths') / trD : null, trMaps: withTr.length,
      hs: avg(rows.filter(r => r.true_hs_pct != null), 'true_hs_pct'), score: grades.length ? grades.reduce((a, b) => a + b, 0) / grades.length : null };
  }).sort((a, b) => (b.score || 0) - (a.score || 0));
}
// Weak spots, most important first. Each one says what to practise.
function buildInsights(an, players, work) {
  const out = [];
  const add = (sev, area, title, detail, focus, drill, extra) => out.push(Object.assign({ sev: sev, area: area, title: title, detail: detail, focus: focus, drill: drill }, extra || {}));
  const P = v => Math.round(v * 100) + '%';
  const maps = an.maps.filter(m => m.all.n >= 20);
  if (maps.length >= 2) {
    const worst = maps.slice().sort((a, b) => a.all.p - b.all.p)[0];
    if (worst.all.p < 0.5) add(60 + (0.5 - worst.all.p) * 100, 'Map', 'Weakest map: ' + worst.map, 'Round win ' + P(worst.all.p) + ' over ' + worst.games + ' game(s) (' + worst.all.w + '–' + worst.all.l + ').', worst.map + ' map practice',
      'Walk the map as a five: defaults, rotations and two executes per site. Review the lost rounds from the last ' + worst.map + ' VOD.', { map: worst.map });
  }
  an.maps.forEach(m => {
    if (m.atk.n >= 10 && m.atk.p < 0.42) add(50 + (0.42 - m.atk.p) * 120, 'Executes', 'Attack on ' + m.map + ': ' + m.atk.w + '–' + m.atk.l, 'Only ' + P(m.atk.p) + ' of attack rounds won.', m.map + ' attack executes',
      'Rehearse two set plays per site with full util until timings are clean; drill post-plant positions after each one.', { map: m.map });
    if (m.def.n >= 10 && m.def.p < 0.42) add(50 + (0.42 - m.def.p) * 120, 'Defense setups', 'Defense on ' + m.map + ': ' + m.def.w + '–' + m.def.l, 'Only ' + P(m.def.p) + ' of defense rounds won.', m.map + ' defense setups & retakes',
      'Lock in a default setup per site, then run 3v3 and 4v3 retakes on each site.', { map: m.map });
  });
  if (an.pistols.n >= 4 && an.pistols.p < 0.5) add(55 + (0.5 - an.pistols.p) * 80, 'Pistols', 'Pistol rounds: ' + an.pistols.w + '/' + an.pistols.n + ' won', 'Pistols swing the next two rounds too.', 'Pistol rounds',
    'Script one attack and one defense pistol for each map in the pool; run each one five times in a custom.');
  if (an.conv.n >= 4 && an.conv.p < 0.7) add(50 + (0.7 - an.conv.p) * 100, 'Economy', 'Converting won pistols: ' + P(an.conv.p), 'Rounds 2–3 after a won pistol should be near-automatic (' + an.conv.w + '/' + an.conv.n + ').', 'Bonus rounds after pistol',
    'Agree the buy after a won pistol (who keeps what), play together off the man advantage and don\'t dry-peek into shotguns.');
  if (an.antiEco.n >= 3 && an.antiEco.p < 0.8) add(45 + (0.8 - an.antiEco.p) * 100, 'Economy', 'Anti-eco rounds: ' + an.antiEco.w + '/' + an.antiEco.n + ' won', 'Losing rounds when they save gives away the economy.', 'Anti-eco discipline',
    'Hold long angles at range, never swing alone into close corners, trade in pairs and use util to clear shotgun spots.');
  if (an.fkRounds >= 15 && an.fkShare < 0.48) add(50 + (0.48 - an.fkShare) * 120, 'Opening duels', 'Opening duels: we get the first kill ' + P(an.fkShare) + ' of the time', 'After the first kill we win ' + P(an.afterFkUs.p || 0) + ' of rounds; after giving it up, ' + P(an.afterFkThem.p || 0) + '.', 'Opening duels with util',
    'Entry with util first (flash, drone, dart), then the swing. 1v1 entry drills in the range, deathmatch for first-bullet accuracy.');
  if (an.afterFkUs.n >= 10 && an.afterFkUs.p < 0.7) add(40 + (0.7 - an.afterFkUs.p) * 100, 'Trades', 'Throwing the man advantage: ' + P(an.afterFkUs.p) + ' after first kill', 'A 5v4 should be won most of the time.', 'Playing the man advantage',
    'Practise slowing down after the first pick: group up, take space together, don\'t give free refrags.');
  const dl = (an.ends.DL || {}), dlN = Object.values(dl).reduce((a, b) => a + b, 0);
  if (dlN >= 8 && (dl.det || 0) / dlN > 0.35) add(40 + ((dl.det || 0) / dlN) * 30, 'Retakes', 'Failed retakes: ' + (dl.det || 0) + ' of ' + dlN + ' defense losses end in a detonation', 'The site falls and we can\'t get it back in time.', 'Retakes',
    '3v2 and 4v3 retake drills on every site; agree the util order for each retake.');
  const al = (an.ends.AL || {}), alN = Object.values(al).reduce((a, b) => a + b, 0);
  if (alN >= 8 && (al.defuse || 0) / alN > 0.3) add(40 + ((al.defuse || 0) / alN) * 30, 'Post-plant', 'Post-plant: ' + (al.defuse || 0) + ' of ' + alN + ' attack losses are defuses', 'We plant and still lose the round.', 'Post-plant setups',
    'Learn two plant spots per site with crossfires; save util (mollies, stuns) to stop the defuse.');
  if (alN >= 8 && (al.time || 0) / alN > 0.15) add(35 + ((al.time || 0) / alN) * 40, 'Executes', 'Running out of time on attack (' + (al.time || 0) + ' rounds)', 'Calls come too late.', 'Pace & mid-round calls',
    'Set a hard decision time (about 0:40 left) for the IGL; practise fast fallback executes.');
  (players || []).forEach(p => {
    if (p.openMaps >= 3 && p.fdpr != null && p.fdpr > 0.16 && p.fd > p.fk) add(35 + p.fdpr * 100, 'Opening duels', p.name + ': ' + num(p.fdpr, 2) + ' first deaths per round', p.fk + ' first kills vs ' + p.fd + ' first deaths over ' + p.openMaps + ' maps.', 'Opening duels: ' + p.name,
      'Only take first contact with util or a teammate ready to trade; work on off-angles and jiggle-peeking for info.', { player: p.name, metric: 'fd_round' });
    if (p.trMaps >= 3 && p.tradedPct != null && p.tradedPct < 0.2) add(30 + (0.2 - p.tradedPct) * 100, 'Trades', p.name + ' dies alone: ' + P(p.tradedPct) + ' of deaths traded', 'Positioning too far from teammates.', 'Trade spacing: ' + p.name,
      'Play within trade distance of a teammate; call your position before you peek.', { player: p.name, metric: 'traded' });
  });
  const hi = (work || []).filter(w => w.approved && w.status !== 'Fixed' && w.priority === 'High');
  if (hi.length) add(30 + hi.length * 4, 'Work on', hi.length + ' high-priority Work on item' + (hi.length > 1 ? 's' : '') + ' still open', hi.slice(0, 3).map(w => String(w.issue || '').slice(0, 60)).join(' · '), 'Open Work on items', 'Go through the high-priority items from the Work on board as a team.');
  return out.sort((a, b) => b.sev - a.sev);
}

function bar2(p) { return '<div class="bar sm"><div style="width:' + Math.round((p || 0) * 100) + '%"></div></div>'; }
function rateCell(x) { return x && x.n ? '<b>' + pct(x.p) + '</b> <span class="muted small">' + x.w + '–' + x.l + '</span>' : '<span class="muted">–</span>'; }
PAGES.analytics = async function (el) {
  const parts = location.hash.split('/'); const typ = parts[2] || 'scrim', per = parts[3] || '90';
  const [allMatches, ps, work] = await Promise.all([cached('matches'), can('team_stats') ? cached('player_stats') : [], cached('work_on')]);
  const since = per === 'all' ? null : addDays(todayISO(), -Number(per));
  const inRange = m => (typ === 'all' || matchType(m).toLowerCase() === typ) && (!since || String(m.date || '') >= since);
  const matches = allMatches.filter(inRange);
  const an = teamAnalytics(matches);
  const keys = new Set(matches.map(m => (m.date || '') + '|' + String(m.map || '').toLowerCase()));
  const psIn = ps.filter(r => (!since || String(r.date || '') >= since) && (typ === 'all' || keys.has((r.date || '') + '|' + String(r.map || '').toLowerCase())));
  const players = playerAnalytics(psIn);
  const insights = buildInsights(an, players, work);
  S.lastInsights = insights;
  const tab = (href, label, on) => '<a href="' + href + '" class="' + (on ? 'active' : '') + '">' + label + '</a>';
  const noRounds = matches.filter(m => !roundsOf(m).length).length;
  const ends = (k, label) => { const e = an.ends[k] || {}; const n = Object.values(e).reduce((a, b) => a + b, 0); if (!n) return '';
    return '<div class="endrow"><b>' + label + '</b>' + Object.keys(e).sort((a, b) => e[b] - e[a]).map(x => '<span class="pill">' + esc(END_LABEL[x] || x) + ' ' + Math.round(e[x] / n * 100) + '%</span>').join(' ') + '</div>'; };
  const econ = an.econRounds ? panel('Economy', '<span class="small muted">' + an.econRounds + ' rounds with buy data</span>',
      '<div class="tablewrap"><table><thead><tr><th>What we bought</th><th class="num">Rounds</th><th>Win %</th><th></th><th>What they bought</th><th class="num">Rounds</th><th>Our win %</th></tr></thead><tbody>' +
      BUYS.map((b, i) => { const x = an.byBuy[i], y = an.vsBuy[i]; return '<tr><td>' + BUY_LABEL[b] + '</td><td class="num">' + x.n + '</td><td>' + rateCell(x) + '</td><td style="width:16px"></td><td>' + BUY_LABEL[b] + '</td><td class="num">' + y.n + '</td><td>' + rateCell(y) + '</td></tr>'; }).join('') +
      '</tbody></table></div><div class="mini-kpis" style="margin-top:12px">' + kpi(an.antiEco.n ? pct(an.antiEco.p) : '–', 'Anti-eco (they save)') + kpi(an.upsets.n ? pct(an.upsets.p) : '–', 'Our eco/force vs full') + kpi(an.fullVsFull.n ? pct(an.fullVsFull.p) : '–', 'Full buy vs full buy') + '</div>')
    : panel('Economy', '', '<p class="small muted" style="margin:0">Buy data comes from Riot-imported scrims (custom games with linked players). Once a few are in, you\'ll see win % on eco, force and full-buy rounds here.</p>');
  el.innerHTML = '<div class="page-h"><div><h1>Scrim analytics</h1><p class="muted">Round-by-round patterns from logged games, and the weak spots worth practising.</p></div>' +
    (isStaff() ? '<a class="btn small" href="#/practice/build">Build practice plan</a>' : '') + '</div>' +
    '<div class="row spread" style="margin-bottom:6px"><div class="tabs" style="margin:0">' + tab('#/analytics/scrim/' + per, 'Scrims', typ === 'scrim') + tab('#/analytics/official/' + per, 'Official', typ === 'official') + tab('#/analytics/all/' + per, 'All games', typ === 'all') + '</div>' +
    '<div class="tabs" style="margin:0">' + tab('#/analytics/' + typ + '/30', '30 days', per === '30') + tab('#/analytics/' + typ + '/90', '90 days', per === '90') + tab('#/analytics/' + typ + '/all', 'All time', per === 'all') + '</div></div>' +
    (!an.games ? empty(matches.length ? 'These games don\'t have round-by-round results yet. Riot-imported scrims fill them in automatically.' : 'No games in this period yet.') :
    '<div class="kpis">' + kpi(pct(an.all.p), 'Round win %') + kpi(pct(an.atk.p), 'Attack rounds') + kpi(pct(an.def.p), 'Defense rounds') + kpi(an.pistols.n ? an.pistols.w + '/' + an.pistols.n : '–', 'Pistols won') +
      kpi(an.conv.n ? pct(an.conv.p) : '–', 'After a won pistol') + kpi(an.fkShare == null ? '–' : pct(an.fkShare), 'First kill is ours') + '</div>' +
    (noRounds ? '<p class="small muted" style="margin-top:-6px">' + an.games + ' game(s) with round data; ' + noRounds + ' more without (hand-logged scores only).</p>' : '') +
    panel('Weak spots to practise', isStaff() ? '<a class="small" href="#/practice/build">Turn into a practice plan →</a>' : '',
      insights.length ? '<div class="insights">' + insights.slice(0, 8).map((x, i) => '<div class="insight"><div class="row spread"><div><span class="pill ' + (x.sev >= 60 ? 'red' : x.sev >= 45 ? 'yellow' : '') + '">' + esc(x.area) + '</span> <b>' + esc(x.title) + '</b></div>' +
        (isStaff() ? '<button class="btn small ghost" data-ins="' + i + '">→ Work on</button>' : '') + '</div><div class="small muted" style="margin-top:4px">' + esc(x.detail) + '</div><div class="small" style="margin-top:4px"><span class="muted">Practise:</span> ' + esc(x.drill) + '</div></div>').join('') + '</div>'
        : '<p class="small muted" style="margin:0">Nothing stands out yet. More games with round data make this sharper.</p>') +
    '<div class="an-grid">' +
    panel('Pistols & the rounds after', '', '<div class="mini-kpis">' + kpi(an.pistols.n ? pct(an.pistols.p) : '–', 'Pistol win %') + kpi(an.conv.n ? pct(an.conv.p) : '–', 'Rounds 2–3 after a win') + kpi(an.comeback.n ? pct(an.comeback.p) : '–', 'Rounds 2–3 after a loss') + '</div>' +
      '<p class="small muted" style="margin:10px 0 0">After a won pistol, rounds 2–3 should be close to 100%. After a lost one, every round won is a break of their economy.</p>') +
    panel('Opening duels', '', an.fkRounds ? '<div class="mini-kpis">' + kpi(pct(an.fkShare), 'First kill is ours') + kpi(pct(an.afterFkUs.p), 'Win % after our first kill') + kpi(pct(an.afterFkThem.p), 'Win % after their first kill') + '</div>' +
      '<p class="small muted" style="margin:10px 0 0">From ' + an.fkRounds + ' rounds with kill data.</p>' : '<p class="small muted" style="margin:0">First-kill data comes from Riot-imported scrims.</p>') +
    '</div>' +
    panel('By map', '', '<div class="tablewrap"><table><thead><tr><th>Map</th><th class="num">Games</th><th>Rounds</th><th>Attack</th><th>Defense</th><th>Pistols</th><th>First kill ours</th></tr></thead><tbody>' +
      an.maps.map(m => '<tr><td><b>' + esc(m.map) + '</b></td><td class="num">' + m.games + '</td><td>' + rateCell(m.all) + bar2(m.all.p) + '</td><td>' + rateCell(m.atk) + '</td><td>' + rateCell(m.def) + '</td><td>' + rateCell(m.pistols) + '</td><td>' + (m.fk ? pct(m.fk.p) : '<span class="muted">–</span>') + '</td></tr>').join('') + '</tbody></table></div>') +
    panel('How rounds end', '<span class="small muted">longest losing streak: ' + an.longestLosing + '</span>', ends('AW', 'Attack wins') + ends('AL', 'Attack losses') + ends('DW', 'Defense wins') + ends('DL', 'Defense losses') +
      (an.sites.length ? '<div class="endrow"><b>Attack by plant site</b>' + an.sites.slice(0, 8).map(s => '<span class="pill">' + esc(s.k) + ' ' + s.w + '–' + s.l + '</span>').join(' ') + '</div>' : '')) +
    econ + compsPanel(matches, psIn)) +
    (players.length ? panel('Players', '<span class="small muted">' + psIn.length + ' map stat lines</span>', '<div class="tablewrap"><table><thead><tr><th>Player</th><th class="num">Maps</th><th class="num">K/D</th><th class="num">Kills / rd</th><th class="num">First K / D</th><th class="num">Opening win %</th><th class="num">Deaths traded</th><th class="num">HS %</th><th class="num">Grade</th></tr></thead><tbody>' +
      players.map(p => '<tr><td><b>' + playerLink(p.name) + '</b></td><td class="num">' + p.maps + '</td><td class="num">' + num(p.kd, 2) + '</td><td class="num">' + num(p.kpr, 2) + '</td><td class="num">' + (p.openMaps ? p.fk + ' / ' + p.fd : '–') + '</td><td class="num">' + pct(p.open) + '</td><td class="num">' + pct(p.tradedPct) + '</td><td class="num">' + pct(p.hs) + '</td><td class="num">' + (p.score != null ? gradePill({}, p.score) : '–') + '</td></tr>').join('') +
      '</tbody></table></div>') : '');
  $$('[data-ins]', el).forEach(b => b.onclick = () => { const x = insights[Number(b.dataset.ins)];
    editRow('work_on', { issue: x.title + ' — ' + x.detail, tip: x.drill, drill: x.focus, area: TABLES.work_on.fields.find(f => f.k === 'area').options.includes(x.area) ? x.area : null, player: x.player || 'Team', priority: x.sev >= 60 ? 'High' : 'Medium', status: 'Open', date: todayISO(), source: 'Scrim analytics', approved: true, metric: x.metric ? METRICS[x.metric].label : null }, () => { S.cache = {}; render(); }); });
};

// =============================================================== PRACTICE PLAN
const PDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function makePracticePlan(insights, opts) {
  opts = opts || {};
  const days = (opts.days && opts.days.length ? opts.days : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']).slice();
  const mins = Number(opts.minutes) || 120;
  const top = (insights || []).filter(x => !x.player).slice(0, 4), indiv = (insights || []).filter(x => x.player).slice(0, 3);
  const generic = [{ area: 'Aim', focus: 'Team deathmatch & duels', drill: 'Deathmatch, then 1v1s off common angles on the maps you play next.' }, { area: 'Comms', focus: 'Comms & mid-round calls', drill: 'Review one lost round per map: who called what, and what the call should have been.' }];
  const focus = top.length ? top : generic;
  const items = [];
  days.forEach((d, i) => {
    const a = focus[i % focus.length], b = focus.length > 1 ? focus[(i + 1) % focus.length] : null;
    const block1 = Math.round(mins * 0.4), block2 = b ? Math.round(mins * 0.25) : 0, warm = 15, rest = Math.max(0, mins - warm - block1 - block2);
    items.push({ day: d, minutes: warm, focus: 'Warm-up', detail: 'Aim routine and role drills from the daily check-in.' });
    items.push({ day: d, minutes: block1, focus: a.focus, detail: a.drill, area: a.area });
    if (b) items.push({ day: d, minutes: block2, focus: b.focus, detail: b.drill, area: b.area });
    if (rest >= 20) items.push({ day: d, minutes: rest, focus: i % 2 ? 'Scrim or custom 5v5' : 'VOD review', detail: i % 2 ? 'Play with the focus above in mind; log the result so analytics keep up.' : 'Watch the lost rounds from the last scrim, add what we find to Work on.' });
  });
  indiv.forEach((x, i) => items.push({ day: days[i % days.length], minutes: 20, focus: x.focus, detail: x.drill, area: x.area, player: x.player }));
  return items;
}
function weekStartISO(off) { return isoOf(weekMonday(off || 0)); }
PAGES.practice = async function (el) {
  const coach = isStaff();
  const parts = location.hash.split('/');
  const plans = await db.list('practice_plans', { order: 'week_start', asc: false, limit: 60 });
  const thisWeek = weekStartISO(0);
  if (parts[2] === 'build' && coach) return practiceEditor(el, null, plans);
  const id = Number(parts[2]) || null;
  if (id && parts[3] === 'edit' && coach) return practiceEditor(el, plans.find(p => p.id === id), plans);
  const plan = id ? plans.find(p => p.id === id) : (plans.find(p => p.week_start === thisWeek && (p.published || coach)) || plans.find(p => p.week_start > thisWeek && (p.published || coach)) || plans.find(p => p.published || coach));
  const me = S.me, mine = it => !it.player || (me && [me.ign, me.display_name].filter(Boolean).some(n => normName(n) === normName(it.player)));
  el.innerHTML = '<div class="page-h"><div><h1>Practice plan</h1><p class="muted">What we practise this week, built from our scrim results and the Work on board.</p></div>' +
    (coach ? '<div class="row">' + (plan ? '<a class="btn small ghost" href="#/practice/' + plan.id + '/edit">Edit</a>' : '') + '<a class="btn small" href="#/practice/build">Build a new plan</a></div>' : '') + '</div>' +
    (plan ? '<div class="row" style="gap:8px;margin-bottom:12px"><b>' + esc(plan.title || 'Week of ' + fmtDate(plan.week_start)) + '</b><span class="muted small">week of ' + fmtDate(plan.week_start) + '</span>' + (plan.published ? '<span class="pill green">Players can see it</span>' : '<span class="pill yellow">Draft</span>') + '</div>' +
      (plan.notes ? '<div class="card quote small" style="margin-bottom:12px">' + inlineMd(plan.notes) + '</div>' : '') +
      '<div class="pweek">' + PDAYS.map(d => { const list = (plan.items || []).filter(it => it.day === d); if (!list.length) return '';
        const total = list.filter(it => !it.player).reduce((a, it) => a + (Number(it.minutes) || 0), 0);
        return '<section class="card pday"><div class="row spread"><h3>' + d + '</h3><span class="muted small">' + (total ? total + ' min' : '') + '</span></div>' +
          list.map(it => '<div class="pitem' + (it.player ? ' solo' : '') + (it.player && mine(it) ? ' me' : '') + '"><div class="row spread"><b>' + esc(it.focus || '') + '</b><span class="muted small">' + (it.minutes ? esc(it.minutes) + ' min' : '') + '</span></div>' +
            (it.player ? '<span class="pill">' + esc(it.player) + '</span> ' : '') + (it.area ? '<span class="pill blue">' + esc(it.area) + '</span>' : '') + (it.detail ? '<div class="small muted" style="margin-top:4px">' + inlineMd(it.detail) + '</div>' : '') + '</div>').join('') + '</section>'; }).join('') + '</div>'
      : empty(coach ? 'No practice plan yet. Build one from your scrim data in one click.' : 'Your coach hasn\'t published a practice plan yet.', coach ? '<a class="btn small" href="#/practice/build">Build practice plan</a>' : '')) +
    (plans.length > 1 ? '<details class="item" style="margin-top:16px"><summary><span class="t">Other weeks (' + (plans.length - 1) + ')</span></summary><div class="body">' + plans.filter(p => p !== plan && (p.published || coach)).map(p => '<div><a href="#/practice/' + p.id + '">' + esc(p.title || 'Week of ' + fmtDate(p.week_start)) + '</a> <span class="muted small">' + fmtDate(p.week_start) + (p.published ? '' : ' · draft') + '</span></div>').join('') + '</div></details>' : '');
};
async function practiceEditor(el, plan, plans) {
  let insights = S.lastInsights;
  if (!plan && !insights) {
    const [matches, ps, work] = await Promise.all([cached('matches'), can('team_stats') ? cached('player_stats') : [], cached('work_on')]);
    const since = addDays(todayISO(), -90);
    const m2 = matches.filter(m => String(m.date || '') >= since);
    insights = buildInsights(teamAnalytics(m2), playerAnalytics(ps.filter(r => String(r.date || '') >= since)), work);
  }
  const used = new Set((plans || []).map(p => p.week_start));
  const ws = plan ? plan.week_start : (used.has(weekStartISO(0)) ? weekStartISO(1) : weekStartISO(0));
  let items = plan ? JSON.parse(JSON.stringify(plan.items || [])) : makePracticePlan(insights, {});
  el.innerHTML = '<div class="page-h"><div><a href="#/practice" class="small">← Practice plan</a><h1 style="margin-top:6px">' + (plan ? 'Edit practice plan' : 'Build a practice plan') + '</h1>' +
    '<p class="muted">' + (plan ? 'Change anything, then save.' : 'Built from ' + (insights && insights.length ? 'your top weak spots: ' + insights.slice(0, 4).map(x => esc(x.focus)).join(', ') : 'general practice (log more games with round data for a sharper plan)') + '. Edit anything before saving.') + '</p></div></div>' +
    '<section class="card panel"><div class="row" style="gap:12px;align-items:flex-end">' +
      '<label class="f"><span>Week starting (Monday)</span><input type="date" id="pws" value="' + esc(ws) + '"></label>' +
      '<label class="f grow"><span>Title</span><input id="ptitle" value="' + esc((plan && plan.title) || '') + '" placeholder="e.g. Fix pistols + Bind attack"></label>' +
      (!plan ? '<div class="f"><span>Practice days</span><div class="row small" id="pdays">' + PDAYS.map((d, i) => '<label><input type="checkbox" value="' + d + '"' + (i < 5 ? ' checked' : '') + '> ' + d + '</label>').join(' ') + '</div></div>' +
        '<label class="f"><span>Minutes per day</span><input id="pmin" inputmode="numeric" value="120" style="width:90px"></label><button class="btn small ghost" id="regen" type="button">Rebuild</button>' : '') +
    '</div><label class="f"><span>Note for players (optional)</span><textarea id="pnotes" rows="2">' + esc((plan && plan.notes) || '') + '</textarea></label></section>' +
    '<div id="pitems"></div><div class="row" style="margin-top:12px"><button class="btn small ghost" id="padd" type="button">＋ Add a block</button><span class="grow"></span>' +
    (plan ? '<button class="btn small ghost danger-t" id="pdel" type="button">Delete plan</button>' : '') +
    '<button class="btn ghost" id="psave" type="button">Save draft</button><button class="btn" id="ppub" type="button">Save &amp; show players</button></div>';
  const box = $('#pitems', el);
  const draw = () => {
    box.innerHTML = '<div class="tablewrap"><table class="pedit"><thead><tr><th>Day</th><th>Min</th><th>Focus</th><th>What to do</th><th>Player</th><th></th></tr></thead><tbody>' +
      items.map((it, i) => '<tr data-i="' + i + '"><td><select data-k="day">' + PDAYS.map(d => '<option' + (d === it.day ? ' selected' : '') + '>' + d + '</option>').join('') + '</select></td>' +
        '<td><input data-k="minutes" inputmode="numeric" value="' + esc(it.minutes == null ? '' : it.minutes) + '" style="width:60px"></td><td><input data-k="focus" value="' + esc(it.focus || '') + '"></td>' +
        '<td><textarea data-k="detail" rows="2">' + esc(it.detail || '') + '</textarea></td><td><input data-k="player" value="' + esc(it.player || '') + '" placeholder="Team" style="width:110px"></td>' +
        '<td><button class="btn small ghost" data-rm="' + i + '" type="button">×</button></td></tr>').join('') + '</tbody></table></div>';
    $$('[data-k]', box).forEach(inp => inp.oninput = inp.onchange = () => { const it = items[Number(inp.closest('tr').dataset.i)]; const k = inp.dataset.k; it[k] = k === 'minutes' ? (inp.value === '' ? null : Number(inp.value) || 0) : (inp.value.trim() || null); });
    $$('[data-rm]', box).forEach(b => b.onclick = () => { items.splice(Number(b.dataset.rm), 1); draw(); });
  };
  draw();
  $('#padd', el).onclick = () => { items.push({ day: 'Mon', minutes: 30, focus: '', detail: '' }); draw(); };
  if ($('#regen', el)) $('#regen', el).onclick = () => { items = makePracticePlan(insights, { days: $$('#pdays input:checked', el).map(c => c.value), minutes: $('#pmin', el).value }); draw(); };
  const save = async pub => {
    const ws2 = $('#pws', el).value; if (!ws2) { toast('Pick the week'); return; }
    const d0 = new Date(ws2 + 'T12:00:00'); d0.setDate(d0.getDate() - ((d0.getDay() + 6) % 7)); // always the Monday of that week
    const rec = { week_start: isoOf(d0), title: $('#ptitle', el).value.trim() || null, notes: $('#pnotes', el).value.trim() || null, items: items.filter(it => it.focus || it.detail), published: !!pub };
    try {
      if (plan) await db.update('practice_plans', plan.id, rec); else await db.insert('practice_plans', [rec]);
      S.cache = {}; toast(rec.published ? 'Saved — players can see it' : 'Draft saved'); location.hash = '#/practice';
    } catch (err) { toast('Couldn\'t save: ' + err.message); }
  };
  $('#psave', el).onclick = () => save(false);
  $('#ppub', el).onclick = () => save(true);
  if ($('#pdel', el)) $('#pdel', el).onclick = async () => { if (!confirm('Delete this practice plan?')) return; await db.remove('practice_plans', plan.id); S.cache = {}; location.hash = '#/practice'; };
}

// =============================================================== WORK ON: track a goal with a stat
const METRICS = {
  fd_round: { label: 'First deaths per round', lower: true, fmt: v => num(v, 2) },
  fk_round: { label: 'First kills per round', fmt: v => num(v, 2) },
  opening: { label: 'Opening duel win %', fmt: pct, isPct: true },
  kd: { label: 'K/D', fmt: v => num(v, 2) },
  traded: { label: 'Deaths traded %', fmt: pct, isPct: true },
  trade_round: { label: 'Trade kills per round', fmt: v => num(v, 2) },
  hs: { label: 'Headshot %', fmt: pct, isPct: true },
  grade: { label: 'Performance score', fmt: v => num(v, 0) },
  team_pistol: { label: 'Team: pistol win %', team: true, fmt: pct, isPct: true },
  team_atk: { label: 'Team: attack round win %', team: true, fmt: pct, isPct: true },
  team_def: { label: 'Team: defense round win %', team: true, fmt: pct, isPct: true },
  team_conv: { label: 'Team: rounds 2–3 after a won pistol', team: true, fmt: pct, isPct: true },
  team_fk: { label: 'Team: first kill is ours %', team: true, fmt: pct, isPct: true },
  team_antieco: { label: 'Team: anti-eco win %', team: true, fmt: pct, isPct: true }
};
function metricKey(v) { if (!v) return null; if (METRICS[v]) return v; const k = Object.keys(METRICS).find(x => METRICS[x].label === v); return k || null; }
function metricValue(key, rows, matches) {
  const m = METRICS[key]; if (!m) return null;
  if (m.team) { const an = teamAnalytics(matches); const x = { team_pistol: an.pistols, team_atk: an.atk, team_def: an.def, team_conv: an.conv, team_antieco: an.antiEco }[key];
    if (key === 'team_fk') return an.fkRounds ? { v: an.fkShare, n: an.games } : null; return x && x.n ? { v: x.p, n: an.games } : null; }
  if (!rows.length) return null;
  const p = playerAnalytics(rows)[0]; if (!p) return null;
  const v = { fd_round: p.fdpr, fk_round: p.fkpr, opening: p.open, kd: p.kd, traded: p.tradedPct, trade_round: p.rounds ? p.trades / p.rounds : null, hs: p.hs, grade: p.score }[key];
  return v == null ? null : { v: v, n: rows.length };
}
function workMetricHtml(w, ctx) {
  const key = metricKey(w.metric); if (!key || !ctx) return '';
  const m = METRICS[key], since = String(w.date || '').slice(0, 10);
  let before, after;
  if (m.team) {
    const ms = ctx.matches.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    before = metricValue(key, null, ms.filter(x => since && String(x.date || '') < since).slice(-8));
    after = metricValue(key, null, ms.filter(x => !since || String(x.date || '') >= since).slice(-8));
  } else {
    if (isTeamWide(w)) return '';
    const rows = ctx.ps.filter(r => normName(r.player) === normName(w.player)).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    before = metricValue(key, rows.filter(r => since && String(r.date || '') < since).slice(-8), null);
    after = metricValue(key, rows.filter(r => !since || String(r.date || '') >= since).slice(-8), null);
  }
  let target = w.target == null || w.target === '' ? null : Number(w.target); if (target != null && m.isPct && target > 1) target = target / 100;
  const better = (a, b) => m.lower ? a < b : a > b;
  const trend = before && after ? (better(after.v, before.v) ? 'up' : after.v === before.v ? 'flat' : 'down') : null;
  const hit = target != null && after ? (m.lower ? after.v <= target : after.v >= target) : null;
  return '<div class="wmetric ' + (hit ? 'hit' : trend === 'up' ? 'up' : trend === 'down' ? 'down' : '') + '"><span class="lbl">Tracking</span> <b>' + esc(m.label) + '</b>: ' +
    (before ? m.fmt(before.v) + ' before' : '<span class="muted">no games before</span>') + ' → ' + (after ? '<b>' + m.fmt(after.v) + '</b> since <span class="muted small">(' + after.n + (m.team ? ' game' : ' map') + (after.n === 1 ? '' : 's') + ')</span>' : '<span class="muted">no games since yet</span>') +
    (target != null ? ' · target ' + m.fmt(target) + (hit ? ' <span class="pill green">On target</span>' : '') : '') + (trend === 'up' && !hit ? ' <span class="pill green">Improving</span>' : trend === 'down' ? ' <span class="pill red">Getting worse</span>' : '') + '</div>';
}
async function loadTrackCtx() {
  const [ps, matches] = await Promise.all([(can('team_stats') || can('my_stats') || isStaff()) ? cached('player_stats') : [], can('team_stats') || isStaff() ? cached('matches') : []]);
  S.trackCtx = { ps: ps || [], matches: matches || [] };
  return S.trackCtx;
}

// =============================================================== OPPONENT PROFILES
function oppKey(n) { return normName(n).replace(/[^a-z0-9]+/g, ' ').trim(); }
function isPlaceholderOpp(n) { return !n || /^scrim \(from riot\)$/i.test(String(n).trim()) || /^(tbd|unknown|-|–)$/i.test(String(n).trim()); }
async function opponentList() {
  const [matches, scouting, plans, scrims, reviews] = await Promise.all([can('team_stats') ? cached('matches') : [], cached('opponent_scouting'), db.list('game_plans', { limit: 500 }).catch(() => []), listScrims().catch(() => []), isStaff() ? cached('reviews') : []]);
  const by = new Map();
  const touch = (name, f) => { if (isPlaceholderOpp(name)) return; const k = oppKey(name); if (!k) return; let o = Array.from(by.values()).find(x => sameOpp(x.name, name));
    if (!o) { o = { name: String(name).trim(), games: [], reports: [], plans: [], scrims: [], reviews: [] }; by.set(k, o); } f(o); };
  matches.forEach(m => touch(m.opponent, o => o.games.push(m)));
  scouting.forEach(s => touch(s.opponent, o => o.reports.push(s)));
  plans.forEach(p => touch(p.opponent, o => o.plans.push(p)));
  scrims.forEach(s => touch(s.opponent, o => o.scrims.push(s)));
  if (isStaff()) reviews.filter(isOurs).forEach(r => touch(r.opponent, o => o.reviews.push(r)));
  return Array.from(by.values()).map(o => { const w = o.games.filter(isWin).length; const dates = o.games.map(g => g.date).filter(Boolean).sort();
    const next = o.scrims.filter(s => s.status === 'Planned' && new Date(s.starts_at).getTime() > Date.now() - 3 * 3600000).sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))[0];
    return Object.assign(o, { w: w, l: o.games.length - w, last: dates[dates.length - 1] || null, next: next || null }); })
    .sort((a, b) => (b.next ? 1 : 0) - (a.next ? 1 : 0) || String(b.last || '').localeCompare(String(a.last || '')) || b.games.length - a.games.length);
}
async function opponentsTab(box) {
  const list = await opponentList();
  if (!list.length) { box.innerHTML = empty('No opponents yet. They show up here once you book scrims, log results or add scouting reports.'); return; }
  box.innerHTML = '<div class="oppgrid">' + list.map(o => '<a class="card oppcard" href="#/scouting/team/' + encodeURIComponent(o.name) + '"><div class="row spread"><b>' + esc(o.name) + '</b>' +
    (o.games.length ? '<span class="pill ' + (o.w > o.l ? 'green' : o.w < o.l ? 'red' : '') + '">' + o.w + '–' + o.l + '</span>' : '') + '</div>' +
    '<div class="small muted" style="margin-top:6px">' + [o.games.length ? o.games.length + ' map' + (o.games.length > 1 ? 's' : '') + ' played' : 'Not played yet', o.reports.length ? o.reports.length + ' report' + (o.reports.length > 1 ? 's' : '') : '', o.plans.length ? 'game plan' : ''].filter(Boolean).join(' · ') + '</div>' +
    (o.next ? '<div class="small" style="margin-top:6px"><span class="pill blue">Next: ' + esc(new Date(o.next.starts_at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })) + '</span></div>' : o.last ? '<div class="small muted" style="margin-top:6px">Last played ' + fmtDate(o.last) + '</div>' : '') + '</a>').join('') + '</div>';
}
async function opponentProfile(el, name) {
  const list = await opponentList();
  const o = list.find(x => sameOpp(x.name, name)) || { name: name, games: [], reports: [], plans: [], scrims: [], reviews: [], w: 0, l: 0 };
  const games = o.games.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || b.id - a.id);
  const an = teamAnalytics(games);
  const comps = (await cached('comp_notes')).filter(c => sameOpp(c.team, o.name));
  const byMap = groupBy(games, 'map').map(([m, l]) => ({ m: m, w: l.filter(isWin).length, l: l.length - l.filter(isWin).length, rw: sum(l, 'rounds_won'), rl: sum(l, 'rounds_lost') }));
  const cfg = TABLES.opponent_scouting;
  el.innerHTML = '<div class="page-h"><div><a href="#/scouting/teams" class="small">← All opponents</a><h1 style="margin-top:6px">' + esc(o.name) + '</h1>' +
    (o.next ? '<p class="muted">Next scrim ' + esc(fmtWhen(o.next.starts_at)) + (o.next.maps ? ' · ' + esc(o.next.maps) : '') + '</p>' : '') + '</div>' +
    (isStaff() ? '<div class="row"><button class="btn small ghost" id="oaddrep">Add scouting report</button><a class="btn small ghost" href="#/plans">Game plans</a></div>' : '') + '</div>' +
    '<div class="kpis">' + kpi(o.games.length ? o.w + '–' + o.l : '–', 'Maps vs them') + kpi(games.length ? pct((sum(games, 'rounds_won')) / Math.max(1, sum(games, 'rounds_won') + sum(games, 'rounds_lost'))) : '–', 'Round win %') +
      kpi(an.rounds ? pct(an.atk.p) : '–', 'Attack vs them') + kpi(an.rounds ? pct(an.def.p) : '–', 'Defense vs them') + kpi(an.pistols.n ? an.pistols.w + '/' + an.pistols.n : '–', 'Pistols') + kpi(o.last ? fmtDate(o.last) : '–', 'Last played') + '</div>' +
    (byMap.length ? panel('Maps vs ' + esc(o.name), '', '<div class="row" style="gap:8px">' + byMap.map(x => '<span class="pill ' + (x.w > x.l ? 'green' : x.w < x.l ? 'red' : '') + '">' + esc(x.m) + ' ' + x.w + '–' + x.l + ' <span class="muted">(' + x.rw + '–' + x.rl + ' rds)</span></span>').join('') + '</div>') : '') +
    (games.length ? panel('Games', '', '<div class="tablewrap"><table><thead><tr><th>Date</th><th>Map</th><th class="num">Score</th><th>Rounds</th><th>Type</th><th></th></tr></thead><tbody>' +
      games.map(m => '<tr><td>' + (m.date ? fmtDate(m.date) : '–') + '</td><td><b>' + esc(m.map || '–') + '</b></td><td class="num"><span class="fdot ' + (isWin(m) ? 'w' : 'l') + '"></span> ' + (Number(m.rounds_won) || 0) + '–' + (Number(m.rounds_lost) || 0) + '</td><td>' + (roundStrip(m.rounds) || '<span class="muted small">–</span>') + '</td><td>' + esc(matchType(m)) + '</td><td>' + gameVodLink(m) + '</td></tr>').join('') +
      '</tbody></table></div>') : '') +
    panel('Scouting reports', '', o.reports.length ? o.reports.map(r => '<details class="item" open><summary><div class="t">' + esc([r.map, r.date ? fmtDate(r.date) : ''].filter(Boolean).join(' · ') || 'Report') + '</div></summary><div class="body">' + detailFields(cfg, r, ['opponent']) +
      rowActions('opponent_scouting', r, { cls: 'end' }) + '</div></details>').join('') : '<p class="small muted" style="margin:0">No scouting report yet.' + (isStaff() ? ' Add one with what you learn about how they play.' : '') + '</p>') +
    (comps.length ? panel('Comps they ran', '', comps.map(c => '<div class="small"><b>' + esc([c.a1, c.a2, c.a3, c.a4, c.a5].filter(Boolean).join(', ')) + '</b>' + (c.map ? ' <span class="pill">' + esc(c.map) + '</span>' : '') + (c.weaknesses ? '<div class="muted">' + inlineMd(c.weaknesses) + '</div>' : '') + '</div>').join('<hr>')) : '') +
    (o.plans.length || o.reviews.length ? panel('Plans & VODs', '', o.plans.map(p => '<div><a href="#/plans/' + p.id + '">Game plan' + (p.match_date ? ' · ' + fmtDate(p.match_date) : '') + '</a></div>').join('') + o.reviews.map(r => '<div><a href="#/reviews/' + r.id + '">▶ ' + esc(r.title || 'VOD review') + '</a> <span class="muted small">' + (r.date ? fmtDate(r.date) : '') + '</span></div>').join('')) : '');
  if ($('#oaddrep', el)) $('#oaddrep', el).onclick = () => editRow('opponent_scouting', { opponent: o.name, date: todayISO() }, () => { S.cache = {}; render(); });
  $$('[data-repedit]', el).forEach(b => b.onclick = () => editRow('opponent_scouting', o.reports.find(r => r.id === Number(b.dataset.repedit)), () => { S.cache = {}; render(); }));
}
function gameVodLink(m) {
  if (m.review_id && isStaff()) return '<a class="small" href="#/reviews/' + m.review_id + '">▶ VOD</a>';
  const vi = videoInfo(m.vod_link); return vi ? '<a class="small" href="' + esc(vi.url) + '" target="_blank" rel="noopener">▶ VOD</a>' : '';
}

// =============================================================== VOD REVIEW: jump to any round
// YouTube players report their current time through postMessage once we say we're listening.
const YT_TIME = { t: null, at: 0 };
window.addEventListener('message', e => {
  if (!/youtube(-nocookie)?\.com$/.test(String(e.origin).replace(/^https?:\/\//, '').replace(/^www\./, ''))) return;
  let d = e.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (er) { return; } }
  if (d && d.info && typeof d.info.currentTime === 'number') { YT_TIME.t = d.info.currentTime; YT_TIME.at = Date.now(); }
});
function ytListen(frame) {
  if (!frame) return;
  const hello = () => { try { frame.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*'); } catch (e) { /* not ready */ } };
  frame.addEventListener('load', () => { hello(); setTimeout(hello, 800); });
  hello();
}
function ytNow() { return YT_TIME.t != null && Date.now() - YT_TIME.at < 3000 ? YT_TIME.t : null; }
async function reviewRoundsPanel(el, r, vi, seek) {
  const matches = can('team_stats') || isStaff() ? await cached('matches') : [];
  let game = matches.find(m => m.review_id === r.id);
  const guess = !game && r.date ? matches.filter(m => String(m.date || '').slice(0, 10) === String(r.date).slice(0, 10) && (!r.map || String(m.map || '').toLowerCase() === String(r.map).toLowerCase()) && (!r.opponent || !m.opponent || sameOpp(m.opponent, r.opponent) || isPlaceholderOpp(m.opponent))) : [];
  if (!game && guess.length === 1) game = guess[0];
  const box = document.createElement('div'); box.id = 'vrounds';
  const host = $('.vcol', el); if (!host) return; host.appendChild(box);
  const canMark = isStaff() && vi && (vi.kind === 'yt' || vi.kind === 'tw' || vi.kind === 'file');
  const vidNow = () => { const v = $('#vodfile', el); if (v && !isNaN(v.currentTime)) return v.currentTime; return ytNow(); };
  let marking = false, nextIdx = 0;
  const draw = () => {
    const rs = game ? roundsOf(game) : [];
    if (!game) {
      box.innerHTML = isStaff() ? panel('Rounds', '', '<p class="small muted" style="margin:0 0 8px">Link this VOD to its logged game to jump to any round.</p>' +
        '<select id="vlink"><option value="">Pick the game…</option>' + matches.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 40).map(m => '<option value="' + m.id + '">' + esc([m.date ? fmtDate(m.date) : '', m.map, m.opponent ? 'vs ' + m.opponent : '', (Number(m.rounds_won) || 0) + '–' + (Number(m.rounds_lost) || 0)].filter(Boolean).join(' · ')) + '</option>').join('') + '</select>') : '';
      if ($('#vlink', box)) $('#vlink', box).onchange = async e => { const id = Number(e.target.value); if (!id) return; try { await db.update('matches', id, { review_id: r.id }); S.cache = {}; game = (await cached('matches')).find(m => m.id === id); toast('Linked'); draw(); } catch (err) { toast('Error: ' + err.message); } };
      return;
    }
    if (!rs.length) { box.innerHTML = panel('Rounds', '', '<p class="small muted" style="margin:0">This game has a final score but no round-by-round results.</p>'); return; }
    const marked = rs.filter(x => x.t != null).length;
    while (nextIdx < rs.length && rs[nextIdx].t != null && marking) nextIdx++;
    box.innerHTML = panel('Rounds', '<span class="small muted">' + esc([game.map, (Number(game.rounds_won) || 0) + '–' + (Number(game.rounds_lost) || 0)].join(' · ')) + (marked ? ' · ' + marked + '/' + rs.length + ' timed' : '') + '</span>',
      '<div class="vround-strip">' + rs.map((x, i) => (i === 12 ? '<span class="rgap"></span>' : '') + '<button type="button" class="vr ' + (x.w ? 'w' : 'l') + (x.side === 'A' ? ' atk' : ' def') + (i === 0 || i === 12 ? ' p' : '') + (x.t != null ? ' timed' : '') + (marking && i === nextIdx ? ' next' : '') + '" data-ri="' + i + '" title="' +
        esc('R' + (i + 1) + ' · ' + (x.side === 'A' ? 'Attack' : 'Defense') + ' · ' + (x.w ? 'Won' : 'Lost') + (x.end ? ' · ' + (END_LABEL[x.end] || x.end) : '') + (x.fkp ? ' · first kill ' + x.fkp : '') + (x.buy ? ' · ' + BUY_LABEL[x.buy] : '') + (x.t != null ? ' · ' + fmtTs(x.t) : '')) + '">' + (i + 1) + '</button>').join('') + '</div>' +
      '<p class="small muted" style="margin:8px 0 0">' + (marked ? 'Click a round to jump to it.' : (canMark ? 'No round times yet. Press “Mark round times”, play the VOD and press the button as each round starts.' : 'Round times haven\'t been marked yet.')) + '</p>' +
      (canMark ? '<div class="row" style="margin-top:10px;gap:8px">' + (marking ? '<button class="btn small" id="vmarknow" type="button">Round ' + (nextIdx + 1) + ' starts now</button><button class="btn small ghost" id="vmarkdone" type="button">Done</button>' : '<button class="btn small ghost" id="vmark" type="button">' + (marked ? 'Edit round times' : 'Mark round times') + '</button>') +
        (marking ? '<span class="small muted">' + (vi.kind === 'yt' ? 'Or click any round to type its time.' : 'Twitch: click a round to type its time (mm:ss).') + '</span>' : '') + '</div>' : ''));
    $$('[data-ri]', box).forEach(b => b.onclick = async () => {
      const i = Number(b.dataset.ri), x = rs[i];
      if (marking) { const v = prompt('Round ' + (i + 1) + ' starts at (e.g. 12:34)', x.t != null ? fmtTs(x.t) : (vidNow() != null ? fmtTs(vidNow()) : '')); if (v === null) return;
        await setT(i, v.trim() === '' ? null : tsToSec(v)); nextIdx = i + 1; draw(); return; }
      if (x.t != null) seek(x.t); else if (canMark) toast('This round has no time yet — use “Mark round times”');
    });
    if ($('#vmark', box)) $('#vmark', box).onclick = () => { marking = true; nextIdx = rs.findIndex(x => x.t == null); if (nextIdx < 0) nextIdx = 0; draw(); };
    if ($('#vmarkdone', box)) $('#vmarkdone', box).onclick = () => { marking = false; draw(); };
    if ($('#vmarknow', box)) $('#vmarknow', box).onclick = async () => {
      const t = vidNow();
      if (t == null) { const v = prompt('Couldn\'t read the video time. Type when round ' + (nextIdx + 1) + ' starts (e.g. 12:34):', ''); if (!v) return; await setT(nextIdx, tsToSec(v)); }
      else await setT(nextIdx, Math.max(0, Math.round(t) - 1));
      nextIdx++; if (nextIdx >= rs.length) { marking = false; toast('All rounds timed ✓'); } draw();
    };
  };
  async function setT(i, t) {
    const rs = (Array.isArray(game.rounds) ? game.rounds : []).map(x => Object.assign({}, x));
    if (!rs[i]) return; if (t == null) delete rs[i].t; else rs[i].t = t;
    const patch = { rounds: rs }; if (!game.review_id) patch.review_id = r.id;
    try { await db.update('matches', game.id, patch); game.rounds = rs; game.review_id = r.id; S.cache = {}; } catch (err) { toast('Couldn\'t save: ' + err.message); }
  }
  draw();
}

// Home: today's block from this week's practice plan
async function homePractice(box) {
  if (!box) return;
  const ws = weekStartISO(0);
  const plans = await db.list('practice_plans', { eq: { week_start: ws }, limit: 3 });
  const plan = plans.find(p => p.published) || (isStaff() ? plans[0] : null);
  if (!plan) { if (isStaff()) box.innerHTML = panel('Practice this week', '<a class="small" href="#/practice/build">Build plan →</a>', '<p class="small muted" style="margin:0">No practice plan for this week yet. One click builds it from your scrim data.</p>'); return; }
  const day = PDAYS[(new Date().getDay() + 6) % 7];
  const me = S.me, mine = it => !it.player || (me && [me.ign, me.display_name].filter(Boolean).some(n => normName(n) === normName(it.player)));
  const today = (plan.items || []).filter(it => it.day === day && mine(it));
  box.innerHTML = panel('Practice today', '<a class="small" href="#/practice">Full week →</a>', today.length ? today.map(it => '<div class="pitem' + (it.player ? ' me' : '') + '"><div class="row spread"><b>' + esc(it.focus || '') + '</b><span class="muted small">' + (it.minutes ? esc(it.minutes) + ' min' : '') + '</span></div>' + (it.detail ? '<div class="small muted">' + inlineMd(it.detail) + '</div>' : '') + '</div>').join('') : '<p class="small muted" style="margin:0">Rest day on the plan. 💤</p>');
}

// =============================================================== COACH: merge player names in stats
COACH.names = async function (box) {
  const [ps, team] = await Promise.all([db.list('player_stats', { limit: 5000 }), teamPlayers()]);
  const roster = team.players.map(p => p.ign || p.name).filter(Boolean);
  const known = new Set(roster.map(normName));
  const counts = new Map(); ps.forEach(r => { const n = String(r.player || '').trim(); if (!n) return; counts.set(n, (counts.get(n) || 0) + 1); });
  const names = Array.from(counts.entries()).sort((a, b) => (known.has(normName(a[0])) ? 1 : 0) - (known.has(normName(b[0])) ? 1 : 0) || b[1] - a[1]);
  box.innerHTML = '<p class="muted small" style="max-width:760px">Every name that appears in the player stats. If someone shows up under two names (an alt account, a typo, a sub with their Riot name), pick who they really are and their stats are merged into one player everywhere.</p>' +
    '<div class="tablewrap"><table><thead><tr><th>Name in stats</th><th class="num">Map lines</th><th>Status</th><th>Merge into</th></tr></thead><tbody>' +
    names.map(([n, c]) => { const ok = known.has(normName(n)); return '<tr><td><b>' + esc(n) + '</b></td><td class="num">' + c + '</td><td>' + (ok ? '<span class="pill green">On roster</span>' : '<span class="pill yellow">Not on roster</span>') + '</td>' +
      '<td><div class="row" style="gap:6px"><select data-from="' + esc(n) + '"><option value="">—</option>' + roster.filter(x => normName(x) !== normName(n)).map(x => '<option>' + esc(x) + '</option>').join('') + '</select><button class="btn small ghost" data-merge="' + esc(n) + '">Merge</button></div></td></tr>'; }).join('') +
    '</tbody></table></div>';
  $$('[data-merge]', box).forEach(b => b.onclick = async () => {
    const from = b.dataset.merge, sel = $$('select[data-from]', box).find(s => s.dataset.from === from), to = sel && sel.value;
    if (!to) { toast('Pick who ' + from + ' really is'); return; }
    if (!confirm('Merge all ' + counts.get(from) + ' stat line(s) for "' + from + '" into ' + to + '?')) return;
    b.disabled = true;
    try {
      for (const t of ['player_stats', 'utility_usage']) { const { error } = await sb.from(t).update({ player: to }).eq('team_id', S.me.team_id).eq('player', from); if (error && t === 'player_stats') throw error; }
      S.cache = {}; toast('Merged ' + from + ' into ' + to); COACH.names(box);
    } catch (err) { toast('Error: ' + err.message); b.disabled = false; }
  });
};


// =============================================================== SMALL SVG LINE CHART
function lineChart(series, opts) {
  opts = opts || {};
  const W = opts.w || 640, H = opts.h || 170, P = { l: 34, r: 10, t: 10, b: 22 };
  const all = series.flatMap(s => s.pts.map(p => p.y)).filter(v => v != null && !isNaN(v));
  const n = Math.max(1, ...series.map(s => s.pts.length));
  if (!all.length || n < 2) return '<p class="small muted" style="margin:0">Not enough games yet for a trend.</p>';
  let lo = opts.min != null ? opts.min : Math.min(...all), hi = opts.max != null ? opts.max : Math.max(...all);
  if (hi === lo) { hi += 1; lo -= 1; }
  const X = i => P.l + (W - P.l - P.r) * (n === 1 ? 0.5 : i / (n - 1)), Y = v => P.t + (H - P.t - P.b) * (1 - (v - lo) / (hi - lo));
  const fmt = opts.fmt || (v => Math.round(v * 100) / 100);
  const grid = [lo, (lo + hi) / 2, hi].map(v => '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" class="cg"/><text x="' + (P.l - 4) + '" y="' + (Y(v) + 3) + '" class="ct" text-anchor="end">' + esc(fmt(v)) + '</text>').join('');
  const ref = opts.ref != null && opts.ref >= lo && opts.ref <= hi ? '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + Y(opts.ref) + '" y2="' + Y(opts.ref) + '" class="cref"/>' : '';
  const lines = series.map((s, si) => { const pts = s.pts.map((p, i) => p.y == null || isNaN(p.y) ? null : [X(i), Y(p.y), p]).filter(Boolean);
    return '<polyline class="cl c' + si + '" points="' + pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + '"/>' +
      pts.map(p => '<circle class="cd c' + si + '" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3"><title>' + esc((p[2].label ? p[2].label + ' · ' : '') + s.name + ' ' + fmt(p[2].y)) + '</title></circle>').join(''); }).join('');
  const labels = (series[0].pts || []).map((p, i) => (n <= 12 || i % Math.ceil(n / 10) === 0) && p.short ? '<text x="' + X(i) + '" y="' + (H - 6) + '" class="ct" text-anchor="middle">' + esc(p.short) + '</text>' : '').join('');
  const legend = series.length > 1 ? '<div class="clegend">' + series.map((s, si) => '<span><i class="c' + si + '"></i>' + esc(s.name) + '</span>').join('') + '</div>' : '';
  return '<div class="chart"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opts.label || 'Trend') + '">' + grid + ref + lines + labels + '</svg>' + legend + '</div>';
}

// =============================================================== PLAYER PROFILE
function playerLink(name) { const n = String(name || '').replace(/\s*\*\s*trial\s*$/i, ''); return '<a href="#/player/' + encodeURIComponent(n) + '">' + esc(n) + '</a>'; }
PAGES.player = async function (el) {
  const name = decodeURIComponent(location.hash.split('/').slice(2).join('/') || '');
  const me = S.me, mine = me && [me.ign, me.display_name].filter(Boolean).some(n => normName(n) === normName(name));
  if (!can('team_stats') && !mine && !isStaff()) { el.innerHTML = empty('You can only see your own profile.', '<a class="btn small" href="#/home">Home</a>'); return; }
  const [team, ps, work, matches] = await Promise.all([teamPlayers(), cached('player_stats'), cached('work_on'), can('team_stats') || isStaff() ? cached('matches') : []]);
  await loadTrackCtx().catch(() => null);
  const p = team.players.find(x => [x.name, x.ign].filter(Boolean).some(n => normName(n) === normName(name))) || { name: name };
  const rows = ps.filter(r => normName(r.player) === normName(name) || (p.ign && normName(r.player) === normName(p.ign))).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || a.id - b.id);
  const pa = playerAnalytics(rows)[0];
  const resultOf = r => { const m = matches.find(x => (r.match_id && x.id === r.match_id) || (x.date === r.date && String(x.map || '').toLowerCase() === String(r.map || '').toLowerCase())); return m ? isWin(m) : null; };
  const pts = rows.map(r => ({ label: fmtDate(r.date) + ' ' + (r.map || ''), short: r.date ? String(r.date).slice(5).replace('-', '/') : '', grade: perfScore(r), kd: Number(r.deaths) ? r.kills / r.deaths : Number(r.kills) || null }));
  const roll = (arr, k, n) => arr.map((x, i) => { const w = arr.slice(Math.max(0, i - n + 1), i + 1).map(y => y[k]).filter(v => v != null); return w.length ? w.reduce((a, b) => a + b, 0) / w.length : null; });
  const gR = roll(pts, 'grade', 3);
  const byKey = (k) => groupBy(rows.filter(r => r[k]), k).map(([v, list]) => { const a = playerAnalytics(list)[0]; const res = list.map(resultOf).filter(x => x != null);
    return { v: v, maps: list.length, kd: a.kd, score: a.score, open: a.open, w: res.filter(Boolean).length, n: res.length }; }).sort((a, b) => b.maps - a.maps);
  const agents = byKey('agent'), maps = byKey('map');
  const items = work.filter(w => w.approved !== false && normName(w.player) === normName(name));
  const recent = rows.slice(-5), before = rows.slice(-10, -5);
  const avgG = l => { const g = l.map(perfScore).filter(x => x != null); return g.length ? g.reduce((a, b) => a + b, 0) / g.length : null; };
  const form = avgG(recent), prevForm = avgG(before);
  el.innerHTML = '<div class="page-h"><div class="row" style="gap:14px">' + avatar(p, 56) + '<div><h1 style="margin:0">' + esc(p.name || name) + '</h1><div class="row small" style="gap:6px;margin-top:4px">' + rolePill(p.role) +
      (p.is_igl ? '<span class="pill yellow">IGL</span>' : '') + (p.is_trial ? '<span class="pill yellow">Trial</span>' : '') + (p.rank ? rankPill(p.rank, true) : '') + (p.discord ? '<span class="muted">@' + esc(p.discord) + '</span>' : '') + '</div></div></div>' +
      '<a class="small" href="#/team">← Team</a></div>' +
    (p.rs ? panel('Ranked & recent games (Riot)', '', riotLine(p.rs, true)) : '') +
    (!rows.length ? empty('No scrim stats for ' + esc(name) + ' yet.') :
    '<div class="kpis">' + kpi(pa.maps, 'Maps') + kpi(num(pa.kd, 2), 'K/D') + kpi(pa.score != null ? gradePill({}, pa.score) : '–', 'Avg grade') + kpi(pct(pa.open), 'Opening duels won') + kpi(pct(pa.tradedPct), 'Deaths traded') + kpi(pct(pa.hs), 'HS %') + '</div>' +
    (form != null && prevForm != null ? '<p class="small" style="margin-top:-6px">Last 5 maps: <b>' + gradePill({}, form) + '</b> vs ' + gradePill({}, prevForm) + ' the 5 before — ' + (form > prevForm + 2 ? '<span class="pill green">trending up</span>' : form < prevForm - 2 ? '<span class="pill red">trending down</span>' : '<span class="pill">steady</span>') + '</p>' : '') +
    panel('Performance over time', '<span class="small muted">grade per map (line: 3-map average)</span>', lineChart([{ name: 'Grade', pts: pts.map(x => ({ y: x.grade, label: x.label, short: x.short })) }, { name: '3-map avg', pts: gR.map((y, i) => ({ y: y, label: pts[i].label, short: pts[i].short })) }], { min: 40, max: 100, ref: 72, fmt: v => Math.round(v), label: 'Grade over time' })) +
    panel('K/D over time', '', lineChart([{ name: 'K/D', pts: pts.map(x => ({ y: x.kd, label: x.label, short: x.short })) }], { min: 0, ref: 1, label: 'K/D over time' })) +
    '<div class="an-grid">' +
    panel('Agents', '', '<div class="tablewrap"><table><thead><tr><th>Agent</th><th class="num">Maps</th><th class="num">K/D</th><th class="num">Grade</th><th class="num">Won</th></tr></thead><tbody>' +
      agents.map(a => '<tr><td><b>' + esc(a.v) + '</b></td><td class="num">' + a.maps + '</td><td class="num">' + num(a.kd, 2) + '</td><td class="num">' + (a.score != null ? gradePill({}, a.score) : '–') + '</td><td class="num">' + (a.n ? a.w + '/' + a.n : '–') + '</td></tr>').join('') + '</tbody></table></div>') +
    panel('Maps', '', '<div class="tablewrap"><table><thead><tr><th>Map</th><th class="num">Played</th><th class="num">K/D</th><th class="num">Grade</th><th class="num">Won</th></tr></thead><tbody>' +
      maps.map(a => '<tr><td><b>' + esc(a.v) + '</b></td><td class="num">' + a.maps + '</td><td class="num">' + num(a.kd, 2) + '</td><td class="num">' + (a.score != null ? gradePill({}, a.score) : '–') + '</td><td class="num">' + (a.n ? a.w + '/' + a.n : '–') + '</td></tr>').join('') + '</tbody></table></div>') +
    '</div>' +
    panel('Recent maps', '', '<div class="tablewrap"><table><thead><tr><th>Date</th><th>Map</th><th>Agent</th><th class="num">K / D / A</th><th class="num">First K / D</th><th class="num">Grade</th>' + (canEdit('player_stats') ? '<th></th>' : '') + '</tr></thead><tbody>' +
      rows.slice().reverse().slice(0, 12).map(r => '<tr><td>' + fmtDate(r.date) + '</td><td>' + esc(r.map || '–') + '</td><td>' + esc(r.agent || '–') + '</td><td class="num">' + (r.kills ?? '–') + ' / ' + (r.deaths ?? '–') + ' / ' + (r.assists ?? '–') + '</td><td class="num">' + (r.first_kills ?? '–') + ' / ' + (r.first_deaths ?? '–') + '</td><td class="num">' + gradePill(r) + '</td>' + (canEdit('player_stats') ? '<td class="num" style="white-space:nowrap">' + rowActions('player_stats', r) + '</td>' : '') + '</tr>').join('') + '</tbody></table></div>')) +
    (items.length ? panel('Work on', '<a class="small" href="#/workon/' + encodeURIComponent(name) + '">All →</a>', '<div class="wgrid">' + items.filter(w => w.status !== 'Fixed').slice(0, 6).map(w => workCard(w, { coachView: isStaff() })).join('') + '</div>' +
      (items.filter(w => w.status === 'Fixed').length ? '<p class="small muted">' + items.filter(w => w.status === 'Fixed').length + ' item(s) fixed.</p>' : '')) : '');
  wireWork(el, items, () => render());
};

// =============================================================== COMPS THAT WIN (from player stats agents)
function compStats(matches, ps) {
  const out = [];
  matches.forEach(m => {
    const lines = ps.filter(r => (r.match_id && r.match_id === m.id) || (!r.match_id && r.date === m.date && String(r.map || '').toLowerCase() === String(m.map || '').toLowerCase()));
    const agents = Array.from(new Set(lines.map(r => r.agent).filter(Boolean))).sort();
    if (agents.length === 5) out.push({ map: m.map, comp: agents.join(', '), win: isWin(m), rw: Number(m.rounds_won) || 0, rl: Number(m.rounds_lost) || 0 });
  });
  return groupBy(out, 'map').map(([map, list]) => ({ map: map, comps: groupBy(list, 'comp').map(([comp, l]) => ({ comp: comp, n: l.length, w: l.filter(x => x.win).length, rw: sum(l, 'rw'), rl: sum(l, 'rl') }))
    .sort((a, b) => b.n - a.n || b.w - a.w) }));
}
function compsPanel(matches, ps) {
  const cs = compStats(matches, ps);
  if (!cs.length) return panel('Comps we ran', '', '<p class="small muted" style="margin:0">Shows once games have all five players\' agents logged (Riot imports do this automatically).</p>');
  return panel('Comps we ran', '<span class="small muted">from games with all five agents logged</span>', cs.map(m => '<div class="comprow"><b>' + esc(m.map) + '</b><div>' +
    m.comps.map(c => '<div class="small"><span class="pill ' + (c.w / c.n >= 0.5 ? 'green' : 'red') + '">' + c.w + '–' + (c.n - c.w) + '</span> ' + esc(c.comp) + ' <span class="muted">· rounds ' + c.rw + '–' + c.rl + '</span></div>').join('') + '</div></div>').join(''));
}

// =============================================================== WEEKLY REPORT (staff)
PAGES.report = async function (el) {
  if (!isStaff()) { el.innerHTML = '<p>Coaches only.</p>'; return; }
  const off = Number(location.hash.split('/')[2]) || 0;
  const mon = weekMonday(off), sun = new Date(mon); sun.setDate(sun.getDate() + 6);
  const from = isoOf(mon), to = isoOf(sun), pFrom = addDays(from, -7), pTo = addDays(from, -1);
  const [matches, ps, work, team, checkins, plans] = await Promise.all([cached('matches'), cached('player_stats'), db.list('work_on', { order: 'date', limit: 2000 }), teamPlayers(),
    db.list('checkins', { gte: { day: pFrom }, order: 'day', limit: 3000 }).catch(() => []), db.list('practice_plans', { eq: { week_start: from }, limit: 3 }).catch(() => [])]);
  const inW = (d, a, b) => d && String(d).slice(0, 10) >= a && String(d).slice(0, 10) <= b;
  const wk = matches.filter(m => inW(m.date, from, to)), prev = matches.filter(m => inW(m.date, pFrom, pTo));
  const anW = teamAnalytics(wk), anP = teamAnalytics(prev);
  const rec = l => { const w = l.filter(isWin).length; return w + '–' + (l.length - w); };
  const rp = l => { const a = sum(l, 'rounds_won'), b = sum(l, 'rounds_lost'); return a + b ? a / (a + b) : null; };
  const delta = (a, b) => a == null || b == null ? '' : ' <span class="' + (a >= b ? 'up' : 'down') + ' small">' + (a >= b ? '▲' : '▼') + ' ' + Math.abs(Math.round((a - b) * 100)) + '</span>';
  const psW = ps.filter(r => inW(r.date, from, to)), psP = ps.filter(r => inW(r.date, pFrom, pTo));
  const plW = playerAnalytics(psW).filter(p => p.maps >= 1), plP = new Map(playerAnalytics(psP).map(p => [normName(p.name), p]));
  const top = plW.filter(p => p.score != null)[0];
  const improved = plW.map(p => { const b = plP.get(normName(p.name)); return b && b.score != null && p.score != null ? Object.assign({ d: p.score - b.score }, p) : null; }).filter(Boolean).sort((a, b) => b.d - a.d)[0];
  const active = team.players.filter(p => p.user_id && !p.bench);
  const ciRows = active.map(p => { const mine = checkins.filter(c => c.user_id === p.user_id && inW(c.day, from, to)); return { p: p, n: mine.length, mins: sum(mine, 'minutes') }; });
  const daysSoFar = Math.max(1, Math.min(7, Math.floor((Math.min(Date.now(), sun.getTime() + 86400000) - mon.getTime()) / 86400000)));
  const opened = work.filter(w => inW(w.date, from, to)), fixed = work.filter(w => w.status === 'Fixed' && inW(w.fixed_at, from, to)), back = work.filter(w => w.came_back && (w.seen || []).some(s => inW(s.date, from, to)));
  const plan = plans.find(x => x.published) || plans[0];
  const label = 'Week of ' + mon.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const text = [teamName() + ' — ' + label,
    'Results: ' + (wk.length ? rec(wk) + ' in maps, ' + pct(rp(wk)) + ' of rounds' + (prev.length ? ' (last week ' + rec(prev) + ', ' + pct(rp(prev)) + ')' : '') : 'no games logged'),
    anW.rounds ? 'Attack ' + pct(anW.atk.p) + ' · Defense ' + pct(anW.def.p) + ' · Pistols ' + anW.pistols.w + '/' + anW.pistols.n : '',
    top ? 'Top performer: ' + top.name + ' (' + letterOf(top.score) + ', ' + num(top.kd, 2) + ' K/D)' : '',
    improved && improved.d > 0 ? 'Most improved: ' + improved.name + ' (+' + Math.round(improved.d) + ' score)' : '',
    'Check-ins: ' + ciRows.map(x => x.p.name + ' ' + x.n + '/' + daysSoFar).join(', '),
    'Work on: ' + opened.length + ' new, ' + fixed.length + ' fixed' + (back.length ? ', ' + back.length + ' came back' : ''),
    plan ? 'Practice plan: ' + (plan.title || 'set') : ''].filter(Boolean).join('\n');
  el.innerHTML = '<div class="page-h"><div><h1>Weekly report</h1><p class="muted">' + esc(label) + ' — results, form, check-ins and progress in one place.</p></div>' +
    '<div class="row"><a class="btn small ghost" href="#/report/' + (off - 1) + '">← Previous</a>' + (off < 0 ? '<a class="btn small ghost" href="#/report/' + (off + 1) + '">Next →</a>' : '') + '<button class="btn small" id="rcopy">Copy for Discord</button></div></div>' +
    '<div class="kpis">' + kpi(wk.length ? rec(wk) : '–', 'Maps this week') + kpi(pct(rp(wk)) + delta(rp(wk), rp(prev)), 'Round win %') + kpi(anW.rounds ? pct(anW.atk.p) + delta(anW.atk.p, anP.atk.p) : '–', 'Attack') +
      kpi(anW.rounds ? pct(anW.def.p) + delta(anW.def.p, anP.def.p) : '–', 'Defense') + kpi(anW.pistols.n ? anW.pistols.w + '/' + anW.pistols.n : '–', 'Pistols') + kpi(opened.length + ' / ' + fixed.length, 'Work on new / fixed') + '</div>' +
    '<div class="an-grid">' +
    panel('Standouts', '', (top ? '<div class="small"><span class="muted">Top performer</span><br><b>' + playerLink(top.name) + '</b> ' + gradePill({}, top.score) + ' · ' + num(top.kd, 2) + ' K/D over ' + top.maps + ' map(s)</div>' : '<p class="small muted">No stat lines this week.</p>') +
      (improved && improved.d > 0 ? '<div class="small" style="margin-top:10px"><span class="muted">Most improved vs last week</span><br><b>' + playerLink(improved.name) + '</b> +' + Math.round(improved.d) + ' score</div>' : '')) +
    panel('Check-ins', '<a class="small" href="#/coach/checkins">Details →</a>', ciRows.length ? ciRows.map(x => '<div class="row spread small"><span>' + playerLink(x.p.name) + '</span><span>' + x.n + '/' + daysSoFar + ' days' + (x.mins ? ' · ' + x.mins + ' min' : '') + ' ' + (x.n >= daysSoFar - 1 ? '<span class="pill green">✓</span>' : x.n === 0 ? '<span class="pill red">none</span>' : '') + '</span></div>').join('') : '<p class="small muted">No linked players yet.</p>') +
    '</div>' +
    (wk.length ? panel('Games', '', '<div class="tablewrap"><table><thead><tr><th>Date</th><th>Opponent</th><th>Map</th><th class="num">Score</th><th>Rounds</th></tr></thead><tbody>' +
      wk.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map(m => '<tr><td>' + fmtDate(m.date) + '</td><td>' + esc(m.opponent || '–') + '</td><td><b>' + esc(m.map) + '</b></td><td class="num"><span class="fdot ' + (isWin(m) ? 'w' : 'l') + '"></span> ' + (Number(m.rounds_won) || 0) + '–' + (Number(m.rounds_lost) || 0) + '</td><td>' + (roundStrip(m.rounds) || '–') + '</td></tr>').join('') + '</tbody></table></div>') : '') +
    (plW.length ? panel('Players this week', '', '<div class="tablewrap"><table><thead><tr><th>Player</th><th class="num">Maps</th><th class="num">K/D</th><th class="num">Opening win %</th><th class="num">Grade</th><th class="num">vs last week</th></tr></thead><tbody>' +
      plW.map(p => { const b = plP.get(normName(p.name)); return '<tr><td><b>' + playerLink(p.name) + '</b></td><td class="num">' + p.maps + '</td><td class="num">' + num(p.kd, 2) + '</td><td class="num">' + pct(p.open) + '</td><td class="num">' + (p.score != null ? gradePill({}, p.score) : '–') + '</td><td class="num">' + (b && b.score != null && p.score != null ? (p.score >= b.score ? '<span class="up">▲ ' : '<span class="down">▼ ') + Math.abs(Math.round(p.score - b.score)) + '</span>' : '–') + '</td></tr>'; }).join('') + '</tbody></table></div>') : '') +
    panel('Work on this week', '<a class="small" href="#/workon">Board →</a>', '<div class="small">' + (opened.length ? '<b>New:</b> ' + opened.slice(0, 8).map(w => esc((isTeamWide(w) ? 'Team' : w.player) + ': ' + String(w.issue || '').slice(0, 60))).join(' · ') : 'Nothing new.') + '</div>' +
      (fixed.length ? '<div class="small" style="margin-top:6px"><b>Fixed:</b> ' + fixed.map(w => esc((isTeamWide(w) ? 'Team' : w.player) + ': ' + String(w.issue || '').slice(0, 60))).join(' · ') + '</div>' : '') +
      (back.length ? '<div class="small" style="margin-top:6px"><b>Came back:</b> ' + back.map(w => esc(String(w.issue || '').slice(0, 60))).join(' · ') + '</div>' : '')) +
    '<details class="item"><summary><span class="t">Text version</span></summary><div class="body"><pre class="rtext">' + esc(text) + '</pre></div></details>';
  $('#rcopy', el).onclick = async () => { try { await navigator.clipboard.writeText(text); toast('Copied — paste it in Discord'); } catch (e) { toast('Couldn\'t copy — open "Text version" below'); } };
};


// =============================================================== TABLE CONFIGS for new tables
const TRY_STATUSES = ['Applied', 'Trial', 'Signed', 'Passed'];
const TRY_SCORES = [['aim', 'Aim'], ['sense', 'Game sense'], ['comms', 'Comms'], ['util', 'Utility'], ['attitude', 'Attitude'], ['fit', 'Role fit']];
TABLES.tryouts = { label: 'Tryouts', order: 'created_at', req: 'name', fields: [
  F('name', 'Name / IGN'), F('riot_id', 'Riot ID (Name#TAG)'), F('discord', 'Discord username'), F('role', 'Role', 'select', ['Role'], { options: [''].concat(ROLES) }),
  F('rank', 'Rank'), F('status', 'Stage', 'select', ['Stage'], { options: TRY_STATUSES }), F('trial_start', 'Trial starts', 'date'), F('trial_end', 'Trial ends', 'date'),
  F('source', 'Where they came from (LFT post, referral…)'), F('notes', 'Notes', 'long')] };
const GOAL_METRICS = ['', 'Map win %', 'Round win %', 'Scrim maps played', 'Attack round win %', 'Defense round win %', 'Pistol win %', 'Rounds 2–3 after a won pistol', 'First kill is ours %', 'Anti-eco win %', 'Team average grade', 'Check-in rate %'];
TABLES.team_goals = { label: 'Season goals', order: 'deadline', asc: true, req: 'title', fields: [
  F('title', 'Goal (e.g. Qualify for open qualifiers)'), F('metric', 'Track with a stat (optional)', 'select', ['Metric'], { options: GOAL_METRICS }),
  F('target', 'Target (e.g. 60 for 60%, or 40 maps)', 'num'), F('since', 'Count from (date)', 'date'), F('deadline', 'Deadline', 'date'), F('notes', 'Notes for the team', 'long'), F('done', 'Achieved', 'bool')] };
STAFF_TABLES.push('tryouts', 'team_goals');

// =============================================================== ERROR LOG (owner sees it on the Health page)
const ERR_SEEN = new Set(); let errCount = 0;
function logError(message, stack) {
  try {
    if (!S.me || !sb || errCount >= 8) return;
    const key = String(message).slice(0, 200); if (ERR_SEEN.has(key)) return; ERR_SEEN.add(key); errCount++;
    Promise.resolve(sb.from('app_errors').insert([{ message: key, stack: String(stack || '').slice(0, 2000), url: location.hash.slice(0, 200), ua: navigator.userAgent.slice(0, 200) }])).then(() => {}, () => {});
  } catch (e) { /* never let logging break the page */ }
}
window.addEventListener('error', e => { if (e && e.message && !/ResizeObserver|Script error/.test(e.message)) logError(e.message, e.error && e.error.stack); });
window.addEventListener('unhandledrejection', e => { const r = e && e.reason; logError((r && r.message) || String(r), r && r.stack); });

// =============================================================== INSTALL AS AN APP
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; const b = document.getElementById('installapp'); if (b) b.hidden = false; });
function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream; }
function isStandalone() { return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; }
function installLinkHtml() {
  if (isStandalone()) return '';
  return '<button type="button" class="navbtn" id="installapp"' + (S.installEvt || isIOS() ? '' : ' hidden') + '>' + icon('bolt') + '<span>Install app</span></button>';
}
document.addEventListener('click', async e => {
  if (!e.target.closest('#installapp')) return;
  if (S.installEvt) { S.installEvt.prompt(); try { await S.installEvt.userChoice; } catch (er) { /* dismissed */ } S.installEvt = null; const b = document.getElementById('installapp'); if (b) b.hidden = true; return; }
  openModal('<h2>Install Team Hub</h2><p>On iPhone or iPad: tap the <b>Share</b> button in Safari, then <b>Add to Home Screen</b>. It opens full screen like an app.</p><div class="row"><button class="btn" data-close>Got it</button></div>');
});

// =============================================================== SEASON GOALS
async function goalValue(g, ctx) {
  const since = g.since || String(g.created_at || '').slice(0, 10) || null;
  const ms = ctx.matches.filter(m => !since || String(m.date || '') >= since);
  const an = teamAnalytics(ms);
  const rd = { w: sum(ms, 'rounds_won'), l: sum(ms, 'rounds_lost') };
  switch (g.metric) {
    case 'Map win %': return ms.length ? { v: ms.filter(isWin).length / ms.length, pct: true, n: ms.length + ' maps' } : null;
    case 'Round win %': return rd.w + rd.l ? { v: rd.w / (rd.w + rd.l), pct: true, n: ms.length + ' maps' } : null;
    case 'Scrim maps played': { const n = ms.filter(m => matchType(m) === 'Scrim').length; return { v: n, n: 'scrim maps' }; }
    case 'Attack round win %': return an.atk.n ? { v: an.atk.p, pct: true, n: an.atk.n + ' rounds' } : null;
    case 'Defense round win %': return an.def.n ? { v: an.def.p, pct: true, n: an.def.n + ' rounds' } : null;
    case 'Pistol win %': return an.pistols.n ? { v: an.pistols.p, pct: true, n: an.pistols.n + ' pistols' } : null;
    case 'Rounds 2–3 after a won pistol': return an.conv.n ? { v: an.conv.p, pct: true, n: an.conv.n + ' rounds' } : null;
    case 'First kill is ours %': return an.fkRounds ? { v: an.fkShare, pct: true, n: an.fkRounds + ' rounds' } : null;
    case 'Anti-eco win %': return an.antiEco.n ? { v: an.antiEco.p, pct: true, n: an.antiEco.n + ' rounds' } : null;
    case 'Team average grade': { const g2 = ctx.ps.filter(r => !since || String(r.date || '') >= since).map(perfScore).filter(x => x != null); return g2.length ? { v: g2.reduce((a, b) => a + b, 0) / g2.length, n: g2.length + ' stat lines', grade: true } : null; }
    case 'Check-in rate %': {
      if (!ctx.checkins) return null;
      const days = Math.max(1, Math.round((Date.now() - new Date((since || todayISO()) + 'T00:00:00').getTime()) / 86400000) + 1);
      const ppl = ctx.players || 1; const n = ctx.checkins.filter(c => !since || String(c.day || '') >= since).length;
      return { v: Math.min(1, n / (ppl * days)), pct: true, n: n + ' check-ins' };
    }
  }
  return null;
}
async function goalsCtx() {
  const [matches, ps, team] = await Promise.all([can('team_stats') || isStaff() ? cached('matches') : [], can('team_stats') || isStaff() ? cached('player_stats') : [], teamPlayers()]);
  const checkins = isStaff() ? await db.list('checkins', { gte: { day: addDays(todayISO(), -120) }, limit: 5000 }).catch(() => null) : null;
  return { matches: matches, ps: ps, checkins: checkins, players: team.players.filter(p => p.user_id && !p.bench).length };
}
function goalCard(g, val) {
  let target = g.target == null || g.target === '' ? null : Number(g.target);
  if (val && val.pct && target != null && target > 1) target = target / 100;
  const fmt = v => val && val.pct ? pct(v) : val && val.grade ? letterOf(v) + ' (' + Math.round(v) + ')' : num(v, 0);
  const prog = val && target ? Math.max(0, Math.min(1, val.v / target)) : null;
  const hit = g.done || (val && target != null && val.v >= target);
  const days = g.deadline ? Math.round((new Date(g.deadline + 'T23:59:59').getTime() - Date.now()) / 86400000) : null;
  return '<div class="goal' + (hit ? ' hit' : '') + '"><div class="row spread"><b>' + esc(g.title) + '</b><span class="row" style="gap:6px">' + (hit ? '<span class="pill green">' + (g.done ? 'Achieved' : 'On target') + '</span>' : '') +
    (days != null ? '<span class="pill ' + (days < 0 ? 'red' : days <= 14 ? 'yellow' : '') + '">' + (days < 0 ? Math.abs(days) + 'd overdue' : days === 0 ? 'Due today' : days + 'd left') + '</span>' : '') + rowActions('team_goals', g) + '</span></div>' +
    (g.metric ? '<div class="small" style="margin-top:6px">' + esc(g.metric) + ': <b>' + (val ? fmt(val.v) : '–') + '</b>' + (target != null ? ' / ' + (val ? fmt(target) : esc(g.target)) : '') + (val && val.n ? ' <span class="muted">(' + esc(val.n) + ')</span>' : '') + '</div>' +
      (prog != null ? '<div class="bar" style="margin-top:6px"><div style="width:' + Math.round(prog * 100) + '%"></div></div>' : '') : '') +
    (g.notes ? '<div class="small muted" style="margin-top:6px">' + inlineMd(g.notes) + '</div>' : '') + '</div>';
}
async function goalsHtml(goals, ctx) {
  const vals = await Promise.all(goals.map(g => g.metric ? goalValue(g, ctx) : null));
  return goals.map((g, i) => goalCard(g, vals[i])).join('');
}
PAGES.goals = async function (el) {
  const [goals, ctx] = await Promise.all([db.list('team_goals', { order: 'deadline', asc: true, limit: 200 }), goalsCtx()]);
  const open = goals.filter(g => !g.done), done = goals.filter(g => g.done);
  el.innerHTML = '<div class="page-h"><div><h1>Season goals</h1><p class="muted">What we\'re working toward this season. Goals with a stat update on their own from logged games.</p></div>' +
    addButton('team_goals', 'Add a goal', { since: todayISO() }) + '</div>' +
    (goals.length ? '<div class="goals">' + await goalsHtml(open, ctx) + '</div>' + (done.length ? '<h2 style="margin-top:20px">Achieved</h2><div class="goals">' + await goalsHtml(done, ctx) + '</div>' : '')
      : empty(isStaff() ? 'No goals yet. Add the big ones first — e.g. “Qualify for open qualifiers” with a deadline, or “Win 60% of scrim maps”.' : 'Your coach hasn\'t set season goals yet.'));
};
async function homeGoals(box) {
  if (!box) return;
  const goals = (await db.list('team_goals', { order: 'deadline', asc: true, limit: 50 })).filter(g => !g.done).slice(0, 3);
  if (!goals.length) return;
  box.innerHTML = panel('Season goals', '<a class="small" href="#/goals">All →</a>', '<div class="goals">' + await goalsHtml(goals, await goalsCtx()) + '</div>');
}

// =============================================================== TRYOUTS (staff)
function tryAvg(t) { const v = TRY_SCORES.map(([k]) => Number((t.scores || {})[k])).filter(x => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }
function tryStats(t, ps) {
  const names = [t.name, t.riot_id && t.riot_id.split('#')[0], t.riot_id].filter(Boolean).map(normName);
  const rows = ps.filter(r => names.includes(normName(r.player)));
  return rows.length ? Object.assign({ rows: rows }, playerAnalytics(rows)[0]) : null;
}
PAGES.tryouts = async function (el) {
  if (!isStaff()) { el.innerHTML = '<p>Coaches only.</p>'; return; }
  const view = location.hash.split('/')[2] || 'board';
  const [rows, ps] = await Promise.all([db.list('tryouts', { order: 'created_at', asc: false, limit: 500 }), cached('player_stats')]);
  const tab = (v, l) => '<a href="#/tryouts/' + v + '" class="' + (view === v ? 'active' : '') + '">' + l + '</a>';
  el.innerHTML = '<div class="page-h"><div><h1>Tryouts</h1><p class="muted">Track players from first contact to signed. Trial scrim stats fill in on their own when their name matches the stats.</p></div>' +
    addButton('tryouts', 'Add a player', { status: 'Applied' }) + '</div><div class="tabs">' + tab('board', 'Pipeline') + tab('compare', 'Compare trials') + '</div><div id="trbox"></div>';
  const box = $('#trbox', el);
  if (!rows.length) { box.innerHTML = empty('No one in tryouts yet. Add players as they apply (LFT posts, referrals), move them to Trial, score them after scrims, then sign or pass.'); return; }
  if (view === 'compare') {
    const list = rows.filter(t => t.status === 'Trial' || t.status === 'Signed');
    box.innerHTML = list.length ? '<div class="tablewrap"><table><thead><tr><th>Player</th><th>Role</th><th>Rank</th><th>Stage</th>' + TRY_SCORES.map(([, l]) => '<th class="num">' + l + '</th>').join('') + '<th class="num">Avg</th><th class="num">Maps</th><th class="num">K/D</th><th class="num">Grade</th><th class="num">Opening win %</th></tr></thead><tbody>' +
      list.map(t => { const st = tryStats(t, ps), a = tryAvg(t); return '<tr><td><b>' + esc(t.name) + '</b>' + (t.riot_id ? '<div class="small muted">' + esc(t.riot_id) + '</div>' : '') + '</td><td>' + rolePill(t.role) + '</td><td>' + (t.rank ? rankPill(t.rank) : '–') + '</td><td>' + esc(t.status) + '</td>' +
        TRY_SCORES.map(([k]) => '<td class="num">' + ((t.scores || {})[k] || '–') + '</td>').join('') + '<td class="num"><b>' + (a ? num(a, 1) : '–') + '</b></td><td class="num">' + (st ? st.maps : 0) + '</td><td class="num">' + (st ? num(st.kd, 2) : '–') + '</td><td class="num">' + (st && st.score != null ? gradePill({}, st.score) : '–') + '</td><td class="num">' + (st ? pct(st.open) : '–') + '</td></tr>'; }).join('') +
      '</tbody></table></div>' : empty('Move players to Trial to compare them here.');
    return;
  }
  box.innerHTML = '<div class="kanban">' + TRY_STATUSES.map(s => { const list = rows.filter(t => (t.status || 'Applied') === s);
    return '<section class="kcol"><div class="row spread"><h3>' + s + '</h3><span class="muted small">' + list.length + '</span></div>' + list.map(t => {
      const st = tryStats(t, ps), a = tryAvg(t), i = TRY_STATUSES.indexOf(s);
      return '<div class="card tcard"><div class="row spread"><b>' + esc(t.name) + '</b>' + (a ? '<span class="pill ' + (a >= 4 ? 'green' : a >= 3 ? 'yellow' : 'red') + '">' + num(a, 1) + '/5</span>' : '') + '</div>' +
        '<div class="row small" style="gap:6px;margin-top:4px">' + rolePill(t.role) + (t.rank ? rankPill(t.rank) : '') + (t.riot_id ? '<span class="muted">' + esc(t.riot_id) + '</span>' : '') + '</div>' +
        (t.trial_start || t.trial_end ? '<div class="small muted" style="margin-top:4px">Trial ' + (t.trial_start ? fmtDate(t.trial_start) : '?') + ' – ' + (t.trial_end ? fmtDate(t.trial_end) : '?') + '</div>' : '') +
        (st ? '<div class="small" style="margin-top:6px">' + st.maps + ' map' + (st.maps > 1 ? 's' : '') + ' · ' + num(st.kd, 2) + ' K/D' + (st.score != null ? ' · ' + gradePill({}, st.score) : '') + '</div>' : '') +
        '<div class="tscores">' + TRY_SCORES.map(([k, l]) => { const v = Number((t.scores || {})[k]) || 0; return '<div class="small"><span>' + l + '</span><span class="stars">' + [1, 2, 3, 4, 5].map(n => '<button type="button" data-tscore="' + t.id + ':' + k + ':' + n + '" class="' + (n <= v ? 'on' : '') + '" aria-label="' + l + ' ' + n + '">★</button>').join('') + '</span></div>'; }).join('') + '</div>' +
        (t.notes ? '<div class="small muted" style="margin-top:6px">' + inlineMd(String(t.notes).slice(0, 220)) + '</div>' : '') +
        '<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">' + (i > 0 && s !== 'Passed' ? '<button class="btn small ghost" data-tmove="' + t.id + ':' + TRY_STATUSES[i - 1] + '">←</button>' : '') +
        (s === 'Applied' ? '<button class="btn small" data-tmove="' + t.id + ':Trial">Start trial</button>' : s === 'Trial' ? '<button class="btn small" data-tmove="' + t.id + ':Signed">Sign</button><button class="btn small ghost" data-tmove="' + t.id + ':Passed">Pass</button>' : s === 'Signed' ? '<button class="btn small ghost" data-troster="' + t.id + '">Add to roster</button>' : '<button class="btn small ghost" data-tmove="' + t.id + ':Applied">Reconsider</button>') +
        rowActions('tryouts', t) + '</div></div>'; }).join('') + '</section>'; }).join('') + '</div>';
  const byId = id => rows.find(t => t.id === Number(id));
  $$('[data-tscore]', box).forEach(b => b.onclick = async () => { const [id, k, n] = b.dataset.tscore.split(':'); const t = byId(id); const sc = Object.assign({}, t.scores || {}); sc[k] = Number(sc[k]) === Number(n) ? null : Number(n);
    try { await db.update('tryouts', t.id, { scores: sc }); t.scores = sc; render(); } catch (err) { toast('Error: ' + err.message); } });
  $$('[data-tmove]', box).forEach(b => b.onclick = async () => { const [id, s] = b.dataset.tmove.split(':'); const t = byId(id); const patch = { status: s }; if (s === 'Trial' && !t.trial_start) patch.trial_start = todayISO();
    try { await db.update('tryouts', t.id, patch); toast(t.name + ' → ' + s); render(); } catch (err) { toast('Error: ' + err.message); } });
  $$('[data-troster]', box).forEach(b => b.onclick = async () => { const t = byId(b.dataset.troster);
    if (!S.me.is_coach) { toast('Only the head coach can change the roster'); return; }
    try { await db.insert('roster', [{ name: t.name, ign: (t.riot_id || '').split('#')[0] || t.name, discord: t.discord || null, role: t.role || null, is_trial: false, status: 'Active' }]); S.cache = {}; toast(t.name + ' added to the roster — send them the team code to link their account'); }
    catch (err) { toast('Couldn\'t add: ' + err.message); } });
};

// =============================================================== GETTING STARTED (coach home)
async function homeOnboarding(box) {
  if (!box || !isStaff()) return;
  let dismissed = false; try { dismissed = localStorage.getItem('th_onboard_done_' + S.me.team_id) === '1'; } catch (e) { /* private mode */ }
  if (dismissed) return;
  const [team, matches, scrims, avail, goals, plans, reviews] = await Promise.all([teamPlayers(), cached('matches').catch(() => []), listScrims().catch(() => []), db.list('availability', { limit: 50 }).catch(() => []),
    db.list('team_goals', { limit: 5 }).catch(() => []), db.list('practice_plans', { limit: 5 }).catch(() => []), cached('reviews').catch(() => [])]);
  let calDone = false; try { calDone = localStorage.getItem('th_cal_' + S.me.team_id) === '1'; } catch (e) { /* ignore */ }
  const linked = team.players.filter(p => p.user_id).length, riot = team.players.filter(p => p.rs).length;
  const steps = [
    { t: 'Invite your players', d: linked + ' of ' + Math.max(5, team.players.length) + ' have joined', ok: linked >= 5, h: '#/coach/team' },
    { t: 'Players link their Riot IDs', d: riot + ' linked — scrims and stats then import on their own', ok: riot >= 3, h: '#/team' },
    { t: 'Fill in the week\'s availability', d: avail.length + ' player(s) have', ok: avail.length >= 3, h: '#/schedule' },
    { t: 'Book or log your first scrim', d: (scrims.length + matches.length) ? 'Done' : 'Use Best times on the Schedule page', ok: scrims.length + matches.length > 0, h: '#/schedule' },
    { t: 'Set a season goal', d: goals.length ? 'Done' : 'e.g. qualify for open qualifiers', ok: goals.length > 0, h: '#/goals' },
    { t: 'Build this week\'s practice plan', d: plans.length ? 'Done' : 'One click from your scrim data', ok: plans.length > 0, h: '#/practice/build' },
    { t: 'Review your first VOD', d: reviews.length ? 'Done' : 'Paste a YouTube link', ok: reviews.length > 0, h: '#/reviews' },
    { t: 'Sync the schedule to your calendar', d: calDone ? 'Done' : 'Google / Apple calendar', ok: calDone, h: '#/schedule/cal' }];
  const n = steps.filter(s => s.ok).length;
  if (n === steps.length) return;
  box.innerHTML = panel('Getting started — ' + n + '/' + steps.length, '<button class="btn small ghost" id="obhide">Hide</button>', '<div class="bar" style="margin-bottom:10px"><div style="width:' + Math.round(n / steps.length * 100) + '%"></div></div><div class="obsteps">' +
    steps.map(s => '<a class="obstep' + (s.ok ? ' ok' : '') + '" href="' + s.h + '"><span class="obc">' + (s.ok ? '✓' : '') + '</span><span><b>' + esc(s.t) + '</b><br><span class="small muted">' + esc(s.d) + '</span></span></a>').join('') + '</div>');
  $('#obhide', box).onclick = () => { try { localStorage.setItem('th_onboard_done_' + S.me.team_id, '1'); } catch (e) { /* ignore */ } box.innerHTML = ''; };
}

// =============================================================== CALENDAR SYNC
async function calendarModal() {
  const { data: tok, error } = await sb.rpc('my_calendar_token');
  if (error || !tok) { toast('Couldn\'t get the calendar link' + (error ? ': ' + error.message : '')); return; }
  const https = CFG.SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/riot-sync?calendar=' + tok, webcal = https.replace(/^https?:/, 'webcal:');
  try { localStorage.setItem('th_cal_' + S.me.team_id, '1'); } catch (e) { /* ignore */ }
  const m = openModal('<h2>Add the team schedule to your calendar</h2><p class="muted small">Scrims and this week\'s practice plan show up in your calendar and update on their own. Keep the link to the team — anyone with it can see the schedule.</p>' +
    '<div class="row" style="gap:8px;flex-wrap:wrap;margin:12px 0"><a class="btn" href="https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(webcal) + '" target="_blank" rel="noopener">Google Calendar</a><a class="btn ghost" href="' + esc(webcal) + '">Apple / Outlook</a></div>' +
    '<label class="f"><span>Or copy the link (calendar app → Add calendar → From URL)</span><div class="row"><input id="calurl" readonly value="' + esc(https) + '" class="grow"><button type="button" class="btn small ghost" id="calcopy">Copy</button></div></label>' +
    '<p class="small muted">Google can take a few hours to pick up changes; Apple Calendar checks more often.</p>' +
    '<div class="row" style="margin-top:10px">' + (S.me.is_coach ? '<button type="button" class="btn small ghost danger-t" id="calreset">Reset link</button>' : '') + '<span class="grow"></span><button type="button" class="btn" data-close>Done</button></div>');
  const root = m || document;
  $('#calcopy', root).onclick = async () => { try { await navigator.clipboard.writeText(https); toast('Copied'); } catch (e) { $('#calurl', root).select(); } };
  if ($('#calreset', root)) $('#calreset', root).onclick = async () => { if (!confirm('Make a new link? Everyone who already subscribed will need the new one.')) return;
    const r = await sb.rpc('rotate_calendar_token'); if (r.error) { toast('Error: ' + r.error.message); return; } closeModal(); calendarModal(); };
}

// =============================================================== HEALTH (owner)
PAGES.health = async function (el) {
  if (!S.me.is_admin) { el.innerHTML = '<p>Owner only.</p>'; return; }
  const [{ data: h, error }, errs, pv] = await Promise.all([sb.rpc('admin_health'), db.list('app_errors', { order: 'created_at', asc: false, limit: 200 }).catch(() => []),
    sb.rpc('admin_page_views', { p_days: 30 }).then(x => x.data || [], () => [])]);
  if (error) { el.innerHTML = '<div class="card error">Couldn\'t load health: ' + esc(error.message) + '</div>'; return; }
  const cron = (h && h.cron) || [], http = (h && h.http) || [];
  const lastRun = cron[0], lastHttp = http[0];
  const ok = lastRun && lastRun.status === 'succeeded' && (!lastHttp || (lastHttp.status >= 200 && lastHttp.status < 300));
  const grouped = groupBy(errs, 'message').map(([m, l]) => ({ m: m, n: l.length, last: l[0], pages: Array.from(new Set(l.map(x => x.url))).slice(0, 4) })).sort((a, b) => String(b.last.created_at).localeCompare(String(a.last.created_at)));
  el.innerHTML = '<div class="page-h"><div><h1>Health</h1><p class="muted">Is everything running? Background Riot sync, errors people hit, and usage.</p></div>' + (errs.length ? '<button class="btn small ghost" id="clrerr">Clear errors</button>' : '') + '</div>' +
    '<div class="kpis">' + kpi(ok ? '✓ OK' : lastRun ? 'Check' : '–', 'Riot auto-sync') + kpi(lastRun ? fmtWhen(lastRun.start) : '–', 'Last sync run') + kpi((h.links || 0) + (h.stale_links ? ' (' + h.stale_links + ' stale)' : ''), 'Linked Riot IDs') +
      kpi(h.errors_24h || 0, 'Errors (24h)') + kpi(h.teams || 0, 'Teams') + kpi(h.members || 0, 'Members') + '</div>' +
    panel('Recent sync results', '', http.length ? '<div class="tablewrap"><table><thead><tr><th>When</th><th>Status</th><th>Result</th></tr></thead><tbody>' + http.map(x => '<tr><td>' + esc(fmtWhen(x.at)) + '</td><td>' + (x.status >= 200 && x.status < 300 ? '<span class="pill green">' + x.status + '</span>' : '<span class="pill red">' + esc(x.status || x.err || '?') + '</span>') + '</td><td class="small"><code>' + esc(x.body || x.err || '') + '</code></td></tr>').join('') + '</tbody></table></div>' : '<p class="small muted" style="margin:0">No runs recorded yet.</p>') +
    panel('Which pages people use', '<span class="small muted">last 30 days · one view per person per page per hour</span>', pv.length ? '<div class="tablewrap"><table><thead><tr><th>Page</th><th class="num">Views</th><th class="num">People</th><th class="num">Players</th></tr></thead><tbody>' +
      pv.map(x => '<tr><td>' + esc(HUB_TAB[x.route] || (NAV.find(n => n.r === x.route) || {}).label || x.route) + ' <span class="small muted">#/' + esc(x.route) + '</span></td><td class="num">' + x.views + '</td><td class="num">' + x.people + '</td><td class="num">' + (x.players ?? '–') + '</td></tr>').join('') + '</tbody></table></div>' : empty('No page views counted yet. They start once the page-views database change is in.')) +
    panel('Errors people hit', '<span class="small muted">last ' + errs.length + '</span>', grouped.length ? grouped.map(g => '<details class="item"><summary><div class="t"><span class="pill red">' + g.n + '×</span> ' + esc(g.m) + '</div><div class="small muted">last ' + esc(fmtWhen(g.last.created_at)) + ' · ' + g.pages.map(esc).join(', ') + '</div></summary><div class="body"><pre class="rtext">' + esc(g.last.stack || '(no stack)') + '</pre><div class="small muted">' + esc(g.last.ua || '') + '</div></div></details>').join('') : '<p class="small muted" style="margin:0">No errors. 🎉</p>');
  if ($('#clrerr', el)) $('#clrerr', el).onclick = async () => { if (!confirm('Clear the error log?')) return; const { error: e2 } = await sb.from('app_errors').delete().gte('id', 0); if (e2) toast('Error: ' + e2.message); render(); };
};

// =============================================================== KILL MAPS
// Kill positions come from Riot-imported games (matches.kills) and from opponent scouting.
// Minimap images and the game → minimap transform come from valorant-api.com.
const VMAPS = { p: null };
function valMaps() {
  if (VMAPS.p) return VMAPS.p;
  VMAPS.p = fetch('https://valorant-api.com/v1/maps').then(r => r.json()).then(j => {
    const m = {}; (j.data || []).forEach(x => { if (x.displayIcon && x.xMultiplier) m[String(x.displayName).toLowerCase()] = x; }); return m;
  }).catch(() => { VMAPS.p = null; return {}; });
  return VMAPS.p;
}
// Callout names (A Long, Mid Window...) drawn on the minimap so it's clear where each fight was
function calloutLabelsSvg(cal, tr) {
  return ((cal && cal.callouts) || []).filter(c => c.location && c.regionName).map(c => {
    const [u, v] = tr(c.location.x, c.location.y); const sup = c.superRegionName || '';
    const txt = /side$/i.test(sup) ? (/attacker/i.test(sup) ? 'Atk ' : 'Def ') + c.regionName : ((/^(A|B|C|Mid)$/.test(sup) ? sup + ' ' : '') + c.regionName);
    return '<text class="mapcall" x="' + u.toFixed(0) + '" y="' + v.toFixed(0) + '" text-anchor="middle">' + esc(txt) + '</text>';
  }).join('');
}
// pts: [{ x, y, ox, oy, k: true for a kill / false for a death, t: tooltip }] in game units
function killMapHtml(cal, pts, opts) {
  opts = opts || {};
  const S0 = 1000; let tr;
  if (cal) tr = (x, y) => [(y * cal.xMultiplier + cal.xScalarToAdd) * S0, (x * cal.yMultiplier + cal.yScalarToAdd) * S0];
  else { // no minimap: fit the points into the square
    const xs = [], ys = []; pts.forEach(p => { [[p.x, p.y], [p.ox, p.oy]].forEach(([a, b]) => { if (a != null && b != null) { xs.push(a); ys.push(b); } }); });
    const mnx = Math.min(...xs), mxx = Math.max(...xs), mny = Math.min(...ys), mxy = Math.max(...ys), span = Math.max(1, mxx - mnx, mxy - mny);
    tr = (x, y) => [60 + (y - mny) / span * 880, 60 + (x - mnx) / span * 880];
  }
  const ok = p => p.x != null && p.y != null;
  let svg = cal && opts.labels !== false ? calloutLabelsSvg(cal, tr) : '';
  if (opts.heat) pts.filter(ok).forEach(p => { const [a, b] = tr(p.x, p.y); svg += '<circle cx="' + a.toFixed(0) + '" cy="' + b.toFixed(0) + '" r="34" fill="' + (p.k ? '#3ba55d' : '#ff4655') + '" opacity=".13"/>'; });
  // facing: a short cone from each fight showing which way that player was looking (fa = angle on the map, game units)
  if (opts.facing) pts.filter(p => ok(p) && p.fa != null).forEach(p => {
    const [a, b] = tr(p.x, p.y), [c, d] = tr(p.x + Math.cos(p.fa) * 100, p.y + Math.sin(p.fa) * 100); const deg = Math.atan2(d - b, c - a) * 180 / Math.PI;
    svg += '<path d="M0 0 L66 -24 A70 70 0 0 1 66 24 Z" transform="translate(' + a.toFixed(0) + ' ' + b.toFixed(0) + ') rotate(' + deg.toFixed(1) + ')" fill="' + (p.k ? '#3ba55d' : '#ff4655') + '" opacity=".32"/>';
  });
  if (opts.lines) pts.filter(p => ok(p) && p.ox != null && p.oy != null).forEach(p => { const [a, b] = tr(p.x, p.y), [c, d] = tr(p.ox, p.oy); svg += '<line x1="' + a.toFixed(0) + '" y1="' + b.toFixed(0) + '" x2="' + c.toFixed(0) + '" y2="' + d.toFixed(0) + '" stroke="' + (p.k ? '#3ba55d' : '#ff4655') + '" stroke-width="2" opacity=".45"/>'; });
  pts.filter(ok).forEach(p => { const [a, b] = tr(p.x, p.y); svg += '<circle cx="' + a.toFixed(0) + '" cy="' + b.toFixed(0) + '" r="' + (p.fb ? 11 : 8) + '" fill="' + (p.k ? '#3ba55d' : '#ff4655') + '" stroke="' + (p.fb ? '#fff' : '#0b0f14') + '" stroke-width="' + (p.fb ? 3 : 2) + '"><title>' + esc(p.t || '') + '</title></circle>'; });
  return '<div class="kmap">' + (cal ? '<img src="' + esc(cal.displayIcon) + '" alt="">' : '<div class="kmap-blank"></div>') + '<svg viewBox="0 0 1000 1000" preserveAspectRatio="none">' + svg + '</svg></div>' +
    (cal ? '' : '<p class="small muted" style="margin:6px 0 0">Map image couldn\'t load, so positions are shown on a blank square.</p>');
}
function killLegend() { return '<div class="kleg small"><span><i style="background:#3ba55d"></i>Kill (where they stood)</span><span><i style="background:#ff4655"></i>Death</span><span><i class="fb"></i>First kill / death of the round</span></div>'; }
// our Riot-imported games → events from our point of view
function ourKillEvents(matches) {
  const out = [];
  matches.forEach(m => { const ks = Array.isArray(m.kills) ? m.kills : []; const rs = Array.isArray(m.rounds) ? m.rounds : [];
    ks.forEach(k => { const [ri, ms, us, kn, vn, kx, ky, vx, vy, w, fb] = k; const side = rs[ri] && rs[ri].side;
      out.push({ map: m.map || '?', side: side || '', k: !!us, player: us ? kn : vn, enemy: us ? vn : kn, x: us ? kx : vx, y: us ? ky : vy, ox: us ? vx : kx, oy: us ? vy : ky, w: w, fb: !!fb, r: ri + 1, ms: ms, date: m.date, opp: m.opponent }); }); });
  return out;
}
const KM = { map: '', side: '', who: 'both', player: '', fb: false, lines: false, heat: true, view: 'us' };
async function killMapView(box, events, cfg) {
  cfg = cfg || {};
  const maps = Array.from(new Set(events.map(e => e.map))).sort();
  const st = cfg.state || KM;
  if (!maps.includes(st.map)) st.map = maps.slice().sort((a, b) => events.filter(e => e.map === b).length - events.filter(e => e.map === a).length)[0] || '';
  const players = Array.from(new Set(events.filter(e => e.map === st.map).map(e => e.player).filter(Boolean))).sort();
  if (st.player && !players.includes(st.player)) st.player = '';
  const f = events.filter(e => e.map === st.map && (!st.side || e.side === st.side) && (!st.player || e.player === st.player) && (!st.fb || e.fb) && (st.who === 'both' || (st.who === 'k') === e.k));
  const pts = f.map(e => st.view === 'them' && e.ox != null ? { x: e.ox, y: e.oy, ox: e.x, oy: e.y, k: !e.k, fb: e.fb, t: (e.k ? e.enemy + ' killed by ' + e.player : e.enemy + ' killed ' + e.player) + ' · R' + e.r + (e.w ? ' · ' + e.w : '') }
    : { x: e.x, y: e.y, ox: e.ox, oy: e.oy, k: e.k, fb: e.fb, t: (e.k ? e.player + ' killed ' + e.enemy : e.player + ' died to ' + e.enemy) + (e.r ? ' · R' + e.r : '') + (e.w ? ' · ' + e.w : '') });
  const cal = (await valMaps())[String(st.map).toLowerCase()];
  const sel = (id, opts, v) => '<select data-km="' + id + '">' + opts.map(([val, l]) => '<option value="' + esc(val) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>';
  const k = f.filter(e => e.k).length, d = f.length - k, fbk = f.filter(e => e.fb && e.k).length, fbd = f.filter(e => e.fb && !e.k).length;
  const weapons = groupBy(f.filter(e => e.k && e.w), 'w').sort((a, b) => b[1].length - a[1].length).slice(0, 4);
  box.innerHTML = !maps.length ? empty(cfg.empty || 'No kill positions yet.') :
    '<div class="row kmctl">' + sel('map', maps.map(m => [m, m + ' (' + events.filter(e => e.map === m).length + ')']), st.map) +
      sel('side', [['', 'Both sides'], ['A', 'Attack'], ['D', 'Defense']], st.side) + sel('who', [['both', 'Kills + deaths'], ['k', 'Kills only'], ['d', 'Deaths only']], st.who) +
      sel('player', [['', cfg.allLabel || 'All players']].concat(players.map(p => [p, p])), st.player) +
      (cfg.noView ? '' : sel('view', [['us', cfg.usLabel || 'Where we stood'], ['them', cfg.themLabel || 'Where the enemy stood']], st.view)) +
      '<label class="small row" style="gap:4px"><input type="checkbox" data-km="fb"' + (st.fb ? ' checked' : '') + '> First duels only</label>' +
      '<label class="small row" style="gap:4px"><input type="checkbox" data-km="lines"' + (st.lines ? ' checked' : '') + '> Lines</label>' +
      '<label class="small row" style="gap:4px"><input type="checkbox" data-km="heat"' + (st.heat ? ' checked' : '') + '> Heat</label></div>' +
    '<div class="kgrid"><div>' + killMapHtml(cal, pts, st) + killLegend() + '</div><div>' +
      '<div class="mini-kpis" style="grid-template-columns:repeat(2,1fr)">' + kpi(k, 'Kills') + kpi(d, 'Deaths') + kpi(fbk + '–' + fbd, 'First duels won–lost') + kpi(k + d ? pct(k / (k + d)) : '–', 'Kill share') + '</div>' +
      (weapons.length ? '<div class="small" style="margin-top:10px"><span class="muted">Kills with:</span> ' + weapons.map(([w, l]) => esc(w) + ' ' + l.length).join(' · ') + '</div>' : '') +
      (cfg.side ? cfg.side(f) : '') + '</div></div>';
  $$('[data-km]', box).forEach(x => x.onchange = () => { const key = x.dataset.km; st[key] = x.type === 'checkbox' ? x.checked : x.value; killMapView(box, events, cfg); });
}
PAGES.killmap = async function (el) {
  const matches = (await cached('matches')).filter(m => Array.isArray(m.kills) && m.kills.length);
  const ev = ourKillEvents(matches);
  el.innerHTML = '<div class="page-h"><div><h1>Kill maps</h1><p class="muted">Where we win and lose fights in Riot-imported scrims. Each dot is where our player stood when they got a kill (green) or died (red).</p></div></div>' +
    '<div class="card" id="kmbox"></div>';
  await killMapView($('#kmbox', el), ev, { empty: 'No kill positions yet. They come from Riot-imported scrims (custom games with 3+ linked players). Older imports fill in on the next sync.',
    side: f => { const by = groupBy(f, 'player').map(([p, l]) => ({ p, k: l.filter(e => e.k).length, d: l.filter(e => !e.k).length, fk: l.filter(e => e.fb && e.k).length, fd: l.filter(e => e.fb && !e.k).length })).sort((a, b) => (b.k - b.d) - (a.k - a.d));
      return by.length ? '<div class="tablewrap" style="margin-top:12px"><table><thead><tr><th>Player</th><th class="num">K</th><th class="num">D</th><th class="num">First K–D</th></tr></thead><tbody>' +
        by.map(x => '<tr><td>' + esc(x.p) + '</td><td class="num">' + x.k + '</td><td class="num">' + x.d + '</td><td class="num">' + x.fk + '–' + x.fd + '</td></tr>').join('') + '</tbody></table></div>' : ''; } });
};

// =============================================================== OPPONENT SCOUTING FROM RIOT IDS
const RIOT_ID_RE = /^.{3,16}#[A-Za-z0-9]{2,5}$/;
function scoutEvents(data) {
  const out = [];
  ((data && data.players) || []).forEach(p => (p.events || []).forEach(e => { const [map, side, kd, x, y, ox, oy, fb, agent] = e;
    out.push({ map, side, k: kd === 'k', player: String(p.riot_id || '').split('#')[0], enemy: 'enemy', x, y, ox, oy, fb: !!fb, w: '', agent }); }));
  return out;
}
function scoutHtml(row) {
  const d = row.data || {}; const ps = (d.players || []);
  const good = ps.filter(p => !p.error);
  const mapT = new Map(); good.forEach(p => (p.maps || []).forEach(m => { const x = mapT.get(m.name) || { n: 0, w: 0 }; x.n += m.games; x.w += m.wins; mapT.set(m.name, x); }));
  const maps = Array.from(mapT.entries()).sort((a, b) => b[1].n - a[1].n);
  const comp = good.map(p => p.agents && p.agents[0] ? p.agents[0].name : null).filter(Boolean);
  return '<div class="small muted" style="margin-bottom:8px">Scouted ' + esc(fmtWhen(d.scouted_at || row.created_at)) + ' · last 10 games per player (ranked, unrated, Premier, customs)</div>' +
    (comp.length ? '<div class="row" style="gap:6px;margin-bottom:10px;flex-wrap:wrap"><b class="small">Likely comp (each player\'s main):</b> ' + comp.map(a => '<span class="pill">' + esc(a) + '</span>').join('') + '</div>' : '') +
    (maps.length ? '<div class="row" style="gap:6px;margin-bottom:10px;flex-wrap:wrap"><b class="small">Maps they play:</b> ' + maps.slice(0, 7).map(([m, x]) => '<span class="pill ' + (x.n >= 3 ? (x.w / x.n >= .55 ? 'green' : x.w / x.n < .45 ? 'red' : '') : '') + '">' + esc(m) + ' ' + x.n + ' <span class="muted">(' + x.w + 'W)</span></span>').join('') + '</div>' : '') +
    '<div class="tablewrap"><table><thead><tr><th>Player</th><th>Rank</th><th class="num">Games</th><th class="num">Win %</th><th class="num">K/D</th><th class="num">ACS</th><th class="num">HS %</th><th class="num">First K–D</th><th>Agents</th></tr></thead><tbody>' +
    ps.map(p => p.error ? '<tr><td><b>' + esc(p.riot_id) + '</b></td><td colspan="8" class="muted small">' + esc(p.error) + '</td></tr>' :
      '<tr><td><b>' + esc(p.riot_id) + '</b>' + (p.main_role ? '<div class="small muted">' + esc(p.main_role) + '</div>' : '') + '</td><td>' + esc(p.rank || '–') + (p.peak && p.peak !== p.rank ? '<div class="small muted">peak ' + esc(p.peak) + '</div>' : '') + '</td>' +
      '<td class="num">' + p.games + '</td><td class="num">' + (p.games ? pct(p.wins / p.games) : '–') + '</td><td class="num">' + (p.games ? p.kd : '–') + '</td><td class="num">' + (p.acs || '–') + '</td><td class="num">' + pct(p.hs) + '</td>' +
      '<td class="num">' + (p.fk || 0) + '–' + (p.fd || 0) + '</td><td class="small">' + (p.agents || []).slice(0, 3).map(a => esc(a.name) + ' <span class="muted">' + a.games + '</span>').join(', ') + '</td></tr>').join('') +
    '</tbody></table></div>' +
    ((d.together || []).length ? '<h3 style="margin:14px 0 6px">Games they played together</h3>' + d.together.slice(0, 8).map(g => '<div class="small" style="margin-bottom:6px"><span class="fdot ' + (g.won ? 'w' : 'l') + '"></span> <b>' + esc(g.map || '?') + '</b> ' + esc(g.score || '') +
      ' <span class="muted">' + esc(g.queue || '') + (g.at ? ' · ' + fmtDate(String(g.at).slice(0, 10)) : '') + '</span> · ' + g.comp.map(c => (c.name ? '<b>' + esc(c.agent || '?') + '</b>' : esc(c.agent || '?'))).join(', ') + '</div>').join('') +
      '<p class="small muted" style="margin:0">Bold agents are the scouted players.</p>' : '<p class="small muted" style="margin:12px 0 0">None of their recent games had 3+ of them on the same team.</p>') +
    '<h3 style="margin:16px 0 6px">Where they fight</h3><div class="sckm"></div>';
}
async function scoutPanel(box, oppName) {
  if (!isStaff()) { box.remove(); return; }
  const { data: rows } = await sb.from('opponent_scouts').select('*').eq('opponent', oppName).order('created_at', { ascending: false }).limit(5);
  const all = rows || []; const last = all[0];
  const ids = last ? (last.riot_ids || []) : [];
  box.innerHTML = panel('Scout their players', last ? '<button class="btn small ghost danger-t" id="scdel">Delete this scout</button>' : '',
    '<p class="small muted" style="margin:0 0 8px">Paste their Riot IDs (Name#TAG), one per line. We look up each player\'s rank and last 10 games: agents, maps, K/D, opening duels, and where they get kills.</p>' +
    '<form id="scf" class="row" style="gap:8px;align-items:flex-start"><textarea name="ids" rows="5" class="grow" placeholder="Player1#NA1&#10;Player2#1234">' + esc(ids.join('\n')) + '</textarea><button class="btn small" id="scgo">' + (last ? 'Scout again' : 'Scout players') + '</button></form>' +
    '<div id="scres" style="margin-top:12px">' + (last ? scoutHtml(last) : '') + '</div>');
  const drawMap = row => { const host = $('.sckm', box); if (!host) return; killMapView(host, scoutEvents(row.data), { state: { map: '', side: '', who: 'both', player: '', fb: false, lines: false, heat: true, view: 'us' }, noView: false, usLabel: 'Where they stood', themLabel: 'Where their opponent stood', allLabel: 'All their players', empty: 'No positions in their recent games.' }); };
  if (last) drawMap(last);
  $('#scf', box).onsubmit = async e => {
    e.preventDefault();
    const list = e.target.ids.value.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);
    const bad = list.filter(x => !RIOT_ID_RE.test(x));
    if (!list.length) { toast('Add at least one Riot ID'); return; }
    if (bad.length) { toast('Not a Riot ID: ' + bad[0] + ' (use Name#TAG)'); return; }
    const b = $('#scgo', box); b.disabled = true; b.textContent = 'Scouting ' + list.length + ' player' + (list.length > 1 ? 's' : '') + '…';
    try { await riotCall({ action: 'scout', opponent: oppName, riot_ids: list.slice(0, 7) }); toast('Scouted'); scoutPanel(box, oppName); }
    catch (err) { toast(err.message); b.disabled = false; b.textContent = 'Scout players'; }
  };
  if ($('#scdel', box)) $('#scdel', box).onclick = async () => { if (!confirm('Delete this scouting run?')) return; const { error } = await sb.from('opponent_scouts').delete().eq('id', last.id); toast(error ? error.message : 'Deleted'); scoutPanel(box, oppName); };
}
const _oppProfile = opponentProfile;
opponentProfile = async function (el, name) {
  await _oppProfile(el, name);
  if (!isStaff()) return;
  const box = document.createElement('div'); box.id = 'scoutbox';
  const after = $('.kpis', el); if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling); else el.appendChild(box);
  try { await scoutPanel(box, name); } catch (err) { box.innerHTML = ''; }
};

// =============================================================== DISCORD REMINDERS (settings in the Discord panel)
const _discordPanel = discordPanel;
discordPanel = async function (box, after) {
  await _discordPanel(box, after);
  const { data: st } = await sb.rpc('discord_status');
  if (!st || !st.connected) return;
  const on = v => v !== false;
  const div = document.createElement('div'); div.className = 'remind'; div.innerHTML = '<b class="small">Reminders in this channel</b>' +
    '<label class="small row" style="gap:6px"><input type="checkbox" data-rm="day"' + (on(st.remind_day) ? ' checked' : '') + '> Scrim reminder the day before</label>' +
    '<label class="small row" style="gap:6px"><input type="checkbox" data-rm="hour"' + (on(st.remind_hour) ? ' checked' : '') + '> Scrim reminder 1 hour before</label>' +
    '<label class="small row" style="gap:6px"><input type="checkbox" data-rm="avail"' + (st.remind_avail ? ' checked' : '') + '> Monday morning: "fill in your availability"</label>' +
    '<span class="small muted">Times show in each player\'s own time zone in Discord.</span>';
  box.appendChild(div);
  $$('[data-rm]', div).forEach(x => x.onchange = async () => {
    const v = k => $('[data-rm="' + k + '"]', div).checked;
    const { error } = await sb.rpc('set_discord_reminders', { p_day: v('day'), p_hour: v('hour'), p_avail: v('avail') });
    toast(error ? error.message : 'Saved');
  });
};

// =============================================================== STRAT BOARD
// Steps of a setup drawn on the minimap: players, utility, arrows and notes. Coordinates are 0–1000 on the map square.
const STRAT_TOOLS = [['move', 'Move'], ['ally', 'Our player'], ['enemy', 'Enemy'], ['smoke', 'Smoke'], ['molly', 'Molly'], ['flash', 'Flash'], ['wall', 'Wall'], ['arrow', 'Arrow'], ['text', 'Text']];
const STRAT_COLOR = { ally: '#3ba55d', enemy: '#ff4655', smoke: '#9aa4b2', molly: '#ff8a3d', flash: '#ffe066', wall: '#6ec6ff' };
function stratItemSvg(it, i, sel) {
  const s = sel ? ' stroke="#fff" stroke-width="4"' : '';
  if (it.k === 'p') return '<g data-i="' + i + '"><circle cx="' + it.x + '" cy="' + it.y + '" r="22" fill="' + (it.side === 'enemy' ? STRAT_COLOR.enemy : STRAT_COLOR.ally) + '"' + (s || ' stroke="#0b0f14" stroke-width="3"') + '/>' +
    '<text x="' + it.x + '" y="' + (Number(it.y) + 6) + '" text-anchor="middle" font-size="17" font-weight="700" fill="#fff" pointer-events="none">' + esc(String(it.label || '').slice(0, 3)) + '</text></g>';
  if (it.k === 'smoke') return '<circle data-i="' + i + '" cx="' + it.x + '" cy="' + it.y + '" r="55" fill="' + STRAT_COLOR.smoke + '" opacity=".55"' + s + '/>';
  if (it.k === 'molly') return '<circle data-i="' + i + '" cx="' + it.x + '" cy="' + it.y + '" r="34" fill="' + STRAT_COLOR.molly + '" opacity=".6"' + s + '/>';
  if (it.k === 'flash') return '<circle data-i="' + i + '" cx="' + it.x + '" cy="' + it.y + '" r="16" fill="' + STRAT_COLOR.flash + '"' + (s || ' stroke="#0b0f14" stroke-width="2"') + '/>';
  if (it.k === 'wall') return '<line data-i="' + i + '" x1="' + it.x + '" y1="' + it.y + '" x2="' + it.x2 + '" y2="' + it.y2 + '" stroke="' + (sel ? '#fff' : STRAT_COLOR.wall) + '" stroke-width="12" stroke-linecap="round" opacity=".85"/>';
  if (it.k === 'arrow') return '<line data-i="' + i + '" x1="' + it.x + '" y1="' + it.y + '" x2="' + it.x2 + '" y2="' + it.y2 + '" stroke="' + (sel ? '#fff' : it.side === 'enemy' ? STRAT_COLOR.enemy : STRAT_COLOR.ally) + '" stroke-width="6" marker-end="url(#ah-' + (it.side === 'enemy' ? 'e' : 'a') + ')"/>';
  if (it.k === 'text') return '<text data-i="' + i + '" x="' + it.x + '" y="' + it.y + '" font-size="26" font-weight="700" fill="' + (sel ? '#ffe066' : '#fff') + '" stroke="#0b0f14" stroke-width="5" paint-order="stroke">' + esc(it.text || '') + '</text>';
  return '';
}
function stratSvg(items, sel) {
  return '<svg viewBox="0 0 1000 1000" class="stratsvg"><defs>' +
    '<marker id="ah-a" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="' + STRAT_COLOR.ally + '"/></marker>' +
    '<marker id="ah-e" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="' + STRAT_COLOR.enemy + '"/></marker></defs>' +
    '<rect width="1000" height="1000" fill="transparent" data-bg="1"/>' + (items || []).map((it, i) => stratItemSvg(it, i, i === sel)).join('') + '</svg>';
}
PAGES.strats = async function (el) {
  const id = Number(location.hash.split('/')[2]) || null;
  if (id || location.hash.split('/')[2] === 'new') return stratEditor(el, id);
  const rows = await db.list('strats', { order: 'updated_at', asc: false, limit: 500 });
  const f = localStore('th_st') || {}; const maps = Array.from(new Set(rows.map(r => r.map).filter(Boolean))).sort();
  const list = rows.filter(r => !f.map || r.map === f.map);
  el.innerHTML = '<div class="page-h"><div><h1>Strat board</h1><p class="muted">Executes, retakes and defaults drawn step by step on the map.</p></div>' + (isStaff() ? '<a class="btn small" href="#/strats/new">New strat</a>' : '') + '</div>' +
    (maps.length ? '<div class="row kmctl" style="margin-bottom:12px"><select id="stmap"><option value="">All maps</option>' + maps.map(m => '<option' + (f.map === m ? ' selected' : '') + '>' + esc(m) + '</option>').join('') + '</select></div>' : '') +
    (list.length ? '<div class="oppgrid">' + list.map(r => '<a class="card oppcard" href="#/strats/' + r.id + '"><div class="row spread"><b>' + esc(r.title) + '</b>' + sidePill(r.side) + '</div>' +
      '<div class="small muted" style="margin-top:6px">' + esc([r.map, (r.steps || []).length + ' step' + ((r.steps || []).length === 1 ? '' : 's')].filter(Boolean).join(' · ')) + '</div>' + (r.notes ? '<div class="small" style="margin-top:6px">' + esc(String(r.notes).slice(0, 120)) + '</div>' : '') + '</a>').join('') + '</div>'
      : empty(rows.length ? 'No strats on that map yet.' : 'No strats yet.' + (isStaff() ? ' Draw your first execute: place players and utility, add steps, and save.' : ' Your coach adds them here.')));
  if ($('#stmap', el)) $('#stmap', el).onchange = e => { f.map = e.target.value; localStore('th_st', f); render(); };
};
async function stratEditor(el, id) {
  let st = id ? (await db.list('strats', { eq: { id: id }, limit: 1 }))[0] : { title: '', map: 'Ascent', side: 'Attack', notes: '', steps: [{ label: 'Setup', items: [] }] };
  if (!st) { el.innerHTML = empty('That strat isn\'t here any more.', '<a class="btn small" href="#/strats">All strats</a>'); return; }
  st = JSON.parse(JSON.stringify(st)); if (!Array.isArray(st.steps) || !st.steps.length) st.steps = [{ label: 'Setup', items: [] }];
  const edit = isStaff(); const cals = await valMaps(); const mapNames = Object.values(cals).map(c => c.displayName).sort();
  let step = 0, tool = 'move', sel = -1, label = 'Jett', dirty = false, playing = null;
  const draw = () => {
    const cal = cals[String(st.map || '').toLowerCase()]; const items = st.steps[step].items;
    el.innerHTML = '<div class="page-h"><div><a href="#/strats" class="small">← All strats</a>' +
      (edit ? '<input id="sttitle" class="h1input" value="' + esc(st.title) + '" placeholder="Strat name, e.g. A split with double smoke">' : '<h1 style="margin-top:6px">' + esc(st.title) + '</h1>') + '</div>' +
      (edit ? '<div class="row">' + (st.id ? '<button class="btn small ghost danger-t" id="stdel">Delete</button>' : '') + '<button class="btn small" id="stsave">' + (dirty || !st.id ? 'Save' : 'Saved') + '</button></div>' : '') + '</div>' +
      '<div class="row kmctl" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">' +
        (edit ? '<select id="stmapsel">' + (mapNames.length ? mapNames : [st.map]).map(m => '<option' + (m === st.map ? ' selected' : '') + '>' + esc(m) + '</option>').join('') + '</select><select id="stside">' + ['Attack', 'Defense', 'Retake', 'Post-plant'].map(s => '<option' + (s === st.side ? ' selected' : '') + '>' + s + '</option>').join('') + '</select>' : '<span class="pill">' + esc(st.map || '') + '</span> ' + sidePill(st.side)) + '</div>' +
      '<div class="tabs" style="margin-bottom:8px">' + st.steps.map((s, i) => '<button data-step="' + i + '" class="' + (i === step ? 'active' : '') + '">' + (i + 1) + '. ' + esc(s.label || 'Step') + '</button>').join('') + (edit ? '<button id="stadd">+ Step</button>' : '') + '</div>' +
      '<div class="kgrid"><div><div class="kmap stratmap">' + (cal ? '<img src="' + esc(cal.displayIcon) + '" alt="">' : '<div class="kmap-blank"></div>') + stratSvg(items, edit ? sel : -1) + '</div>' +
        '<div class="row" style="gap:6px;margin-top:8px"><button class="btn small ghost" id="stprev"' + (step ? '' : ' disabled') + '>← Prev</button><button class="btn small ghost" id="stplay">' + (playing ? 'Stop' : '▶ Play') + '</button><button class="btn small ghost" id="stnext"' + (step < st.steps.length - 1 ? '' : ' disabled') + '>Next →</button></div></div><div>' +
        (edit ? '<div class="sttools">' + STRAT_TOOLS.map(([k, l]) => '<button class="btn small ' + (tool === k ? '' : 'ghost') + '" data-tool="' + k + '">' + l + '</button>').join('') + '</div>' +
          '<label class="f" style="margin-top:8px"><span>Player label (agent)</span><input id="stlabel" value="' + esc(label) + '" maxlength="12"></label>' +
          '<p class="small muted" style="margin:4px 0 8px">Pick a tool and click the map. Walls and arrows: drag. Move: drag anything. Select something and press Delete to remove it.</p>' +
          '<div class="row" style="gap:6px"><button class="btn small ghost" id="stdelitem"' + (sel < 0 ? ' disabled' : '') + '>Delete selected</button><button class="btn small ghost" id="stclear">Clear step</button></div>' +
          '<label class="f" style="margin-top:10px"><span>Step name</span><input id="stlabelstep" value="' + esc(st.steps[step].label || '') + '"></label>' +
          '<label class="f"><span>What happens in this step</span><textarea id="ststepnote" rows="3">' + esc(st.steps[step].note || '') + '</textarea></label>' +
          (st.steps.length > 1 ? '<button class="btn small ghost danger-t" id="stdelstep">Delete this step</button>' : '') +
          '<label class="f" style="margin-top:10px"><span>Notes for the whole strat</span><textarea id="stnotes" rows="4">' + esc(st.notes || '') + '</textarea></label>'
          : (st.steps[step].note ? '<div class="card"><b>' + esc(st.steps[step].label || '') + '</b><div class="small" style="margin-top:6px">' + inlineMd(st.steps[step].note) + '</div></div>' : '') + (st.notes ? '<div class="card" style="margin-top:10px">' + inlineMd(st.notes) + '</div>' : '')) +
      '</div></div>';
    wire();
  };
  const svgPt = (svg, e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const q = p.matrixTransform(svg.getScreenCTM().inverse()); return [Math.round(Math.max(0, Math.min(1000, q.x))), Math.round(Math.max(0, Math.min(1000, q.y)))]; };
  const change = () => { dirty = true; const b = $('#stsave', el); if (b) b.textContent = 'Save'; };
  function wire() {
    $$('[data-step]', el).forEach(b => b.onclick = () => { step = Number(b.dataset.step); sel = -1; draw(); });
    $('#stprev', el).onclick = () => { if (step) { step--; sel = -1; draw(); } };
    $('#stnext', el).onclick = () => { if (step < st.steps.length - 1) { step++; sel = -1; draw(); } };
    $('#stplay', el).onclick = () => { if (playing) { clearInterval(playing); playing = null; draw(); return; } step = 0; sel = -1; playing = setInterval(() => { if (!el.isConnected || step >= st.steps.length - 1) { clearInterval(playing); playing = null; if (el.isConnected) draw(); return; } step++; draw(); }, 1600); draw(); };
    if (!edit) return;
    $('#sttitle', el).oninput = e => { st.title = e.target.value; change(); };
    $('#stmapsel', el).onchange = e => { st.map = e.target.value; change(); draw(); };
    $('#stside', el).onchange = e => { st.side = e.target.value; change(); };
    $('#stlabel', el).oninput = e => { label = e.target.value; };
    $('#stlabelstep', el).oninput = e => { st.steps[step].label = e.target.value; change(); };
    $('#ststepnote', el).oninput = e => { st.steps[step].note = e.target.value; change(); };
    $('#stnotes', el).oninput = e => { st.notes = e.target.value; change(); };
    $$('[data-tool]', el).forEach(b => b.onclick = () => { tool = b.dataset.tool; draw(); });
    $('#stadd', el).onclick = () => { st.steps.push({ label: 'Step ' + (st.steps.length + 1), items: JSON.parse(JSON.stringify(st.steps[step].items)) }); step = st.steps.length - 1; sel = -1; change(); draw(); };
    if ($('#stdelstep', el)) $('#stdelstep', el).onclick = () => { if (!confirm('Delete this step?')) return; st.steps.splice(step, 1); step = Math.max(0, step - 1); sel = -1; change(); draw(); };
    $('#stdelitem', el).onclick = () => { if (sel >= 0) { st.steps[step].items.splice(sel, 1); sel = -1; change(); draw(); } };
    $('#stclear', el).onclick = () => { if (!confirm('Clear everything in this step?')) return; st.steps[step].items = []; sel = -1; change(); draw(); };
    $('#stsave', el).onclick = async () => {
      if (!st.title.trim()) { toast('Give the strat a name'); return; }
      const rec = { title: st.title.trim(), map: st.map, side: st.side, notes: st.notes || null, steps: st.steps, updated_at: new Date().toISOString() };
      try { if (st.id) await db.update('strats', st.id, rec); else { const { data: made, error } = await sb.from('strats').insert([rec]).select('id'); if (error) throw error; st.id = (made && made[0] && made[0].id) || null; if (st.id) history.replaceState(null, '', '#/strats/' + st.id); }
        dirty = false; S.cache = {}; toast('Saved'); draw(); } catch (err) { toast('Error: ' + err.message); }
    };
    if ($('#stdel', el)) $('#stdel', el).onclick = async () => { if (!confirm('Delete this strat?')) return; await db.remove('strats', st.id); toast('Deleted'); location.hash = '#/strats'; };
    const svg = $('.stratsvg', el); let drag = null;
    svg.onpointerdown = e => {
      const [x, y] = svgPt(svg, e); const items = st.steps[step].items; const hit = e.target.closest('[data-i]');
      if (tool === 'move') { if (!hit) { sel = -1; draw(); return; } sel = Number(hit.dataset.i); const it = items[sel]; drag = { x0: x, y0: y, orig: Object.assign({}, it) }; svg.setPointerCapture(e.pointerId); return; }
      if (tool === 'wall' || tool === 'arrow') { const it = { k: tool, x: x, y: y, x2: x, y2: y, side: 'ally' }; items.push(it); sel = items.length - 1; drag = { line: it }; svg.setPointerCapture(e.pointerId); return; }
      if (tool === 'text') { const t = prompt('Text'); if (!t) return; items.push({ k: 'text', x: x, y: y, text: t.slice(0, 40) }); }
      else if (tool === 'ally' || tool === 'enemy') items.push({ k: 'p', side: tool, x: x, y: y, label: label });
      else items.push({ k: tool, x: x, y: y });
      sel = items.length - 1; change(); draw();
    };
    svg.onpointermove = e => { if (!drag) return; const [x, y] = svgPt(svg, e); const it = st.steps[step].items[sel];
      if (drag.line) { it.x2 = x; it.y2 = y; } else { const dx = x - drag.x0, dy = y - drag.y0; it.x = drag.orig.x + dx; it.y = drag.orig.y + dy; if (drag.orig.x2 != null) { it.x2 = drag.orig.x2 + dx; it.y2 = drag.orig.y2 + dy; } }
      const g = svg.querySelector('[data-i="' + sel + '"]'); if (g) g.outerHTML = stratItemSvg(it, sel, true); };
    svg.onpointerup = () => { if (drag) { const it = st.steps[step].items[sel]; if (drag.line && Math.hypot(it.x2 - it.x, it.y2 - it.y) < 12) { st.steps[step].items.splice(sel, 1); sel = -1; } drag = null; change(); draw(); } };
  }
  const key = e => { if (!el.isConnected) { document.removeEventListener('keydown', key); return; } if ((e.key === 'Delete' || e.key === 'Backspace') && edit && sel >= 0 && !/input|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); st.steps[step].items.splice(sel, 1); sel = -1; change(); draw(); } };
  document.addEventListener('keydown', key);
  draw();
}

// =============================================================== CLIP LIBRARY
const CLIP_TAGS = ['Good trade', 'Failed trade', 'Good retake', 'Bad retake', 'Execute', 'Post-plant', 'Clutch', 'Positioning', 'Utility', 'Comms', 'Eco', 'Rotation'];
function vodAt(vod, t) { const vi = videoInfo(vod); if (!vi) return vod || ''; if (vi.kind === 'yt') return 'https://www.youtube.com/watch?v=' + vi.id + '&t=' + Math.round(t) + 's'; if (vi.kind === 'tw') return 'https://www.twitch.tv/videos/' + vi.id + '?t=' + Math.floor(t / 3600) + 'h' + Math.floor(t % 3600 / 60) + 'm' + (Math.round(t) % 60) + 's'; return vi.url; }
async function clipsPanel(el, r, seek) {
  const host = $('.ncol', el); if (!host) return;
  const box = document.createElement('div'); host.prepend(box);
  const team = await teamPlayers(); const players = team.players.map(p => p.name);
  let picked = new Set();
  const load = async () => {
    const rows = await db.list('clips', { eq: { review_id: r.id }, order: 't', asc: true });
    box.innerHTML = panel('Clips', '<a class="small" href="#/clips">Clip library →</a>',
      '<div class="row" style="gap:4px;flex-wrap:wrap;margin-bottom:6px">' + CLIP_TAGS.map(t => '<button class="tagchip' + (picked.has(t) ? ' on' : '') + '" data-ctag="' + esc(t) + '">' + esc(t) + '</button>').join('') + '</div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap"><input id="cltime" placeholder="mm:ss (blank = now)" style="max-width:150px"><select id="clplayer"><option value="">Whole team</option>' + players.map(p => '<option>' + esc(p) + '</option>').join('') + '</select>' +
      '<input id="clnote" class="grow" placeholder="Note (optional)"><button class="btn small" id="cladd">Clip it</button></div>' +
      (rows.length ? '<div style="margin-top:10px">' + rows.map(c => '<div class="row spread small clrow"><div><button class="linkbtn" data-cseek="' + c.t + '">' + fmtTs(c.t) + '</button> ' + (c.tags || []).map(t => '<span class="pill">' + esc(t) + '</span>').join(' ') + (c.player ? ' <b>' + esc(c.player) + '</b>' : '') + (c.note ? ' <span class="muted">' + esc(c.note) + '</span>' : '') + '</div><button class="linkbtn" data-cdel="' + c.id + '">Delete</button></div>').join('') + '</div>' : '<p class="small muted" style="margin:8px 0 0">Tag moments while you watch. Pick tags, then Clip it. The time comes from the player.</p>'));
    $$('[data-ctag]', box).forEach(b => b.onclick = () => { const t = b.dataset.ctag; picked.has(t) ? picked.delete(t) : picked.add(t); b.classList.toggle('on'); });
    $$('[data-cseek]', box).forEach(b => b.onclick = () => seek(Number(b.dataset.cseek)));
    $$('[data-cdel]', box).forEach(b => b.onclick = async () => { await db.remove('clips', Number(b.dataset.cdel)); load(); });
    $('#cladd', box).onclick = async () => {
      const typed = $('#cltime', box).value.trim(); const t = typed ? tsToSec(typed) : ytNow();
      if (t == null || isNaN(t)) { toast('Play the video, or type the time (mm:ss)'); return; }
      if (!picked.size && !$('#clnote', box).value.trim()) { toast('Pick a tag or write a note'); return; }
      try { await db.insert('clips', [{ review_id: r.id, t: Math.round(t), tags: Array.from(picked), player: $('#clplayer', box).value || null, note: $('#clnote', box).value.trim() || null, vod: r.vod || null }]); picked = new Set(); toast('Clipped at ' + fmtTs(t)); load(); }
      catch (err) { toast('Error: ' + err.message); }
    };
  };
  load();
}
PAGES.clips = async function (el) {
  const [rows, reviews] = await Promise.all([db.list('clips', { order: 'created_at', asc: false, limit: 2000 }), isStaff() ? cached('reviews') : []]);
  const revBy = new Map(reviews.map(r => [r.id, r]));
  const f = localStore('th_cl') || {};
  const tags = Array.from(new Set(rows.flatMap(c => c.tags || []))).sort(), players = Array.from(new Set(rows.map(c => c.player).filter(Boolean))).sort();
  const maps = Array.from(new Set(rows.map(c => (revBy.get(c.review_id) || {}).map).filter(Boolean))).sort();
  const list = rows.filter(c => (!f.tag || (c.tags || []).includes(f.tag)) && (!f.player || c.player === f.player) && (!f.map || (revBy.get(c.review_id) || {}).map === f.map));
  const sel = (k, opts, label) => '<select data-cf="' + k + '"><option value="">' + label + '</option>' + opts.map(o => '<option' + (f[k] === o ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>';
  el.innerHTML = '<div class="page-h"><div><h1>' + (isStaff() ? 'Clip library' : 'My clips') + '</h1><p class="muted">' + (isStaff() ? 'Tagged moments from every VOD review. Filter by habit, player or map to show a player all their clips on one thing.' : 'Moments your coach clipped for you in VOD reviews.') + '</p></div></div>' +
    '<div class="row kmctl" style="gap:8px;margin-bottom:12px;align-items:center">' + sel('tag', tags, 'All tags') + (isStaff() ? sel('player', players, 'All players') + sel('map', maps, 'All maps') : '') + '<span class="small muted">' + list.length + ' clip' + (list.length === 1 ? '' : 's') + '</span></div>' +
    (list.length ? '<div class="tablewrap"><table><thead><tr><th>VOD</th><th>Time</th><th>Tags</th><th>Player</th><th>Note</th></tr></thead><tbody>' + list.map(c => { const r = revBy.get(c.review_id);
      return '<tr><td>' + (r ? '<b>' + esc(r.title || 'VOD') + '</b><div class="small muted">' + esc([r.map, r.date ? fmtDate(r.date) : ''].filter(Boolean).join(' · ')) + '</div>' : '<span class="muted">VOD</span>') + '</td>' +
        '<td>' + (r ? '<button class="linkbtn" data-copen="' + c.id + '">▶ ' + fmtTs(c.t) + '</button>' : c.vod ? '<a href="' + esc(vodAt(c.vod, c.t)) + '" target="_blank" rel="noopener">▶ ' + fmtTs(c.t) + '</a>' : fmtTs(c.t)) + '</td>' +
        '<td>' + (c.tags || []).map(t => '<span class="pill">' + esc(t) + '</span>').join(' ') + '</td><td>' + esc(c.player || 'Team') + '</td><td class="small">' + esc(c.note || '') + '</td></tr>'; }).join('') + '</tbody></table></div>'
      : empty(rows.length ? 'No clips match.' : isStaff() ? 'No clips yet. Open a VOD review and use the Clips box to tag moments.' : 'No clips for you yet.'));
  $$('[data-cf]', el).forEach(s => s.onchange = () => { f[s.dataset.cf] = s.value; localStore('th_cl', f); render(); });
  $$('[data-copen]', el).forEach(b => b.onclick = () => { const c = rows.find(x => x.id === Number(b.dataset.copen)); S.clipSeek = c.t; location.hash = '#/reviews/' + c.review_id; });
};

// =============================================================== ATTENDANCE
const ATT = ['On time', 'Late', 'Absent', 'Excused'];
function reliability(rows) {
  const counted = rows.filter(r => r.status !== 'Excused'); if (!counted.length) return null;
  return (counted.filter(r => r.status === 'On time').length + 0.5 * counted.filter(r => r.status === 'Late').length) / counted.length;
}
function attendanceSummary(rows) {
  return groupBy(rows, 'player').map(([p, l]) => ({ p, n: l.length, on: l.filter(r => r.status === 'On time').length, late: l.filter(r => r.status === 'Late').length, abs: l.filter(r => r.status === 'Absent').length, exc: l.filter(r => r.status === 'Excused').length, rel: reliability(l) }))
    .sort((a, b) => (b.rel == null ? -1 : b.rel) - (a.rel == null ? -1 : a.rel));
}
PAGES.attendance = async function (el) {
  if (!isStaff()) { el.innerHTML = empty('Coaches only.'); return; }
  const parts = location.hash.split('/'); const day = parts[2] || todayISO(), kind = decodeURIComponent(parts[3] || 'Scrim');
  const [team, all] = await Promise.all([teamPlayers(), db.list('attendance', { order: 'day', asc: false, limit: 3000 })]);
  const roster = team.players.filter(p => !p.bench).map(p => p.name).concat(all.map(a => a.player)).filter((v, i, a) => v && a.indexOf(v) === i);
  const today = all.filter(a => a.day === day && a.kind === kind);
  const since = addDays(todayISO(), -60); const recent = all.filter(a => a.day >= since);
  el.innerHTML = '<div class="page-h"><div><h1>Attendance</h1><p class="muted">Who showed up on time for scrims, practice and matches. Reliability counts late as half and leaves excused out.</p></div></div>' +
    '<div class="card"><div class="row kmctl" style="gap:8px;flex-wrap:wrap;margin-bottom:10px"><input type="date" id="atday" value="' + esc(day) + '"><select id="atkind">' + ['Scrim', 'Practice', 'Match', 'Meeting'].map(k => '<option' + (k === kind ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></div>' +
      '<div class="tablewrap"><table><thead><tr><th>Player</th><th>Status</th><th>Minutes late</th><th>Note</th></tr></thead><tbody>' + roster.map(p => { const a = today.find(x => x.player === p) || {};
        return '<tr data-ap="' + esc(p) + '"><td><b>' + esc(p) + '</b></td><td><div class="row" style="gap:4px">' + ATT.map(s => '<button class="tagchip' + (a.status === s ? ' on' : '') + '" data-as="' + s + '">' + s + '</button>').join('') + '</div></td>' +
          '<td><input type="number" min="0" max="240" data-al value="' + esc(a.minutes_late || '') + '" style="max-width:80px"></td><td><input data-an value="' + esc(a.note || '') + '"></td></tr>'; }).join('') + '</tbody></table></div>' +
      '<div class="row" style="margin-top:10px;gap:8px"><button class="btn small" id="atsave">Save attendance</button><button class="btn small ghost" id="atall">Everyone on time</button></div></div>' +
    panel('Last 60 days', '', recent.length ? '<div class="tablewrap"><table><thead><tr><th>Player</th><th class="num">Sessions</th><th class="num">On time</th><th class="num">Late</th><th class="num">Absent</th><th class="num">Excused</th><th>Reliability</th></tr></thead><tbody>' +
      attendanceSummary(recent).map(x => '<tr><td><b>' + esc(x.p) + '</b></td><td class="num">' + x.n + '</td><td class="num">' + x.on + '</td><td class="num">' + x.late + '</td><td class="num">' + x.abs + '</td><td class="num">' + x.exc + '</td><td>' + (x.rel == null ? '–' : '<b>' + pct(x.rel) + '</b>' + bar2(x.rel)) + '</td></tr>').join('') + '</tbody></table></div>' : '<p class="small muted" style="margin:0">Nothing saved yet.</p>');
  const go = () => { location.hash = '#/attendance/' + $('#atday', el).value + '/' + encodeURIComponent($('#atkind', el).value); };
  $('#atday', el).onchange = go; $('#atkind', el).onchange = go;
  $$('[data-as]', el).forEach(b => b.onclick = () => { $$('[data-as]', b.closest('tr')).forEach(x => x.classList.toggle('on', x === b)); });
  $('#atall', el).onclick = () => $$('tr[data-ap]', el).forEach(tr => $$('[data-as]', tr).forEach(x => x.classList.toggle('on', x.dataset.as === 'On time')));
  $('#atsave', el).onclick = async () => {
    const rows = $$('tr[data-ap]', el).map(tr => { const on = $('[data-as].on', tr); return on ? { team_id: S.me.team_id, day: day, kind: kind, player: tr.dataset.ap, status: on.dataset.as, minutes_late: Number($('[data-al]', tr).value) || null, note: $('[data-an]', tr).value.trim() || null } : null; }).filter(Boolean);
    if (!rows.length) { toast('Mark at least one player'); return; }
    const { error } = await sb.from('attendance').upsert(rows, { onConflict: 'team_id,day,kind,player' });
    toast(error ? error.message : 'Saved ' + rows.length); if (!error) render();
  };
};

// =============================================================== MONTHLY REPORT CARD
PAGES.card = async function (el) {
  const parts = location.hash.split('/'); const team = await teamPlayers();
  const meName = (team.players.find(p => p.user_id === S.me.id) || {}).name || S.me.ign;
  const onRoster = team.players.some(p => p.user_id === S.me.id);
  let name = decodeURIComponent(parts[2] || '') || (isStaff() && !onRoster ? (team.players[0] || {}).name || meName : meName); if (!isStaff()) name = meName;
  const month = /^\d{4}-\d{2}$/.test(parts[3] || '') ? parts[3] : todayISO().slice(0, 7);
  const p = team.players.find(x => normName(x.name) === normName(name)) || { name: name };
  const prevM = (() => { const d = new Date(month + '-15T12:00:00'); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7); })();
  const inM = (d, m) => String(d || '').slice(0, 7) === m;
  const [ps, work, att, checks, goals] = await Promise.all([can('team_stats') || can('my_stats') || isStaff() ? cached('player_stats') : [], cached('work_on'), db.list('attendance', { limit: 3000 }),
    p.user_id ? sb.from('checkins').select('day,rating,minutes').eq('user_id', p.user_id).gte('day', prevM + '-01').then(r => r.data || []) : [],
    p.user_id ? sb.from('player_goals').select('*').eq('user_id', p.user_id).then(r => r.data || []) : []]);
  const mine = ps.filter(r => normName(r.player) === normName(p.name));
  const agg = m => { const l = mine.filter(r => inM(r.date, m)); const k = sum(l, 'kills'), d = sum(l, 'deaths'), rd = sum(l, 'rounds');
    const acs = l.map(r => Number(String(r.notes || '').match(/ACS (\d+)/)?.[1])).filter(Boolean);
    return { maps: l.length, kd: d ? k / d : null, kpr: rd ? k / rd : null, fk: sum(l, 'first_kills'), fd: sum(l, 'first_deaths'), hs: l.filter(r => r.true_hs_pct != null).length ? l.reduce((a, r) => a + (Number(r.true_hs_pct) || 0), 0) / l.filter(r => r.true_hs_pct != null).length : null, acs: acs.length ? Math.round(acs.reduce((a, b) => a + b, 0) / acs.length) : null }; };
  const now = agg(month), was = agg(prevM);
  const delta = (a, b, f, better) => a == null ? '–' : f(a) + (b == null ? '' : ' <span class="small ' + ((better === 'up' ? a >= b : a <= b) ? 'green-t' : 'red-t') + '">' + (a >= b ? '▲' : '▼') + ' ' + f(Math.abs(a - b)) + '</span>');
  const w = work.filter(x => normName(x.player) === normName(p.name));
  const a = att.filter(x => normName(x.player) === normName(p.name) && inM(x.day, month)); const rel = reliability(a);
  const c = checks.filter(x => inM(x.day, month)); const avgR = c.filter(x => x.rating).length ? c.reduce((s, x) => s + (Number(x.rating) || 0), 0) / c.filter(x => x.rating).length : null;
  const monthName = new Date(month + '-15T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  el.innerHTML = '<div class="page-h"><div>' + (isStaff() ? '<a href="#/player/' + encodeURIComponent(p.name) + '" class="small">← ' + esc(p.name) + '</a>' : '') + '<h1 style="margin-top:6px">Report card: ' + esc(p.name) + '</h1><p class="muted">' + esc(monthName) + (p.role ? ' · ' + esc(p.role) : '') + '</p></div>' +
    '<div class="row noprint kmctl" style="gap:6px;align-items:center">' + (isStaff() ? '<select id="rcp">' + team.players.map(x => '<option' + (x.name === p.name ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select>' : '') + '<input type="month" id="rcm" value="' + month + '"><button class="btn small ghost" id="rcprint">Print / save PDF</button></div></div>' +
    '<div class="kpis">' + kpi(now.maps, 'Maps played') + kpi(delta(now.kd, was.kd, v => v.toFixed(2), 'up'), 'K/D') + kpi(delta(now.acs, was.acs, v => Math.round(v), 'up'), 'ACS') + kpi(delta(now.hs, was.hs, v => pct(v), 'up'), 'Headshot %') +
      kpi(now.fk + '–' + now.fd, 'First kills–deaths') + kpi(rel == null ? '–' : pct(rel), 'Attendance (' + a.length + ')') + kpi(c.length, 'Check-ins') + kpi(avgR == null ? '–' : avgR.toFixed(1) + '/5', 'Avg day rating') + '</div>' +
    '<p class="small muted">Arrows compare with ' + esc(new Date(prevM + '-15T12:00:00').toLocaleDateString(undefined, { month: 'long' })) + '.</p>' +
    panel('Work on', '', (() => { const opened = w.filter(x => inM(x.date, month)), fixed = w.filter(x => inM(x.fixed_at, month)), open = w.filter(x => x.status !== 'Fixed' && x.status !== 'Done');
      return '<div class="mini-kpis">' + kpi(opened.length, 'New this month') + kpi(fixed.length, 'Fixed this month') + kpi(open.length, 'Still open') + '</div>' +
        (open.length ? '<ul class="small" style="margin:10px 0 0">' + open.slice(0, 6).map(x => '<li><b>' + esc(x.issue || '') + '</b>' + (x.priority ? ' <span class="muted">(' + esc(x.priority) + ')</span>' : '') + '</li>').join('') + '</ul>' : ''); })()) +
    (goals.length ? panel('Personal goals', '', goals.map(g => '<div class="small">' + (g.done ? '✅' : '⬜') + ' ' + esc(g.title) + (g.deadline ? ' <span class="muted">by ' + fmtDate(g.deadline) + '</span>' : '') + '</div>').join('')) : '') +
    (isStaff() ? panel('Coach comments', '<span class="small muted">for printing only, not saved</span>', '<textarea rows="4" style="width:100%" placeholder="Strengths, what to focus on next month…"></textarea>') : '');
  const go = () => { location.hash = '#/card/' + encodeURIComponent(isStaff() ? $('#rcp', el).value : p.name) + '/' + ($('#rcm', el).value || month); };
  if ($('#rcp', el)) $('#rcp', el).onchange = go; $('#rcm', el).onchange = go;
  $('#rcprint', el).onclick = () => window.print();
};

// =============================================================== SCRIM FINDER
PAGES.finder = async function (el) {
  if (!isStaff()) { el.innerHTML = empty('Coaches only.'); return; }
  const [{ data: posts }, { data: teams }] = await Promise.all([sb.from('scrim_posts').select('*').order('starts_at').limit(500), sb.rpc('scrim_post_teams')]);
  const tname = id => { const t = (teams || []).find(x => x.id === id); return t ? t.name + (t.tag ? ' [' + t.tag + ']' : '') : 'A team'; };
  const now = Date.now(), all = posts || [];
  const open = all.filter(p => p.status === 'open' && p.team_id !== S.me.team_id && new Date(p.starts_at).getTime() > now);
  const mine = all.filter(p => p.team_id === S.me.team_id).sort((a, b) => String(b.starts_at).localeCompare(String(a.starts_at)));
  const booked = all.filter(p => p.booked_team_id === S.me.team_id);
  const row = (p, act) => '<tr><td><b>' + esc(fmtWhen(p.starts_at)) + '</b></td><td>' + esc(p.team_id === S.me.team_id ? (p.status === 'booked' ? 'vs ' + tname(p.booked_team_id) : '—') : tname(p.team_id)) + '</td><td>' + esc(p.maps || 'Any') + '</td><td>' + esc(p.format || '') + '</td><td>' + esc([p.region, p.level].filter(Boolean).join(' · ')) + '</td><td class="small">' + esc(p.note || '') + '</td><td>' + act(p) + '</td></tr>';
  const head = '<div class="tablewrap"><table><thead><tr><th>When (your time)</th><th>Team</th><th>Maps</th><th>Format</th><th>Region · level</th><th>Note</th><th></th></tr></thead><tbody>';
  el.innerHTML = '<div class="page-h"><div><h1>Scrim finder</h1><p class="muted">Teams on Team Hub post open scrim times. Book one and it lands on both teams\' schedules (and calendars).</p></div></div>' +
    panel('Open scrims', '<span class="small muted">' + open.length + ' open</span>', open.length ? head + open.map(p => row(p, x => '<button class="btn small" data-book="' + x.id + '">Book</button>')).join('') + '</tbody></table></div>' : '<p class="small muted" style="margin:0">No open scrims right now. Post your own times below.</p>') +
    '<div class="card"><h2>Post a scrim time</h2><form id="fpf" class="cards" style="grid-template-columns:repeat(auto-fill,minmax(200px,1fr))">' +
      '<label class="f"><span>When</span><input type="datetime-local" name="when" required></label><label class="f"><span>Maps</span><input name="maps" placeholder="e.g. Lotus, Ascent or Any"></label>' +
      '<label class="f"><span>Format</span><select name="format"><option>2 maps</option><option>1 map</option><option>BO3</option><option>24 rounds</option></select></label>' +
      '<label class="f"><span>Region</span><select name="region"><option>NA East</option><option>NA West</option><option>NA Central</option><option>EU</option><option>LATAM</option><option>BR</option><option>APAC</option></select></label>' +
      '<label class="f"><span>Level</span><input name="level" placeholder="e.g. Diamond–Ascendant, Premier Contender"></label><label class="f"><span>Note</span><input name="note" placeholder="Contact, lobby rules…"></label>' +
      '<div><button class="btn">Post</button></div></form></div>' +
    (mine.length ? panel('Your posts', '', head + mine.map(p => row(p, x => '<span class="pill ' + (x.status === 'booked' ? 'green' : x.status === 'open' ? 'blue' : '') + '">' + esc(x.status) + '</span> ' + (x.status === 'open' ? '<button class="linkbtn" data-fcancel="' + x.id + '">Cancel</button>' : '') + ' <button class="linkbtn" data-fdel="' + x.id + '">Delete</button>')).join('') + '</tbody></table></div>') : '') +
    (booked.length ? panel('Scrims you booked', '', head + booked.map(p => row(p, () => '<span class="pill green">Booked</span>')).join('') + '</tbody></table></div>') : '');
  $('#fpf', el).onsubmit = async e => { e.preventDefault(); const f = e.target; const when = new Date(f.when.value);
    if (isNaN(when) || when.getTime() < Date.now()) { toast('Pick a time in the future'); return; }
    const { error } = await sb.from('scrim_posts').insert([{ team_id: S.me.team_id, starts_at: when.toISOString(), maps: f.maps.value.trim() || null, format: f.format.value, region: f.region.value, level: f.level.value.trim() || null, note: f.note.value.trim() || null }]);
    toast(error ? error.message : 'Posted'); if (!error) render(); };
  $$('[data-book]', el).forEach(b => b.onclick = async () => { const p = open.find(x => x.id === Number(b.dataset.book));
    if (!confirm('Book this scrim with ' + tname(p.team_id) + ' on ' + fmtWhen(p.starts_at) + '?')) return;
    const { data, error } = await sb.rpc('book_scrim_post', { p_id: p.id }); toast(error ? error.message : 'Booked with ' + data + '. It\'s on your schedule.'); if (!error) { S.cache = {}; render(); } });
  $$('[data-fcancel]', el).forEach(b => b.onclick = async () => { const { error } = await sb.from('scrim_posts').update({ status: 'cancelled' }).eq('id', Number(b.dataset.fcancel)); toast(error ? error.message : 'Cancelled'); render(); });
  $$('[data-fdel]', el).forEach(b => b.onclick = async () => { if (!confirm('Delete this post?')) return; const { error } = await sb.from('scrim_posts').delete().eq('id', Number(b.dataset.fdel)); toast(error ? error.message : 'Deleted'); render(); });
};

// =============================================================== PERSONAL KILL MAP (My games)
const _gamesPage = PAGES.games;
PAGES.games = async function (el) {
  await _gamesPage(el);
  if (S.route !== 'games' || !el.isConnected) return;
  // Only real 5v5 games (no Skirmish, Deathmatch, Team DM or arcade modes), on maps that have a minimap
  const [{ data }, cals] = await Promise.all([
    sb.from('riot_matches').select('map,events,queue').eq('user_id', S.me.id).in('queue', RIOT_STD).order('started_at', { ascending: false }).limit(300),
    valMaps()
  ]);
  const hasCals = Object.keys(cals || {}).length > 0;
  const ev = (data || []).flatMap(m => (m.events || []).map(e => ({ map: e[0], side: e[1], k: e[2] === 'k', player: 'Me', enemy: 'enemy', x: e[3], y: e[4], ox: e[5], oy: e[6], fb: !!e[7], w: '', agent: e[8] })))
    .filter(e => !hasCals || cals[String(e.map || '').toLowerCase()]);
  const box = document.createElement('div'); box.className = 'card'; box.style.marginTop = '16px';
  box.innerHTML = '<h2>Where I fight</h2><p class="small muted" style="margin-top:0">From your 5v5 Riot games (Competitive, Unrated, Premier, Swiftplay and customs): where you stood for each kill (green) and death (red). Look for spots where you keep dying. Skirmish, Deathmatch and other modes aren\'t counted.</p><div class="mykm"></div>';
  el.appendChild(box);
  killMapView($('.mykm', box), ev, { state: { map: '', side: '', who: 'both', player: '', fb: false, lines: false, heat: true, view: 'us' }, usLabel: 'Where I stood', themLabel: 'Where my opponent stood', allLabel: 'Me', empty: 'No positions yet. Link your Riot ID (Account page); your next games fill this in.' });
};

// =============================================================== LINEUP FLASHCARDS
const _lineupsPage = PAGES.lineups;
PAGES.lineups = async function (el) {
  await _lineupsPage(el);
  if (S.route !== 'lineups' || !el.isConnected) return;
  const head = $('.page-h', el); if (!head) return;
  const b = document.createElement('button'); b.className = 'btn small ghost'; b.textContent = '🃏 Practice'; b.style.marginRight = '6px';
  const add = $('#addlu', el); add.parentNode.insertBefore(b, add);
  b.onclick = lineupQuiz;
  const sg = document.createElement('button'); sg.className = 'btn small ghost'; sg.textContent = 'Strats.gg ↗'; sg.style.marginRight = '6px';
  add.parentNode.insertBefore(sg, b); sg.onclick = stratsGgModal;
};
// ---------- quick "show me how" for a lineup: clip on mute, stand → land on the minimap, and the steps
function lineupMapHtml(r, cals, big) {
  const cal = cals[String(r.map || '').toLowerCase()]; const p = r.pos || {};
  const dot = (xy, c, label) => xy ? '<circle cx="' + xy[0] + '" cy="' + xy[1] + '" r="' + (big ? 20 : 26) + '" fill="' + c + '" stroke="#0b0f14" stroke-width="5"/><text x="' + xy[0] + '" y="' + (xy[1] - 34) + '" text-anchor="middle" font-size="34" font-weight="800" fill="#fff" stroke="#0b0f14" stroke-width="7" paint-order="stroke">' + label + '</text>' : '';
  return '<div class="kmap lumap">' + (cal ? '<img src="' + esc(cal.displayIcon) + '" alt="">' : '<div class="kmap-blank"></div>') +
    '<svg viewBox="0 0 1000 1000"><defs><marker id="luah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#ffe066"/></marker></defs><rect width="1000" height="1000" fill="transparent"/>' +
    (p.s && p.l ? '<line x1="' + p.s[0] + '" y1="' + p.s[1] + '" x2="' + p.l[0] + '" y2="' + p.l[1] + '" stroke="#ffe066" stroke-width="8" stroke-dasharray="22 14" marker-end="url(#luah)"/>' : '') +
    dot(p.s, '#3ba55d', 'STAND') + dot(p.l, '#ff4655', 'LANDS') + '</svg></div>';
}
function lineupClip(r) {
  const vi = videoInfo(r.link); if (!vi || (vi.kind !== 'yt' && vi.kind !== 'tw')) return '';
  let src = embedSrc(vi, vi.t || 0);
  if (vi.kind === 'yt') src = src.replace(/&autoplay=1/, '') + '&autoplay=1&mute=1&playsinline=1&loop=1&playlist=' + encodeURIComponent(vi.id);
  else src = src.replace(/autoplay=(true|false)/, 'autoplay=true') + '&muted=true';
  return '<div class="luclip"><iframe src="' + esc(src) + '" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>';
}
async function lineupView(id, list, mine) {
  const cals = await valMaps().catch(() => ({})); let i = Math.max(0, list.findIndex(x => x.id === id));
  const show = () => { const r = list[i]; const vi = videoInfo(r.link); const clip = lineupClip(r); const hasMap = !!(r.pos && r.pos.s);
    const steps = [r.stand && ['Stand', r.stand], r.aim && ['Aim / throw', r.aim], (r.ability || r.purpose) && ['Use', [r.ability, r.purpose].filter(Boolean).join(' — ')]].filter(Boolean);
    openModal('<div class="row spread"><div class="row" style="gap:6px">' + (r.agent ? '<span class="pill purple">' + esc(r.agent) + '</span>' : '') + (r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '') + sidePill(r.side) + (r.site ? '<span class="pill">' + esc(r.site) + '</span>' : '') + '</div><span class="small muted">' + (i + 1) + ' / ' + list.length + '</span></div>' +
      '<h2 style="margin:8px 0 10px">' + esc(r.title) + '</h2>' +
      '<div class="luview' + (clip && hasMap ? ' two' : '') + '">' + (clip || (r.image ? '<img class="luimg" src="' + esc(r.image) + '" alt="">' : '')) + (hasMap ? lineupMapHtml(r, cals, true) : '') +
        (!clip && !hasMap && !r.image ? '<p class="small muted">No clip or map spot yet' + (isStaff() || r.created_by === S.me.id ? ' — press Edit to add a clip link and click the stand and landing spots on the map.' : '.') + '</p>' : '') + '</div>' +
      (clip && r.image ? '<img class="luimg" src="' + esc(r.image) + '" alt="" style="margin-top:8px">' : '') +
      (steps.length ? '<ol class="lusteps">' + steps.map(([k, v]) => '<li><b>' + k + ':</b> ' + inlineMd(v) + '</li>').join('') + '</ol>' : '') +
      '<div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn small ghost" id="luprev"' + (i ? '' : ' disabled') + '>← Prev</button><button class="btn small ghost" id="lunext"' + (i < list.length - 1 ? '' : ' disabled') + '>Next →</button>' +
        '<button class="btn small ' + (mine.has(r.id) ? '' : 'ghost') + '" id="lulearn">' + (mine.has(r.id) ? '✓ I know it' : 'I learned this') + '</button>' +
        (vi ? '<a class="small" href="' + esc(vi.url) + '" target="_blank" rel="noopener">Open clip ↗</a>' : '') +
        ((isStaff() || r.created_by === S.me.id) ? '<button class="linkbtn" id="luedit">Edit</button>' : '') + '<span class="grow"></span><button class="btn small ghost" id="luclose">Close</button></div>', m => {
      const box = m.closest('.modal') || m; box.style.maxWidth = '920px';
      $('#luclose', m).onclick = () => { closeModal(); render(); };
      $('#luprev', m).onclick = () => { if (i) { i--; show(); } };
      $('#lunext', m).onclick = () => { if (i < list.length - 1) { i++; show(); } };
      if ($('#luedit', m)) $('#luedit', m).onclick = () => { closeModal(); lineupForm(r); };
      $('#lulearn', m).onclick = async () => { const { error } = mine.has(r.id) ? await sb.from('lineup_learned').delete().eq('lineup_id', r.id).eq('user_id', S.me.id) : await sb.from('lineup_learned').insert([{ lineup_id: r.id, user_id: S.me.id }]);
        if (error) { toast(error.message); return; } mine.has(r.id) ? mine.delete(r.id) : mine.add(r.id); show(); };
    }); };
  show();
}
// Strats.gg doesn't allow embedding, so we open their filtered lineup page in a new tab.
function stratsGgUrl(map, agent, side) {
  const q = new URLSearchParams(); const slug = v => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (map) q.set('map', slug(map)); if (agent) q.set('agent', slug(agent)); if (/def/i.test(side || '')) q.set('side', 'defense');
  return 'https://strats.gg/valorant/lineups' + (q.toString() ? '?' + q : '');
}
function stratsGgModal() {
  const f = localStore('th_lu') || {}; const st = localStore('th_sg') || {};
  const map = f.map || st.map || '', agent = f.agent || st.agent || '', side = st.side || 'Attack';
  const opt = (list, v, blank) => '<option value="">' + blank + '</option>' + list.map(x => '<option' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>').join('');
  openModal('<h2>Find lineups on Strats.gg</h2><p class="small muted" style="margin-top:0">Pick what you\'re looking for and it opens Strats.gg already filtered. Found one you\'ll use? Copy its link and press <b>Add lineup</b> here so the team can learn it.</p>' +
    '<div class="row kmctl" style="gap:8px;flex-wrap:wrap"><select id="sgmap">' + opt(MAPS, map, 'Any map') + '</select><select id="sgagent">' + opt(AGENTS, agent, 'Any agent') + '</select><select id="sgside">' + ['Attack', 'Defense'].map(x => '<option' + (x === side ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></div>' +
    '<div class="row" style="gap:8px;margin-top:14px"><a class="btn" id="sggo" target="_blank" rel="noopener">Open on Strats.gg ↗</a><button class="btn ghost" id="sgclose">Close</button></div>', m => {
    const upd = () => { const v = { map: $('#sgmap', m).value, agent: $('#sgagent', m).value, side: $('#sgside', m).value }; localStore('th_sg', v); $('#sggo', m).href = stratsGgUrl(v.map, v.agent, v.side); };
    ['#sgmap', '#sgagent', '#sgside'].forEach(k => $(k, m).onchange = upd); upd();
    $('#sgclose', m).onclick = closeModal;
  });
}
async function lineupQuiz() {
  const f = localStore('th_lu') || {};
  const [rows, { data: learned }] = await Promise.all([db.list('lineups', { order: 'created_at', asc: false, limit: 1000 }), sb.from('lineup_learned').select('lineup_id').eq('user_id', S.me.id)]);
  const got = new Set((learned || []).map(l => l.lineup_id));
  let deck = rows.filter(r => (!f.agent || r.agent === f.agent) && (!f.map || r.map === f.map));
  deck = deck.filter(r => !got.has(r.id)).sort(() => Math.random() - 0.5).concat(deck.filter(r => got.has(r.id)).sort(() => Math.random() - 0.5));
  if (!deck.length) { toast('No lineups to practise with these filters'); return; }
  let i = 0, shown = false, right = 0; const qcals = await valMaps().catch(() => ({}));
  const show = () => {
    if (i >= deck.length) { openModal('<h2>Done!</h2><p>You knew <b>' + right + '</b> of ' + deck.length + '.</p><div class="row"><button class="btn" id="qagain">Again</button><button class="btn ghost" id="qclose">Close</button></div>', m => { $('#qagain', m).onclick = () => { closeModal(); lineupQuiz(); }; $('#qclose', m).onclick = () => { closeModal(); render(); }; }); return; }
    const r = deck[i]; const vi = videoInfo(r.link);
    openModal('<div class="row spread"><span class="small muted">' + (i + 1) + ' / ' + deck.length + (got.has(r.id) ? ' · already learned' : '') + '</span><button class="linkbtn" id="qclose">Close</button></div>' +
      '<div class="qcard"><div class="row" style="gap:6px">' + (r.agent ? '<span class="pill purple">' + esc(r.agent) + '</span>' : '') + (r.map ? '<span class="pill">' + esc(r.map) + '</span>' : '') + sidePill(r.side) + (r.site ? '<span class="pill">' + esc(r.site) + '</span>' : '') + '</div>' +
      '<h2 style="margin:10px 0">' + esc(r.title) + (r.ability ? ' <span class="muted small">· ' + esc(r.ability) + '</span>' : '') + '</h2>' +
      (shown ? (lineupClip(r) || (r.image ? '<img src="' + esc(r.image) + '" alt="" style="width:100%;border-radius:8px">' : '')) + (r.pos && r.pos.s ? lineupMapHtml(r, qcals, true) : '') + (r.stand ? '<p><b>Stand:</b> ' + inlineMd(r.stand) + '</p>' : '') + (r.aim ? '<p><b>Aim / throw:</b> ' + inlineMd(r.aim) + '</p>' : '') + (vi ? '<p><a href="' + esc(vi.url) + '" target="_blank" rel="noopener">▶ Watch the clip</a></p>' : r.link ? '<p>' + linkHtml(r.link, 'Open') + '</p>' : '') +
        ((r.agent || r.map) ? '<p class="small"><a href="' + esc(stratsGgUrl(r.map, r.agent, r.side)) + '" target="_blank" rel="noopener">More ' + esc([r.agent, r.map].filter(Boolean).join(' ')) + ' lineups on Strats.gg ↗</a></p>' : '') +
        '<div class="row" style="gap:8px;margin-top:12px"><button class="btn" id="qyes">✓ Knew it</button><button class="btn ghost" id="qno">Still learning</button></div>'
        : '<p class="muted">Where do you stand and where do you aim? Picture it, then check.</p><button class="btn" id="qshow">Show answer</button>') + '</div>', m => {
      $('#qclose', m).onclick = () => { closeModal(); render(); };
      if ($('#qshow', m)) $('#qshow', m).onclick = () => { shown = true; show(); };
      if ($('#qyes', m)) $('#qyes', m).onclick = async () => { right++; if (!got.has(r.id)) { await sb.from('lineup_learned').insert([{ lineup_id: r.id, user_id: S.me.id }]); got.add(r.id); } i++; shown = false; show(); };
      if ($('#qno', m)) $('#qno', m).onclick = () => { i++; shown = false; show(); };
    });
  };
  show();
}

// =============================================================== STREAKS & PERSONAL GOALS
const PGOAL_METRICS = ['Headshot %', 'K/D', 'ACS', 'Win %', 'Check-ins this month', 'Aim sessions this month', 'Custom (tick when done)'];
function dayStreak(days) {
  const set = new Set(days); let cur = 0, best = 0, run = 0;
  let d = todayISO(); if (!set.has(d)) d = addDays(d, -1);
  while (set.has(d)) { cur++; d = addDays(d, -1); }
  const sorted = Array.from(set).sort(); let prev = null;
  sorted.forEach(x => { run = prev && addDays(prev, 1) === x ? run + 1 : 1; best = Math.max(best, run); prev = x; });
  return { cur, best };
}
const BADGES = [3, 7, 14, 30, 60, 100];
PAGES.streaks = async function (el) {
  const month = todayISO().slice(0, 7);
  const [{ data: checks }, { data: aims }, { data: goals }, { data: rs }] = await Promise.all([
    sb.from('checkins').select('day').eq('user_id', S.me.id).order('day', { ascending: false }).limit(400),
    sb.from('aim_logs').select('date').eq('user_id', S.me.id).order('date', { ascending: false }).limit(400),
    sb.from('player_goals').select('*').eq('user_id', S.me.id).order('created_at'),
    sb.from('riot_summary').select('*').eq('user_id', S.me.id).maybeSingle()]);
  const cs = dayStreak((checks || []).map(c => c.day)), as = dayStreak((aims || []).map(a => a.date));
  const val = g => { const s = rs || {};
    switch (g.metric) { case 'Headshot %': return s.hs_pct != null ? Number(s.hs_pct) * 100 : null; case 'K/D': return s.kd != null ? Number(s.kd) : null; case 'ACS': return s.acs != null ? Number(s.acs) : null;
      case 'Win %': return s.win_pct != null ? Number(s.win_pct) * 100 : s.games ? s.wins / s.games * 100 : null; case 'Check-ins this month': return (checks || []).filter(c => String(c.day).startsWith(month)).length;
      case 'Aim sessions this month': return (aims || []).filter(a => String(a.date).startsWith(month)).length; default: return null; } };
  const fmt = (m, v) => v == null ? '–' : m === 'K/D' ? v.toFixed(2) : Math.round(v) + (/%/.test(m) ? '%' : '');
  const streakCard = (title, s, unit) => '<div class="card streakcard"><div class="small muted">' + title + '</div><div class="big">' + (s.cur ? '🔥 ' : '') + s.cur + ' <span class="small muted">' + unit + '</span></div><div class="small muted">Best: ' + s.best + '</div>' +
    '<div class="row" style="gap:4px;margin-top:8px;flex-wrap:wrap">' + BADGES.map(b => '<span class="badge' + (s.best >= b ? ' got' : '') + '" title="' + b + '-day streak">' + b + '</span>').join('') + '</div></div>';
  el.innerHTML = '<div class="page-h"><div><h1>Streaks &amp; goals</h1><p class="muted">Keep the daily habits going and set your own targets. Badges unlock at 3, 7, 14, 30, 60 and 100 days.</p></div></div>' +
    '<div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr));margin-bottom:16px">' + streakCard('Daily check-in streak', cs, 'days') + streakCard('Aim routine streak', as, 'days') + '</div>' +
    '<div class="card"><h2>My goals</h2>' + ((goals || []).length ? (goals || []).map(g => { const v = val(g); const t = Number(g.target); const reached = g.done || (v != null && t && v >= t);
      return '<div class="goal' + (reached ? ' done' : '') + '"><div class="row spread"><div><b>' + (reached ? '✅ ' : '') + esc(g.title) + '</b>' + (g.deadline ? ' <span class="small muted">by ' + fmtDate(g.deadline) + '</span>' : '') + '</div><div class="row" style="gap:6px">' +
        (g.metric === 'Custom (tick when done)' || !g.metric ? '<button class="btn small ' + (g.done ? '' : 'ghost') + '" data-gdone="' + g.id + '">' + (g.done ? 'Done' : 'Mark done') + '</button>' : '') + '<button class="linkbtn" data-gdel="' + g.id + '">Delete</button></div></div>' +
        (g.metric && g.metric !== 'Custom (tick when done)' ? '<div class="small muted">' + esc(g.metric) + ': <b>' + fmt(g.metric, v) + '</b>' + (t ? ' / ' + fmt(g.metric, t) : '') + '</div>' + (t && v != null ? bar2(Math.min(1, v / t)) : '') : '') + '</div>'; }).join('') : '<p class="small muted">No goals yet. Try "Headshot % 25 by the end of the month" or "12 check-ins this month".</p>') +
    '<form id="pgf" class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px"><input name="title" class="grow" placeholder="Goal, e.g. Get my HS% to 25" required><select name="metric">' + PGOAL_METRICS.map(m => '<option>' + m + '</option>').join('') + '</select>' +
      '<input name="target" type="number" step="0.01" placeholder="Target" style="max-width:100px"><input name="deadline" type="date"><button class="btn small">Add goal</button></form>' +
      '<p class="small muted" style="margin:6px 0 0">Stats goals (HS %, K/D, ACS, Win %) use your last 20 linked Riot games. Your coach can see your goals.</p></div>';
  $('#pgf', el).onsubmit = async e => { e.preventDefault(); const f = e.target;
    const { error } = await sb.from('player_goals').insert([{ team_id: S.me.team_id, title: f.title.value.trim(), metric: f.metric.value, target: f.target.value === '' ? null : Number(f.target.value), deadline: f.deadline.value || null }]);
    toast(error ? error.message : 'Goal added'); if (!error) render(); };
  $$('[data-gdone]', el).forEach(b => b.onclick = async () => { const g = goals.find(x => x.id === Number(b.dataset.gdone)); await sb.from('player_goals').update({ done: !g.done }).eq('id', g.id); render(); });
  $$('[data-gdel]', el).forEach(b => b.onclick = async () => { if (!confirm('Delete this goal?')) return; await sb.from('player_goals').delete().eq('id', Number(b.dataset.gdel)); render(); });
};

// =============================================================== LINKS INTO NEW PAGES
const _playerPage = PAGES.player;
PAGES.player = async function (el) {
  await _playerPage(el);
  if (S.route !== 'player' || !el.isConnected || !isStaff()) return;
  const name = decodeURIComponent(location.hash.split('/').slice(2).join('/') || '');
  const head = $('.page-h', el); if (!head || !name) return;
  const a = document.createElement('a'); a.className = 'btn small ghost'; a.href = '#/card/' + encodeURIComponent(name) + '/' + todayISO().slice(0, 7); a.textContent = 'Monthly report card';
  head.appendChild(a);
};
const _discordPanel2 = discordPanel;
discordPanel = async function (box, after) {
  await _discordPanel2(box, after);
  const r = $('.remind', box); if (!r) return;
  const { data: st } = await sb.rpc('discord_status');
  const l = document.createElement('label'); l.className = 'small row'; l.style.gap = '6px';
  l.innerHTML = '<input type="checkbox" id="dcscrim"' + (st && st.post_scrims !== false ? ' checked' : '') + '> Post a result summary after each Riot-imported scrim';
  r.insertBefore(l, r.lastElementChild);
  $('#dcscrim', l).onchange = async e => { const { error } = await sb.rpc('set_discord_scrim_posts', { p_on: e.target.checked }); toast(error ? error.message : 'Saved'); };
};


// =============================================================== MATCH PREP: strats, lineup readiness, Riot scout, roster reliability
const _prepPage = PAGES.prep;
PAGES.prep = async function (el) {
  await _prepPage(el);
  if (S.route !== 'prep' || !el.isConnected) return;
  const scrim = await nextScrim().catch(() => null);
  const opponent = scrim && scrim.opponent ? String(scrim.opponent) : '';
  const maps = mapList(scrim && scrim.maps);
  const [strats, lineups, learned, team, scouts, att] = await Promise.all([
    db.list('strats', { order: 'updated_at', asc: false, limit: 500 }).catch(() => []),
    can('playbook') ? db.list('lineups', { limit: 1000 }).catch(() => []) : [],
    sb.from('lineup_learned').select('lineup_id,user_id').eq('team_id', S.me.team_id).then(r => r.data || []),
    teamPlayers(),
    isStaff() && opponent ? sb.from('opponent_scouts').select('*').order('created_at', { ascending: false }).limit(50).then(r => (r.data || []).filter(x => sameOpp(x.opponent, opponent))) : [],
    isStaff() ? db.list('attendance', { limit: 3000 }).catch(() => []) : []]);
  if (S.route !== 'prep' || !el.isConnected) return;
  const onMap = (x, m) => String(x.map || '').toLowerCase() === m.toLowerCase();
  const focus = maps.length ? maps : Array.from(new Set(strats.map(x => x.map).concat(lineups.map(x => x.map)).filter(Boolean))).slice(0, 4);
  const box = document.createElement('div');
  const stratHtml = focus.length ? focus.map(m => { const l = strats.filter(x => onMap(x, m));
    return '<div class="prep-map" style="display:block"><b>' + esc(m) + '</b> <span class="small muted">' + l.length + ' strat' + (l.length === 1 ? '' : 's') + '</span>' +
      (l.length ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">' + l.slice(0, 8).map(x => '<a class="pill" href="#/strats/' + x.id + '">' + esc(x.title) + ' · ' + esc(x.side || '') + '</a>').join('') + '</div>'
        : '<div class="small muted" style="margin-top:4px">None yet. ' + (isStaff() ? '<a href="#/strats/new">Draw one →</a>' : '') + '</div>') + '</div>'; }).join('')
    : '<p class="small muted" style="margin:0">Add maps to the next scrim to see strats for them here.</p>';
  const players = team.players.filter(p => !p.bench && p.user_id);
  const luHtml = focus.length && lineups.length && players.length ? '<div class="tablewrap"><table><thead><tr><th>Player</th>' + focus.map(m => '<th class="num">' + esc(m) + '</th>').join('') + '<th>Still to learn</th></tr></thead><tbody>' +
    players.map(p => { const got = new Set(learned.filter(l => l.user_id === p.user_id).map(l => l.lineup_id)); const mine = lineups.filter(x => focus.some(m => onMap(x, m)) && (!x.agent || !p.agents || true));
      const miss = mine.filter(x => !got.has(x.id));
      return '<tr><td><b>' + esc(p.name) + '</b></td>' + focus.map(m => { const t = lineups.filter(x => onMap(x, m)); const g = t.filter(x => got.has(x.id)).length;
        return '<td class="num">' + (t.length ? '<span class="' + (g === t.length ? 'green-t' : g ? '' : 'red-t') + '">' + g + '/' + t.length + '</span>' : '–') + '</td>'; }).join('') +
        '<td class="small">' + (miss.length ? miss.slice(0, 3).map(x => esc(x.title)).join(', ') + (miss.length > 3 ? ' +' + (miss.length - 3) : '') : '<span class="green-t">All learned ✓</span>') + '</td></tr>'; }).join('') +
    '</tbody></table></div><p class="small muted" style="margin:6px 0 0">Players can drill the rest with <a href="#/lineups">Lineups → Practice</a>.</p>'
    : '<p class="small muted" style="margin:0">' + (lineups.length ? 'Players need to join the app to track learned lineups.' : 'No lineups saved yet. <a href="#/lineups">Add some →</a>') + '</p>';
  let html = '<section class="card panel"><div class="card-h"><h2>Strats for ' + (maps.length ? 'these maps' : 'your maps') + '</h2><a class="small" href="#/strats">Strat board →</a></div><div class="prep-maps" style="display:grid;gap:8px">' + stratHtml + '</div></section>' +
    '<section class="card panel"><div class="card-h"><h2>Lineup readiness</h2><span class="small muted">who knows the lineups for ' + (focus.length ? esc(focus.join(', ')) : 'these maps') + '</span></div>' + luHtml + '</section>';
  if (isStaff()) {
    const since = addDays(todayISO(), -30); const rel = attendanceSummary(att.filter(a => a.day >= since));
    html += '<section class="card panel"><div class="card-h"><h2>Roster reliability</h2><a class="small" href="#/attendance">Attendance →</a></div>' +
      (rel.length ? '<div class="row" style="gap:8px;flex-wrap:wrap">' + rel.map(x => '<span class="pill ' + (x.rel == null ? '' : x.rel >= .9 ? 'green' : x.rel >= .7 ? 'yellow' : 'red') + '">' + esc(x.p) + ' ' + (x.rel == null ? '–' : pct(x.rel)) + '</span>').join('') + '</div><p class="small muted" style="margin:6px 0 0">Last 30 days. Late counts as half.</p>'
        : '<p class="small muted" style="margin:0">No attendance taken yet. <a href="#/attendance">Take it at your next scrim →</a></p>') + '</section>';
    if (opponent) {
      const last = scouts[0];
      html += '<section class="card panel"><div class="card-h"><h2>Riot scout: ' + esc(opponent) + '</h2><a class="small" href="#/scouting">Scouting →</a></div>' +
        (last ? '<div class="prepscout">' + scoutHtml(last) + '</div>' : '<p class="small muted" style="margin:0">Not scouted yet. Open the opponent in Scouting and paste their Riot IDs to see ranks, mains, maps and where they fight.</p>') + '</section>';
      box.dataset.scout = last ? '1' : '';
    }
  }
  box.innerHTML = html;
  const tail = el.lastElementChild; el.insertBefore(box, tail && tail.tagName === 'P' ? tail : null);
  const host = $('.prepscout .sckm', box);
  if (host && scouts[0]) killMapView(host, scoutEvents(scouts[0].data), { state: { map: maps[0] || '', side: '', who: 'both', player: '', fb: false, lines: false, heat: true, view: 'us' }, usLabel: 'Where they stood', themLabel: 'Where their opponent stood', allLabel: 'Them' });
};
const _discordPanel3 = discordPanel;
discordPanel = async function (box, after) {
  await _discordPanel3(box, after);
  const r = $('.remind', box); if (!r || $('#dcdigest', box)) return;
  const { data: st } = await sb.rpc('discord_status');
  const l = document.createElement('label'); l.className = 'small row'; l.style.gap = '6px';
  l.innerHTML = '<input type="checkbox" id="dcdigest"' + (st && st.digest !== false ? ' checked' : '') + '> Weekly report every Monday morning (results, attendance, check-ins, work on, this week\'s scrims)';
  r.insertBefore(l, r.lastElementChild);
  $('#dcdigest', l).onchange = async e => { const { error } = await sb.rpc('set_discord_digest', { p_on: e.target.checked }); toast(error ? error.message : 'Saved'); };
};

// =============================================================== SCRIM RSVP + POST-SCRIM CHECK
// Players tap Playing / Maybe / Can't on upcoming scrims; Discord reminders list who hasn't answered.
// After a scrim, each player gives a 1–5 rating, one thing that went well and one to fix (about a minute).
const RSVP = { in: ['', 'Playing'], maybe: ['', 'Maybe'], out: ['', 'Can\'t'] };
async function scrimLoopPanel(host, opts) {
  opts = opts || {};
  if (!host || !S.me || !S.me.team_id) return;
  const box = document.createElement('div'); box.className = 'scrimloop';
  if (opts.after && opts.after.parentNode) opts.after.parentNode.insertBefore(box, opts.after.nextSibling); else host.prepend(box);
  const draw = async () => {
    const now = Date.now();
    const scrims = (await listScrims().catch(() => [])).filter(s => String(s.status || '').toLowerCase() !== 'cancelled');
    const upcoming = scrims.filter(s => { const t = new Date(s.starts_at).getTime(); return t > now - 2 * 3600000 && t < now + 8 * 86400000; }).slice(0, opts.max || 4);
    const recent = scrims.filter(s => { const t = new Date(s.starts_at).getTime(); return t <= now - 1.5 * 3600000 && t > now - 4 * 86400000; }).slice(-3).reverse();
    const ids = upcoming.concat(recent).map(s => s.id);
    if (!ids.length) { box.innerHTML = ''; return; }
    const [rs, fb, team] = await Promise.all([
      sb.from('scrim_rsvp').select('*').in('scrim_id', ids).then(x => x.data || [], () => []),
      sb.from('scrim_feedback').select('*').in('scrim_id', ids).then(x => x.data || [], () => []),
      teamPlayers()
    ]);
    const players = team.players.filter(p => p.user_id);
    const nameOfUser = id => { const p = team.players.find(x => x.user_id === id) || team.coaches.find(x => x.id === id); return p ? (p.name || nameOf(p)) : 'Player'; };
    const staff = isStaff();
    const upHtml = upcoming.map(s => {
      const mine = rs.find(r => r.scrim_id === s.id && r.user_id === S.me.id);
      const of = st => rs.filter(r => r.scrim_id === s.id && r.status === st);
      const waiting = players.filter(p => !rs.some(r => r.scrim_id === s.id && r.user_id === p.user_id));
      return '<div class="item"><div class="row spread" style="flex-wrap:wrap;gap:8px"><div><div class="t">vs ' + esc(s.opponent || 'TBD') + '</div><div class="small muted">' + esc(fmtWhen(s.starts_at)) + ' · ' + relDays(s.starts_at) + (s.maps ? ' · ' + esc(mapList(s.maps).join(', ')) : '') + '</div></div>' +
        (!staff || S.me.ign ? '<div class="row" style="gap:4px">' + Object.keys(RSVP).map(k => '<button type="button" class="tagchip rsvp-' + k + (mine && mine.status === k ? ' on' : '') + '" data-rsvp="' + s.id + ':' + k + '">' + esc(RSVP[k][1]) + '</button>').join('') + '</div>' : '') + '</div>' +
        '<div class="small" style="margin-top:6px">' + '<b>' + of('in').length + '</b> playing' + (of('maybe').length ? ' · ' + of('maybe').length + ' maybe' : '') +
          (of('out').length ? ' · <span class="danger-t">out: ' + of('out').map(r => esc(nameOfUser(r.user_id)) + (r.note ? ' (' + esc(r.note) + ')' : '')).join(', ') + '</span>' : '') +
          (staff && waiting.length ? '<div class="muted">Waiting on: ' + waiting.map(p => esc(p.name)).join(', ') + '</div>' : '') + '</div></div>';
    }).join('');
    const recHtml = recent.map(s => {
      const list = fb.filter(f => f.scrim_id === s.id), mine = list.find(f => f.user_id === S.me.id);
      if (staff) {
        if (!list.length) return '<div class="item small"><b>vs ' + esc(s.opponent || 'TBD') + '</b> <span class="muted">· ' + esc(fmtWhen(s.starts_at)) + ' · no post-scrim checks yet</span></div>';
        const avg = list.reduce((a, f) => a + (f.rating || 0), 0) / list.length;
        return '<details class="item"><summary><b>vs ' + esc(s.opponent || 'TBD') + '</b> <span class="small muted">· ' + esc(fmtWhen(s.starts_at)) + ' · ' + list.length + ' check' + (list.length === 1 ? '' : 's') + ' · avg ' + avg.toFixed(1) + '/5</span></summary>' +
          list.map(f => '<div class="small" style="padding:6px 0;border-top:1px solid var(--line)"><b>' + esc(nameOfUser(f.user_id)) + '</b> ' + '★'.repeat(f.rating || 0) + (f.good ? '<div><span class="muted">Went well:</span> ' + esc(f.good) + '</div>' : '') + (f.fix ? '<div><span class="muted">To fix:</span> ' + esc(f.fix) + '</div>' : '') + '</div>').join('') + '</details>';
      }
      if (mine) return '<div class="item small">Post-scrim check done for <b>vs ' + esc(s.opponent || 'TBD') + '</b> (' + '★'.repeat(mine.rating || 0) + ')</div>';
      return '<form class="item stack" data-fb="' + s.id + '"><div class="t">How did the scrim vs ' + esc(s.opponent || 'TBD') + ' go?</div>' +
        '<div class="row" style="gap:4px">' + [1, 2, 3, 4, 5].map(n => '<label class="tagchip" style="cursor:pointer"><input type="radio" name="rating" value="' + n + '" required style="display:none">' + n + '★</label>').join('') + '</div>' +
        '<input name="good" maxlength="300" placeholder="One thing that went well">' +
        '<input name="fix" maxlength="300" placeholder="One thing to fix next time">' +
        '<div><button class="btn small">Save</button></div></form>';
    }).join('');
    box.innerHTML = (upHtml ? panel(opts.title || 'Upcoming scrims', opts.title ? '<span class="small muted">Tap whether you can play</span>' : '<a class="small" href="#/schedule">Schedule →</a>', '<div class="list">' + upHtml + '</div>') : '') +
      (recHtml ? panel(staff ? 'Post-scrim checks' : 'After the scrim', '<span class="small muted">' + (staff ? 'What players said' : 'Takes a minute; your coach sees it') + '</span>', '<div class="list">' + recHtml + '</div>') : '');
    $$('[data-rsvp]', box).forEach(b => b.onclick = async () => {
      const [sid, st] = b.dataset.rsvp.split(':');
      let note = null;
      if (st === 'out') { note = prompt('Can\'t make it? Add a short reason for your coach (optional):', '') ; if (note === null) return; note = note.trim().slice(0, 140) || null; }
      const { error } = await sb.from('scrim_rsvp').upsert([{ scrim_id: Number(sid), user_id: S.me.id, status: st, note: note, updated_at: new Date().toISOString() }], { onConflict: 'scrim_id,user_id' });
      if (error) { toast('Couldn\'t save: ' + error.message); return; }
      toast(st === 'in' ? 'You\'re in' : st === 'out' ? 'Your coach has been told' : 'Saved as maybe'); draw();
    });
    $$('[data-fb] input[type=radio]', box).forEach(x => x.onchange = () => { $$('input[type=radio]', x.form).forEach(y => y.parentNode.classList.toggle('on', y.checked)); });
    $$('[data-fb]', box).forEach(f => f.onsubmit = async e => {
      e.preventDefault();
      const rating = Number((f.querySelector('input[name=rating]:checked') || {}).value || 0);
      if (!rating) { toast('Pick a rating'); return; }
      const { error } = await sb.from('scrim_feedback').upsert([{ scrim_id: Number(f.dataset.fb), user_id: S.me.id, rating: rating, good: f.good.value.trim() || null, fix: f.fix.value.trim() || null }], { onConflict: 'scrim_id,user_id' });
      if (error) { toast('Couldn\'t save: ' + error.message); return; }
      toast('Thanks, saved'); draw();
    });
  };
  await draw();
}
const _homeLoop = PAGES.home;
PAGES.home = async function (el) {
  // A coach or owner who also plays: link them to the roster slot with their Discord name (players get this on sign-in)
  if (isStaff() && S.me.discord && !S._staffAutoClaim) {
    S._staffAutoClaim = true;
    try { const { data } = await sb.rpc('auto_claim'); if (data === 'approved') S.cache = {}; } catch (e) { /* optional */ }
  }
  await _homeLoop(el);
  if (S.route !== 'home' || !el.isConnected) return;
  await scrimLoopPanel(el, { after: $('.home-head', el) }).catch(err => console.warn('scrims', err));
};
const _schedLoop = PAGES.schedule;
PAGES.schedule = async function (el) {
  await _schedLoop(el);
  if (S.route !== 'schedule' || !el.isConnected) return;
  await scrimLoopPanel(el, { after: $('.page-h', el), max: 8, title: 'Who\'s playing' }).catch(err => console.warn('scrims', err));
};

// =============================================================== FOCUS POINTS THAT TRACK A RIOT STAT
// A player links one of their Work on items to a stat from their own Riot games and sees whether it moves.
const FOCUS_METRICS = {
  fd: { label: 'First deaths per round', better: 'down', fmt: v => v.toFixed(2), val: m => m.rounds ? m.first_deaths / m.rounds : null },
  fk: { label: 'First kills per round', better: 'up', fmt: v => v.toFixed(2), val: m => m.rounds ? m.first_kills / m.rounds : null },
  dpr: { label: 'Deaths per round', better: 'down', fmt: v => v.toFixed(2), val: m => m.rounds ? m.deaths / m.rounds : null },
  trades: { label: 'Trade kills per round', better: 'up', fmt: v => v.toFixed(2), val: m => m.rounds ? m.trades / m.rounds : null },
  hs: { label: 'Headshot %', better: 'up', fmt: v => Math.round(v * 100) + '%', val: m => { const t = (m.headshots || 0) + (m.bodyshots || 0) + (m.legshots || 0); return t ? m.headshots / t : null; } },
  adr: { label: 'Damage per round (ADR)', better: 'up', fmt: v => Math.round(v), val: m => m.rounds ? m.damage / m.rounds : null },
  kd: { label: 'K/D', better: 'up', fmt: v => v.toFixed(2), val: m => m.deaths ? m.kills / m.deaths : m.kills }
};
// before = the 10 games before the focus was set; since = games after it
function focusTrend(games, metric, since) {
  const M = FOCUS_METRICS[metric]; if (!M) return null;
  const rows = games.filter(g => RIOT_STD.includes(g.queue || '') && g.started_at).slice().sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)))
    .map(g => ({ at: g.started_at, y: M.val(g) })).filter(x => x.y != null && !isNaN(x.y));
  const t0 = since ? String(since) : '';
  const before = rows.filter(x => x.at < t0).slice(-10), after = rows.filter(x => x.at >= t0);
  const avg = l => l.length ? l.reduce((a, x) => a + x.y, 0) / l.length : null;
  const b = avg(before), a = avg(after);
  const better = b != null && a != null && after.length >= 3 ? (M.better === 'up' ? a > b : a < b) : null;
  return { before: b, after: a, nBefore: before.length, nAfter: after.length, better: better, pts: before.concat(after).slice(-25) };
}
const _workonFocus = PAGES.workon;
PAGES.workon = async function (el) {
  await _workonFocus(el);
  if (S.route !== 'workon' || !el.isConnected || isStaff()) return;
  const work = (await cached('work_on').catch(() => [])).filter(w => w.approved && w.status !== 'Fixed' && isMine(w));
  if (!work.length) return;
  const [{ data: link }, { data: games }, { data: fm }] = await Promise.all([
    sb.from('riot_links').select('riot_name').eq('user_id', S.me.id).maybeSingle(),
    sb.from('riot_matches').select('started_at,queue,kills,deaths,first_kills,first_deaths,trades,headshots,bodyshots,legshots,damage,rounds').eq('user_id', S.me.id).order('started_at', { ascending: false }).limit(200),
    sb.from('focus_metrics').select('*').eq('user_id', S.me.id).then(x => x, () => ({ data: [] }))
  ]);
  const box = document.createElement('div'); box.className = 'card'; box.style.marginTop = '16px';
  el.appendChild(box);
  const byItem = new Map((fm || []).map(x => [x.work_on_id, x]));
  box.innerHTML = '<h2>Check it in your own games</h2><p class="small muted" style="margin-top:0">Your coach tracks scrim stats on the cards above. Pick a stat here too, and your ranked and unrated Riot games show whether it\'s improving since you started on it.' + (link ? '' : ' <a href="#/account">Link your Riot account</a> first.') + '</p>' +
    work.map(w => {
      const f = byItem.get(w.id), tr = f && link ? focusTrend(games || [], f.metric, f.created_at) : null, M = f && FOCUS_METRICS[f.metric];
      return '<div class="item" style="padding:10px 0;border-top:1px solid var(--line)"><div class="row spread" style="gap:10px;flex-wrap:wrap"><div class="t grow" style="min-width:220px">' + esc(w.issue || w.area || 'Focus point') + '</div>' +
        '<div class="row" style="gap:8px;flex-wrap:wrap"><select data-fmetric="' + w.id + '" style="max-width:260px"><option value="">Track with a stat…</option>' + Object.keys(FOCUS_METRICS).map(k => '<option value="' + k + '"' + (f && f.metric === k ? ' selected' : '') + '>' + esc(FOCUS_METRICS[k].label) + '</option>').join('') + '</select>' +
        (tr ? '<span class="small">' + (tr.before != null ? 'Before: <b>' + esc(M.fmt(tr.before)) + '</b>' : 'No games before') + ' → ' + (tr.after != null ? 'since: <b>' + esc(M.fmt(tr.after)) + '</b> over ' + tr.nAfter + ' game' + (tr.nAfter === 1 ? '' : 's') : 'play a few games to see the change') +
          (tr.better === true ? ' <span class="pill green">Improving</span>' : tr.better === false ? ' <span class="pill red">Not yet</span>' : '') + '</span>' : '') + '</div></div>' +
        (tr && tr.pts.length >= 2 ? lineChart([{ name: M.label, pts: tr.pts.map(p => ({ y: p.y, short: fmtDate(String(p.at).slice(0, 10)).replace(/,.*$/, ''), label: fmtDate(String(p.at).slice(0, 10)) })) }], { h: 130, fmt: M.fmt, ref: tr.before, label: M.label }) : '') + '</div>';
    }).join('');
  $$('[data-fmetric]', box).forEach(s => s.onchange = async () => {
    const id = Number(s.dataset.fmetric);
    const res = s.value ? await sb.from('focus_metrics').upsert([{ work_on_id: id, user_id: S.me.id, metric: s.value, created_at: new Date().toISOString() }], { onConflict: 'work_on_id,user_id' })
      : await sb.from('focus_metrics').delete().eq('work_on_id', id).eq('user_id', S.me.id);
    if (res.error) { toast('Couldn\'t save: ' + res.error.message); return; }
    toast(s.value ? 'Tracking ' + FOCUS_METRICS[s.value].label : 'Stopped tracking'); render();
  });
};

// =============================================================== AGENTS: my agents, agent pool, per-agent fundamentals
const AGENT_ROLE = { Astra: 'Controller', Breach: 'Initiator', Brimstone: 'Controller', Chamber: 'Sentinel', Clove: 'Controller', Cypher: 'Sentinel', Deadlock: 'Sentinel', Fade: 'Initiator',
  Gekko: 'Initiator', Harbor: 'Controller', Hush: 'Duelist', Miks: 'Controller', Veto: 'Sentinel', Iso: 'Duelist', Jett: 'Duelist', 'KAY/O': 'Initiator', Killjoy: 'Sentinel', Neon: 'Duelist', Omen: 'Controller', Phoenix: 'Duelist', Raze: 'Duelist',
  Reyna: 'Duelist', Sage: 'Sentinel', Skye: 'Initiator', Sova: 'Initiator', Tejo: 'Initiator', Viper: 'Controller', Vyse: 'Sentinel', Waylay: 'Duelist', Yoru: 'Duelist' };
// A few agent-specific habits on top of the role's skills (Training path). Kept short so a coach can verify them in a scrim.
const AGENT_TIPS = {
  Astra: [['stars', 'Stars placed before the round', 'Put stars down in the buy phase so you can smoke both sites without walking.'], ['wall', 'Cosmic Divide on the take', 'Use the wall to cut a whole site or mid on executes and retakes.']],
  Breach: [['stun', 'Stun for the entry', 'Fault Line on the angles your entry is about to swing, timed with their peek.'], ['flash', 'Flash through walls', 'Flashpoint through the wall so the entry can swing on it.']],
  Brimstone: [['smokes', 'Three smokes on the execute', 'Land all smokes together on the call.'], ['molly', 'Post-plant molly lineup', 'One Incendiary lineup per site onto the spike.']],
  Chamber: [['tp', 'Teleport escape', 'Place Rendezvous so you can take a pick and get out.'], ['op', 'Off-angle Tour De Force', 'Hold an off-angle, take one pick, then reposition.']],
  Clove: [['afterdeath', 'Smoke after dying', 'Keep smoking for the team after you die.'], ['pickup', 'Pick-me-up after a kill', 'Use it to re-swing or rotate quickly, not to run in alone.']],
  Cypher: [['trips', 'Trips on every site', 'A trip setup per site per map you can place in seconds.'], ['cam', 'Cam for info, not kills', 'Cam where the enemy gathers and call what you see.']],
  Deadlock: [['sensor', 'Sonic Sensor on the choke', 'Place it where they have to walk to hit the site.'], ['wall', 'Barrier Mesh to block the take', 'Block the main entry when you are anchoring alone.']],
  Fade: [['prowler', 'Prowler to clear close corners', 'Send Prowlers into corners before the entry swings.'], ['haunt', 'Haunt early for info', 'Throw Haunt at round start and call what it shows.']],
  Gekko: [['pickup', 'Pick up your utility', 'Re-collect Wingman, Dizzy and Thrash every round you can.'], ['plant', 'Wingman plants and defuses', 'Use Wingman to plant or defuse while you hold.']],
  Harbor: [['wall', 'High Tide to cross', 'Use the wall to cross open space on the take.'], ['cove', 'Cove for the plant or defuse', 'Keep Cove to protect the plant or the defuse.']],
  Hush: [['flow', 'Flow in and out', 'Use Flow to take space or to escape after a pick, not to run into a crossfire.'], ['flash', 'Flashbulb for your own entry', 'Curve the flash so it pops as you swing.']],
  Miks: [['smoke', 'Waveform smokes on the execute', 'Land smokes together on the call.'], ['pulse', 'M-pulse: stun or heal', 'Decide each round whether the team needs the concuss or the heal.']],
  Veto: [['intercept', 'Interceptor before their execute', 'Place it where their key utility lands.'], ['node', 'Crosscut for a safe rotate', 'Set the node so you can get back to site fast.']],
  Iso: [['shield', 'Double Tap before the duel', 'Activate it and take the fight while the shield is up.'], ['wall', 'Contingency on the take', 'Push the wall through the site to cross safely.']],
  Jett: [['dash', 'Dash in, dash out', 'Keep dash to escape after the first kill.'], ['smoke', 'Updraft and smoke for angles', 'Use smokes to block one angle before you peek another.']],
  'KAY/O': [['knife', 'Knife the site before the take', 'ZERO/point at round start or before the execute; call what it shows.'], ['flash', 'Pop flash for the entry', 'FLASH/drive timed with the entry swing.']],
  Killjoy: [['setup', 'Turret and alarmbot setup', 'A setup per site that covers the flank or the main entry.'], ['lockdown', 'Lockdown for retakes', 'Use the ultimate to take a site back.']],
  Neon: [['slide', 'Slide to finish the fight', 'Use slide to reposition or escape, not to run into three players.'], ['wall', 'Fast Lane on the take', 'Wall off the angles the team crosses.']],
  Omen: [['oneway', 'One-way smokes', 'At least one one-way per site on each map in our pool.'], ['tp', 'Shrouded Step for off-angles', 'Teleport to an angle they don\'t expect, then fight.']],
  Phoenix: [['flash', 'Self-flash entry', 'Curveball around the corner and swing on it.'], ['ult', 'Run It Back to take info', 'Use the ultimate to take space or info without the risk.']],
  Raze: [['satchel', 'Satchel in, satchel out', 'Use satchels to enter fast and to get back to safety.'], ['nade', 'Boom Bot and nade to clear', 'Clear close corners with util before you swing.']],
  Reyna: [['dismiss', 'Dismiss after every kill', 'Get out after a pick; don\'t stay for the second fight.'], ['leer', 'Leer before the duel', 'Throw Leer and take the fight while they\'re blinded.']],
  Sage: [['wall', 'Wall to stop the push', 'Block the main choke on defense or boost to an off-angle.'], ['slow', 'Slow orbs to delay', 'Delay a push or a defuse with the slow orbs.']],
  Skye: [['flash', 'Guiding Light for the entry', 'Pop the flash when the entry swings, and call it.'], ['dog', 'Trailblazer to clear', 'Clear close angles with the dog before the take.']],
  Sova: [['recon', 'Recon before every take', 'Shoot a recon dart before the team executes; call how many it hits.'], ['drone', 'Drone to clear and tag', 'Clear the angle the entry is going to swing.']],
  Tejo: [['drone', 'Stealth Drone for info', 'Drone the site and call what you see before the take.'], ['salvo', 'Guided Salvo post-plant', 'Use Guided Salvo to stop the defuse.']],
  Viper: [['wall', 'Toxic Screen lineups', 'A wall lineup for every site on each map in our pool.'], ['molly', 'Snake Bite post-plant', 'Molly the spike to stop the defuse.']],
  Vyse: [['razor', 'Razorvine on the choke', 'Slow the push where they have to walk.'], ['shear', 'Shear to split the push', 'Trap the first player in and isolate them.']],
  Waylay: [['lightspeed', 'Lightspeed in and out', 'Take the fight and get out with your movement.'], ['refract', 'Refract to undo a bad peek', 'Use Refract to get back to safety after a pick.']],
  Yoru: [['tp', 'Gatecrash fakes and flanks', 'Use teleport to fake or take a flank, not to run in alone.'], ['flash', 'Blindside off a wall', 'Bounce the flash so it pops when the entry swings.']]
};
const POOL_LEVEL = { main: ['Main', 'green'], playable: ['Playable', ''], learning: ['Learning', 'yellow'] };
function agentStats(games) {
  const by = new Map();
  games.filter(g => RIOT_STD.includes(g.queue || '') && g.agent).forEach(g => {
    const a = by.get(g.agent) || { agent: g.agent, games: 0, won: 0, decided: 0, kills: 0, deaths: 0, score: 0, rounds: 0, fk: 0, fd: 0, maps: new Map() };
    a.games++; if (g.won != null) { a.decided++; if (g.won) a.won++; }
    a.kills += g.kills || 0; a.deaths += g.deaths || 0; a.score += g.score || 0; a.rounds += g.rounds || 0; a.fk += g.first_kills || 0; a.fd += g.first_deaths || 0;
    const m = a.maps.get(g.map || '?') || { map: g.map || '?', games: 0, won: 0, decided: 0, kills: 0, deaths: 0 };
    m.games++; if (g.won != null) { m.decided++; if (g.won) m.won++; } m.kills += g.kills || 0; m.deaths += g.deaths || 0; a.maps.set(m.map, m);
    by.set(g.agent, a);
  });
  return Array.from(by.values()).sort((x, y) => y.games - x.games);
}
PAGES.agents = async function (el) {
  const parts = location.hash.split('/'); const sub = parts[2] || 'mine'; const agentName = sub === 'a' ? decodeURIComponent(parts[3] || '') : '';
  const [{ data: games }, { data: pool }, team] = await Promise.all([
    sb.from('riot_matches').select('started_at,queue,agent,map,won,kills,deaths,score,rounds,first_kills,first_deaths').eq('user_id', S.me.id).order('started_at', { ascending: false }).limit(300),
    sb.from('agent_pool').select('*').then(x => x, () => ({ data: [] })),
    teamPlayers()
  ]);
  const stats = agentStats(games || []), poolRows = pool || [];
  const myPool = new Map(poolRows.filter(x => x.user_id === S.me.id).map(x => [x.agent, x.level]));
  const tab = (k, l) => '<a href="#/agents/' + k + '" class="' + (sub === k ? 'active' : '') + '">' + esc(l) + '</a>';
  const levelSel = a => '<select data-pool="' + esc(a) + '"><option value="">Not in my pool</option>' + Object.keys(POOL_LEVEL).map(k => '<option value="' + k + '"' + (myPool.get(a) === k ? ' selected' : '') + '>' + POOL_LEVEL[k][0] + '</option>').join('') + '</select>';
  let body = '';
  if (sub === 'a' && agentName) {
    const s = stats.find(x => x.agent === agentName), role = AGENT_ROLE[agentName] || 'Flex';
    const prog = await db.list('skill_progress', { eq: { user_id: S.me.id }, limit: 2000 }).catch(() => []);
    const lineups = can('playbook') ? (await db.list('lineups', { limit: 1000 }).catch(() => [])).filter(l => String(l.agent || '').toLowerCase() === agentName.toLowerCase()) : [];
    const mineL = lineups.length ? await sb.from('lineup_learned').select('lineup_id').eq('user_id', S.me.id).then(x => x.data || [], () => []) : [];
    const learned = lineups.filter(l => mineL.some(x => x.lineup_id === l.id)).length;
    const items = (AGENT_TIPS[agentName] || []).map(t => ['Agent:' + agentName + ':' + t[0], t[1], t[2]]).concat((PATHS[role] || []).map(t => [role + ':' + t[0], t[1], t[2]]));
    body = '<div class="row spread" style="flex-wrap:wrap;gap:10px;margin-bottom:12px"><div><h2 style="margin:0">' + esc(agentName) + ' ' + rolePill(role) + '</h2></div><div class="row" style="gap:8px"><span class="small muted">My pool:</span>' + levelSel(agentName) + '</div></div>' +
      (s ? '<div class="kpis">' + kpi(s.games, 'Games') + kpi(s.decided ? pct(s.won / s.decided) : '–', 'Win %') + kpi(num(s.deaths ? s.kills / s.deaths : s.kills, 2), 'K/D') + kpi(s.rounds ? Math.round(s.score / s.rounds) : '–', 'ACS') + kpi(s.rounds ? (s.fk / s.rounds).toFixed(2) + ' / ' + (s.fd / s.rounds).toFixed(2) : '–', 'First kills / deaths per round') + '</div>' +
        panel('By map', '', '<div class="tablewrap"><table><thead><tr><th>Map</th><th class="num">Games</th><th class="num">Win %</th><th class="num">K/D</th></tr></thead><tbody>' + Array.from(s.maps.values()).sort((a, b) => b.games - a.games).map(m => '<tr><td><b>' + esc(m.map) + '</b></td><td class="num">' + m.games + '</td><td class="num">' + (m.decided ? pct(m.won / m.decided) : '–') + '</td><td class="num">' + num(m.deaths ? m.kills / m.deaths : m.kills, 2) + '</td></tr>').join('') + '</tbody></table></div>')
        : '<p class="muted small">No 5v5 games on ' + esc(agentName) + ' in your recent Riot games yet.</p>') +
      panel('Fundamentals', '<a class="small" href="#/paths">All skills →</a>', '<p class="small muted" style="margin-top:0">' + esc(agentName) + ' habits first, then the ' + esc(role) + ' skills. Mark what you\'re practising; your coach verifies it after seeing it in a scrim.</p>' +
        items.map(([k, t, d]) => { const x = prog.find(y => y.skill === k) || {}; const state = x.verified ? 'verified' : x.status === 'I can do it' ? 'can' : x.status ? 'practising' : 'todo';
          return '<div class="skill ' + state + '"><div class="sk-ic">' + (state === 'verified' ? '★' : state === 'can' ? '✓' : state === 'practising' ? '…' : '') + '</div><div class="grow"><b>' + esc(t) + '</b><div class="small muted">' + esc(d) + '</div></div>' +
            '<div class="row" style="gap:6px">' + (x.verified ? '<span class="pill green">★ Coach verified</span>' : '<select class="agsk" data-k="' + esc(k) + '"><option value="">Not started</option><option' + (x.status === 'Practising' ? ' selected' : '') + '>Practising</option><option' + (x.status === 'I can do it' ? ' selected' : '') + '>I can do it</option></select>') + '</div></div>'; }).join('')) +
      (can('playbook') ? panel('Lineups', '<a class="small" href="#/lineups">Lineup library →</a>', lineups.length ? '<p style="margin:0">' + lineups.length + ' lineup' + (lineups.length === 1 ? '' : 's') + ' for ' + esc(agentName) + ' in the library' + (learned ? ', ' + learned + ' learned' : '') + '.</p>' : '<p class="small muted" style="margin:0">No ' + esc(agentName) + ' lineups in the library yet.</p>') : '');
  } else if (sub === 'pool') {
    const people = team.players.filter(p => p.user_id);
    const agents = AGENTS.filter(a => poolRows.some(x => x.agent === a));
    body = '<p class="small muted">Who can play what. Each player sets their own pool on the Mine tab. Use it to build comps and plan subs.</p>' + (agents.length && people.length ?
      '<div class="tablewrap"><table><thead><tr><th>Agent</th>' + people.map(p => '<th>' + esc(p.name) + '</th>').join('') + '</tr></thead><tbody>' +
      ['Duelist', 'Initiator', 'Controller', 'Sentinel'].flatMap(role => agents.filter(a => AGENT_ROLE[a] === role).map(a => '<tr><td><b>' + esc(a) + '</b> <span class="small muted">' + role + '</span></td>' +
        people.map(p => { const x = poolRows.find(y => y.user_id === p.user_id && y.agent === a); return '<td>' + (x ? '<span class="pill ' + POOL_LEVEL[x.level][1] + '">' + POOL_LEVEL[x.level][0] + '</span>' : '') + '</td>'; }).join('') + '</tr>')).join('') +
      '</tbody></table></div>' + (() => { const thin = ['Duelist', 'Initiator', 'Controller', 'Sentinel'].filter(role => !poolRows.some(x => x.level === 'main' && AGENT_ROLE[x.agent] === role)); return thin.length ? '<p class="small"><span class="pill yellow">Gap</span> Nobody mains a ' + thin.join(', ') + ' yet.</p>' : ''; })()
      : empty('No agent pools yet. Each player adds theirs on the Mine tab.'));
  } else {
    const played = new Set(stats.map(s => s.agent));
    body = '<p class="small muted">From your 5v5 Riot games. Set each agent as Main, Playable or Learning so the team can build comps around you. Click an agent for its fundamentals and map stats.</p>' +
      (stats.length ? '<div class="tablewrap"><table><thead><tr><th>Agent</th><th class="num">Games</th><th class="num">Win %</th><th class="num">K/D</th><th class="num">ACS</th><th class="num">FK / FD per round</th><th>My pool</th></tr></thead><tbody>' +
        stats.map(s => '<tr><td><a href="#/agents/a/' + encodeURIComponent(s.agent) + '"><b>' + esc(s.agent) + '</b></a> ' + rolePill(AGENT_ROLE[s.agent] || '') + '</td><td class="num">' + s.games + '</td><td class="num">' + (s.decided ? pct(s.won / s.decided) : '–') + '</td><td class="num">' + num(s.deaths ? s.kills / s.deaths : s.kills, 2) + '</td><td class="num">' + (s.rounds ? Math.round(s.score / s.rounds) : '–') + '</td><td class="num">' + (s.rounds ? (s.fk / s.rounds).toFixed(2) + ' / ' + (s.fd / s.rounds).toFixed(2) : '–') + '</td><td>' + levelSel(s.agent) + '</td></tr>').join('') + '</tbody></table></div>'
        : empty('No Riot games yet. Link your Riot ID on the Account page.', '<a class="btn small" href="#/account">Link Riot account</a>')) +
      panel('Other agents', '', '<div class="row" style="gap:6px;flex-wrap:wrap">' + AGENTS.filter(a => !played.has(a)).map(a => '<a class="pill" href="#/agents/a/' + encodeURIComponent(a) + '">' + esc(a) + (myPool.has(a) ? ' · ' + POOL_LEVEL[myPool.get(a)][0] : '') + '</a>').join('') + '</div>');
  }
  el.innerHTML = '<div class="page-h"><div><h1>Agents</h1><p class="muted">Get better on your agents: your stats on each one, the habits that matter, and the team\'s agent pool.</p></div></div>' +
    '<div class="tabs">' + tab('mine', 'Mine') + tab('pool', 'Team agent pool') + (agentName ? '<a class="active" href="#/agents/a/' + encodeURIComponent(agentName) + '">' + esc(agentName) + '</a>' : '') + '</div>' + body;
  $$('[data-pool]', el).forEach(s => s.onchange = async () => {
    const a = s.dataset.pool;
    const res = s.value ? await sb.from('agent_pool').upsert([{ user_id: S.me.id, agent: a, level: s.value }], { onConflict: 'user_id,agent' }) : await sb.from('agent_pool').delete().eq('user_id', S.me.id).eq('agent', a);
    toast(res.error ? 'Couldn\'t save: ' + res.error.message : 'Saved');
  });
  $$('.agsk', el).forEach(s => s.onchange = async () => {
    const k = s.dataset.k, prog = await db.list('skill_progress', { eq: { user_id: S.me.id, skill: k } }).catch(() => []), x = prog[0];
    const res = !s.value ? (x ? await sb.from('skill_progress').delete().eq('id', x.id) : { error: null })
      : x ? await sb.from('skill_progress').update({ status: s.value }).eq('id', x.id) : await sb.from('skill_progress').insert([{ user_id: S.me.id, skill: k, status: s.value }]);
    toast(res.error ? res.error.message : 'Saved'); if (!res.error) render();
  });
};

// Agent habits a player marked on the Agents page, shown on Training path so the coach can verify them too.
const _pathsAgents = PAGES.paths;
PAGES.paths = async function (el) {
  await _pathsAgents(el);
  if (S.route !== 'paths' || !el.isConnected) return;
  const sub = location.hash.split('/')[2] || (isStaff() && !S.me.ign ? 'team' : 'me');
  if (sub === 'team') return;
  const uid = sub === 'me' ? S.me.id : sub;
  const rows = (await db.list('skill_progress', { eq: { user_id: uid }, limit: 2000 }).catch(() => [])).filter(x => String(x.skill).startsWith('Agent:'));
  if (!rows.length) return;
  const label = k => { const [, a, key] = String(k).split(':'); const t = (AGENT_TIPS[a] || []).find(x => x[0] === key); return [a, t ? t[1] : key, t ? t[2] : '']; };
  const box = document.createElement('section'); box.className = 'card panel';
  box.innerHTML = '<div class="card-h"><h2>Agent habits</h2><a class="small" href="#/agents">Agents →</a></div>' + rows.map(x => { const [a, t, d] = label(x.skill);
    const state = x.verified ? 'verified' : x.status === 'I can do it' ? 'can' : 'practising';
    return '<div class="skill ' + state + '"><div class="sk-ic">' + (state === 'verified' ? '★' : state === 'can' ? '✓' : '…') + '</div><div class="grow"><b>' + esc(a) + ': ' + esc(t) + '</b><div class="small muted">' + esc(d) + ' · ' + esc(x.status) + '</div></div>' +
      (isStaff() ? '<button class="btn small ' + (x.verified ? '' : 'ghost') + '" data-agver="' + x.id + '">' + (x.verified ? '★ Verified' : 'Verify (seen in scrim)') + '</button>' : x.verified ? '<span class="pill green">★ Coach verified</span>' : '') + '</div>'; }).join('');
  el.appendChild(box);
  $$('[data-agver]', box).forEach(b => b.onclick = async () => { const x = rows.find(y => y.id === Number(b.dataset.agver)); const { error } = await sb.from('skill_progress').update({ verified: !x.verified, verified_by: S.me.id }).eq('id', x.id); toast(error ? error.message : 'Saved'); render(); });
};

// =============================================================== MATCH REPLAYS (.vrf → 2D round viewer + deep stats)
// A VALORANT replay file (.vrf) can only be played inside the game. Its name and header carry the match ID, so the app reads
// that ID, the riot-sync function pulls the match from Riot and stores every kill with all ten positions and view directions,
// plants, defuses, damage, economy and ability casts. The file itself is never uploaded.
const RP_TRADE_MS = 3000;
const RP_AWAY = 70 * Math.PI / 180; // a victim facing more than 70° away from their killer wasn't checking that angle
const MATCH_ID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
async function vrfMatchId(file) {
  const fromName = String(file.name || '').match(MATCH_ID_RE);
  if (fromName) return fromName[0].toLowerCase(); // replays are saved as <match id>.vrf
  const buf = new Uint8Array(await file.slice(0, 8192).arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i++) if (buf[i]) s += String.fromCharCode(buf[i]); // the ID is stored as UTF-16 text
  const m = s.match(MATCH_ID_RE);
  return m ? m[0].toLowerCase() : null;
}
const fmtMs = ms => { const s = Math.max(0, Math.round((ms || 0) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const angDiff = (a, b) => { let d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };
const median = a => { if (!a.length) return Infinity; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
function rpRegionFn(cal) {
  const cs = ((cal && cal.callouts) || []).filter(c => c.location);
  if (!cs.length) return () => null;
  return (x, y) => {
    if (x == null || y == null) return null;
    let best = null, bd = Infinity;
    cs.forEach(c => { const d = (c.location.x - x) ** 2 + (c.location.y - y) ** 2; if (d < bd) { bd = d; best = c; } });
    const sup = best.superRegionName || '', reg = best.regionName || '';
    return /side$/i.test(sup) ? (/attacker/i.test(sup) ? 'Attacker ' : 'Defender ') + reg : (sup === reg ? sup : sup + ' ' + reg).trim();
  };
}
const BUY = v => v < 5000 ? 'Eco' : v < 18000 ? 'Half buy' : 'Full buy';
// Everything the stats tabs and the viewer need, worked out once per replay.
function rpAnalyze(D, ourIn, cal) {
  const P = new Map((D.players || []).map(p => [p.id, p]));
  const teams = Array.from(new Set((D.players || []).map(p => p.t))).sort();
  const our = teams.find(t => ourIn && t.toLowerCase() === String(ourIn).toLowerCase()) || null;
  const other = t => teams.find(x => x !== t) || t;
  const tOf = id => (P.get(id) || {}).t;
  const rounds = D.rounds || [];
  const R = rounds.length;
  const KR = rounds.map(() => []);
  (D.kills || []).forEach(k => { if (KR[k.r]) KR[k.r].push(k); });
  KR.forEach(l => l.sort((a, b) => a.t - b.t));
  // which team attacked first: whoever planted, counted by half
  const firstHalf = i => i < 12 || (i >= 24 && (i - 24) % 2 === 0);
  const votes = {};
  rounds.forEach((r, i) => { const t = r.pl && r.pl.by && tOf(r.pl.by); if (!t) return; const s = firstHalf(i) ? t : other(t); votes[s] = (votes[s] || 0) + 1; });
  const atkStart = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0] || teams.find(t => /red/i.test(t)) || teams[0];
  const atkIn = i => firstHalf(i) ? atkStart : other(atkStart);
  // facing: find how view_radians maps onto the map by checking which reading points killers at their victims
  const posIn = (k, id) => { const e = (k.pl || []).find(p => p[0] === id); return e ? e : null; };
  const conv = [r => r, r => -r, r => r + Math.PI / 2, r => -r + Math.PI / 2, r => r - Math.PI / 2, r => -r - Math.PI / 2, r => Math.PI - r, r => r + Math.PI];
  const samples = [];
  (D.kills || []).forEach(k => { const a = posIn(k, k.k), v = k.vl || (posIn(k, k.v) || []).slice(1, 3); if (a && v && v.length === 2 && a[3] != null) samples.push([a[3], Math.atan2(v[1] - a[2], v[0] - a[1])]); });
  let face = null, faceErr = null;
  if (samples.length >= 5) { const errs = conv.map(f => median(samples.map(([r, w]) => angDiff(f(r), w)))); const bi = errs.indexOf(Math.min(...errs)); if (errs[bi] < 0.6) { face = conv[bi]; faceErr = errs[bi]; } }
  const region = rpRegionFn(cal);
  // per player
  const st = new Map();
  (D.players || []).forEach(p => st.set(p.id, { p, k: 0, d: 0, a: 0, fk: 0, fd: 0, tr: 0, trd: 0, mk: [0, 0, 0, 0, 0, 0], clw: 0, cla: 0, kast: 0, hs: 0, bs: 0, ls: 0, dmg: 0, s: 0, pl: 0, df: 0, ab: [0, 0, 0, 0], away: 0, awayK: 0, faced: 0 }));
  const S = id => st.get(id) || { k: 0, d: 0, a: 0, fk: 0, fd: 0, tr: 0, trd: 0, mk: [0, 0, 0, 0, 0, 0], clw: 0, cla: 0, kast: 0, hs: 0, bs: 0, ls: 0, dmg: 0, s: 0, pl: 0, df: 0, ab: [0, 0, 0, 0], away: 0, awayK: 0, faced: 0 };
  const duels = [];
  const info = rounds.map((r, i) => {
    const ks = KR[i];
    const atk = atkIn(i);
    const alive = {}; teams.forEach(t => alive[t] = new Set((D.players || []).filter(p => p.t === t).map(p => p.id)));
    const kills = {}, assists = {}, traded = {}, survived = new Set((D.players || []).map(p => p.id));
    let clutch = null; const teamFirst = {};
    ks.forEach((k, j) => {
      const kt = tOf(k.k), vt = tOf(k.v);
      const teamKill = kt && kt === vt;
      // trades: k.k avenged a teammate that k.v killed in the last 3 s
      k._trade = !teamKill && ks.slice(0, j).some(x => x.k === k.v && tOf(x.v) === kt && k.t - x.t <= RP_TRADE_MS);
      if (k._trade) ks.slice(0, j).forEach(x => { if (x.k === k.v && tOf(x.v) === kt && k.t - x.t <= RP_TRADE_MS) { traded[x.v] = true; if (x._du) x._du.vTraded = true; } });
      const tfd = vt && !teamFirst[vt]; if (vt && !teamFirst[vt]) teamFirst[vt] = k.v;
      k._fb = j === 0;
      if (!teamKill) { kills[k.k] = (kills[k.k] || 0) + 1; S(k.k).k++; if (k._trade) S(k.k).tr++; }
      S(k.v).d++;
      (k.as || []).forEach(a => { assists[a] = 1; S(a).a++; });
      if (j === 0) { S(k.k).fk++; S(k.v).fd++; }
      survived.delete(k.v);
      if (alive[vt]) alive[vt].delete(k.v);
      if (!clutch && vt && alive[vt] && alive[vt].size === 1 && alive[other(vt)] && alive[other(vt)].size >= 1) {
        const who = Array.from(alive[vt])[0]; clutch = { id: who, team: vt, vs: alive[other(vt)].size, t: k.t };
      }
      // the duel, seen from both sides
      const kp = posIn(k, k.k);
      let vp = k.vl ? [k.v, k.vl[0], k.vl[1], (posIn(k, k.v) || [])[3]] : posIn(k, k.v);
      // Riot doesn't send the victim's view at the moment of death: use their last known one from the previous 2.5 s
      if (vp && vp[3] == null) { for (let q = j - 1; q >= 0; q--) { if (k.t - ks[q].t > 2500) break; const e = posIn(ks[q], k.v); if (e && e[3] != null) { vp = [vp[0], vp[1], vp[2], e[3]]; break; } } }
      let vAway = null;
      if (face && kp && vp && vp[3] != null) vAway = angDiff(face(vp[3]), Math.atan2(kp[2] - vp[2], kp[1] - vp[1])) > RP_AWAY;
      if (vAway != null && !teamKill) { S(k.v).faced++; if (vAway) { S(k.v).away++; S(k.k).awayK++; } }
      if (!teamKill) duels.push(k._du = { r: i, t: k.t, k: k.k, v: k.v, kt, vt, katk: kt === atk, fb: j === 0, trade: k._trade, w: k.w, tfd, vTraded: false,
        kp: kp ? [kp[1], kp[2]] : null, vp: vp ? [vp[1], vp[2]] : null, dist: kp && vp ? Math.hypot(kp[1] - vp[1], kp[2] - vp[2]) : null,
        kreg: kp ? region(kp[1], kp[2]) : null, vreg: vp ? region(vp[1], vp[2]) : null, vAway,
        kf: face && kp && kp[3] != null ? face(kp[3]) : null, vf: face && vp && vp[3] != null ? face(vp[3]) : null });
    });
    Object.keys(traded).forEach(id => S(id).trd++);
    Object.entries(kills).forEach(([id, n]) => { S(id).mk[Math.min(5, n)]++; });
    (D.players || []).forEach(p => { if (kills[p.id] || assists[p.id] || survived.has(p.id) || traded[p.id]) S(p.id).kast++; });
    if (clutch) { S(clutch.id).cla++; clutch.won = r.w === clutch.team; if (clutch.won) S(clutch.id).clw++; }
    const buy = {}; teams.forEach(t => buy[t] = 0);
    (r.ps || []).forEach(ps => { const x = S(ps.id); x.hs += ps.hs || 0; x.bs += ps.bs || 0; x.ls += ps.ls || 0; x.s += ps.s || 0;
      (ps.dmg || []).forEach(d => { if (tOf(d[0]) !== tOf(ps.id)) x.dmg += d[1] || 0; });
      (ps.ab || []).forEach((n, ix) => { x.ab[ix] += n || 0; });
      const t = tOf(ps.id); if (t) buy[t] += ps.lv || 0; });
    if (r.pl && r.pl.by) S(r.pl.by).pl++;
    if (r.df && r.df.by) S(r.df.by).df++;
    const fb = ks.find(k => tOf(k.k) !== tOf(k.v)) || null;
    return { i, atk, w: r.w, end: r.e, fb, fbTeam: fb ? tOf(fb.k) : null, plant: r.pl, defuse: r.df, clutch, buy,
      buyType: Object.fromEntries(teams.map(t => [t, i === 0 || i === 12 ? 'Pistol' : BUY(buy[t])])),
      kills: Object.fromEntries(teams.map(t => [t, ks.filter(k => tOf(k.k) === t && tOf(k.v) !== t).length])),
      top: Object.entries(kills).sort((a, b) => b[1] - a[1])[0] || null };
  });
  // shot and score totals fall back to whole-match numbers when per-round stats are missing
  st.forEach(x => { if (!x.ab.some(Boolean) && Array.isArray(x.p.ab)) x.ab = x.p.ab.slice(); if (!x.hs && !x.bs && !x.ls) { x.hs = x.p.hs || 0; x.bs = x.p.bs || 0; x.ls = x.p.ls || 0; } if (!x.s) x.s = x.p.s || 0; if (!x.dmg) x.dmg = x.p.dd || 0; });
  return { D, P, teams, our, them: our ? other(our) : null, other, tOf, R, KR, info, st, duels, atkIn, face, faceErr, region, hasRegions: !!(cal && cal.callouts && cal.callouts.length) };
}
const rpName = (A, id) => { const p = A.P.get(id); return p ? p.n : '?'; };
const rpAgentImg = (p, sz) => p && p.ai ? '<img class="rp-ag" src="https://media.valorant-api.com/agents/' + esc(p.ai) + '/displayicon.png" alt="" width="' + (sz || 22) + '" height="' + (sz || 22) + '" loading="lazy" onerror="this.style.visibility=\'hidden\'">' : '';
const rpTeamLabel = (A, t) => A.our ? (t === A.our ? 'Us' : 'Them') : t;
const rpTeamCls = (A, t) => A.our ? (t === A.our ? 'us' : 'them') : (/red/i.test(t) ? 'them' : 'blue');
// coach-style takeaways from the numbers
function rpInsights(A) {
  const out = [];
  const T = A.our || A.teams[0];
  const mine = Array.from(A.st.values()).filter(x => x.p.t === T);
  const byReg = (id, won) => { const c = {}; A.duels.forEach(d => { const me = won ? d.k : d.v; if (me !== id || !d.fb) return; const reg = won ? d.kreg : d.vreg; if (reg) c[reg] = (c[reg] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]; };
  const untr = [], away = [];
  mine.forEach(x => {
    const n = esc(x.p.n);
    if (x.fd >= 3 && x.fd > x.fk) { const w = byReg(x.p.id, false); out.push(['bad', n + ' died first in ' + x.fd + ' rounds and got ' + x.fk + ' first kills.' + (w && w[1] >= 2 ? ' ' + w[1] + ' of those first deaths were at ' + esc(w[0]) + '.' : '')]); }
    else if (x.fk >= 3 && x.fk > x.fd) { const w = byReg(x.p.id, true); out.push(['good', n + ' won the opening duel ' + x.fk + '–' + x.fd + '.' + (w && w[1] >= 2 ? ' Most from ' + esc(w[0]) + ' (' + w[1] + ').' : '')]); }
    const un = x.d - x.trd;
    if (x.d >= 6 && un / x.d >= 0.75) untr.push([un / x.d, 'bad', n + ': ' + un + ' of ' + x.d + ' deaths weren\'t traded.']);
    if (x.away >= 3 && x.faced && x.away / x.faced >= 0.3) away.push([x.away / x.faced, 'bad', n + ' was facing away from their killer in ' + x.away + ' of ' + x.faced + ' deaths: killed from an angle they weren\'t checking.']);
    if (x.cla >= 2 || x.clw >= 1) out.push([x.clw ? 'good' : 'note', n + ' won ' + x.clw + ' of ' + x.cla + ' clutch' + (x.cla === 1 ? '' : 'es') + '.']);
    if (x.mk[4] + x.mk[5] > 0) out.push(['good', n + ' had ' + (x.mk[5] ? x.mk[5] + ' ace' + (x.mk[5] > 1 ? 's' : '') : '') + (x.mk[5] && x.mk[4] ? ' and ' : '') + (x.mk[4] ? x.mk[4] + ' four-kill round' + (x.mk[4] > 1 ? 's' : '') : '') + '.']);
  });
  // only the two clearest cases of each, so the list stays readable
  [untr, away].forEach(l => l.sort((p, q) => q[0] - p[0]).slice(0, 2).forEach(x => out.push([x[1], x[2]])));
  // angles: where each of our players wins and loses fights
  if (A.hasRegions) mine.forEach(x => {
    const c = {}; A.duels.forEach(d => { const won = d.k === x.p.id, lost = d.v === x.p.id; if (!won && !lost) return; const reg = won ? d.kreg : d.vreg; if (!reg) return; const o = c[reg] = c[reg] || { w: 0, l: 0 }; won ? o.w++ : o.l++; });
    const list = Object.entries(c).filter(([, o]) => o.w + o.l >= 3);
    const worst = list.filter(([, o]) => o.w / (o.w + o.l) <= 0.34).sort((a, b) => b[1].l - a[1].l)[0];
    const best = list.filter(([, o]) => o.w / (o.w + o.l) >= 0.67).sort((a, b) => b[1].w - a[1].w)[0];
    if (worst) out.push(['bad', esc(x.p.n) + ' is ' + worst[1].w + '–' + worst[1].l + ' in duels at ' + esc(worst[0]) + '.']);
    if (best) out.push(['good', esc(x.p.n) + ' is ' + best[1].w + '–' + best[1].l + ' in duels at ' + esc(best[0]) + '.']);
  });
  const fbW = A.info.filter(r => r.fbTeam === T), fbL = A.info.filter(r => r.fbTeam && r.fbTeam !== T);
  if (fbW.length + fbL.length) out.push([fbW.length >= fbL.length ? 'good' : 'bad', 'Opening duels ' + fbW.length + '–' + fbL.length + '. After our first blood we won ' + fbW.filter(r => r.w === T).length + ' of ' + fbW.length + '; after theirs we won ' + fbL.filter(r => r.w === T).length + ' of ' + fbL.length + '.']);
  const pp = A.info.filter(r => r.plant && r.plant.by && A.tOf(r.plant.by) === T), rt = A.info.filter(r => r.plant && r.plant.by && A.tOf(r.plant.by) !== T);
  if (pp.length) out.push([pp.filter(r => r.w === T).length / pp.length >= 0.6 ? 'good' : 'bad', 'Post-plants: won ' + pp.filter(r => r.w === T).length + ' of ' + pp.length + ' rounds after planting.']);
  if (rt.length) out.push(['note', 'Retakes: won ' + rt.filter(r => r.w === T).length + ' of ' + rt.length + ' rounds where they planted.']);
  const lostBuy = A.info.filter(r => r.i !== 0 && r.i !== 12 && r.w && r.w !== T && r.buy[T] - r.buy[A.other(T)] >= 6000);
  if (lostBuy.length) out.push(['bad', 'Lost ' + lostBuy.length + ' round' + (lostBuy.length > 1 ? 's' : '') + ' with the better buy (' + lostBuy.map(r => 'R' + (r.i + 1)).join(', ') + ').']);
  const tradedPct = mine.reduce((s, x) => s + x.trd, 0) / Math.max(1, mine.reduce((s, x) => s + x.d, 0));
  out.push([tradedPct >= 0.3 ? 'good' : 'bad', Math.round(tradedPct * 100) + '% of ' + (A.our ? 'our' : esc(T) + '\'s') + ' deaths were traded within 3 seconds.']);
  const order = { bad: 0, note: 1, good: 2 };
  return out.sort((a, b) => order[a[0]] - order[b[0]]);
}
// ---- the page
const RV = { tab: 'replay', round: 0, t: 0, playing: false, speed: 2, names: true, vis: 'cone', calls: true, focus: '', dPlayer: '', dSide: '', dFb: false, dLines: true, dFace: true };
PAGES.replays = async function (el) {
  const seg = location.hash.split('/')[2] || '';
  if (seg === 'issues') return replayIssues(el);
  if (seg === 'scout') return replayScouting(el);
  const id = Number(seg.replace(/\D/g, ''));
  if (id) return replayView(el, id);
  let { data: rows, error } = await sb.from('replays').select('id,match_id,map,queue,started_at,score,our_team,uploaded_by,title,created_at,opponent,kind,source').order('started_at', { ascending: false }).limit(80);
  if (error && /opponent|kind|source/.test(error.message || '')) ({ data: rows, error } = await sb.from('replays').select('id,match_id,map,queue,started_at,score,our_team,uploaded_by,title,created_at').order('started_at', { ascending: false }).limit(80));
  if (error && /replays/.test(error.message || '')) { el.innerHTML = '<div class="page-h"><div><h1>Match replays</h1></div></div>' + empty('Match replays need a database update. Ask your team owner to apply it.'); return; }
  const list = (rows || []).filter(r => r.kind !== 'scout');
  el.innerHTML = '<div class="page-h"><div><h1>Match replays</h1><p class="muted">Scrims and Premier games with 3 or more of the team are added here on their own after each Riot sync. For anything else, drop in the VALORANT replay file.</p></div></div>' + rpNav('list') +
    '<label class="card rp-drop" id="rpdrop"><input type="file" id="rpfile" accept=".vrf" multiple hidden>' +
      '<b>Drop .vrf replay files here, or click to choose</b>' +
      '<span class="small muted">In VALORANT, open Career, pick the match and download its replay. The file is saved in <code>%localappdata%\\VALORANT\\Saved\\Demos</code> <button type="button" class="btn small ghost" id="rpcopy">Copy folder path</button></span>' +
      '<span class="small muted">Only the match ID is read from the file. The file itself isn\'t uploaded, and anyone on the team can add replays.</span>' +
      '<span class="small" id="rpstatus"></span></label>' +
    (list.length ? '<div class="card"><div class="tablewrap"><table class="rp-list"><thead><tr><th>Map</th><th>Opponent</th><th>Result</th><th>When</th><th>Mode</th><th>Added</th><th></th></tr></thead><tbody>' +
      list.map(r => { const sc = String(r.score || '').split('-').map(Number); const res = r.our_team && sc.length === 2 ? (sc[0] > sc[1] ? 'green' : sc[0] < sc[1] ? 'red' : '') : '';
        return '<tr data-rp="' + r.id + '"><td><a href="#/replays/' + r.id + '"><b>' + esc(r.title || r.map || 'Match') + '</b></a>' + (r.title && r.map ? ' <span class="small muted">' + esc(r.map) + '</span>' : '') + '</td><td class="small">' + esc(r.opponent || '') + '</td>' +
          '<td><span class="pill ' + res + '">' + esc(r.score || '–') + '</span>' + (r.our_team ? '' : ' <span class="small muted">pick your side</span>') + '</td><td class="small">' + esc(r.started_at ? fmtWhen(r.started_at) : '') + '</td><td class="small muted">' + esc(r.queue || '') + '</td><td class="small muted">' + (r.source === 'auto' ? 'Auto (Riot sync)' : 'Uploaded') + '</td>' +
          '<td class="num">' + (r.uploaded_by === S.me.id || isStaff() ? '<button class="btn small ghost danger-t" data-rpdel="' + r.id + '">Delete</button>' : '') + '</td></tr>'; }).join('') +
      '</tbody></table></div></div>' : empty('No replays yet. Add your first one above.'));
  const status = $('#rpstatus', el);
  const handle = async files => {
    let last = null;
    for (const f of Array.from(files || [])) {
      status.textContent = 'Reading ' + f.name + '…';
      const mid = await vrfMatchId(f);
      if (!mid) { status.textContent = f.name + ' isn\'t a VALORANT replay (no match ID inside).'; continue; }
      status.textContent = 'Pulling the match from Riot… (about 10 seconds)';
      try { const r = await riotCall({ action: 'replay', match_id: mid }); last = r.id; status.textContent = 'Added ' + (r.map || 'match') + ' ' + (r.score || ''); }
      catch (err) { status.textContent = f.name + ': ' + err.message; }
    }
    if (last) location.hash = '#/replays/' + last;
  };
  $('#rpfile', el).onchange = e => handle(e.target.files);
  const drop = $('#rpdrop', el);
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('on'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('on'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('on'); handle(e.dataTransfer.files); });
  $('#rpcopy', el).onclick = e => { e.preventDefault(); e.stopPropagation(); try { navigator.clipboard.writeText('%localappdata%\\VALORANT\\Saved\\Demos'); toast('Copied. Paste it into File Explorer\'s address bar.'); } catch (err) { toast('Copy failed'); } };
  $$('[data-rpdel]', el).forEach(b => b.onclick = async () => { if (!confirm('Delete this replay and its notes?')) return; const { error: e2 } = await sb.from('replays').delete().eq('id', Number(b.dataset.rpdel)); toast(e2 ? e2.message : 'Deleted'); PAGES.replays(el); });
};
async function replayView(el, id) {
  const { data: row, error } = await sb.from('replays').select('*').eq('id', id).maybeSingle();
  if (error || !row) { el.innerHTML = '<p><a href="#/replays">← All replays</a></p>' + empty('That replay isn\'t here any more.'); return; }
  const cal = (await valMaps())[String(row.map || '').toLowerCase()] || null;
  const D = row.data || {};
  let A = rpAnalyze(D, row.our_team, cal);
  const [{ data: notes }, utilRes, oppRes] = await Promise.all([
    sb.from('replay_notes').select('*').eq('replay_id', id).order('round').order('ms'),
    sb.from('replay_utils').select('*').eq('replay_id', id), sb.from('replays').select('opponent').limit(200)]);
  const ctx = { el, row, cal, D, notes: notes || [], utils: (utilRes && !utilRes.error && utilRes.data) || [], utilsOk: !!(utilRes && !utilRes.error), opps: Array.from(new Set(((oppRes && oppRes.data) || []).map(r => r.opponent).filter(Boolean))).sort() };
  if (RV.id !== id) Object.assign(RV, { id, round: 0, t: 0, playing: false, focus: '', dPlayer: '' });
  { const hp = location.hash.split('/'); const rm = /^r(\d+)$/.exec(hp[3] || ''), tm = /^t(\d+)$/.exec(hp[4] || ''), fm = /^p([\w-]+)$/.exec(hp[5] || '');
    if (rm) { Object.assign(RV, { tab: 'replay', round: Number(rm[1]), t: tm ? Number(tm[1]) : 0, playing: false, focus: fm ? fm[1] : RV.focus }); history.replaceState(null, '', '#/replays/' + id); } }
  const draw = () => {
    A = rpAnalyze(D, row.our_team, cal); ctx.A = A;
    const T = A.our;
    const sc = A.teams.map(t => (D.teams || []).find(x => x.t === t) || { w: A.info.filter(r => r.w === t).length });
    const us = T ? sc[A.teams.indexOf(T)].w : null, them = T ? sc[A.teams.indexOf(A.them)].w : null;
    el.innerHTML = '<p class="small" style="margin:0 0 8px"><a href="#/replays">← All replays</a></p>' +
      '<div class="page-h"><div><h1>' + esc(row.title || D.map || 'Match') + (T ? ' <span class="rp-score ' + (us > them ? 'w' : us < them ? 'l' : '') + '">' + us + '–' + them + '</span>' : ' <span class="rp-score">' + A.teams.map((t, i) => esc(t) + ' ' + sc[i].w).join(' · ') + '</span>') + '</h1>' +
        '<p class="muted">' + esc([D.queue, D.started_at ? fmtWhen(D.started_at) : '', A.R + ' rounds', D.version ? String(D.version).replace(/^release-/, 'Patch ') : ''].filter(Boolean).join(' · ')) + '</p></div>' +
        (row.kind === 'scout' ? '<div class="small"><span class="pill purple">Scouting</span> ' + esc(row.opponent || 'Opponent') + ' played as ' + esc(row.their_team || '?') + '</div></div>' :
        '<div class="rp-headctl"><div class="row" style="gap:8px"><label class="small muted">We were</label><select id="rpside"><option value="">Pick a side</option>' + A.teams.map(t => '<option value="' + esc(t) + '"' + (t === T ? ' selected' : '') + '>' + esc(t) + ' (' + esc((D.players || []).filter(p => p.t === t).map(p => p.n).slice(0, 2).join(', ')) + '…)</option>').join('') + '</select></div>' +
        '<div class="row" style="gap:8px"><label class="small muted" for="rpopp">Against</label><input id="rpopp" list="rpopps" maxlength="80" placeholder="Opponent team" value="' + esc(row.opponent || '') + '"' + (row.uploaded_by === S.me.id || isStaff() ? '' : ' disabled') + '><datalist id="rpopps">' + (ctx.opps || []).map(o => '<option value="' + esc(o) + '">').join('') + '</datalist></div></div></div>') +
      '<nav class="tabs rp-tabs">' + [['replay', '2D replay'], ['players', 'Player stats'], ['duels', 'Duels & angles'], ['rounds', 'Rounds & economy']].map(([k, l]) => '<a href="#" data-rvt="' + k + '"' + (RV.tab === k ? ' class="active"' : '') + '>' + l + '</a>').join('') + '</nav>' +
      '<div id="rvbody"></div>';
    $$('[data-rvt]', el).forEach(a => a.onclick = e => { e.preventDefault(); RV.tab = a.dataset.rvt; RV.playing = false; draw(); });
    if ($('#rpopp', el)) $('#rpopp', el).onchange = async e => { row.opponent = e.target.value.trim() || null; const { error: oe } = await sb.from('replays').update({ opponent: row.opponent }).eq('id', row.id); toast(oe ? oe.message : 'Saved. This replay now counts for scouting ' + (row.opponent || '') + '.'); };
    if ($('#rpside', el)) $('#rpside', el).onchange = async e => { row.our_team = e.target.value || null; if (row.uploaded_by === S.me.id || isStaff()) await sb.from('replays').update({ our_team: row.our_team }).eq('id', row.id); draw(); };
    const body = $('#rvbody', el);
    if (RV.tab === 'players') rpPlayersTab(body, A);
    else if (RV.tab === 'duels') rpDuelsTab(body, A, ctx);
    else if (RV.tab === 'rounds') rpRoundsTab(body, A, () => { RV.tab = 'replay'; draw(); });
    else rpViewerTab(body, A, ctx);
  };
  draw();
}
function rpPlayersTab(box, A) {
  const R = Math.max(1, A.R);
  const row = x => { const p = x.p, sh = x.hs + x.bs + x.ls;
    return '<tr class="' + (A.our && p.t === A.our ? 'rp-us' : '') + '"><td class="rp-pn">' + rpAgentImg(p) + '<div><b>' + esc(p.n) + '</b><div class="small muted">' + esc(p.a) + (p.rank ? ' · ' + esc(p.rank) : '') + '</div></div></td>' +
      '<td class="num">' + Math.round(x.s / R) + '</td><td class="num">' + x.k + '</td><td class="num">' + x.d + '</td><td class="num">' + x.a + '</td>' +
      '<td class="num ' + (x.k - x.d > 0 ? 'pos' : x.k - x.d < 0 ? 'neg' : '') + '">' + (x.k - x.d > 0 ? '+' : '') + (x.k - x.d) + '</td>' +
      '<td class="num">' + Math.round(x.dmg / R) + '</td><td class="num">' + (sh ? Math.round(100 * x.hs / sh) + '%' : '–') + '</td><td class="num">' + Math.round(100 * x.kast / R) + '%</td>' +
      '<td class="num">' + x.fk + '</td><td class="num">' + x.fd + '</td><td class="num ' + (x.fk - x.fd > 0 ? 'pos' : x.fk - x.fd < 0 ? 'neg' : '') + '">' + (x.fk - x.fd > 0 ? '+' : '') + (x.fk - x.fd) + '</td>' +
      '<td class="num">' + x.tr + '</td><td class="num">' + x.trd + '/' + x.d + '</td><td class="num">' + (x.mk[2] + x.mk[3] + x.mk[4] + x.mk[5]) + '</td><td class="num">' + x.clw + '/' + x.cla + '</td>' +
      '<td class="num">' + (x.faced ? x.away + '/' + x.faced : '–') + '</td><td class="num">' + (x.ab.reduce((a, b) => a + b, 0) / R).toFixed(1) + '</td><td class="num">' + x.pl + '/' + x.df + '</td></tr>'; };
  const head = '<thead><tr><th>Player</th><th class="num" title="Average combat score">ACS</th><th class="num">K</th><th class="num">D</th><th class="num">A</th><th class="num">+/–</th><th class="num" title="Average damage per round">ADR</th><th class="num" title="Headshots out of all shots that hit">HS %</th><th class="num" title="Rounds with a kill, assist, survival or traded death">KAST</th>' +
    '<th class="num" title="First kill of the round">FK</th><th class="num" title="First death of the round">FD</th><th class="num">FK–FD</th><th class="num" title="Kills within 3 s of the enemy killing a teammate">Trades</th><th class="num" title="Deaths a teammate traded within 3 s">Traded</th>' +
    '<th class="num" title="Rounds with 2+ kills">Multi</th><th class="num" title="1vX situations won / faced">Clutch</th><th class="num" title="Deaths where they were facing more than 70° away from their killer">Looking away</th><th class="num" title="Abilities used per round">Util/rd</th><th class="num">Plant/Def</th></tr></thead>';
  const order = A.our ? [A.our, A.them] : A.teams;
  const ins = rpInsights(A);
  box.innerHTML = '<div class="card"><h3 style="margin:0 0 8px">What stands out' + (A.our ? '' : ' (pick your side above to see it from your team\'s view)') + '</h3>' +
      '<ul class="rp-ins">' + ins.map(([k, t]) => '<li class="' + k + '"><i class="vk ' + (k === 'note' ? 'note' : k) + '"></i><span>' + t + '</span></li>').join('') + '</ul></div>' +
    order.map(t => '<div class="card"><h3 style="margin:0 0 8px">' + esc(rpTeamLabel(A, t)) + (A.our ? ' <span class="small muted">' + esc(t) + '</span>' : '') + ' <span class="small muted">' + A.info.filter(r => r.w === t).length + ' rounds</span></h3><div class="tablewrap"><table class="rp-stats">' + head + '<tbody>' +
      Array.from(A.st.values()).filter(x => x.p.t === t).sort((a, b) => b.s - a.s).map(row).join('') + '</tbody></table></div></div>').join('') +
    '<p class="small muted">Trades use a 3-second window. "Looking away" compares where the player was last seen facing (up to 2.5 s before dying) with where their killer stood' + (A.face ? '' : ' (not available for this match)') + '.</p>';
}
function rpDuelStats(A, list, meId) {
  const reg = {}, pair = {}, rng = { Close: { w: 0, l: 0 }, Mid: { w: 0, l: 0 }, Long: { w: 0, l: 0 } }, wpn = {};
  list.forEach(d => {
    const won = meId(d.k), myReg = won ? d.kreg : d.vreg, enReg = won ? d.vreg : d.kreg;
    if (myReg) { const o = reg[myReg] = reg[myReg] || { w: 0, l: 0, fw: 0, fl: 0, away: 0 }; won ? o.w++ : o.l++; if (d.fb) won ? o.fw++ : o.fl++; if (!won && d.vAway) o.away++; }
    if (myReg && enReg) { const key = myReg + '|' + enReg; const o = pair[key] = pair[key] || { w: 0, l: 0 }; won ? o.w++ : o.l++; }
    if (d.dist != null) { const b = d.dist < 1000 ? 'Close' : d.dist < 2500 ? 'Mid' : 'Long'; won ? rng[b].w++ : rng[b].l++; }
    if (won && d.w) wpn[d.w] = (wpn[d.w] || 0) + 1;
  });
  return { reg, pair, rng, wpn };
}
const rpWinPill = (w, l) => { const n = w + l; if (!n) return '–'; const p = w / n; return '<span class="pill ' + (n >= 2 ? (p >= 0.6 ? 'green' : p <= 0.4 ? 'red' : '') : '') + '">' + Math.round(100 * p) + '%</span>'; };
function rpDuelsTab(box, A, ctx) {
  const T = A.our;
  const players = Array.from(A.st.values()).sort((a, b) => (a.p.t === T ? 0 : 1) - (b.p.t === T ? 0 : 1) || a.p.n.localeCompare(b.p.n));
  const sel = RV.dPlayer;
  const meId = sel && !/^team:/.test(sel) ? (id => id === sel) : (id => A.tOf(id) === (sel ? sel.slice(5) : (T || A.teams[0])));
  const list = A.duels.filter(d => (meId(d.k) || meId(d.v)) && !(meId(d.k) && meId(d.v)) && (!RV.dFb || d.fb) &&
    (!RV.dSide || (RV.dSide === 'A') === (meId(d.k) ? d.katk : !d.katk)));
  const s = rpDuelStats(A, list, meId);
  const won = list.filter(d => meId(d.k)).length, lost = list.length - won;
  const pts = list.map(d => { const w = meId(d.k), me = w ? d.kp : d.vp, en = w ? d.vp : d.kp;
    return me ? { x: me[0], y: me[1], ox: en && en[0], oy: en && en[1], k: w, fb: d.fb, fa: w ? d.kf : d.vf, t: (w ? rpName(A, d.k) + ' killed ' + rpName(A, d.v) : rpName(A, d.v) + ' died to ' + rpName(A, d.k)) + ' · R' + (d.r + 1) + ' ' + fmtMs(d.t) + (d.w ? ' · ' + d.w : '') + (d.vAway && !w ? ' · looking away' : '') } : null; }).filter(Boolean);
  const regRows = Object.entries(s.reg).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l));
  const pairRows = Object.entries(s.pair).filter(([, o]) => o.w + o.l >= 2).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l)).slice(0, 10);
  const opt = (v, l) => '<option value="' + esc(v) + '"' + (RV.dPlayer === v ? ' selected' : '') + '>' + esc(l) + '</option>';
  box.innerHTML = '<div class="card"><div class="row kmctl"><select id="rdp">' + opt('', T ? 'Our team' : A.teams[0]) + (A.teams.map(t => t === (T || A.teams[0]) ? '' : opt('team:' + t, T ? 'Enemy team' : t)).join('')) +
      players.map(x => opt(x.p.id, x.p.n + ' (' + x.p.a + (T ? (x.p.t === T ? '' : ', enemy') : ', ' + x.p.t) + ')')).join('') + '</select>' +
      '<select id="rds"><option value=""' + (!RV.dSide ? ' selected' : '') + '>Both sides</option><option value="A"' + (RV.dSide === 'A' ? ' selected' : '') + '>Attack</option><option value="D"' + (RV.dSide === 'D' ? ' selected' : '') + '>Defense</option></select>' +
      '<label class="small row" style="gap:4px"><input type="checkbox" id="rdf"' + (RV.dFb ? ' checked' : '') + '> First duels only</label>' +
      '<label class="small row" style="gap:4px"><input type="checkbox" id="rdl"' + (RV.dLines ? ' checked' : '') + '> Lines to the enemy</label>' +
      '<label class="small row" style="gap:4px"><input type="checkbox" id="rdv"' + (RV.dFace ? ' checked' : '') + '> Where they were looking</label></div>' +
    '<div class="kgrid"><div>' + killMapHtml(ctx.cal, pts, { lines: RV.dLines, heat: true, facing: RV.dFace }) + killLegend() + (RV.dFace && A.face ? '<p class="small muted" style="margin:6px 0 0">The wedge on each dot points where that player was looking when the fight happened. For deaths it\'s their last known view, up to 2.5 s before dying.</p>' : '') + '</div><div>' +
      '<div class="mini-kpis" style="grid-template-columns:repeat(2,1fr)">' + kpi(won + '–' + lost, 'Duels won–lost') + kpi(rpWinPill(won, lost), 'Duel win %') +
        kpi(list.filter(d => d.fb && meId(d.k)).length + '–' + list.filter(d => d.fb && !meId(d.k)).length, 'First duels') + kpi(list.filter(d => !meId(d.k) && d.vAway).length, 'Deaths looking away') + '</div>' +
      '<h3 style="margin:14px 0 6px">By range</h3><div class="tablewrap"><table><thead><tr><th>Range</th><th class="num">W–L</th><th class="num">Win %</th></tr></thead><tbody>' +
        [['Close', 'under 10 m'], ['Mid', '10–25 m'], ['Long', 'over 25 m']].map(([k, l]) => '<tr><td>' + k + ' <span class="small muted">' + l + '</span></td><td class="num">' + s.rng[k].w + '–' + s.rng[k].l + '</td><td class="num">' + rpWinPill(s.rng[k].w, s.rng[k].l) + '</td></tr>').join('') + '</tbody></table></div>' +
      (Object.keys(s.wpn).length ? '<p class="small" style="margin:10px 0 0"><span class="muted">Kills with:</span> ' + Object.entries(s.wpn).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([w, n]) => esc(w) + ' ' + n).join(' · ') + '</p>' : '') +
    '</div></div></div>' +
    (A.hasRegions ? '<div class="card"><h3 style="margin:0 0 4px">Winning and losing angles</h3><p class="small muted" style="margin:0 0 8px">Where ' + (sel && !/^team:/.test(sel) ? esc(rpName(A, sel)) : 'the team') + ' stood when each fight was won or lost.</p>' +
      (regRows.length ? '<div class="tablewrap"><table><thead><tr><th>Position</th><th class="num">Duels</th><th class="num">W–L</th><th class="num">Win %</th><th class="num">First duels W–L</th><th class="num" title="Deaths where they were facing away from the killer">Caught looking away</th></tr></thead><tbody>' +
        regRows.map(([r, o]) => '<tr><td><b>' + esc(r) + '</b></td><td class="num">' + (o.w + o.l) + '</td><td class="num">' + o.w + '–' + o.l + '</td><td class="num">' + rpWinPill(o.w, o.l) + '</td><td class="num">' + o.fw + '–' + o.fl + '</td><td class="num">' + (o.away || '') + '</td></tr>').join('') + '</tbody></table></div>' : empty('No fights with positions for this filter.')) +
      (pairRows.length ? '<h3 style="margin:14px 0 6px">Matchups</h3><p class="small muted" style="margin:0 0 8px">Our position against where the enemy was.</p><div class="tablewrap"><table><thead><tr><th>From</th><th>Against enemy at</th><th class="num">W–L</th><th class="num">Win %</th></tr></thead><tbody>' +
        pairRows.map(([k, o]) => { const [a, b] = k.split('|'); return '<tr><td>' + esc(a) + '</td><td>' + esc(b) + '</td><td class="num">' + o.w + '–' + o.l + '</td><td class="num">' + rpWinPill(o.w, o.l) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '') + '</div>'
      : '<p class="small muted">Callout names couldn\'t load, so fights aren\'t grouped by position. The map still shows where each one happened.</p>');
  $('#rdp', box).onchange = e => { RV.dPlayer = e.target.value; rpDuelsTab(box, A, ctx); };
  $('#rds', box).onchange = e => { RV.dSide = e.target.value; rpDuelsTab(box, A, ctx); };
  $('#rdf', box).onchange = e => { RV.dFb = e.target.checked; rpDuelsTab(box, A, ctx); };
  $('#rdl', box).onchange = e => { RV.dLines = e.target.checked; rpDuelsTab(box, A, ctx); };
  $('#rdv', box).onchange = e => { RV.dFace = e.target.checked; rpDuelsTab(box, A, ctx); };
}
function rpRoundsTab(box, A, open) {
  const T = A.our || A.teams[0], O = A.other(T);
  const sideW = s => A.info.filter(r => (r.atk === T) === (s === 'A') && r.w === T).length, sideN = s => A.info.filter(r => (r.atk === T) === (s === 'A')).length;
  const buyRec = (mine, theirs) => { const l = A.info.filter(r => r.buyType[T] === mine && (!theirs || r.buyType[O] === theirs)); return l.filter(r => r.w === T).length + '/' + l.length; };
  const endTxt = e => /defus/i.test(e) ? 'Defused' : /detonat/i.test(e) ? 'Spike exploded' : /time|expire/i.test(e) ? 'Time ran out' : /surrender/i.test(e) ? 'Surrender' : 'Elimination';
  box.innerHTML = '<div class="card"><div class="mini-kpis rp-kpis">' + kpi(sideW('A') + '/' + sideN('A'), 'Attack rounds won') + kpi(sideW('D') + '/' + sideN('D'), 'Defense rounds won') +
      kpi(A.info.filter(r => (r.i === 0 || r.i === 12) && r.w === T).length + '/' + A.info.filter(r => r.i === 0 || r.i === 12).length, 'Pistols won') +
      kpi(buyRec('Full buy'), 'Full buys won') + kpi(buyRec('Full buy', 'Eco'), 'Anti-ecos won') + kpi(buyRec('Eco'), 'Eco rounds won') + kpi(buyRec('Half buy'), 'Half buys won') + '</div>' +
    (A.our ? '' : '<p class="small muted" style="margin:8px 0 0">Shown for ' + esc(T) + '. Pick your side at the top to flip it.</p>') + '</div>' +
    '<div class="card"><div class="tablewrap"><table class="rp-rounds"><thead><tr><th>#</th><th>Side</th><th>Result</th><th>How</th><th>Buy (' + esc(rpTeamLabel(A, T)) + ' / ' + esc(rpTeamLabel(A, O)) + ')</th><th>First blood</th><th>Spike</th><th class="num">Kills</th><th>Notable</th><th></th></tr></thead><tbody>' +
    A.info.map(r => { const won = r.w === T;
      return '<tr><td><b>' + (r.i + 1) + '</b></td><td>' + (r.atk === T ? 'Attack' : 'Defense') + '</td><td><span class="pill ' + (won ? 'green' : 'red') + '">' + (won ? 'Won' : 'Lost') + '</span></td><td class="small">' + esc(endTxt(r.end)) + '</td>' +
        '<td class="small">' + esc(r.buyType[T]) + ' <span class="muted">' + Math.round(r.buy[T] / 100) / 10 + 'k</span> / ' + esc(r.buyType[O]) + ' <span class="muted">' + Math.round(r.buy[O] / 100) / 10 + 'k</span></td>' +
        '<td class="small">' + (r.fb ? '<span class="' + (A.tOf(r.fb.k) === T ? 'pos' : 'neg') + '">' + esc(rpName(A, r.fb.k)) + '</span> → ' + esc(rpName(A, r.fb.v)) + ' <span class="muted">' + fmtMs(r.fb.t) + '</span>' : '–') + '</td>' +
        '<td class="small">' + (r.plant && r.plant.s ? esc(r.plant.s) + ' <span class="muted">' + fmtMs(r.plant.t) + ' by ' + esc(rpName(A, r.plant.by)) + '</span>' + (r.defuse && r.defuse.by ? ' · defused' : '') : '–') + '</td>' +
        '<td class="num">' + r.kills[T] + '–' + r.kills[O] + '</td>' +
        '<td class="small">' + [r.clutch ? esc(rpName(A, r.clutch.id)) + ' 1v' + r.clutch.vs + (r.clutch.won ? ' won' : ' lost') : '', r.top && r.top[1] >= 3 ? esc(rpName(A, r.top[0])) + ' ' + r.top[1] + 'K' : ''].filter(Boolean).join(' · ') + '</td>' +
        '<td><button class="btn small ghost" data-rvopen="' + r.i + '">Watch</button></td></tr>'; }).join('') + '</tbody></table></div></div>';
  $$('[data-rvopen]', box).forEach(b => b.onclick = () => { RV.round = Number(b.dataset.rvopen); RV.t = 0; open(); });
}
// ---- 2D viewer: positions are exact at every kill, plant and defuse, and drawn in a straight line in between
function rpTracks(A, i) {
  const ks = A.KR[i] || [], r = A.D.rounds[i] || {};
  const tr = new Map(), add = (id, t, x, y, rad) => { if (x == null || y == null) return; if (!tr.has(id)) tr.set(id, []); tr.get(id).push([t, x, y, rad]); };
  const deaths = new Map();
  ks.forEach(k => { (k.pl || []).forEach(p => add(p[0], k.t, p[1], p[2], p[3])); if (k.vl) { add(k.v, k.t, k.vl[0], k.vl[1], null); deaths.set(k.v, { t: k.t, x: k.vl[0], y: k.vl[1] }); } else deaths.set(k.v, { t: k.t }); });
  [r.pl, r.df].forEach(e => { if (e) (e.pl || []).forEach(p => add(p[0], e.t, p[1], p[2], p[3])); });
  tr.forEach(l => l.sort((a, b) => a[0] - b[0]));
  const times = ks.map(k => k.t).concat([r.pl && r.pl.t, r.df && r.df.t].filter(x => x != null));
  const start = times.length ? Math.max(0, Math.min(...times) - 5000) : 0;
  const end = (times.length ? Math.max(...times) : 0) + 4000;
  return { tr, deaths, start, end, ks, r };
}
// The recorded view closest in time (Riot only records views at kills, plants and defuses)
function rpKnownView(list, t, maxBefore) {
  let best = null;
  (list || []).forEach(e => { if (e[3] == null) return; if (maxBefore != null && (e[0] > t || t - e[0] > maxBefore)) return; const dt = Math.abs(e[0] - t); if (!best || dt < best.dt) best = { dt, rad: e[3], at: e[0] }; });
  return best;
}
const rpNearestDt = (list, t) => (list || []).reduce((m, e) => Math.min(m, Math.abs(e[0] - t)), Infinity);
function rpPosAt(list, t) {
  if (!list || !list.length) return null;
  if (t <= list[0][0]) return list[0];
  for (let j = 1; j < list.length; j++) {
    const b = list[j]; if (t > b[0]) continue;
    const a = list[j - 1], f = b[0] === a[0] ? 1 : (t - a[0]) / (b[0] - a[0]);
    let rad = a[3] != null ? a[3] : b[3];
    if (a[3] != null && b[3] != null) { let d = b[3] - a[3]; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; rad = a[3] + d * f; }
    return [t, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, rad];
  }
  const last = list[list.length - 1]; let rad = last[3]; for (let j = list.length - 1; rad == null && j >= 0; j--) rad = list[j][3];
  return [t, last[1], last[2], rad];
}
function rpTransform(A, cal) {
  if (cal) return (x, y) => [(y * cal.xMultiplier + cal.xScalarToAdd) * 1000, (x * cal.yMultiplier + cal.yScalarToAdd) * 1000];
  const xs = [], ys = []; (A.D.kills || []).forEach(k => (k.pl || []).forEach(p => { xs.push(p[1]); ys.push(p[2]); }));
  if (!xs.length) return () => [500, 500];
  const mnx = Math.min(...xs), mxx = Math.max(...xs), mny = Math.min(...ys), mxy = Math.max(...ys), span = Math.max(1, mxx - mnx, mxy - mny);
  return (x, y) => [60 + (y - mny) / span * 880, 60 + (x - mnx) / span * 880];
}
function rpViewerTab(box, A, ctx) {
  const T = A.our;
  if (RV.round >= A.R) RV.round = 0;
  const tf = rpTransform(A, ctx.cal);
  const roundsHtml = A.info.map(r => { const won = T ? r.w === T : null;
    return '<button class="rp-rd ' + (won === null ? (/red/i.test(r.w) ? 'red' : 'blue') : won ? 'w' : 'l') + (r.i === RV.round ? ' on' : '') + (r.i === 12 ? ' half' : '') + '" data-rd="' + r.i + '" title="Round ' + (r.i + 1) + (r.plant && r.plant.s ? ' · plant ' + esc(r.plant.s) : '') + '">' + (r.i + 1) + '</button>'; }).join('');
  box.innerHTML = '<div class="card rp-roundbar"><div class="rp-rds">' + roundsHtml + '</div></div>' +
    '<div class="rp-grid"><div class="card rp-mapcard"><div class="rp-map">' + (ctx.cal ? '<img src="' + esc(ctx.cal.displayIcon) + '" alt="" onerror="this.replaceWith(Object.assign(document.createElement(\'div\'),{className:\'kmap-blank\'}));var n=document.getElementById(\'rpnomap\');if(n)n.hidden=false">' : '<div class="kmap-blank"></div>') + '<svg id="rpsvg" viewBox="0 0 1000 1000" preserveAspectRatio="none"></svg><div class="rp-hud" id="rphud"></div></div>' +
      '<div class="rp-ctl"><button class="btn small" id="rpplay">▶ Play</button><input type="range" id="rpscrub" min="0" max="1000" value="0" class="grow"><span class="small rp-clock" id="rpclock">0:00</span></div>' +
      '<div class="rp-ticks" id="rpticks"></div>' +
      '<div class="row rp-opts"><select id="rpspd">' + [1, 2, 4, 8].map(s => '<option value="' + s + '"' + (RV.speed === s ? ' selected' : '') + '>' + s + '× speed</option>').join('') + '</select>' +
        '<select id="rpfocus"><option value="">Everyone</option>' + (A.D.players || []).map(p => '<option value="' + esc(p.id) + '"' + (RV.focus === p.id ? ' selected' : '') + '>' + esc(p.n) + ' (' + esc(p.a) + ')</option>').join('') + '</select>' +
        '<label class="small row" style="gap:4px"><input type="checkbox" id="rpnames"' + (RV.names ? ' checked' : '') + '> Names</label>' +
        '<select id="rpvis" title="Vision cones: where each player is looking">' + [['cone', 'Vision cones'], ['fov', 'Full field of view'], ['off', 'No vision cones']].map(([v, l]) => '<option value="' + v + '"' + (RV.vis === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
        (ctx.cal && ctx.cal.callouts ? '<label class="small row" style="gap:4px"><input type="checkbox" id="rpcalls"' + (RV.calls ? ' checked' : '') + '> Callouts</label>' : '') + '</div>' +
      (ctx.utilsOk && ctx.cal ? '<div class="rp-utilbar"><span class="small muted">Mark utility at the current time:</span>' +
        Object.entries(RP_UTIL).map(([k, u]) => '<button type="button" class="btn small ghost" data-umode="' + k + '">' + u.label + '</button>').join('') +
        '<select id="rpuside" title="Whose utility">' + (A.our ? [['us', 'Ours'], ['them', 'Theirs']] : A.teams.map(t => [t, t])).map(([v, l]) => '<option value="' + esc(v) + '">' + esc(l) + '</option>').join('') + '</select>' +
        '<select id="rpudur" title="How long it lasts"><option value="">Usual length</option>' + [2, 3, 5, 7, 10, 15, 20].map(s => '<option value="' + s * 1000 + '">' + s + ' s</option>').join('') + '</select>' +
        '<span class="small" id="rpustat"></span><div id="rpulist" class="rp-ulist"></div></div>' : '') +
      '<p class="small error" id="rpnomap" style="margin:8px 0 0"' + (ctx.cal ? ' hidden' : '') + '>The map picture couldn\'t load (valorant-api.com didn\'t answer), so players are drawn on a blank square. Reload to try again.</p>' +
      '<p class="small muted" style="margin:8px 0 0">Positions and view directions are exact at every kill, plant and defuse; in between they\'re drawn in a straight line, so treat paths as a guide.' + (A.face ? ' Riot only records where players are and where they look at each kill, plant and defuse. Cones appear only around those moments; a faded, dashed player is between recorded moments, so their spot is an estimate. A dashed cone marks where someone died and the way they were looking just before. Utility (smokes, flashes, walls) isn\'t in Riot\'s match data, so it only shows when someone marks it with the buttons above.' : ' View directions aren\'t available for this match.') + '</p></div>' +
    '<div class="rp-side"><div class="card"><h3 style="margin:0 0 6px" id="rptitle"></h3><div id="rpfeed" class="rp-feed"></div></div><div class="card" id="rploads"></div><div class="card" id="rpnotes"></div></div></div>';
  const svg = $('#rpsvg', box);
  let tk = rpTracks(A, RV.round);
  const info = A.info[RV.round];
  const col = t => rpTeamCls(A, t);
  // static layers
  const ns = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs, parent) => { const n = document.createElementNS(ns, tag); Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v)); (parent || svg).appendChild(n); return n; };
  const VC = { us: '#36c98f', them: '#ff4655', blue: '#5aa9ff' };
  svg.innerHTML = '<defs><clipPath id="rpclip"><circle r="15" cx="0" cy="0"/></clipPath>' + Object.entries(VC).map(([k, c]) =>
    '<radialGradient id="rpvc-' + k + '" class="rpvcg" cx="0" cy="0" r="' + (RV.vis === 'fov' ? 150 : 210) + '" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="' + c + '" stop-opacity=".55"/><stop offset=".7" stop-color="' + c + '" stop-opacity=".18"/><stop offset="1" stop-color="' + c + '" stop-opacity="0"/></radialGradient>').join('') + '</defs>';
  // a cone pointing right; rotated to where the player looks. "cone" is a focused 44° beam, "fov" is VALORANT's full 103° view
  const coneD = (f) => { const R = (RV.vis === 'fov' ? 150 : 210) * (f || 1), h = (RV.vis === 'fov' ? 51.5 : 22) * Math.PI / 180;
    return 'M0 0 L' + (R * Math.cos(h)).toFixed(1) + ' ' + (-R * Math.sin(h)).toFixed(1) + ' A' + R + ' ' + R + ' 0 0 1 ' + (R * Math.cos(h)).toFixed(1) + ' ' + (R * Math.sin(h)).toFixed(1) + ' Z'; };
  const coneR = () => RV.vis === 'fov' ? 150 : 210;
  const gUtil = mk('g', { class: 'rp-utils' });
  const gCalls = mk('g', { class: 'rp-calls' }); gCalls.innerHTML = ctx.cal ? calloutLabelsSvg(ctx.cal, tf) : ''; gCalls.setAttribute('display', RV.calls ? '' : 'none');
  const gCones = mk('g', { class: 'rp-cones' }), gSpike = mk('g', {}), gLines = mk('g', {}), gDead = mk('g', {}), gLive = mk('g', {});
  const nodes = new Map();
  (A.D.players || []).forEach(p => {
    const g = mk('g', { class: 'rp-pl ' + col(p.t) }, gLive);
    mk('circle', { r: 17, class: 'rp-dot' }, g);
    if (p.ai) { const im = mk('image', { href: 'https://media.valorant-api.com/agents/' + p.ai + '/displayicon.png', x: -15, y: -15, width: 30, height: 30, 'clip-path': 'url(#rpclip)' }, g); im.addEventListener('error', () => im.remove()); }
    const lab = mk('text', { y: 34, class: 'rp-lab', 'text-anchor': 'middle' }, g); lab.textContent = p.n;
    const dead = mk('g', { class: 'rp-dead ' + col(p.t) }, gDead);
    mk('path', { d: 'M-9 -9 L9 9 M9 -9 L-9 9' }, dead);
    // live vision cone, plus a frozen dashed one where they died: the angle they were holding
    const cone = mk('g', { class: 'rp-vc ' + col(p.t) }, gCones);
    const coneFill = mk('path', { d: coneD(), fill: 'url(#rpvc-' + col(p.t) + ')' }, cone);
    const coneAim = mk('line', { x1: 0, y1: 0, x2: coneR(), y2: 0, class: 'rp-aim' }, cone);
    const dcone = mk('g', { class: 'rp-vcd ' + col(p.t) }, gCones);
    const dconeP = mk('path', { d: coneD(0.55) }, dcone);
    nodes.set(p.id, { g, cone, coneFill, coneAim, dcone, dconeP, lab, dead, p });
  });
  const spike = mk('g', { class: 'rp-spike' }, gSpike); mk('rect', { x: -11, y: -11, width: 22, height: 22, transform: 'rotate(45)' }, spike); const spikeTxt = mk('text', { y: 4, 'text-anchor': 'middle' }, spike); spikeTxt.textContent = '';
  // ticks, feed, loadouts, notes
  const span = Math.max(1, tk.end - tk.start);
  const pctOf = t => ((t - tk.start) / span * 100).toFixed(2) + '%';
  $('#rpticks', box).innerHTML = tk.ks.map(k => '<i class="' + col(A.tOf(k.k)) + '" style="left:' + pctOf(k.t) + '" title="' + esc(rpName(A, k.k) + ' → ' + rpName(A, k.v)) + '"></i>').join('') +
    (tk.r.pl ? '<i class="spk" style="left:' + pctOf(tk.r.pl.t) + '" title="Spike planted"></i>' : '') + (tk.r.df ? '<i class="spk" style="left:' + pctOf(tk.r.df.t) + '" title="Defused"></i>' : '') +
    ctx.notes.filter(n => n.round === RV.round).map(n => '<i class="nt" style="left:' + pctOf(n.ms) + '" title="' + esc(n.body) + '"></i>').join('') +
    ctx.utils.filter(u => u.round === RV.round).map(u => '<i class="ut" style="left:' + pctOf(u.ms) + '" title="' + esc(RP_UTIL[u.kind].label) + '"></i>').join('');
  $('#rptitle', box).innerHTML = 'Round ' + (RV.round + 1) + ' <span class="pill ' + (T ? (info.w === T ? 'green' : 'red') : '') + '">' + (T ? (info.w === T ? 'Won' : 'Lost') : esc(info.w) + ' won') + '</span> <span class="small muted">' + (T ? (info.atk === T ? 'We attack' : 'We defend') : esc(info.atk) + ' attack') + '</span>';
  $('#rpfeed', box).innerHTML = (tk.ks.length ? tk.ks.map((k, j) => '<button class="rp-kill ' + col(A.tOf(k.k)) + '" data-kt="' + k.t + '" data-kj="' + j + '"><span class="muted">' + fmtMs(k.t) + '</span> ' + rpAgentImg(A.P.get(k.k), 18) + '<b>' + esc(rpName(A, k.k)) + '</b> <span class="muted">' + esc(k.w || '') + '</span> ' + rpAgentImg(A.P.get(k.v), 18) + esc(rpName(A, k.v)) +
      (k._fb ? ' <span class="rp-tag">First blood</span>' : '') + (k._trade ? ' <span class="rp-tag">Trade</span>' : '') + '</button>').join('') : '<p class="small muted">No kills this round.</p>') +
    (tk.r.pl ? '<div class="small rp-ev">' + fmtMs(tk.r.pl.t) + ' · Spike planted ' + esc(tk.r.pl.s || '') + ' by ' + esc(rpName(A, tk.r.pl.by)) + '</div>' : '') +
    (tk.r.df ? '<div class="small rp-ev">' + fmtMs(tk.r.df.t) + ' · Defused by ' + esc(rpName(A, tk.r.df.by)) + '</div>' : '') +
    (info.clutch ? '<div class="small rp-ev">' + esc(rpName(A, info.clutch.id)) + ' in a 1v' + info.clutch.vs + ' clutch, ' + (info.clutch.won ? 'won it' : 'lost it') + '</div>' : '');
  const ps = (tk.r.ps || []).slice().sort((a, b) => (A.tOf(a.id) === (T || A.teams[0]) ? 0 : 1) - (A.tOf(b.id) === (T || A.teams[0]) ? 0 : 1));
  $('#rploads', box).innerHTML = '<h3 style="margin:0 0 6px">Loadouts <span class="small muted">' + A.teams.map(t => esc(rpTeamLabel(A, t)) + ' ' + esc(info.buyType[t]) + ' (' + Math.round(info.buy[t] / 100) / 10 + 'k)').join(' · ') + '</span></h3>' +
    (ps.length ? '<div class="rp-loads">' + ps.map(x => '<div class="' + col(A.tOf(x.id)) + '">' + rpAgentImg(A.P.get(x.id), 18) + '<b>' + esc(rpName(A, x.id)) + '</b><span class="small muted">' + esc([x.wp, x.ar].filter(Boolean).join(' · ') || '–') + '</span><span class="small num">' + (x.lv || 0).toLocaleString() + '</span></div>').join('') + '</div>' : '<p class="small muted">No loadout data.</p>');
  rpNotesBox($('#rpnotes', box), A, ctx, () => RV.t, t => { RV.t = t; frame(true); });
  if ($('#rpulist', box)) rpWireUtil(box, svg, A, ctx, () => RV.t, () => rpViewerTab(box, A, ctx));
  // drawing
  const hud = $('#rphud', box), clock = $('#rpclock', box), scrub = $('#rpscrub', box);
  const dirOf = (x, y, rad) => { const fr = A.face ? A.face(rad) : rad; const a = tf(x, y), b = tf(x + Math.cos(fr) * 100, y + Math.sin(fr) * 100); return Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI; };
  if (RV.t < tk.start || RV.t > tk.end) RV.t = tk.start;
  function frame(fromUser) {
    const t = RV.t;
    let aliveC = {}; A.teams.forEach(x => aliveC[x] = 0);
    nodes.forEach((n, id) => {
      const dth = tk.deaths.get(id);
      const isDead = dth && t >= dth.t;
      const pos = rpPosAt(tk.tr.get(id), Math.min(t, dth ? dth.t : t));
      const dim = RV.focus && RV.focus !== id ? ' dim' : '';
      const list = tk.tr.get(id);
      // Cones only show the direction Riot actually recorded, and only close to that moment: full within 1 s, fading out by 2.5 s.
      // Between recorded moments nobody knows where a player looked, so no cone is drawn rather than a guessed one.
      const kv = RV.vis !== 'off' && A.face && pos && !isDead ? rpKnownView(list, t) : null;
      if (kv && kv.dt <= 2500) { const [u, v] = tf(pos[1], pos[2]); n.cone.setAttribute('display', ''); n.cone.setAttribute('opacity', (kv.dt <= 1000 ? 1 : 1 - (kv.dt - 1000) / 1500).toFixed(2)); n.cone.setAttribute('transform', 'translate(' + u.toFixed(1) + ' ' + v.toFixed(1) + ') rotate(' + dirOf(pos[1], pos[2], kv.rad).toFixed(1) + ')'); n.cone.setAttribute('class', 'rp-vc ' + col(n.p.t) + dim + (RV.focus === id ? ' focus' : '')); }
      else n.cone.setAttribute('display', 'none');
      // dashed cone where they died: their view from the 2.5 s before dying, if Riot recorded one
      const dv = RV.vis !== 'off' && A.face && isDead && dth.x != null ? rpKnownView(list, dth.t, 2500) : null;
      if (dv) { const [u, v] = tf(dth.x, dth.y); n.dcone.setAttribute('display', ''); n.dcone.setAttribute('transform', 'translate(' + u.toFixed(1) + ' ' + v.toFixed(1) + ') rotate(' + dirOf(dth.x, dth.y, dv.rad).toFixed(1) + ')'); n.dcone.setAttribute('class', 'rp-vcd ' + col(n.p.t) + dim + (t - dth.t < 2500 ? ' fresh' : '')); }
      else n.dcone.setAttribute('display', 'none');
      const est = pos && !isDead && rpNearestDt(list, t) > 3000 ? ' est' : '';
      if (!pos || isDead) { n.g.setAttribute('display', 'none'); }
      else { const [u, v] = tf(pos[1], pos[2]); n.g.setAttribute('display', ''); n.g.setAttribute('transform', 'translate(' + u.toFixed(1) + ' ' + v.toFixed(1) + ')'); n.g.setAttribute('class', 'rp-pl ' + col(n.p.t) + dim + est);
        n.lab.setAttribute('display', RV.names ? '' : 'none'); aliveC[n.p.t]++; }
      if (isDead && dth.x != null) { const [u, v] = tf(dth.x, dth.y); n.dead.setAttribute('display', ''); n.dead.setAttribute('transform', 'translate(' + u.toFixed(1) + ' ' + v.toFixed(1) + ')'); n.dead.setAttribute('class', 'rp-dead ' + col(n.p.t) + dim); }
      else n.dead.setAttribute('display', 'none');
    });
    // kill lines for 1.5 s after each kill
    gLines.innerHTML = '';
    tk.ks.forEach(k => { if (t < k.t || t - k.t > 1500) return; const a = (k.pl || []).find(p => p[0] === k.k), v = k.vl; if (!a || !v) return; const [x1, y1] = tf(a[1], a[2]), [x2, y2] = tf(v[0], v[1]);
      const ln = document.createElementNS(ns, 'line'); ln.setAttribute('x1', x1); ln.setAttribute('y1', y1); ln.setAttribute('x2', x2); ln.setAttribute('y2', y2); ln.setAttribute('class', 'rp-shot ' + col(A.tOf(k.k))); ln.setAttribute('opacity', (1 - (t - k.t) / 1500).toFixed(2)); gLines.appendChild(ln); });
    const pl = tk.r.pl, df = tk.r.df;
    if (pl && pl.at && t >= pl.t) { const [u, v] = tf(pl.at[0], pl.at[1]); spike.setAttribute('display', ''); spike.setAttribute('transform', 'translate(' + u + ' ' + v + ')'); spike.setAttribute('class', 'rp-spike' + (df && t >= df.t ? ' defused' : '')); spikeTxt.textContent = pl.s || ''; }
    else spike.setAttribute('display', 'none');
    const counts = A.teams.map(x => aliveC[x]);
    const ourI = T ? A.teams.indexOf(T) : 0;
    hud.innerHTML = '<b>R' + (RV.round + 1) + '</b> ' + fmtMs(t) + ' <span class="rp-alive">' + counts[ourI] + 'v' + counts[1 - ourI] + '</span>' + (pl && t >= pl.t && !(df && t >= df.t) ? ' <span class="rp-planted">Spike down ' + fmtMs(t - pl.t) + '</span>' : '');
    clock.textContent = fmtMs(t);
    if (!fromUser || document.activeElement !== scrub) scrub.value = Math.round((t - tk.start) / span * 1000);
    $$('.rp-kill', box).forEach(b => b.classList.toggle('now', Number(b.dataset.kt) <= t && t - Number(b.dataset.kt) < 2500));
    gUtil.innerHTML = rpUtilSvg(ctx.utils.filter(u => u.round === RV.round && t >= u.ms && t <= u.ms + u.dur), tf, t, A);
  }
  let lastTs = null;
  const loop = ts => {
    if (!document.body.contains(svg) || !RV.playing) { lastTs = null; return; }
    if (lastTs != null) RV.t = Math.min(tk.end, RV.t + (ts - lastTs) * RV.speed);
    lastTs = ts; frame();
    if (RV.t >= tk.end) { RV.playing = false; $('#rpplay', box).textContent = '▶ Play'; return; }
    requestAnimationFrame(loop);
  };
  const setPlay = on => { RV.playing = on; $('#rpplay', box).textContent = on ? '❚❚ Pause' : '▶ Play'; if (on) { if (RV.t >= tk.end) RV.t = tk.start; requestAnimationFrame(loop); } };
  $('#rpplay', box).onclick = () => setPlay(!RV.playing);
  scrub.oninput = () => { RV.t = tk.start + Number(scrub.value) / 1000 * span; frame(true); };
  $('#rpspd', box).onchange = e => { RV.speed = Number(e.target.value); };
  $('#rpfocus', box).onchange = e => { RV.focus = e.target.value; frame(true); };
  $('#rpnames', box).onchange = e => { RV.names = e.target.checked; frame(true); };
  $('#rpvis', box).onchange = e => { RV.vis = e.target.value; nodes.forEach(n => { n.coneFill.setAttribute('d', coneD()); n.dconeP.setAttribute('d', coneD(0.55)); n.coneAim.setAttribute('x2', coneR()); }); $$('.rpvcg', svg).forEach(g => g.setAttribute('r', coneR())); frame(true); };
  if ($('#rpcalls', box)) $('#rpcalls', box).onchange = e => { RV.calls = e.target.checked; gCalls.setAttribute('display', RV.calls ? '' : 'none'); };
  $$('[data-rd]', box).forEach(b => b.onclick = () => { RV.round = Number(b.dataset.rd); RV.t = 0; RV.playing = false; rpViewerTab(box, A, ctx); });
  $$('[data-kt]', box).forEach(b => b.onclick = () => { RV.t = Math.max(tk.start, Number(b.dataset.kt) - 1500); setPlay(false); frame(true); });
  frame(true);
  if (RV.playing) requestAnimationFrame(loop);
}
function rpNotesBox(box, A, ctx, now, jump) {
  const mine = ctx.notes.filter(n => n.round === RV.round);
  const all = ctx.notes;
  box.innerHTML = '<h3 style="margin:0 0 6px">Notes <span class="small muted">' + all.length + ' in this match</span></h3>' +
    '<form id="rpnf" class="rp-nf"><select name="kind">' + Object.entries(VNOTE_KINDS).map(([k, v]) => '<option value="' + k + '">' + esc(v[1]) + '</option>').join('') + '</select>' +
      '<input name="body" maxlength="1000" placeholder="What should we see here?" class="grow" required><button class="btn small">Add at <span id="rpnat">' + fmtMs(now()) + '</span></button></form>' +
    (mine.length ? mine.map(n => '<div class="rp-note"><button class="linkish" data-nt="' + n.ms + '">' + VNOTE_KINDS[n.kind][0] + ' ' + fmtMs(n.ms) + '</button> <span>' + esc(n.body) + '</span>' +
      (isStaff() ? ' <button class="linkish small" data-nwo="' + n.id + '">To Work on</button>' : '') +
      (n.user_id === S.me.id || isStaff() ? ' <button class="linkish small muted" data-ndel="' + n.id + '">Delete</button>' : '') + '<div class="rp-wohost" data-wohost="' + n.id + '"></div></div>').join('') : '<p class="small muted" style="margin:6px 0 0">No notes on this round yet. Pause where something happens and add one.</p>') +
    (all.length > mine.length ? '<p class="small muted" style="margin:8px 0 0">Other rounds with notes: ' + Array.from(new Set(all.filter(n => n.round !== RV.round).map(n => n.round))).sort((a, b) => a - b).map(r => '<button class="linkish" data-nr="' + r + '">R' + (r + 1) + '</button>').join(' ') + '</p>' : '');
  const at = $('#rpnat', box); const iv = setInterval(() => { if (!document.body.contains(at)) return clearInterval(iv); at.textContent = fmtMs(now()); }, 400);
  $('#rpnf', box).onsubmit = async e => { e.preventDefault(); const f = e.target;
    const row = { replay_id: ctx.row.id, team_id: S.me.team_id, round: RV.round, ms: Math.round(now()), kind: f.kind.value, body: f.body.value.trim() };
    const { data, error } = await sb.from('replay_notes').insert([row]).select('*').single();
    if (error) { toast(error.message); return; }
    ctx.notes.push(data || Object.assign({ id: Date.now(), user_id: S.me.id }, row)); ctx.notes.sort((a, b) => a.round - b.round || a.ms - b.ms);
    toast('Note added'); rpNotesBox(box, A, ctx, now, jump); };
  $$('[data-nt]', box).forEach(b => b.onclick = () => jump(Number(b.dataset.nt)));
  $$('[data-nwo]', box).forEach(b => b.onclick = () => { const n = ctx.notes.find(x => String(x.id) === b.dataset.nwo); if (!n) return;
    rpWorkOnForm($('[data-wohost="' + n.id + '"]', box), { issue: n.body, area: 'Positioning', source: 'Replay: ' + (ctx.row.title || ctx.row.map || 'match') + ' R' + (n.round + 1) + ' ' + fmtMs(n.ms), watch: rpAbsLink('#/replays/' + ctx.row.id + '/r' + n.round + '/t' + Math.max(0, n.ms - 3000)), guess: '' }); });
  $$('[data-nr]', box).forEach(b => b.onclick = () => { RV.round = Number(b.dataset.nr); RV.t = 0; const host = box.closest('#rvbody'); if (host) rpViewerTab(host, A, ctx); });
  $$('[data-ndel]', box).forEach(b => b.onclick = async () => { const nid = Number(b.dataset.ndel); const { error } = await sb.from('replay_notes').delete().eq('id', nid); if (error) { toast(error.message); return; } ctx.notes = ctx.notes.filter(n => n.id !== nid); rpNotesBox(box, A, ctx, now, jump); });
}

// ---- Player issues: every replay added up per player, compared with everyone else in those matches
const rpNav = cur => '<nav class="tabs rp-tabs">' + [['list', 'Replays', '#/replays'], ['issues', 'Player issues', '#/replays/issues'], ['scout', 'Scouting', '#/replays/scout']].map(([k, l, h]) => '<a href="' + h + '"' + (cur === k ? ' class="active"' : '') + '>' + l + '</a>').join('') + '</nav>';
const RI = { player: '', map: '', last: 0 };
const rpBlankAgg = () => ({ matches: 0, rounds: 0, k: 0, d: 0, a: 0, s: 0, fk: 0, fd: 0, tfd: 0, trd: 0, early: 0, dmg: 0, hs: 0, bs: 0, ls: 0, kast: 0, cla: 0, clw: 0, away: 0, faced: 0, util: 0, dw: 0, dl: 0,
  reg: {}, rng: { Close: { w: 0, l: 0 }, Mid: { w: 0, l: 0 }, Long: { w: 0, l: 0 } }, side: { A: { w: 0, l: 0 }, D: { w: 0, l: 0 } }, agents: {}, ev: { fd: [], tfd: [], untraded: [], away: [], early: [], lost: [] }, games: [] });
const rpRange = d => d == null ? null : d < 1000 ? 'Close' : d < 2500 ? 'Mid' : 'Long';
function rpAggregate(games) {
  const players = new Map(), lobby = rpBlankAgg();
  games.forEach(({ r, A }) => {
    const label = (r.map || 'Match') + ' ' + (r.started_at ? fmtDate(r.started_at) : '');
    const add = (o, x) => { o.rounds += A.R; o.k += x.k; o.d += x.d; o.a += x.a; o.s += x.s; o.fk += x.fk; o.fd += x.fd; o.trd += x.trd; o.dmg += x.dmg; o.hs += x.hs; o.bs += x.bs; o.ls += x.ls; o.kast += x.kast; o.cla += x.cla; o.clw += x.clw; o.away += x.away; o.faced += x.faced; o.util += x.ab.reduce((s, n) => s + n, 0); };
    A.st.forEach((x, id) => {
      add(lobby, x);
      if (x.p.t !== A.our) return;
      if (!players.has(id)) players.set(id, Object.assign(rpBlankAgg(), { id, name: x.p.n }));
      const o = players.get(id); o.name = x.p.n; o.matches++; add(o, x); o.agents[x.p.a] = (o.agents[x.p.a] || 0) + 1;
      const sc = A.teams.map(t => A.info.filter(q => q.w === t).length), us = sc[A.teams.indexOf(A.our)], them = sc[1 - A.teams.indexOf(A.our)];
      o.games.push({ id: r.id, label, map: r.map, date: r.started_at, res: us + '–' + them, won: us > them, R: A.R, k: x.k, d: x.d, a: x.a, acs: Math.round(x.s / Math.max(1, A.R)), adr: Math.round(x.dmg / Math.max(1, A.R)), hs: x.hs, shots: x.hs + x.bs + x.ls, fk: x.fk, fd: x.fd, trd: x.trd, agent: x.p.a });
    });
    A.duels.forEach(d => {
      const ev = (extra) => ({ id: r.id, date: r.started_at || '', r: d.r, t: d.t, label, short: 'R' + (d.r + 1) + ' ' + fmtMs(d.t), txt: 'Round ' + (d.r + 1) + ' at ' + fmtMs(d.t) + (extra ? ': ' + extra : '') });
      const rg = rpRange(d.dist);
      // everyone: position, range and side records
      [[d.k, d.kreg, true, d.katk], [d.v, d.vreg, false, !d.katk]].forEach(([id, reg, won, atk]) => {
        const tgt = [lobby]; if (players.has(id) && A.tOf(id) === A.our) tgt.push(players.get(id));
        tgt.forEach(o => {
          won ? o.dw++ : o.dl++;
          if (reg) { const q = o.reg[reg] = o.reg[reg] || { w: 0, l: 0 }; won ? q.w++ : q.l++; }
          if (rg) won ? o.rng[rg].w++ : o.rng[rg].l++;
          won ? o.side[atk ? 'A' : 'D'].w++ : o.side[atk ? 'A' : 'D'].l++;
        });
      });
      if (d.tfd) lobby.tfd++;
      if (d.t < 20000) lobby.early++;
      const v = A.tOf(d.v) === A.our ? players.get(d.v) : null;
      if (!v) return;
      const where = d.vreg ? ' at ' + d.vreg : '';
      const by = ' to ' + rpName(A, d.k) + (d.w ? ' (' + d.w + ')' : '');
      if (d.tfd) { v.tfd++; v.ev.tfd.push(ev('first of the team to die' + where)); }
      if (d.fb) v.ev.fd.push(ev('died first' + where + by));
      if (!d.vTraded) v.ev.untraded.push(ev('not traded' + where + by));
      if (d.vAway) v.ev.away.push(ev('facing away' + where + by));
      if (d.t < 20000) { v.early++; v.ev.early.push(ev('died ' + fmtMs(d.t) + ' in' + where)); }
      v.ev.lost.push(Object.assign(ev('lost' + where + (rg ? ', ' + rg.toLowerCase() + ' range' : '') + by), { reg: d.vreg, rng: rg, side: d.katk ? 'D' : 'A' }));
    });
  });
  return { players, lobby };
}
// how unusual a rate is compared with everyone in the same matches (z-score on a proportion)
const rpZ = (x, n, p0) => n && p0 > 0 && p0 < 1 ? (x / n - p0) / Math.sqrt(p0 * (1 - p0) / n) : 0;
const RP_METRICS = [
  { key: 'fd', label: 'Dies first in the round', num: a => a.fd, den: a => a.rounds, bad: 'high', min: 20, unit: 'rounds', ev: 'fd' },
  { key: 'tfd', label: 'First of the team to die', num: a => a.tfd, den: a => a.rounds, bad: 'high', min: 20, unit: 'rounds', ev: 'tfd' },
  { key: 'open', label: 'Opening duels won', num: a => a.fk, den: a => a.fk + a.fd, bad: 'low', min: 6, unit: 'opening duels' },
  { key: 'trd', label: 'Deaths traded by a teammate', num: a => a.trd, den: a => a.d, bad: 'low', min: 10, unit: 'deaths', ev: 'untraded' },
  { key: 'duel', label: 'Duels won', num: a => a.dw, den: a => a.dw + a.dl, bad: 'low', min: 15, unit: 'duels', ev: 'lost' },
  { key: 'away', label: 'Deaths while facing away from the killer', num: a => a.away, den: a => a.faced, bad: 'high', min: 6, unit: 'deaths with a known view', ev: 'away' },
  { key: 'early', label: 'Deaths in the first 20 s of a round', num: a => a.early, den: a => a.rounds, bad: 'high', min: 20, unit: 'rounds', ev: 'early' },
  { key: 'hs', label: 'Headshot %', num: a => a.hs, den: a => a.hs + a.bs + a.ls, bad: 'low', min: 60, unit: 'hits' },
  { key: 'kast', label: 'KAST (kill, assist, survive or traded)', num: a => a.kast, den: a => a.rounds, bad: 'low', min: 20, unit: 'rounds' },
  { key: 'clutch', label: 'Clutches won', num: a => a.clw, den: a => a.cla, bad: 'low', min: 4, unit: 'clutches' },
];
function rpFindings(p, lobby) {
  const out = [];
  RP_METRICS.forEach(m => {
    const n = m.den(p), x = m.num(p), ln = m.den(lobby), p0 = ln ? m.num(lobby) / ln : 0;
    if (n < m.min || !ln) return;
    const z = rpZ(x, n, p0), diff = x / n - p0, worse = m.bad === 'high' ? z > 0 : z < 0;
    if (Math.abs(z) < 1.5 || Math.abs(diff) < 0.05) return;
    out.push({ kind: worse ? 'issue' : 'strength', z: Math.abs(z), label: m.label, val: x / n, base: p0, x, n, unit: m.unit, ev: m.ev && worse ? p.ev[m.ev] : null });
  });
  // positions, ranges and sides where this player's duel record is well off everyone else's at the same spot
  const place = (label, mine, all, evf) => { const n = mine.w + mine.l, ln = all.w + all.l; if (n < 5 || ln < 10) return; const p0 = all.w / ln, z = rpZ(mine.w, n, p0), diff = mine.w / n - p0;
    if (Math.abs(z) < 1.5 || Math.abs(diff) < 0.1) return; const worse = z < 0;
    out.push({ kind: worse ? 'issue' : 'strength', z: Math.abs(z), label, val: mine.w / n, base: p0, x: mine.w, n, unit: 'duels', rec: mine.w + '–' + mine.l, ev: worse ? p.ev.lost.filter(evf) : null }); };
  Object.entries(p.reg).forEach(([reg, q]) => place('Duels won at ' + reg, q, lobby.reg[reg] || { w: 0, l: 0 }, e => e.reg === reg));
  Object.entries(p.rng).forEach(([rg, q]) => place('Duels won at ' + rg.toLowerCase() + ' range (' + ({ Close: 'under 10 m', Mid: '10–25 m', Long: 'over 25 m' })[rg] + ')', q, lobby.rng[rg], e => e.rng === rg));
  [['A', 'on attack'], ['D', 'on defense']].forEach(([s, l]) => place('Duels won ' + l, p.side[s], lobby.side[s], e => e.side === s));
  const adr = p.dmg / Math.max(1, p.rounds), ladr = lobby.dmg / Math.max(1, lobby.rounds);
  if (p.rounds >= 40 && ladr && (adr < ladr * 0.8 || adr > ladr * 1.2)) out.push({ kind: adr < ladr ? 'issue' : 'strength', z: Math.abs(adr / ladr - 1) * 5, label: 'Damage per round', val: adr, base: ladr, raw: true });
  return out.sort((a, b) => b.z - a.z);
}
function rpEvidence(list, pid) {
  if (!list || !list.length) return '';
  const groups = new Map();
  list.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.r - b.r || a.t - b.t).forEach(e => { if (!groups.has(e.id)) groups.set(e.id, { label: e.label, items: [] }); groups.get(e.id).items.push(e); });
  const chip = e => '<a class="rp-evc" href="#/replays/' + e.id + '/r' + e.r + '/t' + Math.max(0, e.t - 4000) + '/p' + esc(pid) + '" title="' + esc(e.txt) + ' · click to watch">' + esc(e.short) + '</a>';
  const rows = Array.from(groups.values()).map(g => '<div class="rp-evg"><span class="small muted">' + esc(g.label) + '</span>' + g.items.map(chip).join('') + '</div>');
  return '<div class="rp-evs">' + rows.slice(0, 3).join('') + (rows.length > 3 ? '<details><summary class="small muted">' + (rows.length - 3) + ' more replays</summary>' + rows.slice(3).join('') + '</details>' : '') + '</div>';
}
async function replayIssues(el) {
  el.innerHTML = '<div class="page-h"><div><h1>Match replays</h1></div></div>' + rpNav('issues') + '<p class="muted">Adding up every replay…</p>';
  const [{ data: rows }, maps, { data: link }] = await Promise.all([
    sb.from('replays').select('id,map,started_at,score,our_team,data').order('started_at', { ascending: false }).limit(40),
    valMaps(), sb.from('riot_links').select('puuid').eq('user_id', S.me.id).maybeSingle()]);
  const all = (rows || []).filter(r => r.our_team && r.data && r.data.kills);
  const mapList = Array.from(new Set(all.map(r => r.map).filter(Boolean))).sort();
  let games = all.filter(r => !RI.map || r.map === RI.map); if (RI.last) games = games.slice(0, RI.last);
  games = games.map(r => ({ r, A: rpAnalyze(r.data, r.our_team, maps[String(r.map || '').toLowerCase()] || null) }));
  const { players, lobby } = rpAggregate(games);
  const plist = Array.from(players.values()).sort((a, b) => b.matches - a.matches || a.name.localeCompare(b.name));
  if (!RI.player || !players.has(RI.player)) RI.player = link && players.has(link.puuid) ? link.puuid : '';
  const head = '<div class="page-h"><div><h1>Match replays</h1><p class="muted">Every replay added up per player. A stat is flagged only when it\'s clearly different from everyone else in the same matches (both teams), so it isn\'t luck from one game. Each flag links to the rounds behind it.</p></div></div>' + rpNav('issues');
  if (!all.length) { el.innerHTML = head + empty('No replays with a side picked yet. Add replays and set "We were" on each one.'); return; }
  const ctl = '<div class="row kmctl" style="margin-bottom:12px"><select id="rip"><option value="">Whole team</option>' + plist.map(p => '<option value="' + esc(p.id) + '"' + (RI.player === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select>' +
    '<select id="rim"><option value="">All maps</option>' + mapList.map(m => '<option' + (RI.map === m ? ' selected' : '') + '>' + esc(m) + '</option>').join('') + '</select>' +
    '<select id="ril">' + [[0, 'All replays'], [5, 'Last 5 replays'], [10, 'Last 10 replays']].map(([v, l]) => '<option value="' + v + '"' + (RI.last === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
    '<span class="small muted">' + games.length + ' replay' + (games.length === 1 ? '' : 's') + ' · ' + games.reduce((s, g) => s + g.A.R, 0) + ' rounds</span></div>' +
    (games.length < 3 ? '<p class="small muted">With fewer than 3 replays, expect few flags. Stats need enough rounds before a difference means anything.</p>' : '');
  const pct = v => Math.round(v * 100) + '%';
  let body = '';
  if (!RI.player) {
    const cols = [['Matches', p => p.matches], ['Rounds', p => p.rounds], ['K/D', p => (p.k / Math.max(1, p.d)).toFixed(2)], ['ADR', p => Math.round(p.dmg / Math.max(1, p.rounds))]];
    const keyM = ['fd', 'tfd', 'trd', 'duel', 'away', 'hs', 'kast'].map(k => RP_METRICS.find(m => m.key === k));
    body = '<div class="card"><div class="tablewrap"><table class="rp-matrix"><thead><tr><th>Player</th>' + cols.map(c => '<th class="num">' + c[0] + '</th>').join('') + keyM.map(m => '<th class="num" title="' + esc(m.label) + '">' + esc({ fd: 'Dies first', tfd: 'First of team to die', trd: 'Deaths traded', duel: 'Duels won', away: 'Facing away deaths', hs: 'HS %', kast: 'KAST' }[m.key]) + '</th>').join('') + '<th class="num">Flags</th></tr></thead><tbody>' +
      plist.map(p => { const f = rpFindings(p, lobby); const fk = {}; f.forEach(x => { const m = RP_METRICS.find(mm => mm.label === x.label); if (m) fk[m.key] = x.kind; });
        return '<tr data-rip="' + esc(p.id) + '"><td><a href="#" data-rip="' + esc(p.id) + '"><b>' + esc(p.name) + '</b></a> <span class="small muted">' + esc(Object.keys(p.agents).join(', ')) + '</span></td>' + cols.map(c => '<td class="num">' + c[1](p) + '</td>').join('') +
          keyM.map(m => { const n = m.den(p); return '<td class="num ' + (fk[m.key] === 'issue' ? 'rp-bad' : fk[m.key] === 'strength' ? 'rp-good' : '') + '">' + (n ? pct(m.num(p) / n) : '–') + '</td>'; }).join('') +
          '<td class="num">' + (f.filter(x => x.kind === 'issue').length ? '<span class="pill red">' + f.filter(x => x.kind === 'issue').length + ' issue' + (f.filter(x => x.kind === 'issue').length > 1 ? 's' : '') + '</span>' : '') + '</td></tr>'; }).join('') +
      '<tr class="rp-lobby"><td class="muted">Everyone in these matches</td><td></td><td class="num muted">' + lobby.rounds + '</td><td class="num muted">' + (lobby.k / Math.max(1, lobby.d)).toFixed(2) + '</td><td class="num muted">' + Math.round(lobby.dmg / Math.max(1, lobby.rounds)) + '</td>' +
        keyM.map(m => '<td class="num muted">' + (m.den(lobby) ? pct(m.num(lobby) / m.den(lobby)) : '–') + '</td>').join('') + '<td></td></tr>' +
      '</tbody></table></div><p class="small muted" style="margin:8px 0 0">Red and green mark stats that are clearly worse or better than everyone else in these matches. Pick a player to see the rounds behind each flag.</p></div>' + (games.length ? rpTeamRecord(games) : '');
  } else {
    const p = players.get(RI.player), f = rpFindings(p, lobby);
    const issues = f.filter(x => x.kind === 'issue'), strengths = f.filter(x => x.kind === 'strength');
    const card = x => '<div class="rp-find ' + x.kind + '"><div class="rp-find-h"><b>' + esc(x.label) + '</b><span class="small">' +
        (x.raw ? Math.round(x.val) + ' · everyone ' + Math.round(x.base) : pct(x.val) + (x.rec ? ' (' + x.rec + ')' : ' (' + x.x + ' of ' + x.n + ' ' + esc(x.unit) + ')') + ' · everyone ' + pct(x.base)) + '</span></div>' +
        '<div class="rp-bars"><span class="rp-me" style="width:' + Math.min(100, (x.raw ? x.val / Math.max(x.val, x.base) : x.val) * 100).toFixed(1) + '%"></span><span class="rp-base" style="left:' + Math.min(100, (x.raw ? x.base / Math.max(x.val, x.base) : x.base) * 100).toFixed(1) + '%"></span></div>' +
        (x.ev && x.ev.length ? rpEvidence(x.ev, p.id) : '') + (x.kind === 'issue' && isStaff() ? '<button class="linkish small" data-iwo="' + esc(x.label) + '">To Work on</button><div class="rp-wohost" data-iwohost="' + esc(x.label) + '"></div>' : '') + '</div>';
    const regRows = Object.entries(p.reg).filter(([, q]) => q.w + q.l >= 2).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l));
    const k = (v, l) => kpi(v, l);
    body = '<div class="card"><div class="mini-kpis rp-kpis">' + k(p.matches, 'Replays') + k(p.rounds, 'Rounds') + k((p.k / Math.max(1, p.d)).toFixed(2), 'K/D') + k(Math.round(p.s / Math.max(1, p.rounds)), 'ACS') +
        k(Math.round(p.dmg / Math.max(1, p.rounds)), 'ADR') + k(p.hs + p.bs + p.ls ? pct(p.hs / (p.hs + p.bs + p.ls)) : '–', 'HS %') + k(p.fk + '–' + p.fd, 'First kills–deaths') + k((p.util / Math.max(1, p.rounds)).toFixed(1), 'Abilities / round') + '</div></div>' +
      '<div class="rp-findgrid"><div class="card"><h3 style="margin:0 0 8px">Issues <span class="small muted">' + issues.length + '</span></h3>' + (issues.length ? issues.map(card).join('') : '<p class="small muted">Nothing clearly worse than everyone else in these matches.</p>') + '</div>' +
      '<div class="card"><h3 style="margin:0 0 8px">Strengths <span class="small muted">' + strengths.length + '</span></h3>' + (strengths.length ? strengths.map(card).join('') : '<p class="small muted">Nothing clearly better than everyone else yet.</p>') + '</div></div>' +
      (regRows.length ? '<div class="card"><h3 style="margin:0 0 8px">Duels by position</h3><div class="tablewrap"><table><thead><tr><th>Position</th><th class="num">Duels</th><th class="num">W–L</th><th class="num">Win %</th><th class="num">Everyone there</th><th></th></tr></thead><tbody>' +
        regRows.map(([reg, q]) => { const all = lobby.reg[reg] || { w: 0, l: 0 }, lp = all.w + all.l ? all.w / (all.w + all.l) : null, wp = q.w / (q.w + q.l);
          return '<tr><td><b>' + esc(reg) + '</b></td><td class="num">' + (q.w + q.l) + '</td><td class="num">' + q.w + '–' + q.l + '</td><td class="num ' + (lp != null && q.w + q.l >= 5 ? (wp - lp <= -0.1 ? 'rp-bad' : wp - lp >= 0.1 ? 'rp-good' : '') : '') + '">' + pct(wp) + '</td><td class="num muted">' + (lp != null ? pct(lp) : '–') + '</td>' +
            '<td>' + (q.l ? '<details><summary class="small">Deaths here</summary>' + rpEvidence(p.ev.lost.filter(e => e.reg === reg), p.id) + '</details>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div></div>' : '') +
      '<div class="card"><h3 style="margin:0 0 8px">Replay by replay</h3><div class="tablewrap"><table><thead><tr><th>Replay</th><th>Agent</th><th>Result</th><th class="num">K/D/A</th><th class="num">ACS</th><th class="num">ADR</th><th class="num">HS %</th><th class="num">FK–FD</th><th class="num">Deaths traded</th></tr></thead><tbody>' +
        p.games.map(g => '<tr><td><a href="#/replays/' + g.id + '">' + esc(g.label) + '</a></td><td>' + esc(g.agent) + '</td><td><span class="pill ' + (g.won ? 'green' : 'red') + '">' + esc(g.res) + '</span></td><td class="num">' + g.k + '/' + g.d + '/' + g.a + '</td><td class="num">' + g.acs + '</td><td class="num">' + g.adr + '</td><td class="num">' + (g.shots ? pct(g.hs / g.shots) : '–') + '</td><td class="num">' + g.fk + '–' + g.fd + '</td><td class="num">' + g.trd + '/' + g.d + '</td></tr>').join('') + '</tbody></table></div></div>' +
      '<span hidden id="riwire"></span><p class="small muted">"Everyone" means all ten players in the same replays. Trades use a 3-second window. Facing away means the player\'s last known view (up to 2.5 s before dying) pointed more than 70° away from the killer.</p>';
  }
  el.innerHTML = head + ctl + body;
  const re = () => replayIssues(el);
  $('#rip', el).onchange = e => { RI.player = e.target.value; re(); };
  $('#rim', el).onchange = e => { RI.map = e.target.value; re(); };
  $('#ril', el).onchange = e => { RI.last = Number(e.target.value); re(); };
  $$('a[data-rip]', el).forEach(a2 => a2.onclick = e => { e.preventDefault(); RI.player = a2.dataset.rip; re(); });
  if (RI.player && players.has(RI.player)) { const p = players.get(RI.player), f = rpFindings(p, lobby);
    $$('[data-iwo]', el).forEach(b => b.onclick = () => { const x = f.find(q => q.label === b.dataset.iwo); if (!x) return; const e0 = (x.ev || [])[0];
      const num = x.raw ? Math.round(x.val) + ' (everyone ' + Math.round(x.base) + ')' : Math.round(x.val * 100) + '%' + (x.rec ? ' (' + x.rec + ')' : ' (' + x.x + ' of ' + x.n + ' ' + x.unit + ')') + ', everyone ' + Math.round(x.base * 100) + '%';
      const areaOf = l => /first|opening/i.test(l) ? 'Opening duels' : /traded/i.test(l) ? 'Trades' : /facing away|position|at |range/i.test(l) ? 'Positioning' : /headshot|damage/i.test(l) ? 'Aim / mechanics' : 'Positioning';
      rpWorkOnForm($('[data-iwohost="' + b.dataset.iwo.replace(/"/g, '\\"') + '"]', el), { issue: x.label + ': ' + num + ' across ' + p.matches + ' replay' + (p.matches === 1 ? '' : 's') + '.', area: areaOf(x.label), source: 'Replays: player issues',
        watch: e0 ? rpAbsLink('#/replays/' + e0.id + '/r' + e0.r + '/t' + Math.max(0, e0.t - 4000) + '/p' + p.id) : rpAbsLink('#/replays/issues'), guess: p.name }); }); }
}

// ---- Utility marked by hand (Riot's match data has no smokes, flashes, mollies or walls)
const RP_UTIL = {
  smoke: { label: 'Smoke', dur: 15000, r: 450 },
  molly: { label: 'Molly', dur: 7000, r: 330 },
  flash: { label: 'Flash', dur: 2000, r: 220 },
  wall: { label: 'Wall', dur: 15000 },
  other: { label: 'Other', dur: 5000, r: 250 },
};
function rpUtilSide(u, A) { return A.our ? (u.side === 'them' ? 'them' : 'us') : (/red/i.test(u.side || '') ? 'them' : 'blue'); }
function rpUtilSvg(list, tf, t, A) {
  const rad = (x, y, r) => { const a = tf(x, y), b = tf(x + r, y); return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  return list.map(u => {
    const k = RP_UTIL[u.kind] || RP_UTIL.other, left = u.ms + u.dur - t, op = Math.max(0.25, Math.min(1, left / 1500)).toFixed(2), side = rpUtilSide(u, A);
    const [cx, cy] = tf(u.x, u.y);
    if (u.kind === 'wall' && u.x2 != null) { const [x2, y2] = tf(u.x2, u.y2); return '<g class="rp-u wall ' + side + '" opacity="' + op + '"><line x1="' + cx.toFixed(1) + '" y1="' + cy.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) + '"/></g>'; }
    const r = rad(u.x, u.y, k.r);
    return '<g class="rp-u ' + u.kind + ' ' + side + '" opacity="' + op + '"><circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r.toFixed(1) + '"/>' +
      (u.label ? '<text x="' + cx.toFixed(1) + '" y="' + (cy + 5).toFixed(1) + '" text-anchor="middle">' + esc(u.label) + '</text>' : '') + '</g>';
  }).join('');
}
function rpWireUtil(box, svg, A, ctx, now, redraw) {
  const cal = ctx.cal; let mode = null, first = null;
  const stat = $('#rpustat', box), list = $('#rpulist', box);
  const toGame = (u, v) => [(v / 1000 - cal.yScalarToAdd) / cal.yMultiplier, (u / 1000 - cal.xScalarToAdd) / cal.xMultiplier];
  const mine = ctx.utils.filter(u => u.round === RV.round).sort((a, b) => a.ms - b.ms);
  list.innerHTML = mine.length ? mine.map(u => '<span class="rp-uchip ' + rpUtilSide(u, A) + '"><button class="linkish" data-ujump="' + u.ms + '">' + esc((RP_UTIL[u.kind] || RP_UTIL.other).label) + ' ' + fmtMs(u.ms) + '</button>' +
    (u.user_id === S.me.id || isStaff() ? ' <button class="linkish small muted" data-udel="' + u.id + '" title="Remove">✕</button>' : '') + '</span>').join('') : '';
  const setMode = m => { mode = m; first = null; $$('[data-umode]', box).forEach(b => b.classList.toggle('on', b.dataset.umode === m)); svg.classList.toggle('placing', !!m);
    stat.textContent = m ? (m === 'wall' ? 'Click where the wall starts, then where it ends.' : 'Click the map where the ' + RP_UTIL[m].label.toLowerCase() + ' landed.') + ' Esc cancels.' : ''; };
  $$('[data-umode]', box).forEach(b => b.onclick = () => setMode(mode === b.dataset.umode ? null : b.dataset.umode));
  document.addEventListener('keydown', function esc1(e) { if (!document.body.contains(svg)) return document.removeEventListener('keydown', esc1); if (e.key === 'Escape') setMode(null); });
  svg.addEventListener('click', async e => {
    if (!mode) return;
    const rc = svg.getBoundingClientRect(), u = (e.clientX - rc.left) / rc.width * 1000, v = (e.clientY - rc.top) / rc.height * 1000;
    const [gx, gy] = toGame(u, v);
    if (mode === 'wall' && !first) { first = [gx, gy]; stat.textContent = 'Now click where the wall ends.'; return; }
    const kind = mode, dur = Number($('#rpudur', box).value) || RP_UTIL[kind].dur;
    const row = { replay_id: ctx.row.id, team_id: S.me.team_id, round: RV.round, ms: Math.round(now()), kind, dur, side: $('#rpuside', box).value || null,
      x: first ? first[0] : gx, y: first ? first[1] : gy, x2: first ? gx : null, y2: first ? gy : null };
    setMode(null);
    const { data, error } = await sb.from('replay_utils').insert([row]).select('*').single();
    if (error) { toast(error.message); return; }
    ctx.utils.push(data || Object.assign({ id: Date.now(), user_id: S.me.id }, row));
    toast(RP_UTIL[kind].label + ' marked at ' + fmtMs(row.ms)); redraw();
  });
  $$('[data-ujump]', list).forEach(b => b.onclick = () => { RV.t = Number(b.dataset.ujump); redraw(); });
  $$('[data-udel]', list).forEach(b => b.onclick = async () => { const id = Number(b.dataset.udel); const { error } = await sb.from('replay_utils').delete().eq('id', id); if (error) { toast(error.message); return; } ctx.utils = ctx.utils.filter(u => u.id !== id); redraw(); });
}

// ---- Send something from a replay to a player's Work-on list (staff only: Work-on items are staff-owned)
const RP_AREAS = ['Opening duels', 'Trades', 'Positioning', 'Utility', 'Retakes', 'Post-plant', 'Defense setups', 'Rotations', 'Economy', 'Aim / mechanics', 'Comms', 'Executes', 'Mid-round calls'];
async function rpWorkOnForm(host, o) {
  // o: { issue, watch, source, guess (name or riot id), area }
  const { players } = await teamPlayers();
  const g = String(o.guess || '').toLowerCase();
  const match = players.find(p => (p.riot_id && String(p.riot_id).toLowerCase() === g) || (p.ign && String(p.ign).toLowerCase() === g.split('#')[0]) || (p.name && String(p.name).toLowerCase() === g.split('#')[0]));
  host.innerHTML = '<form class="rp-wo"><select name="player"><option value="Team">Whole team</option>' + players.map(p => '<option' + (match && match.key === p.key ? ' selected' : '') + '>' + esc(p.ign || p.name) + '</option>').join('') + '</select>' +
    '<select name="area">' + RP_AREAS.map(x => '<option' + (x === o.area ? ' selected' : '') + '>' + x + '</option>').join('') + '</select>' +
    '<select name="priority"><option>High</option><option selected>Medium</option><option>Low</option></select>' +
    '<textarea name="issue" rows="2" maxlength="600">' + esc(o.issue) + '</textarea><div class="row" style="gap:6px"><button class="btn small">Add to Work on</button><button type="button" class="btn small ghost" data-wocancel>Cancel</button></div></form>';
  $('[data-wocancel]', host).onclick = () => { host.innerHTML = ''; };
  $('form', host).onsubmit = async e => { e.preventDefault(); const f = e.target;
    const row = { date: new Date().toISOString().slice(0, 10), source: o.source, area: f.area.value, player: f.player.value, issue: f.issue.value.trim(), priority: f.priority.value, status: 'Open', watch: o.watch, approved: true };
    const { error } = await sb.from('work_on').insert([row]);
    if (error) { toast(error.message); return; }
    Object.keys(S.cache).forEach(k => { if (k.startsWith('work_on')) delete S.cache[k]; });
    host.innerHTML = '<p class="small">Added to ' + esc(row.player === 'Team' ? 'the whole team\'s' : row.player + '\'s') + ' Work on list. <a href="#/workon">Open Work on</a></p>'; };
}
const rpAbsLink = h => location.origin + location.pathname + h;

// ---- Team record across replays: economy and round situations, ours next to the opponents'
function rpTeamRecord(games) {
  const rows = [
    ['Pistol rounds', r => r.i === 0 || r.i === 12],
    ['Round after winning the pistol', (r, A, T) => (r.i === 1 || r.i === 13) && A.info[r.i - 1] && A.info[r.i - 1].w === T],
    ['Round after losing the pistol', (r, A, T) => (r.i === 1 || r.i === 13) && A.info[r.i - 1] && A.info[r.i - 1].w !== T],
    ['Full buy against a full buy', (r, A, T, O) => r.buyType[T] === 'Full buy' && r.buyType[O] === 'Full buy'],
    ['Full buy against an eco (anti-eco)', (r, A, T, O) => r.buyType[T] === 'Full buy' && r.buyType[O] === 'Eco'],
    ['Half buy / force', (r, A, T) => r.buyType[T] === 'Half buy'],
    ['Eco', (r, A, T) => r.buyType[T] === 'Eco'],
    ['After getting first blood', (r, A, T) => r.fbTeam === T],
    ['After giving up first blood', (r, A, T) => r.fbTeam && r.fbTeam !== T],
    ['After planting (post-plant)', (r, A, T) => r.plant && r.plant.by && A.tOf(r.plant.by) === T],
    ['When they planted (retake)', (r, A, T) => r.plant && r.plant.by && A.tOf(r.plant.by) !== T],
    ['Attack rounds', (r, A, T) => r.atk === T],
    ['Defense rounds', (r, A, T) => r.atk !== T],
  ];
  const acc = rows.map(() => ({ us: [0, 0], them: [0, 0], ev: [] }));
  games.forEach(({ r: rep, A }) => {
    const T = A.our, O = A.other(T);
    A.info.forEach(ri => rows.forEach(([, f], k) => {
      if (f(ri, A, T, O)) { acc[k].us[1]++; if (ri.w === T) acc[k].us[0]++; else acc[k].ev.push({ id: rep.id, r: ri.i, label: (rep.map || '') + ' ' + (rep.started_at ? fmtDate(rep.started_at) : '') }); }
      if (f(ri, A, O, T)) { acc[k].them[1]++; if (ri.w === O) acc[k].them[0]++; }
    }));
  });
  const pct = ([w, n]) => n ? Math.round(100 * w / n) + '%' : '–';
  return '<div class="card"><h3 style="margin:0 0 4px">Team record across these replays</h3><p class="small muted" style="margin:0 0 8px">How rounds went in each situation, next to the opponents\' record in the same situation. Lost rounds link to the replay.</p><div class="tablewrap"><table class="rp-trec"><thead><tr><th>Situation</th><th class="num">Us</th><th class="num">Won</th><th class="num">Opponents</th><th></th></tr></thead><tbody>' +
    rows.map(([label], k) => { const a = acc[k], us = a.us[1] ? a.us[0] / a.us[1] : null, th = a.them[1] ? a.them[0] / a.them[1] : null;
      const cls = us != null && th != null && a.us[1] >= 5 ? (us - th >= 0.15 ? 'rp-good' : th - us >= 0.15 ? 'rp-bad' : '') : '';
      const groups = new Map(); a.ev.forEach(e => { if (!groups.has(e.id)) groups.set(e.id, { label: e.label, rs: [] }); groups.get(e.id).rs.push(e.r); });
      return '<tr><td>' + label + '</td><td class="num">' + a.us[0] + '/' + a.us[1] + '</td><td class="num ' + cls + '">' + pct(a.us) + '</td><td class="num muted">' + pct(a.them) + ' <span class="small">(' + a.them[0] + '/' + a.them[1] + ')</span></td>' +
        '<td>' + (a.ev.length ? '<details><summary class="small">Lost rounds</summary>' + Array.from(groups.entries()).map(([id, g]) => '<div class="rp-evg"><span class="small muted">' + esc(g.label) + '</span>' + g.rs.map(ri => '<a class="rp-evc" href="#/replays/' + id + '/r' + ri + '/t0">R' + (ri + 1) + '</a>').join('') + '</div>').join('') + '</details>' : '') + '</td></tr>'; }).join('') +
    '</tbody></table></div></div>';
}

// ---- Scouting: everything we have on one opponent, from replays against them and their own games
const RS = { opp: '', map: '', side: 'D' };
async function replayScouting(el) {
  const head = '<div class="page-h"><div><h1>Match replays</h1><p class="muted">Pick an opponent to see their habits from every replay tagged with their name: our games against them, plus their own games pulled from their Riot IDs.</p></div></div>' + rpNav('scout');
  el.innerHTML = head + '<p class="muted">Loading…</p>';
  const [res, maps] = await Promise.all([sb.from('replays').select('id,map,started_at,score,our_team,opponent,kind,their_team,data').order('started_at', { ascending: false }).limit(80), valMaps()]);
  if (res.error) { el.innerHTML = head + empty(/opponent|kind/.test(res.error.message || '') ? 'Scouting needs a database update. Ask your team owner to apply it.' : res.error.message); return; }
  const rows = (res.data || []).filter(r => r.opponent && r.data && r.data.kills);
  const opps = Array.from(new Set(rows.map(r => r.opponent))).sort();
  if (!RS.opp || !opps.includes(RS.opp)) RS.opp = opps[0] || '';
  const scoutForm = isStaff() ? '<details class="card"' + (opps.length ? '' : ' open') + '><summary><b>Scout a team by Riot ID</b> <span class="small muted">pulls their players\' recent games and saves the ones they played together</span></summary>' +
    '<form id="rsform" class="rp-wo" style="margin-top:10px"><input name="opp" placeholder="Team name" maxlength="80" required value="' + esc(RS.opp) + '"><textarea name="ids" rows="3" placeholder="Riot IDs, one per line (Name#TAG)" required></textarea><button class="btn small">Scout</button><span class="small" id="rsstat"></span></form>' +
    '<p class="small muted" style="margin:6px 0 0">To use a game we played against them, open the replay and fill in "Against".</p></details>' : '';
  if (!opps.length) { el.innerHTML = head + scoutForm + empty('No replays are tagged with an opponent yet. Open a replay and fill in "Against", or scout a team by Riot ID.'); rsWire(el); return; }
  let games = rows.filter(r => r.opponent === RS.opp);
  const mapList = Array.from(new Set(games.map(r => r.map).filter(Boolean))).sort();
  if (RS.map && !mapList.includes(RS.map)) RS.map = '';
  games = games.filter(r => !RS.map || r.map === RS.map).map(r => {
    const their = r.kind === 'scout' ? r.their_team : (r.our_team ? (r.data.teams || []).map(x => x.t).find(t => t !== r.our_team) : null);
    return their ? { r, A: rpAnalyze(r.data, their, maps[String(r.map || '').toLowerCase()] || null) } : null;
  }).filter(Boolean);
  const cal = RS.map ? maps[RS.map.toLowerCase()] || null : null;
  const vsUs = games.filter(g => g.r.kind !== 'scout').length;
  const pct = (w, n) => n ? Math.round(100 * w / n) + '%' : '–';
  // comps
  const comps = {}; games.forEach(({ r, A }) => { const c = (r.data.players || []).filter(p => p.t === A.our).map(p => p.a).sort().join(', '); const k = (r.map || '?') + '|' + c; comps[k] = (comps[k] || 0) + 1; });
  // players
  const P = new Map();
  games.forEach(({ r, A }) => A.st.forEach((x, id) => { if (x.p.t !== A.our) return; if (!P.has(id)) P.set(id, { name: x.p.n, agents: {}, n: 0, R: 0, k: 0, d: 0, s: 0, fk: 0, fd: 0, hs: 0, sh: 0, reg: { A: {}, D: {} } });
    const o = P.get(id); o.name = x.p.n; o.n++; o.R += A.R; o.k += x.k; o.d += x.d; o.s += x.s; o.fk += x.fk; o.fd += x.fd; o.hs += x.hs; o.sh += x.hs + x.bs + x.ls; o.agents[x.p.a] = (o.agents[x.p.a] || 0) + 1; }));
  // where each of their players shows up first in a round (earliest recorded spot), by side
  const setups = new Map(), firstFights = [], plants = {}, postPlant = {}, evs = { fb: [] };
  games.forEach(({ r, A }) => {
    const label = (r.map || '') + ' ' + (r.started_at ? fmtDate(r.started_at) : '');
    A.info.forEach(ri => {
      const side = ri.atk === A.our ? 'A' : 'D';
      const ks = A.KR[ri.i] || [];
      const snap = ks[0] && ks[0].t < 45000 ? ks[0] : null;
      if (snap) (snap.pl || []).forEach(p => { if (A.tOf(p[0]) !== A.our) return; const reg = A.region(p[1], p[2]); if (!reg) return;
        if (!setups.has(p[0])) setups.set(p[0], { A: {}, D: {}, nA: 0, nD: 0 }); const s = setups.get(p[0]); s[side][reg] = (s[side][reg] || 0) + 1; });
      if (snap) (snap.pl || []).forEach(p => { if (A.tOf(p[0]) === A.our && setups.has(p[0])) setups.get(p[0])['n' + side]++; });
      if (side === 'A') { const site = ri.plant && ri.plant.by && A.tOf(ri.plant.by) === A.our ? (ri.plant.s || '?') : 'No plant'; const o = plants[site] = plants[site] || { n: 0, w: 0, t: 0 }; o.n++; if (ri.w === A.our) o.w++; if (ri.plant && ri.plant.t) o.t += ri.plant.t;
        if (ri.plant && ri.plant.by && A.tOf(ri.plant.by) === A.our) (ri.plant.pl || []).forEach(p => { if (A.tOf(p[0]) !== A.our) return; const reg = A.region(p[1], p[2]); if (reg) { const k = (ri.plant.s || '?') + '|' + reg; postPlant[k] = (postPlant[k] || 0) + 1; } }); }
    });
    A.duels.filter(d => d.fb).forEach(d => { const won = d.kt === A.our, pos = won ? d.kp : d.vp, en = won ? d.vp : d.kp, side = (won ? d.katk : !d.katk) ? 'A' : 'D';
      if (pos) firstFights.push({ x: pos[0], y: pos[1], ox: en && en[0], oy: en && en[1], k: won, side, fb: true, t: (won ? rpName(A, d.k) + ' got first blood on ' + rpName(A, d.v) : rpName(A, d.v) + ' died first to ' + rpName(A, d.k)) + ' · ' + label + ' R' + (d.r + 1) + ' ' + fmtMs(d.t) });
      evs.fb.push({ id: r.id, r: d.r, t: d.t, label, side, won, who: won ? rpName(A, d.k) : rpName(A, d.v), reg: won ? d.kreg : d.vreg }); });
  });
  const ctl = '<div class="row kmctl" style="margin-bottom:12px"><select id="rso">' + opps.map(o => '<option' + (o === RS.opp ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>' +
    '<select id="rsm"><option value="">All maps</option>' + mapList.map(m => '<option' + (RS.map === m ? ' selected' : '') + '>' + esc(m) + '</option>').join('') + '</select>' +
    '<span class="small muted">' + games.length + ' replay' + (games.length === 1 ? '' : 's') + ' (' + vsUs + ' against us, ' + (games.length - vsUs) + ' of their own games) · ' + games.reduce((s, g) => s + g.A.R, 0) + ' rounds</span></div>';
  const plist = Array.from(P.entries()).sort((a, b) => b[1].n - a[1].n);
  const topRegs = (obj, n) => { const tot = Object.values(obj).reduce((s, x) => s + x, 0); return Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => esc(k) + ' <span class="muted">' + Math.round(100 * v / Math.max(1, n || tot)) + '%</span>').join(', ') || '–'; };
  const ff = firstFights.filter(p => p.side === RS.side);
  el.innerHTML = head + scoutForm + ctl +
    '<div class="card"><h3 style="margin:0 0 8px">Their players</h3><div class="tablewrap"><table><thead><tr><th>Player</th><th>Agents</th><th class="num">Replays</th><th class="num">K/D</th><th class="num">ACS</th><th class="num">HS %</th><th class="num">First kills–deaths</th><th>Where they start on defense</th><th>Where they start on attack</th></tr></thead><tbody>' +
      plist.map(([id, o]) => { const s = setups.get(id) || { A: {}, D: {}, nA: 0, nD: 0 };
        return '<tr><td><b>' + esc(o.name) + '</b></td><td class="small">' + esc(Object.entries(o.agents).sort((a, b) => b[1] - a[1]).map(([a2, n]) => a2 + (n > 1 ? ' ×' + n : '')).join(', ')) + '</td><td class="num">' + o.n + '</td><td class="num">' + (o.k / Math.max(1, o.d)).toFixed(2) + '</td><td class="num">' + Math.round(o.s / Math.max(1, o.R)) + '</td><td class="num">' + pct(o.hs, o.sh) + '</td><td class="num">' + o.fk + '–' + o.fd + '</td>' +
          '<td class="small">' + topRegs(s.D, s.nD) + '</td><td class="small">' + topRegs(s.A, s.nA) + '</td></tr>'; }).join('') +
    '</tbody></table></div><p class="small muted" style="margin:8px 0 0">"Where they start" is each player\'s spot at the first recorded moment of a round (the first kill, if it happens in the first 45 s), as a share of those rounds.' + (RS.map ? '' : ' Pick a map for spots that mean something.') + '</p></div>' +
    '<div class="card"><div class="row spread"><h3 style="margin:0">First fights</h3><div class="row" style="gap:6px">' + [['D', 'On defense'], ['A', 'On attack']].map(([k, l]) => '<button class="btn small ' + (RS.side === k ? '' : 'ghost') + '" data-rss="' + k + '">' + l + '</button>').join('') + '</div></div>' +
      '<div class="kgrid" style="margin-top:10px"><div>' + (RS.map ? killMapHtml(cal, ff, { lines: true, heat: true }) + killLegend() : '<p class="small muted">Pick a map to see where their first fights happen.</p>') + '</div><div>' +
      '<div class="mini-kpis" style="grid-template-columns:repeat(2,1fr)">' + kpi(ff.filter(p => p.k).length + '–' + ff.filter(p => !p.k).length, 'First fights won–lost') + kpi(pct(ff.filter(p => p.k).length, ff.length), 'First fight win %') + '</div>' +
      (() => { const by = {}; evs.fb.filter(e => e.side === RS.side && e.reg).forEach(e => { const o = by[e.reg] = by[e.reg] || { w: 0, l: 0, who: {} }; e.won ? o.w++ : o.l++; o.who[e.who] = (o.who[e.who] || 0) + 1; });
        const list = Object.entries(by).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l)).slice(0, 8);
        return list.length ? '<h3 style="margin:12px 0 6px">Where their first fights are</h3><div class="tablewrap"><table><thead><tr><th>Position</th><th class="num">W–L</th><th>Who</th></tr></thead><tbody>' + list.map(([k, o]) => '<tr><td>' + esc(k) + '</td><td class="num">' + o.w + '–' + o.l + '</td><td class="small">' + esc(Object.entries(o.who).sort((a, b) => b[1] - a[1]).map(([n, c]) => n + (c > 1 ? ' ×' + c : '')).join(', ')) + '</td></tr>').join('') + '</tbody></table></div>' : ''; })() +
      '</div></div></div>' +
    '<div class="rp-findgrid"><div class="card"><h3 style="margin:0 0 8px">Their attack: where they plant</h3><div class="tablewrap"><table><thead><tr><th>Site</th><th class="num">Rounds</th><th class="num">Won</th><th class="num">Avg plant time</th></tr></thead><tbody>' +
      Object.entries(plants).sort((a, b) => b[1].n - a[1].n).map(([k, o]) => '<tr><td>' + esc(k) + '</td><td class="num">' + o.n + '</td><td class="num">' + pct(o.w, o.n) + '</td><td class="num">' + (k !== 'No plant' && o.n ? fmtMs(o.t / o.n) : '–') + '</td></tr>').join('') + '</tbody></table></div></div>' +
      '<div class="card"><h3 style="margin:0 0 8px">After they plant: where they play</h3>' + (Object.keys(postPlant).length ? '<div class="tablewrap"><table><thead><tr><th>Site</th><th>Position</th><th class="num">Times</th></tr></thead><tbody>' +
        Object.entries(postPlant).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, n]) => { const [s2, reg] = k.split('|'); return '<tr><td>' + esc(s2) + '</td><td>' + esc(reg) + '</td><td class="num">' + n + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="small muted">No plants with recorded positions yet.</p>') + '</div></div>' +
    '<div class="card"><h3 style="margin:0 0 8px">Comps</h3><div class="tablewrap"><table><thead><tr><th>Map</th><th>Agents</th><th class="num">Times</th></tr></thead><tbody>' +
      Object.entries(comps).sort((a, b) => b[1] - a[1]).map(([k, n]) => { const [m, c] = k.split('|'); return '<tr><td>' + esc(m) + '</td><td>' + esc(c) + '</td><td class="num">' + n + '</td></tr>'; }).join('') + '</tbody></table></div></div>' +
    (games.length ? rpTeamRecord(games).replace('Team record across these replays', 'Their record by situation').replace('<th class="num">Us</th>', '<th class="num">Them</th>').replace('<th class="num">Opponents</th>', '<th class="num">Their opponents</th>') : '') +
    '<div class="card"><h3 style="margin:0 0 8px">Replays used</h3>' + games.map(({ r }) => '<a class="rp-evc" href="#/replays/' + r.id + '">' + esc((r.map || '') + ' ' + (r.started_at ? fmtDate(r.started_at) : '') + (r.kind === 'scout' ? ' · their game' : ' · vs us')) + '</a>').join(' ') + '</div>';
  $('#rso', el).onchange = e => { RS.opp = e.target.value; RS.map = ''; replayScouting(el); };
  $('#rsm', el).onchange = e => { RS.map = e.target.value; replayScouting(el); };
  $$('[data-rss]', el).forEach(b => b.onclick = () => { RS.side = b.dataset.rss; replayScouting(el); });
  rsWire(el);
}
function rsWire(el) {
  const f = $('#rsform', el); if (!f) return;
  f.onsubmit = async e => { e.preventDefault(); const st = $('#rsstat', el);
    const ids = f.ids.value.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
    st.textContent = 'Pulling their games from Riot… (up to a minute)';
    try { const r = await riotCall({ action: 'scout', opponent: f.opp.value.trim(), riot_ids: ids }); RS.opp = f.opp.value.trim(); RS.map = '';
      st.textContent = 'Saved ' + (r.replays_saved || 0) + ' of their games as replays.'; setTimeout(() => replayScouting(el), 600); }
    catch (err) { st.textContent = err.message; } };
}

// what happened on the last "Update Riot stats": who updated, who failed and why, who hasn't linked a Riot ID
function rsSyncReport(r) {
  if (!r || !Array.isArray(r.results)) return '';
  const ok = r.results.filter(x => x.ok), bad = r.results.filter(x => !x.ok), nl = r.not_linked || [];
  const who = x => '<b>' + esc(x.name) + '</b>' + (x.riot_id ? ' <span class="muted">' + esc(x.riot_id) + '</span>' : '');
  return '<div class="rs-report">' +
    (ok.length ? '<p class="small">Updated: ' + ok.map(x => who(x) + ' <span class="muted">(' + x.games + ' game' + (x.games === 1 ? '' : 's') + ')</span>').join(', ') + '</p>' : '') +
    (bad.length ? '<p class="small rs-bad">Couldn\'t update: ' + bad.map(x => who(x) + ': ' + esc(x.error || 'unknown error')).join('; ') + '</p>' : '') +
    (nl.length ? '<p class="small muted">No Riot ID linked: ' + nl.map(esc).join(', ') + '. They can link it on My stats, or a coach can add it in <a href="#/coach/members">Coach panel → Members</a> with the Riot ID button.</p>' : '') +
    '</div>';
}
// ---- Add a VOD by YouTube / Twitch link (for VODs people already uploaded somewhere)
function vodSourceTabs(mode, staff) {
  return '<div class="tabs vod-src"><a href="#" data-vsrc="file" class="' + (mode === 'file' ? 'active' : '') + '">' + (staff ? 'Upload a file' : 'Upload a file') + '</a><a href="#" data-vsrc="link" class="' + (mode === 'link' ? 'active' : '') + '">Paste a YouTube link</a></div>';
}
function wireVodSourceTabs(m, staff) {
  $$('[data-vsrc]', m).forEach(a => a.onclick = e => { e.preventDefault(); if (a.classList.contains('active')) return; closeModal();
    if (a.dataset.vsrc === 'link') vodLinkModal(staff); else if (staff) vodUploadModal(); else playerVodModal(); });
}
function vodLinkModal(staff) {
  if (!S.me || !S.me.team_id || !S.me.approved) { toast('Join your team before adding VODs'); return; }
  const types = staff ? ['Scrim', 'Official match', 'Practice', 'Pro reference'] : ['Ranked', 'Scrim', 'Official match', 'Practice'];
  openModal('<div class="vod-upload-modal"><div class="eyebrow">' + (staff ? 'ADD A VOD' : 'MY VODS') + '</div><h2>' + (staff ? 'Add a VOD' : 'Add a VOD') + '</h2>' + vodSourceTabs('link', staff) +
    '<p class="muted small">Paste the link to a VOD that\'s already on YouTube (or a Twitch past broadcast). It plays right here, and notes jump to the exact moment. ' + (staff ? 'It stays coach-only until you share it with players.' : 'Only you and your coaches can see it.') + ' Unlisted YouTube videos work; private ones won\'t play.</p><form id="vodlinkf" class="stack">' +
    '<label class="f"><span>YouTube or Twitch link *</span><input name="url" type="url" required maxlength="500" placeholder="https://www.youtube.com/watch?v=… or https://youtu.be/…"></label>' +
    '<div id="vodlinkprev" class="vod-link-prev"></div>' +
    '<label class="f"><span>Title</span><input name="title" maxlength="120" placeholder="e.g. Scrim vs Ghost Gaming on Haven"></label>' +
    '<div class="vod-form-grid"><label class="f"><span>Type</span><select name="type">' + types.map(t => '<option>' + t + '</option>').join('') + '</select></label><label class="f"><span>Map</span><input name="map" maxlength="40" placeholder="Haven"></label></div>' +
    '<div class="vod-form-grid"><label class="f"><span>Date played</span><input type="date" name="date" value="' + todayISO() + '"></label><label class="f"><span>Opponent (optional)</span><input name="opponent" maxlength="80"></label></div>' +
    '<label class="f"><span>Whose POV (optional)</span><input name="pov" maxlength="40" placeholder="Player IGN" value="' + (staff ? '' : esc(S.me.ign || nameOf(S.me) || '')) + '"></label>' +
    '<div class="row"><button class="btn" type="submit">Add VOD</button><button class="btn ghost" type="button" data-close>Cancel</button></div></form></div>', m => {
    wireVodSourceTabs(m, staff);
    const f = $('#vodlinkf', m), prev = $('#vodlinkprev', m);
    const check = () => { const vi = videoInfo(f.url.value.trim()); const ok = vi && (vi.kind === 'yt' || vi.kind === 'tw');
      prev.innerHTML = !f.url.value.trim() ? '' : ok ? thumbHtml(vi) + '<span class="small muted">' + (vi.kind === 'yt' ? 'YouTube video found' : 'Twitch video found') + (vi.t ? ' · starts at ' + fmtTs(vi.t) : '') + '</span>' : '<span class="small rs-bad">That doesn\'t look like a YouTube or Twitch video link.</span>'; return ok; };
    f.url.oninput = check;
    f.onsubmit = async e => {
      e.preventDefault();
      if (!check()) { toast('Paste a YouTube or Twitch video link'); return; }
      const b = $('button[type="submit"]', f); b.disabled = true; b.textContent = 'Adding…';
      const { data, error } = await sb.rpc('add_vod_link', { p_url: videoInfo(f.url.value.trim()).url, p_title: f.title.value.trim() || null, p_type: f.type.value, p_map: f.map.value.trim() || null, p_date: f.date.value || null, p_pov: f.pov.value.trim() || null, p_opponent: f.opponent.value.trim() || null });
      if (error) { b.disabled = false; b.textContent = 'Add VOD'; toast(/add_vod_link/.test(error.message || '') ? 'Adding VODs by link isn\'t switched on yet. Ask your coach.' : error.message, 8000); return; }
      S.cache = {}; closeModal(); toast('VOD added. Press play and add notes as you watch.');
      location.hash = '#/reviews/' + data; render();
    };
  });
}
// ---- Player stats for a VOD: from Riot's match data, or read off the end-of-game scoreboard in an uploaded video.
// Saved rows go into player_stats tied to the VOD, so each player's stats and the leaderboard grow as VODs are added.
const VOD_STAT_SOURCES = ['Riot API (VOD)', 'VOD scoreboard'];
async function vodStatsTools(el, r, vi, job, saved, seek) {
  const host = $('.vcol', el); if (!host) return;
  const box = document.createElement('div'); box.id = 'vstats'; host.appendChild(box);
  const isFile = !!(r.vod && String(r.vod).startsWith('storage://'));
  const team = await teamPlayers().catch(() => ({ players: [] }));
  const roster = team.players.filter(p => p.ign || p.name);
  const fromVod = (saved || []).filter(x => VOD_STAT_SOURCES.includes(x.source));
  const src = fromVod[0] ? fromVod[0].source : (saved || []).length ? (saved[0].source || 'Riot') : null;
  let games = null, mode = null, deepDone = false, deepNote = '';
  const guess = name => { const n = normName(String(name || '').split('#')[0]); if (!n) return '';
    const p = roster.find(x => normName(x.ign) === n || normName(x.name) === n || (x.riot_id && normName(String(x.riot_id).split('#')[0]) === n));
    return p ? (p.ign || p.name) : ''; };
  const sb0 = job && job.result && job.result.scoreboard, rows0 = job && job.result && Array.isArray(job.result.player_performance) ? job.result.player_performance : [];
  const reading = job && job.status === 'processing' && /scoreboard/.test(job.stage || '');
  const num = (v) => v == null || v === '' ? '' : String(v);
  const draw = () => {
    const status = src ? '<p class="small" style="margin:0 0 10px"><span class="pill green">Stats saved</span> ' + (saved || []).length + ' players from ' + esc(src === 'VOD scoreboard' ? 'the video\'s scoreboard' : 'Riot\'s match data') + '. They count in each player\'s stats and the leaderboard. Adding them again replaces them.</p>'
      : '<p class="small muted" style="margin:0 0 10px">Save this game\'s stats once and they add to each player\'s stats and the leaderboard.</p>';
    let riot = '<div class="vs-sec"><b>From Riot\'s match data</b> <span class="small muted">Exact numbers. Works when a player with a linked Riot ID was in the game.</span>';
    if (mode === 'riot' && games) riot += games.length ? '<div class="row" style="gap:8px;margin-top:8px"><select id="vsgame" style="flex:1">' + games.map(g => '<option value="' + esc(g.match_id) + '">' + esc((g.likely ? '★ ' : '') + [fmtDate(g.date), g.map, ({ competitive: 'Competitive', unrated: 'Unrated', premier: 'Premier', custom: 'Scrim / custom', swiftplay: 'Swiftplay' })[g.queue] || g.queue, g.score && g.score[0] != null ? g.score[0] + '–' + g.score[1] : '', (g.older ? 'older game' : g.players + ' of ours')].filter(Boolean).join(' · ')) + '</option>').join('') + '</select><button class="btn small" id="vsriotgo">Add stats</button></div><p class="small muted" style="margin:6px 0 0">★ = same day' + (r.map ? ' and map' : '') + ' as this VOD.</p>'
      : '<p class="small muted" style="margin:8px 0 0">No Riot games found for your linked players. Players need to link their Riot ID and update their stats first.</p>';
    if (mode === 'riot' && games) riot += deepDone ? '<p class="small muted" style="margin:6px 0 0">Searched each linked player\'s older scrims and Premier games too' + (deepNote ? ' (' + esc(deepNote) + ')' : '') + '.</p>'
      : '<p class="small" style="margin:6px 0 0">Don\'t see it? <a href="#" id="vsdeep">Search older scrims and Premier games</a> <span class="muted">(takes up to a minute)</span></p>';
    else riot += '<div style="margin-top:8px"><button class="btn small ghost" id="vsriot">Find the game</button></div>';
    riot += '</div>';
    let board = '<div class="vs-sec"><b>From the video\'s scoreboard</b> <span class="small muted">' + (isFile ? 'AI reads the end-of-game scoreboard. Check the numbers before saving.' : 'Only works on uploaded video files. YouTube and Twitch don\'t let apps read their videos, so use Riot\'s match data for this VOD.') + '</span>';
    if (isFile) {
      if (reading) board += '<p class="small" style="margin:8px 0 0">Reading the scoreboard… this takes a few minutes. <button class="btn small ghost" id="vscheck">Check now</button></p>';
      else if (rows0.length) {
        board += (sb0 && sb0.timestamp_seconds != null ? '<p class="small muted" style="margin:6px 0">Scoreboard at <a href="#" id="vsts">' + fmtTs(sb0.timestamp_seconds) + '</a>' + (sb0.team_a_score != null ? ' · final ' + esc((sb0.team_a_name || 'Team A') + ' ' + sb0.team_a_score + '–' + sb0.team_b_score + ' ' + (sb0.team_b_name || 'Team B')) : '') + '</p>' : '') +
          '<div class="tablewrap"><table class="vs-tbl"><thead><tr><th>Read as</th><th>Player</th><th>Agent</th><th class="num">ACS</th><th class="num">K</th><th class="num">D</th><th class="num">A</th><th class="num">FK</th><th class="num">FD</th><th class="num">HS kills</th></tr></thead><tbody>' +
          rows0.map((x, i) => { const g = guess(x.player);
            return '<tr data-vsr="' + i + '"><td><b>' + esc(x.player || '?') + '</b><div class="small muted">' + esc([x.team, x.confidence && x.confidence !== 'high' ? x.confidence + ' confidence' : ''].filter(Boolean).join(' · ')) + '</div></td>' +
              '<td><select data-f="player"><option value="">Skip (not ours)</option>' + roster.map(p => { const n = p.ign || p.name; return '<option' + (n === g ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '</select></td>' +
              '<td><input data-f="agent" value="' + esc(x.agent || '') + '" style="width:80px"></td>' +
              ['acs', 'kills', 'deaths', 'assists', 'first_kills', 'first_deaths', 'hs_kills'].map(k => '<td class="num"><input data-f="' + k + '" inputmode="numeric" value="' + esc(num(x[k])) + '" style="width:48px"></td>').join('') + '</tr>'; }).join('') +
          '</tbody></table></div><div class="row" style="gap:8px;margin-top:8px"><button class="btn small" id="vssave">Save to player stats</button><button class="btn small ghost" id="vsread">Read again</button></div>';
      } else board += '<div style="margin-top:8px"><button class="btn small ghost" id="vsread">Read the scoreboard</button></div>';
    }
    board += '</div>';
    box.innerHTML = panel('Get player stats', '', status + riot + board);
    if ($('#vsts', box)) $('#vsts', box).onclick = e => { e.preventDefault(); seek(sb0.timestamp_seconds); };
    if ($('#vsriot', box)) $('#vsriot', box).onclick = async () => { const b = $('#vsriot', box); b.disabled = true; b.textContent = 'Looking…';
      try { const res = await riotCall({ action: 'vod_riot_games', review_id: r.id }); games = res.games || []; mode = 'riot'; draw(); } catch (err) { toast(err.message, 8000); b.disabled = false; b.textContent = 'Find the game'; } };
    if ($('#vsdeep', box)) $('#vsdeep', box).onclick = async e => { e.preventDefault(); const a = $('#vsdeep', box); a.textContent = 'Searching…'; a.style.pointerEvents = 'none';
      try { const res = await riotCall({ action: 'vod_riot_games', review_id: r.id, deep: true }); games = res.games || []; deepDone = true;
        const er = res.deep && res.deep.errors || []; deepNote = er.length ? er.length + ' lookup' + (er.length === 1 ? '' : 's') + ' failed' : ''; draw(); }
      catch (err) { toast(err.message, 8000); a.textContent = 'Search older scrims and Premier games'; a.style.pointerEvents = ''; } };
    if ($('#vsriotgo', box)) $('#vsriotgo', box).onclick = async () => { const b = $('#vsriotgo', box); b.disabled = true; b.textContent = 'Adding…';
      try { const res = await riotCall({ action: 'vod_riot_stats', review_id: r.id, match_id: $('#vsgame', box).value });
        toast('Stats added for ' + (res.players || []).join(', ') + (res.replay ? ' · 2D replay added too' : ''), 7000); S.cache = {}; render(); }
      catch (err) { toast(err.message, 8000); b.disabled = false; b.textContent = 'Add stats'; } };
    if ($('#vsread', box)) $('#vsread', box).onclick = async () => { const b = $('#vsread', box); b.disabled = true; b.textContent = 'Starting…';
      try { const { data, error } = await sb.functions.invoke('youtube-vod-ingest', { body: { action: 'read_scoreboard', review_id: r.id } });
        if (error) { let m = error.message; try { const j = await error.context.json(); if (j && j.error) m = j.error; } catch (e) { /* keep */ } throw new Error(m); }
        if (data && data.error) throw new Error(data.error);
        toast('Reading the scoreboard. Check back in a few minutes.', 7000); S.cache = {}; render(); }
      catch (err) { toast(err.message, 9000); b.disabled = false; b.textContent = 'Read the scoreboard'; } };
    if ($('#vscheck', box)) $('#vscheck', box).onclick = async () => { const b = $('#vscheck', box); b.disabled = true; b.textContent = 'Checking…';
      try { const { data } = await sb.functions.invoke('youtube-vod-ingest', { body: { action: 'poll_upload_analysis', review_id: r.id } });
        if (data && data.status === 'completed') toast('Scoreboard read. Check the numbers, then save.'); else if (data && data.status === 'failed') toast(data.error || 'Couldn\'t read the scoreboard', 8000); else toast('Still reading…');
        S.cache = {}; render(); } catch (err) { toast(err.message); b.disabled = false; b.textContent = 'Check now'; } };
    if ($('#vssave', box)) $('#vssave', box).onclick = async () => {
      const R = sb0 && sb0.team_a_score != null && sb0.team_b_score != null ? Number(sb0.team_a_score) + Number(sb0.team_b_score) : null;
      const toN = v => { const n = parseInt(String(v).trim(), 10); return isNaN(n) ? null : n; };
      const out = $$('[data-vsr]', box).map(tr => { const g = k => $('[data-f="' + k + '"]', tr).value; const player = g('player'); if (!player) return null;
        const k = toN(g('kills')), d = toN(g('deaths')), hs = toN(g('hs_kills')), acs = toN(g('acs'));
        return { team_id: S.me.team_id, date: r.date || todayISO(), map: r.map || (sb0 && sb0.map) || null, player, agent: g('agent').trim() || null, rounds: R, kills: k, deaths: d, assists: toN(g('assists')),
          kd: k != null && d != null ? (d ? +(k / d).toFixed(2) : k) : null, first_kills: toN(g('first_kills')), first_deaths: toN(g('first_deaths')), hs_kills: hs, hs_kill_pct: hs != null && k ? +(hs / k).toFixed(3) : null,
          source: 'VOD scoreboard', review_id: r.id, notes: (acs != null ? 'ACS ' + acs + ' · ' : '') + 'read from the VOD scoreboard' }; }).filter(Boolean);
      if (!out.length) { toast('Pick which of your players each row is first'); return; }
      const dup = out.map(x => x.player).filter((x, i, a) => a.indexOf(x) !== i); if (dup.length) { toast(dup[0] + ' is picked twice'); return; }
      const b = $('#vssave', box); b.disabled = true; b.textContent = 'Saving…';
      try { for (const x of fromVod) await db.remove('player_stats', x.id); await db.insert('player_stats', out);
        toast('Saved stats for ' + out.map(x => x.player).join(', ')); S.cache = {}; render(); }
      catch (err) { toast('Couldn\'t save: ' + err.message, 8000); b.disabled = false; b.textContent = 'Save to player stats'; }
    };
  };
  draw();
}
// plain-English upload errors; the common one is the storage plan's per-file size cap
function vodUploadErr(err) {
  const m = String((err && err.message) || err || 'Unknown error');
  if (/413|Maximum size exceeded|exceeded the maximum allowed size|Payload too large/i.test(m))
    return 'That video is bigger than your team\'s storage allows per file (the Free storage plan caps uploads at 50 MB). Upload it to YouTube as unlisted and use "Paste a YouTube link" instead, or ask your coach about raising the limit.';
  return 'Couldn\'t upload the VOD: ' + m;
}
// expose pure helpers for tests
window.__TEAMHUB__ = { vrfMatchId: vrfMatchId, rpAnalyze: rpAnalyze, goalValue: goalValue, tryAvg: tryAvg, compStats: compStats, lineChart: lineChart, teamAnalytics: teamAnalytics, playerAnalytics: playerAnalytics, buildInsights: buildInsights, makePracticePlan: makePracticePlan, metricValue: metricValue, md: md, planImport: planImport, mergeWork: mergeWork, coerce: coerce, compAnalysis: compAnalysis, calcStreak: calcStreak, parseCSV: parseCSV, TABLES: TABLES, normName: normName };

if (!window.__TEAMHUB_NO_BOOT__) boot();
})();

