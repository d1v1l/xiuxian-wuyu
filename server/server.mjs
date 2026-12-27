// 修仙联机 H5 · 权威服务端 v2（零第三方依赖，HTTP + RFC6455 WebSocket + 云存档 + 任务）
process.env.NODE_USE_ENV_PROXY = '1';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(DIR, '..');
const PUBLIC = path.join(ROOT, 'public');
const STAGING = path.join(ROOT, 'staging');
const CFG = JSON.parse(await fs.readFile(path.join(DIR, 'config.json'), 'utf8'));
const SAVE_FILE = path.join(DIR, CFG.save.file);

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const realmOf = lv => Math.floor(lv / CFG.subLevels);
const subOf = lv => lv % CFG.subLevels;
// 经验曲线按「大境界」指数缩放，避免 162 级全局指数导致后期天文数字
const expLevel = g => Math.round(CFG.expBase * Math.pow(CFG.expRealmRatio, g));
const subNeed = (g, s) => Math.round(expLevel(g) * CFG.expLevelMul * (1 + CFG.expSubStep * s));
const expTotal = lv => { let sum = 0; for (let i = 0; i < lv; i++) sum += subNeed(realmOf(i), subOf(i)); return sum; };
const dayKey = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const monthKey = () => dayKey().slice(0, 7);

// 宏大世界：4800×3200 分区大地图，三档锚点（主地标 / 中距地标 / 近距资源）与确定性障碍
const W = CFG.world.width, H = CFG.world.height, CX = CFG.world.centerX, CY = CFG.world.centerY;
// 出生点在主地标西南侧，保证 30 秒内看到主地标且不站在地标模型内
const SPAWN_X = CX - 340, SPAWN_Y = CY + 280;
const seeded = seed => { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };
const LANDMARKS = (() => {
  const out = {};
  for (const m of CFG.maps) {
    const def = CFG.landmarks[String(m.id)] || CFG.landmarks['0'];
    const r = seeded(CFG.obstacles.seed + m.id * 977);
    const list = [{ name: def.main, x: CX, y: CY, main: true, r: 240 }];
    const dirs = [[-1,-1],[1,-1],[-1,1],[1,1]];
    def.subs.forEach((name, i) => {
      const [dx, dy] = dirs[i];
      list.push({ name, x: Math.round(CX + dx * (1050 + r() * 550)),
        y: Math.round(CY + dy * (680 + r() * 360)), main: false, r: 150 });
    });
    out[m.id] = list;
  }
  return out;
})();
const OBSTACLES = (() => {
  const O = CFG.obstacles;
  const out = {};
  for (const m of CFG.maps) {
    const r = seeded(O.seed + m.id * 313);
    const list = [];
    const clear = LANDMARKS[m.id];
    for (let i = 0; i < O.count * 20 && list.length < O.count; i++) {
      const x = 140 + r() * (W - 280), y = 140 + r() * (H - 280);
      const rad = O.minRadius + r() * (O.maxRadius - O.minRadius);
      if (clear.some(l => Math.hypot(l.x - x, l.y - y) < l.r + rad + 70)) continue;
      if (list.some(o => Math.hypot(o.x - x, o.y - y) < 260)) continue;
      list.push({ x: Math.round(x), y: Math.round(y), r: Math.round(rad) });
    }
    out[m.id] = list;
  }
  return out;
})();
const MONSTER_FORMS = {
  0: ['forestDeer','forestTreant'],
  1: ['desertScorpion','desertGuard'],
  2: ['oceanSerpent','oceanCrab'],
  3: ['mountainCrane','mountainGolem'],
  4: ['immortalSoldier','immortalQilin'],
  5: ['cityWraith','cityWraith'],
  6: ['zombie','zombie'],
  7: ['crystalBeast','crystalBeast'],
};
const BOSS_TITLE = { 0:'木妖王', 1:'沙王', 2:'渊蛟王', 3:'山君', 4:'天将', 5:'异变体', 6:'尸王', 7:'晶兽王' };

const players = new Map();
const monsters = [];
const boxes = [];
const pets = [];
let activeEvent = null;
let aiText = '天地异动，道友留意！';
let seq = 1;
const uid = p => p + (seq++);

// ---- 轻量埋点：只记聚合数字与匿名统计，不收集任何个人身份信息 ----
const STATS_FILE = path.join(DIR, 'data/stats.json');
const stats = {
  bootAt: Date.now(), pageViews: 0, sessions: 0, uniqueTokens: 0,
  totalKills: 0, totalBoxes: 0, totalTribs: 0, totalTribOk: 0, deaths: 0,
  peakOnline: 0, duration: { n: 0, sumSec: 0, b10: 0, b60: 0, b300: 0, b900: 0 },
  funnel: { moved: 0, killed: 0, opened: 0, trib: 0, realm2: 0 },
  levelHist: {},
};
const seenTokens = new Set();
try { const raw = await fs.readFile(STATS_FILE, 'utf8'); Object.assign(stats, JSON.parse(raw)); stats.bootAt = Date.now(); } catch {}
let statsDirty = false;
async function persistStats() {
  if (!statsDirty) return; statsDirty = false;
  try { await fs.mkdir(path.dirname(STATS_FILE), { recursive: true });
    await fs.writeFile(STATS_FILE, JSON.stringify(stats), 'utf8'); } catch {}
}
setInterval(persistStats, 10000);
function statExit(p) {
  const st = p._stat; if (!st) return;
  const sec = Math.max(0, Math.round((Date.now() - st.startAt) / 1000));
  const d = stats.duration; d.n++; d.sumSec += sec;
  if (sec < 10) d.b10++; else if (sec < 60) d.b60++; else if (sec < 300) d.b300++; else if (sec < 900) d.b900++;
  if (st.moved > 0.3) stats.funnel.moved++;
  if (st.kills > 0) stats.funnel.killed++;
  if (st.boxes > 0) stats.funnel.opened++;
  if (st.tribs > 0) stats.funnel.trib++;
  if (p.level >= 9) stats.funnel.realm2++;
  statsDirty = true;
}

// ---- 云存档 ----
let saves = new Map();
try {
  const raw = await fs.readFile(SAVE_FILE, 'utf8');
  const arr = JSON.parse(raw);
  if (Array.isArray(arr)) saves = new Map(arr.map(s => [s.token, s]));
} catch { /* 首次启动无存档 */ }
let saveDirty = false;
async function persistSaves() {
  if (!saveDirty) return;
  saveDirty = false;
  try {
    await fs.mkdir(path.dirname(SAVE_FILE), { recursive: true });
    const tmp = SAVE_FILE + '.tmp';
    await fs.writeFile(tmp, JSON.stringify([...saves.values()]), 'utf8');
    await fs.rename(tmp, SAVE_FILE);
  } catch (e) { console.error('save failed', e.message); }
}
setInterval(persistSaves, CFG.save.saveIntervalMs);
process.on('SIGINT', () => { persistSaves().finally(() => process.exit(0)); });

function sendJson(res, status, obj) {
  const b = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(b) });
  res.end(b);
}

// ---- 最小 WebSocket 服务端 ----
const sockets = new Map();
function wsSend(ws, obj) {
  if (!ws || ws.destroyed) return;
  const data = Buffer.from(JSON.stringify(obj));
  const len = data.length;
  let head;
  if (len < 126) head = Buffer.from([0x81, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0]=0x81; head[1]=126; head.writeUInt16BE(len,2); }
  else { head = Buffer.alloc(10); head[0]=0x81; head[1]=127; head.writeBigUInt64BE(BigInt(len),2); }
  ws.write(Buffer.concat([head, data]));
}
function broadcast(obj) { for (const ws of sockets.keys()) wsSend(ws, obj); }

function handleFrame(ws, buf) {
  let off = 0;
  while (off + 2 <= buf.length) {
    const b0 = buf[off], b1 = buf[off + 1];
    const opcode = b0 & 0x0f, masked = !!(b1 & 0x80);
    let len = b1 & 0x7f, p = off + 2;
    if (len === 126) { if (p + 2 > buf.length) break; len = buf.readUInt16BE(p); p += 2; }
    else if (len === 127) { if (p + 8 > buf.length) break; len = Number(buf.readBigUInt64BE(p)); p += 8; }
    const mask = masked ? buf.subarray(p, p + 4) : null;
    if (masked) p += 4;
    if (p + len > buf.length) break;
    let payload = buf.subarray(p, p + len);
    if (masked) { payload = Buffer.from(payload); for (let i=0;i<payload.length;i++) payload[i] ^= mask[i&3]; }
    off = p + len;
    if (opcode === 8) { ws.end(); return buf.length; }
    if (opcode === 9) { ws.write(Buffer.from([0x8a, 0])); continue; }
    if (opcode === 1) {
      try { onMessage(ws, JSON.parse(payload.toString('utf8'))); } catch (e) { wsSend(ws, { t:'err', msg: e.message }); }
    }
  }
  return off;
}

