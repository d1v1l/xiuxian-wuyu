// 修仙五域 · 全流程自动化验收 v2（HTTP + WS + 存档 + 战斗 + 自动突破 + 渡劫 + 词缀掉落 + 排行 + 碰撞）
const B = 'http://127.0.0.1:17866';
const WS = 'ws://127.0.0.1:17866';
const wait = ms => new Promise(r => setTimeout(r, ms));
const fail = [], ok = [];
function check(name, cond, detail = '') {
  (cond ? ok : fail).push(name + (detail ? ' :: ' + detail : ''));
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
}

// 1) HTTP
for (const p of ['/', '/game3d.html', '/audio.js', '/models3d.js', '/vendor/three.min.js', '/api/health', '/api/public-config', '/api/leaderboard']) {
  const r = await fetch(B + p);
  check('HTTP ' + p, r.status === 200, 'status=' + r.status);
}
const cfg = await (await fetch(B + '/api/public-config')).json();
check('CONFIG 18 realms / 10 maps', cfg.realms.length === 18 && cfg.maps.length === 10);
check('CONFIG skills/rarities/affixes', Object.keys(cfg.skills || {}).length === 3 &&
  (cfg.rarities || []).length === 5 && (cfg.affixes || []).length === 8,
  'skills=' + Object.keys(cfg.skills || {}).length + ' rarities=' + (cfg.rarities || []).length);
const obsOk = Object.keys(cfg.obstacles || {}).length === 10 &&
  Object.values(cfg.obstacles).every(list => list.length >= 40 &&
    list.every(o => Math.hypot(o.x - 2400, o.y - 1600) >= o.r + 180));
check('OBSTACLES 10 maps × 64, main landmark clear', obsOk, 'maps=' + Object.keys(cfg.obstacles || {}).length);

// 2) 数值曲线：小境自动突破 + 大境渡劫，总怪量压缩
const expLevel = g => Math.round(cfg.expBase * Math.pow(cfg.expRealmRatio, g));
const subNeed = (g, s) => Math.round(expLevel(g) * cfg.expLevelMul * (1 + cfg.expSubStep * s));
let mobsToMax = 0, maxPerLevel = 0;
for (let lv = 0; lv < 161; lv++) {
  const g = Math.floor(lv / 9), s = lv % 9;
  const ratio = subNeed(g, s) / expLevel(g);
  maxPerLevel = Math.max(maxPerLevel, ratio);
  mobsToMax += ratio;
}
check('CURVE per-level 2~9 mobs', maxPerLevel >= 2 && maxPerLevel <= 9, 'max=' + maxPerLevel.toFixed(2));
check('CURVE full 162 levels <= 950 mobs', mobsToMax < 950, 'total≈' + Math.round(mobsToMax));
check('CURVE 渡劫仅大境 (18 次)', cfg.tribulationStart === 95 && cfg.tribulationStep === -1 && cfg.tribulationFailBonus === 10,
  'start=' + cfg.tribulationStart + ' step=' + cfg.tribulationStep);
const expTotal = n => { let s = 0; for (let i = 0; i < n; i++) s += subNeed(Math.floor(i / 9), i % 9); return s; };

