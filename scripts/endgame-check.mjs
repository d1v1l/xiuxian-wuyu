// 飞升轮回 + 无尽劫塔 + 词缀重铸验收
import fs from 'node:fs';
const f = (process.env.XIUXIAN_DATA_DIR || 'D:/workbuddy_file/2026-12-25-13-47-55/xiuxian-game/local-data') + '/saves.json';
const saves = JSON.parse(fs.readFileSync(f, 'utf8'));
// 取尚未轮回的满级存档（需先注入并重启服务端加载）
const acc = saves.filter(s => s.token.startsWith('endgame-max-') && s.level >= 161)
  .sort((a,b) => b.token.localeCompare(a.token))[0];
if (!acc) { console.log('FAIL no fresh max-level save'); process.exit(1); }
const ws = new WebSocket('ws://127.0.0.1:17866');
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let st = null, self = null;
const msgs = [], errs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.t === 'state') st = m;
  if (m.t === 'self') self = m;
  if (['rebirth','rebirthBanner','tower','reforge','map'].includes(m.t)) msgs.push(m);
  if (m.t === 'err') errs.push(m.msg);
};
const send = o => ws.send(JSON.stringify(o));
const wait = ms => new Promise(r => setTimeout(r, ms));
const me = () => st?.players?.find(p => p.name === acc.name);
let pass = 0, fail = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' | ' + info : ''}`); ok ? pass++ : fail++; };

send({ t:'hello', name: acc.name, cls: acc.cls, token: acc.token });
await wait(700);
check('maxed save loaded', me()?.level === 161 && self?.rebirth === 0, `level=${me()?.level} rebirth=${self?.rebirth}`);
const powerBefore = self?.power;

send({ t:'reincarnate' });
await wait(600);
const reb = msgs.find(m => m.t === 'rebirth');
check('reincarnate message', !!reb && reb.life === 1, reb ? `life=${reb.life} expMul=${reb.expMul} statMul=${reb.statMul}` : 'none');
const banner = msgs.find(m => m.t === 'rebirthBanner');
check('rebirth banner broadcast', !!banner && banner.life === 1 && banner.name === acc.name && banner.expPct === 25 && banner.statPct === 15,
  banner ? `${banner.name} life=${banner.life} +${banner.expPct}%/+${banner.statPct}%` : 'none');
check('level reset to 0', me()?.level === 0 && self?.rebirth === 1, `level=${me()?.level} rebirth=${self?.rebirth}`);
check('keeps perks/artifact/pet/resources', self?.perks?.atk === 2 && self?.artifactLayer === 3 && self?.petActive === true && self?.lingshi === 500 && self?.upgradeStones === 5,
  `perks=${JSON.stringify(self?.perks)} art=${self?.artifactLayer} pet=${self?.petActive} ls=${self?.lingshi} stone=${self?.upgradeStones}`);
check('equipment cleared', Object.values(self?.equip || {}).every(e => e === null), JSON.stringify(self?.equip));
check('past-life stat bonus active', (me()?.maxHp ?? 0) > 100 && reb?.statMul === 1.15, `maxHp=${me()?.maxHp} statMul=${reb?.statMul}`);

send({ t:'enterMap', map: 8 });
await wait(600);
const tw = msgs.find(m => m.t === 'tower' && m.floor === 1);
const towerMon = st?.monsters?.find(m => m.tower && m.towerFloor === 1);
check('tower map entered + floor 1 spawned', !!tw && !!towerMon, `towerMon=${towerMon?.name} hp=${towerMon?.hp}`);

const lsBefore = self?.lingshi || 0;
for (let i = 0; i < 60; i++) {
  const p = st?.players?.find(x => x.name === acc.name), b = st?.monsters?.find(m => m.tower && m.towerFloor === 1);
  if (msgs.some(m => m.t === 'tower' && m.floor === 2)) break;
  if (b && p) {
    const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy) || 1;
    send({ t:'input', mx: d > 95 ? dx/d : 0, my: d > 95 ? dy/d : 0 });
  }
  if (!p?.dead) send({ t:'attack' });
  await wait(230);
}
send({ t:'input', mx: 0, my: 0 });
await wait(400);
const tw2 = msgs.find(m => m.t === 'tower' && m.floor === 2);
check('tower floor 1 cleared -> floor 2', !!tw2 && (self?.towerBest || 0) >= 1, `floor2=${!!tw2} best=${self?.towerBest} ls=${lsBefore}->${self?.lingshi}`);

// 买装备 -> 穿戴 -> 重铸
send({ t:'buy', kind:'equip' });
await wait(350);
send({ t:'autoEquip' });
await wait(350);
const equipped = Object.values(self?.equip || {}).find(Boolean);
check('got equipment to reforge', !!equipped, equipped?.name || 'none');
if (equipped) {
  const slot = Object.keys(self.equip).find(k => self.equip[k]);
  const affBefore = JSON.stringify(equipped.affixes);
  const stoneBefore = self.upgradeStones;
  send({ t:'reforge', slot });
  await wait(400);
  check('reforge consumed resource + rerolled', msgs.some(m => m.t === 'reforge') && self.upgradeStones === stoneBefore - 1,
    `stones ${stoneBefore}->${self.upgradeStones} affixes=${affBefore} -> ${JSON.stringify(self?.equip?.[slot]?.affixes)}`);
}
// 断线重连：验证世数/劫塔层数确实落盘（回归 savePlayer 漏字段 bug）
ws.close();
await wait(300);
const ws2 = new WebSocket('ws://127.0.0.1:17866');
await new Promise((r, j) => { ws2.onopen = r; ws2.onerror = j; });
let self2 = null;
ws2.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'self') self2 = m; };
ws2.send(JSON.stringify({ t:'hello', name: acc.name, cls: acc.cls, token: acc.token }));
await wait(600);
check('rebirth persists across reconnect', (self2?.rebirth || 0) >= 1, `life=${self2?.rebirth} power=${self2?.power}`);
check('towerBest persists across reconnect', (self2?.towerBest || 0) >= 1, `best=${self2?.towerBest}`);
console.log(`RESULT ${pass}/${pass + fail} PASS`);
ws2.close();
process.exit(fail ? 1 : 0);