const gzCache = new Map();
const MIME = { '.html':'text/html; charset=utf-8', '.js':'application/javascript; charset=utf-8',
  '.mjs':'application/javascript; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.json':'application/json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp' };

const server = http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  try {
    if (p === '/') { stats.pageViews++; statsDirty = true; }   // 落地页访问量：PV→进局 转化
    if (p === '/api/health') {
      return sendJson(res, 200, { ok:true, players: players.size, saves: saves.size, monsters: monsters.length,
        elites: monsters.filter(m => m.elite).length,
        boxes: boxes.length, event: activeEvent?.id || null, realms: CFG.realms.length, maps: CFG.maps.length });
    }
    if (p === '/api/public-config') {
      return sendJson(res, 200, { realms: CFG.realms, subLevels: CFG.subLevels, maps: CFG.maps,
        classes: CFG.classes, pills: CFG.pills, equipTiers: CFG.equipTiers, events: CFG.events,
        combat: CFG.combat, collision: CFG.collision, tasks: CFG.tasks, slotNames: CFG.slotNames,
        economy: CFG.economy, eventDurationMs: CFG.eventDurationMs, obstacles: OBSTACLES,
        landmarks: LANDMARKS, world: CFG.world, skills: CFG.skills, rarities: CFG.rarities,
        affixes: CFG.affixes, perks: CFG.perks, skillUnlock: CFG.skillUnlock, offline: CFG.offline,
        expBase: CFG.expBase, expRealmRatio: CFG.expRealmRatio, expLevelMul: CFG.expLevelMul, expSubStep: CFG.expSubStep,
        tribulationStart: CFG.tribulationStart, tribulationStep: CFG.tribulationStep, tribulationFailBonus: CFG.tribulationFailBonus });
    }
    if (p === '/api/leaderboard') return sendJson(res, 200, { list: leaderboard(50) });
    if (p === '/api/stats') {
      const d = stats.duration;
      return sendJson(res, 200, { ...stats, bootAt: stats.bootAt, uptimeSec: Math.round((Date.now() - stats.bootAt) / 1000),
        avgSec: d.n ? Math.round(d.sumSec / d.n) : 0, online: players.size });
    }
    const isStaging = p.startsWith('/staging/');
    const rel = isStaging ? p.slice('/staging/'.length) : (p === '/' ? 'game3d.html' : p.replace(/^\/+/, ''));
    if (rel && !rel.includes('..')) {
      const filePath = path.join(isStaging ? STAGING : PUBLIC, rel);
      const data = await fs.readFile(filePath);
      const type = MIME[path.extname(rel)] || 'application/octet-stream';
      const wantGz = /\.(html|js|mjs|css|json|svg|glb|gltf|txt)$/i.test(rel) && /gzip/.test(String(req.headers['accept-encoding'] || ''));
      if (wantGz) {
        const ck = filePath + ':' + data.length;
        let c = gzCache.get(ck);
        if (!c) { c = zlib.gzipSync(data, { level: 6 }); gzCache.set(ck, c); }
        res.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'gzip', 'Content-Length': c.length,
          'Cache-Control': 'no-store', 'Vary': 'Accept-Encoding' });
        return res.end(c);
      }
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': 'no-store' });
      return res.end(data);
    }
    sendJson(res, 404, { error: 'not found' });
  } catch { sendJson(res, 404, { error: 'not found' }); }
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) return socket.destroy();
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  let buf = Buffer.alloc(0);
  socket.on('data', c => { buf = Buffer.concat([buf, c]); buf = buf.subarray(handleFrame(socket, buf)); });
  socket.on('error', () => {});
  socket.on('close', () => {
    const p = [...players.values()].find(x => x.ws === socket);
    if (p) { statExit(p); savePlayer(p); players.delete(p.id); broadcast({ t:'leave', id:p.id }); }
    sockets.delete(socket);
  });
  sockets.set(socket, { ws: socket, winStart: Date.now(), winCount: 0 });
});

// ---- 游戏对象生成 ----
function freeSpot(mapId, anchor) {
  const obs = OBSTACLES[mapId] || [];
  for (let i = 0; i < 30; i++) {
    let x, y;
    if (anchor) {
      const a = rand(0, Math.PI * 2), d = rand(CFG.world.spawnMin, CFG.world.spawnMax);
      x = clamp(anchor.x + Math.cos(a) * d, 80, W - 80);
      y = clamp(anchor.y + Math.sin(a) * d, 80, H - 80);
    } else { x = rand(80, W - 80); y = rand(80, H - 80); }
    if (!obs.some(o => Math.hypot(o.x - x, o.y - y) < o.r + 60)) return { x, y };
  }
  return { x: rand(80, W - 80), y: rand(80, H - 80) };
}
function spawnMonster(mapId, realm, isPet = false, elite = false, anchor = null) {
  const { x, y } = freeSpot(mapId, anchor);
  const forms = MONSTER_FORMS[mapId] || MONSTER_FORMS[0];
  const form = isPet ? 'pet' : forms[elite ? 1 : 0];
  const hp = Math.round(60 * Math.pow(1.45, realm) * (elite ? 1.8 : 1));
  const m = {
    id: uid(isPet ? 'pet' : 'm'), kind: isPet ? 'pet' : 'monster', map: mapId,
    x, y, realm, form, elite: !!elite,
    hp, maxHp: hp, orbitDir: Math.random() < .5 ? -1 : 1, orbitPhase: rand(0, Math.PI * 2),
    atk: Math.round(6 * Math.pow(1.38, realm) * (elite ? 1.25 : 1)), damage: {}, respawn: 0,
    name: isPet ? `${CFG.realms[realm]}灵兽` : `${CFG.realms[realm]}${elite ? (BOSS_TITLE[mapId]||'妖王') : '妖兽'}`,
  };
  (isPet ? pets : monsters).push(m);
  return m;
}
function ensureSpawns(mapId, realm, kind = 'monster', want = 0) {
  const arr = kind === 'pet' ? pets : monsters;
  const here = [...players.values()].filter(p => p.map === mapId && !p.dead);
  const count = want || (kind === 'pet' ? CFG.world.petBase
    : clamp(CFG.world.mobBase + here.length * CFG.world.mobPerPlayer, CFG.world.mobBase, CFG.world.mobMax));
  // 怪物密度按「整张地图」统计（分境界会导致怪量翻倍）；灵宠按境界各自保底 4 只，否则低境界玩家在同图抓不到可抓的宠
  const live = arr.filter(m => m.map === mapId && m.hp > 0 && (kind !== 'pet' || m.realm === realm));
  const eliteHave = live.filter(m => m.elite).length;
  for (let i = live.length; i < count; i++) {
    const anchor = here.length ? here[i % here.length] : { x: CX, y: CY };
    spawnMonster(mapId, realm, kind === 'pet', kind !== 'pet' && i === count - 1 && eliteHave === 0, anchor);
  }
  // 妖王被击杀后即使怪量已满也补刷一只（替换离玩家最远的普通怪），保证每域始终有精英
  if (kind === 'monster' && eliteHave === 0 && here.length) {
    const arr2 = arr.filter(m => m.map === mapId && m.hp > 0);
    if (arr2.length && !arr2.some(m => m.elite)) {
      const host = here[0];
      const victim = arr2.slice().sort((a, b) =>
        Math.hypot(b.x - host.x, b.y - host.y) - Math.hypot(a.x - host.x, a.y - host.y))[0];
      const idx = arr.indexOf(victim);
      if (idx >= 0) arr.splice(idx, 1);
      spawnMonster(mapId, realm, false, true, host);
    }
  }
}
// 稀有度抽取：boost 0 普通 / 1 精英·稀有箱 / 2 全服天降箱
function rollRarity(boost = 0) {
  const R = CFG.rarities;
  const w = R.map(r => r.weight * (r.id === 'common' ? 1 : (boost >= 2 ? 6 : boost === 1 ? 2.4 : 1)));
  const total = w.reduce((a, b) => a + b, 0);
  let x = Math.random() * total;
  for (let i = 0; i < R.length; i++) if ((x -= w[i]) <= 0) return R[i];
  return R[0];
}
function makeEquipment(tier, boost = 0) {
  const slot = CFG.slots[Math.floor(Math.random() * CFG.slots.length)];
  const weapon = slot === 'weapon' ? CFG.weapons[Math.floor(Math.random()*CFG.weapons.length)] : null;
  const suffix = weapon || ({head:'冠',shoulder:'肩甲',belly:'法袍',leg:'战靴'}[slot]);
  const rar = rollRarity(boost);
  // 随机词缀：同件不重复，数值按稀有度放大
  const pool = [...CFG.affixes];
  const affixes = [];
  const n = Math.min(rar.affixes, pool.length);
  for (let i = 0; i < n; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    const a = pool.splice(idx, 1)[0];
    const v = +((a.min + Math.random() * (a.max - a.min)) * rar.mul).toFixed(3);
    affixes.push({ k: a.k, name: a.name, v });
  }
  const score = Math.round(100 + affixes.reduce((s, a) => s + a.v * (CFG.affixes.find(x => x.k === a.k)?.score || 1) * 100, 0));
  return { uid: uid('e'), slot, tier, plus: 0, weapon, rarity: rar.id, rarityName: rar.name, color: rar.color,
    affixes, score, name: `${rar.name}·${CFG.equipTiers[tier].name}${suffix}` };
}
function affixSum(p, k) {
  let s = 0;
  for (const sl of CFG.slots) {
    const e = p.equip[sl];
    if (!e || !e.affixes) continue;
    for (const a of e.affixes) if (a.k === k) s += a.v;
  }
  return s;
}
// 悟道词条（突破三选一，永久叠加）
const PERK = Object.fromEntries((CFG.perks || []).map(x => [x.id, x]));
function perkSum(p, k) {
  let s = 0;
  for (const [id, c] of Object.entries(p.perks || {})) {
    const d = PERK[id];
    if (d && d.k === k) s += d.v * c;
  }
  return s;
}
function rollPerkOffer(p) {
  const pool = (CFG.perks || []).map(x => x.id);
  const out = [];
  while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
}
const maxHpOf = p => Math.round(100 * Math.pow(1.35, realmOf(p.level)) * (1 + perkSum(p, 'hpPct')));
const skillUnlocked = (p, id) => p.level >= (CFG.skillUnlock?.[id] ?? 0);
const eTierLimit = (p, e) => e && e.tier > realmOf(p.level);

