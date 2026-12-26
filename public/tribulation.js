import * as THREE from './vendor/three.module.js';
window.THREE = window.THREE || THREE;
// 修仙五域 · 渡劫特效模块（原创程序化 VFX：光柱笼罩 + 天火陨落 + 分叉天雷，全部锚定角色实时坐标）
(function(global){
const T=global.THREE;

function beamTexture(){
  const c=document.createElement('canvas');c.width=64;c.height=256;
  const x=c.getContext('2d');
  const g=x.createLinearGradient(0,0,0,256);
  g.addColorStop(0,'rgba(255,255,255,0)');g.addColorStop(.15,'rgba(255,255,255,.35)');
  g.addColorStop(.6,'rgba(255,255,255,.85)');g.addColorStop(1,'rgba(255,255,255,1)');
  x.fillStyle=g;x.fillRect(0,0,64,256);
  const h=x.createLinearGradient(0,0,64,0);
  h.addColorStop(0,'rgba(0,0,0,0)');h.addColorStop(.5,'rgba(0,0,0,0)');
  x.globalCompositeOperation='destination-in';x.fillStyle=h;x.fillRect(0,0,64,256);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;return t;
}
const BEAM_TEX=beamTexture();

function boltGeometry(sx,sz,tx,ty,tz,spread){
  const pts=[];
  const n=11;
  for(let i=0;i<=n;i++){
    const k=i/n;
    const jitter=(1-Math.abs(k-.55)*1.4)*spread;
    pts.push(new T.Vector3(
      sx+(tx-sx)*k+(Math.random()-.5)*jitter,
      14-(14-ty)*k,
      sz+(tz-sz)*k+(Math.random()-.5)*jitter
    ));
  }
  return new T.CatmullRomCurve3(pts);
}
function disposeObj(obj){
  obj.traverse(o=>{
    if(o.geometry)o.geometry.dispose();
    if(o.material){if(Array.isArray(o.material))o.material.forEach(m=>m.dispose());else o.material.dispose();}
  });
}

// opts: {ok:boolean, bolts:number, onFlash:(color,strength)=>void, onHit:()=>void, onEnd:()=>void}
function play(scene,getTarget,opts){
  opts=opts||{};
  const ok=opts.ok!==false;
  const bolts=Math.max(3,Math.min(9,opts.bolts||5));
  const good=ok?0xf0d38a:0x7fd8ff, bad=0xff6b78;
  const mainColor=ok?0xf6d98a:0xff8b94;
  const group=new T.Group();scene.add(group);
  const t0=performance.now();
  const duration=bolts*360+1100;
  let fired=0,fireT=0,ended=false;
  const flames=[],rings=[],sparks=[];

  // 1) 笼罩光柱（外柔光 + 内核心 + 地面法阵）
  const outer=new T.Mesh(new T.CylinderGeometry(1.3,1.5,18,32,1,true),
    new T.MeshBasicMaterial({map:BEAM_TEX,color:mainColor,transparent:true,opacity:0,
      side:T.DoubleSide,blending:T.AdditiveBlending,depthWrite:false}));
  outer.position.y=9;group.add(outer);
  const core=new T.Mesh(new T.CylinderGeometry(.52,.68,18,24,1,true),
    new T.MeshBasicMaterial({map:BEAM_TEX,color:0xffffff,transparent:true,opacity:0,
      side:T.DoubleSide,blending:T.AdditiveBlending,depthWrite:false}));
  core.position.y=9;group.add(core);
  const rune=new T.Mesh(new T.PlaneGeometry(3.6,3.6),
    new T.MeshBasicMaterial({map:(global.G3D&&global.G3D.TEX.rune)||null,color:mainColor,
      transparent:true,opacity:0,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}));
  rune.rotation.x=-Math.PI/2;rune.position.y=.05;group.add(rune);
  const baseRing=new T.Mesh(new T.RingGeometry(.7,.86,48),
    new T.MeshBasicMaterial({color:mainColor,transparent:true,opacity:0,side:T.DoubleSide,
      blending:T.AdditiveBlending,depthWrite:false}));
  baseRing.rotation.x=-Math.PI/2;baseRing.position.y=.06;group.add(baseRing);
  const flashLight=new T.PointLight(mainColor,0,9);flashLight.position.y=3;group.add(flashLight);

  function spawnBolt(x,z){
    const curve=boltGeometry(x+(Math.random()-.5)*1.6,z+(Math.random()-.5)*1.6,x,1.25,z,.9);
    const color=ok?0xdff6ff:0xffb0a8;
    const outerTube=new T.Mesh(new T.TubeGeometry(curve,32,.11,6,false),
      new T.MeshBasicMaterial({color:mainColor,transparent:true,opacity:.55,
        blending:T.AdditiveBlending,depthWrite:false}));
    const innerTube=new T.Mesh(new T.TubeGeometry(curve,32,.038,6,false),
      new T.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:1,
        blending:T.AdditiveBlending,depthWrite:false}));
    group.add(outerTube,innerTube);    sparks.push({o:outerTube,life:1,decay:1.8});
    sparks.push({o:innerTube,life:1,decay:2.1});
    // 分叉支雷
    for(let i=0;i<2;i++){
      const p=curve.getPoint(.35+Math.random()*.35);
      const sub=boltGeometry(p.x,p.z,p.x+(Math.random()-.5)*2.2,p.y-1.2-Math.random()*1.5,p.z+(Math.random()-.5)*2.2,.45);
      const br=new T.Mesh(new T.TubeGeometry(sub,14,.022,5,false),
        new T.MeshBasicMaterial({color,transparent:true,opacity:.8,blending:T.AdditiveBlending,depthWrite:false}));
      group.add(br);sparks.push({o:br,life:1,decay:4.5});
    }
    // 落点电弧环
    const ring=new T.Mesh(new T.RingGeometry(.25,.42,32),
      new T.MeshBasicMaterial({color:mainColor,transparent:true,opacity:.95,side:T.DoubleSide,
        blending:T.AdditiveBlending,depthWrite:false}));
    ring.rotation.x=-Math.PI/2;ring.position.set(x,.09,z);group.add(ring);
    rings.push({o:ring,life:1,max:2.6});
    flashLight.color.setHex(mainColor);flashLight.intensity=10;flashLight.position.set(x,3,z);
    if(opts.onFlash)opts.onFlash(mainColor,ok?.42:.55);
    if(opts.onHit)opts.onHit();
  }
  function spawnFire(x,z){
    const a=Math.random()*Math.PI*2,d=.35+Math.random()*1.05;
    const tx=x+Math.cos(a)*d,tz=z+Math.sin(a)*d;
    const ball=new T.Mesh(new T.SphereGeometry(.14+Math.random()*.1,10,8),
      new T.MeshBasicMaterial({color:ok?0xffcf7a:0xff8b6a,transparent:true,opacity:1,
        blending:T.AdditiveBlending,depthWrite:false}));
    const trail=new T.Mesh(new T.CylinderGeometry(.02,.12,1.6,8,1,true),
      new T.MeshBasicMaterial({color:ok?0xffb35c:0xff6b5c,transparent:true,opacity:.55,
        blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}));
    trail.position.y=.8;ball.add(trail);
    group.add(ball);
    flames.push({o:ball,tx,tz,ty:.12,from:6+Math.random()*3,t:0,dur:.42+Math.random()*.18});
  }

  let raf=0;
  function frame(){
    raf=requestAnimationFrame(frame);
    const now=performance.now(),el=now-t0;
    const target=getTarget();
    const px=target?target.x:0,pz=target?target.z:0;
    // 光柱跟随角色
    outer.position.x=core.position.x=rune.position.x=baseRing.position.x=px;
    outer.position.z=core.position.z=rune.position.z=baseRing.position.z=pz;
    const fade=el<250?el/250:Math.max(0,1-(el-(duration-600))/600);
    outer.material.opacity=.55*fade*(.85+Math.sin(el*.018)*.15);
    core.material.opacity=.4*fade;
    rune.material.opacity=.75*fade;rune.rotation.z=el*.0012;
    baseRing.material.opacity=.9*fade;
    const rs=.7+Math.min(1,el/600)*.6;baseRing.scale.setScalar(rs);
    rune.scale.setScalar(.6+Math.min(1,el/500)*.65);
    // 逐道天雷，间隔 360ms；每道伴随天火
    if(fired<bolts&&el>320+fired*360){
      spawnBolt(px,pz);
      for(let i=0;i<3;i++)spawnFire(px,pz);
      fired++;fireT=el;
    }
    // 天火连续降落
    if(el>150&&el<duration-500&&Math.random()<.28)spawnFire(px,pz);
    // 火焰抛物更新
    for(let i=flames.length-1;i>=0;i--){
      const f=flames[i];f.t+=16;
      const k=Math.min(1,f.t/f.dur);
      if(k>=1){
        const ring=new T.Mesh(new T.RingGeometry(.12,.3,24),
          new T.MeshBasicMaterial({color:ok?0xffd28a:0xff8b6a,transparent:true,opacity:.9,
            side:T.DoubleSide,blending:T.AdditiveBlending,depthWrite:false}));
        ring.rotation.x=-Math.PI/2;ring.position.set(f.tx,.08,f.tz);group.add(ring);
        rings.push({o:ring,life:1,max:1.6});
        group.remove(f.o);disposeObj(f.o);flames.splice(i,1);continue;
      }
      const ox=px+(f.tx-px)*0;
      f.o.position.set(ox+(f.tx-ox)*k, f.from*(1-k*k)+f.ty, pz+(f.tz-pz)*k);
      f.o.scale.setScalar(1-k*.3);
    }
    // 冲击环扩散
    for(let i=rings.length-1;i>=0;i--){
      const r=rings[i];r.life-=16/(r.max*260);
      if(r.life<=0){group.remove(r.o);disposeObj(r.o);rings.splice(i,1);continue;}
      r.o.scale.setScalar(1+(1-r.life)*2.8);r.o.material.opacity=r.life*.9;
    }
    // 闪电残影衰减
    for(let i=sparks.length-1;i>=0;i--){
      const s=sparks[i];s.life-=16/1000*s.decay;
      if(s.life<=0){group.remove(s.o);disposeObj(s.o);sparks.splice(i,1);continue;}
      s.o.material.opacity=s.life;
    }
    flashLight.intensity*=0.86;
    // 结束清理
    if(el>duration&&!ended){
      ended=true;cancelAnimationFrame(raf);
      scene.remove(group);disposeObj(group);
      if(opts.onEnd)opts.onEnd();
    }
  }
  frame();
  return {stop(){if(!ended){ended=true;cancelAnimationFrame(raf);scene.remove(group);disposeObj(group);}}};
}

global.G3DTribulation={play};
})(window);
