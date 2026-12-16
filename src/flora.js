import * as T from 'three'
import {fieldCover} from './meadow-cover.js'
import {field,roadInfo} from './atlas.js'

// Heights are metres. Crown radius, clear bole and density vary independently.
// Each type has a matching pair of orthogonal baked views, taken from the same
// tree in Graveline. No camera-facing geometry around the player.
const species=[
  {name:'Douglas fir',h:23,r:.36,radius:3.4,bare:.30,layers:16,angle:.035,tint:[.46,.56,.42],width:10},
  {name:'Sitka spruce',h:18,r:.31,radius:3.5,bare:.16,layers:18,angle:-.04,tint:[.36,.46,.41],width:11.2},
  {name:'Young fir',h:6,r:.112,radius:1.58,bare:.09,layers:11,angle:.07,tint:[.39,.56,.50],width:4.8},
  {name:'Silver fir',h:15,r:.25,radius:2.84,bare:.18,layers:15,angle:.18,tint:[.63,.71,.49],width:8.3},
  {name:'Mountain pine',h:26,r:.412,radius:3.25,bare:.38,layers:16,angle:.14,tint:[.65,.72,.47],width:10.5},
  {name:'Forest maple',h:11,r:.24,width:11.35},
  {name:'Japanese zelkova',h:11,r:.225,width:12.8},
  {name:'Mountain beech',h:11,r:.235,width:13.5}
]
const asset=name=>new URL('../assets/flora/'+name,import.meta.url).href
const V=T.Vector3, tau=Math.PI*2
function random(seed){
  return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}
const axis=a=>new V(Math.cos(a),0,Math.sin(a))

async function readTree(name){
  const res=await fetch(asset(name+'.tree'))
  if(!res.ok)throw new Error('Forest asset unavailable: '+name)
  const raw=await res.arrayBuffer()
  const [tag,n,k]=new Uint32Array(raw,0,3)
  if(tag!==827605586||12+n*48+k*2!==raw.byteLength)throw new Error('Invalid tree: '+name)
  const data=new Float32Array(raw,12,n*12)
  return {data,indices:new Uint16Array(raw,12+n*48,k),v:i=>new V().fromArray(data,i*12)}
}

async function loadTextures(){
  const loader=new T.TextureLoader()
  async function load(name,repeat=false){
    const t=await loader.loadAsync(asset(name+'.webp'))
    if(repeat)t.wrapS=t.wrapT=T.RepeatWrapping
    t.colorSpace=T.SRGBColorSpace
    t.anisotropy=repeat?4:2
    return t
  }
  const [fir,wood,needles,leaves,views,grass,fern,broad]=await Promise.all([
    load('pine-bark',true),load('bark',true),load('boughs'),load('leaves'),load('views'),load('grass'),load('fern'),load('broad')
  ])
  return {fir,wood,needles,leaves,views,grass,fern,broad}
}

function buildSet(){
  const pos=[],norm=[],uv=[],color=[],index=[]
  return {
    add(p,n,s,t,k,rgb){
      pos.push(p.x,p.y,p.z);norm.push(n.x,n.y,n.z);uv.push(s,t)
      if(rgb)color.push(rgb[0]*k,rgb[1]*k,rgb[2]*k)
      else color.push(k,k,k)
      return pos.length/3-1
    },
    triangle(a,b,c){index.push(a,b,c)},
    quad(a,b,c,d){index.push(a,b,c,c,b,d)},
    mesh(){
      const g=new T.BufferGeometry()
      for(const [name,a,size] of [['position',pos,3],['normal',norm,3],['uv',uv,2],['color',color,3]])
        g.setAttribute(name,new T.Float32BufferAttribute(a,size))
      g.setIndex(index)
      return g
    }
  }
}

// The user's native trees have an curved trunk line. Keep the bends
// and the bark seam of each source ring, extend the base below sloping ground.
function growBole(source,spec,steps,wood){
  const {h,r}=spec,n=steps+1,rings=[]
  for(let j=0;j<9;j++){
    const c=new V()
    for(let k=0;k<steps;k++)c.add(source.v(j*n+k))
    rings.push(c.divideScalar(steps))
  }
  const scale=h/rings.at(-1).y
  const radius=r/source.v(n*2).sub(rings[2]).length()
  for(let j=-1;j<9;j++){
    const i=Math.max(0,j),c=rings[i]
    for(let k=0;k<=steps;k++){
      const id=i*n+k,off=source.v(id).sub(c)
      const p=c.clone().multiplyScalar(scale).addScaledVector(off,radius*(j<1?.98+.124*Math.sin(3*tau*k/steps):1))
      if(j<0)p.y=-1.94
      const normal=off.setY(.008/scale).normalize()
      const glow=(j<=0?.85:j===1?1.24:j>=4?.84:1.48)*source.data[id*12+8]
      const ix=wood.add(p,normal,k/steps,p.y/(tau*r*1.04),glow,[1.10,1.08,1.14])
      if(j>=0&&k>0)wood.quad(ix-n-1,ix-1,ix-n,ix)
    }
  }
  for(const ring of rings)ring.multiplyScalar(scale)
  return f=>{
    const height=f*h
    let j=1
    while(j<8&&rings[j].y<height)j++
    return rings[j-1].clone().lerp(rings[j],(height-rings[j-1].y)/(rings[j].y-rings[j-1].y))
  }
}

function branch(wood,o,d,r,taper=.12){
  const side=new V(-d.z,0,d.x).normalize()
  const up=new V().crossVectors(side,d).normalize()
  for(let j=0;j<3;j++){
    const theta=tau*j/3
    const n=side.clone().multiplyScalar(Math.cos(theta)).addScaledVector(up,Math.sin(theta))
    const i=wood.add(o.clone().addScaledVector(n,r),n,0,j*.21,.52)
    wood.add(o.clone().add(d).addScaledVector(n,taper*r),n,.8,j*.21,.64)
    if(j>0)wood.quad(i-2,i-1,i,i+1)
    if(j===2)wood.quad(i,i+1,i-4,i-3)
  }
}