function freshTaskState() {
  return { dayKey: dayKey(), monthKey: monthKey(), prog: {}, claimed: {} };
}
function ensureTaskCycle(p) {
  const d = dayKey(), m = monthKey();
  if (p.task.dayKey !== d) {
    for (const t of CFG.tasks) if (t.cycle === 'daily') { delete p.task.prog[t.id]; delete p.task.claimed[t.id]; }
    p.task.dayKey = d;
  }
  if (p.task.monthKey !== m) {
    for (const t of CFG.tasks) if (t.cycle === 'monthly') { delete p.task.prog[t.id]; delete p.task.claimed[t.id]; }
    p.task.monthKey = m;
  }
}
function bumpTask(p, type, n = 1) {
  ensureTaskCycle(p);
  for (const t of CFG.tasks) if (t.type === type)
    p.task.prog[t.id] = Math.min(t.target, (p.task.prog[t.id] || 0) + n);
}
function taskList(p) {
  ensureTaskCycle(p);
  return CFG.tasks.map(t => ({
    id: t.id, cycle: t.cycle, name: t.name, type: t.type, target: t.target,
    progress: p.task.prog[t.id] || 0, claimed: !!p.task.claimed[t.id],
    done: (p.task.prog[t.id] || 0) >= t.target,
  }));
}
function claimTaskReward(p, t) {
  const g = realmOf(p.level), r = t.reward;
  if (r.exp) { p.exp += expLevel(g) * r.exp; applyExp(p); }
  if (r.lingshi) p.lingshi += Math.round(r.lingshi * (1 + g * 0.5));
  if (r.material) { const mat = CFG.realms[g]; p.materials[mat] = (p.materials[mat]||0) + r.material; }
  if (r.upgradeStones) p.upgradeStones += r.upgradeStones;
  if (r.revivePills) p.revivePills += r.revivePills;
  if (r.equipTier) { const eq = makeEquipment(Math.min(g, 17)); p.bag.push(eq); }
}
function savePlayer(p) {
  p.savedAt = Date.now();
  ensureTaskCycle(p);
  saves.set(p.token, {
    token: p.token, name: p.name, cls: p.cls, exp: p.exp, level: p.level, tribFail: p.tribFail,
    hp: p.hp, materials: p.materials, stones: p.stones, upgradeStones: p.upgradeStones,
    revivePills: p.revivePills, lingshi: p.lingshi, bag: p.bag, pills: p.pills, equip: p.equip,
    artifactLayer: p.artifactLayer, artifactForm: p.artifactForm, petId: p.petId, petActive: p.petActive,
    petName: p.petName, petRealm: p.petRealm, task: p.task, perks: p.perks, perkOffer: p.perkOffer,
    createdAt: p.createdAt, savedAt: p.savedAt,
  });
  saveDirty = true;
}
function makePlayer(name, cls, ws, token) {
  const id = uid('p');
  const g = CFG.classes[cls] ? cls : 'sword';
  const p = {
    id, token: token || crypto.randomUUID(), name: String(name || '道友').slice(0, 14), cls: g, ws,
    x: SPAWN_X + rand(-60, 60), y: SPAWN_Y + rand(-60, 60), map: 0,
    exp: 0, level: 0, tribFail: 0,
    hp: 100, maxHp: 100, dead: false, reviveAt: 0,
    input: { mx:0, my:0 },
    materials: {}, stones: {}, upgradeStones: 0, revivePills: 1, lingshi: 0,
    bag: [], pills: {}, equip: { head:null, shoulder:null, belly:null, leg:null, weapon:null },
    artifactLayer: 0, artifactForm: 'damage', artifactUntil: 0,
    activePill: null, pillUntil: 0,
    petId: null, petActive: false, petName: null, petRealm: 0,
    petX: 0, petY: 0,
    atkCd: 0, skillCd: { slash: 0, whirl: 0, ult: 0 }, combo: 0, comboUntil: 0, boxesOpened: 0,
    perks: {}, perkOffer: null, offline: null,
    task: freshTaskState(), createdAt: Date.now(),
  };
  const old = saves.get(p.token);
  if (old) {
    for (const k of ['name','cls','exp','level','tribFail','materials','stones','upgradeStones','revivePills',
      'lingshi','bag','pills','equip','artifactLayer','artifactForm','petId','petActive','petName','petRealm','createdAt',
      'perks','perkOffer','boxesOpened'])
      if (old[k] !== undefined) p[k] = old[k];
    p.task = { ...freshTaskState(), ...(old.task || {}) };
    p.level = clamp(p.level, 0, 161); p.exp = Math.max(expTotal(realmOf(p.level) * CFG.subLevels), p.exp);
    // 离线收益：按离线分钟数结算（封顶 4 小时），登录后可领取
    const O = CFG.offline;
    if (O && old.savedAt) {
      const mins = Math.min(O.capMinutes, Math.floor((Date.now() - old.savedAt) / 60000));
      if (mins >= O.minMinutes) {
        const g = realmOf(p.level);
        p.offline = { minutes: mins, exp: Math.round(expLevel(g) * O.expPerMin * mins),
          material: Math.floor(mins / 10) * O.matPer10Min, materialName: CFG.realms[g],
          lingshi: mins * O.lingshiPerMin };
      }
    }
  }
  ensureTaskCycle(p);
  p.maxHp = maxHpOf(p);
  p.hp = clamp(p.hp || p.maxHp, 1, p.maxHp);
  p.petX = p.x - 60; p.petY = p.y - 45;
  players.set(id, p);
  const rg = realmOf(p.level);
  const mainMap = CFG.maps.find(m => m.type === 'main' && m.realms.includes(rg))?.id ?? 0;
  p.map = mainMap;
  ensureSpawns(p.map, rg, 'monster'); ensureSpawns(p.map, rg, 'pet');
  savePlayer(p);
  stats.sessions++;
  if (!seenTokens.has(p.token)) { seenTokens.add(p.token); stats.uniqueTokens++; }
  p._stat = { startAt: Date.now(), kills: 0, boxes: 0, tribs: 0, moved: 0 };
  const lvKey = realmOf(p.level); stats.levelHist[lvKey] = (stats.levelHist[lvKey] || 0) + 1;
  statsDirty = true;
  return p;
}
function effTier(e, p) {
  if (!e) return 0;
  const g = realmOf(p.level);
  let t = e.tier;
  if (p.activePill === 'rank' && Date.now() < p.pillUntil) t = Math.min(g, t + 1);
  return Math.min(g, t);
}
function playerAtk(p) {
  const g = realmOf(p.level), s = subOf(p.level);
  const base = 20 * Math.pow(1.35, g) * (1 + 0.12 * s);
  const w = p.equip.weapon;
  const wep = w ? 30 * Math.pow(1.35, effTier(w, p)) * Math.pow(1.1, w.plus || 0) : 0;
  let mul = CFG.classes[p.cls].atk * (1 + affixSum(p, 'atkPct') + perkSum(p, 'atkPct'));
  if (p.activePill === 'atk' && Date.now() < p.pillUntil) mul *= 1.2;
  if (p.artifactForm === 'damage' && Date.now() < p.artifactUntil) mul *= 1.5;
  if (p.petActive && p.petId) mul *= 1.1;
  for (const o of players.values())
    if (o.cls === 'team' && o.id !== p.id && o.map === p.map && Math.hypot(o.x-p.x, o.y-p.y) <= 300) mul *= 1.15;
  return (base * mul + wep);
}
function playerDef(p) {
  const g = realmOf(p.level);
  let def = 0;
  for (const k of ['head','shoulder','belly','leg']) {
    const e = p.equip[k];
    if (e) def += 8 * Math.pow(1.35, effTier(e, p)) * Math.pow(1.1, e.plus || 0);
  }
  def *= CFG.classes[p.cls].def * (1 + affixSum(p, 'defPct') + perkSum(p, 'defPct'));
  if (p.activePill === 'def' && Date.now() < p.pillUntil) def *= 1.25;
  if (p.petActive && p.petId) def *= 1.1;
  for (const o of players.values())
    if (o.cls === 'team' && o.id !== p.id && o.map === p.map && Math.hypot(o.x-p.x, o.y-p.y) <= 300) def *= 1.15;
  return def;
}
// 小境界自动突破：只在「非大境末层」自动升级，跨大境必须渡劫
function applyExp(p) {
  let leveled = 0;
  while (p.level < 161 && subOf(p.level) < CFG.subLevels - 1 && p.exp >= expTotal(p.level + 1)) { p.level++; leveled++; }
  if (leveled) {
    p.maxHp = maxHpOf(p);
    wsSend(p.ws, { t:'levelup', level: p.level, realm: CFG.realms[realmOf(p.level)], sub: subOf(p.level) + 1,
      auto: true, times: leveled });
  }
  return leveled;
}
function skillCdMul(p) { return Math.max(0.4, 1 - affixSum(p, 'skillCd') - perkSum(p, 'skillCd')); }
function moveSpeedOf(p) {
  const now = Date.now();
  return CFG.combat.moveSpeed * (1 + affixSum(p, 'speed') + perkSum(p, 'speed')) * (p.activePill === 'spd' && now < p.pillUntil ? 1.3 : 1);
}
// 战力：把攻/防/血/暴击折成一个会膨胀的数字，用于成长反馈与排行
function powerOf(p) {
  const atk = playerAtk(p), def = playerDef(p), hp = maxHpOf(p);
  const crit = CFG.combat.baseCrit + affixSum(p, 'crit') + perkSum(p, 'crit');
  const cd = CFG.combat.baseCritDmg + affixSum(p, 'critDmg') + perkSum(p, 'critDmg');
  const extra = perkSum(p, 'multi');
  return Math.round((atk * 2 + def * 1.5 + hp * 0.5 + atk * crit * (cd - 1) * 3) * (1 + extra * 0.25));
}
function setGlow(p) {
  const armor = ['head','shoulder','belly','leg'].map(k => p.equip[k]);
  const same = armor.every(e => e && e.tier === armor[0].tier);
  if (!same) { p.glow = null; return; }
  const allUp = armor.every(e => (e.plus || 0) >= 1);
  const allMax = armor.every(e => (e.plus || 0) >= 10);
  p.glow = { color: CFG.equipTiers[armor[0].tier].color, level: allMax ? 3 : allUp ? 2 : 1, shifted: allUp };
}

