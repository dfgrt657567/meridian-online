import * as T from 'three'

// Local single scattering. March the light's actual visibility through the
// canopy and street canyons. The longer range haze is handled by scene fog.
const vertexShader=`
 varying vec2 uvScreen;
 void main(){
   uvScreen=position.xy*.5+.5;
   gl_Position=vec4(position.xy,0.,1.);
 }`
const scatter=`
 #include <packing>
 varying vec2 uvScreen;
 uniform sampler2D depthImage,sunDepth;
 uniform vec4 lens;
 uniform mat4 lightProjection,eyeWorld;
 uniform vec3 sunDir,lamp,haze;
 uniform float density,seconds,steps;
 float airLight(vec3 pos){
   vec2 border=min(pos.xy,1.-pos.xy);
   float inside=smoothstep(0.,.076,min(border.x,border.y));
   float distanceToCaster=unpackRGBAToDepth(texture2D(sunDepth,pos.xy));
   return mix(.72,step(pos.z-.00014,distanceToCaster),inside);
 }
 void main(){
   vec3 slope=vec3((uvScreen*2.-1.)*lens.xy,-1.);
   vec3 ray=normalize(mat3(eyeWorld)*slope);
   float z=texture2D(depthImage,uvScreen).r;
   float d=lens.z*length(slope)/max(1.e-6,1.-z*(1.-lens.w));
   float stride=max(0.,min(d,75.)-1.35)/steps;
   vec3 observer=eyeWorld[3].xyz;
   float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005838))));
   vec3 pos=observer+ray*(1.35+stride*noise);
   vec3 delta=ray*stride;
   vec3 lightPos=(lightProjection*vec4(pos,1.)).xyz;
   vec3 lightStep=mat3(lightProjection)*delta;
   vec2 sum=vec2(0.);
   for(int i=0;i<24;i++){
     if(float(i)>=steps)break;
     float height=1./(1.+max(0.,pos.y-1.)*.063);
     float hazeBand=.93+.07*sin(dot(pos,vec3(.132,.74,.181))-seconds*.33);
     sum+=vec2(1.,airLight(lightPos))*height*hazeBand;
     pos+=delta; lightPos+=lightStep;
   }
   float cosine=max(0.,dot(ray,sunDir));
   float phase=.24+.8*pow(cosine,5.)+4.*pow(cosine,38.);
   float opacity=1.-exp(-density*stride*sum.x);
   vec3 illumination=haze*.46+lamp*phase*sum.y/max(.001,sum.x);
   gl_FragColor=vec4(illumination*opacity,opacity);
 }`
const diffuse=`
 varying vec2 uvScreen;
 uniform sampler2D source;
 uniform vec2 delta;
 uniform bool isolate;
 vec3 sampleAt(vec2 uv){
   vec3 pixel=texture2D(source,uv).rgb;
   if(!isolate)return pixel;
   float light=max(pixel.r,max(pixel.g,pixel.b));
   return pixel*smoothstep(.52,1.92,light)*min(1.,9./max(.01,light));
 }
 void main(){
   vec3 s=sampleAt(uvScreen)*.227027;
   s+=.316216*(sampleAt(uvScreen-delta*1.384615)+sampleAt(uvScreen+delta*1.384615));
   s+=.070270*(sampleAt(uvScreen-delta*3.230769)+sampleAt(uvScreen+delta*3.230769));
   gl_FragColor=vec4(s,1.);
 }`
const densities=[.00108,.0012,.00204,.00173,.00412,.00081]
export function aerial(renderer,shared){
 const makeRT=()=>new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false})
 const air=makeRT(),horizontal=makeRT(),glow=makeRT()
 const u={depthImage:shared.depthImage,lens:shared.lens,lightProjection:{value:null},
    eyeWorld:{value:null},sunDepth:{value:null},sunDir:{value:new T.Vector3()},
    haze:{value:null},lamp:{value:new T.Color()},density:{value:0},seconds:{value:0},steps:{value:24}}
 const b={source:{value:null},delta:{value:new T.Vector2()},isolate:{value:true}}
 const shader=(uniforms,fragmentShader)=>new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false})
 const rayPass=shader(u,scatter),filter=shader(b,diffuse)
 const scene=new T.Scene(),screen=new T.Mesh(new T.PlaneGeometry(2,2),rayPass)
 screen.frustumCulled=false;scene.add(screen)
 shared.mist={value:air.texture};shared.glow={value:glow.texture}
 return (cam,world,eye,sky,seconds,quality)=>{
   const w=Math.ceil(shared.screenSize.value.x/(quality===2?4:6)),h=Math.ceil(shared.screenSize.value.y/(quality===2?4:6))
   const sun=sky.sun
   u.eyeWorld.value=eye.matrixWorld
   u.lightProjection.value=sun.shadow.matrix
   u.sunDepth.value=sun.shadow.map.texture
   u.sunDir.value.subVectors(sun.position,sun.target.position).normalize()
   u.density.value=densities[sky.index]
   u.haze.value=world.fog.color
   u.lamp.value.copy(sun.color).multiplyScalar(sun.intensity*.245)
   u.seconds.value=seconds;u.steps.value=quality===2?24:13
   for(const target of [air,horizontal,glow])target.setSize(w,h)
   screen.material=rayPass
   renderer.setRenderTarget(air);renderer.render(scene,cam)
   screen.material=filter
   b.source.value=shared.frameImage.value;b.delta.value.set(1/w,0);b.isolate.value=true
   renderer.setRenderTarget(horizontal);renderer.render(scene,cam)
   b.source.value=horizontal.texture;b.delta.value.set(0,1/h);b.isolate.value=false
   renderer.setRenderTarget(glow);renderer.render(scene,cam)
 }
}
