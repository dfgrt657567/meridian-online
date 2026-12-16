import * as T from 'three'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {makeSky} from './sky.js'
import {E} from './ground.js'
import {PI,rand} from './atlas.js'

export const skies=[
 {name:'After Rain',file:0,wind:1.04,rain:0,wet:.81,night:0,sun:2.39,sky:.391,env:.511,fill:1.77,tone:1.05,light:0xfff2d9,fog:0x9ca8b7,density:.000691,angle:2.53},
 {name:'Clear',file:1,wind:.48,rain:0,wet:.09,night:0,sun:5.3,sky:.63,env:.61,fill:1.56,tone:1.075,light:0xffdeb1,fog:0xabc8d9,density:.00049,angle:1.97},
 {name:'Sunset',file:2,wind:.62,rain:0,wet:.39,night:.23,sun:3.2,sky:.573,env:.41,fill:1.18,tone:1.13,light:0xffb264,fog:0xe7b098,density:.00092,angle:2.47},
 {name:'Heavy Rain',file:0,wind:1.54,rain:1,wet:1,night:.24,sun:.62,sky:.243,env:.35,fill:1.15,tone:.93,light:0xd1e0ff,fog:0x8996a5,density:.0037,angle:1.92},
 {name:'Fog',file:0,wind:.39,rain:0,wet:.71,night:.08,sun:.73,sky:.32,env:.38,fill:1.73,tone:1,light:0xffecda,fog:0xc7cac9,density:.0094,angle:1},
 {name:'Blue Hour',file:2,wind:.7,rain:0,wet:.88,night:1,sun:.36,sky:.135,env:.19,fill:.52,tone:1.04,light:0xb5caff,fog:0x435571,density:.00188,angle:3.16}
]
function rainfall(scene){
 const r=rand(2273),n=3100,p=new Float32Array(n*6)
 for(let i=0;i<n;i++){
   let x=r()*52-26,y=r()*22-9,z=r()*52-26
   p.set([x,y,z,x,y,z],i*6)
 }
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.BufferAttribute(p,3))
 const mat=new T.LineBasicMaterial({color:0xbacedd,transparent:true,opacity:.31,depthWrite:false})
 const clock={value:0}
 mat.onBeforeCompile=s=>{
   s.uniforms.tRain=clock
   s.vertexShader='uniform float tRain;\n'+s.vertexShader.replace('#include <begin_vertex>',`
    vec3 transformed=position;
    float seed=float(gl_VertexID/2);
    transformed+=vec3(1.93,-15.3,-1.4)*tRain;
    vec3 base=vec3(52.,22.,52.);
    vec3 wrap=mod(transformed-cameraPosition+base*.5,base)-base*.5;
    if(length(wrap.xz)>1.55)wrap+=float(gl_VertexID%2)*vec3(.048,-.3-.17*fract(seed*.7371),-.036);
    transformed=wrap+cameraPosition;
   `)
 }
 const rain=new T.LineSegments(geo,mat)
 rain.name='Rain';rain.frustumCulled=false
 scene.add(rain)
 return {rain,clock}
}
export async function climate(scene,renderer){
 const load=new HDRLoader()
 const files=['kloofendal_overcast_puresky','sky','qwantani_dusk_2_puresky']
 const maps=[null,null,null]
 async function loadHdr(idx){
   const t=await load.loadAsync(E(files[idx]+'.hdr'))
   t.mapping=T.EquirectangularReflectionMapping
   maps[idx]=t
   return t
 }
 await loadHdr(0)
 maps[1]=maps[0];maps[2]=maps[0]
 const bgPromises=[1,2].map(idx=>loadHdr(idx).then(()=>{
   if(skies[current]?.file===idx){
     scene.environment=maps[idx]
     dome.select(params,current)
   }
 }))
 void bgPromises
 const sun=new T.DirectionalLight(),fill=new T.HemisphereLight(0xe5f0ff,0x918779)
 const fog=new T.FogExp2(),dome=makeSky(scene,maps)
 const {rain,clock}=rainfall(scene)
 scene.add(sun,sun.target,fill);scene.fog=fog
 sun.castShadow=true
 sun.shadow.mapSize.setScalar(matchMedia('(pointer:coarse)').matches?1536:3072)
 Object.assign(sun.shadow.camera,{left:-51,right:51,top:51,bottom:-51,near:.2,far:349})
 sun.shadow.camera.updateProjectionMatrix()
 sun.shadow.normalBias=.03;sun.shadow.bias=-.00009;sun.shadow.radius=2
 const vector=new T.Vector3(-52,84,37)
 let current=-1,params=skies[0]
 function select(i){
   if(i===current)return
   current=i
   params=skies[i]
   const p=params
   scene.environment=maps[p.file]
   scene.environmentRotation.y=p.angle
   scene.backgroundIntensity=p.sky;scene.environmentIntensity=p.env
   fog.color.set(p.fog);fog.density=p.density
   sun.color.setHex(p.light);sun.intensity=p.sun;fill.intensity=p.fill
   fill.color.setHex(i===5?0x96c2ff:i===2?0xe8dbf9:0xe5f0ff)
   fill.groundColor.setHex(i===5?0x8194bc:0x928777)
   vector.copy(dome.select(p,i)).multiplyScalar(193)
   rain.visible=p.rain>0
   return p
 }
 select(0)
 const right=new T.Vector3(),up=new T.Vector3(),focus=new T.Vector3()
 return {select,sun,get index(){return current},update(pos,t,ev,camera){
  dome.update(t)
  // Stabilise the shadow map in light space. Subpixel camera motion
  // should not drag shadow edges across the asphalt or canopy.
  const unit=102/sun.shadow.mapSize.x
  camera.getWorldDirection(focus)
  focus.y=0;focus.multiplyScalar(14).add(pos)
  right.set(vector.z,0,-vector.x).normalize()
  up.crossVectors(vector,right).normalize()
  for(const axis of [right,up]){
    const d=focus.dot(axis)
    focus.addScaledVector(axis,Math.round(d/unit)*unit-d)
  }
  sun.position.copy(focus).add(vector);sun.target.position.copy(focus)
  clock.value=t
  renderer.toneMappingExposure=params.tone*ev
 }}
}
export function makeProbe(renderer,scene,bmw,arch,ground){
 const target=new T.WebGLCubeRenderTarget(matchMedia('(pointer:coarse)').matches?192:512,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
 const probe=new T.CubeCamera(.27,295,target)
 probe.coordinateSystem=renderer.coordinateSystem;probe.updateCoordinateSystem()
 bmw.setReflection(target.texture)
 let face=0,last=-99,lastX=0,lastZ=0
 const hidden=[]
 function sample(full,time,quality){
   const pt=bmw.root.position
   const change=(pt.x-lastX)**2+(pt.z-lastZ)**2
   if(!full&&time-last<(change<.0001?(quality===2?.065:.195):quality<1?.052:.011))return
   last=time;lastX=pt.x;lastZ=pt.z
   probe.position.copy(pt);probe.position.y+=1.05
   probe.updateMatrixWorld(true)
   bmw.root.visible=false
   arch.setProbe(null,probe.position)
   ground.mirrorOn.value=0
   for(const o of scene.children){
     if(!o.visible)continue
     if(/Meadow|ambient occlusion|street detail|^Rain$|\/ leaves|\/ trunk/.test(o.name)){
       hidden.push(o);o.visible=false
     }
   }
   const n=full?6:quality===2?2:1
   for(let i=0;i<n;i++){
     target.texture.generateMipmaps=(i===n-1)
     renderer.setRenderTarget(target,face)
     renderer.render(scene,probe.children[face])
     face=(face+1)%6
   }
   renderer.setRenderTarget(null)
   for(const o of hidden)o.visible=true
   hidden.length=0;bmw.root.visible=true
      arch.setProbe(target.texture,probe.position)
 }
 return {sample}
}