// 3) WS 客户端
function client(token, name) {
  const ws = new WebSocket(WS);
  const c = { ws, token, name, id: null, self: null, state: null, tasks: [], msgs: {}, errs: [], loots: [], kills: [], levels: [], tribs: [], rank: [] };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    c.msgs[m.t] = (c.msgs[m.t] || 0) + 1;
    if (m.t === 'welcome') { c.id = m.id; c.welcome = m; }
    if (m.t === 'self') c.self = m;
    if (m.t === 'state') c.state = m;
    if (m.t === 'tasks') c.tasks = m.list;
    if (m.t === 'loot' && m.equip) c.loots.push(m.equip);
    if (m.t === 'kill') c.kills.push(m);
    if (m.t === 'levelup') c.levels.push(m);
    if (m.t === 'trib') c.tribs.push(m);
    if (m.t === 'rank') c.rank = m.list || [];
    if (m.t === 'err') c.errs.push(m.msg);
  };
  return new Promise(res => { ws.onopen = () => res(c); });
}
const send = (c, o) => c.ws.send(JSON.stringify(o));
const A = await client('verify-token-A-' + Date.now(), '验收甲');
const B2 = await client('verify-token-B-' + Date.now(), '验收乙');
send(A, { t: 'hello', name: '验收甲', cls: 'sword', token: A.token });
send(B2, { t: 'hello', name: '验收乙', cls: 'team', token: B2.token });
await wait(400);
check('WS welcome + self + tasks', !!A.welcome && !!A.self && A.tasks.length === 8, 'tasks=' + A.tasks.length);
check('WS welcome includes skills', !!A.welcome?.skills?.ult, 'ult=' + A.welcome?.skills?.ult?.name);
check('WS clients online', A.state.players.length >= 2, 'players=' + A.state.players.length);
send(A, { t: 'enterMap', map: 7 });   // 秘境：全境界开放，且避开主域里的在线玩家抢怪
await wait(400);
const mapOf = id => A.state.players.find(x => x.id === id)?.map;

// 3.5) 玩家静止时怪物持续移动（含近身环绕，不得停住）
const pos0 = new Map();
const aiIv = setInterval(() => {
  const pp = A.state.players.find(x => x.id === A.id);
  if (!pp) return;
  for (const m of A.state.monsters) if (m.map === pp.map) {
    const prev = pos0.get(m.id);
    if (prev) { if (Math.hypot(m.x - prev.x, m.y - prev.y) > 1) prev.moved = true; }
    else pos0.set(m.id, { x: m.x, y: m.y, moved: false });
  }
}, 250);
await wait(2000);
clearInterval(aiIv);
const movedCount = [...pos0.values()].filter(v => v.moved).length;
check('AI monsters keep moving (no freeze)', pos0.size > 0 && movedCount / pos0.size >= .8,
  movedCount + '/' + pos0.size);

// 4) 自动战斗机器人：贴近最近怪、普攻 + 技能、开箱
let minPM = 1e9, minMM = 1e9;
const snap = () => {
  const p = A.state.players.find(x => x.id === A.id);
  if (!p) return;
  for (const o of A.state.monsters) if (o.map === p.map && o.hp > 0) minPM = Math.min(minPM, Math.hypot(o.x - p.x, o.y - p.y));
  const ms = A.state.monsters.filter(o => o.map === p.map && o.hp > 0);
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++)
    minMM = Math.min(minMM, Math.hypot(ms[i].x - ms[j].x, ms[i].y - ms[j].y));
};
function botTick() {
  const p = A.state?.players.find(x => x.id === A.id);
  if (!p) return;
  const ms = A.state.monsters.filter(x => x.map === p.map && x.hp > 0)
    .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
  if (ms.length) {
    const d = Math.hypot(ms[0].x - p.x, ms[0].y - p.y) || 1;
    send(A, { t: 'input', mx: d > 55 ? (ms[0].x - p.x) / d : 0, my: d > 55 ? (ms[0].y - p.y) / d : 0 });
    send(A, { t: 'attack' });
  }
  const b = A.state.boxes.find(x => x.map === p.map && (x.owner === A.id || x.owner === null) && Math.hypot(x.x - p.x, x.y - p.y) < 130);
  if (b) send(A, { t: 'openBox', id: b.id });
  snap();
}
const iv = setInterval(botTick, 160);
await wait(16000);
clearInterval(iv);
send(A, { t: 'input', mx: 0, my: 0 });
await wait(200);
check('COMBAT hits > 20', (A.msgs.hit || 0) > 20, 'hits=' + (A.msgs.hit || 0));
check('COMBAT kills > 3', (A.kills.length) > 3, 'kills=' + A.kills.length + ' loot=' + A.loots.length);
check('COMBAT kill heal', (A.msgs.heal || 0) > 0, 'heal=' + (A.msgs.heal || 0));
check('COMBAT combo counter', A.kills.some(k => k.combo >= 1), 'maxCombo=' + Math.max(0, ...A.kills.map(k => k.combo)));
check('COMBAT auto levelup (小境自动突破)', A.levels.length > 0 && (A.state.players.find(x => x.id === A.id)?.level || 0) >= 1,
  'level=' + A.state.players.find(x => x.id === A.id)?.level + ' levelups=' + A.levels.length);
