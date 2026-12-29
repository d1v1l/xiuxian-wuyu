// 修仙五域 · KayKit CC0 角色模型接入层（GLB + 骨骼动画）
// 素材：KayKit Adventurers / Skeletons（CC0，见 docs/ASSET-LEDGER.md）
import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { clone as skeletonClone } from './vendor/SkeletonUtils.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

const FILES = {
  Hero_Knight: './assets/original/models/Hero_Knight.glb',
  Hero_Mage: './assets/original/models/Hero_Mage.glb',
  Hero_Barbarian: './assets/original/models/Hero_Barbarian.glb',
  Hero_Rogue: './assets/original/models/Hero_Rogue.glb',
  Mon_Warrior: './assets/original/models/Mon_Warrior.glb',
  Mon_Mage: './assets/original/models/Mon_Mage.glb',
  Mon_Minion: './assets/original/models/Mon_Minion.glb',
  Mon_Rogue: './assets/original/models/Mon_Rogue.glb',
};
const CLS2MODEL = { sword: 'Hero_Knight', mage: 'Hero_Mage', stone: 'Hero_Barbarian', team: 'Hero_Rogue' };
const MAP2MODEL = ['Mon_Minion', 'Mon_Warrior', 'Mon_Rogue', 'Mon_Warrior', 'Mon_Mage', 'Mon_Rogue', 'Mon_Warrior', 'Mon_Mage'];
const TIER_TINT = [0xffffff, 0xffffff, 0xffffff, 0xc8fff0, 0xc8fff0, 0xc8fff0, 0xbcd9ff, 0xbcd9ff, 0xbcd9ff,
  0xd9c8ff, 0xd9c8ff, 0xd9c8ff, 0xffe6b0, 0xffe6b0, 0xffe6b0, 0xffc8d2, 0xffc8d2, 0xffc8d2];

const loader = new GLTFLoader();
const loaded = new Map();   // key -> gltf
const pending = new Map();  // key -> Promise
const failed = new Set();

function load(key) {
  if (loaded.has(key)) return Promise.resolve(loaded.get(key));
  if (pending.has(key)) return pending.get(key);
  const url = FILES[key];
  if (!url) return Promise.resolve(null);
  const p = new Promise((res) => {
    loader.load(url, g => { loaded.set(key, g); pending.delete(key); res(g); },
      undefined, () => { failed.add(key); pending.delete(key); res(null); });
  });
  pending.set(key, p);
  return p;
}

// 并发 2 的预加载，避免首屏把带宽打满
async function preloadAll() {
  const keys = Object.keys(FILES);
  let i = 0;
  const worker = async () => { while (i < keys.length) { const k = keys[i++]; await load(k); } };
  await Promise.all([worker(), worker()]);
}

function isReady(key) { return loaded.has(key); }

