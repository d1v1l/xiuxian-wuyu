import * as THREE from './vendor/three.module.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';
window.THREE = THREE;
// 修仙五域 · 原创程序化 3D 资产库 v3（零外部模型/贴图，无侵权风险）
(function(global){
const T = global.THREE;
function tex(size,fn){const c=document.createElement('canvas');c.width=c.height=size;const x=c.getContext('2d');fn(x,size);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;return t;}
function noise(x,s){return Math.sin(x*12.9898+s*78.233)*43758.5453%1;}

const TEX = {
  silk: tex(256,(x,s)=>{const g=x.createLinearGradient(0,0,0,s);g.addColorStop(0,'#f8fcff');g.addColorStop(.55,'#dceff9');g.addColorStop(1,'#a4cbe2');
    x.fillStyle=g;x.fillRect(0,0,s,s);x.strokeStyle='rgba(255,255,255,.24)';for(let i=0;i<s;i+=7){x.beginPath();x.moveTo(0,i);x.lineTo(s,i);x.stroke();}}),
  rune: tex(512,(x,s)=>{x.clearRect(0,0,s,s);const c=s/2;x.strokeStyle='rgba(150,230,255,.85)';x.lineWidth=2;
    for(const r of [88,148,208,238]){x.beginPath();x.arc(c,c,r,0,7);x.stroke();}
    for(let i=0;i<16;i++){const a=i*Math.PI/8;x.beginPath();x.moveTo(c+Math.cos(a)*152,c+Math.sin(a)*152);x.lineTo(c+Math.cos(a)*204,c+Math.sin(a)*204);x.stroke();}
    for(let i=0;i<8;i++){const a=i*Math.PI/4+Math.PI/8;x.beginPath();x.arc(c+Math.cos(a)*178,c+Math.sin(a)*178,9,0,7);x.stroke();}}),
  cloud: tex(256,(x,s)=>{x.clearRect(0,0,s,s);for(let i=0;i<24;i++){
    const cx=s/2+(Math.random()-.5)*150,cy=s/2+(Math.random()-.5)*100;
    const g=x.createRadialGradient(cx,cy,2,cx,cy,42);g.addColorStop(0,'rgba(215,242,255,.24)');g.addColorStop(1,'rgba(215,242,255,0)');
    x.fillStyle=g;x.beginPath();x.arc(cx,cy,54,0,7);x.fill();}}),
};
const GROUND_TEX = [
  tex(256,(x,s)=>{x.fillStyle='#285944';x.fillRect(0,0,s,s);for(let i=0;i<160;i++){const a=Math.abs(noise(i,s)),b=Math.abs(noise(i+300,s));
    x.fillStyle=i%3?'rgba(110,180,140,.18)':'rgba(210,235,190,.12)';x.beginPath();x.ellipse(a*s,b*s,2+a*7,1+b*4,a,0,7);x.fill();}}),
  tex(256,(x,s)=>{x.fillStyle='#8a6d3b';x.fillRect(0,0,s,s);for(let i=0;i<28;i++){const y=i*10;
    x.strokeStyle='rgba(240,215,150,.16)';x.lineWidth=1.5;x.beginPath();x.moveTo(0,y);x.bezierCurveTo(s*.3,y-6,s*.7,y+6,s,y);x.stroke();}}),
  tex(256,(x,s)=>{x.fillStyle='#1f5f74';x.fillRect(0,0,s,s);for(let i=0;i<24;i++){const y=i*11;
    x.strokeStyle='rgba(160,235,255,.18)';x.lineWidth=1.2;x.beginPath();x.moveTo(0,y);x.bezierCurveTo(s*.25,y-5,s*.75,y+5,s,y);x.stroke();}}),
  tex(256,(x,s)=>{x.fillStyle='#356355';x.fillRect(0,0,s,s);for(let i=0;i<90;i++){const a=Math.abs(noise(i,s)),b=Math.abs(noise(i+77,s));
    x.strokeStyle='rgba(190,225,210,.14)';x.beginPath();x.moveTo(a*s,b*s);x.lineTo(a*s+10,b*s-8);x.stroke();}}),
  tex(256,(x,s)=>{x.fillStyle='#8799b4';x.fillRect(0,0,s,s);x.strokeStyle='rgba(240,248,255,.25)';x.lineWidth=2;
    for(let i=0;i<=s;i+=64){x.beginPath();x.moveTo(i,0);x.lineTo(i,s);x.stroke();x.beginPath();x.moveTo(0,i);x.lineTo(s,i);x.stroke();}}),
  tex(256,(x,s)=>{x.fillStyle='#334c68';x.fillRect(0,0,s,s);x.strokeStyle='rgba(140,205,240,.14)';x.lineWidth=1;
    for(let i=0;i<=s;i+=32){x.beginPath();x.moveTo(i,0);x.lineTo(i,s);x.stroke();x.beginPath();x.moveTo(0,i);x.lineTo(s,i);x.stroke();}}),
  tex(256,(x,s)=>{x.fillStyle='#4a354e';x.fillRect(0,0,s,s);for(let i=0;i<40;i++){const a=Math.abs(noise(i,s)),b=Math.abs(noise(i+12,s));
    x.strokeStyle='rgba(255,140,160,.14)';x.beginPath();x.moveTo(a*s,b*s);x.lineTo(a*s+18,b*s+9);x.lineTo(a*s+8,b*s+22);x.stroke();}}),
  tex(256,(x,s)=>{x.fillStyle='#483a76';x.fillRect(0,0,s,s);for(let i=0;i<45;i++){const a=Math.abs(noise(i,s)),b=Math.abs(noise(i+21,s));
    x.fillStyle='rgba(140,225,255,.2)';x.beginPath();x.moveTo(a*s,b*s-6);x.lineTo(a*s+4,b*s);x.lineTo(a*s,b*s+6);x.lineTo(a*s-4,b*s);x.fill();}}),
];
const TIER_CLOTH=[0xf4fbff,0xf4fbff,0xf4fbff,0xd6f4ee,0xd6f4ee,0xd6f4ee,0xcde6fb,0xcde6fb,0xcde6fb,
  0xe0d4fa,0xe0d4fa,0xe0d4fa,0xfae6b8,0xfae6b8,0xfae6b8,0xffd2da,0xffd2da,0xffd2da];
const MAT = {
  silk: new T.MeshStandardMaterial({map:TEX.silk,color:0xf4fbff,roughness:.45,side:T.DoubleSide}),
  blue: new T.MeshStandardMaterial({color:0x5a9bc8,roughness:.4,side:T.DoubleSide}),
  gold: new T.MeshStandardMaterial({color:0xf0d38a,roughness:.26,metalness:.7}),
  hair: new T.MeshStandardMaterial({color:0xeaf4fc,roughness:.42}),
  skin: new T.MeshStandardMaterial({color:0xf5dfd0,roughness:.62}),
  blade: new T.MeshStandardMaterial({color:0xdff6ff,roughness:.12,metalness:.75,emissive:0x3f9fd8,emissiveIntensity:.55}),
  jade: new T.MeshStandardMaterial({color:0x9fe8dd,roughness:.2,emissive:0x2a8a80,emissiveIntensity:.45}),
  eye: new T.MeshBasicMaterial({color:0x9ff2ff}),
  glow: new T.MeshBasicMaterial({color:0x7fd8ff,transparent:true,opacity:0,side:T.BackSide,blending:T.AdditiveBlending,depthWrite:false}),
};
const part=(g,m,x,y,z,p,s=true)=>{
  // 小零件（眼珠/爪/鳍/宝石等）不参与阴影渲染，阴影 pass 的 drawcall 直接减半
  if(s){ if(!g.boundingSphere) g.computeBoundingSphere(); if((g.boundingSphere?.radius||1)<0.17) s=false; }
  const o=new T.Mesh(g,m);o.position.set(x,y,z);o.castShadow=s;o.receiveShadow=s;(p||window.__scene).add(o);return o;};
function ribbon(pts,mat,parent,w=.065){const c=new T.CatmullRomCurve3(pts.map(p=>new T.Vector3(...p)));
  const g=new T.TubeGeometry(c,20,w,4,false);g.scale(1,1,.35);return part(g,mat,0,0,0,parent,false);}

// 主角四职业 + 装备外观随档位/强化/武器变化
function makeHero(cls,look){
  look=look||{};
  const root=new T.Group(),body=new T.Group();root.add(body);
  const heavy=cls==='stone', tier=clamp(look.equipTier||0,0,17), plus=clamp(look.plusAvg||0,0,10);
  const robeM=new T.MeshStandardMaterial({map:TEX.silk,color:TIER_CLOTH[tier],roughness:Math.max(.22,.46-plus*.02),side:T.DoubleSide});
  const trimM=plus>=5?MAT.jade:MAT.gold;
  const prof=[new T.Vector2(.02,.02),new T.Vector2(.55,.02),new T.Vector2(.5,.3),
    new T.Vector2(.4,.68),new T.Vector2(.29,1.05),new T.Vector2(.26,1.35),new T.Vector2(.23,1.5)];
  const robe=part(new T.LatheGeometry(prof,24),robeM,0,0,0,body);
  part(new T.CylinderGeometry(.29,.36,heavy?.24:.16,18),heavy?trimM:MAT.blue,0,1.46,0,body);
  part(new T.TorusGeometry(.28,.04,8,24),trimM,0,1.13,0,body).rotation.x=Math.PI/2;
  part(new T.TorusGeometry(.085,.02,8,16),MAT.jade,0,.98,.3,body);
  // 肩甲随装备强化等级增厚
  for(const s of [-1,1]) part(new T.SphereGeometry(heavy?.2:.15+plus*.008,12,8),
    heavy||plus>=7?trimM:robeM,s*.33,1.47,0,body).scale.set(1.1,.7,1);
  const head=new T.Group();head.position.y=1.8;body.add(head);
  part(new T.SphereGeometry(.2,18,14),MAT.skin,0,0,0,head).scale.set(.92,1.06,.94);
  part(new T.SphereGeometry(.21,18,14,0,Math.PI*2,0,Math.PI*.58),MAT.hair,0,.035,-.012,head);
  part(new T.CylinderGeometry(.07,.09,.13,10),MAT.hair,0,.22,-.04,head);
  part(new T.TorusGeometry(.08,.016,8,16),trimM,0,.21,-.04,head).rotation.x=Math.PI/2;
  const armL=new T.Group();armL.position.set(-.34,1.44,0);body.add(armL);
  part(new T.CylinderGeometry(.1,.2,.62,12),robeM,0,-.31,0,armL);
  const armR=new T.Group();armR.position.set(.34,1.44,0);body.add(armR);
  part(new T.CylinderGeometry(.1,.2,.62,12),robeM,0,-.31,0,armR);
  const weapon=new T.Group();weapon.position.set(0,-.66,.08);armR.add(weapon);
  const wt=look.weapon||(cls==='sword'?'剑':cls==='stone'?'刀':cls==='mage'?'法杖':'法杖');
  if(wt==='剑'){
    part(new T.BoxGeometry(.055,1.15,.016),MAT.blade,0,.58,0,weapon);
    part(new T.ConeGeometry(.055,.2,4),MAT.blade,0,1.25,0,weapon);
    part(new T.BoxGeometry(.24,.045,.06),trimM,0,.02,0,weapon);
  } else if(wt==='刀'){
    const b=part(new T.BoxGeometry(.07,.95,.022),MAT.blade,0,.48,0,weapon);b.rotation.z=-.06;
    part(new T.BoxGeometry(.2,.05,.06),trimM,0,.02,0,weapon);
  } else if(wt==='枪'){
    part(new T.CylinderGeometry(.022,.026,1.45,8),trimM,0,.66,0,weapon);
    part(new T.ConeGeometry(.06,.26,6),MAT.blade,0,1.48,0,weapon);
    part(new T.TorusGeometry(.055,.014,6,14),MAT.jade,0,1.3,0,weapon);
  } else if(wt==='棍'){
    part(new T.CylinderGeometry(.04,.04,1.35,8),trimM,0,.62,0,weapon);
    for(const y of [.2,1.04])part(new T.TorusGeometry(.055,.015,6,14),MAT.jade,0,y,0,weapon).rotation.x=Math.PI/2;
  } else {
    part(new T.CylinderGeometry(.018,.022,1.3,8),trimM,0,.52,0,weapon);
    part(new T.TorusGeometry(.15,.024,8,22),MAT.jade,0,1.22,0,weapon);
    part(new T.OctahedronGeometry(.07),MAT.blade,0,1.22,0,weapon);
  }
  const ribbons=[ribbon([[-.22,1.38,-.12],[-.55,.85,-.3],[-.72,.2,-.45],[-.95,-.55,-.3]],MAT.blue,body,.07),
                 ribbon([[.22,1.38,-.12],[.55,.85,-.3],[.72,.2,-.45],[.95,-.55,-.3]],MAT.blue,body,.07)];
  if(cls==='team') ribbons.push(ribbon([[0,1.5,-.18],[.2,.9,-.5],[0,.2,-.7],[-.2,-.5,-.5]],MAT.jade,body,.05));
  const auraMat=MAT.glow.clone();
  const aura=part(new T.LatheGeometry(prof,20),auraMat,0,0,0,body,false);aura.scale.setScalar(1.06);
  const ring=new T.Mesh(new T.TorusGeometry(.72,.025,8,48),
    new T.MeshBasicMaterial({color:0x7fd8ff,transparent:true,opacity:0,blending:T.AdditiveBlending,depthWrite:false}));
  ring.rotation.x=Math.PI/2;ring.position.y=.04;root.add(ring);
  const ring2=new T.Mesh(new T.TorusGeometry(.95,.02,8,48),
    new T.MeshBasicMaterial({color:0xf0d38a,transparent:true,opacity:0,blending:T.AdditiveBlending,depthWrite:false}));
  ring2.rotation.x=Math.PI/2;ring2.position.y=.04;root.add(ring2);
  const pillar=new T.Mesh(new T.CylinderGeometry(.55,.55,2.6,20,1,true),
    new T.MeshBasicMaterial({color:0x7fd8ff,transparent:true,opacity:0,side:T.DoubleSide,blending:T.AdditiveBlending,depthWrite:false}));
  pillar.position.y=1.3;root.add(pillar);
  return {root,body,armL,armR,weapon,ribbons,aura,ring,ring2,pillar,
    flash(v){robeM.emissive.setHex(0xffffff);robeM.emissiveIntensity=v*.65;},
    animate(t,moving,attackT,glowLv){
      body.position.y=Math.sin(t*2.1)*.025;
      armL.rotation.x=moving?Math.sin(t*9)*.45:Math.sin(t*1.5)*.05;
      armR.rotation.x=moving?-Math.sin(t*9)*.45:-Math.sin(t*1.5)*.05;
      ribbons.forEach((r,i)=>{r.rotation.z=Math.sin(t*2+i*1.3)*.07;});
      if(attackT>0){const s=Math.sin(attackT*Math.PI);armR.rotation.x=-2.1*s;weapon.rotation.x=1.1*s;}
      else weapon.rotation.x*=.9;
      auraMat.opacity=glowLv?[0,.18,.4,.68][glowLv]:0;
      ring.material.opacity=glowLv?Math.min(1,.28+glowLv*.2):0;
      ring.scale.setScalar(1+glowLv*.1);
      ring2.material.opacity=glowLv>=2?(.2+(glowLv-2)*.25):0;
      ring2.rotation.z=t*.4;
      pillar.material.opacity=glowLv>=3?.13:0;
    }};
}

const CREATURE_COLORS=[
  [0xdfeaf0,0x5fbfe6],[0xc6dee8,0x4fc9b0],[0xb3d3e0,0x6aa8e8],[0xd2e2ee,0x8ec8e6],
  [0xded4ec,0xb794f4],[0xc0dbe4,0x4fd1c5],[0xe4dbc6,0xe8c47a],[0xd6c8d8,0xf08b98],
];
// 通用四足灵兽基底
function quadruped(body,bodyMat,accMat,opt={}){
  part(new T.SphereGeometry(.46,18,12),bodyMat,-.05,.72,0,body).scale.set(1.5,.62,.68);
  part(new T.SphereGeometry(.3,14,10),bodyMat,.52,.85,0,body).scale.set(.85,.9,.8);
  part(new T.CylinderGeometry(.1,.16,.48,10),bodyMat,.72,1.05,0,body).rotation.z=-.38;
  const head=new T.Group();head.position.set(.9,1.27,0);body.add(head);
  part(new T.SphereGeometry(.19,14,10),bodyMat,0,0,0,head).scale.set(1.25,.88,.82);
  part(new T.ConeGeometry(.075,.26,8),bodyMat,.22,-.03,0,head).rotation.z=-Math.PI/2;
  part(new T.SphereGeometry(.026,8,8),MAT.eye,.09,.05,.13,head);
  part(new T.SphereGeometry(.026,8,8),MAT.eye,.09,.05,-.13,head);
  const horns=opt.horns||2;
  for(let i=0;i<horns;i++){const s=i%2?1:-1,off=Math.floor(i/2)*.07;
    const h=part(new T.ConeGeometry(.035,.34+(opt.hornLen||0),6),accMat,-.04-off,.19,s*.1,head);
    h.rotation.z=.26+off;h.rotation.x=s*.2;}
  const legs=[];
  for(const [lx,lz] of [[-.52,.22],[-.52,-.22],[.45,.22],[.45,-.22]]){
    const leg=new T.Group();leg.position.set(lx,.56,lz);body.add(leg);
    part(new T.CylinderGeometry(.065,.045,.34,8),bodyMat,0,-.17,0,leg);
    part(new T.SphereGeometry(.055,8,8),accMat,0,-.34,0,leg);
    part(new T.CylinderGeometry(.045,.04,.2,8),bodyMat,0,-.45,0,leg);legs.push(leg);}
  const tail=part(new T.ConeGeometry(.07,.76,8),accMat,-.78,.84,0,body);tail.rotation.z=1.15;
  return {head,legs,tail};
}
// 人形妖怪基底
function humanoid(body,bodyMat,accMat,opt={}){
  const torso=new T.Group();body.add(torso);
  part(new T.CylinderGeometry(opt.wide?.34:.25,opt.wide?.4:.3,.95,8),bodyMat,0,.85,0,torso);
  part(new T.SphereGeometry(opt.wide?.28:.21,14,10),bodyMat,0,1.52,0,torso).scale.set(1,.95,1);
  part(new T.SphereGeometry(.028,8,8),accMat,.07,1.55,.16,torso);
  part(new T.SphereGeometry(.028,8,8),accMat,-.07,1.55,.16,torso);
  const arms=[];
  for(const s of [-1,1]){
    const a=new T.Group();a.position.set(s*(opt.wide?.4:.3),1.28,0);torso.add(a);
    part(new T.CylinderGeometry(.08,.1,.7,8),bodyMat,0,-.35,opt.reach?.25:0,a).rotation.x=opt.reach?-.9:0;
    arms.push(a);
  }
  const legs=[];
  for(const s of [-1,1]){
    const l=new T.Group();l.position.set(s*.15,.4,0);torso.add(l);
    part(new T.CylinderGeometry(.08,.07,.4,8),bodyMat,0,-.2,0,l);legs.push(l);
  }
  return {torso,arms,legs};
}

// 原创五域怪物 / 灵宠 3D 模型（13 种形态，按地图与精英分化）
function makeCreature(kind,realm,form,elite){
  const root=new T.Group(),body=new T.Group();root.add(body);
  const isPet=kind==='pet';
  const [col,accent]=CREATURE_COLORS[realm%8];
  const bodyMat=new T.MeshStandardMaterial({color:isPet?0xeaf4fa:col,roughness:.48,metalness:.04}),
        accMat=new T.MeshStandardMaterial({color:isPet?0x5fbfe6:accent,roughness:.3,emissive:accent,emissiveIntensity:.34});
  let rig=null;
  if(form==='forestTreant'){
    rig=humanoid(body,new T.MeshStandardMaterial({color:0x6b5b42,roughness:.9,flatShading:true}),accMat,{wide:true});
    for(let i=0;i<5;i++){const b=part(new T.ConeGeometry(.04,.42,5),accMat,(i-2)*.15,1.85,0,body);
      b.rotation.z=(i-2)*.25;}
    part(new T.ConeGeometry(.44,.36,7),bodyMat,0,1.82,0,body);
  } else if(form==='desertScorpion'){
    part(new T.SphereGeometry(.48,16,10),bodyMat,0,.42,0,body).scale.set(1.5,.55,.9);
    part(new T.SphereGeometry(.22,12,8),bodyMat,.66,.44,0,body);
    for(const s of [-1,1]){
      part(new T.ConeGeometry(.12,.42,6),accMat,.9,.42,s*.38,body).rotation.z=-Math.PI/2;
      for(let i=0;i<3;i++){const l=part(new T.CylinderGeometry(.035,.025,.4,6),bodyMat,-.3+i*.32,.3,s*.5,body);
        l.rotation.x=s*.7;}
    }
    const tail=new T.Group();tail.position.set(-.62,.5,0);body.add(tail);
    for(let i=0;i<4;i++)part(new T.SphereGeometry(.1-i*.012,8,6),accMat,-i*.16,.2+i*.22,0,tail);
    part(new T.ConeGeometry(.06,.26,6),accMat,-.62,1.1,0,tail).rotation.z=-.7;
    rig={legs:[],tail,head:tail};
  } else if(form==='desertGuard'||form==='mountainGolem'){
    rig=humanoid(body,bodyMat,accMat,{wide:true});
    for(const s of [-1,1])part(new T.BoxGeometry(.28,.24,.32),accMat,s*.46,1.42,0,body);
    part(new T.ConeGeometry(.16,.34,5),accMat,0,1.85,0,body);
  } else if(form==='oceanSerpent'){
    for(let i=0;i<6;i++){const r=.32-i*.035;
      part(new T.SphereGeometry(r,12,10),bodyMat,-.7+i*.28,.48+Math.sin(i*.6)*.22,0,body);}
    const head=new T.Group();head.position.set(1.05,.72,0);body.add(head);
    part(new T.SphereGeometry(.2,12,10),bodyMat,0,0,0,head).scale.set(1.3,.8,.8);
    part(new T.SphereGeometry(.026,8,8),MAT.eye,.1,.06,.13,head);
    part(new T.SphereGeometry(.026,8,8),MAT.eye,.1,.06,-.13,head);
    for(let i=0;i<5;i++)part(new T.ConeGeometry(.06,.28,4),accMat,-.6+i*.3,.9+Math.sin(i*.6)*.22,0,body);
    rig={legs:[],tail:head,head};
  } else if(form==='oceanCrab'){
    part(new T.SphereGeometry(.58,16,10),bodyMat,0,.42,0,body).scale.set(1.1,.45,1.3);
    for(const s of [-1,1]){
      part(new T.ConeGeometry(.16,.5,6),accMat,.62,.46,s*.42,body).rotation.z=-Math.PI/2;
      for(let i=0;i<3;i++){const l=part(new T.CylinderGeometry(.04,.03,.45,6),bodyMat,-.35+i*.35,.28,s*.68,body);
        l.rotation.x=s*.85;}
    }
    part(new T.SphereGeometry(.035,8,8),MAT.eye,.35,.6,.22,body);
    part(new T.SphereGeometry(.035,8,8),MAT.eye,.35,.6,-.22,body);
    rig={legs:[],tail:body,head:body};
  } else if(form==='mountainCrane'){
    part(new T.SphereGeometry(.36,14,10),bodyMat,0,.95,0,body).scale.set(1.3,.75,.68);
    const neck=part(new T.CylinderGeometry(.06,.09,.75,8),bodyMat,.4,1.35,0,body);neck.rotation.z=-.35;
    const head=new T.Group();head.position.set(.62,1.7,0);body.add(head);
    part(new T.SphereGeometry(.14,12,10),bodyMat,0,0,0,head);
    part(new T.ConeGeometry(.045,.28,6),accMat,.2,-.02,0,head).rotation.z=-Math.PI/2;
    part(new T.SphereGeometry(.024,8,8),MAT.eye,.06,.04,.1,head);
    part(new T.SphereGeometry(.024,8,8),MAT.eye,.06,.04,-.1,head);
    const wings=[];
    for(const s of [-1,1]){const w=part(new T.BoxGeometry(.55,.05,.85),accMat,-.05,1.05,s*.48,body);
      w.rotation.x=s*.28;wings.push(w);}
    const legs=[];
    for(const s of [-1,1]){const l=part(new T.CylinderGeometry(.03,.03,.7,6),accMat,-.05,.35,s*.15,body);legs.push(l);}
    rig={legs,tail:body,head,wings};
  } else if(form==='immortalSoldier'){
    rig=humanoid(body,bodyMat,accMat,{});
    part(new T.TorusGeometry(.42,.025,8,28),accMat,0,1.12,-.22,body); // 背后光轮
    part(new T.CylinderGeometry(.02,.02,1.5,6),accMat,.42,1.0,.12,body).rotation.z=-.22; // 长枪
    part(new T.ConeGeometry(.06,.24,5),MAT.blade,.58,1.72,.12,body).rotation.z=-.22;
  } else if(form==='cityWraith'){
    rig=humanoid(body,bodyMat,accMat,{});
    ribbon([[0,1.3,-.15],[-.3,.75,-.35],[-.5,.1,-.45],[-.7,-.5,-.3]],accMat,body,.07);
    ribbon([[0,1.3,.15],[.3,.75,.35],[.5,.1,.45],[.7,-.5,.3]],accMat,body,.07);
    body.position.y=.15;
  } else if(form==='zombie'){
    rig=humanoid(body,bodyMat,accMat,{reach:true});
    body.rotation.x=.14;
  } else if(form==='crystalBeast'){
    rig=quadruped(body,bodyMat,accMat,{horns:4,hornLen:.18});
    for(let i=0;i<5;i++)part(new T.OctahedronGeometry(.09+(i%2)*.04,0),accMat,-.45+i*.22,1.04,0,body);
  } else {
    // forestDeer / immortalQilin / pet：修长四足灵兽
    rig=quadruped(body,bodyMat,accMat,{horns:isPet?2:2+(realm%3),hornLen:realm*.015});
    if(form==='immortalQilin'){
      for(let i=0;i<4;i++)part(new T.SphereGeometry(.11,8,6),accMat,.62-i*.1,1.15-i*.04,0,body);
    }
  }
  const ring=new T.Mesh(new T.TorusGeometry(elite?.82:.55,.025,8,32),new T.MeshBasicMaterial({
    color:elite?0xf0d38a:0x7fd8ff,transparent:true,opacity:elite?.6:0,blending:T.AdditiveBlending,depthWrite:false}));
  ring.rotation.x=Math.PI/2;ring.position.y=.03;root.add(ring);
  // 怪物不参与阴影 pass：俯视角下几乎看不出差别，但阴影 drawcall 直接砍掉一大半
  root.traverse(o=>{ if(o.isMesh) o.castShadow=false; });
  root.scale.setScalar((isPet?.62:.7+Math.min(.24,realm*.015))*(elite?1.32:1));
  return {root,flash(v){bodyMat.emissive.setHex(0xffffff);bodyMat.emissiveIntensity=v*.6;},
    animate(t){body.position.y=(rig===null?0:0)+Math.sin(t*2.5+realm)*.028+(form==='cityWraith'?.15:0);
      if(rig?.head&&rig.head!==body)rig.head.rotation.z=Math.sin(t*1.7)*.06;
      if(rig?.tail&&rig.tail!==body)rig.tail.rotation.y=Math.sin(t*2.8)*.2;
      if(rig?.legs)rig.legs.forEach((l,i)=>l.rotation.x=Math.sin(t*3.4+i*1.5)*.1);
      if(rig?.wings)rig.wings.forEach((w,i)=>w.rotation.x=(i?1:-1)*(.28+Math.sin(t*3)*.12));
      if(rig?.arms)rig.arms.forEach((a,i)=>a.rotation.x=Math.sin(t*2.4+i)*.18);
      ring.rotation.z=t*.5;
    }};
}
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}

// 出战灵宠 · 原创东方龙 3D 建模（蜿蜒多节躯干 + 分叉龙角 + 龙须 + 四爪 + 云纹光带）
function makeDragon(realm){
  const root=new T.Group(),body=new T.Group();root.add(body);
  const [col,accent]=CREATURE_COLORS[(realm||0)%8];
  const scaleMat=new T.MeshStandardMaterial({color:0x3f94c8,roughness:.28,metalness:.28,
    emissive:0x165a86,emissiveIntensity:.32});
  const accMat=new T.MeshStandardMaterial({color:accent,roughness:.2,metalness:.35,
    emissive:accent,emissiveIntensity:.78});
  const hornMat=new T.MeshStandardMaterial({color:0xf8e8c0,roughness:.24,emissive:0x8a6a30,emissiveIntensity:.25});
  // 蜿蜒躯干：12 节，沿 X 轴向前，Y 轴正弦起伏
  const segs=[],fins=[];
  for(let i=0;i<12;i++){
    const t=i/11, r=.21*(1-t*.55)+.05;
    const sx=.72-i*.125, sy=1.05+Math.sin(i*.58)*.16;
    const s=new T.Group();s.position.set(sx,sy,0);body.add(s);
    part(new T.SphereGeometry(r,12,10),i%2?scaleMat:accMat,0,0,0,s).scale.set(1.25,.92,.9);
    const fin=part(new T.ConeGeometry(r*.32,.28*(1-t*.4),4),accMat,0,r*.95,0,s);fin.rotation.z=-.18;
    fins.push(fin);segs.push(s);
  }
  // 龙头（前端）
  const head=new T.Group();head.position.set(.95,1.14,0);body.add(head);
  part(new T.SphereGeometry(.2,14,10),scaleMat,0,0,0,head).scale.set(1.45,.82,.86);
  part(new T.BoxGeometry(.28,.11,.2),scaleMat,.26,-.04,0,head);
  part(new T.BoxGeometry(.22,.06,.17),accMat,.24,-.11,0,head);
  for(const s of [-1,1]){
    part(new T.SphereGeometry(.035,8,8),MAT.eye,.11,.06,s*.14,head);
    // 分叉龙角（珊瑚状双枝）
    const h=part(new T.ConeGeometry(.035,.42,6),hornMat,-.06,.2,s*.12,head);h.rotation.z=.45;h.rotation.x=s*.28;
    const b=part(new T.ConeGeometry(.022,.22,5),hornMat,-.14,.33,s*.2,head);b.rotation.z=.25;b.rotation.x=s*.55;
    // 龙须（CatmullRom 曲线）
    ribbon([[.28,-.02,s*.09],[.46,-.12,s*.18],[.6,-.28,s*.3],[.72,-.42,s*.36]],accMat,head,.018);
    // 鬃毛
    for(let i=0;i<3;i++){const m=part(new T.ConeGeometry(.03,.22,4),accMat,-.12-i*.08,.12,s*.1,head);m.rotation.z=.9+i*.2;}
  }
  // 四爪（前二后二）
  const claws=[];
  for(const [cx,cz] of [[.35,.24],[.35,-.24],[-.62,.2],[-.62,-.2]]){
    const c=new T.Group();c.position.set(cx,.88,cz);body.add(c);
    part(new T.CylinderGeometry(.045,.035,.38,6),scaleMat,0,-.19,0,c).rotation.x=cz>0?.35:-.35;
    for(let i=-1;i<=1;i++)part(new T.ConeGeometry(.02,.14,4),accMat,.06,-.4,i*.055,c).rotation.z=-.9;
    claws.push(c);
  }
  // 尾鳍
  const tail=part(new T.ConeGeometry(.13,.52,6),accMat,-1.72,1.05,0,body);tail.rotation.z=1.35;
  // 环绕灵光带 + 脚下法阵
  const halo=new T.Mesh(new T.TorusGeometry(1.2,.035,8,40),
    new T.MeshBasicMaterial({color:accent,transparent:true,opacity:.82,blending:T.AdditiveBlending,depthWrite:false}));
  halo.rotation.x=Math.PI/2;halo.position.y=.03;root.add(halo);
  const aurora=part(new T.TorusGeometry(.72,.028,8,36),
    new T.MeshBasicMaterial({color:accent,transparent:true,opacity:.6,blending:T.AdditiveBlending,depthWrite:false}),
    0,1.2,0,root,false);aurora.rotation.x=Math.PI/2.4;
  root.scale.setScalar(1.06+Math.min(.2,(realm||0)*.012));
  root.traverse(o=>{ if(o.isMesh) o.castShadow=false; });
  return {root,flash(){},animate(t){
    body.position.y=.48+Math.sin(t*2.1)*.12;
    body.rotation.y=Math.sin(t*.9)*.1;
    segs.forEach((s,i)=>{s.position.y=1.05+Math.sin(i*.58-t*3.2)*.18;s.position.z=Math.sin(i*.5-t*2.4)*.12;});
    fins.forEach((f,i)=>{f.rotation.y=Math.sin(i*.6-t*3)*.22;});
    claws.forEach((c,i)=>{c.rotation.x=Math.sin(t*3.6+i*1.4)*.22;});
    head.rotation.z=Math.sin(t*2.2)*.05;
    tail.rotation.y=Math.sin(t*4)*.3;
    halo.rotation.z=t*.5;aurora.rotation.z=-t*.7;
  }};
}

// 宝箱 3D 模型
function makeBox(world){
  const root=new T.Group();
  const base=new T.MeshStandardMaterial({color:world?0xc99a4a:0x4a83a8,roughness:.35,metalness:.45,
    emissive:world?0x6b4510:0x123c55,emissiveIntensity:.35});
  part(new T.BoxGeometry(.42,.24,.32),base,0,.12,0,root);
  const lid=new T.Group();lid.position.set(0,.24,-.16);root.add(lid);
  part(new T.BoxGeometry(.44,.1,.34),base,0,.05,.16,lid);
  part(new T.BoxGeometry(.45,.025,.35),MAT.gold,0,.11,.16,lid);
  part(new T.BoxGeometry(.08,.09,.04),MAT.gold,0,.1,.34,root);
  const halo=new T.Mesh(new T.TorusGeometry(.42,.02,8,32),new T.MeshBasicMaterial({
    color:world?0xf0d38a:0x7fd8ff,transparent:true,opacity:.6,blending:T.AdditiveBlending,depthWrite:false}));
  halo.rotation.x=Math.PI/2;halo.position.y=.03;root.add(halo);
  return {root,animate(t){lid.rotation.x=Math.sin(t*2.2)*.06;halo.rotation.z=t*.8;}};
}

// 宝箱实例化管理器：把 N 个宝箱（每个原本 6 个 mesh）压成 3 个 drawcall
function makeBoxManager(scene){
  const woodGeo = mergeGeometries([
    new T.BoxGeometry(.42,.24,.32).translate(0,.12,0),
    new T.BoxGeometry(.44,.1,.34).translate(0,.29,0),
  ]);
  const goldGeo = mergeGeometries([
    new T.BoxGeometry(.47,.03,.37).translate(0,.245,0),   // 箱盖与箱体的金边接缝
    new T.BoxGeometry(.08,.09,.04).translate(0,.14,.34),  // 锁扣
  ]);
  const woodMat = new T.MeshStandardMaterial({color:0x4a83a8,roughness:.35,metalness:.45,emissive:0x123c55,emissiveIntensity:.35});
  const goldMat = MAT.gold.clone();
  const MAX = 160;
  const wood = new T.InstancedMesh(woodGeo, woodMat, MAX);
  const gold = new T.InstancedMesh(goldGeo, goldMat, MAX);
  const haloMat = new T.MeshBasicMaterial({color:0x7fd8ff,transparent:true,opacity:.6,blending:T.AdditiveBlending,depthWrite:false});
  const halo = new T.InstancedMesh(new T.TorusGeometry(.42,.02,8,24), haloMat, MAX);
  wood.count = 0; gold.count = 0; halo.count = 0;
  scene.add(wood, gold, halo);
  const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), s = new T.Vector3();
  return {
    update(list, t) {
      const n = Math.min(MAX, list.length);
      wood.count = n; gold.count = n; halo.count = n;
      for (let i = 0; i < n; i++) {
        const b = list[i], x = (b.x - 2400) / 100, z = (b.y - 1600) / 100, sc = b.world ? 1.2 : 1;
        p.set(x, 0, z); e.set(0, 0, 0); q.setFromEuler(e); s.set(sc, sc, sc);
        m.compose(p, q, s); wood.setMatrixAt(i, m); gold.setMatrixAt(i, m);
        e.set(Math.PI / 2, 0, 0); q.setFromEuler(e); p.set(x, .03, z);
        m.compose(p, q, s); halo.setMatrixAt(i, m);
      }
      wood.instanceMatrix.needsUpdate = true; gold.instanceMatrix.needsUpdate = true; halo.instanceMatrix.needsUpdate = true;
      halo.rotation.y = t * .3;
    },
    dispose() { scene.remove(wood, gold, halo); },
  };
}

