// Local traffic meshes and wheel hardware adapted from Morax Hub's
// Slipstream and Grizzly. See assets/traffic/CREDITS.txt for attribution.
import * as T from 'three'
import {bend,outer,mainWidth,avenues,streets,rand} from './atlas.js'

const P=Math.PI,limit=144
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const smooth=t=>t*t*(3-2*t)
const paints=[0x141921,0x31506c,0x4c535a,0xe4e2dd,0x941e19,0xbabdc0,0xd9d7cf,0x28302e,0x817162,0xf7f6ed]
const fleet=[
  {w:1.73,l:4.59,r:.314,track:[.774,.732],z:[-1.441,1.229]},
  {w:1.69,l:4.32,r:.319,track:[.68,.68],z:[-1.484,1.209]},
  {w:1.77,l:4.57,r:.347,track:[.742,.742],z:[-1.478,1.226]}
]

// One indexed body per silhouette. panel encodes PBR/lighting roles rather than
// incurring a separate draw for every window, spoke, brake disc and lamp.
class Shell {
  constructor(){this.p=[];this.n=[];this.r=[];this.uv=[];this.idx=[];}
  vertex(x,y,z,role,nx,ny,nz,u=0,v=0){
    this.p.push(x,y,z);this.n.push(nx,ny,nz);this.uv.push(u,v);this.r.push(role);
  }
  quad(a,b,c,d,role){
    const i=this.r.length;
    const u=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    const v=new T.Vector3(d[0]-a[0],d[1]-a[1],d[2]-a[2]);
    u.cross(v).normalize();
    for(const t of [a,b,c,d])this.vertex(...t,role,u.x,u.y,u.z);
    this.idx.push(i,i+1,i+2,i,i+2,i+3);
  }
  box(x,y,z,w,h,l,role){
    const a=x-w*.5,b=x+w*.5,c=y-h*.5,d=y+h*.5,e=z-l*.5,f=z+l*.5;
    this.quad([a,c,f],[b,c,f],[b,d,f],[a,d,f],role);
    this.quad([b,c,e],[a,c,e],[a,d,e],[b,d,e],role);
    this.quad([a,d,f],[b,d,f],[b,d,e],[a,d,e],role);
    this.quad([b,c,f],[a,c,f],[a,c,e],[b,c,e],role);
    this.quad([b,c,f],[b,c,e],[b,d,e],[b,d,f],role);
    this.quad([a,c,e],[a,c,f],[a,d,f],[a,d,e],role);
  }
  geometry(){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(this.p,3));
    g.setAttribute('normal',new T.Float32BufferAttribute(this.n,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    g.setAttribute('panel',new T.Float32BufferAttribute(this.r,1));
    g.setIndex(this.idx);
    return g;
  }
  read(data){
    const view=new DataView(data),n=view.getUint32(0,true);
    for(let i=0;i<n;i++){
      const o=i*14+4;
      this.vertex(view.getInt16(o,true)*.0001,view.getInt16(o+2,true)*.0001,view.getInt16(o+4,true)*.0001,
        view.getUint8(o+9),view.getInt8(o+6)/127,view.getInt8(o+7)/127,view.getInt8(o+8)/127,
        view.getInt16(o+10,true)*.0001,view.getInt16(o+12,true)*.0001);
    }
    this.idx.push(...new Uint16Array(data,n*14+4));
    return this;
  }
}
function importedBody(data,type,far){
  const s=new Shell().read(data)
  const z=[2.186,2.16,2.164][type],y=[.67,.76,.63][type]
  const x=type===2?-.42:0
  s.box(x,y,z,.325,.16,.016,14)
  if(!far){
    // Short charcoal numerals under the district code on a white plate.
    for(let i=-3;i<=3;i++){
      for(let j=0;j<2;j++)s.box(x+i*.04,y+(j?.046:-.019),z+.011,.018,j?.013:.046,.004,3)
    }
  }
  s.box(0,.31,-[2.281,2.16,2.166][type],.321,.156,.018,14)
  if(type===0){
    s.box(0,1.007,1.743,.326,.018,.027,13)
    for(const side of [-1,1]){
      s.box(side*.539,.611,2.162,.125,.028,.015,side<0?7:8)
      s.box(side*.631,.673,2.134,.115,.027,.022,13)
    }
  }
  return s.geometry()
}
// At long range the tyre, body, glasshouse and lamps of each model reduce
// to a single 36-triangle shell, with the same paint and lamp channels.
function silhouette(type){
  const s=new Shell(),spec=fleet[type],w=spec.w*.5,l=spec.l*.5
  const top=[1.39,1.75,1.67][type],belt=[.88,1,1.02][type]
  const ring=(height,width,front,back)=>[[-width,height,back],[width,height,back],[width,height,front],[-width,height,front]]
  const skirt=ring(.026,w*.94,-l*.85,l*.85),base=ring(.245,w*.93,-l,l)
  const hood=ring(belt,w,-l+.12,l-.12)
  const glass=ring(belt+.004,w*.965,-l+(type?.68:1.15),l-(type?.19:.92))
  const roof=ring(top,w*.78,glass[2][2]+.67,glass[0][2]-.33)
  const band=(a,b,k)=>{for(let i=0;i<4;i++)s.quad(a[i],a[(i+1)%4],b[(i+1)%4],b[i],k)}
  band(skirt,base,3);band(base,hood,1);s.quad(...hood,1)
  band(glass,roof,2);s.quad(...roof,1)
  for(const side of [-1,1])for(const face of [-1,1]){
    const x=w*side*.726,y=belt-.19,z=(l-.054)*face
    s.quad([x-.164,y-.07,z],[x+.164,y-.07,z],[x+.164,y+.07,z],[x-.164,y+.07,z],face<0?5:6)
  }
  return s.geometry()
}
// One local unit radius, +X is the outboard side. Disc sits behind the spokes.
function wheelGeometry(far){
  const s=new Shell(),segments=far?10:24;
  const ring=(x0,r0,x1,r1,role,n=segments)=>{
    const xy=(x,r,j)=>[x,r*Math.cos(j*P*2/n),r*Math.sin(j*P*2/n)];
    for(let i=0;i<n;i++)s.quad(xy(x0,r0,i),xy(x1,r1,i),xy(x1,r1,i+1),xy(x0,r0,i+1),role);
  };
  ring(-.33,.965,.252,1,3);
  ring(.252,1,.33,.901,3);
  ring(.33,.901,.33,.698,3);
  ring(.33,.698,.317,.631,4);
  ring(.317,.631,.174,.631,3);
  ring(.16,.632,.16,.01,9);
  ring(.317,.185,.317,.001,4,far?8:16);
  const spokes=far?5:10;
  for(let i=0;i<spokes;i++){
    const a=i*2*P/spokes, v=(r,b)=>[.309,r*Math.cos(a+b),r*Math.sin(a+b)];
    s.quad(v(.14,-.261),v(.673,-.102),v(.673,.041),v(.14,.249),4);
  }
  return s.geometry();
}
function surface(){
  const material=new T.MeshStandardMaterial({
    roughness:.33,metalness:.32,side:T.DoubleSide,envMapIntensity:.91
  });
  material.customProgramCacheKey=()=>'meridian:traffic';
  material.onBeforeCompile=shader=>{

    shader.vertexShader=`
      attribute float panel;
      attribute vec4 pigment;
      attribute vec4 lighting;
      varying vec3 vBase;
      varying vec3 vFlux;
      varying vec2 vFinish;
      varying float vPaintMap;
      varying float vCoverage;
      `+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        // Surface roughness and metalness are independent for every painted part.
        int k=int(panel+0.5);
        vCoverage=pigment.w;
        vBase=pigment.rgb;
        vFinish=vec2(.245,.44);
        vPaintMap=k==12?1.:0.;
        vFlux=vec3(0.);
        if(k==2){vBase=vec3(.013,.023,.031);vFinish=vec2(.126,.48);}
        if(k==3){vBase=vec3(.010,.011,.013);vFinish=vec2(.66,0.);}
        if(k==4){vBase=vec3(.53,.525,.51);vFinish=vec2(.265,.79);}
        if(k==5){vBase=vec3(.45,.5,.54);vFlux=vec3(1.88,2.04,2.29)*min(lighting.x,1.);vFinish=vec2(.118,.42);}
        if(k==6||k==11||k==13){
          vBase=vec3(.205,.003,.006);vFinish=vec2(.16,.34);
          float dim=k==13?0.:k==11?.21:.53;
          vFlux=vec3(1.,.009,.003)*(dim*lighting.x+(k==11?.12:3.6)*lighting.y);
        }
        if(k==7||k==8){
          vBase=vec3(.193,.061,.004);
          vFlux=vec3(2.9,.723,.018)*(k==7?max(-lighting.z,0.):max(lighting.z,0.));
        }
        if(k==9){
          vBase=vec3(.054,.048,.045);vFinish=vec2(.46,.54);
          vFlux=vec3(2.8,lighting.w*1.06,.033)*smoothstep(.22,1.,lighting.w);
        }
        if(k==12){vBase=vec3(1.);vFinish=vec2(.388,.17);}
        if(k==14){vBase=vec3(.764,.738,.66);vFinish=vec2(.385,.115);}
        if(k==15){vBase=vec3(.002,.049,.217);vFinish=vec2(.41,.14);}
        // Contact occlusion along rocker panels and undersides.
        if(k!=9)vBase*=mix(.58,1.,smoothstep(.12,.65,position.y));
      `);
    shader.fragmentShader=`

      varying vec3 vBase;
      varying vec3 vFlux;
      varying vec2 vFinish;
      varying float vPaintMap;
      varying float vCoverage;
      `+shader.fragmentShader
        .replace('#include <clipping_planes_fragment>',`
          #include <clipping_planes_fragment>
          if(vCoverage<1.){
            float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
            if((noise<abs(vCoverage))!=(vCoverage>0.))discard;
          }
        `)
        .replace('#include <color_fragment>',`
          #include <color_fragment>
          diffuseColor.rgb = mix(vec3(1.),diffuseColor.rgb,vPaintMap)*vBase;
        `)
        .replace('#include <metalnessmap_fragment>',`
          #include <metalnessmap_fragment>
          metalnessFactor = vFinish.y;
          roughnessFactor = vFinish.x;
          totalEmissiveRadiance += vFlux;
        `)
  }
  return material
}
function batch(scene,geometry,material,max,name){
  const mesh=new T.InstancedMesh(geometry,material,max);
  mesh.name=name;
  const pigment=new T.InstancedBufferAttribute(new Float32Array(4*max),4);
  const lighting=new T.InstancedBufferAttribute(new Float32Array(4*max),4);
  geometry.setAttribute('pigment',pigment);
  geometry.setAttribute('lighting',lighting);
  for(const attr of [mesh.instanceMatrix,pigment,lighting])attr.setUsage(T.DynamicDrawUsage);
  mesh.frustumCulled=false;
  mesh.count=0;
  mesh.receiveShadow=true;
  mesh.castShadow=name.endsWith("near");
  scene.add(mesh);
  return {mesh, begin(){mesh.count=0},add(matrix,c,lights,coverage=1){
    const i=mesh.count++;
    mesh.setMatrixAt(i,matrix);
    pigment.setXYZW(i,c.paint.r,c.paint.g,c.paint.b,coverage);
    lighting.setXYZW(i,lights,c.brake,c.blink,c.heat);
  },finish(){


    mesh.visible=!!mesh.count;
    if(mesh.count>0)mesh.instanceMatrix.needsUpdate=pigment.needsUpdate=lighting.needsUpdate=true;
  }};
}
function contactShadow(scene){
  const geometry=new T.PlaneGeometry(1,1);geometry.rotateX(-P*.5);
  const n=64,bytes=new Uint8Array(n*n*4);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=(x+.5)*2/n-1,v=(y+.5)*2/n-1;
    const dist=(Math.abs(u)**4+Math.abs(v)**4)**.25;
    const i=(y*n+x)*4;
    bytes[i]=bytes[i+1]=bytes[i+2]=255;
    bytes[i+3]=Math.round(221*smooth(clamp((1-dist)/.474,0,1)));
  }
  const map=new T.DataTexture(bytes,n,n,T.RGBAFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  const mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial({
    map,color:0x100f13,transparent:true,opacity:.9,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2
  }),limit);
  mesh.name='Traffic / contact';
  mesh.count=0;
  mesh.frustumCulled=false;
  scene.add(mesh);return mesh;
}
// A shared cookie drawn in one instanced pass for both axles. No per-car point
// lights or shadow atlas updates. Intensity is connected to brake pressure.
function spillLight(scene){
  const geometry=new T.PlaneGeometry(1,1);geometry.rotateX(-P*.5);
  const n=96,data=new Uint8Array(n*n*4);
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    const t=i/(n-1),x=Math.abs(j*2/(n-1)-1),o=(i*n+j)*4;
    const spot=(x-.364-.12*t)/(.17+.46*t);
    const alpha=Math.exp(-spot*spot*1.35)*smooth(clamp(t/.163,0,1))*
      smooth(1-t)*smooth(clamp((1-x)/.17,0,1));
    data[o]=data[o+1]=data[o+2]=255;data[o+3]=Math.round(255*alpha);
  }
  const map=new T.DataTexture(data,n,n,T.RGBAFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  const mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial({
    map,transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1
  }),limit*2);
  mesh.name='Traffic / lights';
  mesh.frustumCulled=false;mesh.count=0
  mesh.setColorAt(0,new T.Color())
  scene.add(mesh)
  return mesh
}


// A closed loop is represented by arc length. The offset to the driver's
// left is computed before rounding each corner. No camera-relative spawning.
function loop(left,right,top,bottom,lane,reverse){
  const sign=reverse?-1:1
  const x1=z=>left(z)-sign*lane(z),x2=z=>right(z)+sign*Math.min(2,lane(z))
  const z1=top-2.1*sign,z2=bottom+2.1*sign
  const radius=reverse?5.7:9.2
  const pts=[],turns=[]
  function add(x,z){pts.push({x,z})}
  function corner(x,z,sx,sz){
    const horizontalFirst=sx*sz===-1
    const along=(sx===1?x1:x2)(z+sz*radius)
    const ax=horizontalFirst?x+sx*radius:along,az=horizontalFirst?z:z+sz*radius
    const bx=horizontalFirst?along:x+sx*radius,bz=horizontalFirst?z+sz*radius:z
    for(let i=0;i<=12;i++){
      const t=i/12,e=1-t
      if(i===6)turns.push(pts.length)
      add(ax*e*e+2*t*e*x+t*t*bx,az*e*e+2*t*e*z+t*t*bz)
    }
  }
  const n=Math.ceil((z2-z1-2*radius)/4)
  // Top left: arrive from +Z, leave towards +X.
  corner(x1(z1),z1,1,1)
  corner(x2(z1),z1,-1,1)
  for(let i=1;i<n;i++){
    const z=z1+radius+i*(z2-z1-2*radius)/n
    add(x2(z),z)
  }
  corner(x2(z2),z2,-1,-1)
  corner(x1(z2),z2,1,-1)
  for(let i=1;i<n;i++){
    const z=z2-radius-i*(z2-z1-2*radius)/n
    add(x1(z),z)
  }
  if(reverse){for(let k=0;k<turns.length;k++)turns[k]=pts.length-1-turns[k];pts.reverse()}
  pts.push({...pts[0]})
  let length=0
  pts[0].s=0
  for(let i=1;i<pts.length;i++){
    length+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].z-pts[i-1].z)
    pts[i].s=length
  }
  const marks=turns.map(i=>pts[i].s)
  function sample(s,out){
    if(s<0)s+=length
    if(s>=length)s-=length
    let lo=0,hi=pts.length-1
    while(lo+1<hi){
      const m=(lo+hi)>>1
      if(pts[m].s<=s)lo=m;else hi=m
    }
    const a=pts[lo],b=pts[hi],t=(s-a.s)/(b.s-a.s)
    out.x=a.x+t*(b.x-a.x);out.z=a.z+t*(b.z-a.z)
  }
  const fore={},aft={}
  function pose(c){
    sample(c.s,c)
    sample(c.s+1.23,fore);sample(c.s-1.23,aft)
    c.yaw=Math.atan2(aft.x-fore.x,aft.z-fore.z)
    c.sin=Math.sin(c.yaw);c.cos=Math.cos(c.yaw)
    c.steer=clamp(Math.sin(Math.atan2(c.x-fore.x,c.z-fore.z)-c.yaw)*3.8,-.48,.48)
    c.turn=Infinity
    for(const s of marks){
      const d=s-c.s
      c.turn=Math.min(c.turn,d< -6?d+length:d)
    }
  }
  return {length,pose,reverse}
}

function commuterFleet(world){
  const rng=rand(872314),parked=[],active=[]
  function auto(type,color){
    return {type,paint:new T.Color(color),blink:0,brake:0,heat:0,roll:0,steer:0}
  }
  function park(x,z,yaw,type,color,lot=false){
    const c=Math.cos(yaw),s=Math.sin(yaw)
    for(const k of [-1.32,0,1.32]){
      if(world.blocked(x+s*k,z+c*k,.99)||overlaps(parked,x+s*k,z+c*k,.99))return
    }
    // A parked vehicle can be shoved away. Its collider must travel with the body.
    parked.push({...auto(type,color),x,z,yaw,sin:s,cos:c,lot,parked:true})
  }
  park(16,1107,P/2+.015,0,0x101218,true)
  park(45.445,1109.63,P-.025,1,0xdcdedb,true)
  park(48.655,1109.63,-.044,2,0x535c60,true)
  const choose=()=>rng()<.51?0:rng()<.62?1:2
  const paint=()=>paints[Math.floor(rng()*paints.length)]
  for(const x of avenues){
    if(!x)continue
    for(const z of streets.slice(0,-1)){
      if(rng()>.49)continue
      const side=rng()<.5?-1:1
      const streetX=x+side*4.08
      const start=z+23+56*rng()
      park(streetX,start,side<0?0:P,choose(),paint())
      if(rng()<.32)park(streetX,start+6.65,side<0?0:P,choose(),paint())
    }
  }
  for(const z of [-976,-592]){
    for(const x of avenues.slice(0,-1)){
      const side=rng()<.5?-1:1
      park(x+30+rng()*60,z+side*7.46,side<0?-P*.5:P*.5,choose(),paint())
    }
  }
  function line(path,count,speed){
    const list=[]
    for(let j=0;j<count;j++){
      const c=auto(choose(),paint())
      c.path=path;c.id=active.length
      c.s=(j+.11+.75*rng())*path.length/count
      c.speed=c.cruise=speed*(.91+.15*rng())
      path.pose(c)
      list.push(c);active.push(c)
    }
    for(let j=0;j<count;j++)list[j].next=list[(j+1)%count]
  }
  for(const reverse of [false,true]){
    line(loop(bend,z=>outer(z,1),-1360,1520,z=>2.14+.16*(mainWidth(z)-5.35),reverse),19,17.8)
    for(const side of [-1,1]){
      const left=side<0?-360:120,right=side<0?-120:360
      line(loop(()=>left,()=>right,-1232,-464,()=>1.96,reverse),10,10.3)
    }
  }
  const all=[...parked,...active],loose=new Set(),target={}
  const offsets=[-1.55,0,1.55]
  function overlaps(list,x,z,r,skip=null){
    for(const c of list){
      if(c===skip)continue
      const dx=x-c.x,dz=z-c.z
      if(Math.abs(dx)>3+r||Math.abs(dz)>3+r)continue
      const spec=fleet[c.type]
      const a=Math.max(0,Math.abs(c.cos*dx-c.sin*dz)-spec.w*.5)
      const b=Math.max(0,Math.abs(c.sin*dx+c.cos*dz)-spec.l*.5)
      if(a*a+b*b<=r*r)return true
    }
    return false
  }
  function blocked(x,z,r=.35){return overlaps(all,x,z,r)}
  function move(c,dx,dz,dyaw,player){
    const yaw=c.yaw+dyaw,s=Math.sin(yaw),t=Math.cos(yaw),spec=fleet[c.type]
    const r=spec.w*.5,length=spec.l*.5-r
    for(let i=-1;i<=1;i++){
      const x=c.x+dx+i*length*s,z=c.z+dz+i*length*t
      if(world.blocked(x,z,r)||overlaps(all,x,z,r,c))return false
    }
    if(player&&Math.abs(c.x-player.x)<7&&Math.abs(c.z-player.z)<7){
      for(const k of offsets){
        const x=player.x+k*Math.sin(player.yaw)-c.x-dx,z=player.z+k*Math.cos(player.yaw)-c.z-dz
        const a=Math.max(0,Math.abs(t*x-s*z)-r)
        const b=Math.max(0,Math.abs(s*x+t*z)-spec.l*.5)
        if(a*a+b*b<=1.028**2)return false
      }
    }
    c.x+=dx;c.z+=dz;c.yaw=yaw;c.sin=s;c.cos=t
    c.roll=(c.roll+(s*dx+t*dz)/spec.r)%(2*P)
    return true
  }
  function impact(x,z,yaw,vx,vz){
    const s=Math.sin(yaw),t=Math.cos(yaw)
    let result=null
    for(const c of all){
      if(Math.abs(c.x-x)>6||Math.abs(c.z-z)>6)continue
      const spec=fleet[c.type],w=spec.w*.5,l=spec.l*.5
      let depth=0,nx=0,nz=0
      // Use exactly the three bumper circles from the controller. Project
      // the deepest contact onto the nearest face of the oriented NPC box.
      for(const k of offsets){
        const dx=x+s*k-c.x,dz=z+t*k-c.z
        const u=dx*c.cos-dz*c.sin,v=dx*c.sin+dz*c.cos
        let a=clamp(u,-w,w)-u,b=clamp(v,-l,l)-v
        const d=Math.hypot(a,b)
        if(d>1.028||1.04-d<=depth)continue
        depth=1.04-d
        if(d>.00001){a/=d;b/=d}
        else if(w-Math.abs(u)<l-Math.abs(v)){a=u<0?1:-1;depth+=w-Math.abs(u)}
        else {b=v<0?1:-1;depth+=l-Math.abs(v)}
        nx=a*c.cos+b*c.sin;nz=b*c.cos-a*c.sin
      }
      if(!depth)continue
      if(!c.kick){
        const speed=c.speed||0
        c.kick={vx:-speed*c.sin,vz:-speed*c.cos,spin:0,lean:0,hop:0,age:1,delay:0}
        loose.add(c)
      }
      const k=c.kick,speed=Math.max(0,(vx-k.vx)*nx+(vz-k.vz)*nz)
      const impulse=k.age<.16?0:Math.min(37,speed*.89)
      const cross=(c.x-x)*nz-(c.z-z)*nx
      const side=Math.abs(cross)<.09?((c.id||0)%2?1:-1):Math.sign(cross)
      if(impulse>.05){
        // Off-centre contacts introduce angular momentum. Even a direct
        // hit loses traction and deflects slightly rather than rail-locking.
        const slip=side*clamp(impulse*.35-.3,0,9)
        k.vx+=nx*impulse+nz*slip;k.vz+=nz*impulse-nx*slip
        const limit=Math.max(1,Math.hypot(k.vx,k.vz)/32)
        k.vx/=limit;k.vz/=limit
        k.spin=clamp(impulse*(cross*.064+side*.049),-3.12,3.12)
        k.hop=Math.min(.34,impulse*.014)
        k.lean=side*Math.min(.18,impulse*.008)
        k.age=0
      }
      k.delay=1.1;c.speed=0;c.brake=1;c.blink=0;c.steer=0
      if(!move(c,nx*depth,nz*depth,0)){
        // Slide along obstructions rather than shoving a vehicle into a wall.
        const slide=side*Math.min(.35,depth)
        if(!move(c,nz*slide,-nx*slide,0))move(c,-nz*slide,nx*slide,0)
      }
      if(!result||impulse>result.impulse)result={nx,nz,speed,impulse}
    }
    return result
  }
  function slide(c,dt,player){
    const k=c.kick
    k.age+=dt;k.delay-=dt
    if(k.delay>0){
      const dx=k.vx*dt,dz=k.vz*dt,dyaw=k.spin*dt
      if(!move(c,dx,dz,dyaw,player)){
        if(!move(c,dx,0,0,player))k.vx*=-.19
        if(!move(c,0,dz,0,player))k.vz*=-.19
        k.spin*=-.23
      }
      const friction=Math.exp(-2.53*dt)
      k.vx*=friction;k.vz*=friction;k.spin*=friction
      return
    }
    if(c.parked){c.kick=null;c.brake=0;return}
    // Aim at a point slightly ahead of the old lane position. Advance the
    // route clock smoothly, then hand back only at an exact pose match.
    const old=c.s
    target.s=(old+3.4*dt)%c.path.length
    c.path.pose(target)
    const dx=target.x-c.x,dz=target.z-c.z,da=target.yaw-c.yaw
    const yaw=Math.atan2(Math.sin(da),Math.cos(da))
    const f=Math.min(1,6.6*dt/Math.max(.0001,Math.hypot(dx,dz)))
    if(!move(c,dx*f,dz*f,clamp(yaw,-1.5*dt,1.5*dt),player))return
    c.s=target.s
    if(f===1&&Math.abs(yaw)<=1.5*dt){
      c.speed=3.4;c.kick=null;loose.delete(c);c.path.pose(c)
    }
  }
  function step(dt,pos,player){
    // When driving, the active position is the vehicle centre, not a second pedestrian.
    const people=player&&pos&&pos.x===player.x&&pos.z===player.z?[player]:[player,pos]
    const sx=Math.sin(player?.yaw||0),sz=Math.cos(player?.yaw||0)
    for(const c of loose){
      for(let remaining=dt;c.kick&&remaining>0;remaining-=.016)slide(c,Math.min(.016,remaining),player)
    }
    for(const c of active){
      if(c.kick)continue
      const city=Math.abs(c.x)<515&&c.z< -310
      const next=c.next,headway=(next.s-c.s+c.path.length)%c.path.length
      const speedLimit=city?10.35:c.cruise
      const turning=Math.sqrt(30+Math.max(0,c.turn-9)*7.9)
      let wanted=Math.min(speedLimit,turning,Math.sqrt(next.speed**2+Math.max(0,headway-7)*7.5))
      if(headway<7)wanted=0
      // The speed filter alone cannot stop an oncoming car in one tick.
      // Bound this tick's travel by the free space, including a stopped queue.
      let clearance=Math.max(0,headway-5.5)
      for(const obstacle of loose){
        const dx=obstacle.x-c.x,dz=obstacle.z-c.z
        if(Math.abs(dx)>41||Math.abs(dz)>41)continue
        const ahead=-c.sin*dx-c.cos*dz
        if(ahead<=0||Math.abs(c.cos*dx-c.sin*dz)>2.1+1.4*Math.abs(c.cos*obstacle.sin-c.sin*obstacle.cos))continue
        clearance=Math.min(clearance,Math.max(0,ahead-5.48))
        wanted=Math.min(wanted,Math.sqrt(clearance*12))
      }
      for(const p of people){
        if(!p)continue
        const dx=p.x-c.x,dz=p.z-c.z
        if(Math.abs(dx)>49||Math.abs(dz)>49)continue
        const ahead=-c.sin*dx-c.cos*dz,lateral=Math.abs(c.cos*dx-c.sin*dz)
        const width=p===player?2.09+1.55*Math.abs(c.cos*sx-c.sin*sz):1.39
        if(ahead<=0||lateral>width)continue
        const free=Math.max(0,ahead-(p===player?6.4:4.65))
        clearance=Math.min(clearance,free)
        wanted=Math.min(wanted,Math.sqrt(free*11.3))
      }
      const filtered=c.speed+clamp(wanted-c.speed,-9*dt,2.68*dt)
      const nextSpeed=dt>0?Math.min(filtered,clearance/dt):filtered
      const decel=wanted<c.speed-.8||nextSpeed<filtered
      const delta=nextSpeed*dt
      c.brake+=(+(decel||nextSpeed<.1)-c.brake)*(1-Math.exp(-dt*11))
      c.blink=c.turn<24&&(c.s*.04+time)% .77<.35?(c.path.reverse?-1:1):0
      c.speed=nextSpeed
      c.s=(c.s+delta)%c.path.length
      c.roll=(c.roll-delta/fleet[c.type].r)%(2*P)
      c.path.pose(c)
    }
    time+=dt
  }
  let time=0
  return {step,blocked,impact,all}
}


async function loadBody(name,type,far=false){
  const response=await fetch(new URL('../assets/traffic/'+name+'.bin',import.meta.url))
  if(!response.ok)throw new Error('Could not load traffic: '+name)
  return importedBody(await response.arrayBuffer(),type,far)
}

export async function createTraffic(scene,world){
  const data=await Promise.all([loadBody('altezza',0),loadBody('altezza-far',0,true),loadBody('mpv',1),loadBody('suv',2)])
  const fleetState=commuterFleet(world)
  const material=surface(),batches=[]
  function add(g,count,name){
    const b=batch(scene,g,material,count,'Traffic / '+name)
    batches.push(b);return b
  }
  const bodies=data.map((g,i)=>add(g,limit,['Altezza near','Altezza mid','MPV near','SUV near'][i]))
  const horizon=fleet.map((_,i)=>add(silhouette(i),limit,'outline '+i))
  const rims=[add(wheelGeometry(false),limit*4,'Rims near'),add(wheelGeometry(true),limit*4,'Rims mid')]
  const shadow=contactShadow(scene),lights=spillLight(scene)
  const m=new T.Matrix4(),local=new T.Matrix4(),rotation=new T.Matrix4(),root=new T.Matrix4(),tint=new T.Color()
  function update(dt,pos,car,night=0){
    fleetState.step(dt,pos,car)
    for(const b of batches)b.begin()
    shadow.count=lights.count=0
    for(const v of fleetState.all){
      const dist2=(v.x-pos.x)**2+(v.z-pos.z)**2
      if(dist2>=744**2)continue
      const distance=Math.sqrt(dist2)
      const near=1-smooth(clamp((distance-41)/12,0,1))
      const body=1-smooth(clamp((distance-155)/45,0,1))
      const spec=fleet[v.type]
      const y=(v.kick&&world.floor?world.floor(v.x,v.z):world.height(v.x,v.z))+(v.lot?-.001:.002)
      root.makeRotationY(v.yaw).setPosition(v.x,y,v.z)
      const light=v.parked?0:night
      if(body>0){
        const radius=Math.sqrt(body)
        local.makeScale(spec.w*1.44*radius,1,spec.l*1.24*radius).setPosition(0,.012,0)
        shadow.setMatrixAt(shadow.count++,m.multiplyMatrices(root,local))
      }
      if(light>.025&&distance<114){
        const strength=light*(1-smooth(clamp((distance-78)/36,0,1)))
        local.makeScale(4.21,1,9.2).setPosition(0,.014,-spec.l*.5-4.5)
        lights.setMatrixAt(lights.count,m.multiplyMatrices(root,local))
        lights.setColorAt(lights.count++,tint.setRGB(.084*strength,.087*strength,.091*strength))
      }
      if(v.kick){
        const {age,lean,hop}=v.kick
        const bank=lean*Math.sin(age*10.8)*Math.exp(-4.1*age)
        const rise=hop*Math.sin(Math.min(1,age/.39)*P)
        root.multiply(rotation.makeRotationZ(bank))
        root.elements[13]+=rise+Math.abs(bank)*spec.w*.5
      }
      if(body<1){
        const coverage=body>0?-body:1-smooth(clamp((distance-520)/224,0,1))
        horizon[v.type].add(root,v,light,coverage)
      }
      if(body<=0)continue
      const mid=near>0?-near:body
      if(v.type)bodies[v.type+1].add(root,v,light,body)
      else {
        if(near>0)bodies[0].add(root,v,light,near)
        if(near<1)bodies[1].add(root,v,light,mid)
      }
      for(let axle=0;axle<2;axle++)for(const side of [-1,1]){
        local.makeRotationY((side<0?P:0)+(axle?0:v.steer))
        local.multiply(rotation.makeRotationX(side*v.roll)).scale(tintScale.setScalar(spec.r))
        local.setPosition(side*spec.track[axle],spec.r,spec.z[axle])
        m.multiplyMatrices(root,local)
        if(near>0)rims[0].add(m,v,light,near)
        if(near<1)rims[1].add(m,v,light,mid)
      }
    }
    for(const b of batches)b.finish()
    for(const m of [shadow,lights]){
      m.visible=m.count>0
      if(!m.visible)continue
      m.instanceMatrix.needsUpdate=true
      if(m.instanceColor)m.instanceColor.needsUpdate=true
    }
  }
  const tintScale=new T.Vector3()
  return {update,blocked:fleetState.blocked,impact:fleetState.impact}
}

