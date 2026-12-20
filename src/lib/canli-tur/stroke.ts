import type {Snapshot} from "./document";
type Mark=Snapshot["annotations"][number];
type Point=Mark["anchor"]["world"];
export function stroke(kind:Mark["kind"],a:Mark["anchor"],b:Point):Point[]{
 const p=a.world;
 const dx=b[0]-p[0],dy=b[1]-p[1],dz=b[2]-p[2];
 const distance=Math.hypot(dx,dy,dz);
 const horizontal=Math.abs(a.normal[2])>0.5;
 if(kind==="circle"){
  if(horizontal){
   const sign=a.normal[2]>=0?1:-1;
   return Array.from({length:49},(_,i)=>{
    const t=i*Math.PI/24;
    return [p[0]+Math.cos(t)*distance,p[1]+Math.sin(t)*distance*sign,p[2]];
   });
  }
  return Array.from({length:49},(_,i)=>{
   const t=i*Math.PI/24,r=Math.cos(t)*distance;
   return [p[0]+a.normal[1]*r,p[1]-a.normal[0]*r,p[2]+Math.sin(t)*distance];
  });
 }
 if(kind==="arrow"&&distance>0){
  const k=Math.min(.25,.1/distance);
  if(horizontal){
   const wing=(sign:number):Point=>[
    b[0]-k*dx-sign*k*dy*.5,
    b[1]-k*dy+sign*k*dx*.5,
    b[2]-k*dz
   ];
   return [p,b,wing(1),b,wing(-1)];
  }
  const wing=(sign:number):Point=>[
   b[0]-k*dx+sign*k*a.normal[1]*dz*.5,
   b[1]-k*dy-sign*k*a.normal[0]*dz*.5,
   b[2]-k*dz+sign*k*(a.normal[0]*dy-a.normal[1]*dx)*.5
  ];
  return [p,b,wing(1),b,wing(-1)];
 }
 return [p,b];
}
