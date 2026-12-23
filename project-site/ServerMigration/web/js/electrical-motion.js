// 第二段線材細節：只讀機構座標；不改排程、物理烘焙或原有物件軌跡。
import * as THREE from 'three';
import { cable, CABLE } from '@core/electrical/cable-routing.js';
import { cylinder } from '@core/geom/shapes.js';
import { MAT } from '@core/geom/materials.js';
import { SERVER, trayLift } from './layout.js';

export function createBeamTakeup(robot) {
  const parent=robot.slide,beam=parent.getObjectByName('support beam stage 3');
  const root=new THREE.Group();root.name='CH5 / retractile signal cable';root.userData.routingHardware='route';parent.add(root);
  const count=240,radial=6,r=1.1,turns=10,length=600;
  const positions=new Float32Array((count+1)*radial*3),indices=[];
  for(let i=0;i<count;i++)for(let j=0;j<radial;j++){const a=i*radial+j,b=i*radial+(j+1)%radial;indices.push(a,a+radial,b,b,a+radial,b+radial);}
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));geometry.setIndex(indices);
  const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:CABLE.signal,roughness:.65}));
  mesh.name='CH5 cable jacket';mesh.userData.routingHardware='jacket';mesh.userData.deforming=true;root.add(mesh);
  const y=-SERVER.H2U/2+trayLift()-13.55,z=-64;
  const update=()=>{
    const span=22+beam.position.x,coilR=Math.sqrt(length*length-span*span)/(turns*2*Math.PI),points=[];
    for(let i=0;i<=count;i++) {
      const u=i/count,a=u*turns*2*Math.PI,p=[180+u*span,y+9.5-coilR+coilR*Math.cos(a),z+coilR*Math.sin(a)];points.push(p);
      for(let j=0;j<radial;j++){const b=j/radial*2*Math.PI,k=(i*radial+j)*3;positions[k]=p[0]+.2*Math.cos(b);positions[k+1]=p[1]+r*Math.sin(b)*Math.cos(a);positions[k+2]=p[2]+r*Math.sin(b)*Math.sin(a);}
    }
    geometry.attributes.position.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingBox();geometry.computeBoundingSphere();
    root.userData.cable={radius:r,points,length,type:'retractile',stroke:400};
  };
  root.userData.description='AI413 收線示意：等弧長 600 mm、行程 400 mm；耐彎曲線型、最小彎曲半徑與重量待選型，非定案尺寸';
  // 收線與線尾直接接續，不在貼近伺服器底面的接續點加凸起金屬頭。
  cable(beam,'CH5 → AI413',[[202,y+9.5,-64],[202,y,-75],[217,y,-75],[217,y,-72]],{radius:1.1,color:CABLE.signal,clips:0,ends:false});
  const connector=cylinder(beam,2.2,4,[217,y,-74],MAT.alu,'z',12);connector.name='AI413 rear connector';connector.userData.routingHardware='gland';
  update();return {root,update};
}

// 原物理線束結果不變；顯示端在 CH3 上方以導線夾向 −X 引開。
export function guideWristHarness(view,robot) {
  const attr=view.mesh.geometry.attributes.position,radial=8,local=new THREE.Vector3(),delta=new THREE.Vector3();
  robot.G.updateWorldMatrix(true,false);
  const inv=robot.G.matrixWorld.clone().invert(),rot=new THREE.Matrix3().setFromMatrix4(robot.G.matrixWorld);
  for(let i=0;i<attr.count;i+=radial) {
    local.set(0,0,0);for(let j=0;j<radial;j++)local.add(new THREE.Vector3().fromBufferAttribute(attr,i+j));local.multiplyScalar(1/radial).applyMatrix4(inv);
    // 接頭頂面以上保持原狀；僅把接近 +Z 拖鏈的低垂段導至本體後方。
    const wz=THREE.MathUtils.smoothstep(local.z,185,245)*(1-THREE.MathUtils.smoothstep(local.z,335,385));
    const wy=THREE.MathUtils.smoothstep(local.y,65,100)*(1-THREE.MathUtils.smoothstep(local.y,230,285));
    const shift=Math.min(0,-520-local.x)*wz*wy;delta.set(shift,0,0).applyMatrix3(rot);
    for(let j=0;j<radial;j++)attr.setXYZ(i+j,attr.getX(i+j)+delta.x,attr.getY(i+j)+delta.y,attr.getZ(i+j)+delta.z);
  }
  attr.needsUpdate=true;view.mesh.geometry.computeVertexNormals();view.mesh.geometry.computeBoundingBox();view.mesh.geometry.computeBoundingSphere();
}
