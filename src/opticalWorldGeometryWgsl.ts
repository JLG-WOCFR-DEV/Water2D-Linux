/** R31-a isolated world field. Density is not a signed distance. */
export const opticalWorldGeometryWgsl = /* wgsl */ `
struct Params {
  lo:vec4f, step:vec4f, counts:vec4u, kernel:vec4f, solidLo:vec4f, solidHi:vec4f
}
struct Ray {
  origin:vec4f, direction:vec4f
}
struct Result {
  summary:vec4f, traceInfo:vec4f, events:array<vec4f,16>, normals:array<vec4f,16>
}
@group(0) @binding(0) var<uniform> P:Params;
@group(0) @binding(1) var<storage,read> particles:array<vec4f>;
@group(0) @binding(2) var<storage,read> alive:array<u32>;
@group(0) @binding(3) var<storage,read_write> field:array<f32>;
@group(0) @binding(4) var<storage,read> rays:array<Ray>;
@group(0) @binding(5) var<storage,read_write> results:array<Result>;
fn inside(p:vec3f,lo:vec3f,hi:vec3f)->bool {
  return all(p>lo)&&all(p<hi);
}
fn slab(ro:vec3f,rd:vec3f,lo:vec3f,hi:vec3f)->vec2f {
  var a=-1e20;
  var b=1e20;
  for(var axis=0u;axis<3u;axis++){
    if(abs(rd[axis])<1e-15){
      if(ro[axis]<lo[axis]||ro[axis]>hi[axis]){
        return vec2f(1.0,-1.0);
      }
    }
    else {
      let x=(lo[axis]-ro[axis])/rd[axis];
      let y=(hi[axis]-ro[axis])/rd[axis];
      a=max(a,min(x,y));
      b=min(b,max(x,y));
    }
  }
  return vec2f(a,b);
}
fn blocked(a:vec3f,b:vec3f)->bool {
  if(P.solidLo.w==0.0){
    return false;
  }
  if(inside(a,P.solidLo.xyz,P.solidHi.xyz)||inside(b,P.solidLo.xyz,P.solidHi.xyz)){
    return true;
  }
  let s=slab(a,b-a,P.solidLo.xyz,P.solidHi.xyz);
  let m=(max(s.x,0.0)+min(s.y,1.0))*0.5;
  return max(s.x,0.0)<min(s.y,1.0)&&inside(a+(b-a)*m,P.solidLo.xyz,P.solidHi.xyz);
}
fn index(c:vec3u)->u32{
  return c.x+P.counts.x*(c.y+P.counts.x*c.z);
}
@compute @workgroup_size(64) fn build(@builtin(global_invocation_id) gid:vec3u){
  let n=P.counts.x;
  let id=gid.x;
  if(id>=n*n*n){
    return;
  }
  let c=vec3u(id%n,(id/n)%n,id/(n*n));
  let p=P.lo.xyz+P.step.xyz*vec3f(c);
  var d=0.0;
  for(var i=0u;i<P.counts.y;i++){
    if(alive[i]!=0u&&!blocked(particles[i].xyz,p)){
      let v=p-particles[i].xyz;
      let q=max(1.0-dot(v,v)/(P.kernel.x*P.kernel.x),0.0);
      d+=q*q*q;
    }
  }
  field[id]=d/P.kernel.y-P.kernel.z;
}
fn coefficients(c:vec3u)->array<f32,8>{
  let a=field[index(c)];
  let b=field[index(c+vec3u(1,0,0))];
  let d=field[index(c+vec3u(0,1,0))];
  let e=field[index(c+vec3u(1,1,0))];
  let f=field[index(c+vec3u(0,0,1))];
  let g=field[index(c+vec3u(1,0,1))];
  let h=field[index(c+vec3u(0,1,1))];
  let j=field[index(c+vec3u(1,1,1))];
  return array<f32,8>(a,b-a,d-a,f-a,e-b-d+a,g-b-f+a,h-d-f+a,j-e-g-h+b+d+f-a);
}
fn evalCell(c:vec3u,u:vec3f)->f32{
  let a=coefficients(c);
  return a[0]+a[1]*u.x+a[2]*u.y+a[3]*u.z+a[4]*u.x*u.y+a[5]*u.x*u.z+a[6]*u.y*u.z+a[7]*u.x*u.y*u.z;
}
fn cellAt(p:vec3f)->vec3u{
  return vec3u(clamp(floor((p-P.lo.xyz)/P.step.xyz),vec3f(0.0),vec3f(f32(P.counts.x-2u))));
}
fn value(p:vec3f)->f32 {
  let hi=P.lo.xyz+P.step.xyz*f32(P.counts.x-1u);
  if(any(p<P.lo.xyz)||any(p>hi)){
    return -P.kernel.z;
  }
  let c=cellAt(p);
  return evalCell(c,(p-P.lo.xyz)/P.step.xyz-vec3f(c));
}
fn gradient(p:vec3f)->vec3f {
  let c=cellAt(p);
  let u=(p-P.lo.xyz)/P.step.xyz-vec3f(c);
  let a=coefficients(c);
  return vec3f(a[1]+a[4]*u.y+a[5]*u.z+a[7]*u.y*u.z,a[2]+a[4]*u.x+a[6]*u.z+a[7]*u.x*u.z,a[3]+a[5]*u.x+a[6]*u.y+a[7]*u.x*u.y)/P.step.xyz;
}
fn poly(q:vec4f,u:f32)->f32{
  return ((q.w*u+q.z)*u+q.y)*u+q.x;
}
fn restriction(c:vec3u,u:vec3f,v:vec3f)->vec4f{
  let a=coefficients(c);
  let q0=evalCell(c,u);
  let q1=a[1]*v.x+a[2]*v.y+a[3]*v.z+a[4]*(u.x*v.y+v.x*u.y)+a[5]*(u.x*v.z+v.x*u.z)+a[6]*(u.y*v.z+v.y*u.z)+a[7]*(v.x*u.y*u.z+u.x*v.y*u.z+u.x*u.y*v.z);
  let q2=a[4]*v.x*v.y+a[5]*v.x*v.z+a[6]*v.y*v.z+a[7]*(v.x*v.y*u.z+v.x*u.y*v.z+u.x*v.y*v.z);
  return vec4f(q0,q1,q2,a[7]*v.x*v.y*v.z);
}
fn medium(p:vec3f)->f32{
  if(P.solidLo.w!=0.0&&inside(p,P.solidLo.xyz,P.solidHi.xyz)){
    return 2.0;
  }
  let f=value(p);
  if(f==0.0){
    return 3.0;
  }
  return select(0.0,1.0,f>0.0);
}
@compute @workgroup_size(64) fn trace(@builtin(global_invocation_id) gid:vec3u){
  let id=gid.x;
  if(id>=P.counts.z){
    return;
  }
  var out:Result;
  out.summary=vec4f(0.0);
  out.traceInfo=vec4f(0.0);
  let ro=rays[id].origin.xyz;
  let rd=rays[id].direction.xyz;
  let tmax=rays[id].origin.w;
  if(tmax<0.0||abs(length(rd)-1.0)>1e-4){
    out.summary.x=3.0;
    results[id]=out;
    return;
  }
  out.summary.y=medium(ro);
  if(out.summary.y==2.0){
    out.traceInfo.w=1.0;
    results[id]=out;
    return;
  }
  var end=tmax;
  var solidT=-1.0;
  if(P.solidLo.w!=0.0){
    let s=slab(ro,rd,P.solidLo.xyz,P.solidHi.xyz);
    if(s.x>=0.0&&s.x<=end&&s.x<s.y&&inside(ro+rd*((s.x+s.y)*0.5),P.solidLo.xyz,P.solidHi.xyz)){
      solidT=s.x;
      end=s.x;
    }
  }
  let hi=P.lo.xyz+P.step.xyz*f32(P.counts.x-1u);
  let span=slab(ro,rd,P.lo.xyz,hi);
  var t=max(0.0,span.x);
  let stop=min(end,span.y);
  var roots:array<f32,16>;
  var nr=0u;
  var lastRootCell=999u;
  var lastRootFace=false;
  var cells=0u;
  var residual=0.0;
  var status=0.0;
  if(t<stop){
    let start=(ro+rd*t-P.lo.xyz)/P.step.xyz;
    var c=vec3i(floor(start));
    for(var axis=0u;axis<3u;axis++){
      if(rd[axis]<0.0){
        // Negative rays own the lower cell only at an exact face. A seed
        // already below the face must not be decremented a second time.
        c[axis]=i32(ceil(start[axis]))-1;
      }
    }
    c=clamp(c,vec3i(0),vec3i(i32(P.counts.x-2u)));
    for(var iter=0u;iter<192u;iter++){
      cells++;
      var next=vec3f(1e20);
      for(var axis=0u;axis<3u;axis++){
        if(abs(rd[axis])>1e-15){
          let plane=P.lo[axis]+P.step[axis]*f32(c[axis]+select(0,1,rd[axis]>0.0));
          next[axis]=(plane-ro[axis])/rd[axis];
        }
      }
      let finish=min(stop,min(next.x,min(next.y,next.z)));
      let dt=finish-t;
      if(dt>0.0){
        let u=(ro+rd*t-P.lo.xyz)/P.step.xyz-vec3f(c);
        let q=restriction(vec3u(c),u,rd*dt/P.step.xyz);
        if(all(q==vec4f(0.0))){
          status=1.0;
          break;
        }
        var cuts:array<f32,4>;
        cuts[0]=0.0;
        cuts[1]=1.0;
        var nc=2u;
        let coefficientScale=max(abs(q.x),max(abs(q.y),max(abs(q.z),abs(q.w))));
        let derivativeQ=q/coefficientScale;
        let a=3.0*derivativeQ.w;
        let b=2.0*derivativeQ.z;
        let d=derivativeQ.y;
        if(a==0.0){
          if(b!=0.0){
            // Coefficient rounding can split a true interior double root.
            // A scale-relative discriminant bound rejects that ambiguity.
            let critical=-d/b;
            let quadraticDiscriminant=derivativeQ.y*derivativeQ.y-4.0*derivativeQ.z*derivativeQ.x;
            let discriminantError=8.0*1.1920929e-7*(abs(derivativeQ.y*derivativeQ.y)+abs(4.0*derivativeQ.z*derivativeQ.x));
            if(critical>0.0&&critical<1.0&&abs(quadraticDiscriminant)<=discriminantError){status=1.0;break;}

            let r=-d/b;
            if(r>0.0&&r<1.0){
              cuts[nc]=r;
              nc++;
            }
          }
        }
        else{
          let discr=b*b-4.0*a*d;
          if(discr>=0.0){
            let sq=sqrt(discr);
            let stable=-0.5*(b+select(-sq,sq,b>=0.0));
            var r1=stable/a;
            var r2=r1;
            if(stable!=0.0){
              r2=d/stable;
            }
            for(var k=0u;k<2u;k++){
              let r=select(r1,r2,k==1u);
              if(r>0.0&&r<1.0){
                cuts[nc]=r;
                nc++;
              }
            }
          }
        }
        for(var j=1u;j<nc;j++){
          var k=j;
          loop{
            if(k==0u||cuts[k]>=cuts[k-1u]){
              break;
            }
            let tmp=cuts[k];
            cuts[k]=cuts[k-1u];
            cuts[k-1u]=tmp;
            k--;
          }
        }
        for(var j=0u;j<nc;j++){
          if(j>0u&&cuts[j]==cuts[j-1u]){
            continue;
          }
          var root=-1.0;
          let f=poly(q,cuts[j]);
          // A nearly zero extremum with a degenerate world gradient cannot
          // certify an oriented interface. Never publish its rounded roots.
          let evaluationError=16.0*1.1920929e-7*coefficientScale;
          if(j>0u&&j+1u<nc&&abs(f)<=evaluationError&&length(gradient(ro+rd*(t+cuts[j]*dt)))<1e-8){status=1.0;break;}
          if(f==0.0){
            root=cuts[j];
          }
          if(root>=0.0){
            let worldT=t+root*dt;
            if(nr>0u&&worldT!=roots[nr-1u]&&abs(worldT-roots[nr-1u])<=P.kernel.w&&lastRootCell==iter){
              status=1.0;
              break;
            }
            if(nr==0u||(worldT!=roots[nr-1u]&&!(cuts[j]==0.0&&lastRootFace&&iter==lastRootCell+1u&&abs(worldT-roots[nr-1u])<=P.kernel.w))){
              if(nr==16u){
                status=2.0;
                break;
              }
              roots[nr]=worldT;
              nr++;
              lastRootCell=iter;
              lastRootFace=cuts[j]==1.0;
              residual=max(residual,abs(f));
            }
          }
          if(j+1u<nc){
            var l=cuts[j];
            var r=cuts[j+1u];
            var fl=poly(q,l);
            let fr=poly(q,r);
            if(fl*fr<0.0){
              for(var bisection=0u;bisection<24u;bisection++){
                let m=(l+r)*0.5;
                let fm=poly(q,m);
                if(fl*fm<=0.0){
                  r=m;
                }
                else{
                  l=m;
                  fl=fm;
                }
              }
              let rootT=t+(l+r)*0.5*dt;
              if(nr>0u&&abs(rootT-roots[nr-1u])<=P.kernel.w&&lastRootCell==iter){
                status=1.0;
                break;
              }
              if(nr==0u||rootT!=roots[nr-1u]){
                if(nr==16u){
                  status=2.0;
                  break;
                }
                roots[nr]=rootT;
                nr++;
                lastRootCell=iter;
                lastRootFace=false;
                residual=max(residual,abs(poly(q,(l+r)*0.5)));
              }
            }
          }
        }
      }
      if(status!=0.0){
        break;
      }
      t=finish;
      if(t>=stop){
        break;
      }
      for(var axis=0u;axis<3u;axis++){
        if(abs(next[axis]-finish)<=P.kernel.w){
          c[axis]+=select(-1,1,rd[axis]>0.0);
        }
      }
      if(any(c<vec3i(0))||any(c>=vec3i(i32(P.counts.x-1u)))){
        break;
      }
      if(iter==191u){
        status=2.0;
      }
    }
  }
  // Roots are ordered by monotone intervals;
  // Shared cell faces are deduplicated.
  var lengthWater=0.0;
  var previous=0.0;
  var ne=0u;
  for(var j=0u;j<=nr;j++){
    let finish=select(end,roots[min(j,15u)],j<nr);
    if(finish>previous&&value(ro+rd*((previous+finish)*0.5))>0.0){
      lengthWater+=finish-previous;
    }
    if(j<nr){
      let rt=roots[j];
      let before=select(0.0,1.0,value(ro+rd*((previous+rt)*0.5))>0.0);
      let following=select(end,roots[min(j+1u,15u)],j+1u<nr);
      var after=select(0.0,1.0,value(ro+rd*((rt+following)*0.5))>0.0);
      if(abs(following-rt)<=P.kernel.w){
        after=select(0.0,1.0,value(ro+rd*(rt+P.kernel.w*2.0))>0.0);
      }
      if(rt==0.0){
        if(after==0.0){
          previous=rt;
          continue;
        }
      }
      if(solidT>=0.0&&abs(rt-solidT)<=P.kernel.w){
        previous=rt;
        continue;
      }
      let g=gradient(ro+rd*rt);
      let norm=length(g);
      if(norm<1e-8){
        status=1.0;
      }
      out.events[ne]=vec4f(rt,before,after,select(2.0,0.0,before!=after));
      out.normals[ne]=vec4f(-g/max(norm,1e-8),norm);
      ne++;
    }
    previous=finish;
  }
  if(solidT>=0.0){
    if(ne>=16u){
      status=2.0;
    }
    else{
      let p=ro+rd*solidT;
      var n=vec3f(0.0);
      for(var axis=0u;axis<3u;axis++){
        if(abs(p[axis]-P.solidLo[axis])<=P.kernel.w*2.0){
          n[axis]=-1.0;
        }
        if(abs(p[axis]-P.solidHi[axis])<=P.kernel.w*2.0){
          n[axis]=1.0;
        }
      }
      var incidentStart=0.0;
      for(var j=0u;j<nr;j++){
        if(roots[j]<solidT-P.kernel.w){
          incidentStart=roots[j];
        }
      }
      let before=select(0.0,1.0,value(ro+rd*((incidentStart+solidT)*0.5))>0.0);
      out.events[ne]=vec4f(solidT,before,2.0,1.0);
      out.normals[ne]=vec4f(normalize(n),1.0);
      ne++;
    }
  }
  out.summary=vec4f(status,out.summary.y,select(lengthWater,-1.0,status!=0.0),f32(ne));
  out.traceInfo=vec4f(f32(cells),residual,f32(nr),end);
  results[id]=out;
}
`;