// One anchored spray, with separately coloured shaded interior and lit tips.
// Two folded planes on different axes stay volumetric when seen from below.
function spray(crown,rng,spec,o,d,width,roll,shade,root){
  const tile=Math.floor(rng()*4)
  const u=(tile%2)*.5,v=tile>=2?.5:0
  const t=new V(-d.z,0,d.x).normalize()
  const b=new V().crossVectors(t,d).normalize()
  t.multiplyScalar(Math.cos(roll)).addScaledVector(b,Math.sin(roll))
  const bend=(rng()-.5)*width*.3
  for(let j=0;j<3;j++){
    const f=j*.5
    const q=o.clone().addScaledVector(d,f)
    if(j===1)q.y-=width*.14
    if(j===2)q.addScaledVector(t,bend)
    for(const s of [-.5,.5]){
      const p=q.clone().addScaledVector(t,width*s*(j===2?.82:1))
      p.y=Math.max(p.y,spec.h*.035+q.y*.035)
      const normal=p.clone().sub(root).setY(0).normalize()
      normal.y=.44+.65*f+.24*s*Math.sin(roll);normal.normalize()
      const k=shade*(.43+f*.61+s*.3*Math.sin(roll))
      const ix=crown.add(p,normal,u+(s+.5)*.474+.013,v+f*.466+.017,k,spec.tint)
      if(j>0&&s>0)crown.quad(ix-3,ix-2,ix-1,ix)
    }
  }
}

function conifer(source,index){
  const spec=species[index],{r,h,layers,bare,radius}=spec
  const rng=random(633+index*197)
  const wood=buildSet(), crown=buildSet()
  const centre=growBole(source,spec,index%2?6:8,wood)
  let heading=rng()*tau
  for(let j=0;j<layers;j++){
    const whorl=(j+rng()*.46)/layers
    const level=bare+whorl*(.975-bare)
    const arms=Math.floor(5+2.4*rng()-1.9*whorl)
    const len=radius*(1.08-.33*whorl-.69*whorl**2)*(.81+rng()*.24)
    heading+=tau*(.10+.39*rng())
    for(let i=0;i<arms;i++){
      const a=heading+(i+rng()*.39)*tau/arms
      const base=centre(level+(rng()-.5)*.027)
      const pitch=spec.angle+(rng()-.46)*.83+whorl*.51-.18
      const d=axis(a).setY(pitch).multiplyScalar(len*(.76+rng()*.49))
      const light=(.81+.44*whorl)*(.67+.62*rng())
      if(j<layers*.72)branch(wood,base,d.clone().multiplyScalar(.78),r*(.067+rng()*.052))
      const start=base.clone().addScaledVector(d,.048+rng()*.065)
      const width=len*(.55+rng()*.39)
      spray(crown,rng,spec,start,d,width,(rng()-.5)*.86,light,base)
      const raised=d.clone().multiplyScalar(.85+rng()*.23)
      raised.y+=len*(.08+rng()*.21)
      spray(crown,rng,spec,start,raised,width*.76,1.15+rng()*.63,light*1.08,base)
      if(j%3!==0){
        const twig=axis(a+(i%2?-.67:.67)).setY(pitch+.34).multiplyScalar(len*.72)
        spray(crown,rng,spec,base.clone().addScaledVector(d,.32),twig,width*.54,.8+rng(),light,base)
      }
      // Sparse pendulous shoots at the outer tips break up the silhouette.
      const outer=axis(a+(rng()-.5)*1.33).setY(.17-1.4*rng()).multiplyScalar(.49*len)
      const o=base.clone().addScaledVector(d,.59)
      spray(crown,rng,spec,o,outer,len*(.22+rng()*.25),rng()*2.51,light*1.2,base)
    }
  }
  // Broad upper whorls taper gradually into one central leader.
  for(let i=0;i<13;i++){
    const tier=i/13,base=centre(.885+.106*tier)
    const d=axis(i*2.4).multiplyScalar(radius*(.32-.25*tier)*(.68+rng()*.45)).setY(h*(.045+.027*rng())*(1-.40*tier))
    spray(crown,rng,spec,base,d,radius*(.34-.20*tier),.52+rng()*1.33,1.12,base)
  }
  // Small broken stubs below the live crown.
  for(let i=0;i<Math.floor(bare*h*2.8);i++){
    const root=centre(.064+bare*rng())
    branch(wood,root,axis(i*2.38+rng()*.41).setY(.48-rng()*.75).multiplyScalar(r*(1.22+rng()**3*2.14)),r*.113)
  }
  return [wood.mesh(),crown.mesh()]
}

function broadleaf(source){
  const {data,indices}=source,wood=buildSet(),crown=buildSet(),ids=[]
  for(let i=0;i<data.length/12;i++){
    const j=i*12,leaf=data[j+11]===1
    const p=source.v(i).multiplyScalar(.575)
    if(i<9)p.y-=1.16
    // Spread and drop the tips of the lower limbs without moving their roots.
    const r=Math.hypot(p.x,p.z)
    if(r>1){
      p.y-=(r-1)*.21
      p.x*=1+.047*Math.sin(p.z*1.12+p.y*.85)
      p.z*=1+.063*Math.sin(p.x*1.23-p.y*.7)
    }
    const n=new V().fromArray(data,j+3)
    if(leaf)n.setY(n.y+.7).normalize()
    ids[i]=(leaf?crown:wood).add(p,n,data[j+6],data[j+7],data[j+8]*(.68+.03*p.y),leaf?[.64,.74,.81]:[.72,.76,.84])
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2]
    ;(data[a*12+11]?crown:wood).triangle(ids[a],ids[b],ids[c])
  }
  return [wood.mesh(),crown.mesh()]
}

