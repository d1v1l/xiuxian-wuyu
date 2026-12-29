// 飞升保留装备/背包 + 宗门创建/加入/退出 + 宗门战力榜验收
const wait = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' | ' + info : ''}`); ok ? pass++ : fail++; };
async function conn(token, name) {
  const ws = new WebSocket('ws://127.0.0.1:17866');
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const c = { ws, state: null, self: null, msgs: [], errs: [] };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') c.state = m;
    if (m.t === 'self') c.self = m;
    if (['sect','sectList','sectRank','reincarnate','rebirthBanner'].includes(m.t)) c.msgs.push(m);
    if (m.t === 'err') c.errs.push(m.msg);
  };
  c.send = o => ws.send(JSON.stringify(o));
  c.send({ t:'hello', name, cls:'sword', token });
  await wait(600);
  return c;
}
const A = await conn('sect-max', '宗门验收');
const B = await conn('sect-member-' + Date.now(), '入宗弟子');
await wait(400);
const eqHead = A.self?.equip?.head;
const bagLen = A.self?.bag?.length || 0;
const stones = A.self?.upgradeStones, ls = A.self?.lingshi, art = A.self?.artifactLayer;
A.send({ t:'reincarnate' });
await wait(700);
check('reincarnate resets realm', A.self?.rebirth === 1 && A.state?.players?.find(p => p.name === '宗门验收')?.level === 0,
  `life=${A.self?.rebirth}`);
check('equipped gear kept on rebirth', A.self?.equip?.head?.uid === eqHead?.uid && A.self?.equip?.weapon?.tier === 17,
  `head=${A.self?.equip?.head?.name} weapon=${A.self?.equip?.weapon?.name}`);
check('bag + gems + resources kept on rebirth', (A.self?.bag?.length || 0) === bagLen &&
  A.self?.upgradeStones === stones && A.self?.lingshi === ls && A.self?.artifactLayer === art,
  `bag=${A.self?.bag?.length} stones=${A.self?.upgradeStones} ls=${A.self?.lingshi} art=${A.self?.artifactLayer}`);
check('rebirth banner broadcast', A.msgs.some(m => m.t === 'rebirthBanner' && m.life === 1), 'ok');

// 宗门创建 / 加入 / 战力榜 / 退出
const sectName = '测试宗门' + Date.now().toString().slice(-4);
A.send({ t:'sectCreate', name: sectName });
await wait(500);
const created = A.msgs.find(m => m.t === 'sect' && m.mine);
check('sect created', !!created && created.name === sectName && created.count === 1 && created.mine,
  `${created?.name} count=${created?.count} power=${created?.power}`);
const sectId = created?.id;
B.send({ t:'sectJoin', id: sectId });
await wait(500);
const joined = B.msgs.find(m => m.t === 'sect' && m.mine);
check('second member joined', !!joined && joined.count === 2 && joined.id === sectId,
  `count=${joined?.count} power=${joined?.power}`);
A.send({ t:'sectRank' }); B.send({ t:'sectRank' });
await wait(400);
const rank = A.msgs.filter(m => m.t === 'sectRank').at(-1);
const row = rank?.list?.find(s => s.id === sectId);
check('sect power ranking', !!row && row.count === 2 && row.power > 0 && row.power === joined?.power,
  `#${row?.rank} ${row?.name} power=${row?.power}`);
// 断线重连验证 sectId 落盘
const A2 = await conn('sect-max', '宗门验收');
check('sectId persisted across reconnect', A2.self?.sectId === sectId && A2.self?.sectName === sectName,
  `sectId=${A2.self?.sectId} name=${A2.self?.sectName}`);
B.send({ t:'sectLeave' });
await wait(400);
const left = B.msgs.filter(m => m.t === 'sect').at(-1);
check('member leaves sect', left && left.mine === false, 'ok');
A2.send({ t:'sectLeave' });
await wait(400);
A2.send({ t:'sectRank' });
await wait(350);
const rank2 = A2.msgs.filter(m => m.t === 'sectRank').at(-1);
check('sect dissolved when last leaves', !rank2?.list?.some(s => s.id === sectId), 'ok');
console.log(`RESULT ${pass}/${pass + fail} PASS`);
A.ws.close(); B.ws.close(); A2.ws.close();
process.exit(fail ? 1 : 0);
