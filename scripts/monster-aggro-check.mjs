// 怪物主动索敌与攻击验收：玩家站定不打怪，观察怪主动靠近并造成伤害
const ws = new WebSocket('ws://127.0.0.1:17866');
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let st = null, self = null;
const dmgMsgs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.t === 'state') st = m;
  if (m.t === 'self') self = m;
  if (m.t === 'death') dmgMsgs.push(m);
};
const send = o => ws.send(JSON.stringify(o));
const wait = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' | ' + info : ''}`); ok ? pass++ : fail++; };

const token = 'aggro-' + Date.now();
send({ t:'hello', name:'索敌验收', cls:'sword', token });
await wait(700);
const me = () => st?.players?.find(p => p.name === '索敌验收');
const p0 = me();
const nearby = (st?.monsters || []).filter(m => m.map === p0.map && m.hp > 0)
  .map(m => ({ id: m.id, d: Math.hypot(m.x - p0.x, m.y - p0.y) }))
  .sort((a, b) => a.d - b.d);
const d0 = nearby[0]?.d ?? 1e9;
const hp0 = p0.hp;
const nearCount0 = nearby.filter(x => x.d < 520).length;
check('monsters spawn within aggro range', nearCount0 >= 1, `near520=${nearCount0} nearest=${Math.round(d0)}`);

// 站定 7 秒，只发空输入，绝不主动攻击
const t0 = Date.now();
let minD = 1e9;
while (Date.now() - t0 < 7000) {
  send({ t:'input', mx: 0, my: 0 });
  const p = me();
  if (p) for (const m of st?.monsters || []) if (m.map === p.map && m.hp > 0)
    minD = Math.min(minD, Math.hypot(m.x - p.x, m.y - p.y));
  await wait(200);
}
const p1 = me();
check('monster actively closes distance', minD < Math.min(d0, 160) + 1 && minD <= 120,
  `nearest ${Math.round(d0)} -> ${Math.round(minD)}`);
check('monster actually damages idle player', p1.hp < hp0 && !p1.dead,
  `hp ${hp0} -> ${p1.hp} dead=${p1.dead}`);
console.log(`RESULT ${pass}/${pass + fail} PASS`);
ws.close();
process.exit(fail ? 1 : 0);
