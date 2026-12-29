// 一键分解 + 飞升轮回地图适配验收
import fs from 'node:fs';
const f = (process.env.XIUXIAN_DATA_DIR || 'D:/workbuddy_file/2026-12-25-13-47-55/xiuxian-game/local-data') + '/saves.json';
const saves = JSON.parse(fs.readFileSync(f, 'utf8'));
const acc = saves.find(s => s.token === 'dr-rebirth');
if (!acc) { console.log('FAIL missing dr-rebirth save'); process.exit(1); }
// 复位满级存档（脚本可重复运行）
Object.assign(acc, { level: 161, exp: 1e12, rebirth: 0, map: 4, dead: false, hp: 999999, maxHp: 999999,
  lingshi: 100, upgradeStones: 3, bag: [
    { uid:'bag1', slot:'head', tier:0, plus:0, weapon:null, rarity:'common', rarityName:'凡品', color:'#fff', affixes:[], score:100, name:'测试凡品0' },
    { uid:'bag2', slot:'head', tier:1, plus:0, weapon:null, rarity:'rare', rarityName:'宝品', color:'#fff', affixes:[], score:100, name:'测试宝品1' },
    { uid:'bag3', slot:'head', tier:5, plus:0, weapon:null, rarity:'epic', rarityName:'仙品', color:'#fff', affixes:[], score:100, name:'测试仙品5' },
    { uid:'bag4', slot:'head', tier:12, plus:0, weapon:null, rarity:'legend', rarityName:'神品', color:'#fff', affixes:[], score:100, name:'测试神品12' },
  ], equip: { head:{ uid:'eq9', slot:'head', tier:15, plus:0, weapon:null, rarity:'legend', rarityName:'神品', color:'#fff', affixes:[], score:100, name:'已穿戴神品' },
    shoulder:null, belly:null, leg:null, weapon:null } });
fs.writeFileSync(f, JSON.stringify(saves));
console.log('NOTE: restart server before running this script so it loads the reset save');

const ws = new WebSocket('ws://127.0.0.1:17866');
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let st = null, self = null, rebirth = null, maps = null;
const dis = [], errs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.t === 'state') st = m;
  if (m.t === 'self') self = m;
  if (m.t === 'dismantle') dis.push(m);
  if (m.t === 'rebirth') rebirth = m;
  if (m.t === 'map') maps = m;
  if (m.t === 'err') errs.push(m.msg);
};
const send = o => ws.send(JSON.stringify(o));
const wait = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' | ' + info : ''}`); ok ? pass++ : fail++; };

send({ t:'hello', name: acc.name, cls: acc.cls, token: acc.token });
await wait(700);
const me = () => st?.players?.find(p => p.name === acc.name);
check('maxed save loaded at map 4', me()?.level === 161 && me()?.map === 4 && (self?.bag || []).length === 4,
  `level=${me()?.level} map=${me()?.map} bag=${self?.bag?.length}`);

// 按等级 ≤1 分解 → 应分解 2 件（tier 0,1）
send({ t:'dismantle', mode:'tier', value: 1 });
await wait(300);
const d1 = dis.at(-1);
check('dismantle by tier', d1?.count === 2 && (self?.bag || []).length === 2 && d1.lingshi > 0,
  `count=${d1?.count} left=${self?.bag?.length} ls=${d1?.lingshi}`);
check('equipped gear untouched', self?.equip?.head?.rarity === 'legend' && self?.equip?.head?.tier === 15,
  JSON.stringify(self?.equip?.head?.name));

// 按品质 ≤灵品(1) → 无匹配，应报 err
send({ t:'dismantle', mode:'rarity', value: 1 });
await wait(250);
check('dismantle by rarity no match', errs.some(x => x.includes('没有符合')), errs.at(-1));

// 按品质 ≤仙品(3) → 应分解 1 件（tier5 epic）
send({ t:'dismantle', mode:'rarity', value: 3 });
await wait(300);
const d2 = dis.at(-1);
check('dismantle by rarity', d2?.count === 1 && (self?.bag || []).length === 1 && d2.stones === 1,
  `count=${d2?.count} left=${self?.bag?.length} stones=${d2?.stones}`);

// 单件分解
send({ t:'dismantle', mode:'one', value: 'bag4' });
await wait(300);
check('dismantle one + rewards', dis.at(-1)?.count === 1 && (self?.bag || []).length === 0 && (self?.upgradeStones || 0) >= 5,
  `left=${self?.bag?.length} stones=${self?.upgradeStones}`);

// 先让 map 0 存在高境界怪（模拟上一世遗留）
send({ t:'enterMap', map: 0 });
await wait(1200);
const meHigh = st?.players?.find(p => p.name === acc.name);
const highBefore = (st?.monsters || []).filter(m => m.map === 0 && m.realm >= 10).length;
send({ t:'reincarnate' });
await wait(900);
const meLow = st?.players?.find(p => p.name === acc.name);
const dest = maps?.id;
const highAfter = (st?.monsters || []).filter(m => m.map === 0 && !m.worldBoss && m.realm > 1 &&
  Math.hypot(m.x - 2060, m.y - 1880) < 900).length;
const bossAlive = (st?.monsters || []).some(m => m.worldBoss);
check('reincarnate success', !!rebirth && self?.rebirth === 1 && meLow?.level === 0,
  `life=${self?.rebirth} level=${meLow?.level}`);
check('moved to realm-matched map', dest === 0 && meLow?.map === 0,
  `mapMsg=${dest} playerMap=${meLow?.map} highMobsBefore=${highBefore}`);
check('high-level mobs cleared near spawn', highAfter === 0 && bossAlive, `highMobsAfter=${highAfter} bossAlive=${bossAlive}`);
const hp0 = meLow?.hp;
await wait(3500);
const meLow2 = st?.players?.find(p => p.name === acc.name);
check('survives after rebirth (no instant death)', !!meLow2 && !meLow2.dead && meLow2.hp > 0 && meLow2.hp >= (hp0 || 0) * 0.8,
  `hp ${hp0} -> ${meLow2?.hp} dead=${meLow2?.dead}`);

console.log(`RESULT ${pass}/${pass + fail} PASS`);
ws.close();
process.exit(fail ? 1 : 0);
