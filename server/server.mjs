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
// 数据目录可用 XIUXIAN_DATA_DIR 覆盖：本地测试指向仓库外，部署包不携带任何存档文件
const DATA_DIR = process.env.XIUXIAN_DATA_DIR ? path.resolve(process.env.XIUXIAN_DATA_DIR) : path.join(DIR, 'data');
const SAVE_FILE = path.join(DATA_DIR, path.basename(CFG.save.file));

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
  9: ['immortalQilin','immortalQilin'],
};
const BOSS_TITLE = { 0:'木妖王', 1:'沙王', 2:'渊蛟王', 3:'山君', 4:'天将', 5:'异变体', 6:'尸王', 7:'晶兽王', 9:'万劫魔主' };

const players = new Map();
const monsters = [];
const boxes = [];
const pets = [];
let worldBoss = null;
let nextBossSpawn = Date.now() + 3000; // 启动 3 秒后刷首只，方便立刻体验
let raidBoss = null;
let nextRaidSpawn = Date.now() + 3000;
let activeEvent = null;
let aiText = '天地异动，道友留意！';
let seq = 1;
const uid = p => p + (seq++);

// ---- 轻量埋点：只记聚合数字与匿名统计，不收集任何个人身份信息 ----
const STATS_FILE = path.join(DATA_DIR, 'stats.json');
const stats = {
  bootAt: Date.now(), pageViews: 0, sessions: 0, uniqueTokens: 0,
  totalKills: 0, totalBoxes: 0, totalTribs: 0, totalTribOk: 0, deaths: 0,
  peakOnline: 0, duration: { n: 0, sumSec: 0, b10: 0, b60: 0, b300: 0, b900: 0 },
  funnel: { moved: 0, killed: 0, opened: 0, trib: 0, realm2: 0 },
  steps: { openBox: 0, equip: 0, swordQi: 0, levelup: 0, offlineClaim: 0, duelSend: 0, duelAccept: 0 },
  retention: { d1: 0, d7: 0, d30: 0 },
  firstSeen: {},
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
function markStep(p, name) {
  if (!p || !p._step) return;
  if (p._step[name]) return;
  p._step[name] = 1;
  if (stats.steps[name] != null) stats.steps[name]++;
  statsDirty = true;
}
function trackReturn(token) {
  const day = dayKey();
  const rec = stats.firstSeen[token] || (stats.firstSeen[token] = { d: day });
  const diff = Math.round((Date.parse(day) - Date.parse(rec.d)) / 86400000);
  if (diff >= 1 && !rec.d1) { stats.retention.d1++; rec.d1 = 1; statsDirty = true; }
  if (diff >= 7 && !rec.d7) { stats.retention.d7++; rec.d7 = 1; statsDirty = true; }
  if (diff >= 30 && !rec.d30) { stats.retention.d30++; rec.d30 = 1; statsDirty = true; }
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
    await backupSaves();
  } catch (e) { console.error('save failed', e.message); }
}
// 存档滚动备份：每 10 分钟一份带时间戳快照，保留最近 12 份，防沙箱重建或误写丢档
let lastBackup = 0;
async function backupSaves() {
  const now = Date.now();
  if (now - lastBackup < 600000) return;
  lastBackup = now;
  try {
    const dir = path.join(DATA_DIR, 'backup');
    await fs.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
    await fs.copyFile(SAVE_FILE, path.join(dir, `saves-${stamp}.json`));
    const files = (await fs.readdir(dir)).filter(f => f.startsWith('saves-') && f.endsWith('.json')).sort();
    while (files.length > 12) await fs.unlink(path.join(dir, files.shift()));
  } catch (e) { console.error('backup failed', e.message); }
}
// 启动时若已有存档，立即留一份初始快照
backupSaves();
// ---- 异步斗法帖（不要求双方同时在线）----
const DUEL_FILE = path.join(DATA_DIR, 'duels.json');
let duels = [];
try { const raw = await fs.readFile(DUEL_FILE, 'utf8'); const arr = JSON.parse(raw); if (Array.isArray(arr)) duels = arr; } catch {}
let duelDirty = false;
async function persistDuels() {
  if (!duelDirty) return;
  duelDirty = false;
  try { await fs.mkdir(path.dirname(DUEL_FILE), { recursive: true });
    await fs.writeFile(DUEL_FILE, JSON.stringify(duels.slice(-CFG.duel.max)), 'utf8'); } catch {}
}
setInterval(persistDuels, 10000);
// ---- 宗门：创建/加入/退出 + 宗门战力汇总 ----
const SECT_FILE = path.join(DATA_DIR, 'sects.json');
let sects = new Map();
try { const raw = await fs.readFile(SECT_FILE, 'utf8'); const arr = JSON.parse(raw); if (Array.isArray(arr)) sects = new Map(arr.map(s => [s.id, s])); } catch {}
let sectDirty = false;
async function persistSects() {
  if (!sectDirty) return; sectDirty = false;
  try { await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(SECT_FILE, JSON.stringify([...sects.values()]), 'utf8'); } catch {}
}
setInterval(persistSects, 5000);
// 清理已失效宗门引用（存档/宗门文件不同步时自愈）
for (const s of sects.values()) s.members = (s.members || []).filter(t => saves.has(t));
const sectOf = p => p.sectId ? sects.get(p.sectId) : null;
function sectView(s, viewer) {
  const members = (s.members || []).map(t => {
    const d = players.get(t) || saves.get(t);
    return { token: t, name: d?.name || '道友', level: d?.level || 0, rebirth: d?.rebirth || 0,
      power: d ? powerOf(d) : 0, online: players.has(t) };
  }).sort((a, b) => b.power - a.power);
  return { id: s.id, name: s.name, leader: s.leader, motto: s.motto || '', created: s.created,
    members, count: members.length, power: members.reduce((a, m) => a + m.power, 0), mine: viewer === s.id };
}
function sectRankList() {
  return [...sects.values()].map(s => sectView(s, null))
    .sort((a, b) => b.power - a.power || b.count - a.count).slice(0, 20)
    .map((s, i) => ({ rank: i + 1, id: s.id, name: s.name, count: s.count, power: s.power, leader: s.leader }));
}
function duelList(token) {
  const cut = Date.now() - (CFG.duel?.ttlMs || 86400000);
  duels = duels.filter(d => d.created > cut);
  return duels.slice(-12).reverse().map(d => ({
    id: d.id, name: d.name, cls: d.cls, realm: d.realm, power: d.power,
    created: d.created, beats: Object.keys(d.beats || {}).length,
    beat: !!(token && d.beats && d.beats[token]),
    mine: d.from === token,
  }));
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
// 安全落脚：清除目标地图出生点附近明显高于新境界的存量怪与宝箱，重刷适配怪
function sanctuary(mapId, realm, cx = SPAWN_X, cy = SPAWN_Y, radius = 900) {
  for (let i = monsters.length - 1; i >= 0; i--) {
    const m = monsters[i];
    if (m.map === mapId && !m.tower && !m.worldBoss && !m.raidBoss && m.realm > realm + 1 && Math.hypot(m.x - cx, m.y - cy) < radius) monsters.splice(i, 1);
  }
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i];
    if (b.map === mapId && b.realm > realm + 1 && Math.hypot(b.x - cx, b.y - cy) < radius) boxes.splice(i, 1);
  }
  // 全服妖王不删除，但若贴着新号出生点则挪到地图中心，避免复活即被秒
  for (const m of monsters) {
    if (m.worldBoss && m.map === mapId && m.realm > realm + 2 && Math.hypot(m.x - cx, m.y - cy) < 700) {
      m.x = CX; m.y = CY;
    }
  }
  ensureSpawns(mapId, realm, 'monster');
  ensureSpawns(mapId, realm, 'pet');
}
// 复活/轮回后落到适配自身境界的地图，清高怪并给短时保护
function respawnAt(p, now = Date.now()) {
  const g = realmOf(p.level), dest = mapForRealm(g);
  p.dead = false; p.hp = p.maxHp; p.map = dest; p.x = SPAWN_X; p.y = SPAWN_Y;
  p.spawnProtect = now + 4000;
  sanctuary(dest, g);
  wsSend(p.ws, { t:'map', id: dest, name: CFG.maps.find(x => x.id === dest)?.name || '' });
}
// 无尽劫塔：按层数缩放的试炼妖王，击杀自动进下一层
function spawnTowerMonster(p, floor) {
  const T = CFG.tower || {};
  const g = realmOf(p.level);
  const hp = Math.round(120 * Math.pow(1.45, g) * (1 + floor * (T.hpPerFloor ?? 0.22)));
  const pool = Object.values(MONSTER_FORMS);
  const form = (pool[floor % pool.length] || MONSTER_FORMS[0])[floor % 2];
  const m = {
    id: uid('tw'), kind: 'monster', map: 8,
    x: clamp(SPAWN_X + rand(-140, 140), 80, W - 80), y: clamp(SPAWN_Y + rand(-140, 140), 80, H - 80),
    realm: g, form, elite: true, tower: true, towerFloor: floor, towerOwner: p.id,
    hp, maxHp: hp, atk: Math.round(6 * Math.pow(1.38, g) * (1 + floor * (T.atkPerFloor ?? 0.06))),
    orbitDir: 1, orbitPhase: 0, damage: {}, respawn: 0,
    name: `劫塔第 ${floor} 层 · 试炼妖王`,
  };
  monsters.push(m);
  return m;
}
// 全服妖王：常驻一只，所有在线玩家同图共斩，按伤害贡献发奖
function spawnWorldBoss() {
  const B = CFG.worldBoss;
  if (!B || worldBoss || monsters.some(m => m.worldBoss)) return;
  const online = [...players.values()].filter(p => !p.dead);
  const realm = online.reduce((a, p) => Math.max(a, realmOf(p.level)), 0);
  const map = B.map ?? 0;
  const host = online.find(p => p.map === map) || online[0];
  const a = rand(0, Math.PI * 2), d = rand(160, 260);
  const x = clamp((host?.x ?? CX) + Math.cos(a) * d, 80, W - 80);
  const y = clamp((host?.y ?? CY) + Math.sin(a) * d, 80, H - 80);
  const hp = Math.round(B.baseHp + (B.hpPerRealm || 600) * realm);
  const forms = MONSTER_FORMS[map] || MONSTER_FORMS[0];
  const m = {
    id: uid('wb'), kind: 'monster', map, x, y, realm,
    form: forms[1] || forms[0], elite: true, worldBoss: true,
    hp, maxHp: hp, atk: Math.round((B.atkBase || 8) * (1 + realm * 0.35)),
    orbitDir: 1, orbitPhase: 0, damage: {}, respawn: 0,
    name: B.name || '全服妖王',
  };
  monsters.push(m);
  worldBoss = m;
  aiText = `${m.name}降临，道友速往共斩！`;
  broadcast({ t:'state', players: snapshotPlayers(), monsters, boxes, pets, event: activeEvent, aiText });
  broadcast({ t:'announce', kind:'legend',
    text:`⚡ 全服妖王「${m.name}」降临 ${CFG.maps[map]?.name||'原始丛林'}！共斩可上榜领奖` });
}
// 万劫魔渊：全服共享 1 亿血超级 Boss，每破一档全员领奖且 Boss 递增狂暴
function spawnRaidBoss() {
  const B = CFG.raidBoss;
  if (!B || raidBoss || monsters.some(m => m.raidBoss)) return;
  const map = B.map ?? 9;
  const forms = MONSTER_FORMS[map] || MONSTER_FORMS[4];
  const m = {
    id: uid('raid'), kind:'monster', map, x: CX, y: CY, realm: 17, form: forms[1] || forms[0],
    elite: true, raidBoss: true, hp: B.hp, maxHp: B.hp, atk: B.atkBase,
    orbitDir: 1, orbitPhase: 0, damage: {}, respawn: 0, tierReached: 0, spawnedAt: Date.now(),
    name: B.name || '混沌元祖',
  };
  monsters.push(m);
  raidBoss = m;
  aiText = `万劫魔渊已开，${m.name} 待诸道友共斩！`;
  broadcast({ t:'state', players: snapshotPlayers(), monsters, boxes, pets, event: activeEvent, aiText });
  broadcast({ t:'announce', kind:'legend',
    text:`🔥 魔渊开启！「${m.name}」${(B.hp/1e8).toFixed(0)}亿血降临万劫魔渊，破档全员领奖` });
}
function awardRaidTier(m, tier) {
  const B = CFG.raidBoss || {};
  let awarded = 0;
  for (const [pid, dmg] of Object.entries(m.damage)) {
    if (dmg < (B.minTierDamage || 500)) continue;
    const p = players.get(pid);
    if (!p) continue;
    p.lingshi += B.tierLingshi || 120;
    p.upgradeStones += B.tierStones || 2;
    p.hp = p.maxHp; // 破档即回满血：把「磨血」切成有节奏的续航节点
    wsSend(p.ws, { t:'heal', amount: p.maxHp, hp: p.maxHp, maxHp: p.maxHp });
    boxes.push({ id: uid('b'), map: m.map, x: clamp(m.x + rand(-40,40), 60, W-60),
      y: clamp(m.y + rand(-40,40), 60, H-60), realm: 17, rare: true, owner: pid, gift: true, boost: 2,
      expire: Date.now() + (CFG.boxTtlMs || 60000) * 2 });
    wsSend(p.ws, { t:'raidTier', tier, total: B.tiers || 10,
      lingshi: B.tierLingshi || 120, stones: B.tierStones || 2 });
    awarded++;
  }
  m.atk = Math.round((B.atkBase || 26) * (1 + tier * (B.ragePerTier || 0.12)));
  broadcast({ t:'announce', kind:'legend',
    text:`🔥 万劫魔渊破第 ${tier}/${B.tiers||10} 档！魔主狂暴 +${Math.round(tier*(B.ragePerTier||0.12)*100)}% · ${awarded} 人道友领奖` });
}
function raidRankList() {
  const m = raidBoss;
  if (!m) return { list: [], total: 0, hp: 0, maxHp: 0, tier: 0 };
  const list = Object.entries(m.damage)
    .map(([pid, dmg]) => ({ pid, name: players.get(pid)?.name || '离线道友', dmg: Math.round(dmg) }))
    .sort((a,b) => b.dmg - a.dmg).slice(0, 12)
    .map((x, i) => ({ ...x, rank: i + 1, pct: +(x.dmg / m.maxHp * 100).toFixed(2) }));
  return { list, total: Math.round(m.maxHp - m.hp), hp: Math.round(m.hp), maxHp: m.maxHp, tier: m.tierReached || 0 };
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
function makeEquipment(tier, boost = 0, forceRarity = null) {
  const slot = CFG.slots[Math.floor(Math.random() * CFG.slots.length)];
  const weapon = slot === 'weapon' ? CFG.weapons[Math.floor(Math.random()*CFG.weapons.length)] : null;
  const suffix = weapon || ({head:'冠',shoulder:'肩甲',belly:'法袍',leg:'战靴'}[slot]);
  const rar = (forceRarity && CFG.rarities.find(x => x.id === forceRarity)) || rollRarity(boost);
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
// 飞升轮回前世加成：每世 +25% 经验 / +15% 攻防血，上限 10 世
const rebirthLives = p => Math.min(p.rebirth || 0, CFG.rebirth?.maxBonusLives ?? 10);
const rebirthExpMul = p => 1 + rebirthLives(p) * (CFG.rebirth?.expPerLife ?? 0.25);
const rebirthStatMul = p => 1 + rebirthLives(p) * (CFG.rebirth?.atkPerLife ?? 0.15);
const maxHpOf = p => Math.round(100 * Math.pow(1.35, realmOf(p.level)) * (1 + perkSum(p, 'hpPct')) * rebirthStatMul(p));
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
    swordQi: p.swordQi, qiBursts: p.qiBursts,
    hp: p.hp, materials: p.materials, stones: p.stones, upgradeStones: p.upgradeStones,
    revivePills: p.revivePills, lingshi: p.lingshi, bag: p.bag, pills: p.pills, equip: p.equip,
    artifactLayer: p.artifactLayer, artifactForm: p.artifactForm, petId: p.petId, petActive: p.petActive,
    petName: p.petName, petRealm: p.petRealm, task: p.task, perks: p.perks, perkOffer: p.perkOffer,
    boxesOpened: p.boxesOpened || 0, rebirth: p.rebirth || 0,
    towerFloor: p.towerFloor || 0, towerBest: p.towerBest || 0, sectId: p.sectId || null,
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
    swordQi: 0, qiBursts: 0, firstBox: true,
    perks: {}, perkOffer: null, offline: null,
    rebirth: 0, towerFloor: 0, towerBest: 0, sectId: null,
    task: freshTaskState(), createdAt: Date.now(),
  };
  const old = saves.get(p.token);
  if (old) {
    for (const k of ['name','cls','exp','level','tribFail','materials','stones','upgradeStones','revivePills',
      'lingshi','bag','pills','equip','artifactLayer','artifactForm','petId','petActive','petName','petRealm','createdAt',
      'perks','perkOffer','boxesOpened','swordQi','qiBursts','rebirth','towerFloor','towerBest','sectId'])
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
  p.petOrbit = typeof p.petOrbit === 'number' ? p.petOrbit : Math.random() * Math.PI * 2;
  p.petX = clamp(p.x + Math.cos(p.petOrbit) * 220, 40, W - 40);
  p.petY = clamp(p.y + Math.sin(p.petOrbit) * 220, 40, H - 40);
  p.petDir = p.petOrbit + Math.PI / 2;
  players.set(id, p);
  const rg = realmOf(p.level);
  const mainMap = CFG.maps.find(m => m.type === 'main' && m.realms.includes(rg))?.id ?? 0;
  p.map = mainMap;
  ensureSpawns(p.map, rg, 'monster'); ensureSpawns(p.map, rg, 'pet');
  savePlayer(p);
  stats.sessions++;
  if (!seenTokens.has(p.token)) { seenTokens.add(p.token); stats.uniqueTokens++; }
  p._stat = { startAt: Date.now(), kills: 0, boxes: 0, tribs: 0, moved: 0 };
  p._step = {};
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
  return Math.round((base * mul + wep) * rebirthStatMul(p));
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
  return Math.round(def * rebirthStatMul(p));
}
// 小境界自动突破：只在「非大境末层」自动升级，跨大境必须渡劫
function applyExp(p) {
  let leveled = 0;
  while (p.level < 161 && subOf(p.level) < CFG.subLevels - 1 && p.exp >= expTotal(p.level + 1)) { p.level++; leveled++; }
  if (leveled) {
    p.maxHp = maxHpOf(p);
    markStep(p, 'levelup');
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
      const fresh = !msg.token || !saves.has(msg.token); // makePlayer 会立即存档，必须在建档前判新号
      const token = typeof msg.token === 'string' ? msg.token.slice(0, 64) : null;
      const np = makePlayer(msg.name, msg.cls, ws, token);
      if (token) trackReturn(token);
      wsSend(ws, { t:'welcome', id: np.id, token: np.token, realms: CFG.realms, maps: CFG.maps,
        classes: CFG.classes, pills: CFG.pills, combat: CFG.combat, collision: CFG.collision,
        tasks: CFG.tasks, slotNames: CFG.slotNames, economy: CFG.economy, eventDurationMs: CFG.eventDurationMs,
        obstacles: OBSTACLES, landmarks: LANDMARKS, world: CFG.world,
        skills: CFG.skills, rarities: CFG.rarities, affixes: CFG.affixes, perks: CFG.perks, skillUnlock: CFG.skillUnlock, offline: CFG.offline,
        expBase: CFG.expBase, expRealmRatio: CFG.expRealmRatio, expLevelMul: CFG.expLevelMul, expSubStep: CFG.expSubStep,
        tribulationStart: CFG.tribulationStart, tribulationStep: CFG.tribulationStep, tribulationFailBonus: CFG.tribulationFailBonus,
        restored: !!msg.token && saves.has(msg.token) });
      // 开局见面礼：出生点旁放一只专属灵匣 + 三只近身妖兽，2 秒开打、10 秒出货
      if (fresh) {
        boxes.push({ id: uid('b'), map: np.map, x: clamp(np.x + 55, 40, W - 40), y: clamp(np.y + 35, 40, H - 40),
          realm: 0, rare: true, owner: np.id, gift: true, expire: Date.now() + 180000 });
        for (let i = 0; i < 3; i++) {
          const m = spawnMonster(np.map, 0, false, false, { x: np.x, y: np.y });
          for (let k = 0; k < 12; k++) {
            const a = rand(0, Math.PI * 2), d = rand(155, 225);
            const x = clamp(np.x + Math.cos(a) * d, 80, W - 80), y = clamp(np.y + Math.sin(a) * d, 80, H - 80);
            if (!(OBSTACLES[np.map] || []).some(o => Math.hypot(o.x - x, o.y - y) < o.r + 50)) { m.x = x; m.y = y; break; }
          }
        }
      }
      syncSelf(np);
      if (worldBoss && !np.dead) wsSend(ws, { t:'announce', kind:'legend',
        text:`⚡ 全服妖王「${worldBoss.name}」正在 ${CFG.maps[worldBoss.map]?.name||'原始丛林'}（${Math.round(worldBoss.hp/worldBoss.maxHp*100)}%），速来共斩！` });
      if (raidBoss && !np.dead) wsSend(ws, { t:'announce', kind:'legend',
        text:`🔥 万劫魔渊「${raidBoss.name}」已破 ${raidBoss.tierReached||0}/10 档，剩 ${(raidBoss.hp/1e8).toFixed(2)} 亿血！` });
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
    if (p.map === 8 && m.id !== 8) {
      for (let i = monsters.length - 1; i >= 0; i--)
        if (monsters[i].tower && monsters[i].towerOwner === p.id) monsters.splice(i, 1);
    }
    p.map = m.id; p.x = SPAWN_X; p.y = SPAWN_Y;
    if (m.type === 'tower') {
      p.towerFloor = 1;
      spawnTowerMonster(p, 1);
      wsSend(ws, { t:'tower', floor: 1, best: p.towerBest || 0 });
    } else if (m.type === 'raid') {
      wsSend(ws, { t:'raidRank', ...raidRankList() });
    } else {
      ensureSpawns(m.id, g, 'monster'); ensureSpawns(m.id, g, 'pet');
    }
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
      // 手动普攻（auto!==true）在附近无怪时可压制宠物血量供抓捕；
      // 自动战斗不回退打宠物，避免无限打「保底 1 血」的灵兽造成打不死的观感
      let pool = monsters.filter(o => o.map===p.map && o.hp>0 && dist(o,p) < range);
      if (!pool.length && !sk && !msg.auto) pool = pets.filter(o => o.map===p.map && o.hp>0 && dist(o,p) < range);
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
        // 击退减半，避免自动战斗把怪永久风筝在攻击距离外（表现为「怪不主动打人」）
        const kb = CFG.combat.knockback * (sk ? 1.6 : 1) * (target.raidBoss ? .15 : .45);
        target.x = clamp(target.x + (target.x-p.x)/d * kb, 40, W - 40);
        target.y = clamp(target.y + (target.y-p.y)/d * kb, 40, H - 40);
        if (ls > 0) lsHeal += dmg * ls * (target.raidBoss ? 2 : 1); // 魔渊吸血翻倍，鼓励续航构筑
      }
      wsSend(ws, { t:'hit', dmg, crit, target: target.id, x: Math.round(target.x), y: Math.round(target.y),
        isPet: target.kind==='pet', skill: skillId || false });
      if (target.raidBoss) {
        const tiers = CFG.raidBoss?.tiers || 10;
        while ((target.tierReached || 0) < tiers &&
               (target.maxHp - target.hp) >= (target.tierReached + 1) * target.maxHp / tiers) {
          target.tierReached = (target.tierReached || 0) + 1;
          awardRaidTier(target, target.tierReached);
        }
      }
      if (target.worldBoss && !target._warned && target.hp > 0 && target.hp / target.maxHp <= .3) {
        target._warned = true;
        broadcast({ t:'announce', kind:'legend', text:`⚠️「${target.name}」濒危！最后一击抢伤害榜` });
      }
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
      // 低压设计：渡劫失败不扣进度、不扣血，改为「天雷淬体」立即送满剑意爆发
      p.tribFail++;
      p.swordQi = 100;
      triggerSwordQiBurst(p);
    }
    bumpTask(p, 'trib', 1);
    if (ok) markStep(p, 'trib');
    stats.totalTribs++; if (ok) stats.totalTribOk++; if (p._stat) p._stat.tribs++; statsDirty = true;
    wsSend(ws, { t:'trib', ok, rate, level: p.level, exp: Math.round(p.exp),
      loss: ok ? 0 : Math.round(CFG.tribulationLossRatio*100), bolts,
      realm: CFG.realms[realmOf(p.level)], sub: subOf(p.level)+1,
      offer: ok ? p.perkOffer : null, power: powerOf(p) });
    if (ok) broadcast({ t:'announce', kind:'trib', text:`${p.name} 渡劫成功，晋升 ${CFG.realms[realmOf(p.level)]}！` });
    return;
  }
  if (msg.t === 'reincarnate') {
    if (p.level < 161 || p.exp < expTotal(161)) return wsSend(ws, { t:'err', msg:'需修至混沌九层圆满方可飞升轮回' });
    p.rebirth = (p.rebirth || 0) + 1;
    p.level = 0; p.exp = expTotal(0); p.tribFail = 0;
    // 飞升保留已穿戴装备、背包、宝石/升级石与全部资源，只重置境界与临时状态
    p.combo = 0; p.comboUntil = 0; p.swordQi = 0; p.perkOffer = null;
    p.towerFloor = 0; p.dead = false;
    const dest = mapForRealm(realmOf(p.level));
    p.map = dest; p.x = SPAWN_X; p.y = SPAWN_Y; p.spawnProtect = Date.now() + 8000;
    for (let i = monsters.length - 1; i >= 0; i--)
      if (monsters[i].tower && monsters[i].towerOwner === p.id) monsters.splice(i, 1);
    sanctuary(dest, realmOf(p.level));
    p.maxHp = maxHpOf(p); p.hp = p.maxHp;
    savePlayer(p); // 世数立即落盘，避免 5 秒定时保存窗口内断线丢世
    syncSelf(p);
    wsSend(ws, { t:'map', id: dest, name: CFG.maps.find(x => x.id === dest)?.name || '' });
    wsSend(ws, { t:'rebirth', life: p.rebirth, expMul: rebirthExpMul(p), statMul: rebirthStatMul(p) });
    broadcast({ t:'rebirthBanner', name: p.name, life: p.rebirth, token: p.token,
      expPct: Math.round((rebirthExpMul(p)-1)*100), statPct: Math.round((rebirthStatMul(p)-1)*100) });
    broadcast({ t:'announce', kind:'legend',
      text:`⚡ 飞升大典：${p.name} 证道第 ${p.rebirth} 世，天道降下加护！` });
    broadcast({ t:'state', players: snapshotPlayers(), monsters, boxes, pets, event: activeEvent, aiText });
    return;
  }
  if (msg.t === 'dismantle') {
    const mode = String(msg.mode || 'all');
    const val = msg.value;
    const rarIdx = r => Math.max(0, CFG.rarities.findIndex(x => x.id === r));
    const keep = [], gone = [];
    for (const e of (p.bag || [])) {
      let hit = false;
      if (mode === 'all') hit = true;
      else if (mode === 'tier') hit = (e.tier || 0) <= +val;
      else if (mode === 'rarity') hit = rarIdx(e.rarity) <= +val;
      else if (mode === 'one') hit = e.uid === val;
      if (hit) gone.push(e); else keep.push(e);
    }
    if (!gone.length) return wsSend(ws, { t:'err', msg:'没有符合条件的背包装备' });
    let lingshi = 0, stones = 0, mats = 0;
    for (const e of gone) {
      const ri = rarIdx(e.rarity);
      lingshi += 4 + (e.tier || 0) * 3 + ri * 8;
      if (ri >= 3) stones += 1;
      mats += 1;
    }
    p.bag = keep;
    p.lingshi = (p.lingshi || 0) + lingshi;
    p.upgradeStones = (p.upgradeStones || 0) + stones;
    p.materials = p.materials || {};
    const matName = CFG.realms[realmOf(p.level)] || CFG.realms[0];
    p.materials[matName] = (p.materials[matName] || 0) + mats;
    syncSelf(p);
    wsSend(ws, { t:'dismantle', count: gone.length, lingshi, stones, mats, matName, mode });
    return;
  }
  if (msg.t === 'reforge') {
    const slot = msg.slot, e = p.equip[slot];
    if (!e || !CFG.slots.includes(slot)) return wsSend(ws, { t:'err', msg:'该部位没有装备' });
    const cost = 40 + (e.tier || 0) * 10;
    if (p.lingshi < cost || p.upgradeStones < 1) return wsSend(ws, { t:'err', msg:`重铸需 ${cost} 灵石 + 1 升级石` });
    p.lingshi -= cost; p.upgradeStones -= 1;
    const rar = CFG.rarities.find(r => r.id === e.rarity) || CFG.rarities[0];
    const pool = [...CFG.affixes], affixes = [];
    const n = Math.min(rar.affixes, pool.length);
    for (let i = 0; i < n; i++) {
      const a = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      affixes.push({ k:a.k, name:a.name, v:+((a.min + Math.random() * (a.max - a.min)) * rar.mul).toFixed(3) });
    }
    e.affixes = affixes;
    e.score = Math.round(100 + affixes.reduce((s, a) => s + a.v * (CFG.affixes.find(x => x.k === a.k)?.score || 1) * 100, 0));
    setGlow(p);
    syncSelf(p);
    wsSend(ws, { t:'reforge', slot, equip: e, cost });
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
    // 首箱必出宝品以上（2 词缀），前三箱保底高稀有度：让「开箱出货」在开局 10 秒内必然发生
    const boost = p.boxesOpened < 3 ? 2 : (b.world ? 2 : b.rare ? 1 : 0);
    const firstGift = p.boxesOpened === 0 && b.gift;
    p.boxesOpened = (p.boxesOpened || 0) + 1;
    markStep(p, 'openBox');
    const eq = makeEquipment(g, boost, firstGift ? 'rare' : null);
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
    respawnAt(p, now);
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
    markStep(p, 'equip');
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
      p.petOrbit = typeof p.petOrbit === 'number' ? p.petOrbit : Math.random() * Math.PI * 2;
      p.petX = clamp(p.x + Math.cos(p.petOrbit) * 220, 40, W - 40);
      p.petY = clamp(p.y + Math.sin(p.petOrbit) * 220, 40, H - 40);
      bumpTask(p, 'capture', 1);
      ensureSpawns(p.map, target.realm, 'pet');
      wsSend(ws,{t:'capture', ok:true, name: target.name});
    } else wsSend(ws,{t:'capture', ok:false, chance: Math.round(chance*100)});
    return;
  }
  if (msg.t === 'petToggle') {
    if (!p.petId) return wsSend(ws,{t:'err',msg:'还没有灵宠，先去野外抓取'});
    p.petActive = !p.petActive;
    p.petOrbit = typeof p.petOrbit === 'number' ? p.petOrbit : Math.random() * Math.PI * 2;
    p.petX = clamp(p.x + Math.cos(p.petOrbit) * 220, 40, W - 40);
    p.petY = clamp(p.y + Math.sin(p.petOrbit) * 220, 40, H - 40);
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
    if (changed > 0) markStep(p, 'equip');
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
    markStep(p, 'offlineClaim');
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
  if (msg.t === 'raidRank') return wsSend(ws,{t:'raidRank', ...raidRankList()});
  if (msg.t === 'sectRank') return wsSend(ws,{t:'sectRank', list: sectRankList()});
  if (msg.t === 'sectList') {
    const mine = sectOf(p);
    return wsSend(ws,{t:'sectList', list: sectRankList(), mine: mine ? sectView(mine, p.sectId) : null});
  }
  if (msg.t === 'sectCreate') {
    if (p.sectId) return wsSend(ws,{t:'err',msg:'已加入宗门，需先退出'});
    const name = String(msg.name||'').trim().slice(0,10);
    if (name.length < 2) return wsSend(ws,{t:'err',msg:'宗门名至少 2 个字'});
    if ([...sects.values()].some(s => s.name === name)) return wsSend(ws,{t:'err',msg:'宗门名已存在'});
    const s = { id: uid('sect'), name, leader: p.token, motto: String(msg.motto||'').trim().slice(0,40),
      members: [p.token], created: Date.now() };
    sects.set(s.id, s); p.sectId = s.id; sectDirty = true; savePlayer(p);
    wsSend(ws,{t:'sect', ...sectView(s, p.sectId)});
    broadcast({t:'announce', kind:'legend', text:`🏯 ${p.name} 创立宗门「${name}」，广纳道友！`});
    return;
  }
  if (msg.t === 'sectJoin') {
    if (p.sectId) return wsSend(ws,{t:'err',msg:'已加入宗门，需先退出'});
    const s = sects.get(msg.id);
    if (!s) return wsSend(ws,{t:'err',msg:'宗门不存在'});
    if ((s.members||[]).length >= 20) return wsSend(ws,{t:'err',msg:'宗门已满（20 人）'});
    s.members.push(p.token); p.sectId = s.id; sectDirty = true; savePlayer(p);
    wsSend(ws,{t:'sect', ...sectView(s, p.sectId)});
    broadcast({t:'announce', kind:'legend', text:`🏯 ${p.name} 加入宗门「${s.name}」`});
    return;
  }
  if (msg.t === 'sectLeave') {
    const s = sectOf(p); if (!s) return wsSend(ws,{t:'err',msg:'尚未加入宗门'});
    s.members = (s.members||[]).filter(t => t !== p.token);
    p.sectId = null; sectDirty = true; savePlayer(p);
    if (!s.members.length) {
      sects.delete(s.id);
      broadcast({t:'announce', kind:'legend', text:`🏯 宗门「${s.name}」已解散`});
    } else {
      if (s.leader === p.token) s.leader = s.members[0];
      broadcast({t:'announce', kind:'legend', text:`🏯 ${p.name} 退出宗门「${s.name}」`});
    }
    wsSend(ws,{t:'sect', mine:false, name:null});
    return;
  }
  if (msg.t === 'shop') return wsSend(ws,{t:'shop', currency:'灵石', actions:['sellMaterial','buy','craft','usePill']});
  if (msg.t === 'duels') return wsSend(ws,{t:'duels', list: duelList(p.token)});
  if (msg.t === 'duel') {
    const D = CFG.duel || {};
    if (msg.act === 'send') {
      if (p.duelCd && now < p.duelCd) return wsSend(ws,{t:'err',msg:'斗法帖冷却中'});
      p.duelCd = now + 60000;
      const d = { id: uid('d'), from: p.token, name: p.name, cls: p.cls,
        realm: CFG.realms[realmOf(p.level)], power: powerOf(p), created: now, beats: {} };
      duels.push(d); if (duels.length > (D.max || 30)) duels.shift();
      duelDirty = true; markStep(p, 'duelSend');
      wsSend(ws,{t:'duel', ok:true, act:'send', id:d.id});
      broadcast({t:'announce', kind:'legend', text:`${p.name} 立下斗法帖 · 道友可异步切磋`});
      return;
    }
    if (msg.act === 'accept') {
      const d = duels.find(x => x.id === msg.id);
      if (!d) return wsSend(ws,{t:'err',msg:'斗法帖已失效'});
      if (d.from === p.token) return wsSend(ws,{t:'err',msg:'不能应战自己的斗法帖'});
      if (d.beats[p.token]) return wsSend(ws,{t:'err',msg:'已应战过此帖'});
      const win = powerOf(p) >= d.power;
      const reward = Math.round((D.rewardLingshi || 12) * (1 + realmOf(p.level) * 0.5) * (win ? 1 : 0.5));
      d.beats[p.token] = win ? 'win' : 'lose'; duelDirty = true;
      p.lingshi += reward;
      p.exp += Math.round(expLevel(realmOf(p.level)) * (D.rewardExp || 0.5)); applyExp(p);
      markStep(p, 'duelAccept');
      const host = [...players.values()].find(x => x.token === d.from);
      if (host) wsSend(host.ws, { t:'duel', ok:true, act:'challenged', name:p.name, win:!win });
      wsSend(ws, { t:'duelResult', win, target:d.name, power:d.power, reward });
      syncSelf(p);
      return;
    }
  }
}