function build(key, opt = {}) {
  const gltf = loaded.get(key);
  if (!gltf) return null;
  const inner = skeletonClone(gltf.scene);
  const root = new THREE.Group();
  root.name = key;
  root.add(inner);
  // 统一身高：KayKit 的装备网格（头盔/披风）在绑定态会悬空，整体包围盒不可信；
  // 取「单个最高网格」（躯干/头）的高度作为基准换算缩放，脚底取所有网格的最低点。
  const rows = [];
  inner.scale.setScalar(1); inner.position.set(0, 0, 0);
  inner.updateMatrixWorld(true);
  inner.traverse(o => {
    if (!(o.isMesh || o.isSkinnedMesh)) return;
    o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox;
    if (!b) return;
    const bb = new THREE.Box3(b.min.clone(), b.max.clone()).applyMatrix4(o.matrixWorld);
    rows.push(bb);
  });
  let mainH = 0.01, minY = Infinity, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const bb of rows) {
    mainH = Math.max(mainH, bb.max.y - bb.min.y);
    minY = Math.min(minY, bb.min.y); minX = Math.min(minX, bb.min.x); maxX = Math.max(maxX, bb.max.x);
    minZ = Math.min(minZ, bb.min.z); maxZ = Math.max(maxZ, bb.max.z);
  }
  const s = (opt.height || 1.75) / mainH;
  inner.scale.setScalar(s);
  inner.position.set(-(minX + maxX) / 2 * s, -Math.min(0, minY) * s, -(minZ + maxZ) / 2 * s);

  // ① 同一个骨架 + 同一材质的多个蒙皮部件合并成 1 个 SkinnedMesh（KayKit 每个角色原本 6~9 个部件）
  // ② 多余的武器/盾牌挂件直接隐藏（原包里 4 把剑 5 面盾同时挂在身上，又丑又费 drawcall）
  const skinned = [], rigid = [];
  inner.traverse(o => { if (o.isSkinnedMesh) skinned.push(o); else if (o.isMesh) rigid.push(o); });
  for (const m of rigid) if (/Shield|2H_|Offhand|Crossbow|Arrow|Quiver|Badge/i.test(m.name)) m.visible = false;
  // GLTFLoader 产出的属性是交错缓冲（InterleavedBufferAttribute），mergeGeometries 不支持，先拆成普通缓冲
  const deinterleave = (geo) => {
    for (const name of Object.keys(geo.attributes)) {
      const a = geo.attributes[name];
      if (!a.isInterleavedBufferAttribute) continue;
      const n = a.count, k = a.itemSize, Arr = a.array.constructor;
      const arr = new Arr(n * k);
      for (let i = 0; i < n; i++) {
        const o = i * k;
        arr[o] = a.getX(i);
        if (k > 1) arr[o + 1] = a.getY(i);
        if (k > 2) arr[o + 2] = a.getZ(i);
        if (k > 3) arr[o + 3] = a.getW(i);
      }
      geo.setAttribute(name, new THREE.BufferAttribute(arr, k, a.normalized));
    }
    return geo;
  };
  // 按材质分组：同骨架同材质的部件合并；材质不同的组各自合并（骷髅包有 2 个材质）
  if (skinned.length > 0) {
    const s0 = skinned[0];
    const sameSkel = skinned.every(s => s.skeleton && s.skeleton.bones.length === s0.skeleton.bones.length);
    if (sameSkel) {
      const groups = new Map();
      for (const s of skinned) { const k = s.material.uuid; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
      for (const arr of groups.values()) {
        if (arr.length < 2) continue;
        try {
          // 各部件节点的局部矩阵可能不同，合并前先烘焙到同一坐标系（相对 src 的本地变换）
          const src = arr[0];
          const inv = new THREE.Matrix4().copy(src.matrix).invert();
          const geos = arr.map(s => {
            const g = deinterleave(s.geometry.clone());
            const rel = new THREE.Matrix4().multiplyMatrices(inv, s.matrix);
            if (!rel.equals(new THREE.Matrix4())) g.applyMatrix4(rel);
            return g;
          });
          const merged = mergeGeometries(geos, false);
          if (!merged) continue;
          const ms = new THREE.SkinnedMesh(merged, src.material);

          ms.name = 'Merged_Skinned';
          ms.position.copy(src.position); ms.quaternion.copy(src.quaternion); ms.scale.copy(src.scale);
          ms.bind(src.skeleton, src.bindMatrix.clone());
          ms.bindMatrixInverse.copy(src.bindMatrixInverse);
          src.parent.add(ms);
          for (const s of arr) s.parent.remove(s);
        } catch (e) { console.warn('skinned merge skipped', e?.message); }
      }
    }
  }

  const tint = new THREE.Color(opt.tint == null ? 0xffffff : opt.tint);
  const mats = [];
  inner.traverse(o => {
    if (!o.isMesh && !o.isSkinnedMesh) return;
    o.castShadow = !!opt.castShadow;
    o.receiveShadow = false;
    o.frustumCulled = false;
    const m = o.material;
    if (m && m.isMeshStandardMaterial) {
      const c = m.clone();
      c.__cloned = true;
      c.color.multiply(tint);
      if (c.map) c.map.colorSpace = THREE.SRGBColorSpace;
      o.material = c;
      mats.push(c);
    }
  });

  const mixer = new THREE.AnimationMixer(inner);
  const clips = {};
  for (const c of gltf.animations) clips[c.name] = c;
  const act = name => clips[name] ? mixer.clipAction(clips[name]) : null;
  const idle = act('Idle') || act('Idle_Combat');
  const walk = act('Walking_A');
  const atk = act('1H_Melee_Attack_Slice_Diagonal');
  const cast = act('Spellcast_Shoot');
  if (idle) { idle.play(); idle.setEffectiveWeight(1); }
  if (walk) { walk.play(); walk.setEffectiveWeight(0); }
  if (atk) { atk.setLoop(THREE.LoopOnce, 1); atk.clampWhenFinished = true; }
  if (cast) { cast.setLoop(THREE.LoopOnce, 1); cast.clampWhenFinished = true; }

  // 脚下光环（复用装备套装光效语义）
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.028, 8, 40),
    new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.04; root.add(ring);
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 2.6, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  pillar.position.y = 1.3; root.add(pillar);

  let walkW = 0, atkT = 0;
  const baseInnerY = inner.position.y;
  const hasAnim = !!(idle || walk);
  return {
    root, body: inner, glb: true, modelKey: key,
    flash(v) { for (const m of mats) { m.emissive.setHex(0xffffff); m.emissiveIntensity = v * 0.55; } },
    animate(t, moving, attackT, glowLv, dt) {
      const d = dt || 0.016;
      mixer.update(d);
      // 静态网格（无骨骼动画）用轻量程序化呼吸/踏步/前倾兜底，避免变成纯静止雕塑
      if (!hasAnim) {
        inner.position.y = baseInnerY + (moving ? Math.abs(Math.sin(t * 9)) * 0.045 : Math.sin(t * 2.2) * 0.012);
        inner.rotation.x = attackT > 0 ? -0.22 * Math.sin(attackT * Math.PI) : 0;
        inner.rotation.z = moving ? Math.sin(t * 9) * 0.025 : 0;
      }
      const target = moving ? 1 : 0;
      walkW += (target - walkW) * Math.min(1, d * 12);
      if (walk) walk.setEffectiveWeight(walkW);
      if (idle) idle.setEffectiveWeight(1 - walkW);
      if (attackT > 0.9 && atkT <= 0) {
        const a = cast || atk;
        if (a) { a.reset(); a.setEffectiveWeight(1); a.play(); atkT = 0.5; }
      }
      if (atkT > 0) { atkT -= d; if (atkT <= 0 && (cast || atk)) (cast || atk).fadeOut(0.15); }
      const g = glowLv || 0;
      ring.material.opacity = g ? Math.min(1, 0.25 + g * 0.22) : 0;
      ring.scale.setScalar(1 + g * 0.08);
      ring.rotation.z = t * 0.5;
      pillar.material.opacity = g >= 3 ? 0.13 : 0;
    },
  };
}

