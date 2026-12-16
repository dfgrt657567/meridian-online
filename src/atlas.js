// Kitano valley. One unit = one metre. North is -Z, east is +X.
export const {PI,sin,cos,abs,min,max,hypot,floor}=Math
export const clamp=(x,a=0,b=1)=>min(b,max(a,x))
export const mix=(a,b,f)=>a+(b-a)*f
export function smooth(a,b,x){const t=clamp((x-a)/(b-a)); return t*t*(3-2*t)}
export function rand(seed){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)}
export const drift=(x,y,t,dt)=>mix(x,y,1-Math.exp(-dt*t))
export const angle=(a,b)=>Math.atan2(sin(b-a),cos(b-a))
export const avenues=[-480,-360,-240,-120,0,120,240,360,480]
export const streets=Array.from({length:9},(_,i)=>-1360+i*128)
export const cross=[-1360,-336,480,1520]
export const city=(x,z)=>abs(x)<512&&z< -317&&z> -1380
export const bend=z=>z>=960||z<=-290?0:68*smooth(960,588,z)-113*smooth(537,38,z)+45*smooth(22,-288,z)
export const mainWidth=z=>5.35+4.65*smooth(260,-310,z)
export const outer=(z,side)=>side*780+sin(z*.005)*40+sin(z*.009+.47)*23
export const spot=(x,z)=>city(x,z)?(z< -924?'Shinmachi':z< -588?'Kitano Center':'East Line'):abs(x)>622?(x>0?'Asahi Pass':'Rice Fields'):z>972?'Aoyama Farm':z>410?'Kasumi Valley':z>70?'Cedar Grove':z> -335?'North Highway':'Kitano Hills'
export const depots=[
 ['Aoyama Farm',16,1100,PI*.5],
 ['Kasumi Valley',bend(792)-2.46,792,-.258],
 ['North Highway',bend(35)-2.46,35,.018],
 ['East Line',-2.05,-366,0],
 ['Kitano Center',-2.05,-786,0],
 ['Shinmachi',-148,-973.6,PI*.5],
 ['Asahi Pass',outer(193,1)-2.24,193,.07]
]
const hash=(x,z)=>{let i=Math.imul(x,312857)^Math.imul(z,179424673);i=Math.imul(i^(i>>>13),0x5bd1e995);return ((i^(i>>>15))>>>0)/4294967296}
export function noise(x,z){
 const i=floor(x),k=floor(z),a=smooth(0,1,x-i),b=smooth(0,1,z-k)
 return mix(mix(hash(i,k),hash(i+1,k),a),mix(hash(i,k+1),hash(i+1,k+1),a),b)
}
export function field(x,z){
 if(z< -280||z>1490||x< -697||x>bend(z)-30)return false
 return abs(z-480)>22&&abs((x+1700)%94-47)<41&&abs((z+670)%148-74)<68
}
export function roadInfo(x,z){
 const u=abs(x),r=abs(x-bend(z))
 let d=z< -1360||z>1520?1e4:r-mainWidth(z)
 if(z>=-1360&&z<=1520)d=min(d,abs(x-outer(z,x<0?-1:1))-4.45)
 if(x>=outer(z,-1)-4.4&&x<=outer(z,1)+4.4)for(const t of cross)d=min(d,abs(z-t)-(t<0?7:4.35))
 if(z>=-1360&&z<=-336&&u<490)d=min(d,abs(x-Math.round(x/120)*120)-5.1)
 if(u<=480&&z< -332&&z> -1365){
  let t=Math.round((z+1360)/128)*128-1360
  d=min(d,abs(z-t)-(t===-976||t===-592?9:6.15))
 }
 return d
}
export const lot=(x,z)=>x>4.8&&x<76&&abs(z-1100)<(x<28?3.98+max(0,10-x)*.46:12.7) ||x>10&&x<32&&z>1103&&z<1111.8
const farm=(x,z)=>x>-8&&x<113&&z>1055&&z<1142
function relief(x,z){
 const u=x-bend(z),outerR=max(abs(x)-948,abs(z)-1620)
 let m=16+202*noise(x*.0025,z*.003)+62*noise(x*.009,z*.008)+10*noise(x*.038,z*.031)
 const far=smooth(-6,450,outerR)
 if(far===1)return m
 const w=smooth(30,186,u)*smooth(18,126,abs(z-480))*smooth(-310,50,z)*smooth(1500,1340,z)
 const y= w*(8+52*noise(x*.007+3,z*.006)+5*noise(x*.03,z*.029))*smooth(93,164,Math.hypot(x*.85,(z-1100)*1.28))*smooth(108,270,abs(u-797))
 const f=smooth(21,81,roadInfo(x,z))*smooth(38,186,max(abs(x)-500,z+330,-1388-z))
 return mix((y+smooth(430,648,-x)*23*noise(x*.016,z*.012)+noise(x*.012,z*.013)*1.55)*f,m,far)
}
const step=5,halfW=280,halfH=380,nx=halfW*2+1,nz=halfH*2+1
function makeSurface(){
 const heights=new Float32Array(nx*nz)
 for(let j=0;j<nz;j++)for(let i=0;i<nx;i++)heights[j*nx+i]=relief((i-halfW)*step,(j-halfH)*step)
 function height(x,z){
  const s=clamp(x/step+halfW,0,nx-1.001),t=clamp(z/step+halfH,0,nz-1.001)
  const i=floor(s),j=floor(t),a=s-i,b=t-j,k=j*nx+i,v=heights
  return a+b<=1?v[k]*(1-a-b)+v[k+1]*a+v[k+nx]*b:v[k+nx+1]*(a+b-1)+v[k+1]*(1-b)+v[k+nx]*(1-a)
 }
 return {heights,nx,nz,step,height}
}
function spatial(){
 const cells=new Map(),key=(x,z)=>floor(x/16)+floor(z/16)*2048
 function block(x,z,w,d,yaw=0,h=5){
  const c=cos(yaw),s=sin(yaw),o={x,z,w:w/2,d:d/2,c,s,h}
  const dx=abs(c)*w*.5+abs(s)*d*.5+3.3,dz=abs(c)*d*.5+abs(s)*w*.5+3.3
  for(let a=floor((x-dx)/16);a<=floor((x+dx)/16);a++)for(let b=floor((z-dz)/16);b<=floor((z+dz)/16);b++){
    const k=a+b*2048
    if(!cells.has(k))cells.set(k,[])
    cells.get(k).push(o)
  }
 }
 function blocked(x,z,r=.31,y=0){
  if(abs(x)+r>1340||abs(z)+r>1840)return true
  const cell=cells.get(key(x,z))
  if(!cell)return false
  for(let i=0;i<cell.length;i++){
   const o=cell[i],dx=x-o.x,dz=z-o.z
   if(y>o.h)continue
   const a=max(0,abs(dx*o.c-dz*o.s)-o.w),b=max(0,abs(dx*o.s+dz*o.c)-o.d)
   if(a*a+b*b<r*r)return true
  }
  return false
 }
 return {block,blocked}
}
export function makeWorld(){
 const W={...spatial(),...makeSurface(),buildings:[],trees:[],hedges:[],roads:[]},random=rand(9814)
 function build(type,x,z,w,d,h,yaw=0){
   const y=W.height(x,z)+(city(x,z)?.128:0)
   W.buildings.push({type,x,z,w,d,h,yaw,y,seed:Math.floor(1e6*random())});W.block(x,z,w,d,yaw,h)
 }
 function hedge(x,z,w,d,h=1){
   W.hedges.push([x,z,w,d,0,h]);W.block(x,z,w,d,0,h)
 }
 build('greenhouse',35,1087.7,6.2,29,3.4,-PI/2)
 build('shed',16.3,1088.6,5.4,6.6,2.29,-PI/2)
 build('market',69,1096,17,8,4.65,-PI/2)
 build('house',80,1110,10,8.8,7.15,-PI/2)
 build('house',93,1086,10.5,9,6.2,-PI/2)
 for(let j=0;j<8;j++)for(let i=0;i<8;i++){
   const a=avenues[i],b=a+120,c=streets[j],d=c+128
   const left=a+(a===0?14.8:9.5),right=b-(b===0?14.8:9.5),top=c+13,bottom=d-13
   const park=(i===4&&j===5)||(i===3&&j===2)||(i===6&&j===4)||(i===1&&j===5)
   if(!park){
     const addFace=(axis,at,start,end,yaw)=>{
       const n=Math.max(1,Math.round((end-start)/(24+random()*10)))
       for(let k=0;k<n;k++){
        const mid=mix(start,end,(k+.5)/n),depth=12+random()*10,front=at+(yaw===0||yaw===PI/2?-1:1)*(depth*.5+random()*1.6)
        const t=random(),center=(i>=2&&i<=5&&j<=5),type=(j===7||j===6&&t<.5)?'apartment':t<(center?.28:.082)?'tower':t<.53?'office':t<.77?'apartment':'shop'
        const h=type==='tower'?44+random()*46:type==='office'?18+random()*25:type==='shop'?7.4+random()*6:13+random()*17
        build(type,axis?front:mid,axis?mid:front,(end-start)/n-1-random()*1.5,depth,h,yaw)
       }
     }
     addFace(true,left,top,bottom,-PI/2);addFace(true,right,top,bottom,PI/2)
     addFace(false,top,left+25,right-25,PI);addFace(false,bottom,left+25,right-25,0)
   }else{
    for(let n=0;n<30;n++)W.trees.push([mix(left+6,right-6,random()),mix(top+6,bottom-6,random()),6+random()*9])
   }
   for(const x of [left-2.85,right+2.85]){
    for(let k=0;k<5;k++){
     const z=top+10+20*k
     W.trees.push([x,z,6.2+random()*4.3])
     if(k%2===0)hedge(x,z+5.6,1.04,7,.68)
    }
   }
   for(const z of [top-1.7,bottom+1.7])for(let k=0;k<3;k++) W.trees.push([mix(left,right,(k+.5)/3),z,5.5+random()*5.2])
 }
 for(const z of [1420,1290,960,790,595,435,267,92,-127,-235]){
   const a=bend(z)
   for(let k=0;k<3;k++){
    const x=a-46-random()*22,zz=z+k*25
    if(roadInfo(x,zz)>16)build(k===1?'shed':'house',x,zz,9+random()*4,8, k===1?3.1:5+random()*3,PI/2)
   }
 }
 for(const x of [-537,-555,-429,-315,168,340,487,589])for(const z of [451,1550,-302,-1396]){
   if(roadInfo(x,z)>16)build('house',x,z,11,8,6.3,z===451||z===-1396?0:PI)
 }
 for(let i=0;i<66;i++){
   const x=6+i*1.62,z=1053+random()*14
   W.trees.push([x,z,9+random()*11])
 }
 for(let i=0;i<15;i++)W.trees.push([87+random()*16,1072+i*3.65,10+random()*9])
 for(let i=0;i<21;i++)W.trees.push([11+4*i,1120+random()*9,6+random()*11])
 function road(fn,lo,hi,r,kind){
   const pts=[]
   for(let n=lo;n<hi;n+=4)pts.push([...fn(n),typeof r==='number'?r:r(n)])
   pts.push([...fn(hi),typeof r==='number'?r:r(hi)])
   W.roads.push({pts,kind})
 }
 road(z=>[bend(z),z],-1367,1524.3,mainWidth,'main')
 for(const s of [-1,1])road(z=>[outer(z,s),z],-1366,1524,4.45,'outer')
 for(const t of cross)road(x=>[x,t],outer(t,-1)-4,outer(t,1)+4,t<0?7:4.35,'cross')
 for(const x of avenues)if(x!==0)road(z=>[x,z],-1360,-336,5.1,'avenue')
 for(const z of streets.slice(1,-1))road(x=>[x,z],-480,480,(z===-976||z===-592)?9:6.15,'street')
 function plant(x,z){
   if(city(x,z)||lot(x,z))return 0
   const r=roadInfo(x,z)
   if(r<.15)return 0
   if(farm(x,z)){
     if(z<1070||z>1133)return 2
     if((x>12&&x<53&&z<1094&&z>1080)||(x>56&&z>1074&&z<1119))return 0
     return 1
   }
   if(r<5)return 1
   if(r<12||(r<90&&W.blocked(x,z,.8)))return r<12?1:0
   if(x<bend(z)&&x> -699&&z> -285&&z<1495)return 1
   return x>0&&z<950&&z> -290&&x<365?3:2
 }
 W.plant=plant
 W.land=(x,z)=>roadInfo(x,z)<.09?'road':lot(x,z)?'gravel':city(x,z)?'city':'grass'
 W.floor=(x,z)=>{
   const h=W.height(x,z)
   if(abs(x)>=480||z<=-1360||z>=-336)return h
   const a=Math.round(x/120)*120,b=Math.round((z+1360)/128)*128-1360
   const dx=abs(x-a)-(a===0?10:5.1),dz=abs(z-b)-(b===-976||b===-592?9:b===-1360||b===-336?7:6.15)
   return dx>0&&dz>0&&dx+dz>=2?h+.128:h
 }
 return W
}