// A vase-shaped street tree and spreading beech. Growing each fork first
// keeps the foliage attached even on the near side of a turning camera.
function hardwood(id){
  const beech=id===7,rng=random(384715+id*1517)
  const wood=buildSet(),crown=buildSet()
  const base=beech?2.15:3.44
  const spine=t=>new V(Math.sin(t*.54)*t*.061,t,Math.sin(t*.73)*t*.037)
  const bark=species[id].r
  const rings=[-1.7,0,.23,1.18,base,base+1.68,base+3.25,8.68,9.65]
  for(let j=0;j<rings.length;j++){
    const y=rings[j],origin=spine(Math.max(y,0)).setY(y)
    const r=bark*(j<2?1.48:j===2?1.16:Math.max(.13,1.1-.1*y))
    for(let k=0;k<=8;k++){
      const outward=axis(k*tau/8)
      const radius=r*(1+Math.sin(3*k*tau/8)*(j<3?.18:.074))
      const ix=wood.add(origin.clone().addScaledVector(outward,radius),outward,k/8,y*.676,j<2?.52:j<6?1.42:.88)
      if(k&&j)wood.quad(ix-10,ix-1,ix-9,ix)
    }
  }
  function fan(start,direction,span,pitch,lit){
    // Fold each spray around a midrib. Each tile is a photographed shoot.
    const tile=rng()<.71?(rng()<.5?1:2):(rng()<.5?0:3)
    const dir=axis(direction),side=axis(direction+Math.PI*.5)
    const drift=.25*(rng()-.5),curl=.07+rng()*.17
    const tint=beech?[.82,.84,.92]:[.83,.87,.85]
    for(let i=0;i<=2;i++){
      const t=i*.5
      const p=start.clone().addScaledVector(dir,t*span*Math.cos(pitch))
      p.y+=span*(t*Math.sin(pitch)+(i===1?curl:0))
      for(const s of [-1,1]){
        const v=p.clone().addScaledVector(side,span*(s*.56+t*drift))
        v.y+=s*drift*span
        const n=v.clone().setY(.64+.98*t).normalize()
        n.y+=.5;n.normalize()
        const light=lit*(.58+.61*t+.16*s*drift)*(.65+.044*v.y)
        const ix=crown.add(v,n,(tile%2)*.5+.25+s*.246,Math.floor(tile/2)*.5+.006+.49*t,light,tint)
        if(i&&s===1)crown.quad(ix-3,ix-2,ix-1,ix)
      }
    }
  }
  const count=beech?17:15
  for(let j=0;j<count;j++){
    const f=j/(count-1),angle=j*2.399+rng()*.43
    const y=base+f*(8.61-base)
    const reach=(beech?3.91:3.38)*(.72+.29*rng())*(1-.64*f*f)
    const o=spine(y),elbow=axis(angle).multiplyScalar(reach*.44).setY(.62+.55*rng())
    branch(wood,o,elbow,bark*(.56-.33*f),.53)
    const hub=o.clone().add(elbow)
    const bright=.86+rng()*.45
    for(const sign of [-1,1]){
      const a=angle+sign*(.45+rng()*.51)
      const twig=axis(a).multiplyScalar(reach*(.52+.18*rng())).setY(.17+.66*rng()-.21*f)
      const end=hub.clone().add(twig)
      branch(wood,hub,twig,bark*(.25-.105*f),.48)
      const span=1.35+.53*rng()-.49*f
      fan(hub,a,span*1.21,.45+.89*rng(),bright)
      fan(end.clone().addScaledVector(twig,-.29),a+sign*.6,span,.24+.71*rng(),bright)
      fan(end,a,span*.89,-.54+.9*rng()+.32*f,bright)
      if(j%3===0)fan(end,a-1.17*sign,span*.9,1.18,bright)
    }
    fan(o,angle,2.13-f*.55,1.05+.47*rng(),bright*.87)
  }
  // Fill the forks of the highest whorls. At a grazing angle, an outer
  // leaf spray can otherwise be separated from the fine twig by its mask.
  for(let j=count-6;j<count;j++){
    const fork=spine(base+j/(count-1)*(8.61-base)),angle=j*2.399+.2
    const d=axis(angle).multiplyScalar(1.19).setY(.76)
    branch(wood,fork,d,bark*.18,.39)
    fan(fork,angle,1.88,.49,.91)
    fan(fork.clone().addScaledVector(d,.55),angle+.74,1.43,.81,1.03)
  }
  return [wood.mesh(),crown.mesh()]
}

async function makeModels(){
  const [pine,spruce,maple]=await Promise.all(['NativePineA','NativeSpruceA','Rounded'].map(readTree))
  return species.map((s,i)=>i>5?hardwood(i):i===5?broadleaf(maple):conifer(i%2?spruce:pine,i))
}