function leaderboard(limit = 20) {
  const onlineTokens = new Set([...players.values()].map(p => p.token));
  const rows = [...players.values()].map(p => ({ name: p.name, cls: p.cls, level: p.level, exp: Math.round(p.exp),
    power: powerOf(p), online: true, rebirth: p.rebirth || 0, towerBest: p.towerBest || 0 }));
  for (const s of saves.values())
    if (!onlineTokens.has(s.token)) rows.push({ name: s.name, cls: s.cls, level: s.level || 0, exp: Math.round(s.exp || 0),
      online: false, rebirth: s.rebirth || 0, towerBest: s.towerBest || 0 });
  rows.sort((a, b) => b.rebirth - a.rebirth || b.level - a.level || b.exp - a.exp);
  return rows.slice(0, limit).map((r, i) => ({ rank: i + 1, ...r,
    realm: CFG.realms[realmOf(r.level)] + (subOf(r.level) + 1) + '层' }));
}

const mapForRealm = g => CFG.maps.find(m => m.type === 'main' && m.realms.includes(g))?.id ?? 0;
const gRealmCost = (p, pill) => realmOf(p.level) * 0.5 + CFG.pills.indexOf(pill) * 0.4;

// 剑意满槽 → 自动「万剑归宗」全屏清场（开局即可触发，把爆点压进前 20 秒）
function triggerSwordQiBurst(p) {
  const Q = CFG.swordQi || {};
  p._qiBursting = true;
  p.swordQi = 0; p.qiBursts = (p.qiBursts || 0) + 1;
  markStep(p, 'swordQi');
  const radius = Q.burstRadius || 320;
  const critRate = CFG.combat.baseCrit + affixSum(p, 'crit') + perkSum(p, 'crit');
  const critDmg = CFG.combat.baseCritDmg + affixSum(p, 'critDmg') + perkSum(p, 'critDmg');
  let hits = 0;
  for (const m of [...monsters]) {
    if (m.map !== p.map || m.hp <= 0 || Math.hypot(m.x - p.x, m.y - p.y) > radius) continue;
    const crit = Math.random() < critRate;
    const dmg = Math.round(playerAtk(p) * (Q.burstMul || 5) * (crit ? critDmg : 1));
    m.hp -= dmg;
    m.damage[p.id] = (m.damage[p.id] || 0) + dmg;
    wsSend(p.ws, { t:'hit', dmg, crit, target: m.id, x: Math.round(m.x), y: Math.round(m.y), isPet: false, skill: 'ult' });
    hits++;
    if (m.hp <= 0) killMonster(m, p, p.ws);
  }
  p._qiBursting = false;
  // 首次与每 3 次爆发追加悟道三选一：把「构筑改流派」从大境提前到开局
  const every = Q.perkEvery || 3;
  let offer = null;
  if ((p.qiBursts === 1 || p.qiBursts % every === 0) && !p.perkOffer) {
    p.perkOffer = rollPerkOffer(p);
    offer = p.perkOffer;
  }
  wsSend(p.ws, { t:'swordQi', value: 0, bursts: p.qiBursts, hits, offer });
}