// 3D 名字牌 / 血条
function makeLabel(text,color){
  if (globalThis.__tr) text = globalThis.__tr(text);
  const c=document.createElement('canvas');c.width=256;c.height=64;const x=c.getContext('2d');
  x.clearRect(0,0,256,64);x.font='bold 22px sans-serif';x.textAlign='center';
  x.fillStyle='rgba(8,16,24,.65)';x.fillRect(18,6,220,26);
  x.fillStyle=color||'#e9f4fb';x.fillText(text.slice(0,12),128,26);
  x.fillStyle='rgba(255,255,255,.15)';x.fillRect(18,40,220,8);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;
  const s=new T.Sprite(new T.SpriteMaterial({map:t,transparent:true,depthTest:false}));
  s.scale.set(1.6,.4,1);
  // 血条量化到 5% 且仅在变化时重绘 CanvasTexture：每帧无条件 needsUpdate 会触发全实体纹理上传，是主要掉帧源
  let lastHp=-1;
  s.setHp=ratio=>{
    const q=Math.round(Math.max(0,Math.min(1,ratio))*20)/20;
    if(q===lastHp)return;
    lastHp=q;
    x.clearRect(18,40,220,8);x.fillStyle='rgba(255,255,255,.15)';x.fillRect(18,40,220,8);
    x.fillStyle=q>.5?'#6ee7b7':q>.25?'#f0d38a':'#ff8b94';x.fillRect(18,40,220*q,8);t.needsUpdate=true;
  };
  return s;
}