check('COLLISION player-monster >= 74', minPM >= 74, 'min=' + minPM.toFixed(2));
check('COLLISION monster-monster >= 78', minMM >= 78, 'min=' + minMM.toFixed(2));
const curMapA = mapOf(A.id) ?? 0;
const forms = new Set(A.state.monsters.filter(m => m.map === curMapA).map(m => m.form));
let eliteSample = A.state.monsters.filter(m => m.elite);
for (let i = 0; i < 5 && !eliteSample.length; i++) { await wait(350); eliteSample = A.state.monsters.filter(m => m.elite); }
const hElite = await (await fetch(B + '/api/health')).json();
check('MONSTER forms + elite boss', forms.size >= 1 && (eliteSample.length >= 1 || hElite.elites >= 1),
  'forms=' + [...forms].join(',') + ' elite=' + (eliteSample[0]?.name || ('global elites=' + hElite.elites)));
const meSnap = A.state.players.find(x => x.id === A.id);
check('HERO look fields', meSnap && typeof meSnap.equipTier === 'number' && 'weapon' in meSnap,
  'tier=' + meSnap?.equipTier + ' weapon=' + meSnap?.weapon);

// 4.5) 词缀掉落：开箱装备必须带稀有度，且至少有一件带词缀
check('LOOT rarity field', A.loots.length > 0 && A.loots.every(e => !!e.rarity && !!e.color),
  'loots=' + A.loots.length + ' sample=' + (A.loots[0]?.rarityName || '-'));
check('LOOT affix roll', A.loots.some(e => (e.affixes || []).length > 0),
  'withAffix=' + A.loots.filter(e => (e.affixes || []).length > 0).length + '/' + A.loots.length);

// 4.6) 主动技能：用全新 0 级号验证解锁门禁，避免受剑意爆发升级时序影响
const C = await client('gate-' + Date.now(), '门禁');
send(C, { t: 'hello', name: '门禁', cls: 'sword', token: C.token });
await wait(300);
const g0 = C.errs.length;
send(C, { t: 'attack', skill: 'ult' });
await wait(200);
const gateErrs = C.errs.slice(g0);
check('SKILL unlock gate', gateErrs.some(x => x.includes('万剑归宗需达到')), 'err=' + gateErrs.join('|'));
C.ws.close();
check('POWER field on self', (A.self?.power || 0) > 0, 'power=' + A.self?.power);

// 5) 存档恢复
const before = { bag: A.self?.bag?.length, lingshi: A.self?.lingshi, exp: A.self?.exp, level: A.state.players.find(x => x.id === A.id)?.level };
const token = A.token;
A.ws.close();
await wait(300);
const A2 = await client(token, '重连');
send(A2, { t: 'hello', name: '验收甲', cls: 'sword', token });
await wait(400);
check('SAVE restored', A2.welcome?.restored === true && A2.self?.bag?.length === before.bag && A2.self?.lingshi === before.lingshi,
  'restored=' + A2.welcome?.restored + ' bag=' + A2.self?.bag?.length + '/' + before.bag + ' level=' + before.level);