function killMonster(m, killer, ws) {
  // 防重入：同 tick 多次击杀同一只怪时，indexOf=-1 的 splice(-1,1) 会误删数组末尾的 Boss
  const mIdx = monsters.indexOf(m);
  if (mIdx < 0) return;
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
    // 剑意充能：爆发期间不重复累计，避免清屏连锁无限递归
    if (!killer._qiBursting && m.kind === 'monster') {
      const Q = CFG.swordQi || {};
      killer.swordQi = Math.min(100, (killer.swordQi || 0) + (m.elite ? (Q.perElite || 18) : (Q.perKill || 7)));
      if (killer.swordQi >= 100) triggerSwordQiBurst(killer);
    }
  }
  for (const [pid, dmg] of Object.entries(m.damage)) {
    if (dmg / total < 0.05) continue;
    const target = players.get(pid);
    if (!target) continue;
    const pillMul = target.activePill === 'exp' && Date.now() < target.pillUntil ? 1.3 : 1;
    const artMul = target.artifactForm === 'exp' && Date.now() < target.artifactUntil ? 2 : 1;
    const comboMul = target === killer ? 1 + Math.min(CFG.combat.comboExpMax, killer.combo * CFG.combat.comboExpPerStack) : 1;
    const affixMul = 1 + affixSum(target, 'expPct') + perkSum(target, 'expPct');
    const gained = Math.round(expLevel(m.realm) * (dmg/total) * horde * aura * pillMul * artMul * comboMul * affixMul * rebirthExpMul(target));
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
  if (!m.tower) for (const [pid, dmg] of Object.entries(m.damage)) {
    if (dmg / total < 0.05) continue;
    boxes.push({ id: uid('b'), map: m.map, x: m.x + rand(-18,18), y: m.y + rand(-18,18),
      realm: m.realm, rare, owner: pid, expire: Date.now() + CFG.boxTtlMs });
  }
  if (CFG.maps[m.map]?.upgradeStoneOnly && Math.random() < 0.18) {
    killer.upgradeStones++;
    wsSend(ws,{t:'loot', upgradeStone:true});
  }
  if (m.tower && killer && !killer.dead) {
    const T = CFG.tower || {};
    const cleared = m.towerFloor || 1, next = cleared + 1;
    const isRecord = cleared > (killer.towerBest || 0);
    killer.towerFloor = next;
    killer.towerBest = Math.max(killer.towerBest || 0, cleared);
    const gain = (T.lingshiPerFloor || 10) * cleared;
    killer.lingshi += gain;
    let extra = '';
    if (cleared % (T.stoneEveryFloors || 5) === 0) {
      killer.upgradeStones += 1;
      boxes.push({ id: uid('b'), map: 8, x: clamp(m.x + rand(-20,20), 60, W-60), y: clamp(m.y + rand(-20,20), 60, H-60),
        realm: m.realm, rare: true, owner: killer.id, gift: true, expire: Date.now() + CFG.boxTtlMs * 2 });
      wsSend(killer.ws, { t:'loot', upgradeStone:true });
      extra = ' · 升级石+1 与神品匣';
    }
    wsSend(killer.ws, { t:'tower', floor: next, best: killer.towerBest });
    wsSend(killer.ws, { t:'announce', kind:'legend', text:`🗼 劫塔第 ${next} 层开启！灵石 +${gain}${extra}` });
    if (isRecord && cleared % 5 === 0) broadcast({ t:'announce', kind:'legend',
      text:`🗼 ${killer.name} 登临无尽劫塔第 ${killer.towerBest} 层！` });
    spawnTowerMonster(killer, next);
  }
  if (m.raidBoss) {
    const B = CFG.raidBoss || {};
    const rank = Object.entries(m.damage).sort((a,b) => b[1]-a[1]).slice(0, 3);
    const names = [];
    rank.forEach(([pid, dmg], i) => {
      const p = players.get(pid);
      if (!p) return;
      const ls = (B.topLingshi || [3000,1800,1000])[i] || 500;
      p.lingshi += ls;
      p.upgradeStones += 5;
      boxes.push({ id: uid('b'), map: m.map, x: clamp(m.x + rand(-30,30), 60, W-60),
        y: clamp(m.y + rand(-30,30), 60, H-60), realm: 17, rare: true, owner: pid, gift: true, boost: 2,
        expire: Date.now() + (CFG.boxTtlMs || 60000) * 2 });
      wsSend(p.ws, { t:'raidTier', tier: B.tiers || 10, total: B.tiers || 10, lingshi: ls, stones: 5 });
      names.push(`${p.name}(${Math.round(dmg/1e4)}万)`);
    });
    broadcast({ t:'announce', kind:'legend',
      text:`🏆 ${killer?.name||'道友'} 斩落「${m.name}」！魔渊伤害榜 ${names.join(' > ')||'无人上榜'}` });
    raidBoss = null;
    nextRaidSpawn = Date.now() + (B.respawnMs || 180000);
    aiText = `${m.name}已被斩落，${Math.round((B.respawnMs||180000)/1000)} 秒后重开魔渊。`;
  }
  if (m.worldBoss) {
    const B = CFG.worldBoss || {};
    const rank = Object.entries(m.damage).sort((a,b) => b[1]-a[1]).slice(0, 3);
    const names = [];
    rank.forEach(([pid, dmg], i) => {
      const p = players.get(pid);
      if (!p) return;
      const ls = (B.topLingshi || [60,35,20])[i] || 10;
      p.lingshi += ls;
      p.upgradeStones += (B.topStones || 2);
      // 前三名各得一只神品专属灵匣
      boxes.push({ id: uid('b'), map: m.map, x: clamp(m.x + rand(-20,20), 60, W-60),
        y: clamp(m.y + rand(-20,20), 60, H-60), realm: m.realm, rare: true,
        owner: pid, gift: true, boost: 2, expire: Date.now() + CFG.boxTtlMs * 2 });
      wsSend(p.ws, { t:'loot', upgradeStone:true });
      names.push(`${p.name}(${Math.round(dmg)})`);
    });
    broadcast({ t:'announce', kind:'legend',
      text:`🏆 ${killer?.name||'道友'} 斩杀「${m.name}」！伤害榜 ${names.join(' > ')||'无人上榜'}` });
    worldBoss = null;
    nextBossSpawn = Date.now() + (B.respawnMs || 180000);
    aiText = `${m.name}已被斩落，${Math.round((B.respawnMs||180000)/1000)} 秒后再临。`;
  }
  monsters.splice(mIdx, 1);
  if (m.raidBoss) return; // 魔渊为纯 Boss 房，不刷普通怪
  // 妖潮期间怪量翻倍；平时由 ensureSpawns 按在线玩家数维持密度并补精英
  const here = [...players.values()].filter(p => p.map === m.map && !p.dead).length;
  const want = activeEvent?.id === 'horde'
    ? Math.min(48, CFG.world.mobBase * 2 + here * CFG.world.mobPerPlayer) : 0;
  ensureSpawns(m.map, m.realm, 'monster', want);
  // 宠物被抓或被怪打死后无独立补刷定时器，借击杀循环维持每境界 4 只保底
  ensureSpawns(m.map, m.realm, 'pet');
}

