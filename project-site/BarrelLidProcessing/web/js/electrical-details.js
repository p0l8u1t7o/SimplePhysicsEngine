// 第二段展示五金。沿用既有元件、端子及線槽座標，尺寸為示意。
import * as THREE from 'three';
import { block, cylinder, plate, textTexture } from '@core/geom/shapes.js';
import { MAT, std } from '@core/geom/materials.js';
import { batchStatic } from '@core/geom/surfaces.js';
import { lathe } from './lid.js';

const zinc = std(0x85939c,.46,.62), graphite = std(0x343f49,.52,.32);
const blue = std(0x167fa6,.5,.2), brass = std(0xe4ae54,.33,.68);
const white = {bg:'#fafafa',fg:'#101820',font:'bold 90px Arial'};
function fittings(parent,build) {
  const g = new THREE.Group();
  parent.add(g); build(g); batchStatic(g);
  for (const m of g.children) {
    m.userData.routingHardware = 'fitting';
    m.castShadow = false;
  }
}

export function panelDetails(cab,panel,rc,ups) {
  for (const device of [...panel.devices.values(),rc,ups]) {
    const {id,size:[w,h,d]} = device.userData.electrical;
    const badge = device.children.find(m=>m.geometry?.type==='PlaneGeometry');
    if (!badge) continue;
    const width = Math.min(w*.94,id==='RC1'?146:85), height = Math.min(24,h*.24,width*.53);
    badge.scale.set(width/(w*.82),height/Math.min(15,h*.18),1);
    badge.position.set(0,-h*.33,d+6.2);
    badge.material.map = textTexture([id==='RC1'?'RC1   RC8A':id],{...white,w:Math.ceil(128*width/height)});
    badge.material.toneMapped=false;
  }
  for (const m of cab.children) if (['RC1 shelf','UPS shelf'].includes(m.name)) m.material=zinc;
  rc.children.find(m=>m.userData.electricalBody).material=graphite;
  ups.children.find(m=>m.userData.electricalBody).material=MAT.black;
  const deck=new THREE.Mesh(new THREE.PlaneGeometry(592,490),zinc);
  deck.rotation.x=-Math.PI/2; deck.position.y=-845.2; cab.add(deck);
  const lamp=ups.userData.electricalLed;
  lamp.scale.set(5,1.8,1); lamp.position.z=402;
  for (const m of ups.children) if (m.name==='heat sink fin') m.material=graphite;
  const g=panel.group;
  plate(g,['X1   01 – 10'],156,21,[-25,418,34],0,white);
  plate(g,['X2   11 – 12'],85,21,[125,418,34],0,{...white,font:'bold 65px Arial'});
  const lids=new THREE.Group(); lids.userData.displayMutable=true; g.add(lids);
  const gray=std(0x8797a4,.58,.15);
  g.traverse(m=>{
    if (['duct comb','duct finger','horizontal wire duct base'].includes(m.name)) m.material=gray;
    if (m.name==='horizontal wire duct base') block(lids,[473,19,2],[0,m.position.y,33.5],gray);
  });
  for (const sign of [-1,1]) {
    block(lids,[28,1105,2],[sign*252,0,31.5],gray);
    const tag=plate(g,[sign<0?'AC':'24 V / NET'],sign<0?48:112,21,[sign*252,480,33],0,
      {...white,bg:sign<0?'#ffb75b':'#75e1ed',font:'bold 75px Arial'});
    if (tag) tag.rotation.z=Math.PI/2;
  }
  batchStatic(lids);
  const ghost=gray.clone(); ghost.transparent=true; ghost.opacity=.32; ghost.depthWrite=false;
  return open=>{ for (const m of lids.children) m.material=open?ghost:gray; };
}

export function glandKit(cab,entries) {
  fittings(cab,g=>{
    for (const {x,z,wire:r,hole} of entries) {
      const ring=(a,b,y,h,n,mat)=>{
        const m=new THREE.Mesh(lathe([[a,0],[b,0],[b,h],[a,h],[a,0]],n),mat);
        m.position.set(x,y,z); g.add(m);
      };
      ring(r+1,hole-2,857.4,9,20,graphite);
      ring(r+2,hole+1,866.6,10,6,zinc);
      ring(r+.5,r+5,876.8,9,20,MAT.black);
      ring(r+.25,r+3,893,4,20,blue);
    }
  });
}

export function junctionDetails(jb) {
  const [w,h,d]=jb.userData.electrical.size;
  if (jb.userData.electrical.id==='JB2') {
    fittings(jb.parent,g=>coil(g,new THREE.Vector3(206,315,-395),'x',61,6.6,9,graphite));
  }
  fittings(jb,g=>{
    for (const side of [-1,1]) for (const k of [-1,0,1]) {
      const x=k*w*.28, y=side*h*.32;
      cylinder(g,7,6,[x,y,d+3],zinc,'z',6);
      cylinder(g,5.5,4,[x,y,d+8],side>0?MAT.black:blue,'z',12);
      if (side>0) {
        for (const a of [-2,2]) for (const b of [-2,2]) cylinder(g,.8,2,[x+a,y+b,d+11],brass,'z',6);
      } else cylinder(g,3,1,[x,y,d+10.5],MAT.black,'z',10);
    }
  });
}

