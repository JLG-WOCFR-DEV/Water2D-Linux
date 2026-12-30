# Light at depth d under a rippled surface of depth D, by rays; how well does each reading of the floor's map predict it?
import numpy as np
rng=np.random.default_rng(1); L=0.4; N=2400; M=200
x=(np.arange(N)+.5)/N*L; X,Z=np.meshgrid(x,x,indexing='ij')
sun=np.array([0.45,0.8,0.25]); sun/=np.linalg.norm(sun); eta=1/1.333
def surface(slope,lo,hi):
    sx=np.zeros_like(X); sz=np.zeros_like(X)
    for _ in range(14):
        lam=np.exp(rng.uniform(np.log(lo),np.log(hi))); a=rng.uniform(0,2*np.pi); k=2*np.pi/L*np.round(L/lam*np.array([np.cos(a),np.sin(a)]))
        ph=k[0]*X+k[1]*Z+rng.uniform(0,2*np.pi); s=slope/np.sqrt(7)*np.cos(ph); kk=np.linalg.norm(k)+1e-9; sx+=s*k[0]/kk; sz+=s*k[1]/kk
    return sx,sz
def bend(sx,sz):
    n=np.stack([-sx,np.ones_like(sx),-sz]); n/=np.linalg.norm(n,axis=0); i=-sun
    c=-(i[0]*n[0]+i[1]*n[1]+i[2]*n[2]); t=np.sqrt(1-eta**2*(1-c*c)); r=eta*i[:,None,None]+(eta*c-t)*n
    return r
def light(r,d):
    px=(X+r[0]/-r[1]*d)%L; pz=(Z+r[2]/-r[1]*d)%L
    h,_,_=np.histogram2d(px.ravel(),pz.ravel(),bins=M,range=[[0,L],[0,L]]); h=h/h.mean()
    k=np.exp(-np.linspace(-2,2,5)**2/2); k/=k.sum()
    for ax in (0,1): h=sum(np.roll(h,s-2,ax)*k[s] for s in range(5))
    return h
flat=bend(np.zeros((1,1)),np.zeros((1,1)))[:,0,0]
def shift(h,dist): # floor map read along the flat ray, dist m further down
    o=flat[[0,2]]/-flat[1]*dist/L*M; k=np.fft.fftfreq(M)
    return np.fft.ifft2(np.fft.fft2(h)*np.exp(2j*np.pi*(k[:,None]*o[0]+k[None,:]*o[1]))).real
corr=lambda a,b:np.corrcoef(a.ravel(),b.ravel())[0,1]; rms=lambda a,b:np.sqrt(((a-b)**2).mean())
print('slope waves  d/D  contrast(true) | rms error, correlation: same xz | along the ray | + first-order focus | none(1)| slices 4')
for D in (0.12,):
  for slope,lo,hi in ((0.03,.03,.1),(0.07,.03,.1),(0.12,.03,.1),(0.07,.08,.2)):
    r=bend(*surface(slope,lo,hi)); F=light(r,D); S={k:light(r,D*k/4) for k in range(1,5)}; S[0]=np.ones_like(F)
    for t in (.9,.75,.5,.25,.12):
        T=light(r,D*t); A=shift(F,D*(1-t)); B=1/(1+t*(1/np.maximum(A,.02)-1))
        k=min(int(t*4),3); f=t*4-k; C=(1-f)*shift(S[k],D*(k/4-t)) + f*shift(S[k+1],D*((k+1)/4-t))
        print(f'{slope:.2f} {lo}-{hi}  {t:.2f}  {T.std():.2f} | '+' | '.join(f'{rms(T,q):.2f} {corr(T,q):+.2f}' for q in (F,A,B))+f' | {rms(T,1):.2f} | {rms(T,C):.2f} {corr(T,C):+.2f}   mean {B.mean():.2f}')