function selfInfo(p) {
  return { token:p.token, materials:p.materials, stones:p.stones, upgradeStones:p.upgradeStones,
    revivePills:p.revivePills, lingshi:p.lingshi, bag:p.bag, pills:p.pills,
    equip:p.equip, glow:p.glow, petId:p.petId, petActive:p.petActive,
    petName:p.petName, petRealm:p.petRealm,
    activePill: Date.now()<p.pillUntil ? p.activePill : null, pillLeft: Math.max(0, p.pillUntil-Date.now()),
    artifactLayer:p.artifactLayer, artifactForm:p.artifactForm,
    artifactLeft: Math.max(0, p.artifactUntil-Date.now()), flyAura: realmOf(p.level)>=10,
    swordQi: p.swordQi || 0, qiBursts: p.qiBursts || 0,
    power: powerOf(p), perks: p.perks || {}, perkOffer: p.perkOffer || null, offline: p.offline || null,
    rebirth: p.rebirth || 0, towerFloor: p.towerFloor || 0, towerBest: p.towerBest || 0,
    sectId: p.sectId || null, sectName: sects.get(p.sectId)?.name || null };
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
    rebirth: p.rebirth || 0, towerBest: p.towerBest || 0,
    petCompanion: (p.petActive && p.petId) ? {
      id: p.petId, name: p.petName || '本命灵宠', realm: p.petRealm || 0,
      x: Math.round(p.petX), y: Math.round(p.petY), dir: p.petDir || 0,
    } : null,
  }));
}

