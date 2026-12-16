import * as T from 'three'

// Upload the real map buffers before accepting input. A single triangle per
// batch is sufficient to bind all attributes, including the far field plots.
export function primeMap(renderer,scene,camera){
 const staging=new T.WebGLRenderTarget(16,9,{type:T.HalfFloatType,samples:Math.min(4,renderer.capabilities.maxSamples)})
 const previous=renderer.getRenderTarget()
 const storage=new Map(),nodes=[]
 const started=performance.now()
 try{
   for(const object of scene.children){
     const g=object.geometry
     if(!g||!object.material)continue
     nodes.push([object,object.visible,object.frustumCulled,object.count])
     object.visible=true;object.frustumCulled=false
     if(object.isInstancedMesh&&object.count>1)object.count=1
     if(storage.has(g))continue
     storage.set(g,[g.drawRange.start,g.drawRange.count,g.instanceCount])
     if(g.isInstancedBufferGeometry&&g.instanceCount>1)g.instanceCount=1
     g.setDrawRange(0,3)
   }
   renderer.setRenderTarget(staging)
   renderer.render(scene,camera)
   // Wait on a tiny target once at loading time, never in the driving loop.
   const gl=renderer.getContext()
   gl.finish()
   return {batches:nodes.length,buffers:storage.size,geometry:renderer.info.memory.geometries,ms:Math.round(performance.now()-started)}
 }finally{
   for(const [g,[start,count,n]] of storage){
     g.setDrawRange(start,count)
     if(g.isInstancedBufferGeometry)g.instanceCount=n
   }
   for(const [o,visible,cull,n] of nodes){
     o.visible=visible;o.frustumCulled=cull
     if(o.isInstancedMesh)o.count=n
   }
   renderer.setRenderTarget(previous)
   staging.dispose()
 }
}
