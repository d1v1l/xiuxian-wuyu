// 万劫魔渊 1亿血超级 Boss 验收：共享血量、累计伤害榜、破档全员奖励、狂暴递增、比例伤害不秒杀
const f = (process.env.XIUXIAN_DATA_DIR || 'D:/workbuddy_file/2026-12-25-13-47-55/xiuxian-game/local-data') + '/saves.json';
const saves = JSON.parse((await import('node:fs')).readFileSync(f, 'utf8'));
const accs = [0,1,2,3].map(i => saves.find(s => s.token === 'raid-probe-' + i));
if (!accs.every(Boolean)) { console.log('FAIL missing raid-probe saves'); process.exit(1); }
const wait = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' | ' + info : ''}`); ok ? pass++ : fail++; };

const clients = [];
for (const acc of accs) {
  const ws = new WebSocket('ws://127.0.0.1:17866');
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const c = { ws, acc, state: null, self: null, tierMsgs: [], errs: [] };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') c.state = m;
    if (m.t === 'self') c.self = m;
    if (m.t === 'raidTier') c.tierMsgs.push(m);
    if (m.t === 'err') c.errs.push(m.msg);
  };
  c.send = o => ws.send(JSON.stringify(o));
  c.send({ t:'hello', name: acc.name, cls: acc.cls, token: acc.token });
  clients.push(c);
  await wait(180);
}
let boss0 = null;
for (let i = 0; i < 50; i++) {
  boss0 = clients.map(c => c.state?.monsters?.find(m => m.raidBoss)).find(Boolean);
  if (boss0) break;
  await wait(200);
}
check('raid boss spawned with 100M HP', !!boss0 && boss0.maxHp === 100000000,
  `name=${boss0?.name} hp=${boss0?.maxHp} map=${boss0?.map}`);
const atk0 = boss0?.atk;

for (const c of clients) c.send({ t:'enterMap', map: 9 });
await wait(600);
let rank = null, tierSeen = 0, maxDamage = 0, hpAfterTier = null, atkAfterTier = null;
const t0 = Date.now();
while (Date.now() - t0 < 100000) {
  for (const c of clients) {
    const me = c.state?.players?.find(p => p.name === c.acc.name);
    const b = c.state?.monsters?.find(m => m.raidBoss);
    if (!me || !b) continue;
    if (me.dead) { c.send({ t:'respawn' }); continue; }
    const dx = b.x - me.x, dy = b.y - me.y, d = Math.hypot(dx, dy);
    if (d > 90) c.send({ t:'input', mx: dx / d, my: dy / d });
    else c.send({ t:'input', mx: 0, my: 0 });
    c.send({ t:'attack', auto: true });
    c.send({ t:'attack', skill: 'slash' });
    c.send({ t:'attack', skill: 'ult' });
  }
  await wait(240);
  const b = clients.map(c => c.state?.monsters?.find(m => m.raidBoss)).find(Boolean);
  if (b) maxDamage = Math.max(maxDamage, b.maxHp - b.hp);
  clients[0].send({ t:'raidRank' });
  await wait(80);
  // 破档后立即抓取状态
  const totalTier = clients.reduce((s, c) => s + c.tierMsgs.length, 0);
  if (totalTier > tierSeen && !hpAfterTier) {
    tierSeen = totalTier;
    hpAfterTier = b?.hp; atkAfterTier = b?.atk;
  }
  if (totalTier >= clients.length) break;
}
await wait(300);
{
  check('shared damage accumulated', maxDamage > 1e6, `damage=${Math.round(maxDamage/1e4)}万`);
  check('all participants got tier reward', clients.every(c => c.tierMsgs.length >= 1),
    clients.map(c => c.tierMsgs.length).join('/'));
  check('tier reward includes lingshi + stones', clients.every(c => c.tierMsgs[0]?.lingshi === 120 && c.tierMsgs[0]?.stones === 2),
    JSON.stringify(clients[0].tierMsgs[0]));
  check('boss enraged after tier', clients[0].tierMsgs[0]?.tier === 1 && maxDamage >= 1e7 &&
    (!atk0 || !atkAfterTier || atkAfterTier > atk0), `atk ${atk0} -> ${atkAfterTier} damage=${Math.round(maxDamage/1e4)}万`);
  check('no instant death from ratio damage', clients.some(c => c.state?.players?.find(p => p.name === c.acc.name)?.hp > 0),
    clients.map(c => Math.round(c.state?.players?.find(p => p.name === c.acc.name)?.hp || 0)).join('/'));
}
const c = clients[0];
c.send({ t:'raidRank' });
await wait(250);
// 通过公开路径检查伤害榜字段（客户端状态不直接含 raidRank，用 WS 消息补抓）
const rankWs = new WebSocket('ws://127.0.0.1:17866');
await new Promise(r => rankWs.onopen = r);
rankWs.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'raidRank') rank = m; };
rankWs.send(JSON.stringify({ t:'hello', name: accs[0].name, cls: accs[0].cls, token: accs[0].token }));
await wait(400);
rankWs.send(JSON.stringify({ t:'raidRank' }));
await wait(300);
check('raid damage ranking populated', (rank?.list?.length || 0) >= 4 && rank.list[0].rank === 1 && rank.list[0].dmg > 0,
  `entries=${rank?.list?.length} top=${rank?.list?.[0]?.name} ${Math.round((rank?.list?.[0]?.dmg||0)/1e4)}万`);
rankWs.close();
for (const c of clients) c.ws.close();
console.log(`RESULT ${pass}/${pass + fail} PASS`);
process.exit(fail ? 1 : 0);