// ---- 主循环 ----
let lastPetTopUp = 0;
setInterval(() => {
  const now = Date.now(), dt = 0.1;
  if (!worldBoss && now >= nextBossSpawn) spawnWorldBoss();
  if (raidBoss && !monsters.includes(raidBoss)) { raidBoss = null; nextRaidSpawn = now + 1000; }
  if (!raidBoss && now >= nextRaidSpawn) spawnRaidBoss();
  if (raidBoss && now - raidBoss.spawnedAt > (CFG.raidBoss?.maxAgeMs || 86400000)) {
    monsters.splice(monsters.indexOf(raidBoss), 1);
    raidBoss = null; nextRaidSpawn = now + 1000;
    broadcast({ t:'announce', kind:'legend', text:'万劫魔渊一轮结束，魔主暂退，下一轮即将重开' });
  }
  // 每秒按在线玩家当前境界补齐 4 只可抓灵宠（升级/抓走/被怪打死都能自愈，不依赖重连）
  if (now - lastPetTopUp > 1000) {
    lastPetTopUp = now;
    for (const p of players.values()) if (!p.dead) ensureSpawns(p.map, realmOf(p.level), 'pet');
  }
  for (const p of players.values()) {
    if (p.dead) {
      if (now >= p.reviveAt) { respawnAt(p, now); wsSend(p.ws,{t:'revive',byPill:false}); }
      continue;
    }
    // 剑意自然蓄积：挂机也会涨，击杀大幅加速，保证 20 秒内必有第一次满槽爆发
    const Q = CFG.swordQi || {};
    if (Q.passive && !p._qiBursting) {
      const before = Math.floor(p.swordQi || 0);
      p.swordQi = Math.min(100, (p.swordQi || 0) + Q.passive * dt);
      if (p.swordQi >= 100) triggerSwordQiBurst(p);
      else if (Math.floor(p.swordQi) !== before) wsSend(p.ws, { t:'qi', value: p.swordQi });
    }
    const spd = moveSpeedOf(p);
    p.x = clamp(p.x + p.input.mx * spd * dt, 40, W - 40);
    p.y = clamp(p.y + p.input.my * spd * dt, 40, H - 40);
    if (Math.hypot(p.input.mx, p.input.my) > 0.1) p.facing = Math.atan2(p.input.mx, p.input.my);
    // 出战宠物：绕玩家 360° 盘旋游动（前后左右都会去，不是拖在移动轨迹后面）
    // 半径 220±25px 带呼吸起伏；龙身半长 ~1.35、法阵 1.27 世界单位，保持 ≥195px 不穿模
    if (p.petActive && p.petId) {
      const moving = Math.hypot(p.input.mx, p.input.my) > 0.1;
      p.petOrbit = (p.petOrbit || 0) + (moving ? 0.95 : 0.62) * dt;
      const rad = 220 + Math.sin(p.petOrbit * 2.3) * 25;
      const ox = p.petX, oy = p.petY;
      const tx = clamp(p.x + Math.cos(p.petOrbit) * rad, 40, W - 40);
      const ty = clamp(p.y + Math.sin(p.petOrbit) * rad, 40, H - 40);
      const k = 1 - Math.exp(-6 * dt);
      p.petX += (tx - p.petX) * k; p.petY += (ty - p.petY) * k;
      let dx = p.petX - p.x, dy = p.petY - p.y, d = Math.hypot(dx, dy);
      if (d < 195) {
        if (d < 1) { dx = Math.cos(p.petOrbit); dy = Math.sin(p.petOrbit); d = 1; }
        p.petX = clamp(p.x + dx / d * 195, 40, W - 40);
        p.petY = clamp(p.y + dy / d * 195, 40, H - 40);
      }
      const vx = p.petX - ox, vy = p.petY - oy;
      if (Math.hypot(vx, vy) > 0.01) p.petDir = Math.atan2(vx, vy);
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
  // 限制同时追击同一玩家的怪数（最多 3 只），避免开局被围殴瞬秒
  const chaseCount = new Map();
  for (const m of units) {
    if (m.hp <= 0) continue;
    if (m.wanderUntil === undefined) { m.wanderUntil = 0; m.wx = rand(-1,1); m.wy = rand(-1,1); }
    const aggro = CFG.combat.aggroRadius, stopDist = PR + rad(m) + CFG.collision.stopPad;
    let target = null, best = aggro;
    for (const p of players.values()) {
      if (p.dead || p.map !== m.map) continue;
      const d = Math.hypot(m.x-p.x, m.y-p.y);
      if ((chaseCount.get(p.id) || 0) >= 3) continue;
      // 范围内主动索敌；已锁定的怪有 2.5s 脱战记忆，不会反复拉扯时立刻发呆
      if (d < best || (d < aggro * 1.3 && now < (m.aggroUntil || 0))) { best = d; target = p; }
    }
    if (target) { m.aggroUntil = now + 2500; chaseCount.set(target.id, (chaseCount.get(target.id) || 0) + 1); }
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
      if (best <= stopDist + 16 && now >= (target.spawnProtect || 0)) {
        const def = playerDef(target);
        const dr = def / (def + 40 * Math.pow(1.35, realmOf(target.level)));
        const B = CFG.raidBoss || {};
        const lowGuard = realmOf(target.level) <= 1 ? 0.5 : 1; // 炼气~筑基减伤，留反应时间
        const hit = m.raidBoss
          ? Math.max(1, target.maxHp * (B.dpsRatio || 0.06) * (1 + (m.tierReached || 0) * (B.ragePerTier || 0.12)) * dt) * (1 - dr * 0.5)
          : Math.max(1, m.atk * (1 - dr)) * dt * (m.kind==='pet' ? 0.5 : 1.2) * lowGuard;
        target.hp -= hit;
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
      const dx=m.x-p.x, dy=m.y-p.y, d=Math.hypot(dx,dy)||.01, min=PR+rad(m)+2;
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
      const dx=m.x-p.x, dy=m.y-p.y, d=Math.hypot(dx,dy)||.01, min=PR+rad(m)+2;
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
    wsSend(p.ws, { t:'state', players: snaps, monsters: monsters.filter(o => vis(o) || o.raidBoss),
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