// ---- AI 事件播报（key 只在服务端） ----
async function updateAiText(eventName) {
  const apiKey = process.env.AGNES_API_KEY || CFG.agnes.apiKey;
  if (!CFG.agnes.enabled || !apiKey) return;   // 密钥只从环境变量读取，不进仓库
  try {
    const r = await fetch(CFG.agnes.baseUrl + '/chat/completions', {
      method:'POST', headers:{ Authorization:'Bearer '+apiKey, 'Content-Type':'application/json' },
      body: JSON.stringify({ model: CFG.agnes.model, max_tokens: 64,
        messages:[{role:'system',content:'你是修仙手游的全服事件播报官，用一句不超过30字的古风短句播报事件，不要引号与解释。'},
                  {role:'user',content:'当前全服事件：'+eventName}] }),
      signal: AbortSignal.timeout(8000),
    });
    const j = await r.json();
    const t = j.choices?.[0]?.message?.content?.trim();
    if (t) aiText = t.slice(0, 60);
  } catch { /* 保持默认文案 */ }
}

// ---- 消息处理 ----
function onMessage(ws, msg) {
  const st = sockets.get(ws);
  if (st) {
    const now = Date.now();
    if (now - st.winStart > 1000) { st.winStart = now; st.winCount = 0; }
    if (++st.winCount > 45) return;
  }
  handleMessage(ws, msg);
  const p = [...players.values()].find(x => x.ws === ws);
  if (p) syncSelf(p);
}
function handleMessage(ws, msg) {
  const p = [...players.values()].find(x => x.ws === ws);
  if (!p) {
    if (msg.t === 'hello') {
      const np = makePlayer(msg.name, msg.cls, ws, typeof msg.token === 'string' ? msg.token.slice(0, 64) : null);
      wsSend(ws, { t:'welcome', id: np.id, token: np.token, realms: CFG.realms, maps: CFG.maps,
        classes: CFG.classes, pills: CFG.pills, combat: CFG.combat, collision: CFG.collision,
        tasks: CFG.tasks, slotNames: CFG.slotNames, economy: CFG.economy, eventDurationMs: CFG.eventDurationMs,
        obstacles: OBSTACLES, landmarks: LANDMARKS, world: CFG.world,
        skills: CFG.skills, rarities: CFG.rarities, affixes: CFG.affixes, perks: CFG.perks, skillUnlock: CFG.skillUnlock, offline: CFG.offline,
        expBase: CFG.expBase, expRealmRatio: CFG.expRealmRatio, expLevelMul: CFG.expLevelMul, expSubStep: CFG.expSubStep,
        tribulationStart: CFG.tribulationStart, tribulationStep: CFG.tribulationStep, tribulationFailBonus: CFG.tribulationFailBonus,
        restored: !!msg.token && saves.has(msg.token) });
      syncSelf(np);
      wsSend(ws, { t:'tasks', list: taskList(np) });
      broadcast({ t:'state', players: snapshotPlayers(), monsters, boxes, pets, event: activeEvent, aiText });
    }
    return;
  }
  const now = Date.now();
  ensureTaskCycle(p);
  if (msg.t === 'input') { p.input.mx = clamp(+msg.mx||0,-1,1); p.input.my = clamp(+msg.my||0,-1,1);
    if (p._stat && Math.abs(p.input.mx) + Math.abs(p.input.my) > 0.3) p._stat.moved = (p._stat.moved || 0) + 1; return; }
  if (msg.t === 'enterMap') {
    const g = realmOf(p.level);
    const m = CFG.maps.find(x => x.id === +msg.map);
    if (!m) return wsSend(ws, { t:'err', msg:'地图不存在' });
    if (m.type === 'main' && !m.realms.includes(g)) return wsSend(ws, { t:'err', msg:'当前境界不可进入该主域' });
    if (m.type === 'dungeon' && g < m.minRealm) return wsSend(ws, { t:'err', msg:`需达到${CFG.realms[m.minRealm]}方可进入该劫境` });
    p.map = m.id; p.x = SPAWN_X; p.y = SPAWN_Y;
    ensureSpawns(m.id, g, 'monster'); ensureSpawns(m.id, g, 'pet');
    wsSend(ws, { t:'map', id: m.id, name: m.name });
    return;
  }
  if (msg.t === 'attack') {
    if (p.dead) return;
    const skillId = msg.skill === true ? 'slash' : (typeof msg.skill === 'string' && CFG.skills[msg.skill] ? msg.skill : null);
    const sk = skillId ? CFG.skills[skillId] : null;
    if (sk) {
      if (!skillUnlocked(p, skillId)) return wsSend(ws, { t:'err', msg:`${sk.name}需达到第 ${CFG.skillUnlock?.[skillId] ?? 0} 层解锁` });
      if (now < (p.skillCd[skillId] || 0)) return;
      let cd = sk.cd * skillCdMul(p);
      if (skillId === 'ult') cd *= Math.max(0.3, 1 - perkSum(p, 'ultCd'));
      p.skillCd[skillId] = now + cd;
    } else {
      if (now < p.atkCd) return;
      p.atkCd = now + CFG.combat.attackCdMs;
    }
    const baseRange = CFG.combat.attackRange[p.cls] || 130;
    const range = sk && sk.radius ? sk.radius * (1 + perkSum(p, 'aoePct')) : baseRange;
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    let targets = [];
    if (msg.targetKind === 'pet' && !sk) {
      targets = pets.filter(o => o.map===p.map && o.hp>0 && dist(o,p) < Math.max(range, CFG.combat.captureRange))
        .sort((a,b)=>dist(a,p)-dist(b,p)).slice(0,1);
    } else if (sk && sk.radius) {
      targets = monsters.filter(o => o.map===p.map && o.hp>0 && dist(o,p) < range);
    } else {
      let pool = monsters.filter(o => o.map===p.map && o.hp>0 && dist(o,p) < range);
      if (!pool.length && !sk) pool = pets.filter(o => o.map===p.map && o.hp>0 && dist(o,p) < range);
      pool.sort((a,b)=>dist(a,p)-dist(b,p));
      targets = pool.slice(0, 1 + Math.floor(perkSum(p, 'multi')));
    }
    if (!targets.length) return;
    const mul = sk ? sk.mul : 1;
    const critRate = CFG.combat.baseCrit + affixSum(p, 'crit') + perkSum(p, 'crit');
    const critDmg = CFG.combat.baseCritDmg + affixSum(p, 'critDmg') + perkSum(p, 'critDmg');
    const ls = affixSum(p, 'lifesteal') + perkSum(p, 'lifesteal');
    let lsHeal = 0;
    for (const target of targets) {
      let dmg = Math.round(playerAtk(p) * rand(0.95,1.05) * mul);
      const crit = Math.random() < critRate;
      if (crit) dmg = Math.round(dmg * critDmg);
      p.facing = Math.atan2(target.x - p.x, target.y - p.y);
      if (target.kind === 'pet') {
        // 打宠物只压血量，保底留 1 血供抓捕，不给经验/宝箱
        target.hp = Math.max(1, target.hp - dmg);
      } else {
        target.hp -= dmg;
        target.damage[p.id] = (target.damage[p.id] || 0) + dmg;
        const d = Math.hypot(target.x-p.x, target.y-p.y) || 1;
        const kb = CFG.combat.knockback * (sk ? 1.6 : 1);
        target.x = clamp(target.x + (target.x-p.x)/d * kb, 40, W - 40);
        target.y = clamp(target.y + (target.y-p.y)/d * kb, 40, H - 40);
        if (ls > 0) lsHeal += dmg * ls;
      }
      wsSend(ws, { t:'hit', dmg, crit, target: target.id, x: Math.round(target.x), y: Math.round(target.y),
        isPet: target.kind==='pet', skill: skillId || false });
      if (target.kind === 'monster' && target.hp <= 0) killMonster(target, p, ws);
    }
    if (lsHeal >= 1 && !p.dead) {
      const h = Math.round(lsHeal);
      p.hp = Math.min(p.maxHp, p.hp + h);
      wsSend(ws, { t:'heal', amount: h, hp: Math.round(p.hp), maxHp: p.maxHp, leech: true });
    }
    return;
  }
  if (msg.t === 'tribulate') {
    const next = p.level + 1;
    if (next > 161) return wsSend(ws, { t:'err', msg:'已达混沌九层' });
    if (subOf(p.level) < CFG.subLevels - 1) return wsSend(ws, { t:'err', msg:'小境界自动突破，仅大境圆满需渡劫' });
    if (p.exp < expTotal(next)) return wsSend(ws, { t:'err', msg:'经验不足，无法渡劫' });
    const g = realmOf(p.level);
    const rate = g === 0 ? 100 : clamp(CFG.tribulationStart + CFG.tribulationStep * g + CFG.tribulationFailBonus * p.tribFail, 30, 100);
    const ok = Math.random() * 100 < rate;
    const bolts = 3 + Math.min(6, g);
    if (ok) {
      p.level = next; p.tribFail = 0; p.maxHp = maxHpOf(p); p.hp = p.maxHp;
      p.perkOffer = rollPerkOffer(p); // 大境突破 → 悟道三选一
    }
    else {
      // 只扣「当前小境进度」的一部分，绝不回退大境界
      const floor = expTotal(p.level);
      const curNeed = subNeed(realmOf(p.level), subOf(p.level));
      p.exp = Math.max(floor, p.exp - Math.round(curNeed * CFG.tribulationLossRatio));
      p.tribFail++;
      p.hp = Math.max(1, Math.round(p.hp * 0.7));
    }
    bumpTask(p, 'trib', 1);
    stats.totalTribs++; if (ok) stats.totalTribOk++; if (p._stat) p._stat.tribs++; statsDirty = true;
    wsSend(ws, { t:'trib', ok, rate, level: p.level, exp: Math.round(p.exp),
      loss: ok ? 0 : Math.round(CFG.tribulationLossRatio*100), bolts,
      realm: CFG.realms[realmOf(p.level)], sub: subOf(p.level)+1,
      offer: ok ? p.perkOffer : null, power: powerOf(p) });
    if (ok) broadcast({ t:'announce', kind:'trib', text:`${p.name} 渡劫成功，晋升 ${CFG.realms[realmOf(p.level)]}！` });
    return;
  }
  if (msg.t === 'openBox') {
    const i = boxes.findIndex(b => b.id === msg.id && b.map === p.map &&
      (b.owner === p.id || b.owner === null) && Math.hypot(b.x-p.x,b.y-p.y) < CFG.combat.boxRange);
    if (i < 0) return wsSend(ws, { t:'err', msg:'宝箱不在附近或不属于你' });
    const b = boxes.splice(i,1)[0];
    const g = b.realm;
    const count = 1 + Math.floor(g / 3) + (b.rare ? 2 : 0);
    const mat = CFG.realms[g];
    p.materials[mat] = (p.materials[mat] || 0) + count;
    // 前三箱保底高稀有度：让「开箱出货」在开局 60 秒内必然发生
    const boost = p.boxesOpened < 3 ? 2 : (b.world ? 2 : b.rare ? 1 : 0);
    p.boxesOpened = (p.boxesOpened || 0) + 1;
    const eq = makeEquipment(g, boost);
    p.bag.push(eq);
    if (Math.random() < 0.35) p.stones[mat] = (p.stones[mat] || 0) + 1;
    if (Math.random() < 0.08) p.revivePills++;
    if (b.world) p.lingshi += 15 + g * 12;
    bumpTask(p, 'box', 1);
    stats.totalBoxes++; if (p._stat) p._stat.boxes++; statsDirty = true;
    wsSend(ws, { t:'loot', material: mat, count, equip: eq, rare: !!b.rare, world: !!b.world });
    if (eq.rarity === 'legend') {
      broadcast({ t:'announce', kind:'legend',
        text:`【神品降世】${p.name} 开出了 ${eq.name}（${eq.affixes.map(a=>a.name+' +'+Math.round(a.v*100)+'%').join(' ')}）` });
    }
    return;
  }
  if (msg.t === 'sellMaterial') {
    const g = realmOf(p.level), mat = CFG.realms[g];
    const n = clamp(Math.floor(+msg.count || 1), 1, p.materials[mat] || 0);
    if (n < 1) return wsSend(ws,{t:'err',msg:'没有可兑换的材料'});
    const price = CFG.economy.materialSellBase + CFG.economy.materialSellPerRealm * g;
    p.materials[mat] -= n; p.lingshi += n * price;
    bumpTask(p, 'sell', n);
    wsSend(ws,{t:'sell', mat, n, gain: n*price, lingshi:p.lingshi});
    return;
  }
  if (msg.t === 'craft') {
    const g = realmOf(p.level), mat = CFG.realms[g];
    const pill = CFG.pills.find(x => x.id === msg.id && x.id !== 'revive');
    if (!pill) return wsSend(ws,{t:'err',msg:'未知丹药'});
    const need = pill.materials + g * 2 + CFG.pills.indexOf(pill);
    if ((p.materials[mat]||0) < need) return wsSend(ws,{t:'err',msg:`炼制${mat}${pill.name}需 ${need} 个${mat}材料`});
    p.materials[mat] -= need;
    const key = pill.id + '@' + g;
    p.pills[key] = (p.pills[key] || 0) + 1;
    bumpTask(p, 'craft', 1);
    wsSend(ws,{t:'craft', key, need});
    return;
  }
  if (msg.t === 'usePill') {
    if (msg.id === 'revive') {
      if (!p.dead) return wsSend(ws,{t:'err',msg:'复活丹仅在死亡时可用'});
      if (!p.revivePills) return wsSend(ws,{t:'err',msg:'没有复活丹'});
      p.revivePills--; p.dead = false; p.hp = p.maxHp;
      wsSend(ws, { t:'revive', byPill:true });
    } else {
      if (p.dead) return wsSend(ws,{t:'err',msg:'死亡状态无法服用丹药'});
      const key = msg.id + '@' + realmOf(p.level);
      if (!p.pills[key]) return wsSend(ws,{t:'err',msg:'没有当前境界的该丹药，先炼制'});
      p.pills[key]--;
      p.activePill = msg.id; p.pillUntil = now + CFG.pillDurationMs;
      wsSend(ws, { t:'pill', id: msg.id, name: CFG.pills.find(x=>x.id===msg.id)?.name || msg.id });
    }
    return;
  }
  if (msg.t === 'respawn') {
    if (!p.dead) return;
    p.dead = false; p.hp = p.maxHp; p.map = mapForRealm(realmOf(p.level));
    p.x = SPAWN_X; p.y = SPAWN_Y;
    wsSend(ws, { t:'revive', byPill:false });
    return;
  }
  if (msg.t === 'buy') {
    const g = realmOf(p.level), mat = CFG.realms[g], E = CFG.economy;
    if (msg.kind === 'revive') {
      const cost = E.shopRevivePrice;
      if (p.lingshi < cost) return wsSend(ws,{t:'err',msg:'灵石不足'});
      p.lingshi -= cost; p.revivePills++;
      return wsSend(ws,{t:'buy', kind:'revive', cost});
    }
    if (msg.kind === 'stone') {
      const cost = E.shopStoneBase + g * 5;
      if (p.lingshi < cost) return wsSend(ws,{t:'err',msg:'灵石不足'});
      p.lingshi -= cost; p.stones[mat] = (p.stones[mat]||0) + 1;
      return wsSend(ws,{t:'buy', kind:'stone', cost});
    }
    if (msg.kind === 'equip') {
      const cost = E.shopEquipBase + g * 15;
      if (p.lingshi < cost) return wsSend(ws,{t:'err',msg:'灵石不足'});
      p.lingshi -= cost; const eq = makeEquipment(g); p.bag.push(eq);
      return wsSend(ws,{t:'buy', kind:'equip', cost, equip:eq});
    }
    if (msg.kind === 'pill') {
      const cost = E.shopPillBase + g * 8;
      const pill = CFG.pills.find(x=>x.id===msg.id && x.id!=='revive');
      if (!pill) return wsSend(ws,{t:'err',msg:'未知丹药'});
      if (p.lingshi < cost) return wsSend(ws,{t:'err',msg:'灵石不足'});
      p.lingshi -= cost; const key = pill.id+'@'+g; p.pills[key]=(p.pills[key]||0)+1;
      return wsSend(ws,{t:'buy', kind:'pill', cost, key});
    }
    return wsSend(ws,{t:'err',msg:'未知商品'});
  }
  if (msg.t === 'equip') {
    const idx = p.bag.findIndex(e => e.uid === msg.uid);
    if (idx < 0) return wsSend(ws,{t:'err',msg:'背包中无此装备'});
    if (eTierLimit(p, p.bag[idx])) return wsSend(ws,{t:'err',msg:'装备档位高于当前境界'});
    const e = p.bag.splice(idx,1)[0];
    const old = p.equip[e.slot];
    if (old) p.bag.push(old);
    p.equip[e.slot] = e; setGlow(p);
    return wsSend(ws,{t:'equip', slot:e.slot, glow:p.glow});
  }
  if (msg.t === 'artifact') {
    if (now < p.artifactUntil) return wsSend(ws,{t:'err',msg:'法器冷却中'});
    const form = ['damage','heal','exp'].includes(msg.form) ? msg.form : 'damage';
    const mat = CFG.realms[realmOf(p.level)];
    const need = 1 + Math.floor(p.artifactLayer / 5);
    if ((p.materials[mat]||0) < need) return wsSend(ws,{t:'err',msg:`提升法器需要 ${need} 个${mat}材料`});
    p.materials[mat] -= need;
    p.artifactLayer++;
    p.artifactForm = form; p.artifactUntil = now + 10000;
    if (form === 'heal') p.hp = Math.min(p.maxHp, p.hp + Math.round(p.maxHp * 0.35));
    wsSend(ws, { t:'artifact', layer: p.artifactLayer, form,
      flyAura: realmOf(p.level) >= 10 });
    return;
  }
  if (msg.t === 'capture') {
    const target = pets.find(x => x.id === msg.id && x.map===p.map && x.hp>0 && Math.hypot(x.x-p.x,x.y-p.y)<CFG.combat.captureRange);
    if (!target) return wsSend(ws,{t:'err',msg:'附近没有可抓宠物'});
    if (target.realm > realmOf(p.level)) return wsSend(ws,{t:'err',msg:'只能抓不高于自身境界的宠物'});
    if (target.hp / target.maxHp > 1/3) return wsSend(ws,{t:'err',msg:'宠物血量需降至三分之一以下'});
    const mat = CFG.realms[target.realm];
    if ((p.stones[mat]||0) < 1) return wsSend(ws,{t:'err',msg:`需要${mat}小石头`});
    p.stones[mat]--;
    const chance = clamp(0.6 + (1/3 - target.hp/target.maxHp) * 1.2, 0, 1);
    if (Math.random() < chance) {
      pets.splice(pets.indexOf(target),1);
      p.petId = target.id; p.petActive = true; p.petName = target.name; p.petRealm = target.realm;
      p.petX = target.x; p.petY = target.y;
      bumpTask(p, 'capture', 1);
      wsSend(ws,{t:'capture', ok:true, name: target.name});
    } else wsSend(ws,{t:'capture', ok:false, chance: Math.round(chance*100)});
    return;
  }
  if (msg.t === 'petToggle') {
    if (!p.petId) return wsSend(ws,{t:'err',msg:'还没有灵宠，先去野外抓取'});
    p.petActive = !p.petActive;
    p.petX = p.x - Math.cos(p.facing||0) * 78; p.petY = p.y - Math.sin(p.facing||0) * 78;
    wsSend(ws,{t:'pet', active:p.petActive}); return;
  }
  if (msg.t === 'upgrade') {
    const slot = CFG.slots.includes(msg.slot) ? msg.slot : 'head';
    const e = p.equip[slot];
    if (!e) return wsSend(ws,{t:'err',msg:'该槽位无装备'});
    if ((e.plus||0) >= 10) return wsSend(ws,{t:'err',msg:'已达 +10'});
    if (p.upgradeStones < 1) return wsSend(ws,{t:'err',msg:'升级石不足（升石秘境掉落）'});
    p.upgradeStones--; e.plus = (e.plus||0) + 1; setGlow(p);
    bumpTask(p, 'upgrade', 1);
    wsSend(ws,{t:'upgrade', slot, plus:e.plus, glow:p.glow});
    return;
  }
  if (msg.t === 'upgradeAll') {
    let n = 0;
    for (const slot of CFG.slots) {
      const e = p.equip[slot];
      if (e && (e.plus||0) < 10 && p.upgradeStones > 0) { p.upgradeStones--; e.plus = (e.plus||0)+1; n++; }
    }
    if (!n) return wsSend(ws,{t:'err',msg:'无可用升级石或装备均已达 +10'});
    setGlow(p); bumpTask(p, 'upgrade', n);
    wsSend(ws,{t:'upgrade', slot:'all', plus:n, glow:p.glow});
    return;
  }
  if (msg.t === 'claimTask' || msg.t === 'claimAll') {
    ensureTaskCycle(p);
    const list = taskList(p).filter(t => t.done && !t.claimed && (msg.t==='claimAll' || t.id===msg.id));
    if (!list.length) return wsSend(ws,{t:'err',msg:'暂无可领取的任务奖励'});
    const got = [];
    for (const t of list) {
      const def = CFG.tasks.find(x => x.id === t.id);
      claimTaskReward(p, def);
      p.task.claimed[t.id] = true;
      got.push(def.name);
    }
    wsSend(ws,{t:'taskClaim', names:got});
    wsSend(ws,{t:'tasks', list: taskList(p)});
    return;
  }
  if (msg.t === 'autoEquip') {
    const g = realmOf(p.level);
    const val = e => (e.score || 100) + e.tier * 15 + (e.plus || 0) * 4;
    let changed = 0;
    for (const slot of CFG.slots) {
      let best = p.equip[slot] || null;
      for (const e of p.bag) if (e.slot === slot && e.tier <= g && (!best || val(e) > val(best))) best = e;
      if (best && best !== p.equip[slot]) {
        const idx = p.bag.indexOf(best);
        if (idx >= 0) p.bag.splice(idx, 1);
        const old = p.equip[slot];
        if (old) p.bag.push(old);
        p.equip[slot] = best; changed++;
      }
    }
    if (!changed) return wsSend(ws, { t:'err', msg:'背包里没有更强的装备' });
    setGlow(p);
    wsSend(ws, { t:'autoEquip', changed, power: powerOf(p) });
    syncSelf(p);
    return;
  }
  if (msg.t === 'choosePerk') {
    if (!p.perkOffer || !p.perkOffer.includes(msg.id)) return wsSend(ws,{t:'err',msg:'没有可选的悟道词条'});
    p.perks = p.perks || {};
    p.perks[msg.id] = (p.perks[msg.id] || 0) + 1;
    p.perkOffer = null;
    p.maxHp = maxHpOf(p);
    wsSend(ws, { t:'perk', id: msg.id, count: p.perks[msg.id], power: powerOf(p) });
    syncSelf(p);
    return;
  }
  if (msg.t === 'claimOffline') {
    if (!p.offline) return wsSend(ws,{t:'err',msg:'没有可领取的离线收益'});
    const o = p.offline, mul = msg.double ? 2 : 1;
    p.exp += o.exp * mul; applyExp(p);
    if (o.material) p.materials[o.materialName] = (p.materials[o.materialName] || 0) + o.material * mul;
    p.lingshi += o.lingshi * mul;
    p.offline = null;
    wsSend(ws, { t:'offline', claimed: true, minutes: o.minutes, exp: o.exp * mul, material: o.material * mul,
      materialName: o.materialName, lingshi: o.lingshi * mul, double: !!msg.double });
    syncSelf(p);
    return;
  }
  if (msg.t === 'tasks') return wsSend(ws,{t:'tasks', list: taskList(p)});
  if (msg.t === 'rank') return wsSend(ws,{t:'rank', list: leaderboard(30)});
  if (msg.t === 'shop') return wsSend(ws,{t:'shop', currency:'灵石', actions:['sellMaterial','buy','craft','usePill']});
}