const MAP_PALETTE=[
  {bg:0x142c24,ground:0x285944,accent:0x86e5c0,fog:.013},
  {bg:0x332716,ground:0x8a6d3b,accent:0xf0d38a,fog:.011},
  {bg:0x0e2a38,ground:0x1f5f74,accent:0x7fd8ff,fog:.014},
  {bg:0x16322b,ground:0x356355,accent:0xa9e8d0,fog:.012},
  {bg:0x1d2c40,ground:0x8799b4,accent:0xf0d38a,fog:.010},
  {bg:0x17283b,ground:0x334c68,accent:0x7fd8ff,fog:.012},
  {bg:0x241726,ground:0x4a354e,accent:0xff8b94,fog:.016},
  {bg:0x1a1530,ground:0x483a76,accent:0x8ee0ff,fog:.013},
];
function makeMainLandmark(mapId,pal,decoMat,accMat,g){
  const L=new T.Group();g.add(L);
  if(mapId===0){
    part(new T.CylinderGeometry(.75,1.35,9,10),decoMat,0,4.5,0,L);
    for(let i=0;i<3;i++)part(new T.SphereGeometry(3.4-i*.75,12,9),
      new T.MeshStandardMaterial({color:0x2f6b4f,roughness:.9,flatShading:true}),0,8+i*1.9,0,L).scale.set(1,.55,1);
    for(let i=0;i<4;i++){const r=new T.Mesh(new T.TorusGeometry(2.6-i*.35,.05,6,32),
      new T.MeshBasicMaterial({color:pal.accent,transparent:true,opacity:.5,blending:T.AdditiveBlending,depthWrite:false}));
      r.rotation.x=Math.PI/2;r.position.y=3+i*1.7;L.add(r);}
  } else if(mapId===1){
    for(let i=0;i<3;i++)part(new T.BoxGeometry(5-i*1.2,2.6,5-i*1.2),decoMat,0,1.3+i*2.6,0,L);
    part(new T.ConeGeometry(1.4,3.2,4),MAT.gold,0,9.2,0,L);
    part(new T.TorusGeometry(3.2,.06,8,36),new T.MeshBasicMaterial({color:pal.accent,transparent:true,opacity:.6,blending:T.AdditiveBlending,depthWrite:false}),0,0,0,L).rotation.x=Math.PI/2;
  } else if(mapId===2){
    for(const r of [3.4,2.4,1.5]){const t=new T.Mesh(new T.TorusGeometry(r,.12,8,40),accMat);
      t.rotation.x=Math.PI/2;t.position.y=.6+r*.2;L.add(t);}
    part(new T.CylinderGeometry(.35,.65,10,16),new T.MeshBasicMaterial({color:pal.accent,transparent:true,opacity:.45,blending:T.AdditiveBlending,depthWrite:false}),0,5,0,L);
  } else if(mapId===3){
    part(new T.CylinderGeometry(.65,1.25,11,7),decoMat,0,5.5,0,L);
    part(new T.CylinderGeometry(2.2,1.8,.5,10),decoMat,0,11,0,L);
    part(new T.TorusGeometry(2.8,.05,8,36),new T.MeshBasicMaterial({color:pal.accent,transparent:true,opacity:.6,blending:T.AdditiveBlending,depthWrite:false})).rotation.x=Math.PI/2;
  } else if(mapId===7){
    for(let i=0;i<7;i++){const c=part(new T.OctahedronGeometry(1.1-(i%3)*.25,0),accMat,
      Math.cos(i*1.2)*1.6,1.5+Math.floor(i/3)*1.4,Math.sin(i*1.2)*1.6,L);c.rotation.y=i;}
    part(new T.CylinderGeometry(.5,.5,9,12,1,true),new T.MeshBasicMaterial({color:pal.accent,transparent:true,opacity:.22,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}),0,4.5,0,L);
  } else {
    for(let i=0;i<3;i++)part(new T.BoxGeometry(4.6-i*1,1.8,4.6-i),i===1?MAT.gold:decoMat,0,.9+i*1.8,0,L);
    part(new T.ConeGeometry(1.3,2.6,6),accMat,0,7,0,L);
    const halo=new T.Mesh(new T.TorusGeometry(3,.06,8,40),new T.MeshBasicMaterial({color:pal.accent,transparent:true,opacity:.55,blending:T.AdditiveBlending,depthWrite:false}));
    halo.rotation.x=Math.PI/2;halo.position.y=5;L.add(halo);
  }
  part(new T.CylinderGeometry(.4,.4,16,12,1,true),
    new T.MeshBasicMaterial({color:pal.accent,transparent:true,opacity:.14,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}),0,8,0,L,false);
  return L;
}
// 实例化合批：同几何同材质的一次性静态物合并成 1 个 drawcall
function makeInstanced(geo, mat, items) {
  const im = new T.InstancedMesh(geo, mat, items.length);
  const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), s = new T.Vector3();
  items.forEach((it, i) => {
    p.set(it.x, it.y, it.z); e.set(0, it.ry || 0, 0); q.setFromEuler(e);
    s.set(it.sx == null ? 1 : it.sx, it.sy == null ? 1 : it.sy, it.sz == null ? 1 : it.sz);
    m.compose(p, q, s); im.setMatrixAt(i, m);
  });
  im.instanceMatrix.needsUpdate = true;
  im.castShadow = true; im.receiveShadow = true;
  return im;
}
function makeWorld(scene,mapId,obstacles,landmarks){
  const pal=MAP_PALETTE[mapId]||MAP_PALETTE[0];
  const g=new T.Group();scene.add(g);
  scene.background=new T.Color(pal.bg);
  scene.fog=new T.FogExp2(pal.bg,Math.max(.006,pal.fog*.55));
  const gtex=GROUND_TEX[mapId]||GROUND_TEX[0];gtex.repeat.set(7,4.7);
  const ground=new T.Mesh(new T.PlaneGeometry(48,32),
    new T.MeshStandardMaterial({map:gtex,color:0xffffff,roughness:.86,metalness:.04}));
  ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;g.add(ground);
  const rune=new T.Mesh(new T.PlaneGeometry(7.5,7.5),
    new T.MeshBasicMaterial({map:TEX.rune,color:pal.accent,transparent:true,opacity:.55,depthWrite:false,blending:T.AdditiveBlending}));
  rune.rotation.x=-Math.PI/2;rune.position.set(0,.02,0);g.add(rune);
  const decoMat=new T.MeshStandardMaterial({color:pal.ground,roughness:.86,flatShading:true});
  const accMat=new T.MeshStandardMaterial({color:pal.accent,roughness:.3,emissive:pal.accent,emissiveIntensity:.35});
  // 三档锚点：主地标（中心）+ 4 个中距锚点（光柱/名字牌）
  const mainL=makeMainLandmark(mapId,pal,decoMat,accMat,g);
  const beams=[];
  for(const l of (landmarks||[])){
    if(l.main){
      const tag=makeLabel('★ '+l.name,'#f0d38a');tag.scale.set(2.4,.6,1);tag.position.set(X(l.x),13.5,Z(l.y));g.add(tag);
      continue;
    }
    const x=X(l.x),z=Z(l.y);
    part(new T.CylinderGeometry(1.1,1.4,.6,8),decoMat,x,.3,z,g);
    const beam=new T.Mesh(new T.CylinderGeometry(.35,.55,11,14,1,true),
      new T.MeshBasicMaterial({color:pal.accent,transparent:true,opacity:.2,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}));
    beam.position.set(x,5.5,z);g.add(beam);beams.push(beam);
    const tag=makeLabel(l.name,'#d6f2ff');tag.scale.set(2.1,.52,1);tag.position.set(x,11.2,z);g.add(tag);
  }
  // 服务端同步的碰撞障碍：同类合并为 InstancedMesh，drawcall 64 → 1
  if ((obstacles||[]).length) {
    let ogeo, omat = decoMat, oscale;
    if (mapId===2||mapId===7) { ogeo=new T.OctahedronGeometry(1,0); oscale=o=>o.r/100*1.15; if(mapId===7) omat=accMat; }
    else if (mapId===1||mapId===3) { ogeo=new T.CylinderGeometry(.7,1,1,6); oscale=o=>o.r/100; }
    else { ogeo=new T.ConeGeometry(1,1,6); oscale=o=>o.r/100*1.05; }
    g.add(makeInstanced(ogeo, omat, obstacles.map(o => {
      const r = o.r/100, h = r*2.2, sc = oscale(o);
      return { x:X(o.x), y:h/2, z:Z(o.y), sx:sc, sy:h, sz:sc };
    })));
  }
  // 生态装饰（无碰撞）：单 InstancedMesh，drawcall 90 → 1
  {
    const seeded=i=>{const a=Math.abs(Math.sin(i*127.1+mapId*31.7)*43758.5453)%1;
      const b=Math.abs(Math.sin(i*269.5+mapId*11.3)*43758.5453)%1;return [(a-.5)*46,(b-.5)*30];};
    let dgeo, dmat = decoMat, items = [];
    if (mapId===0) dgeo=new T.ConeGeometry(.45,1,7);
    else if (mapId===4) { dgeo=new T.SphereGeometry(1,10,8);
      dmat=new T.MeshBasicMaterial({map:TEX.cloud,transparent:true,opacity:.45,depthWrite:false}); }
    else dgeo=new T.DodecahedronGeometry(1,0);
    for (let i=0;i<90;i++) {
      const [x,z]=seeded(i); if (Math.hypot(x,z)<4.2) continue;
      if (mapId===0) { const h=.9+Math.random()*1.3; items.push({x, y:h/2, z, sx:1, sy:h, sz:1, ry:i}); }
      else if (mapId===4) { const s=.55; items.push({x, y:.6, z, sx:s, sy:s, sz:s, ry:i}); }
      else { const s=.3+Math.random()*.35; items.push({x, y:.4, z, sx:s, sy:s, sz:s, ry:i}); }
    }
    if (items.length) g.add(makeInstanced(dgeo, dmat, items));
  }
  // 远景山脊/云墙：InstancedMesh，drawcall 44 → 1
  {
    const items=[];
    for(let i=0;i<44;i++){
      const a=i/44*Math.PI*2, edge=i%2===0;
      const x=Math.cos(a)*(edge?24:23.5), z=Math.sin(a)*(edge?16:15.5);
      const h=3.2+Math.random()*3.5, w=1.8+Math.random()*1.6;
      items.push({x, y:h/2, z, sx:w, sy:h, sz:w, ry:i});
    }
    g.add(makeInstanced(new T.ConeGeometry(1,1,5), decoMat, items));
  }
  const motes=new T.Points(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(
    Array.from({length:260},()=>[(Math.random()-.5)*48,Math.random()*4.5,(Math.random()-.5)*32]).flat(),3)),
    new T.PointsMaterial({color:pal.accent,size:.075,transparent:true,opacity:.6,blending:T.AdditiveBlending,depthWrite:false}));
  g.add(motes);
  return {group:g,pal,animate(t){rune.rotation.z=t*.04;motes.rotation.y=t*.008;mainL.rotation.y=Math.sin(t*.15)*.04;
      beams.forEach((b,i)=>{b.material.opacity=.16+Math.sin(t*1.6+i)*.06;});},
    dispose(){scene.remove(g);}};
}
const X=x=>(x-2400)/100, Z=y=>(y-1600)/100;

global.G3D={makeHero,makeCreature,makeDragon,makeBox,makeBoxManager,makeWorld,makeLabel,TEX,MAT,MAP_PALETTE};
})(window);
