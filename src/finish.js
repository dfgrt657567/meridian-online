import * as T from 'three'
import {aerial} from './air.js'

// Screen-space contact shading. Keep the interface separate from the HDR image.
export function finish(renderer){
 const gl=renderer.getContext(),size=new T.Vector2()
 const scene=new T.Scene(),cam=new T.Camera()
 const options=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.RGBA16F,gl.SAMPLES)
 const msaa=Array.from(options||[]).find(n=>n>0&&n<=4)||0
 const depth=new T.DepthTexture(1,1,T.UnsignedIntType)
 const target=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,samples:msaa,depthTexture:depth})
 const speedTarget=new T.Vector3()
 const u={
   frameImage:{value:target.texture},depthImage:{value:depth},lens:{value:new T.Vector4()},
   screenSize:{value:size},velocity:{value:0},cabin:{value:0},nitrous:{value:0},
   viewToCar:{value:new T.Matrix4()},focusUV:{value:new T.Vector2()},taps:{value:10}
 }
 const atmosphere=aerial(renderer,u)
 const mat=new T.ShaderMaterial({
    uniforms:u,depthTest:false,depthWrite:false,
    vertexShader:`
      varying vec2 uvScreen;
      void main(){
        uvScreen=position.xy*.5+.5;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader:`
      varying vec2 uvScreen;
      uniform sampler2D frameImage,depthImage,mist,glow;
      uniform vec4 lens;
      uniform vec2 screenSize;
      uniform float velocity,cabin,nitrous;
      uniform int taps;
      uniform vec2 focusUV;
      uniform mat4 viewToCar;
      // As in Hanami, mask the moving chassis by reconstructing each
      // visible surface in body coordinates, including the widebody wing.
      bool body(vec3 p){
        vec3 q=(viewToCar*vec4(p,1.)).xyz;
        return abs(q.x)<1.19&&abs(q.z)<2.61&&q.y>-.006&&q.y<1.62;
      }
      vec3 point(vec2 coord){
        float z=texture2D(depthImage,coord).r;
        float d=lens.z/max(1.e-7,1.-z*(1.-lens.w));
        return vec3((coord*2.-1.)*lens.xy,-1.)*d;
      }
      float contacts(vec2 uv,vec3 p){
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        float blend=1.-smoothstep(29.,85.,-p.z);
        if(blend<.01)return 1.;
        float radius=min(.84,-p.z*.104);
        vec2 extent=radius/(-p.z*2.*lens.xy);
        float v=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005838))))*6.2832;
        vec2 offset=vec2(cos(v),sin(v));
        float occ=0.;
        for(int i=0;i<14;i++){
          offset=mat2(-.7373689,.67549,-.67549,-.7373689)*offset;
          float s=(float(i)+.74)/14.;
          vec3 d=point(uv+offset*extent*s*s)-p;
          float dist=max(.0001,length(d));
          float fade=1.-smoothstep(.04,1.,dist/radius);
          occ+=max(0.,dot(n,d)/dist-.075)*fade*smoothstep(.00038,.003,dist/radius);
        }
        return max(.49,1.-occ*(.127-.046*cabin)*blend);
      }
      void main(){
        vec2 uv=uvScreen;
        vec3 p=point(uv);
        vec3 col=texture2D(frameImage,uv).rgb;
        float shade=contacts(uv,p);
        vec2 edge=uv-vec2(.5,.56);
        vec2 radial=uv-focusUV;
        vec2 metric=radial*vec2(screenSize.x/screenSize.y,radial.y<0.?.54:1.);
        float amount=velocity*smoothstep(.154,.75,length(metric));
        amount*=1.-smoothstep(35.,160.,-p.z);
        if(amount>.003&&!body(p)&&(cabin<.5||-p.z>1.65)){
          vec2 delta=radial*(.093*amount);
          float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          vec3 acc=col*1.27;
          float weights=1.27;
          for(int i=0;i<10;i++){
            if(i>=taps)break;
            float t=(float(i)+fract(jitter+float(i)*.61803399))/float(taps)-.38;
            vec2 tap=uv+t*delta;
            vec3 v=point(tap);
            if(body(v)||(cabin>.5&&-v.z<1.65))continue;
            float weight=1.-.54*abs(t);
            vec3 sampleColor=textureLod(frameImage,tap,0.).rgb;
            acc+=sampleColor*weight*(1.+.14*nitrous*smoothstep(.72,2.,max(sampleColor.r,sampleColor.b)));
            weights+=weight;
          }
          col=mix(col,acc/weights,smoothstep(.0,.21,amount));
        }
        col*=shade*(1.034-.48*dot(edge,edge));
        vec4 air=texture2D(mist,uv)*smoothstep(1.35,6.2,-p.z);
        col=col*(1.-air.a)+air.rgb+texture2D(glow,uv).rgb*.103;
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        vec3 rgb=gl_FragColor.rgb;
        float grey=dot(rgb,vec3(.2126,.7152,.0722));
        rgb=mix(vec3(grey),rgb,.917);
        rgb+=vec3(.009,.014,.021)*(1.-smoothstep(.055,.46,grey));
        rgb+=vec3(.008,.003,-.004)*smoothstep(.4,.94,grey);
        gl_FragColor.rgb=clamp(rgb*1.034-.015,0.,1.);
      }`
 })
 const quad=new T.Mesh(new T.PlaneGeometry(2,2),mat)
 quad.frustumCulled=false;scene.add(quad)
 return (world,eye,game,quality,sky,time,vehicle,blur=1)=>{
   if(quality===0||!msaa){
     renderer.render(world,eye)
     return
   }
   renderer.getDrawingBufferSize(size)
   target.setSize(size.x,size.y)
   const proj=eye.projectionMatrix.elements
   u.lens.value.set(1/proj[0],1/proj[5],eye.near,eye.near/eye.far)
   const state=game.car,boost=game.driving?(state.nitroActive||0):0
   const velocity=T.MathUtils.smoothstep(Math.abs(state.speed)*3.6,150,225)
   u.velocity.value=game.driving?blur*Math.min(1.25,velocity+.76*boost):0
   u.nitrous.value=boost
   u.taps.value=quality===2?10:6
   u.cabin.value=game.inside?1:0
   renderer.setRenderTarget(target)
   renderer.render(world,eye)
   u.viewToCar.value.copy(vehicle.root.matrixWorld).invert().multiply(eye.matrixWorld)
   speedTarget.set(0,.62,-63).applyMatrix4(vehicle.root.matrixWorld).project(eye)
   u.focusUV.value.set(.5+T.MathUtils.clamp(speedTarget.x*.5,-.28,.28),.5+T.MathUtils.clamp(speedTarget.y*.5,-.17,.18))
   atmosphere(cam,world,eye,sky,time,quality)
   renderer.setRenderTarget(null)
   renderer.render(scene,cam)
 }
}