function leaderboard(limit = 20) {
  const onlineTokens = new Set([...players.values()].map(p => p.token));
  const rows = [...players.values()].map(p => ({ name: p.name, cls: p.cls, level: p.level, exp: Math.round(p.exp), power: powerOf(p), online: true }));
  for (const s of saves.values())
    if (!onlineTokens.has(s.token)) rows.push({ name: s.name, cls: s.cls, level: s.level || 0, exp: Math.round(s.exp || 0), online: false });
  rows.sort((a, b) => b.level - a.level || b.exp - a.exp);
  return rows.slice(0, limit).map((r, i) => ({ rank: i + 1, ...r,
    realm: CFG.realms[realmOf(r.level)] + (subOf(r.level) + 1) + '层' }));
}

const mapForRealm = g => CFG.maps.find(m => m.type === 'main' && m.realms.includes(g))?.id ?? 0;
const gRealmCost = (p, pill) => realmOf(p.level) * 0.5 + CFG.pills.indexOf(pill) * 0.4;

function killMonster(m, killer, ws) {
  const total = Object.values(m.damage).reduce((a,b)=>a+b,0) || 1;
  const horde = activeEvent?.id === 'horde' ? 1.5 : 1;
  const aura = activeEvent?.id === 'aura' ? 2 : 1;
  // 连杀：6 秒内连续击杀叠层，最高 +50% 经验，制造爽感正反馈
  if (killer && !killer.dead) {
    const now = Date.now();
    killer.combo = now < killer.comboUntil ? killer.combo + 1 : 1;
    killer.comboUntil = now + CFG.combat.comboWindowMs;
    // 击杀给大招充能：每杀一只 -0.4s 冷却，连杀越猛大招越密
    killer.skillCd.ult = Math.max(0, (killer.skillCd.ult || 0) - 400);
  }
  for (const [pid, dmg] of Object.entries(m.damage)) {
    if (dmg / total < 0.05) continue;
    const target = players.get(pid);
    if (!target) continue;
    const pillMul = target.activePill === 'exp' && Date.now() < target.pillUntil ? 1.3 : 1;
    const artMul = target.artifactForm === 'exp' && Date.now() < target.artifactUntil ? 2 : 1;
    const comboMul = target === killer ? 1 + Math.min(CFG.combat.comboExpMax, killer.combo * CFG.combat.comboExpPerStack) : 1;
    const affixMul = 1 + affixSum(target, 'expPct') + perkSum(target, 'expPct');
    const gained = Math.round(expLevel(m.realm) * (dmg/total) * horde * aura * pillMul * artMul * comboMul * affixMul);
    target.exp += gained;
    bumpTask(target, 'kill', 1);
    applyExp(target);
    // 击杀回血：保证持续刷怪可续航，怪物仍构成威胁
    const heal = Math.round(target.maxHp * (m.elite ? CFG.combat.eliteKillHealRatio : CFG.combat.killHealRatio));
    if (target.hp < target.maxHp) {
      target.hp = Math.min(target.maxHp, target.hp + heal);
      wsSend(target.ws, { t:'heal', amount: heal, hp: Math.round(target.hp), maxHp: target.maxHp });
    }
    if (pid === killer.id) wsSend(ws,{t:'exp', gained, total:Math.round(target.exp)});
  }
  if (killer && !killer.dead) {
    stats.totalKills++; if (killer._stat) killer._stat.kills++; statsDirty = true;
    wsSend(killer.ws, { t:'kill', combo: killer.combo, elite: !!m.elite, name: m.name,
      x: Math.round(m.x), y: Math.round(m.y),
      comboMul: +(1 + Math.min(CFG.combat.comboExpMax, killer.combo * CFG.combat.comboExpPerStack)).toFixed(2) });
  }
  const rare = !!m.elite || Math.random() < 0.20;
  for (const [pid, dmg] of Object.entries(m.damage)) {
    if (dmg / total < 0.05) continue;
    boxes.push({ id: uid('b'), map: m.map, x: m.x + rand(-18,18), y: m.y + rand(-18,18),
      realm: m.realm, rare, owner: pid, expire: Date.now() + CFG.boxTtlMs });
  }
  if (CFG.maps[m.map]?.upgradeStoneOnly && Math.random() < 0.18) {
    killer.upgradeStones++;
    wsSend(ws,{t:'loot', upgradeStone:true});
  }
  monsters.splice(monsters.indexOf(m),1);
  // 妖潮期间怪量翻倍；平时由 ensureSpawns 按在线玩家数维持密度并补精英
  const here = [...players.values()].filter(p => p.map === m.map && !p.dead).length;
  const want = activeEvent?.id === 'horde'
    ? Math.min(48, CFG.world.mobBase * 2 + here * CFG.world.mobPerPlayer) : 0;
  ensureSpawns(m.map, m.realm, 'monster', want);
}

