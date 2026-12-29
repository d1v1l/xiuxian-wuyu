// 修仙五域 · 本命法器环绕 + 三技能轻量特效（全复用对象池，零动态几何体）
import * as THREE from './vendor/three.module.js';

const ADD = (color, opacity = 1) => {
  const m = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide,
  });
  m.userData.baseOpacity = opacity;
  return m;
};

function swordMesh(len, color, glowColor) {
  const g = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(len, .075, .022), ADD(color, .95));
  const tip = new THREE.Mesh(new THREE.ConeGeometry(.065, .18, 4), ADD(color, 1));
  tip.rotation.z = -Math.PI / 2; tip.position.x = len / 2 + .08;
  const halo = new THREE.Mesh(new THREE.BoxGeometry(len * 1.25, .16, .006), ADD(glowColor, .3));
  const guard = new THREE.Mesh(new THREE.BoxGeometry(.055, .21, .05), ADD(glowColor, .85));
  guard.position.x = -len / 2 + .08;
  g.add(blade, tip, halo, guard);
  return g;
}

function orbMesh(color) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(.11, 12, 10), ADD(color, .85)));
  const r1 = new THREE.Mesh(new THREE.TorusGeometry(.17, .014, 6, 20), ADD(color, .55));
  const r2 = r1.clone(); r2.material = ADD(color, .4); r2.rotation.y = Math.PI / 2;
  g.add(r1, r2);
  return g;
}

function talismanMesh(color) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(.22, .38, .025), ADD(color, .85)));
  const rune = new THREE.Mesh(new THREE.BoxGeometry(.13, .27, .03), ADD(0xf0e6ff, .75));
  const edge = new THREE.Mesh(new THREE.TorusGeometry(.22, .016, 6, 20), ADD(color, .55));
  edge.scale.set(.75, 1.25, 1);
  g.add(rune, edge);
  return g;
}

const FORM = {
  damage: { color: 0x7fd8ff, halo: 0xbfefff, make: () => swordMesh(.66, 0x9fe8ff, 0x5cc8ff) },
  heal:   { color: 0x6ee7b7, halo: 0xb8ffe0, make: () => orbMesh(0x6ee7b7) },
  exp:    { color: 0xc8a6ff, halo: 0xe6d4ff, make: () => talismanMesh(0xc8a6ff) },
};