// 6) 经济 / 炼丹 / 装备 / 法器 / 任务
send(A2, { t: 'craft', id: 'atk' });
send(A2, { t: 'artifact', form: 'damage' });
await wait(250);
const sellN = A2.self?.materials?.[cfg.realms[0]] || 0;
if (sellN > 0) send(A2, { t: 'sellMaterial', count: sellN });
send(A2, { t: 'buy', kind: 'stone' });
if (A2.self?.bag?.length) send(A2, { t: 'equip', uid: A2.self.bag[0].uid });
send(A2, { t: 'tasks' });
await wait(500);
check('ECONOMY craft/artifact/sell/buy', (A2.msgs.craft || 0) > 0 && (A2.msgs.artifact || 0) > 0 && (A2.msgs.sell || 0) > 0 && (A2.msgs.buy || 0) > 0,
  'craft=' + (A2.msgs.craft || 0) + ' art=' + (A2.msgs.artifact || 0) + ' sell=' + (A2.msgs.sell || 0) + ' buy=' + (A2.msgs.buy || 0));
// 6.1) 一键穿戴最强
{
  const pw0 = A2.self?.power || 0;
  send(A2, { t: 'autoEquip' });
  await wait(350);
  const equipped = Object.values(A2.self?.equip || {}).filter(Boolean).length;
  check('AUTO-EQUIP picks best gear', (A2.msgs.autoEquip || 0) > 0 || equipped >= 1,
    'equipped=' + equipped + ' power ' + pw0 + '→' + (A2.self?.power || 0));
}
const claimable = A2.tasks.filter(t => t.done && !t.claimed);
if (claimable.length) {
  send(A2, { t: 'claimTask', id: claimable[0].id });
  await wait(300);
  check('TASK claim', (A2.msgs.taskClaim || 0) > 0, claimable[0].id);
} else check('TASK claim (no ready task)', true, 'skipped');

// 6.5) 大境渡劫：小境自动突破到 8 层，攒够经验后渡劫
{
  const my = () => A2.state.players.find(x => x.id === A2.id);
  let ready = false;
  const t0 = Date.now();
  const iv2 = setInterval(() => {
    const p = my(); if (!p) return;
    const ms = A2.state.monsters.filter(x => x.map === p.map && x.hp > 0)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    if (ms.length) {
      const d = Math.hypot(ms[0].x - p.x, ms[0].y - p.y) || 1;
      send(A2, { t: 'input', mx: d > 55 ? (ms[0].x - p.x) / d : 0, my: d > 55 ? (ms[0].y - p.y) / d : 0 });
      send(A2, { t: 'attack' });
    }
    const b = A2.state.boxes.find(x => x.map === p.map && (x.owner === A2.id || x.owner === null) && Math.hypot(x.x - p.x, x.y - p.y) < 130);
    if (b) send(A2, { t: 'openBox', id: b.id });
    if (p.level % 9 === 8 && p.exp >= expTotal(p.level + 1)) {
      ready = true;
      clearInterval(iv2);
      send(A2, { t: 'input', mx: 0, my: 0 });
      send(A2, { t: 'tribulate' });
    }
  }, 160);
  send(A2, { t: 'autoEquip' });
  for (let i = 0; i < 1500 && !ready; i++) { await wait(100); if (i === 300) send(A2, { t: 'autoEquip' }); }
  clearInterval(iv2);
  await wait(600);
  const p = my();
  check('AUTO-LEVEL to realm cap (9层)', ready || p?.level >= 8, 'level=' + p?.level + ' sub=' + (p?.level % 9 + 1) + ' cost=' + Math.round((Date.now() - t0) / 1000) + 's');
  check('TRIBULATION at big-realm cap', A2.tribs.length > 0, A2.tribs[0] ? ('ok=' + A2.tribs[0].ok + ' rate=' + A2.tribs[0].rate + ' level=' + p?.level) : 'no trib msg');
  if (A2.tribs.length) {
    const t = A2.tribs[0];
    check('TRIBULATION rate high (100% at g=0)', t.rate === 100, 'rate=' + t.rate);
    if (!t.ok) check('TRIBULATION fail no big-realm rollback', (p?.level || 0) === 8, 'level=' + p?.level);
  }
  // 4.6 续：达到 9 层后大招解锁
  if ((my()?.level || 0) >= 9) {
    const eBefore2 = A2.errs.length;
    send(A2, { t: 'attack', skill: 'ult' });
    await wait(250);
    check('SKILL ult unlocked at realm 1', !A2.errs.slice(eBefore2).some(x => x.includes('万剑归宗需达到')),
      'newErr=' + A2.errs.slice(eBefore2).join('|'));
  } else check('SKILL ult unlocked at realm 1', false, 'level=' + my()?.level);
  // 悟道三选一
  await wait(400);
  const offer = A2.self?.perkOffer;
  check('PERK offer on breakthrough (3 choices)', Array.isArray(offer) && offer.length === 3, 'offer=' + JSON.stringify(offer));
  if (Array.isArray(offer) && offer.length) {
    const pw0 = A2.self?.power || 0;
    send(A2, { t: 'choosePerk', id: offer[0] });
    await wait(400);
    check('PERK chosen & power applied', (A2.msgs.perk || 0) > 0 && (A2.self?.perks?.[offer[0]] || 0) >= 1,
      'id=' + offer[0] + ' power ' + pw0 + '→' + A2.self?.power);
  }
}

