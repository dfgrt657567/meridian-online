import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

const V=(...args)=>new T.Vector3(...args)
const {clamp}=T.MathUtils
function at(parent,o,x=0,y=0,z=0){
  o.position.set(x,y,z);parent.add(o)
  return o
}
function mesh(p,g,m,...args){return at(p,new T.Mesh(g,m),...args)}
function paint(color,roughness=.36,metalness=.24,properties={}){
  return new T.MeshStandardMaterial({color,roughness,metalness,...properties})
}
function canvas(w,h){
  const c=document.createElement('canvas')
  c.width=w;c.height=h
  const map=new T.CanvasTexture(c)
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
  return [map,c.getContext('2d')]
}

// Tiny irregularities in the metallic base. Use the original panel UVs and
// filter to a flat normal at distance so the pigment never sparkles in motion.
function metallicGrain(){
  const size=128,pixels=new Uint8Array(size*size*4)
  let seed=9237149
  for(let i=0;i<pixels.length;i+=4){
    seed=Math.imul(seed,1664525)+1013904223|0
    pixels[i]=seed>>>24;pixels[i+1]=seed>>>16&255
    pixels[i+2]=pixels[i+3]=255
  }
  const map=new T.DataTexture(pixels,size,size)
  map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(23,23)
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true;map.anisotropy=4;map.needsUpdate=true
  return map
}