// The same deformation runs in the sun depth pass. Branches bend with their
// parent trunk, and their flexible outer ends flutter at a higher frequency.
function animate(material,mode,uniforms,depth=false){
  const far=mode==='sky', tree=far||mode==='branch'||mode==='bole'
  const card=mode!=='bole'&&mode!=='bloom'
  material.customProgramCacheKey=()=> 'meridian-'+mode+depth
  material.onBeforeCompile=s=>{
    Object.assign(s.uniforms,uniforms)
    const common=`
      uniform float floraTime,windPressure;
      uniform vec3 chaseCar;
      uniform vec2 floraEye;
      varying float treeMix;
      ${far?'attribute vec2 atlasOffset; uniform float floraCapture; varying vec2 silhouette;':''}
    `
    s.vertexShader=common+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 root=instanceMatrix[3].xyz;
      vec2 rel=root.xz-floraEye;
      float radius=length(rel);
      // All instances share the same travelling wave, including the depth
      // pass and reflection probe. Apply it in world space, independent of yaw.
      vec2 xAxis=instanceMatrix[0].xz, zAxis=instanceMatrix[2].xz;
      vec2 limb=xAxis*position.x+zAxis*position.z;
      float nodeHeight=max(0.,position.y*instanceMatrix[1].y);
      float phase=dot(root.xz,vec2(.203,.094));
      float wave=floraTime*1.69-phase;
      float gust=windPressure*(.49+.69*sin(wave)+.33*sin(wave*1.77-root.x*.069));
      vec2 breeze=vec2(gust,.37*gust+.24*windPressure*cos(floraTime*2.13-phase*.88));
      vec2 drift;
      ${tree?`
      // Stagger the hand-off in world space. The same tree has the same
      // offset in both representations, regardless of its yaw or scale.
      float stagger=9.*fract(dot(root.xz,vec2(.1347,.2931)));
      treeMix=smoothstep(59.+stagger,102.+stagger,radius);
      float sway=max(0.,nodeHeight-.42);
      drift=breeze*(sway*.019*smoothstep(0.,7.,sway));
      ${!far?`
        float branchFlex=smoothstep(.31,3.83,length(limb))*smoothstep(.25,1.7,nodeHeight);
        float flutter=floraTime*3.89-phase*1.18-dot(limb,vec2(.78,.36))+.31*nodeHeight;
        drift+=branchFlex*windPressure*vec2(.084*sin(flutter),.036*cos(flutter*.76));
        transformed.y+=.068*branchFlex*windPressure*sin(flutter-.8)/instanceMatrix[1].y;
        ${mode==='branch'?`
          float ripple=sin(floraTime*8.24+nodeHeight*2.35+dot(limb,vec2(2.42,2.23))-phase);
          drift+=vec2(.037,-.019)*branchFlex*windPressure*ripple;
        `:''}
      `:''}
      ${far?`
        vMapUv+=atlasOffset;
        treeMix=max(treeMix,floraCapture);
        silhouette=vec2(position.x+position.z,position.y);
      `:''}
      `:`
      treeMix=0.;
      float bending=max(position.y,0.);
      float flutter=sin(floraTime*5.52-phase*3.7+3.*nodeHeight+dot(limb,vec2(3.41,.85)));
      float flex=nodeHeight*min(1.,bending*1.2)*${mode==='hedge'?'.068':mode==='scrub'?'.128':'.235'};
      drift=(breeze+windPressure*flutter*vec2(.29,.13))*flex;
      ${mode==='hedge'?'':`transformed.y-=(.18+bending)*smoothstep(${mode==='grass'?'36.,58.':mode==='bloom'?'29.,44.':mode==='scrub'?'32.,54.':'27.,51.'},radius);`}
      `}
      transformed.x+=dot(drift,xAxis)/dot(xAxis,xAxis);
      transformed.z+=dot(drift,zAxis)/dot(zAxis,zAxis);
      ${depth||far?'':`
      if(radius<16.&&chaseCar.y>-999.){
        vec2 segment=chaseCar.xz-floraEye;
        float t=dot(segment,rel)/max(.1,dot(segment,segment));
        vec3 p=(instanceMatrix*vec4(transformed,1.)).xyz;
        float side=length(rel-t*segment);
        float band=1.-smoothstep(.57,1.38,side);
        if(t>-.18&&t<.89&&band>.0){
          float overCar=1.-smoothstep(1.8,3.35,p.y-chaseCar.y);
          ${mode==='bole'?'treeMix=max(treeMix,band);':'transformed.y-=4.6*overCar*band;'}
        }
      }
      `}
    `)
    s.fragmentShader='varying float treeMix;\n'+(far?'varying vec2 silhouette;\n':'')+s.fragmentShader
    if(!depth&&card){
      s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_begin>',T.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;',''))
      s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
        ${mode==='grass'? 'diffuseColor *= texture2D(map,vMapUv,-.86);' : '#include <map_fragment>'}
        ${far?'':`
          vec3 n=cross(dFdx(vViewPosition),dFdy(vViewPosition));
          float face=abs(dot(normalize(n),normalize(vViewPosition)));
          diffuseColor.a*=smoothstep(.013,.085,face);
        `}
        float lum=dot(vec3(.23,.62,.15),diffuseColor.rgb);
        diffuseColor.rgb=mix(vec3(lum),diffuseColor.rgb,${far?'.87':'.63'});
        ${far?`
          // Narrow trunks disappear from the alpha mip before the crown does.
          // Keep a taper into the soil in both orthogonal silhouette views.
          // Fade the atlas gutter before adjacent cells bleed through low
          // mips, and connect the crown to its root at shallow view angles.
          diffuseColor.a*=1.-smoothstep(.447,.498,abs(silhouette.x));
          diffuseColor.a*=1.-smoothstep(1.025,1.069,silhouette.y);
          float trunkRadius=.014-.011*silhouette.y;
          float px=min(.026,fwidth(silhouette.x));
          float core=(1.-smoothstep(trunkRadius,trunkRadius+.74*px+.001,abs(silhouette.x)))*(1.-smoothstep(.37,.61,silhouette.y));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.049,.036,.026),core*(1.-diffuseColor.a));
          diffuseColor.a=max(diffuseColor.a,core);
        `:'diffuseColor.rgb=diffuseColor.rgb/(1.+lum*.54)+vec3(.003,.004,.002);'}
      `)
      if(mode==='grass')s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`
        // Preserve the narrow scanned blades when viewed from the roadside.
        // Partial MSAA coverage avoids turning each bunch into a solid fan.
        diffuseColor.a=smoothstep(.069,.78,diffuseColor.a);
        if(diffuseColor.a<.10)discard;
      `)
    }
    if(tree)s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`
      float visibility=${far?'treeMix':'1.-treeMix'};
      ${depth?`
        #include <alphatest_fragment>
        if(visibility<.5)discard;
      `:`
        // Shed fine leaves before the atlas takes over. Keep surviving leaves
        // solid against the sky instead of dissolving entire trees to grey.
        ${mode==='bole'?'if(visibility<.31)discard;':`
          float cutoff=mix(1.04,${far?'mix(.225,.105,smoothstep(180.,710.,1./gl_FragCoord.w))':'.31'},smoothstep(.045,.80,visibility));
          diffuseColor.a=smoothstep(cutoff-.03,cutoff+.16,diffuseColor.a);
          if(diffuseColor.a<.16)discard;
        `}
      `}
    `)
  }
  return material
}
function paint(map,mode,uniforms){
  const alphaTest=mode==='bole'||mode==='bloom'?0:mode==='grass'?.265:mode==='sky'?.3:.42
  const props={map,alphaTest,side:T.DoubleSide,vertexColors:true}
  const mat=mode==='sky'?new T.MeshBasicMaterial(props):new T.MeshLambertMaterial(props)
  if(['grass','branch','bole','sky'].includes(mode))mat.alphaToCoverage=true
  const depth=new T.MeshDepthMaterial({map,alphaTest,side:T.DoubleSide,depthPacking:T.RGBADepthPacking})
  return [animate(mat,mode,uniforms),animate(depth,mode,uniforms,true)]
}
function instances(scene,geometry,materials,count,name,dynamic=true,cast=false){
  const m=new T.InstancedMesh(geometry,materials[0],count)
  m.customDepthMaterial=materials[1]
  m.name=name
  m.frustumCulled=!dynamic
  m.castShadow=cast;m.receiveShadow=dynamic
  m.setColorAt(0,new T.Color())
  if(dynamic){
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    m.instanceColor.setUsage(T.DynamicDrawUsage)
  }
  m.count=0;m.visible=false
  scene.add(m)
  return m
}
function upload(m){
  m.visible=!!m.count
  if(m.visible)for(const a of [m.instanceMatrix,m.instanceColor]){
    a.clearUpdateRanges();a.addUpdateRange(0,m.count*a.itemSize);a.needsUpdate=true
  }
}
const matrix=new T.Matrix4(),tint=new T.Color(),scl=new V()
function stamp(m){
  if(m.count>=m.instanceMatrix.count)return
  m.setMatrixAt(m.count,matrix)
  m.setColorAt(m.count++,tint)
}
function skyline(){
  const set=buildSet()
  for(const k of [0,1])for(const t of [0,1])for(const j of [0,1]){
    const side=j-.5
    const p=new V(k?0:side,-.13+t*1.2,k?-side:0)
    const ix=set.add(p,new V(k,0,1-k),.0015+k*.25+j*.247,.008+t*.31746,1)
    if(t&&j)set.quad(ix-3,ix-2,ix-1,ix)
  }
  return set.mesh()
}
const key=(x,z)=>x*4096+z
const area=(x,z,size)=>key(Math.floor(x/size),Math.floor(z/size))
function put(collection,id,value){
  let list=collection.get(id)
  if(!list){list=[];collection.set(id,list)}
  list.push(value)
}
function grove(scene,world,maps,models,uniforms){
  const rng=random(98374),cells=new Map(),horizon=new Map()
  // 111 m is the last possible native silhouette. The extra 8 m preloads
  // the next trees before crossing a cache boundary, even on the freeway.
  const range=119,stepLimit=7
  const batches=[]
  const sets=species.map(({name},id)=>{
    const [wood,crown]=models[id]
    const bark=paint(id%2?maps.wood:maps.fir,'bole',uniforms)
    const leaves=paint(id>=5?maps.leaves:maps.needles,'branch',uniforms)
    // Keep the outer ring out of the shadow pass. Its four sectors cull
    // independently, sharing all meshes, maps and shader uniforms.
    return Array.from({length:5},(_,sector)=>{
      const size=sector===0?680:396
      const pair=[
        instances(scene,wood,bark,size,name+' / trunk',true,sector===0),
        instances(scene,crown,leaves,size,name+' / leaves',true,sector===0)
      ]
      for(const m of pair)m.frustumCulled=sector!==0
      batches.push(...pair)
      return pair
    })
  })
  function plant(x,z,id,h,w){
    const spec=species[id],y=world.height(x,z)
    const drift=.5+.5*Math.sin(.031*x+.014*z)
    const b=.90+.47*rng(),dry=rng()<.028
    const t={x,z,y:y-.11,id,h,w,a:rng()*tau,
      r:b*(dry?1.47:.89+.32*rng()),g:b*(dry?.91:1.02),b:b*(dry?.59:.79+.29*drift)}
    put(cells,area(x,z,28),t)
    put(horizon,area(x,z,224),t)
    const d=spec.r*2*w
    world.block(x,z,d,d,0)
  }
  for(const [x,z,h] of world.trees){
    const rural=z>930
    const phase=Math.sin(x*9.24+z*1.358)
    const id=rural?(phase<-.65?6:7):(phase<-.72?5:6)
    const width=h/11*(rural?1.21+.36*rng():1.11+.38*rng())
    const canopy=rural?Math.min(h/11*(.84+.052*phase),1.29+.025*phase):h/9.37
    if(!world.blocked?.(x,z,.48))plant(x,z,id,canopy,width)
  }
  const step=6.48
  for(let x=-1349;x<1347;x+=step)for(let z=-1849;z<1847;z+=step){
    const u=x+step*(.14+.72*rng()),v=z+step*(.14+.72*rng())
    const biome=world.plant(u,v)
    if(biome<2)continue
    const patch=Math.sin(u*.049+Math.sin(v*.09))+Math.cos(v*.081+u*.032)
    if(rng()>(biome===3?.84:.61)+.104*patch)continue
    const k=rng()
    const hill=u>8&&u<214&&v>923&&v<1154
    const hardwood=hill?.96:biome===3?.38:.77
    const id=k<hardwood?(k<hardwood*.23?5:k<hardwood*.52?6:7):Math.floor(rng()*5)
    const young=rng()<.093
    const h=(young?.63:1)*(.83+.42*rng()+.056*patch)
    const spread=hill?1.49:id>=5?1.07:1.42
    // Keep the natural border between the planted rows and hillside under
    // the height of the mature back row. Do not grow a giant crown in front.
    const edge=hill&&v>1047&&v<1071&&u<97
    const height=edge?Math.min(.94,h):h
    plant(u,v,id,id>=5?height:height*.89,height*(spread+.39*rng()))
  }
  // Mid-storey trees shelter the greenhouse along the Japanese farm track.
  // Taller trees already planted behind these remain visible through breaks.
  for(let i=0;i<43;i++){
    const x=8.8+2.24*i+1.41*rng(),z=1070+5.78*rng()
    if(world.blocked?.(x,z,1.05))continue
    const h=.51+.34*rng()
    plant(x,z,7,h,h*(1.21+.44*rng()))
  }
  const sky=skyline(),mats=paint(maps.views,'sky',uniforms)
  // Local reflections omit detailed canopy meshes. Draw even close trees
  // from the two-view atlas in that pass to keep the paint and glass alive.
  mats[0].onBeforeRender=(_renderer,scene,camera)=>{
    uniforms.floraCapture.value=+(camera.parent instanceof T.CubeCamera)
    const light=Math.min(1.16,Math.max(.14,scene.backgroundIntensity*1.11+.078))
    mats[0].color.setRGB(light,light*.99,.049+.96*light)
  }
  for(const forest of horizon.values()){
    const g=new T.BufferGeometry()
    g.setIndex(sky.index)
    for(const name in sky.attributes)g.setAttribute(name,sky.attributes[name])
    const atlas=new T.InstancedBufferAttribute(new Float32Array(forest.length*2),2)
    g.setAttribute('atlasOffset',atlas)
    const m=instances(scene,g,mats,forest.length,'Forest / ridge',false)
    for(const t of forest){
      const spec=species[t.id]
      matrix.makeRotationY(t.a).scale(scl.set(spec.width*t.w,spec.h*t.h,spec.width*t.w)).setPosition(t.x,t.y,t.z)
      tint.setRGB(t.r*.95,t.g*.93,t.b*.93)
      const view=Math.min(t.id,5)
      atlas.setXY(m.count,(view%2)*.5,1-(1+Math.floor(view/2))/3)
      stamp(m)
    }
    m.visible=true
    m.computeBoundingSphere()
    // Keep every ridge resident. Frustum culling and atmospheric extinction
    // handle distant cells, so an entire hill cannot switch on at once.
    m.boundingSphere.radius+=2
  }
  horizon.clear()
  const updateShade=contact(scene,world,cells,uniforms)
  let prevX=Infinity,prevZ=Infinity
  return (x,z)=>{
    if((prevX-x)**2+(prevZ-z)**2<stepLimit*stepLimit)return
    prevX=x;prevZ=z
    updateShade(x,z)
    for(const m of batches)m.count=0
    for(let i=Math.floor((x-range)/28);i<=Math.floor((x+range)/28);i++)
    for(let j=Math.floor((z-range)/28);j<=Math.floor((z+range)/28);j++){
      const entries=cells.get(key(i,j))
      if(!entries)continue
      for(const t of entries){
        const dx=t.x-x,dz=t.z-z,d2=dx*dx+dz*dz
        if(d2>range*range)continue
        const sector=d2<78*78?0:Math.abs(dx)>Math.abs(dz)?(dx<0?1:2):(dz<0?3:4)
        matrix.makeRotationY(t.a).scale(scl.set(t.w,t.h,t.w)).setPosition(t.x,t.y,t.z)
        const [trunk,leaves]=sets[t.id][sector]
        tint.setRGB(.82+.14*t.r,.87+.12*t.g,.87+.19*t.b);stamp(trunk)
        tint.setRGB(t.r,t.g,t.b);stamp(leaves)
      }
    }
    for(const m of batches){
      upload(m)
      if(m.count&&m.frustumCulled){m.computeBoundingSphere();m.boundingSphere.radius+=2}
    }
  }
}


