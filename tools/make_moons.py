"""Makes app/moon-full.png and app/moon-new.png, the grey moons on the day ring.

Needs numpy and Pillow, and the lunar map from CesiumJS (Apache-2.0):
  npm pack @cesium/engine   ->   package/Source/Assets/Textures/moonSmall.jpg
  python3 tools/make_moons.py moonSmall.jpg
The near side is projected onto a disc, its contrast raised, and the bright young craters
(Tycho, Copernicus, Kepler, Aristarchus), lost at the map's size, are painted back in.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image,ImageFilter
im=Image.open(sys.argv[1]).convert('L')
OUT=Path(__file__).resolve().parent.parent/'app'
W,H=2048,1024
big=im.resize((W,H),Image.BICUBIC)
M=np.asarray(big.filter(ImageFilter.GaussianBlur(5)),float)/255
S=np.asarray(big.filter(ImageFilter.GaussianBlur(26)),float)/255
n=1152
y,x=np.mgrid[0:n,0:n];x=((x+.5)/n*2-1)*1.0;y=1-(y+.5)/n*2
R=.985;x/=R;y/=R;r2=x*x+y*y;z=np.sqrt(np.clip(1-r2,0,1))
lat=np.arcsin(np.clip(y,-1,1));lon=np.arctan2(x,z)
u=((lon/(2*np.pi)+.5)*W).astype(int)%W;v=((.5-lat/np.pi)*H).astype(int).clip(0,H-1)
fine,soft=M[v,u],S[v,u]
in_=r2<.9;lo,hi=np.percentile(soft[in_],[3,90])
mare=np.clip((soft-lo)/(hi-lo),0,1.15)
g=.40+.42*mare+(fine-soft)*1.5
# light highland to the south (Tycho and its rays), drawn by hand
def ll(la,lo):
    la,lo=np.radians(la),np.radians(lo);return np.cos(la)*np.sin(lo),np.sin(la)
tx,ty=ll(-43,-11);d=np.hypot(x-tx,y-ty);an=np.arctan2(y-ty,x-tx)
g+=.20*np.exp(-(d/.06)**2)+.12*np.exp(-(d/.35)**2)*(.6+.4*np.cos(an*9+1))
for la,lo_ in((10,-20),(8,-38),(24,-47)):
    cx,cy=ll(la,lo_);d=np.hypot(x-cx,y-cy);g+=.18*np.exp(-(d/.05)**2)+.06*np.exp(-(d/.13)**2)
g=np.clip(g,.1,1)
alpha=np.clip((1-np.sqrt(r2))*n/2*R+.5,0,1)
full=g*(.72+.28*np.clip(z,0,1)**.5)
def save(a,al,name,s=132):
    # premultiplied downsample
    P=Image.fromarray((np.clip(a*al,0,1)*255).astype('uint8')).resize((s,s),Image.LANCZOS);A=Image.fromarray((al*255).astype('uint8')).resize((s,s),Image.LANCZOS)
    p,q=np.asarray(P,float),np.asarray(A,float)
    c=np.where(q>0,p/np.maximum(q,1)*255,0).clip(0,255).astype('uint8')
    Image.merge('LA',(Image.fromarray(c),A)).save(OUT/name,optimize=True)
save(full,alpha,'moon-full.png')
# new moon: a thin crescent lit from the right, the rest in faint earthshine
ph=np.radians(40);sun=(np.sin(ph),0,-np.cos(ph))
mu=x*sun[0]+z*sun[2]
lit=np.clip(mu/.16,0,1)**.7
new=.085+.07*g*z+lit*(.45+.62*g)
save(np.clip(new,0,1),alpha,'moon-new.png')
