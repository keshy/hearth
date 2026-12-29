# Fills the cracks in the asphalt photo with clean tarmac from nearby. Run once, after build_sky.py.
from PIL import Image
import numpy as np
from scipy import ndimage as N
from pathlib import Path
P=str(Path(__file__).resolve().parents[2]/"site/racing/assets/tex")+"/"
a=np.asarray(Image.open(P+"asphalt.jpg").convert("RGB")).astype(float); n=np.asarray(Image.open(P+"asphalt_n.jpg").convert("RGB")).astype(float)
n0=n; s=a.shape[0]
if n.shape[0]!=s: n=np.asarray(Image.fromarray(n.astype("uint8")).resize((s,s))).astype(float)
for sh in ((0.2,.13),(0.31,.4),(-.17,.27)):
    L=a.mean(2); b=N.gaussian_filter(L,2.2,mode="wrap"); bg=N.gaussian_filter(L,60,mode="wrap")
    m=(b<bg*0.80); m=N.binary_opening(m,iterations=1); m=N.binary_dilation(m,iterations=9); k=N.gaussian_filter(m.astype(float),3,mode="wrap")[...,None]
    d=(int(sh[1]*s),-int(sh[0]*s)); print("healed %.3f"%m.mean()); a=a*(1-k)+np.roll(a,d,(0,1))*k; n=n*(1-k)+np.roll(n,d,(0,1))*k
# even out the broad stains so the repeat doesn't show
L=N.gaussian_filter(a,(50,50,0),mode="wrap"); a=a/L*a.mean((0,1))
Image.fromarray(a.clip(0,255).astype("uint8")).save(P+"asphalt.jpg",quality=86); Image.fromarray(n.clip(0,255).astype("uint8")).resize(n0.shape[1::-1]).save(P+"asphalt_n.jpg",quality=84)