// Sample the terrain under each crown. Recycle out-of-range footprints
// instead of attaching a permanent grid to every visited tree on the map.
function contact(scene,world,cells,uniforms){
  const n=6,row=n+1,verts=row*row,max=1860,range=135
  const slots=new Array(max*2),owners=new Array(slots.length)
  let cursor=0
  const g=new T.BufferGeometry()
  const pos=new T.BufferAttribute(new Float32Array(max*verts*3),3)
  const uv=new Float32Array(max*verts*2),ix=[]
  for(let i=0;i<max;i++)for(let j=0;j<=n;j++)for(let k=0;k<=n;k++){
    const p=i*verts+j*row+k
    uv[p*2]=k/n*2-1;uv[p*2+1]=j/n*2-1
    if(k&&j)ix.push(p,p-row,p-1,p-1,p-row,p-row-1)
  }
  g.setAttribute('position',pos.setUsage(T.DynamicDrawUsage))
  g.setAttribute('uv',new T.BufferAttribute(uv,2))
  g.setIndex(ix)
  const mat=new T.MeshBasicMaterial({color:0x090d04,transparent:true,opacity:.35,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
  mat.onBeforeCompile=s=>{
    s.uniforms.floraEye=uniforms.floraEye
    s.vertexShader='uniform vec2 floraEye;varying vec3 shadowUV;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      shadowUV=vec3(uv,1.-smoothstep(77.,116.,length(position.xz-floraEye)));
    `)
    s.fragmentShader='varying vec3 shadowUV;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
      float d=dot(shadowUV.xy,shadowUV.xy);
      diffuseColor.a*=shadowUV.z*(.88*(1.-smoothstep(.0,1.,d))+.68*exp(-29.*d));
      #include <opaque_fragment>
    `)
  }
  const object=new T.Mesh(g,mat)
  object.frustumCulled=false;object.name='Canopy / ambient occlusion';object.renderOrder=-2
  scene.add(object)
  return (x,z)=>{
    let count=0
    for(let i=Math.floor((x-range)/28);i<=Math.floor((x+range)/28);i++)
    for(let j=Math.floor((z-range)/28);j<=Math.floor((z+range)/28);j++){
      const list=cells.get(key(i,j))
      if(!list)continue
      for(const t of list){
        if((t.x-x)**2+(t.z-z)**2>range**2||count>=max)continue
        if(!t.shade){
          const r=t.w*(t.id>=5?4.6:species[t.id].radius*1.33)
          if(owners[cursor])owners[cursor].shade=null
          owners[cursor]=t
          const a=slots[cursor]??=new Float32Array(verts*3)
          cursor=(cursor+1)%slots.length
          let q=0
          for(let b=0;b<row;b++)for(let c=0;c<row;c++){
            const tx=t.x+(c/n*2-1)*r,tz=t.z+(b/n*2-1)*r
            a[q++]=tx;a[q++]=world.height(tx,tz)+.026;a[q++]=tz
          }
          t.shade=a
        }
        pos.array.set(t.shade,count++*verts*3)
      }
    }
    pos.clearUpdateRanges()
    if(count)pos.addUpdateRange(0,count*verts*3)
    pos.needsUpdate=true
    object.visible=count>0
    g.setDrawRange(0,count*n*n*6)
  }
}

function clump(id){
  const g=buildSet(),rng=random(38412+id)
  const blades=[5,6,8,10,10][id],rings=[1,1,3,2,2][id]
  for(let j=0;j<blades;j++){
    const angle=j*2.4+rng()*.48,dir=axis(angle),side=axis(angle+Math.PI/2)
    const scale=.63+rng()*.57
    const width=[.297,.41,.16,.48,.61][id]*scale
    const lean=rng()*.13,dx=id===0?(rng()-.5)*.63:0
    for(let i=0;i<=rings;i++){
      const t=i/rings
      const reach=id===0?.042+.42*j/blades+t*.08:id===1?.04+.17*j/blades+t*.26:id===2?.92*t*t:id===3?.14+t*.41:.25+t*.21
      const lift=(id===2?1.78*t-1.08*t*t:t)*scale
      const normal=dir.clone().setY(id===0?2.1:.55+t).normalize()
      for(const sign of [-1,1]){
        const p=dir.clone().multiplyScalar(reach).setY(lift-.095)
        p.addScaledVector(side,sign*width+dx)
        p.y+=sign*lean*width
        const u=(sign+1)*.5
        const ix=id===0 ? g.add(p,normal,[u,.13+.87*u,u*.79,.12+u*.74,u][j],.037+t*(.91-.038*j),.41+.91*t)
          :id===1 ? g.add(p,normal,.012+.48*(u+j%2),t,.42+.67*t)
          :id===2 ? g.add(p,normal,u,t,.32+.72*t)
          :g.add(p,normal,.005+(j%2)*.5+u*.49,.005+(j%4<2?.5:0)+t*.49,.32+.72*t)
        if(sign===1&&i)g.quad(ix-3,ix-2,ix-1,ix)
      }
    }
  }
  return g.mesh()
}

// Narrow, arcing blades of susuki with a pale seed panicle. They stay
// readable next to the farm fence even at very low grazing angles.
function susuki(){
  const g=buildSet(),rng=random(62916)
  for(let j=0;j<12;j++){
    const angle=j*2.399+.61*rng(),dir=axis(angle),side=axis(angle+Math.PI/2)
    const plume=j===1||j===6
    const rise=plume?1+.19*rng():.45+.52*rng()
    const curvature=plume?.24:.31+.56*rng()
    const color=plume?[.31,.28,.11]:j%4?[.15,.21,.043]:[.32,.29,.082]
    const normal=dir.clone().setY(.96).normalize()
    const root=dir.clone().multiplyScalar(.18*rng()).setY(-.065)
    for(let i=0;i<=4;i++){
      const t=i/4
      const q=root.clone().addScaledVector(dir,curvature*t*t*.69)
      q.y+=rise*t-(plume?0:curvature*.48*t*t*t*t)
      const w=plume?.0028:.009*(1-t*t)+.0006
      for(const sign of [-1,1]){
        const v=q.clone().addScaledVector(side,w*sign)
        const ix=g.add(v,normal,0,t,.45+.61*t,plume&&i===4?[.64,.45,.19]:color)
        if(i&&sign===1)g.quad(ix-3,ix-2,ix-1,ix)
      }
      if(plume&&i===4){
        for(let k=0;k<14;k++){
          const f=axis(k*2.4),pale=[.65,.55,.28]
          const r=q.clone().addScaledVector(dir,-.046*k/14)
          r.y-=.009*k
          const tip=r.clone().addScaledVector(f,.008+k*.002).addScaledVector(dir,.019)
          tip.y+=.047+.033*rng()
          const ix=g.add(r.clone().addScaledVector(f,-.0025),normal,0,1,.87,pale)
          g.add(tip,normal,0,1,1.04,pale)
          g.add(r.clone().addScaledVector(f,.0035),normal,0,1,1,pale)
          g.triangle(ix,ix+1,ix+2)
        }
      }
    }
  }
  return g.mesh()
}

function goldenrod(){
  const g=buildSet(),rng=random(267)
  for(let j=0;j<6;j++){
    const a=j*2.4,side=axis(a),normal=axis(a+Math.PI/2)
    const stem=side.clone().multiplyScalar(.06+.2*rng()).setY(.52+.51*rng())
    const color=[.09,.19,.025]
    for(const t of [0,1])for(const s of [-1,1]){
      const p=stem.clone().multiplyScalar(t).addScaledVector(normal,s*.005)
      p.y-=.02
      const i=g.add(p,side,0,t,1,color)
      if(t&&s===1)g.quad(i-3,i-2,i-1,i)
    }
    for(let k=0;k<5;k++){
      const o=stem.clone().addScaledVector(axis(k*2.38),rng()*.073)
      o.y-=.033*k
      const n=axis(k*2.38).setY(.71).normalize()
      const center=g.add(o,n,0,1,1,[.65,.29,.016])
      for(let u=0;u<5;u++){
        const theta=tau*u/5
        const p=o.clone().addScaledVector(axis(theta),.021+rng()*.017)
        p.y+=.026*rng()
        g.add(p,n,0,1,.8+rng()*.5,[1.14,.59,.015])
        g.triangle(center,center+u+1,center+(u+1)%5+1)
      }
    }
  }
  return g.mesh()
}

function hedgerows(scene,world,maps,uniforms){
  const cells=new Map(),rng=random(132993)
  for(const [x,z,w,d,a=0,h=1.2] of world.hedges||[]){
    const nx=Math.ceil(w/.78),nz=Math.ceil(d/.78)
    const c=Math.cos(a),s=Math.sin(a)
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
      const u=w*((i+.5)/nx-.5),v=d*((j+.5)/nz-.5)
      const px=x+c*u+s*v,pz=z-s*u+c*v
      const length=h*(.98+.14*rng())
      put(cells,area(px,pz,152),{x:px,z:pz,y:world.floor?.(px,pz)??world.height(px,pz),h:length,a:a+.3*rng()-.15,sx:1.18*w/nx,sz:1.18*d/nz,b:.79+.34*rng()})
    }
  }
  // City hedges cover few cells. Upload once and cull whole cells against
  // the camera, eliminating both the old 212 m cutoff and repeat uploads.
  const hedge=clump(4),materials=paint(maps.leaves,'hedge',uniforms)
  for(const patch of cells.values()){
    const m=instances(scene,hedge,materials,patch.length,'Clipped privet',false,true)
    for(const o of patch){
      matrix.makeRotationY(o.a).scale(scl.set(o.sx,o.h,o.sz)).setPosition(o.x,o.y,o.z)
      tint.setRGB(o.b*.87,o.b*.89,o.b*.65)
      stamp(m)
    }
    m.visible=true;m.receiveShadow=true
    m.computeBoundingSphere()
    m.boundingSphere.radius+=.55
  }
  return ()=>{}
}