function coil(g,origin,axis,length,r,turns,mat) {
  const pts=[];
  for (let i=0;i<=turns*10;i++) {
    const a=i*Math.PI/5, t=length*i/(turns*10);
    const p=new THREE.Vector3(r*Math.cos(a),t,r*Math.sin(a));
    if (axis==='x') p.set(t,p.x,p.z);
    pts.push(p.add(origin));
  }
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),turns*10,1.25,5),mat));
}

export function harnessDetails(root,arm) {
  fittings(root,g=>{
    for (const [x,y,z,axis,r] of [[-380,105,120,'y',9.6],[-385,120,145,'y',9.6]]) {
      coil(g,new THREE.Vector3(x,y,z),axis,48,r,7,graphite);
    }
  });
  fittings(root,g=>{
    // 沿圍籬上緣跨接，在分支上方留出護套開口。
    for (let z=-250;z<1200;z+=470) {
      const tie=new THREE.Mesh(new THREE.TorusGeometry(7.4,1.3,5,12),graphite);
      tie.position.set(-800,1850,z); g.add(tie);
      block(g,[10,25,6],[-800,1831,z],zinc);
    }
  });
  fittings(root,g=>{
    for (let x=-660;x<1350;x+=480) {
      const tie=new THREE.Mesh(new THREE.TorusGeometry(7.4,1.3,5,12),graphite);
      tie.rotation.y=Math.PI/2; tie.position.set(x,1850,1200); g.add(tie);
      block(g,[6,25,10],[x,1831,1200],zinc);
    }
  });
  for (const [x,z,r] of [[1390,530,3],[690,1245,3],[1410,1200,6]]) {
    fittings(root,g=>{
      const sleeve=new THREE.Mesh(lathe([[r+.3,0],[r+4,0],[r+4,27],[r+7,27],[r+7,32],[r+.3,32],[r+.3,0]],16),graphite);
      sleeve.position.set(x,1796,z); g.add(sleeve);
      block(g,[6,32,30],[x-r-10,1810,z],zinc);
      for (const side of [-1,1]) block(g,[22,32,3],[x-1,1810,z+side*16.5],zinc);
    });
  }
  fittings(root,g=>{
    // LC2 從右側圍籬分出，線槽末段補兩個固定環。
    for (const z of [1020,640]) {
      const tie=new THREE.Mesh(new THREE.TorusGeometry(4.3,1.2,5,12),graphite);
      tie.position.set(1390,1850,z); g.add(tie);
      block(g,[42,6,8],[1370,1843,z],zinc);
      block(g,[8,28,8],[1350,1830,z],zinc);
    }
  });
  const {j,L}=arm;
  fittings(j.j2,g=>{
    for(const y of [246,367]) {
      block(g,[26,12,60],[0,y,107],graphite);
      block(g,[28,12,4],[0,y,155],zinc);
      for(const x of [-11,11]) block(g,[4,12,16],[x,y,145],zinc);
    }
    coil(g,new THREE.Vector3(0,265,145),'y',78,10,11,zinc);
  });
  fittings(j.j3,g=>{
    block(g,[12,26,71],[245,L.foreOffset,92.5],graphite);
    coil(g,new THREE.Vector3(260,L.foreOffset,135),'x',72,9,10,zinc);
  });
  fittings(arm.tool,g=>{
    // 由左到右為 GigE、類比、動力，接點沿快換盤外緣排列。
    for (const [i,mat] of [blue,brass,graphite].entries()) {
      const x=(i-1)*14;
      block(g,[13,10,15],[x,49,9],mat);
      cylinder(g,4,3,[x,55.5,8],zinc,'y',10);
      cylinder(g,2.5,1,[x,57.5,8],MAT.black,'y',10);
    }
  });
}

export function floorCover(lid,corner) {
  const {width,depth}=lid.geometry.parameters;
  const c=document.createElement('canvas'); c.width=128;c.height=64;
  const ctx=c.getContext('2d'); ctx.fillStyle='#252c33'; ctx.fillRect(0,0,128,64);
  ctx.fillStyle='#f3bb30';
  for(let i=-64;i<128;i+=64) {
    ctx.beginPath();ctx.moveTo(i,0);ctx.lineTo(i+31,0);ctx.lineTo(i+95,64);ctx.lineTo(i+64,64);ctx.fill();
  }
  const map=new THREE.CanvasTexture(c);map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=THREE.RepeatWrapping;map.repeat.x=width/110;
  const stripe=new THREE.Mesh(new THREE.PlaneGeometry(width-(corner?56:3),depth*.42),new THREE.MeshBasicMaterial({map}));
  stripe.rotation.x=-Math.PI/2;stripe.position.set(corner?26:0,2.4,0);lid.add(stripe);
  if(corner) block(lid,[98,3,99],[-width/2+1,4.8,0],zinc);
}