function makeHero(cls, look) {
  const key = CLS2MODEL[cls] || 'Hero_Knight';
  if (!isReady(key)) { load(key); return null; }
  const tier = Math.max(0, Math.min(17, look?.equipTier || 0));
  return build(key, { height: 1.78, tint: TIER_TINT[tier] ?? 0xffffff, castShadow: true });
}

function makeMonster(mapId, elite, realm) {
  const key = MAP2MODEL[mapId] || 'Mon_Minion';
  if (!isReady(key)) { load(key); return null; }
  // 普通怪只做 35% 的地域色偏移，保留骨骼本来的骨白/暗色，避免整片刷成地图主色
  const pal = new THREE.Color((window.G3D?.MAP_PALETTE?.[mapId] || { accent: 0x7fd8ff }).accent);
  const tint = elite ? new THREE.Color(0xffe2a0) : new THREE.Color(0xffffff).lerp(pal, 0.35);
  const height = (elite ? 2.05 : 1.55) + Math.min(0.18, (realm || 0) * 0.012);
  const e = build(key, { height, tint, castShadow: false });
  return e;
}

window.G3DM = {
  preloadAll, load, isReady,
  makeHero, makeMonster,
  heroKey: cls => CLS2MODEL[cls] || 'Hero_Knight',
  monsterKey: mapId => MAP2MODEL[mapId] || 'Mon_Minion',
  failed: () => [...failed],
};