function meadows(scene,world,maps,uniforms){
  const grass=clump(0),blades=paint(maps.grass,'grass',uniforms)
  const permanent=fieldCover(scene,world,maps.grass,uniforms)
  const sets=[
    instances(scene,grass,blades,49000,'Meadow / soft blades'),
    instances(scene,clump(1),paint(maps.broad,'scrub',uniforms),3900,'Meadow / dock',true,true),
    instances(scene,clump(2),paint(maps.fern,'scrub',uniforms),980,'Meadow / fern',true,true),
    instances(scene,clump(3),paint(maps.leaves,'scrub',uniforms),1100,'Meadow / bramble',true,true),
    instances(scene,goldenrod(),paint(null,'bloom',uniforms),600,'Meadow / wildflowers'),
    instances(scene,susuki(),paint(null,'bloom',uniforms),1270,'Meadow / susuki'),
    instances(scene,grass,blades,5500,'Meadow / near grass',true,true)
  ]
  const cells=new Map(),tile=12
  const range=[65**2,61**2,61**2,61**2,51**2,51**2]
  function seed(i,j){
    const rng=random(128491+Math.imul(i,374761393)+Math.imul(j,668265263))
    const block=spare.pop()||{data:new Float32Array(10240)}
    block.i=i;block.j=j;block.count=0
    function write(type,x,z,y,h,w,a,r,g,b){
      let d=block.data
      const k=block.count
      if(k===d.length){block.data=new Float32Array(k*2);block.data.set(d);d=block.data}
      d[k]=x;d[k+1]=z;d[k+2]=y;d[k+3]=type;d[k+4]=h;d[k+5]=Math.sin(a)*w;d[k+6]=Math.cos(a)*w
      d[k+7]=r;d[k+8]=g;d[k+9]=b
      block.count=k+10
    }
    function emit(type,x,z,y,h,w,r,g,b){
      const a=rng()*tau
      const vergeDist=roadInfo(x,z)
      if(vergeDist<.33)return
      if(vergeDist<.82)w*=Math.max(.35,vergeDist/.82)
      // Keep the gravel pull-off sight lines clear at both entry cameras.
      if(x>2&&x<13&&z>1102&&z<1111){
        if((x-9.64)**2+(z-1105.37)**2<2.28**2)return
        if((x-5.4)**2+(z-1106.35)**2<2.05**2||(x-4.75)**2+(z-1107.9)**2<1.95**2)return
        h*=.66
      }
      write(type,x,z,y-.039,h,w,a,r,g,b)
    }
    for(let row=0;row<17;row++)for(let col=0;col<17;col++){
      const x=tile*(i+(row+rng())/17),z=tile*(j+(col+rng())/17)
      const habitat=world.plant(x,z)
      if(!habitat)continue
      const stripe=.47+.23*Math.sin(.51*x+Math.cos(z*.46))+.25*Math.cos(z*.34-x*.38)
      const verge=x>5&&x<12&&Math.abs(z-1100)<9
      const fence=x>8&&x<58&&z>1093.74&&z<1096
      const wild=habitat>1||verge||fence
      const b=.79+.45*rng(),gold=.44+.28*Math.sin(.22*z+.17*x)+.38*rng()
      const y=world.height(x,z)
      if(field(x,z)){
        const h=.47+.21*stripe+.115*rng(),t=.78+gold*.33
        for(let s=0;s<2;s++){
          const X=x+s*.34
          emit(0,X,z,world.height(X,z),h*(.86+.28*rng()),.96,b*.854*t,b*.77,b*.325)
        }
        if(rng()<.057)emit(5,x,z,y,h*1.15,.73,1.17,1.08,.66)
        continue
      }
      const h=(verge||fence?.26+.78*rng():.19+rng()*.21+stripe*.24)*(.64+.62*rng())
      emit(0,x,z,y,h,.67+h*.71,b*(.49+gold*.46),b*(.56+.16*gold),b*(.36-.081*gold))
      if(rng()<.71+.3*stripe){
        const u=x+.88*(rng()-.5),v=z+.8*(rng()-.5)
        emit(0,u,v,world.height(u,v),h*(.45+rng()*.62),.41+h*.52,b*(.52+.28*gold),b*.64,b*.38)
      }
      if(rng()<(verge?.48:fence?.48:.016+.088*stripe))emit(1,x,z,y,.22+rng()*(verge||fence?.79:.37),.42+.44*rng(),b*.85,b*.78,b*.57)
      if(wild&&rng()<.028)emit(2,x,z,y,.23+.33*rng(),.36+.53*rng(),b*2.55,b*1.79,b*1.16)
      if(wild&&stripe>.42&&rng()<.038)emit(3,x,z,y,.72+.86*rng(),.78+.79*rng(),b*.71,b*.78,b*.66)
      if(rng()<(verge||fence?.23:stripe>.65?.044:0))emit(4,x,z,y,.42+.58*rng(),.48+.89*rng(),b*1.42,b*1.58,b*.71)
      if(rng()<(verge?.42:fence?.2:stripe*.086+.012)){
        emit(5,x,z,y,(verge?.49:.3)+rng()**2*.71,.55+.45*rng(),b*.99,b,b*.81)
      }
    }
    if(i===0&&j===92){
      // The intro faces north-east. Grow the rail verge behind its lens,
      // cropping low next to the cones, then rising in irregular tussocks.
      for(let k=0;k<247;k++){
        const x=6.68+5.04*rng(),z=1105.38+.33*Math.sin(x*3.28)+3.41*rng()
        if((x-9.69)**2+(z-1105.17)**2<.78**2)continue
        const tall=x>7.88&&z>1105.92,rail=Math.max(0,1-Math.abs(x-9.128))
        const type=k%14===0?4:k%6===0?5:k%9===0?3:k%4===0?1:0
        const a=rng()*tau,w=.35+.54*rng(),gold=rng()**2
        let h=.155+.27*rng()
        if(tall)h+=.15+.39*rail+rng()**3*.39
        if(type===5&&tall)h+=.34*rng()
        if(x<7.42||z<1105.47)h*=.56
        write(type,x,z,world.height(x,z)-.041,h,w,a,.75+.43*gold,.73+.051*gold,.52-.14*gold)
      }
      for(let k=0;k<18;k++){
        const x=8.71+.81*rng(),z=1106.07+1.51*rng()
        const a=rng()*tau,w=.46+.39*rng(),h=.93+.54*rng()
        write(k%3?5:1,x,z,world.height(x,z)-.044,k%3?h:h*.65,w,a,1.12,1.13,.91)
      }
    }
    return block
  }
  // Prepare just beyond the visible circle. Cache plots in a bounded pool.
  // Normal travel adds a few at a time, a teleport fills its destination now.
  let oldX=Infinity,oldZ=Infinity,previousA,previousB
  const spare=[],queue=[]
  function get(i,j){
    const id=key(i,j)
    let cell=cells.get(id)
    if(!cell){cell=seed(i,j);cells.set(id,cell)}
    return cell
  }
  return (x,z)=>{
    const a=Math.floor(x/tile),b=Math.floor(z/tile)
    if(a!==previousA||b!==previousB){
      previousA=a;previousB=b;queue.length=0
      for(const [id,o] of cells){
        if(Math.abs(o.i-a)>8||Math.abs(o.j-b)>8){spare.push(o);cells.delete(id)}
      }
      for(let i=a-7;i<=a+7;i++)for(let j=b-7;j<=b+7;j++){
        const distance=((i+.5)*tile-x)**2+((j+.5)*tile-z)**2
        if(distance<96*96&&!cells.has(key(i,j)))queue.push({i,j,distance})
      }
      queue.sort((p,q)=>q.distance-p.distance)
    }
    let budget=3
    while(queue.length&&budget>0){
      const q=queue.pop()
      if(!cells.has(key(q.i,q.j))){get(q.i,q.j);budget--}
    }
    if((oldX-x)**2+(oldZ-z)**2<18)return
    oldX=x;oldZ=z
    permanent.update(x,z)
    for(const m of sets)m.count=0
    for(let i=a-6;i<=a+6;i++)for(let j=b-6;j<=b+6;j++){
      if(((i+.5)*tile-x)**2+((j+.5)*tile-z)**2>74*74)continue
      const {data:d,count}=get(i,j)
      for(let k=0;k<count;k+=10){
        const d2=(d[k]-x)**2+(d[k+1]-z)**2
        const type=d[k+3]
        if(d2>range[type])continue
        const m=sets[type===0&&d2<16**2?6:type]
        if(m.count>=m.instanceMatrix.count)continue
        const idx=m.count++,e=m.instanceMatrix.array,h=idx*16,rgb=m.instanceColor.array
        e[h]=e[h+10]=d[k+6];e[h+2]=-d[k+5];e[h+8]=d[k+5];e[h+5]=d[k+4]
        e[h+12]=d[k];e[h+13]=d[k+2];e[h+14]=d[k+1]
        rgb[idx*3]=d[k+7];rgb[idx*3+1]=d[k+8];rgb[idx*3+2]=d[k+9]
      }
    }
    for(const m of sets)upload(m)
  }
}

export async function createFlora(scene,world){
  const [maps,models]=await Promise.all([loadTextures(),makeModels()])
  const uniforms={floraEye:{value:new T.Vector2()},floraTime:{value:0},windPressure:{value:1},chaseCar:{value:new V(0,-2000,0)},floraCapture:{value:0}}
  const updateTrees=grove(scene,world,maps,models,uniforms)
  const updateHedges=hedgerows(scene,world,maps,uniforms)
  const updateMeadow=meadows(scene,world,maps,uniforms)
  return {update(dt,time,cameraPosition,wind=.55,car=null){
    const {x,z}=cameraPosition
    uniforms.floraEye.value.set(x,z)
    uniforms.floraTime.value=time
    uniforms.windPressure.value=wind
    if(car)uniforms.chaseCar.value.copy(car)
    else uniforms.chaseCar.value.y=-2000
    updateTrees(x,z)
    updateHedges(x,z)
    updateMeadow(x,z)
  }}
}