function selfInfo(p) {
  return { token:p.token, materials:p.materials, stones:p.stones, upgradeStones:p.upgradeStones,
    revivePills:p.revivePills, lingshi:p.lingshi, bag:p.bag, pills:p.pills,
    equip:p.equip, glow:p.glow, petId:p.petId, petActive:p.petActive,
    petName:p.petName, petRealm:p.petRealm,
    activePill: Date.now()<p.pillUntil ? p.activePill : null, pillLeft: Math.max(0, p.pillUntil-Date.now()),
    artifactLayer:p.artifactLayer, artifactForm:p.artifactForm,
    artifactLeft: Math.max(0, p.artifactUntil-Date.now()), flyAura: realmOf(p.level)>=10,
    power: powerOf(p), perks: p.perks || {}, perkOffer: p.perkOffer || null, offline: p.offline || null };
}
function syncSelf(p) { wsSend(p.ws, { t:'self', ...selfInfo(p) }); }

function snapshotPlayers() {
  return [...players.values()].map(p => ({
    id:p.id, name:p.name, cls:p.cls, x:Math.round(p.x), y:Math.round(p.y), map:p.map,
    level:p.level, exp:Math.round(p.exp), hp:Math.round(p.hp), maxHp:p.maxHp, dead:p.dead,
    facing:p.facing||0, glow:p.glow, petActive:p.petActive, artifactLayer:p.artifactLayer,
    equipTier: Math.round(['head','shoulder','belly','leg'].reduce((a,k)=>a+(p.equip[k]?.tier||0),0)/4),
    plusAvg: Math.round(['head','shoulder','belly','leg'].reduce((a,k)=>a+(p.equip[k]?.plus||0),0)/4),
    weapon: p.equip.weapon?.weapon || null,
    activePill: Date.now()<p.pillUntil ? p.activePill : null, flyAura: realmOf(p.level)>=10, power: powerOf(p),
    petCompanion: (p.petActive && p.petId) ? {
      id: p.petId, name: p.petName || '本命灵宠', realm: p.petRealm || 0,
      x: Math.round(p.petX), y: Math.round(p.petY),
    } : null,
  }));
}