export function create(scene) {
  const rig = new THREE.Group();
  scene.add(rig);

  // 法宝环绕：最多 3 件，层数决定数量，形态决定外观与配色
  const orbit = [0, 1, 2].map(() => {
    const holder = new THREE.Group();
    const slot = {};
    for (const k in FORM) {
      slot[k] = FORM[k].make();
      slot[k].visible = false;
      holder.add(slot[k]);
    }
    rig.add(holder);
    return holder;
  });
  orbit.forEach(o => o.visible = false);

  const artRing = new THREE.Mesh(new THREE.RingGeometry(.82, 1.02, 48), ADD(0x7fd8ff, 0));
  artRing.rotation.x = -Math.PI / 2; artRing.position.y = .045;
  rig.add(artRing);

  // 御剑外放：脚下双飞剑 + 云气环（不抬升角色 body，避免与渡劫下沉逻辑冲突）
  const flyRig = new THREE.Group();
  const flyA = swordMesh(1.05, 0xa8e9ff, 0x7fd8ff), flyB = swordMesh(1.05, 0xa8e9ff, 0x7fd8ff);
  flyB.rotation.y = Math.PI;
  flyA.position.y = flyB.position.y = .13;
  const cloud = new THREE.Mesh(new THREE.TorusGeometry(.88, .055, 8, 32), ADD(0x9fe8ff, .25));
  cloud.rotation.x = Math.PI / 2; cloud.position.y = .07;
  flyRig.add(flyA, flyB, cloud);
  flyRig.visible = false;
  rig.add(flyRig);

  // 技能 1：裂空斩 —— 三片错开前劈的弧形刀光
  const slash = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(.5, 1.05, 20, 1, -.8, 1.6), ADD(0xbfefff, 0));
    m.visible = false; scene.add(m); return m;
  });

  // 技能 2：回旋剑气 —— 双层扩散环 + 上升风柱
  const whirlRing = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(.65, .82, 40), ADD(0x6ee7b7, 0));
    m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); return m;
  });
  const whirlCone = new THREE.Mesh(new THREE.CylinderGeometry(.28, 1.35, 1.25, 24, 1, true), ADD(0x6ee7b7, 0));
  whirlCone.visible = false; scene.add(whirlCone);

  // 技能 3：万剑归宗 —— 8 把金剑聚拢 + 地面法阵 + 冲击波
  const swords = [];
  for (let i = 0; i < 8; i++) {
    const s = swordMesh(.85, 0xffd98a, 0xffcf5c);
    s.visible = false; scene.add(s);
    swords.push({ mesh: s, ang: i * Math.PI / 4 });
  }
  const ultSigil = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.28, 48), ADD(0xffcf5c, 0));
  ultSigil.rotation.x = -Math.PI / 2; ultSigil.position.y = .05; ultSigil.visible = false; scene.add(ultSigil);
  const ultWave = new THREE.Mesh(new THREE.TorusGeometry(1.0, .05, 8, 48), ADD(0xffe6b0, 0));
  ultWave.rotation.x = Math.PI / 2; ultWave.position.y = .18; ultWave.visible = false; scene.add(ultWave);
  // 飞升大典：金光冲天柱 + 上升法阵（全复用对象池）
  const rebPillar = new THREE.Mesh(new THREE.CylinderGeometry(.5, 1.0, 14, 20, 1, true), ADD(0xffd76a, 0));
  rebPillar.position.y = 7; rebPillar.visible = false; scene.add(rebPillar);
  const rebRing = new THREE.Mesh(new THREE.TorusGeometry(1.5, .08, 8, 48), ADD(0xfff0b8, 0));
  rebRing.rotation.x = Math.PI / 2; rebRing.visible = false; scene.add(rebRing);

  // 技能粒子池（带顶点色，独立于击杀粒子）
  const PN = 96;
  const pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3);
  const pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN);
  for (let i = 0; i < PN; i++) pPos[i * 3 + 1] = -999;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pPoints = new THREE.Points(pGeo, new THREE.PointsMaterial({
    size: .15, vertexColors: true, transparent: true, opacity: .9,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  pPoints.frustumCulled = false; scene.add(pPoints);
  let pIdx = 0;
  const _c = new THREE.Color();
  function emit(x, y, z, color, n, spread, up) {
    _c.set(color);
    for (let i = 0; i < n; i++) {
      const k = pIdx++ % PN, a = Math.random() * 6.283, sp = spread * (.4 + Math.random() * .8);
      pPos[k * 3] = x; pPos[k * 3 + 1] = y; pPos[k * 3 + 2] = z;
      pVel[k * 3] = Math.cos(a) * sp; pVel[k * 3 + 1] = (up || 1.2) * (.4 + Math.random());
      pVel[k * 3 + 2] = Math.sin(a) * sp;
      pCol[k * 3] = _c.r; pCol[k * 3 + 1] = _c.g; pCol[k * 3 + 2] = _c.b;
      pLife[k] = .35 + Math.random() * .35;
    }
  }

  const st = {
    layer: 0, form: 'damage', active: false, flyAura: false,
    burst: 0,
    slashT: 0, slashAng: 0, slashX: 0, slashZ: 0,
    whirlT: 0, ultT: 0, rebirthT: 0,
    lastSkill: { slash: 0, whirl: 0, ult: 0 },
  };
  const THROTTLE = { slash: 110, whirl: 220, ult: 350 };
  const V = new THREE.Vector3();

  function setArtifact(o) {
    st.layer = o.layer || 0;
    st.form = FORM[o.form] ? o.form : 'damage';
    st.active = !!o.active;
    st.flyAura = !!o.flyAura;
    const col = FORM[st.form].color;
    artRing.material.color.setHex(col);
    const keys = Object.keys(FORM);
    for (const holder of orbit) keys.forEach((k, i) => { holder.children[i].visible = k === st.form; });
  }
  function artifactBurst() {
    st.burst = 1;
    if (st.active) emit(rig.position.x, 1.0, rig.position.z, FORM[st.form].halo, 18, 2.4, 2.2);
  }
  function skill(id, hero, target) {
    const now = performance.now();
    if (now - (st.lastSkill[id] || 0) < (THROTTLE[id] || 150)) return;
    st.lastSkill[id] = now;
    const hx = hero?.x ?? 0, hz = hero?.z ?? 0;
    if (id === 'slash') {
      st.slashT = 1;
      st.slashX = hx; st.slashZ = hz;
      st.slashAng = (target && (target.x !== hx || target.z !== hz))
        ? Math.atan2(target.x - hx, target.z - hz) : 0;
      emit(hx + Math.sin(st.slashAng) * .9, 1.0, hz + Math.cos(st.slashAng) * .9, 0xbfefff, 6, 1.8, 1.0);
    } else if (id === 'whirl') {
      st.whirlT = 1;
      emit(hx, .5, hz, 0x6ee7b7, 14, 2.6, 1.8);
    } else if (id === 'ult') {
      st.ultT = 1;
      emit(hx, .8, hz, 0xffcf5c, 24, 3.2, 2.6);
    }
    // 释放技能时法宝顺带闪一下，形成「人器合一」的联动
    if (st.layer > 0 && st.active) st.burst = Math.max(st.burst, .45);
  }
  function rebirth(hero) {
    st.rebirthT = 1;
    const hx = hero?.x ?? rig.position.x, hz = hero?.z ?? rig.position.z;
    emit(hx, .4, hz, 0xffd76a, 60, 3.0, 5.2);
    emit(hx, 1.2, hz, 0xfff3c4, 30, 1.6, 3.6);
    st.burst = 1;
  }

  function update(dt, t, heroPos) {
    const d = Math.min(.05, Math.max(.001, dt));
    if (heroPos) rig.position.set(heroPos.x, heroPos.y || 0, heroPos.z);
    const hx = rig.position.x, hz = rig.position.z;
    const count = st.layer >= 9 ? 3 : st.layer >= 4 ? 2 : st.layer >= 1 ? 1 : 0;
    const boost = st.active ? 1 : 0;
    for (let i = 0; i < 3; i++) {
      const h = orbit[i];
      h.visible = i < count;
      if (!h.visible) continue;
      const spd = (st.active ? 2.5 : 1.0) * (1 + Math.min(.5, st.layer * .03));
      const ang = t * spd + i * (6.283 / count);
      const rad = (1.0 + count * .07 - boost * .08) * (1 + st.burst * .18);
      h.position.set(Math.cos(ang) * rad, 1.18 + Math.sin(t * 2.6 + i * 2) * .12, Math.sin(ang) * rad);
      h.rotation.y = -ang + Math.PI / 2;
      h.rotation.x = st.form === 'exp' ? Math.sin(t * 3 + i) * .35 : 0;
      h.scale.setScalar((.85 + Math.min(.35, st.layer * .025) + boost * .15) * (1 + st.burst * .2));
      const mul = (boost ? 1 : .55) * (1 + st.burst * .25);
      h.traverse(o => { if (o.material) o.material.opacity = Math.min(1, (o.material.userData.baseOpacity || 1) * mul); });
    }
    if (st.burst > 0) st.burst = Math.max(0, st.burst - d * 2.2);
    artRing.visible = count > 0 && (st.active || st.burst > 0);
    if (artRing.visible) {
      artRing.material.opacity = (st.active ? .32 : 0) + st.burst * .45;
      artRing.rotation.z = t * .8;
      artRing.scale.setScalar(1 + Math.sin(t * 4) * .05 + st.burst * .3);
    }
    flyRig.visible = !!st.flyAura;
    if (flyRig.visible) flyRig.rotation.y = t * .9;
    cloud.material.opacity = .18 + Math.sin(t * 3) * .06;

    // 裂空斩
    if (st.slashT > 0) {
      st.slashT = Math.max(0, st.slashT - d * 3.4);
      const p = 1 - st.slashT;
      for (let i = 0; i < 3; i++) {
        const m = slash[i], lag = p - i * .12;
        m.visible = lag > 0 && lag < 1;
        if (!m.visible) continue;
        m.position.set(st.slashX + Math.sin(st.slashAng) * (lag * 1.35), 1.05, st.slashZ + Math.cos(st.slashAng) * (lag * 1.35));
        m.rotation.set(0, st.slashAng, -.25 + lag * .5);
        m.scale.setScalar(.7 + lag * .8);
        m.material.opacity = (1 - lag) * .75;
      }
    } else slash.forEach(m => m.visible = false);

    // 回旋剑气
    if (st.whirlT > 0) {
      st.whirlT = Math.max(0, st.whirlT - d * 1.6);
      const p = 1 - st.whirlT;
      whirlRing.forEach((m, i) => {
        m.visible = true;
        m.position.set(hx, .08 + i * .18, hz);
        m.rotation.z = t * (i ? -3 : 3);
        m.scale.setScalar(.7 + p * (2.3 + i * .6));
        m.material.opacity = st.whirlT * (i ? .45 : .7);
      });
      whirlCone.visible = true;
      whirlCone.position.set(hx, .6 + p * .4, hz);
      whirlCone.rotation.y = t * 4;
      whirlCone.scale.set(.7 + p * 1.3, .6 + p * .9, .7 + p * 1.3);
      whirlCone.material.opacity = st.whirlT * .3;
    } else { whirlRing.forEach(m => m.visible = false); whirlCone.visible = false; }

    // 万剑归宗
    if (st.ultT > 0) {
      st.ultT = Math.max(0, st.ultT - d * 1.15);
      const p = 1 - st.ultT;
      const gather = Math.min(1, p / .38);
      for (const s of swords) {
        s.mesh.visible = true;
        const r = 3.2 * (1 - gather) + .45 * gather;
        const y = 2.5 * (1 - gather) + 1.1 * gather;
        s.mesh.position.set(hx + Math.cos(s.ang + p * 1.2) * r, y, hz + Math.sin(s.ang + p * 1.2) * r);
        s.mesh.rotation.set(0, -s.ang - p * 1.2, -.6 * (1 - gather));
        s.mesh.scale.setScalar(.6 + gather * .55 + (p > .38 ? (p - .38) * .8 : 0));
        const mul = Math.min(1, .5 + gather * .5) * (p > .6 ? Math.max(0, (1 - p) / .4) : 1);
        s.mesh.traverse(o => { if (o.material) o.material.opacity = (o.material.userData.baseOpacity || 1) * mul; });
      }
      ultSigil.visible = true;
      ultSigil.position.set(hx, .05, hz);
      ultSigil.rotation.z = t * 1.4;
      ultSigil.scale.setScalar(.6 + Math.min(1, p * 2) * .9);
      ultSigil.material.opacity = st.ultT * .55;
      ultWave.visible = p > .35;
      if (ultWave.visible) {
        const wp = (p - .35) / .65;
        ultWave.position.set(hx, .18, hz);
        ultWave.scale.setScalar(.6 + wp * 3.4);
        ultWave.material.opacity = (1 - wp) * .8;
      }
    } else {
      swords.forEach(s => s.mesh.visible = false);
      ultSigil.visible = ultWave.visible = false;
    }

    // 飞升大典：金光冲天 + 万剑螺旋升天 + 法阵上浮
    if (st.rebirthT > 0) {
      st.rebirthT = Math.max(0, st.rebirthT - d * .42);
      const p = 1 - st.rebirthT;
      rebPillar.visible = true;
      rebPillar.position.set(hx, 7, hz);
      rebPillar.scale.set(1 + p * .5, 1, 1 + p * .5);
      rebPillar.material.opacity = Math.sin(Math.min(1, p * 1.5) * Math.PI) * .55;
      rebRing.visible = true;
      rebRing.position.set(hx, .25 + p * 3.4, hz);
      rebRing.scale.setScalar(.6 + p * 2.4);
      rebRing.rotation.z = t * 2.2;
      rebRing.material.opacity = (1 - p) * .85;
      for (let i = 0; i < swords.length; i++) {
        const s = swords[i]; s.mesh.visible = true;
        const ang = s.ang + p * 3.5, r = 2.4 * (1 - p * .55);
        s.mesh.position.set(hx + Math.cos(ang) * r, .6 + p * 5.5 + (i % 3) * .4, hz + Math.sin(ang) * r);
        s.mesh.rotation.set(0, -ang, -Math.PI / 2);
        s.mesh.scale.setScalar(.8 + (1 - p) * .4);
        s.mesh.traverse(o => { if (o.material) o.material.opacity = (o.material.userData.baseOpacity || 1) * (1 - p); });
      }
    } else rebPillar.visible = rebRing.visible = false;

    // 粒子步进
    for (let i = 0; i < PN; i++) {
      if (pLife[i] <= 0) continue;
      pLife[i] -= d;
      if (pLife[i] <= 0) { pPos[i * 3 + 1] = -999; continue; }
      pPos[i * 3] += pVel[i * 3] * d;
      pPos[i * 3 + 1] += pVel[i * 3 + 1] * d;
      pPos[i * 3 + 2] += pVel[i * 3 + 2] * d;
      pVel[i * 3 + 1] -= 3.5 * d;
    }
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.color.needsUpdate = true;
  }

  return { setArtifact, artifactBurst, skill, rebirth, update, state: st };
}
