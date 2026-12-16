// UltraDrive's keyboard, gearbox and arcade assist laws, integrated in the
// road plane. Meridian uses -Z forward, positive yaw to the driver's left.
import {abs,max,min,clamp,drift,sin,cos,PI,mix} from './atlas.js'

const deg=PI/180,G=9.81,base=2.82143,lock=34*deg
const ratios=[0,3.25,2.25,1.68,1.32,1.08,.90]
const torque=[300,300,342,380,440,490,530,560,585,600,605,600,585,560,530,490,440]
const approach=(a,b,rate,h)=>a+clamp(b-a,-rate*h,rate*h)
const rpmFactor=3.9*30/(PI*.331)

export function resetDrive(c){
 Object.assign(c,{input:0,gas:0,pedal:0,brakeLoad:0,handbrake:false,steer:0,braking:false,rpm:900,gear:1,shift:0,
   slip:0,yawRate:0,drifting:false,driftDir:0,slideTime:0,flip:0,closed:0,grip:1,
   nitro:c.nitro??1,nitroActive:0,boosting:false,lateralG:0,longitudinalG:0})
}

function engine(c,dt,u,reverse){
 c.shift=max(0,c.shift-dt/.14)
 if(reverse){c.gear=-1;c.shift=0}
 else if(c.gear<1)c.gear=1
 const shaft=u*rpmFactor
 if(!reverse&&c.shift===0){
   const rev=shaft*ratios[c.gear]
   if(c.gear<6&&rev>=7350){c.gear++;c.shift=1}
   else if(c.gear>1&&rev<(c.gas>.7?4800:3300)&&shaft*ratios[c.gear-1]<7150)c.gear--
 }
 const ratio=reverse?3.1:ratios[c.gear]
 const target=clamp(max(900+2400*c.gas,shaft*ratio),900,7600)
 c.rpm=drift(c.rpm,target,c.shift>0?22:13,dt)
 const q=c.rpm/500,i=Math.floor(q)
 const thrust=mix(torque[i],torque[i+1],q-i)*ratio*3.9*.9/(.331*1850)
 return reverse?-7*clamp((17-u)/5):(min(7,thrust)+4*clamp(1-u/56))*(1-.66*sin(c.shift*PI))
}

function driftState(c,h,hand,u){
 if(!c.drifting){
   if(hand&&c.speed>12&&(abs(c.input)>.15||abs(c.slip)>.1)){
     c.drifting=true;c.driftDir=Math.sign(abs(c.input)>.15?c.input:c.slip)
     c.slideTime=c.closed=c.flip=0;c.yawRate+=c.driftDir
   }
 }else{
   c.slideTime+=h
   c.flip=-c.input*c.driftDir>.85&&c.gas>.5?c.flip+h:0
   if(c.flip>=.22){c.driftDir*=-1;c.slideTime=c.closed=c.flip=0}
   c.closed=!hand&&c.slideTime>.5&&abs(c.slip)<10*deg?c.closed+h:0
   if(u<6||c.speed<=0||c.closed>=.15){c.drifting=false;c.driftDir=0}
 }
 const hold=hand?1:max(0,c.input*c.driftDir)
 c.grip+=((c.drifting?.2+.4*(1-hold):1)-c.grip)*min(1,h*(c.drifting?25:3/.55))
}

