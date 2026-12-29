// 全服 Boss + 副本开放 + 存档备份验收
import fs from 'node:fs';
const WS = 'ws://127.0.0.1:17866';
const wait = ms => new Promise(r => setTimeout(r, ms));
const tag = Date.now();
const ws = new WebSocket(WS);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let st = null, self = null;
const announces = [], maps = [], errs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.t === 'state') st = m;
  if (m.t === 'self') self = m;
  if (m.t === 'announce') announces.push(m.text);
  if (m.t === 'map') maps.push(m.name);
  if (m.t === 'err') errs.push(m.msg);
};
const send = o => ws.send(JSON.stringify(o));
const me = () => st?.players?.find(p => p.name === 'Boss验收');
send({ t: 'hello', name: 'Boss验收', cls: 'sword', token: 'wb-check-' + tag });
await wait(4200);
let pass = 0, fail = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' | ' + info : ''}`); ok ? pass++ : fail++; };
const boss = () => st?.monsters?.find(m => m.worldBoss);
check('world boss spawned', !!boss(), boss() ? `${boss().name} hp=${boss().hp}/${boss().maxHp}` : 'none');
check('spawn announced', announces.some(a => a.includes('全服妖王')), announces.join(' | ').slice(0, 160));

const before = { ls: self?.lingshi || 0, stone: self?.upgradeStones || 0 };
// 走向 Boss 并集火
const cfg = JSON.parse(fs.readFileSync('D:/workbuddy_file/2026-12-25-13-47-55/xiuxian-game/server/config.json', 'utf8'));
for (let i = 0; i < 90; i++) {
  const p = me(), b = boss();
  if (!b) break;
  const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy) || 1;
  send({ t: 'input', mx: d > 95 ? dx / d : 0, my: d > 95 ? dy / d : 0 });
  if (!p.dead) {
    send({ t: 'attack' });
    if ((p.level || 0) >= (cfg.skillUnlock?.whirl ?? 99)) send({ t: 'attack', skill: 'whirl' });
  }
  await wait(230);
}
send({ t: 'input', mx: 0, my: 0 });
await wait(500);
check('world boss killed', !boss(), 'announces=' + announces.length);
check('damage rank announced', announces.some(a => a.includes('伤害榜')), announces.filter(a => a.includes('伤害榜')).join(' | ').slice(0, 160));
check('top reward granted', (self?.lingshi || 0) > before.ls || (self?.upgradeStones || 0) > before.stone,
  `lingshi ${before.ls}->${self?.lingshi}, stones ${before.stone}->${self?.upgradeStones}`);

// 副本 / 秘境 0 级可进入
for (const id of [5, 6, 7]) {
  send({ t: 'enterMap', map: id });
  await wait(350);
  check(`dungeon/secret map ${id} enterable at Lv0`, maps.length >= (id - 4),
    `maps=${maps.join(',')} errs=${errs.filter(x => x.includes('需达到')).join('|') || 'none'}`);
}
const bdir = 'D:/workbuddy_file/2026-12-25-13-47-55/xiuxian-game/release/server/data/backup';
const backups = fs.existsSync(bdir) ? fs.readdirSync(bdir).filter(f => f.startsWith('saves-')) : [];
check('save backup created', backups.length > 0, backups.join(','));
console.log(`RESULT ${pass}/${pass + fail} PASS`);
ws.close();
process.exit(fail ? 1 : 0);