// A broad, coloured reflection in the metallic base and a sharper neutral one
// in the lacquer. Preserve direct highlights but avoid counting the global HDR
// sky a second time where the road probe already contains the surroundings.
function surface(material,kind,probe){
  const layer={
    paint:`
      vec3 baseRay=inverseTransformDirection(reflect(-eyeDir,normal),viewMatrix);
      vec3 broad=textureLod(roadEnv,baseRay,max(mip,log2(side/27.))).rgb;
      broad/=1.+.28*dot(broad,vec3(.213,.715,.072));
      float skyward=smoothstep(-.21,.37,opticalRay.y);
      float ground=.49+.51*smoothstep(.005,.43,panelHeight);
      vec3 pigment=totalDiffuse+reflectedLight.directSpecular+
        reflectedLight.indirectSpecular*mix(.32,.51,skyward);
      pigment*=vec3(.9,.96,.97)*mix(.82,1.05,skyward);
      pigment+=broad*vec3(.023,.111,.222)*mix(.77,1.12,skyward);
      float fresnel=.042+.76*pow(grazing,4.65);
      outgoingLight=ground*(mix(pigment,sky,fresnel)+clearcoatSpecularDirect);
    `,
    glass:`
      float tint=.143+.735*pow(grazing,3.42);
      outgoingLight=mix(outgoingLight*.24,sky*vec3(.84,.948,.97),tint);
      diffuseColor.a=mix(.59,.976,tint);
    `,
    optics:'outgoingLight=mix(outgoingLight,sky,.14+.22*pow(grazing,3.));',
    trim:'outgoingLight=mix(outgoingLight*.68,sky,.024+.115*pow(grazing,4.));',
    metal:'outgoingLight=mix(outgoingLight*.71,sky,.076+.35*pow(grazing,3.1));',
    mirror:'outgoingLight=mix(outgoingLight,sky,.97);'
  }[kind]
  const radius=kind==='paint'?.72:kind==='trim'?1.73:.58
  material.customProgramCacheKey=()=> 'Meridian.'+kind
  material.onBeforeCompile=shader=>{
    shader.uniforms.roadEnv=probe.map
    shader.uniforms.roadOn=probe.active
    let ray='inverseTransformDirection(reflect(-eyeDir,normal),viewMatrix)'
    if(kind==='paint'){
      ray='inverseTransformDirection(reflect(-eyeDir,normalize(mix(geometryClearcoatNormal,normal,.105))),viewMatrix)'
      shader.vertexShader='varying float panelHeight;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        panelHeight=position.z;
      `)
      shader.fragmentShader='varying float panelHeight;\n'+shader.fragmentShader
    }
    if(kind==='mirror'){
      ray='normalize(opticalAxis)'
      shader.vertexShader='varying vec3 opticalAxis;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float wing=abs(position.x)>.5?sign(position.x):0.;
        vec2 p=position.xz-(wing==0.?vec2(-.006,1.032):vec2(wing*.967,.848));
        vec2 direction=p*vec2(4.20,4.5)+vec2(wing*.33,wing==0.?-.049:-.121);
        opticalAxis=mat3(modelMatrix)*vec3(direction.x,-1.,direction.y);
      `)
      shader.fragmentShader='varying vec3 opticalAxis;\n'+shader.fragmentShader
    }
    shader.fragmentShader='uniform samplerCube roadEnv;\nuniform float roadOn;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      if(roadOn>.5){
        vec3 eyeDir=normalize(vViewPosition);
        float grazing=1.-clamp(dot(eyeDir,normal),0.,1.);
        vec3 opticalRay=${ray};
        float side=float(textureSize(roadEnv,0).x);
        vec3 dx=dFdx(opticalRay),dy=dFdy(opticalRay);
        vec3 mag=abs(opticalRay);
        float width=.49*side/max(max(mag.x,mag.y),mag.z);
        float footprint=max(dot(dx,dx),dot(dy,dy))*width*width;
        float radius=side*${radius.toFixed(3)}/256.;
        float mip=.5*log2(max(1.,radius*radius+min(footprint,150.)));
        vec3 sky=textureLod(roadEnv,opticalRay,mip).rgb;
        sky/=1.+dot(sky,vec3(.213,.715,.072))*${kind==='trim'||kind==='metal'?'.53':kind==='mirror'?'.09':'.22'};
        ${layer}
      }
      #include <opaque_fragment>
    `)
  }
  return material
}

function roundel(a,x,y,r){
  const disk=(radius,color)=>{
    a.beginPath();a.arc(x,y,radius,0,Math.PI*2);a.fillStyle=color;a.fill()
  }
  disk(r,'#a9bac9');disk(r*.96,'#101214');disk(r*.663,'white')
  for(let j=0;j<4;j+=2){
    a.fillStyle='#1f94d5'
    a.beginPath();a.moveTo(x,y);a.arc(x,y,r*.633,(j+1)*Math.PI/2,(j+2)*Math.PI/2);a.fill()
  }
  a.textAlign='center';a.font='bold '+(r*.234)+'px Arial';a.fillStyle='white'
  for(let j=0;j<3;j++){
    a.save();a.translate(x,y);a.rotate((j-1)*.58);a.fillText('BMW'[j],0,-r*.71);a.restore()
  }
}
function speedPanel(){
  const [map,a]=canvas(768,256)
  map.generateMipmaps=false;map.minFilter=T.LinearFilter
  const bottom=a.createLinearGradient(0,0,0,256)
  bottom.addColorStop(0,'#020306');bottom.addColorStop(.75,'#101823');bottom.addColorStop(1,'#070a10')
  function dial(x,y,speed,rpm){
    const first=Math.PI*.72,last=Math.PI*2.28
    function arc(r,c1,c2,w,color){
      a.beginPath();a.arc(x,y,r,c1,c2);a.strokeStyle=color;a.lineWidth=w;a.stroke()
    }
    arc(106,first,last,3,'#445065')
    arc(95,first,last,14,'#212d3d')
    arc(95,first,first+(last-first)*Math.min(1,speed),14,rpm?'#fb1834':'#459ce1')
    if(rpm)arc(105,first+(last-first)*.806,last,7,'#d10023')
    for(let n=0;n<=40;n++){
      let angle=first+(last-first)*n/40
      const x1=Math.cos(angle),y1=Math.sin(angle)
      a.beginPath();a.moveTo(x+110*x1,y+110*y1);a.lineTo(x+(n%5?106:100)*x1,y+(n%5?106:100)*y1)
      a.lineWidth=n%5?1:3;a.strokeStyle='#d5dee8';a.stroke()
      if(!(n%5)){
        a.font='600 14px Arial';a.fillStyle='#e3edff'
        a.fillText(n*(rpm?.2:8),x+77*x1,y+77*y1+5)
      }
    }
    a.font='600 14px Arial';a.fillStyle='#9cabbf'
    a.fillText(rpm?'1/min × 1000':'km/h',x,y+35)
  }
  let last='',next=0
  function refresh(state){
    const kph=Math.round(Math.abs(state.speed||0)*3.6)
    const gear=state.gear<0||state.reverse?'R':!state.engine?'P':state.gear||1
    const rpm=Math.min(8,(state.rpm||900)/1000)
    const id=kph+':'+gear+':'+state.lights+':'+Math.round(rpm*20)
    if(last===id||state.time<next&&next-state.time<.1)return
    last=id;next=state.time+.045
    a.fillStyle=bottom;a.fillRect(0,0,768,256);a.textAlign='center'
    dial(150,129,kph/320,false);dial(618,129,rpm/8,true)
    a.fillStyle='white';a.font='600 55px Arial'
    a.fillText(kph,150,145);a.fillText(gear,618,145)
    a.font='bold italic 32px Arial';a.fillText('M8',406,78)
    for(const [i,c] of ['#71d5f4','#194aaa','#f21638'].entries()){
      const x=341+i*12
      a.fillStyle=c;a.beginPath();a.moveTo(x,77);a.lineTo(x+11,55);a.lineTo(x+21,55);a.lineTo(x+10,77);a.fill()
    }
    a.strokeStyle='#5d8bcb';a.lineWidth=3
    for(const s of [-1,1]){
      a.beginPath();a.moveTo(384+s*21,126);a.lineTo(384+s*81,210);a.stroke()
    }
    a.font='600 17px Arial';a.fillStyle='#e4eaf3';a.fillText('SPORT',384,226)
    if(state.lights){a.fillStyle='#33f6bc';a.font='bold 16px Arial';a.fillText('◖≡',329,126)}
    map.needsUpdate=true
  }
  refresh({speed:0,time:0})
  return {refresh,map}
}

// Keep the downloaded GLB intact. These views share the original vertex
// buffers, splitting only the draw ranges that move with each steering axis.
function section(source,start=0,end=source.geometry.index.count/3){
  const g=source.geometry
  const clip=new T.BufferGeometry()
  for(const [key,attr] of Object.entries(g.attributes))clip.setAttribute(key,attr)
  clip.setIndex(new T.BufferAttribute(g.index.array.subarray(start*3,end*3),1))
  const o=new T.Mesh(clip,source.material)
  o.rotation.x=-Math.PI/2
  o.name=source.name+'.rig'
  o.receiveShadow=true
  return o
}
function pivotAt(group,pos,x,z){
  const upright=at(group,new T.Group(),pos.x,pos.y,pos.z)
  const axis=at(upright,new T.Group())
  axis.rotation.set(x,0,z)
  const spin=at(axis,new T.Group())
  const cancel=at(spin,new T.Group())
  cancel.quaternion.copy(axis.quaternion).invert()
  const parts=at(cancel,new T.Group(),-pos.x,-pos.y,-pos.z)
  return {upright,spin,parts}
}
// The source has over 700k triangles in the four rims alone. Switch draw
// indices at distance while keeping full geometry when inspecting on foot.
// The far pass borrows vertices, normals and UVs from the original surface.
function alloyLOD(source,center){
  const near=section(source),far=section(source)
  const {position:p,uv}=source.geometry.attributes
  const cells=new Map(),remap=new Uint32Array(p.count)
  for(let i=0;i<p.count;i++){
    const key=Math.round(p.getX(i)*171)*1048576+Math.round(p.getY(i)*171)*1024+Math.round(p.getZ(i)*171)
    let j=cells.get(key)
    if(j===undefined)cells.set(key,j=i)
    else if(Math.abs(uv.getX(i)-uv.getX(j))>.08||Math.abs(uv.getY(i)-uv.getY(j))>.08)j=i
    remap[i]=j
  }
  const index=source.geometry.index.array
  const draw=new Uint32Array(index.length)
  let count=0
  for(let i=0;i<index.length;i+=3){
    const a=remap[index[i]],b=remap[index[i+1]],c=remap[index[i+2]]
    if(a===b||b===c||a===c)continue
    draw[count++]=a;draw[count++]=b;draw[count++]=c
  }
  far.geometry.setIndex(new T.BufferAttribute(draw.slice(0,count),1))
  const lod=new T.LOD()
  // Measure from the hub, not the model origin orbiting with each rotation.
  lod.position.copy(center)
  near.position.copy(center).negate();far.position.copy(near.position)
  lod.addLevel(near,0);lod.addLevel(far,2.3,.13)
  return lod
}
function wheels(mount,get){
  const rigs=[]
  // Factory negative camber is already in the vertices. Spin around the
  // tilted bearing rather than the car's X axis to keep the rims running true.
  for(let k=0;k<4;k++){
    const side=k<2?1:-1,rear=k%2
    const center=V(side*(rear?.905917:.891328),rear?.294425:.29366,rear?1.33484:-1.486594)
    const wheel=pivotAt(mount,center,0,side*Math.PI/60)
    wheel.upright.name=(rear?'Rear':'Front')+(side===1?'R':'L')
    for(const id of [46,56,57]){
      const o=get(id),n=o.geometry.index.count/12
      wheel.parts.add(section(o,k*n,(k+1)*n))
    }
    for(let j=0;j<2;j++){
      const rim=get(48+k*2+j)
      wheel.parts.add(alloyLOD(rim,center))
      rim.visible=false
    }
    const caliper=mesh(wheel.upright,new T.BoxGeometry(.056,.158,.076),paint(0xac2117,.34,.34),
       .039*side,.007,rear?-.143:.143)
    caliper.rotation.x=rear?.12:-.12
    rigs.push({...wheel,rear,side})
  }
  for(const i of [46,56,57])get(i).visible=false
  return (dt,s)=>{
    const bend=Math.tan(clamp(s.steer||0,-.64,.64))/2.82143
    for(const {upright,spin,side,rear} of rigs){
      upright.visible=!s.inside
      const widthFactor=1+side*.897*bend
      const yaw=rear?0:Math.atan2(2.82143*bend,widthFactor)
      upright.rotation.y=yaw
      spin.rotation.x=(spin.rotation.x-dt*(s.speed||0)*widthFactor/(.33*Math.cos(yaw)))%(Math.PI*2)
    }
  }
}

function rearPlate(mount){
  const [map,a]=canvas(640,312)
  function drawPlate(text){
    const label=String(text||'TANU').trim().toUpperCase().slice(0,8)||'TANU'
    a.fillStyle='#e2e5e2';a.fillRect(0,0,640,312)
    a.strokeStyle='#9eacab';a.lineWidth=5;a.strokeRect(8,8,624,296)
    a.fillStyle='#173029';a.textAlign='center'
    a.font='600 55px "Yu Gothic",Arial';a.fillText('品川 ３０１',320,73)
    a.font='bold 139px Arial';a.fillText(label,323,240,551)
    for(const x of [138,502])for(const y of [28,278]){
      a.beginPath();a.fillStyle='#4a5052';a.arc(x,y,9,0,Math.PI*2);a.fill()
      a.fillStyle='#938e80';a.fillRect(x-5,y-1,10,2)
    }
    map.needsUpdate=true
  }
  drawPlate('TANU')
  const plate=mesh(mount,new T.PlaneGeometry(.3,.145),paint(0xffffff,.29,.11,{map,emissiveMap:map,emissive:0x1f252a}),0,.477,2.3187)
  plate.rotation.x=-.244;plate.receiveShadow=true
  return {material:plate.material,setText:drawPlate}
}

function cockpit(mount,get,probe){
  const rig=pivotAt(mount,V(-.395,.739,-.256),-.333,0)
  const trim=(id,start,end)=>{
    const o=get(id)
    rig.parts.add(section(o,start,end))
    o.geometry.setDrawRange(0,start*3)
    if(end)mount.add(section(o,end))
  }
  trim(36,41531)
  trim(2,500)
  trim(26,14347,14887)
  const {map,refresh}=speedPanel()
  const basic=texture=>new T.MeshBasicMaterial({map:texture,toneMapped:false})
  const dash=mesh(mount,new T.PlaneGeometry(.308,.106),basic(map),-.395,.759,-.525)
  dash.rotation.x=-.303
  const [nav,a]=canvas(768,256)
  a.fillStyle='#05070a';a.fillRect(0,0,768,256)
  roundel(a,384,125,63)
  const screen=mesh(mount,new T.PlaneGeometry(.299,.096),basic(nav),.007,.789,-.437)
  screen.rotation.set(-.24,-.133,0,'YXZ')
  // Each original mirror surface gets an optical axis into the rearward
  // sector of the probe; the frames and all other trim keep their UV maps.
  const mirror=surface(paint(0xa4afb2,.082,.97),'mirror',probe)
  for(const [id,cuts] of [[26,[5790,5814]],[27,[1976,2006,3392,3422]]]){
    const o=get(id),g=o.geometry
    o.material=[o.material,mirror]
    let start=0
    cuts.push(g.index.count/3)
    cuts.forEach((end,i)=>{
      g.addGroup(start*3,(end-start)*3,i%2)
      start=end
    })
  }
  return state=>{
    rig.spin.rotation.z=(state.steer||0)*13.3
    if(state.inside)refresh(state)
  }
}
function contact(mount){
  const w=128,h=256,b=new Uint8Array(w*h*4),span=4.9,depth=7.8
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const side=Math.abs((x+.5)/w-.5)*span,z=(.5-(y+.5)/h)*depth
    const patch=Math.exp(-((side-.907)**2)*35)*(Math.exp(-21*(z+1.49)**2)+Math.exp(-21*(z-1.335)**2))
    const core=Math.exp(-((side/1.066)**8)-(z/2.506)**12)
    const soft=Math.exp(-((side/1.49)**4)-(z/2.96)**6)
    b.set([0,0,0,Math.min(251,core*205+soft*51+patch*201)],(y*w+x)*4)
  }
  const map=new T.DataTexture(b,w,h);map.magFilter=T.LinearFilter;map.minFilter=T.LinearFilter;map.needsUpdate=true
  const shadow=mesh(mount,new T.PlaneGeometry(span,depth),new T.MeshBasicMaterial({map,depthWrite:false,transparent:true,polygonOffset:true,polygonOffsetFactor:-1}),0,.012,0)
  shadow.rotation.x=-Math.PI/2;shadow.renderOrder=-2
}

// The ground mirror excludes the car to avoid recursive reflection. Add the
// two pools on the pavement in one pass per axle, keeping the real spot for
// buildings and vehicles. The long profiles are generated only at load time.
function lampPool(mount,front){
  const n=192,data=new Uint8Array(n*n*4)
  const width=front?17:4.6,length=front?35:3.5
  const fade=x=>T.MathUtils.smoothstep(x,0,1)
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const d=(front?y+.5:n-y-.5)*length/n
    const side=Math.abs((x+.5)/n-.5)*width
    let alpha
    if(front){
      const spread=.49+.20*d,axis=.65+.038*d
      const cone=Math.exp(-(((side-axis)/spread)**2))+Math.exp(-(((side+axis)/spread)**2))
      const hot=Math.exp(-(((side-axis)/(.31+.095*d))**2))
      alpha=(.57*cone+.29*hot)*fade(d/3)*fade((length-d)/21)*fade((8.5-side)/2)
    }else{
      const a=side-.647
      const wash=Math.exp(-((a/.66)**2)-((d-1.06)/1.32)**2)
      const streak=Math.exp(-((a/(.124+.042*d))**2)-((d-1.27)/1.1)**2)
      alpha=(.45*wash+.55*streak)*fade(d/.69)*fade((length-d)/1.17)
    }
    data.set([255,255,255,Math.round(255*clamp(alpha,0,1))],4*(y*n+x))
  }
  const map=new T.DataTexture(data,n,n)
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearFilter;map.needsUpdate=true
  const m=new T.MeshBasicMaterial({map,color:front?0xc6dcff:0xff2719,transparent:true,
    toneMapped:false,depthWrite:false,blending:T.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-1})
  const patch=mesh(mount,new T.PlaneGeometry(width,length),m,0,-.021,(front?-1:1)*(length*.5+2))
  patch.rotation.x=-Math.PI/2;patch.renderOrder=-1
  return m
}

function lamps(mount,get,probe){
  const plateRig=rearPlate(mount),plate=plateRig.material,frontPool=lampPool(mount,true),tailPool=lampPool(mount,false)
  const white=get(16).material,tail=get(15).material
  const optic=get(13),clear=optic.material
  const smoked=surface(paint(0x58030b,.126,.14,{transparent:true,opacity:.32,emissive:0xff0704,
    depthWrite:false,side:T.DoubleSide,forceSinglePass:true}),'optics',probe)
  optic.material=[clear,smoked]
  for(const [lo,hi,index] of [[0,358,0],[358,1654,1],[1654,2370,0],[2370,3420,1]])
    optic.geometry.addGroup(lo*3,(hi-lo)*3,index)
  const reverse=new T.MeshStandardMaterial({color:0x262428,roughness:.26,emissive:0xe0edff})
  const [flareMap,a]=canvas(64,64)
  const flare=a.createRadialGradient(32,32,0,32,32,32)
  flare.addColorStop(0,'#fff');flare.addColorStop(.22,'#ffffff55');flare.addColorStop(1,'#ffffff00')
  a.fillStyle=flare;a.fillRect(0,0,64,64)
  const hot=new T.SpriteMaterial({map:flareMap,color:0xbfdfff,blending:T.AdditiveBlending,toneMapped:false,depthWrite:false})
  const red=hot.clone();red.color.setHex(0xff1605)
  // Retain a sharp LED core after the smoked lens pass, following the exact
  // emitter contours. Depth testing still masks the far side of the vehicle.
  const core=section(get(15))
  core.material=new T.MeshBasicMaterial({color:0xff341d,transparent:true,blending:T.AdditiveBlending,
    depthWrite:false,side:T.DoubleSide,forceSinglePass:true,toneMapped:false})
  core.renderOrder=5;mount.add(core)
  for(const side of [-1,1]){
    mesh(mount,new T.BoxGeometry(.077,.011,.015),reverse,side*.417,.659,2.31).rotation.y=side*.31
    const bulb=at(mount,new T.Sprite(hot),side*.614,.516,-2.234)
    bulb.scale.set(.58,.315,1);bulb.renderOrder=5
    for(const [x,y,z] of [[.49,.69,2.308],[.707,.684,2.208]]){
      const glow=at(mount,new T.Sprite(red),side*x,y,z)
      glow.scale.set(.49,.225,1);glow.renderOrder=6
    }
  }
  const beam=at(mount,new T.SpotLight(0xe2efff,0,58,.475,.67,1.42),0,.549,-2.32)
  beam.target=at(mount,new T.Object3D(),0,-.58,-20)
  const [glowMap,ga]=canvas(128,128)
  const grad=ga.createRadialGradient(64,64,8,64,64,62)
  grad.addColorStop(0,'rgba(255,255,255,0.85)');grad.addColorStop(0.5,'rgba(255,255,255,0.38)');grad.addColorStop(1,'rgba(255,255,255,0)')
  ga.fillStyle=grad;ga.fillRect(0,0,128,128)
  const neonMat=new T.MeshBasicMaterial({map:glowMap,color:0x00e5ff,transparent:true,opacity:.55,toneMapped:false,depthWrite:false,blending:T.AdditiveBlending,polygonOffset:true,polygonOffsetFactor:-1})
  const neonMesh=mesh(mount,new T.PlaneGeometry(2.65,5.3),neonMat,0,-.019,0)
  neonMesh.rotation.x=-Math.PI/2;neonMesh.renderOrder=-1;neonMesh.visible=false
  const neonLight=at(mount,new T.PointLight(0x00e5ff,0,7.5,1.6),0,.12,0)
  let neonActive=false
  function setNeon(hex){
    if(!hex){neonActive=false;neonMesh.visible=false;neonLight.intensity=0;return}
    neonActive=true;neonMat.color.set(hex);neonLight.color.set(hex);neonMesh.visible=true;neonLight.intensity=2.4
  }
  function update(state){
    const night=state.night||0
    const lit=state.lights?1:0,stop=state.braking?1:0
    white.emissive.setHex(0xd9eeff);white.emissiveIntensity=lit?4.45:1.36
    reverse.emissiveIntensity=state.reverse?3.4:0
    plate.emissiveIntensity=1+lit*night*6
    tail.emissive.setRGB(1.9,.02,.009);tail.emissiveIntensity=.065+lit*.89+stop*3.08
    smoked.emissiveIntensity=lit*.074+stop*.245
    core.material.opacity=lit*.65+stop*.35
    core.visible=lit+stop>0
    hot.opacity=lit*(.39+.48*night)
    red.opacity=lit*(.21+.27*night)+.49*stop
    frontPool.opacity=lit*(.045+.205*night)
    tailPool.opacity=(.18+.82*night)*(.315*lit+.49*stop)
    hot.visible=hot.opacity>.01;red.visible=red.opacity>.01
    frontPool.visible=!!lit;tailPool.visible=tailPool.opacity>.01
    beam.intensity=lit*(51+Math.pow(night,1.59)*385)
    beam.visible=true
    if(neonActive){neonMat.opacity=.35+.35*night;neonLight.intensity=1.6+1.8*night}
  }
  return {update,setPlate:plateRig.setText,setNeon}
}

function configure(model,probe){
  const mats=new Map()
  const lacquer=surface(new T.MeshPhysicalMaterial({
    color:0x235988,metalness:.64,roughness:.236,clearcoat:1,clearcoatRoughness:.095,ior:1.49,
    normalMap:metallicGrain(),normalScale:new T.Vector2(.021,.021)
  }),'paint',probe)
  model.traverse(o=>{
    // The OBJ converter also emitted loose modelling edges inside the dash.
    if(o.isLineSegments)o.visible=false
    if(!o.isMesh)return
    const source=o.material
    const id=+o.name.split('_')[1]
    o.receiveShadow=true
    o.castShadow=(id>=39&&id<=44)||id===57||id===5||id===18||id===24
    if(mats.has(source)){o.material=mats.get(source);return}
    const k=source.name.replace('BMW_M8RewardRecycled_2020','').replace('_Material','')
    let m=source
    if(m.map)m.map.anisotropy=4
    if(m.normalMap)m.normalScale.setScalar(.68)
    m.side=T.DoubleSide
    if(m.transparent){
      m.transparent=false;m.opacity=1;m.depthWrite=true
      if(m.map)m.alphaTest=.26
    }
    switch(k){
      case 'Paint':m=lacquer;m.side=T.DoubleSide;break
      case 'Window':
        // Both faces of each pane already exist in the source mesh.
        m=surface(paint(0x122329,.078,.14,{transparent:true,opacity:.54,depthWrite:false,side:T.FrontSide}),'glass',probe)
        o.renderOrder=3;break
      case 'WindowInside':
        m=surface(paint(0x152028,.096,.21,{transparent:true,opacity:.195,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}),'optics',probe)
        o.renderOrder=2;break
      case 'Carbon1':
        m.roughness=.344;m.metalness=.38;m.color.setScalar(.93)
        surface(m,'trim',probe);break
      case 'Coloured':
        m.roughness=.31;m.metalness=.53;m.color.setScalar(.83);break
      case 'BadgeB':case 'badge.001':
        m.roughness=.25;m.metalness=.31;break
      case 'Base':m.color.setHex(0x131516);m.roughness=.53;m.metalness=.18;break
      case 'SeatBelt':m.color.setHex(0x1f2325);m.roughness=.87;break
      case 'LightA':m.roughness=.2;m.metalness=.51;break
      case 'InteriorA':
        m.roughness=.59;m.metalness=.037;m.envMapIntensity=.37;break
      case 'InteriorColourZoneA':case 'InteriorTillingColourZoneA':
        m.color.setHex(k==='InteriorColourZoneA'?0x272a2f:0x33373c)
        m.roughness=.57;m.metalness=.09;m.envMapIntensity=.37;break
      case 'tire.001':m.metalness=.036;m.roughness=.724;m.envMapIntensity=.5;break
      case 'rim.001':
        m.color.setScalar(.85);m.metalness=.68;m.roughness=.229
        surface(m,'metal',probe);break
      case 'rotor':m.metalness=.59;m.roughness=.33;break
      case 'redlight':case 'whitelight':
        m.emissiveIntensity=.3;m.roughness=.25;break
      default:m.roughness=Math.max(.25,m.roughness)
    }
    m.name=k;o.material=m
    mats.set(source,m)
  })
  return lacquer
}

let cachedM8Data=null
export async function createBMW(scene){
  if(!cachedM8Data){
    const response=await fetch(new URL('../assets/bmw/m8.bin',import.meta.url))
    if(!response.ok)throw Error('BMW M8 · HTTP '+response.status)
    cachedM8Data=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    if(cachedM8Data.byteLength!==42831916)throw Error('BMW M8 · incomplete download')
  }
  const gltf=await new GLTFLoader().parseAsync(cachedM8Data.slice(0),'')
  const root=at(scene,new T.Group())
  const mount=at(root,new T.Group(),0,.0373,0)
  root.name='M8 Competition Widebody'
  mount.add(gltf.scene)
  const probe={map:{value:null},active:{value:0}}
  const get=id=>gltf.scene.getObjectByName('Object_'+id)
  const lacquer=configure(gltf.scene,probe)
  const roll=wheels(mount,get),dash=cockpit(mount,get,probe),lamp=lamps(mount,get,probe)
  contact(root)
  const glass=get(45)
  const eye=V(-.395,1.044,.205)
  function update(dt,state){
    glass.visible=!state.inside
    roll(dt,state);dash(state);lamp.update(state)
  }
  function setReflection(texture){
    probe.map.value=texture
    probe.active.value=texture?1:0
  }
  function setColor(hex){
    if(hex)lacquer.color.set(hex)
  }
  update(0,{speed:0,steer:0,time:0})
  return {root,eye,update,setReflection,setColor,setPlate:lamp.setPlate,setNeon:lamp.setNeon}
}