function handling(c,h,u,hand,grip){
 const high=clamp((u-20)/25),allow=mix(5.5,.8,high)*deg
 const angle=min(lock,.9*G*base/max(1,u*u)+allow)
 const axleSlip=clamp((abs(c.slip)-.06)/.18)
 c.steer=clamp(c.drifting?-.85*c.slip+c.input*lock*.2:c.input*angle-.8*c.slip*axleSlip,-lock,lock)
 let pathRate
 if(c.drifting){
   const into=max(0,c.input*c.driftDir),counter=max(0,-c.input*c.driftDir)
   const held=hand?1:into,drive=hand?1:c.gas*into
   const target=((mix(6,30,drive)*held+18*into)*(1-counter)+(hand?8:0))*deg
   const g=mix(.4,mix(mix(.9,1.7,c.gas),2.8,into),held*(1-counter))
   pathRate=c.driftDir*g*G/max(10,u)
   c.yawRate+=h*clamp(26*(c.driftDir*target-c.slip)+8*(pathRate-c.yawRate),-12,12)
 }else{
   const recovery=clamp((c.grip-.2)/.8)
   const assist=clamp((c.speed-8)/12)*recovery
   // Project the wide front axle's scrub onto the bicycle model.
   const geometric=c.speed*Math.tan(c.steer)/base*(1-.25*clamp(u/5))
   const cornerLimit=grip*G/max(u,1)
   const tyre=clamp(geometric,-cornerLimit,cornerLimit)
   const aim=c.input*min(u*Math.tan(lock)/base,2.3*G/max(1,u))
   const torque=clamp((aim-c.yawRate)*7,-6,6)
   c.yawRate+=h*((tyre-c.yawRate)*12*(1-assist)+torque*assist)
   const gripRate=4.5*assist+9*(1-assist)
   pathRate=c.yawRate+c.slip*(gripRate*recovery+(1-recovery)/.35)
 }
 c.slip=clamp(c.slip+h*(c.yawRate-pathRate),-1.2,1.2)
 c.lateralG=drift(c.lateralG,pathRate*c.speed/G,8,h)
}

// Hanami's throttle/road interlock and spool response with UltraDrive's tank,
// recharge and top-speed taper. Holding a spent tank must not pulse the boost.
function boost(c,h,held,onRoad){
 c.boosting=held&&onRoad&&!c.braking&&c.speed>1&&c.speed<95&&c.gas>.15&&c.nitro>0
 c.nitroActive=drift(c.nitroActive,+c.boosting,c.boosting?10:7,h)
 if(c.nitroActive<.001)c.nitroActive=0
 if(!c.boosting){
   if(!held&&c.nitroActive<.1)c.nitro=min(1,c.nitro+.07*h)
   return 0
 }
 const burn=min(c.nitro,.22*h)
 c.nitro=max(0,c.nitro-burn)
 return 5.5*c.nitroActive*(burn/(.22*h))*clamp((95-c.speed)/15)
}

export function stepDrive(c,h,turn,gas,back,hand,surface,wet,nitro=false){
 const u=abs(c.speed),fast=clamp(u/38),rough=surface!=='road'
 const rise=4.6-1.8*fast,release=6.5-1.5*fast
 c.input=approach(c.input,turn,!turn?release:turn*c.input<0?release+rise:rise,h)
 const braking=gas&&c.speed<-.32||back&&c.speed>.32||gas&&back
 const reverse=back&&!gas&&!braking||c.speed<-.32
 c.gas=approach(c.gas,+(!!(gas||back)&&!braking),gas||back?5:9,h)
 c.pedal=approach(c.pedal,+braking,12,h)
 c.braking=!!(hand||braking||c.pedal>.05)
 c.handbrake=!!hand
 c.brakeLoad=braking&&!hand?c.pedal:0
 driftState(c,h,hand,u)
 const grip=(rough?.99:1.25)*(1-.10*wet)
 const power=engine(c,h,u,reverse)
 const drag=.5*1.225*.76*u*u/1850+.012*G
 const coast=(c.gas<.05&&c.pedal<.05?1:0)*clamp(u/4)
 const surfaceLoss=rough?1.32+.19*u:0
 const slide=c.drifting?6*abs(sin(c.slip))+(hand?1.5:0):0
 const brake=hand?(c.drifting?6.4:10.9):c.pedal*(grip*G+7*clamp(u/4))
 const extra=boost(c,h,nitro,!rough)
 const before=c.speed
 const speed=before+(braking||hand?0:power*c.gas+extra)*h
 c.speed=Math.sign(speed)*max(0,abs(speed)-(drag+coast+surfaceLoss+slide+brake)*h)
 c.longitudinalG=drift(c.longitudinalG,clamp((c.speed-before)/(h*G),-2,1.3),9,h)
 handling(c,h,u,hand,grip)
}