// ---- 主循环 ----
setInterval(() => {
  const now = Date.now(), dt = 0.1;
  for (const p of players.values()) {
    if (p.dead) {
      if (now >= p.reviveAt) { p.dead = false; p.hp = p.maxHp; p.map = mapForRealm(realmOf(p.level)); p.x = SPAWN_X; p.y = SPAWN_Y; wsSend(p.ws,{t:'revive',byPill:false}); }
      continue;
    }
    const spd = moveSpeedOf(p);
    p.x = clamp(p.x + p.input.mx * spd * dt, 40, W - 40);
    p.y = clamp(p.y + p.input.my * spd * dt, 40, H - 40);
    if (Math.hypot(p.input.mx, p.input.my) > 0.1) p.facing = Math.atan2(p.input.mx, p.input.my);
    // 出战宠物：真实跟随玩家（斜后方 78px），平滑插值，不参与受击
    if (p.petActive && p.petId) {
      const f = p.facing || 0;
      const tx = clamp(p.x - Math.cos(f) * 78 + Math.sin(f) * 44, 40, W - 40);
      const ty = clamp(p.y - Math.sin(f) * 78 - Math.cos(f) * 44, 40, H - 40);
      const k = 1 - Math.exp(-7 * dt);
      p.petX += (tx - p.petX) * k; p.petY += (ty - p.petY) * k;
    }
    p.maxHp = maxHpOf(p);
    if (activeEvent?.id === 'spring' && Math.hypot(p.x-activeEvent.x,p.y-activeEvent.y) < 240)
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.05);
  }
  // 碰撞层：玩家/怪物/宠物均有半径，禁止模型重叠
  const PR = CFG.collision.player, MR = CFG.collision.monster, PETR = CFG.collision.pet;
  const rad = o => o.kind==='pet' ? PETR : MR;
  const separate = (a,b,ra,rb,strength=.6)=>{
    const dx=b.x-a.x, dy=b.y-a.y, d=Math.hypot(dx,dy)||.01, min=ra+rb;
    if(d>=min) return 0;
    const push=(min-d)*strength, nx=dx/d, ny=dy/d;
    a.x=clamp(a.x-nx*push,40,W-40); a.y=clamp(a.y-ny*push,40,H-40);
    b.x=clamp(b.x+nx*push,40,W-40); b.y=clamp(b.y+ny*push,40,H-40);
    return min-d;
  };
  const units=[...monsters,...pets];
  // 场景障碍碰撞：玩家与怪物均不可穿入石头/石柱/礁石/晶簇
  const pushObstacle = (o, radius) => {
    for (const b of (OBSTACLES[o.map] || [])) {
      const dx=o.x-b.x, dy=o.y-b.y, d=Math.hypot(dx,dy)||.01, min=radius+b.r;
      if (d < min) {
        const push=min-d;
        o.x=clamp(o.x+dx/d*push,40,W-40); o.y=clamp(o.y+dy/d*push,40,H-40);
      }
    }
  };
  for (const p of players.values()) if (!p.dead) pushObstacle(p, PR);
  for (const m of units) if (m.hp > 0) pushObstacle(m, rad(m));
  for (const m of units) {
    if (m.hp <= 0) continue;
    if (m.wanderUntil === undefined) { m.wanderUntil = 0; m.wx = rand(-1,1); m.wy = rand(-1,1); }
    const aggro = CFG.combat.aggroRadius, stopDist = PR + rad(m) + CFG.collision.stopPad;
    let target = null, best = aggro;
    for (const p of players.values()) {
      if (p.dead || p.map !== m.map) continue;
      const d = Math.hypot(m.x-p.x, m.y-p.y);
      if (d < best) { best = d; target = p; }
    }
    let vx, vy, spd;
    if (target) {
      const d = best || 1;
      const rx = (target.x-m.x)/d, ry = (target.y-m.y)/d;
      if (best > stopDist) {
        // 追击：径向接近 + 轻微侧移，避免所有怪排成一条线
        vx = rx - ry * m.orbitDir * .22; vy = ry + rx * m.orbitDir * .22;
        spd = CFG.combat.chaseSpeed;
      } else {
        // 到达攻击距离后持续环绕 + 小幅进退，绝不静止僵住
        const pulse = Math.sin(now * .002 + m.orbitPhase) * .35;
        vx = -ry * m.orbitDir + rx * pulse;
        vy = rx * m.orbitDir + ry * pulse;
        spd = 38;
      }
      if (best <= stopDist + 16) {
        const def = playerDef(target);
        const dr = def / (def + 40 * Math.pow(1.35, realmOf(target.level)));
        target.hp -= Math.max(1, m.atk * (1 - dr)) * dt * (m.kind==='pet' ? 0.5 : 1.2);
        if (target.hp <= 0) {
          target.dead = true; target.reviveAt = now + 8000; target.hp = 0;
          wsSend(target.ws, { t:'death', by: m.name });
        }
      }
    } else {
      if (now > m.wanderUntil) {
        m.wanderUntil = now + rand(1200, 3200);
        const a = rand(0, Math.PI*2); m.wx = Math.cos(a); m.wy = Math.sin(a);
      }
      vx = m.wx; vy = m.wy; spd = CFG.combat.wanderSpeed;
    }
    m.x = clamp(m.x + vx * spd * dt, 40, W - 40);
    m.y = clamp(m.y + vy * spd * dt, 40, H - 40);
    if (m.x<=41 || m.x>=W-41) m.wx = -m.wx;
    if (m.y<=41 || m.y>=H-41) m.wy = -m.wy;
  }
  for (const p of players.values()) {
    if (p.dead) continue;
    for (const m of units) {
      if (m.map !== p.map || m.hp <= 0) continue;
      const dx=m.x-p.x, dy=m.y-p.y, d=Math.hypot(dx,dy)||.01, min=PR+rad(m);
      if (d < min) {
        const push=min-d, nx=dx/d, ny=dy/d;
        p.x=clamp(p.x-nx*push*.85,40,W-40); p.y=clamp(p.y-ny*push*.85,40,H-40);
        m.x=clamp(m.x+nx*push*.15,40,W-40); m.y=clamp(m.y+ny*push*.15,40,H-40);
      }
    }
  }
  const plist=[...players.values()].filter(p=>!p.dead);
  // 三轮迭代收敛：怪怪 / 玩家互推 / 玩家-怪，保证最终不重叠
  for (let iter=0; iter<8; iter++) {
    for (let i=0;i<units.length;i++) for (let j=i+1;j<units.length;j++) {
      const a=units[i], b=units[j];
      if (a.map===b.map && a.hp>0 && b.hp>0) separate(a,b,rad(a),rad(b),.5);
    }
    for (let i=0;i<plist.length;i++) for (let j=i+1;j<plist.length;j++)
      if (plist[i].map===plist[j].map) separate(plist[i],plist[j],PR,PR,.5);
    for (const p of plist) for (const m of units) {
      if (m.map !== p.map || m.hp <= 0) continue;
      const dx=m.x-p.x, dy=m.y-p.y, d=Math.hypot(dx,dy)||.01, min=PR+rad(m);
      if (d < min) {
        const push=min-d, nx=dx/d, ny=dy/d;
        m.x=clamp(m.x+nx*push,40,W-40); m.y=clamp(m.y+ny*push,40,H-40);
      }
    }
  }
  if (players.size > stats.peakOnline) { stats.peakOnline = players.size; statsDirty = true; }
  // 宝箱过期回收：没人捡的箱子 60 秒后消失，避免地图上堆满箱子拖垮渲染
  for (let i = boxes.length - 1; i >= 0; i--) if (boxes[i].expire && now > boxes[i].expire) boxes.splice(i, 1);
  // 兴趣管理（AOI）：只广播玩家视野半径内的怪物/宠物/宝箱，避免大地图带宽爆炸
  const snaps = snapshotPlayers(), R = CFG.world.aoiRadius;
  for (const p of players.values()) {
    const vis = o => o.map === p.map && Math.hypot(o.x - p.x, o.y - p.y) < R;
    wsSend(p.ws, { t:'state', players: snaps, monsters: monsters.filter(vis),
      boxes: boxes.filter(vis), pets: pets.filter(vis), event: activeEvent, aiText, now });
  }
}, 1000 / CFG.tickHz);

