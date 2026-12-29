// 回归：宠物不得被自动普攻打成「永远 1 血」；显式抓宠压制与怪物击杀仍正常
import cfg from '../server/config.json' with { type: 'json' };
const WS = 'ws://127.0.0.1:17866';
const wait = ms => new Promise(r => setTimeout(r, ms));
const token = 'petfix-' + Date.now();
const ws = new WebSocket(WS);
await new Promise(r => ws.onopen = r);
let state = null, self = null;
const hits = [], kills = [], captures = [], errs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.t === 'state') state = m;
  if (m.t === 'self') self = m;
  if (m.t === 'hit') hits.push(m);
  if (m.t === 'kill') kills.push(m);
  if (m.t === 'capture') captures.push(m);
  if (m.t === 'err') errs.push(m.msg);
};
const send = o => ws.send(JSON.stringify(o));
send({ t: 'hello', name: '宠测', cls: 'sword', token });
await wait(700);
const me = () => state?.players?.find(p => p.token === token || p.name === '宠测');

function nearest(list, p, max = 1e9) {
  return list.filter(o => o.map === p.map && o.hp > 0)
    .map(o => ({ o, d: Math.hypot(o.x - p.x, o.y - p.y) }))
    .sort((a, b) => a.d - b.d)[0];
}
// 移动到目标附近（服务端 10Hz input，50ms 一次）
async function moveTo(target, stopDist = 60, maxMs = 12000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    const p = me(); if (!p || !target || target.hp <= 0) break;
    const dx = target.x - p.x, dy = target.y - p.y, d = Math.hypot(dx, dy);
    if (d <= stopDist) { send({ t: 'input', mx: 0, my: 0 }); return true; }
    send({ t: 'input', mx: dx / d, my: dy / d });
    await wait(100);
  }
  send({ t: 'input', mx: 0, my: 0 });
  return false;
}
let pass = 0, fail = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' | ' + info : ''}`); ok ? pass++ : fail++; };

const p0 = me();
check('connected', !!p0, 'id=' + p0?.id);

// 1) 找一只宠物，先清掉它附近的怪物，确保普攻范围内只剩宠物
let pet = state.pets.filter(o => o.map === p0.map && o.hp > 0 && o.realm <= Math.floor((p0.level || 0) / 9))
  .sort((a, b) => Math.hypot(a.x - p0.x, a.y - p0.y) - Math.hypot(b.x - p0.x, b.y - p0.y))[0];
check('pet exists', !!pet, pet?.id);
await moveTo(pet, 90, 15000);
for (let i = 0; i < 40; i++) {
  const p = me();
  const nearM = nearest(state.monsters, p, 1e9);
  if (!nearM || nearM.d > 180) break;
  send({ t: 'attack' });
  await wait(240);
}
send({ t: 'input', mx: 0, my: 0 });
await wait(300);

// 2) 无怪贴脸时连发自动战斗普攻（auto:true），验证不再命中宠物
const p1 = me();
const petNow = state.pets.find(x => x.id === pet.id);
const dPet = Math.hypot((petNow?.x ?? 1e4) - p1.x, (petNow?.y ?? 1e4) - p1.y);
const nearMon = nearest(state.monsters, p1, 1e9);
hits.length = 0;
for (let i = 0; i < 12; i++) { send({ t: 'attack', auto: true }); await wait(240); }
const petHits = hits.filter(h => h.isPet);
check('auto attack never hits pet', petHits.length === 0,
  `dPet=${Math.round(dPet)} dNearMon=${Math.round(nearMon?.d ?? -1)} hits=${hits.length} petHits=${petHits.length}`);

// 2.5) 手动普攻（不带 auto）在附近无怪时可压制宠物血量，且保底 1 血
hits.length = 0;
for (let i = 0; i < 8; i++) { send({ t: 'attack' }); await wait(240); }
const manualPetHits = hits.filter(h => h.isPet);
check('manual plain attack damages pet', manualPetHits.length > 0,
  `manualPetHits=${manualPetHits.length} hp=${state.pets.find(x => x.id === pet.id)?.hp}`);

// 3) 显式抓宠压制：仍可打到 1 血并成功抓捕
if (petNow && dPet < (cfg.combat.captureRange || 150)) {
  for (let i = 0; i < 60; i++) {
    send({ t: 'attack', targetKind: 'pet' });
    await wait(230);
    const cur = state.pets.find(x => x.id === pet.id);
    if (!cur || cur.hp <= 1) break;
  }
  const cur = state.pets.find(x => x.id === pet.id);
  check('explicit pet suppress leaves 1 hp', !!cur && cur.hp === 1, 'hp=' + cur?.hp + '/' + cur?.maxHp);
  captures.length = 0; errs.length = 0;
  send({ t: 'capture', id: pet.id });
  await wait(400);
  const noStone = errs.some(x => x.includes('小石头'));
  check('capture at 1 hp succeeds or only blocked by material', captures.some(c => c.ok) || noStone,
    captures.length ? JSON.stringify(captures) : (errs.join('|') || 'no response'));
} else check('pet in capture range', false, 'dPet=' + Math.round(dPet));

// 4) 怪物正常可击杀（走到最近怪旁连续攻击）
const p2 = me();
const mon = nearest(state.monsters, p2);
check('monster exists', !!mon);
if (mon) {
  kills.length = 0;
  for (let i = 0; i < 60; i++) {
    const p = me(), m = nearest(state.monsters, p);
    if (m && m.d > 95) { send({ t: 'input', mx: (m.o.x - p.x) / m.d, my: (m.o.y - p.y) / m.d }); }
    else send({ t: 'input', mx: 0, my: 0 });
    send({ t: 'attack' }); send({ t: 'attack', skill: 'slash' });
    await wait(240);
    if (kills.length) break;
  }
  send({ t: 'input', mx: 0, my: 0 });
  check('monster dies normally', kills.length > 0, 'kills=' + kills.length);
}
console.log(`RESULT ${pass}/${pass + fail} PASS`);
ws.close();
process.exit(fail ? 1 : 0);
