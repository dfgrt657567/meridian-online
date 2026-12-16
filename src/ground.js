import * as T from 'three'
import {PI,sin,cos,abs,max,min,floor,noise,smooth,field,lot,city,roadInfo,avenues,streets} from './atlas.js'
export const E=n=>new URL('../assets/env/'+n,import.meta.url).href
const textureLoader=new T.TextureLoader()
export async function tile(path,normal=false){
 const t=await textureLoader.loadAsync(E(path))
 t.colorSpace=normal?T.NoColorSpace:T.SRGBColorSpace
 t.anisotropy=8
 t.wrapS=t.wrapT=T.RepeatWrapping
 return t
}
function slab(scene,verts,colors,uv,idx,m){
 const geo=new T.BufferGeometry()
 for(const [key,data,size] of [['position',verts,3],['color',colors,3],['uv',uv,2]])if(data)geo.setAttribute(key,new T.Float32BufferAttribute(data,size))
 geo.setIndex(idx)
 geo.computeVertexNormals()
 const o=new T.Mesh(geo,m)
 scene.add(o);o.receiveShadow=true
 return o
}
function valleys(scene,W,grass,rock,forest,windTime){
 const mat=new T.MeshStandardMaterial({roughness:1,map:grass,vertexColors:true})
 mat.onBeforeCompile=s=>{
  s.uniforms.rock={value:rock};s.uniforms.forest={value:forest};s.uniforms.windTime=windTime
  s.fragmentShader='uniform sampler2D rock,forest; uniform float windTime;\n'+s.fragmentShader.replace('#include <map_fragment>',`
    vec2 p=vMapUv;
    vec3 c1=texture2D(map,p*.24).rgb;
    vec3 c2=texture2D(forest,p*.07).rgb;
    vec3 c3=texture2D(rock,p*.028).rgb;
    float row=(p.x+.27*p.y)*3.6;
    float furrows=mix(smoothstep(.13,.98,abs(sin(row))),.59,smoothstep(.275,2.3,fwidth(row)));
    float soil=vColor.r;float plots=vColor.b;
    diffuseColor.rgb=mix(c1*vec3(.46,.69,.29),c2*vec3(.45,.81,.39),soil);
    diffuseColor.rgb=mix(diffuseColor.rgb, c3*.76, max(0.,soil-.5)*1.55);
    float grassWave=sin(windTime*1.69-dot(p,vec2(.203,.094))+.37*c1.r);
    float clusters=texture2D(map,p*.051+vec2(.2,.018*grassWave)).g;
    float dunes=smoothstep(.065,.34,clusters);
    vec3 cereal=mix(vec3(.071,.088,.023),vec3(.154,.154,.048),dunes);
    cereal*=.74+.38*furrows+.11*grassWave+.46*c2.g;
    diffuseColor.rgb=mix(diffuseColor.rgb, cereal,plots);
    diffuseColor.rgb*=vColor.g;
  `).replace('#include <color_fragment>','')
 }
 const {nx,nz,step,heights}=W
 function patch(ix,iz,w,d){
  const p=[],u=[],c=[],idx=[]
  for(let j=0;j<=d;j++)for(let i=0;i<=w;i++){
    const x=(ix+i-(nx-1)*.5)*step,z=(iz+j-(nz-1)*.5)*step,y=heights[(iz+j)*nx+ix+i]
    const dry=noise(x*.012,z*.012),r=roadInfo(x,z)
    p.push(x,y-.035,z);u.push(x,z)
    const woods=(W.plant(x,z)>1?.35:0)
    c.push(min(1,.16*dry+woods+.53*smooth(35,151,y)+.46*(1-smooth(0,5,r))),(.53+.54*dry)*(1-.75*woods),field(x,z)?.9:0)
    const a=i+j*(w+1)
    if(i<w&&j<d)idx.push(a,a+w+1,a+1,a+1,a+w+1,a+w+2)
  }
  const obj=slab(scene,p,c,u,idx,mat)
  obj.name='Valley'
 }
 for(let z=0;z<nz-1;z+=80)for(let x=0;x<nx-1;x+=80)patch(x,z,min(80,nx-x-1),min(80,nz-z-1))
 const col=new T.Color()
 const p=[],u=[],c=[],idx=[]
 for(let j=0;j<=75;j++)for(let i=0;i<=300;i++){
   let a=i*PI*2/300,r=1500+j*46
   const x=sin(a)*r*1.08,z=cos(a)*r*1.34
   const y=-120+smooth(0,9,j)*(143+noise(x*.0016,z*.0016)*350+noise(x*.009,z*.009)*59+noise(x*.0006,z*.0006)*j*10)
   p.push(x,y,z);u.push(x/80,z/80)
   col.set(0x495446).multiplyScalar(.54+noise(x*.01,z*.01)*.48+smooth(388,709,y)*2.2)
   c.push(col.r,col.g,col.b)
   let k=i+j*301
   if(j<75&&i<300)idx.push(k,k+301,k+1,k+1,k+301,k+302)
 }
 slab(scene,p,c,u,idx,new T.MeshStandardMaterial({map:rock,side:T.DoubleSide,roughness:1,vertexColors:true})).name='Ridge'
}
function pavement(scene,W,mat){
 // Map the entire ribbon in metres. Road shading is continuous across joining streets.
 const p=[],u=[],idx=[],c=[]
 function rect(x,z,w,d,level){
  const k=p.length/3
  for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
   const X=x+(a-.5)*w,Z=z+(b-.5)*d
   p.push(X,level,Z);u.push(X,Z);c.push(1,1,1)
  }
  idx.push(k,k+2,k+1,k,k+3,k+2)
 }
 for(const {pts,kind} of W.roads){
   const level={main:0,avenue:.0002,outer:-.0003,street:-.001,cross:-.001}[kind]
   for(let j=0;j<pts.length;j++){
    const [x,z,r]=pts[j],k=p.length/3
    const along=kind==='street'||kind==='cross'
    for(const side of [-r,r]){
      const X=x+(along?0:side),Z=z+(along?-side:0)
      p.push(X,level,Z);u.push(X,Z);c.push(side,r,along?1:0)
    }
    if(j>0)idx.push(k-2,k,k-1,k-1,k,k+1)
   }
 }
 const tarmac=slab(scene,p,c,u,idx,mat)
 tarmac.name='Rain-dark asphalt'
 tarmac.geometry.setAttribute('laneData',tarmac.geometry.getAttribute('color'))
 tarmac.geometry.deleteAttribute('color')
}
function shoulders(scene,W,gravel,normal){
 let p=[],u=[],idx=[]
 for(const {pts,kind} of W.roads){
  const along=kind==='street'||kind==='cross'
  for(let i=0;i<pts.length;i++){
   const [x,z,r]=pts[i],k=p.length/3
   const v=r+.38+.34*noise(x*.21,z*.21)
   for(const s of [-v,v]){
     const a=along?x:x+s,b=along?z-s:z
     p.push(a,-.019,b);u.push(a/4,b/4)
   }
   if(i)idx.push(k-2,k,k-1,k-1,k,k+1)
  }
 }
 const shoulder=new T.MeshStandardMaterial({map:gravel,normalMap:normal,roughness:.92,color:0xb7b09e,normalScale:new T.Vector2(.42,.42)})
 slab(scene,p,null,u,idx,shoulder)
 const m=shoulder.clone()
 m.color.set(0xdce1ea);m.roughness=.74
 m.onBeforeCompile=s=>{
  s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
    #include <map_fragment>
    vec2 p=vMapUv*4.6;
    vec2 edge=p-vec2(8.15,1105.9);
    float dirt=texture2D(map,vMapUv*.71).r;
    float mouth=length(edge*vec2(.64,.9))+.88*dirt;
    if(mouth<1.08 || (p.x<11.8&&(p.x>7.||p.y>1105.)&&p.y>1105.9+dirt*.54))discard;
    float wear=smoothstep(0.,.75,abs(abs(p.y-1100.)-1.08));
    float cool=dot(diffuseColor.rgb,vec3(.24,.64,.12));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.982,1.,1.014)*cool,.54);
    diffuseColor.rgb*=mix(vec3(.35,.363,.206),vec3(1.),smoothstep(.99,1.46,mouth));
    diffuseColor.rgb*=mix(.77,1.08,wear)*(.985+.49*texture2D(map,vMapUv*.219).r);
  `)
 }
 p=[];u=[];idx=[]
 for(let i=0;i<3;i++){
  const [x,z,w,d]=[[5.33,1095.9,23,8.2],[27.98,1087.3,48,25.4],[10,1104,22,7.8]][i]
  let k=p.length/3
  for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
    const X=x+w*a,Z=z+d*b+(i===0&&!a?(b?1:-1)*2.15:0)
    p.push(X,-.0018+.0004*i,Z);u.push(X/4.6,Z/4.6)
  }
  idx.push(k,k+2,k+1,k,k+3,k+2)
 }
 slab(scene,p,null,u,idx,m)
}
function sidewalks(scene,W,concrete){
 const p=[],uv=[],idx=[]
 function quad(a,b,c,d,h){
  const k=p.length/3
  for(const [x,y,z] of [a,b,c,d]){p.push(x,y,z);uv.push((x+y)/3,(z+y)/3)}
  idx.push(k,k+1,k+2,k,k+2,k+3)
 }
 for(let j=0;j<8;j++)for(let i=0;i<8;i++){
   const w=x=>x===0?10:5.1,D=z=>z===-976||z===-592?9:z===-1360||z===-336?7:6.15
   const a=avenues[i]+w(avenues[i]),b=avenues[i+1]-w(avenues[i+1]),c=streets[j]+D(streets[j]),d=streets[j+1]-D(streets[j+1])
   const k=p.length/3
   const ring=[[a,c+2],[a,d-2],[a+2,d],[b-2,d],[b,d-2],[b,c+2],[b-2,c],[a+2,c]]
   for(const [x,z] of ring){p.push(x,.128,z);uv.push(x/3,z/3)}
   for(let n=1;n<7;n++)idx.push(k,k+n,k+n+1)
   for(let n=0;n<8;n++){
    let [x,z]=ring[n],[xx,zz]=ring[(n+1)%8]
    quad([x,.128,z],[x,-.055,z],[xx,-.055,zz],[xx,.128,zz])
   }
 }
 const m=new T.MeshStandardMaterial({map:concrete,side:T.DoubleSide,color:0x9b958c})
 m.onBeforeCompile=s=>s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
  #include <map_fragment>
  vec2 seam=abs(fract(vMapUv*vec2(3.,6.))-.5);
  vec2 edge=smoothstep(vec2(.006),vec2(.008)+fwidth(vMapUv)*4.,seam);
  diffuseColor.rgb*=.76+.32*min(edge.x,edge.y);
 `)
 slab(scene,p,null,uv,idx,m)
}
export async function createGround(scene,W){
 const [grass,forest,rock,gravel,norm,asphalt,concrete,detail]=await Promise.all([tile('ground.jpg'),tile('forest_ground_04_Diffuse.jpg'),tile('rock_face_03_Diffuse.jpg'),tile('gravel_ground_01_Diffuse.jpg'),tile('gravel_ground_01_nor_gl.jpg',true),tile('riverbend-asphalt.webp'),tile('concrete.jpg'),tile('riverbend-detail.png',true)])
 // UltraDrive Riverbend's exported road UVs are world XZ in half-metres^-1.
 // KTX detail decoded offline so the game can start without a transcoder.
 asphalt.flipY=detail.flipY=false
 const bytes=new Uint8Array(256*256*4)
 for(let i=0;i<bytes.length;i+=4){
   const k=i/4,x=k%256,y=k>>8
   for(let ch=0;ch<4;ch++){
     const ix=ch*379
     let sum=0
     for(const f of [8,16,32]){
       const a=x*f/256,b=y*f/256,X=Math.floor(a),Y=Math.floor(b),u=smooth(0,1,a-X),v=smooth(0,1,b-Y)
       const s=ix+X,t=Y
       const r=ix+(X+1)%f,q=(Y+1)%f
       sum+=((1-v)*(noise(s,t)*(1-u)+noise(r,t)*u)+v*(noise(s,q)*(1-u)+noise(r,q)*u))*8/f
     }
     bytes[i+ch]=Math.round(sum*255/1.75)
   }
 }
 const patches=new T.DataTexture(bytes,256,256)
 patches.wrapS=patches.wrapT=T.RepeatWrapping
 patches.magFilter=T.LinearFilter;patches.minFilter=T.LinearMipmapLinearFilter
 patches.generateMipmaps=true;patches.needsUpdate=true
 const wet={value:.58}
 const pool=new T.WebGLRenderTarget(640,360,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipMapLinearFilter})
 const mirrored=new T.PerspectiveCamera(),dir=new T.Vector3(),hidden=[]
 const reflection={value:pool.texture},proj={value:new T.Matrix4()},enabled={value:0}
 function reflect(renderer,eye,car,quality){
   enabled.value=0
   if(quality===0||wet.value<.26||eye.position.y>12)return
   const w=quality===2?1152:640
   pool.setSize(w,Math.max(144,Math.round(w/eye.aspect)))
   mirrored.position.copy(eye.position);mirrored.position.y*=-1
   mirrored.up.set(0,1,0).applyQuaternion(eye.quaternion);mirrored.up.y*=-1
   eye.getWorldDirection(dir);dir.y*=-1
   mirrored.lookAt(dir.add(mirrored.position))
   mirrored.projectionMatrix.copy(eye.projectionMatrix)
   mirrored.projectionMatrixInverse.copy(eye.projectionMatrixInverse)
   mirrored.updateMatrixWorld()
   proj.value.multiplyMatrices(mirrored.projectionMatrix,mirrored.matrixWorldInverse)
   for(const o of scene.children){
     if(!o.visible)continue
     if(o.material===road||(o===car.root&&(quality<2||!car.root.visible))||/Valley|Meadow|ambient occlusion|street detail|Rain/.test(o.name)){
       hidden.push(o);o.visible=false
     }
   }
   renderer.setRenderTarget(pool)
   renderer.render(scene,mirrored)
   renderer.setRenderTarget(null)
   for(const o of hidden)o.visible=true
   hidden.length=0;enabled.value=1
 }
 const road=new T.MeshStandardMaterial({map:asphalt,roughness:.65,color:0xffffff})
 road.onBeforeCompile=s=>{
  Object.assign(s.uniforms,{wet,asphaltDetail:{value:detail},patchData:{value:patches},roadReflection:reflection,reflectionMatrix:proj,mirrorOn:enabled})
  s.vertexShader='attribute vec3 laneData; varying vec3 stripe;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nstripe=laneData;')
  s.fragmentShader='varying vec3 stripe; uniform float wet,mirrorOn; uniform sampler2D roadReflection,asphaltDetail,patchData; uniform mat4 reflectionMatrix;\n'+s.fragmentShader.replace('#include <map_fragment>',`
   vec2 p=vMapUv;
   vec3 grain=texture2D(map,p*.5).rgb;
   vec4 grain2=texture2D(patchData,p*.045);
   vec4 tone=texture2D(patchData,p*.19+.31);
   vec4 fine=texture2D(patchData,p*2.3+.17);
   vec4 micro=texture2D(patchData,p*.60);
   float dist=length(vViewPosition);
   vec2 stretch=vec2(stripe.x,mix(p.y,p.x,stripe.z));
   vec3 aggregate=texture2D(patchData,stretch*vec2(.157,.018)).rgb;
   float laneCount=1.+smoothstep(6.,9.,stripe.y);
   float offset=abs(stripe.x)-.5*stripe.y;
   float dual=abs(offset)-.25*stripe.y;
   float rolling=mix(offset,dual,laneCount-1.);
   float grooves=1.-smoothstep(.20,.75,abs(abs(rolling+(.5-grain2.r)*.23)-.9));
   float sideWater=1.-smoothstep(0.,1.55,max(0.,stripe.y-abs(stripe.x)));
   float rubber=(1.-smoothstep(.9,2.1,abs(rolling)))*(.45+.55*aggregate.g);
   float cover=.90*(grain2.r-.5)+.55*(tone.r-.5)+.30*(texture2D(patchData,p*.53+.77).r-.5);
   float pool=smoothstep(.162,.335,cover+.172*sideWater+.12*(wet-.5))*(1.-.92*rubber)*(1.-.60*grooves)*wet*wet;
   float film=clamp(wet*(.78+.26*tone.g+.18*sideWater+.042*grooves)+pool*.32,0.,1.);
   float grit=mix(.5,mix(micro.a,fine.a,.4),(1.-smoothstep(3.,16.,dist))*(1.-wet*.5));
   float seam=smoothstep(.8,.94,texture2D(patchData,p*.083+.7).r*.75+fine.r*.25);
   diffuseColor.rgb=grain*vec3(.96,.95,.93)*(1.-.5*wet)*(.9+.2*grit)*(.8+.4*tone.r)
      *(1.-.38*rubber)*(1.-.45*pool)*(1.-.32*seam);
   float bridge=min(abs(p.y+336.),abs(p.y+1360.));
   diffuseColor.rgb*=.5+.5*smoothstep(4.,21.,bridge);
   diffuseColor.rgb*=1.06;
  `).replace('#include <roughnessmap_fragment>',`
   float roughnessFactor=mix(.8+.14*micro.a,.20+.12*(1.-grit)+.14*(tone.r-.5),wet);
   roughnessFactor*= (1.-.34*rubber*wet)*(1.-.45*grooves*wet);
   roughnessFactor=mix(clamp(roughnessFactor-.07*seam,.065,1.),.035,pool);
  `).replace('#include <normal_fragment_maps>',`
    vec2 tileNormal=texture2D(asphaltDetail,p*.7).xy*2.-1.;
    vec2 bump=tileNormal*.4*(1.-smoothstep(6.,38.,dist))*(1.-film*.64);
    bump+=.07*(micro.rg-.5)*(1.-pool)*film;
    normal=normalize(normal+mat3(viewMatrix)*vec3(bump.x,0.,bump.y));
  `).replace('#include <opaque_fragment>',`
    if(mirrorOn>.5){
      vec4 reflected=reflectionMatrix*vec4(p.x,0.,p.y,1.);
      vec2 uv=.5+.5*reflected.xy/max(.001,reflected.w);
      vec2 distortion=mix(micro.rg-.5,tileNormal,.42)*(1.-.86*pool);
      float fade=smoothstep(.0,.08,min(uv.x,1.-uv.x))*smoothstep(.0,.055,min(uv.y,1.-uv.y));
      float viewCos=clamp(cameraPosition.y/max(.05,length(vViewPosition)),0.,1.);
      vec2 jitter=clamp(distortion*vec2(.017,.053),vec2(-.035),vec2(.035));
      vec3 environment=textureLod(roadReflection,clamp(uv+jitter,vec2(.001),vec2(.999)),mix(1.12,5.62,smoothstep(.02,.74,roughnessFactor))).rgb;
      float fresnel=.063+(.419+.39*pool)*pow(1.-viewCos,3.6);
      float gloss=fade*film;
      outgoingLight=mix(outgoingLight,outgoingLight*(.89-fresnel*.66)+min(environment,vec3(2.2))*fresnel,gloss);
    }
    #include <opaque_fragment>
  `)
 }
 const windTime={value:0}
 valleys(scene,W,grass,rock,forest,windTime)
 pavement(scene,W,road)
 shoulders(scene,W,gravel,norm)
 sidewalks(scene,W,concrete)
 return {wet,road,reflect,mirrorOn:enabled,windTime}
}