// 任务进度实时同步到客户端
setInterval(() => { for (const p of players.values()) wsSend(p.ws, { t:'tasks', list: taskList(p) }); }, 1500);

setInterval(() => {
  if (activeEvent && Date.now() > activeEvent.until) { activeEvent = null; aiText = '天地归于清明。'; return; }
  if (activeEvent) return;
  const total = CFG.events.reduce((a,e)=>a+e.weight,0);
  let r = Math.random() * total;
  const ev = CFG.events.find(e => (r -= e.weight) <= 0) || CFG.events[0];
  const host = [...players.values()][0];
  activeEvent = { id: ev.id, name: ev.name, until: Date.now() + CFG.eventDurationMs,
    x: host ? Math.round(host.x) : CX, y: host ? Math.round(host.y) : CY };
  aiText = `${ev.name}降临，道友速往！`;
  if (ev.id === 'chest') {
    // 全服天降宝箱：每个活跃玩家所在地图刷 2 个稀有公共宝箱（先到先得）
    const maps = [...new Set([...players.values()].map(p => p.map))];
    for (const map of maps) {
      const g = map === 7 ? realmOf([...players.values()].find(p=>p.map===map)?.level || 0) : (CFG.maps[map]?.realms?.[0] ?? 0);
      for (let i=0;i<2;i++) boxes.push({ id:uid('b'), map, x:clamp((host?.x||CX)+rand(-380,380),80,W-80), y:clamp((host?.y||CY)+rand(-300,300),80,H-80),
        realm:g, rare:true, owner:null, world:true, expire: Date.now() + CFG.boxTtlMs * 2 });
    }
  }
  updateAiText(ev.name);
}, 3000);

const LISTEN_PORT = Number(process.env.PORT || CFG.port);
const LISTEN_HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : CFG.host); // 云平台注入 PORT 时默认监听 0.0.0.0
server.listen(LISTEN_PORT, LISTEN_HOST, () => {
  console.log(`修仙联机服务 v2: http://${CFG.host}:${CFG.port}  (WS 同端口)`);
  console.log(`境界 ${CFG.realms.length} × ${CFG.subLevels} | 地图 ${CFG.maps.length} | 存档 ${saves.size} | AI播报 ${CFG.agnes.enabled ? 'ON' : 'OFF'}`);
});
