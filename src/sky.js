import * as T from 'three'

// Radiance panoramas use azimuth atan(z,x). Align their measured peaks
// with the shadow caster and render the same sky in all reflection passes.
const peaks=[[.51235,.405],[.70870,.082835],[.57371,.22089]]
const discs=[.228,2.65,1.86,0,0,0]
const haze=[.92,.54,.85,1.65,2.5,.73]
export function makeSky(scene,maps){
 const u={
   dome:{value:maps[0]},axis:{value:new T.Vector2()},towards:{value:new T.Vector3()},
   horizonTint:{value:new T.Color()},strength:{value:1},discPower:{value:0},
   humidity:{value:1},clock:{value:0},sunTint:{value:new T.Color()}
 }
 const sky=new T.Mesh(new T.SphereGeometry(1,48,24),new T.ShaderMaterial({
   side:T.BackSide,depthWrite:false,uniforms:u,
   vertexShader:`
     varying vec3 skyDirection;
     void main(){
       skyDirection=position;
       vec4 projected=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
       gl_Position=projected.xyww;
     }`,
   fragmentShader:`
     #include <common>
     varying vec3 skyDirection;
     uniform sampler2D dome;
     uniform vec2 axis;
     uniform vec3 towards,horizonTint,sunTint;
     uniform float discPower,strength,humidity,clock;
     void main(){
       vec3 d=normalize(skyDirection);
       vec3 sampleDir=vec3(dot(d.xz,vec2(axis.x,-axis.y)),d.y,d.x*axis.y+d.z*axis.x);
       vec2 uv=equirectUv(sampleDir);
       uv.y=max(.501,uv.y);
       vec3 radiance=texture2D(dome,uv).rgb*strength;
       vec2 drift=vec2(.000092*clock,.0017*sin(clock*.021));
       vec3 wisp=texture2D(dome,vec2(fract(uv.x+.26+drift.x),clamp(.536+(uv.y-.5)*1.61+drift.y,.5,.985))).rgb;
       float cloud=dot(wisp,vec3(.24,.62,.14))*strength;
       radiance*=clamp(.886+.19*cloud,.8,1.13);
       float edge=smoothstep(-.065,.23+humidity*.055,d.y);
       vec3 mist=horizonTint*(1.+.36*max(0.,d.y));
       vec3 sky=mix(mist,radiance,.23+.77*edge);
       float cosine=max(0.,dot(d,towards));
       float disk=1.-smoothstep(.0041,.0064,length(d-towards));
       float glare=pow(cosine,22.)*.174+pow(cosine,196.)*.54+pow(cosine,3500.)*1.85;
       sky+=sunTint*discPower*(disk*17.+glare)*smoothstep(-.08,.07,d.y);
       gl_FragColor=vec4(sky,1.);
       #include <tonemapping_fragment>
       #include <colorspace_fragment>
     }`
 }))
 sky.frustumCulled=false;sky.renderOrder=900;sky.name='Kitano / cloud vault'
 scene.add(sky)
 return {select(p,i){
   const [az,elevation]=peaks[p.file],a=az-p.angle,c=Math.cos(elevation)
   u.dome.value=maps[p.file]
   u.axis.value.set(Math.cos(p.angle),Math.sin(p.angle))
   u.towards.value.set(Math.cos(a)*c,Math.sin(elevation),Math.sin(a)*c)
   u.horizonTint.value.set(p.fog)
   u.sunTint.value.set(p.light)
   u.strength.value=p.sky;u.discPower.value=discs[i];u.humidity.value=haze[i]
   return u.towards.value
 },update(time){u.clock.value=time}}
}
