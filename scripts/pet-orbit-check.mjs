// 出战宠物 360° 环绕游动验收（站定也在绕，不拖在移动轨迹后）
import fs from 'node:fs';
const SAVE = 'D:/workbuddy_file/2026-12-25-13-47-55/xiuxian-game/release/server/data/saves.json';
const saves = JSON.parse(fs.readFileSync(SAVE, 'utf8'));
const acc = Object.values(saves).find(p => p.petId && p.petActive);
if (!acc) { console.log('FAIL no pet save'); process.exit(1); }
const ws = new WebSocket('ws://127.0.0.1:17866');
await new Promise(r => ws.onopen = r);
let st = null;
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'state') st = m; };
const send = o => ws.send(JSON.stringify(o));
const wait = ms => new Promise(r => setTimeout(r, ms));
send({ t: 'hello', name: acc.name, cls: acc.cls, token: acc.token });
await wait(600);
const me = () => st?.players?.find(p => p.name === acc.name);
const sample = () => {
  const p = me(), cp = p?.petCompanion;
  if (!p || !cp) return null;
  const dx = cp.x - p.x, dy = cp.y - p.y;
  return { d: Math.hypot(dx, dy), ang: Math.atan2(dy, dx), dir: cp.dir };
};
let pass = 0, fail = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' | ' + info : ''}`); ok ? pass++ : fail++; };
check('companion present', !!sample(), sample() ? 'dist=' + Math.round(sample().d) : 'none');

// 站定 10 秒采样：应持续绕圈且距离稳定不穿模
const samples = [];
for (let i = 0; i < 10; i++) { samples.push(sample()); await wait(1000); }
const valid = samples.filter(Boolean);
let swept = 0;
for (let i = 1; i < valid.length; i++) {
  let da = valid[i].ang - valid[i - 1].ang;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  swept += da;
}
const minD = Math.min(...valid.map(s => s.d)), maxD = Math.max(...valid.map(s => s.d));
const quads = new Set(valid.map(s => Math.floor(((s.ang + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 2))));
check('orbits while standing still', Math.abs(swept) > 3, `swept=${swept.toFixed(2)}rad (${Math.round(Math.abs(swept) * 180 / Math.PI)}deg)`);
check('visits multiple quadrants', quads.size >= 3, `quadrants=${[...quads].sort().join(',')}`);
check('distance stays safe no overlap', minD >= 190 && maxD <= 280, `min=${Math.round(minD)} max=${Math.round(maxD)}`);

// 移动时仍环绕，不锁在轨迹后方
for (let i = 0; i < 8; i++) { send({ t: 'input', mx: 1, my: 0 }); await wait(250); }
send({ t: 'input', mx: 0, my: 0 });
const mv = sample();
check('distance safe while moving', !!mv && mv.d >= 190 && mv.d <= 280, mv ? 'dist=' + Math.round(mv.d) : 'none');
console.log(`RESULT ${pass}/${pass + fail} PASS`);
ws.close();
process.exit(fail ? 1 : 0);