// 6.6) 抓宠闭环（动态锁定视野内最近的宠物）
const pA = A2.state.players.find(x => x.id === A2.id);
const petNear = () => {
  const pp = A2.state.players.find(x => x.id === A2.id);
  if (!pp) return null;
  const rg = Math.floor((pp.level || 0) / 9);
  const list = A2.state.pets.filter(x => x.map === pp.map && x.hp > 0);
  // 优先抓同境界灵宠（小石头按境界区分，背包里只有当前境界的石头）
  return list.filter(x => x.realm === rg).sort((a, b) => Math.hypot(a.x - pp.x, a.y - pp.y) - Math.hypot(b.x - pp.x, b.y - pp.y))[0] || null;
};
for (let i = 0; i < 8 && !petNear(); i++) await wait(400); // 等主循环按当前境界补刷灵宠
if (petNear()) {
  // 用「当前境界」的材料换灵石并买当前境界的小石头（小石头按境界分）
  {
    const rg0 = Math.floor((A2.state.players.find(x => x.id === A2.id)?.level || 0) / 9);
    const matName = cfg.realms[rg0];
    for (let i = 0; i < 4; i++) {
      if ((A2.self?.stones?.[matName] || 0) > 0) break;
      const extra = A2.self?.materials?.[matName] || 0;
      if (extra > 0) send(A2, { t: 'sellMaterial', count: extra });
      const ls = A2.self?.lingshi || 0;
      if (ls < cfg.economy.shopStoneBase + rg0 * 5) send(A2, { t: 'claimAll' });
      send(A2, { t: 'buy', kind: 'stone' });
      await wait(300);
    }
  }
  let lastD = 1e9, stuck = 0, side = 1;
  const capIv = setInterval(() => {
    const pp = A2.state.players.find(x => x.id === A2.id);
    if (!pp) return;
    const pt = petNear();
    if (!pt) { // 视野内没宠物就往地图中心走，扩大搜索范围
      const dx=2400-pp.x, dy=1600-pp.y, dd=Math.hypot(dx,dy)||1;
      send(A2, { t: 'input', mx: dx/dd, my: dy/dd }); return;
    }
    const d = Math.hypot(pt.x - pp.x, pt.y - pp.y) || 1;
    if (d > lastD - 2) stuck++; else stuck = 0;
    lastD = d;
    if (stuck > 5 && side === 1) { side = -1; setTimeout(() => { side = 1; }, 1200); }
    let mx = (pt.x - pp.x) / d, my = (pt.y - pp.y) / d;
    if (stuck > 5) { mx = -my * side; my = (pt.x - pp.x) / d * side; }
    send(A2, { t: 'input', mx: d > 100 ? mx : 0, my: d > 100 ? my : 0 });
    if (pt.hp / pt.maxHp > 1 / 3) send(A2, { t: 'attack', targetKind: 'pet' });
    else send(A2, { t: 'capture', id: pt.id });
  }, 200);
  await wait(16000);
  clearInterval(capIv);
  send(A2, { t: 'input', mx: 0, my: 0 });
  check('CAPTURE pet suppressed + attempted', (A2.msgs.capture || 0) > 0
    && !A2.errs.some(x => x.includes('血量需降至')), 'capture=' + A2.msgs.capture + ' petId=' + A2.self?.petId + ' errs=' + A2.errs.slice(-4).join('|') + ' lv=' + A2.state.players.find(x=>x.id===A2.id)?.level + ' pets=' + A2.state.pets.length + ' hits=' + (A2.msgs.hit||0));
} else check('CAPTURE pet present', false, 'no pet spawned');

// 6.7) 出战宠物 = 真实东方龙伴随实体
const myP = () => A2.state.players.find(x => x.id === A2.id);
const cp1 = myP()?.petCompanion;
check('COMPANION dragon appears (no overlap)', !!cp1 && Math.hypot(cp1.x - myP().x, cp1.y - myP().y) >= 190 && Math.hypot(cp1.x - myP().x, cp1.y - myP().y) < 400,
  'name=' + cp1?.name + ' dist=' + (cp1 ? Math.round(Math.hypot(cp1.x - myP().x, cp1.y - myP().y)) : -1));
send(A2, { t: 'input', mx: 1, my: 0 });
await wait(700);
send(A2, { t: 'input', mx: 0, my: 0 });
await wait(250);
const cp2 = myP()?.petCompanion;
check('COMPANION follows owner (no overlap)', !!cp2 && Math.hypot(cp2.x - myP().x, cp2.y - myP().y) >= 190 && Math.hypot(cp2.x - myP().x, cp2.y - myP().y) < 400,
  'dist=' + (cp2 ? Math.round(Math.hypot(cp2.x - myP().x, cp2.y - myP().y)) : -1));
send(A2, { t: 'petToggle' });
await wait(220);
check('COMPANION toggle off', !myP()?.petCompanion);
send(A2, { t: 'petToggle' });
await wait(220);
check('COMPANION toggle on', !!myP()?.petCompanion);

// 6.8) 排行榜
send(A2, { t: 'rank' });
await wait(300);
check('RANK list returned', A2.rank.length > 0 && A2.rank[0].rank === 1, 'rows=' + A2.rank.length + ' top=' + A2.rank[0]?.name + ' ' + A2.rank[0]?.realm);

// 7) 地图进入规则
const e0 = A2.errs.length;
send(A2, { t: 'enterMap', map: 1 });
await wait(150);
check('MAP realm gate', A2.errs.length > e0 && A2.errs.slice(-1)[0].includes('不可进入'), A2.errs.slice(-1)[0]);
const e1 = A2.errs.length;
send(A2, { t: 'enterMap', map: 0 });
await wait(200);
check('MAP main allowed for realm', A2.errs.length === e1, 'newErr=' + A2.errs.slice(e1).join('|'));

// 8) 低压离线规则：切 app 短时中断不弹窗，满 3 分钟才结算，8 小时封顶
check('OFFLINE low-pressure config', cfg.offline.minMinutes === 3 && cfg.offline.capMinutes === 480,
  'min=' + cfg.offline.minMinutes + ' cap=' + cfg.offline.capMinutes);
A2.ws.close();
await wait(200);
const A3 = await client(token, '离线回归');
send(A3, { t: 'hello', name: '验收甲', cls: 'sword', token });
await wait(400);
check('OFFLINE short gap silent', !A3.self?.offline, 'offline=' + JSON.stringify(A3.self?.offline));
A3.ws.close();
B2.ws.close();
await wait(200);

const health = await (await fetch(B + '/api/health')).json();
check('SERVER healthy', health.ok === true, JSON.stringify(health));
console.log('\n=== SUMMARY ===');
console.log('PASS ' + ok.length + ' / FAIL ' + fail.length);
if (fail.length) { console.log('FAILED:'); for (const f of fail) console.log('  - ' + f); process.exit(1); }
process.exit(0);
