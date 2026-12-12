# Offline asset prep: trims the 192 px baked sheets into per-elevation atlases (shared layout for beauty + masks).
import json, sys
from PIL import Image
import numpy as np
SRC='assets/r192_'; OUT='demo/data/'; F=192; COLS=8; GUT=4; MARGIN=2
def sheet(name): return Image.open(f'{SRC}{name}.png')
def pack(boxes):
    best=None
    for W in range(320,769,32):
        x=y=sh=0; pos=[]
        order=sorted(range(len(boxes)),key=lambda i:-boxes[i][3])
        res={}
        for i in order:
            w,h=boxes[i][2]+GUT,boxes[i][3]+GUT
            if x+w>W: x=0;y+=sh;sh=0
            res[i]=(x,y); x+=w; sh=max(sh,h)
        H=y+sh
        if best is None or W*H<best[0]: best=(W*H,W,H,res)
    return best[1],best[2],best[3]
manifest={'frame':F,'ppm':75,'ax':0.42,'ay':0.8,'elevs':[10,25,40,60],'atlases':{}}
kinds={'out':{'beauty':'outfield_beauty','masks':{'plain':'outfield_mask_plain','band':'outfield_mask_band','hoops':'outfield_mask_hoops'}},
       'gk':{'beauty':'gk_beauty','masks':{'plain':'gk_mask_plain'}}}
tot=0
for kind,cfg in kinds.items():
    B=sheet(cfg['beauty']).convert('RGBA'); M={p:sheet(n).convert('RGB') for p,n in cfg['masks'].items()}
    for e in range(4):
        boxes=[]
        for yi in range(16):
            i=e*16+yi; cx,cy=(i%COLS)*F,(i//COLS)*F
            a=np.asarray(B.crop((cx,cy,cx+F,cy+F)))[:,:,3]>4
            ys,xs=np.where(a); x0=max(0,xs.min()-MARGIN); y0=max(0,ys.min()-MARGIN); x1=min(F,xs.max()+1+MARGIN); y1=min(F,ys.max()+1+MARGIN)
            boxes.append(tuple(int(v) for v in (x0,y0,x1-x0,y1-y0)))
        W,H,pos=pack(boxes)
        ab=Image.new('RGBA',(W,H),(0,0,0,0)); am={p:Image.new('RGB',(W,H),(255,0,0)) for p in M}
        # mask background id=255 -> R=255 ; gutter uses R=255
        for p in am: am[p]=Image.new('RGB',(W,H),(255,0,0))
        frames=[]
        for yi,(x0,y0,w,h) in enumerate(boxes):
            i=e*16+yi; cx,cy=(i%COLS)*F,(i//COLS)*F; px,py=pos[yi]
            ab.paste(B.crop((cx+x0,cy+y0,cx+x0+w,cy+y0+h)),(px,py))
            for p in M: am[p].paste(M[p].crop((cx+x0,cy+y0,cx+x0+w,cy+y0+h)),(px,py))
            frames.append([int(v) for v in (px,py,w,h,x0,y0)])
        base=f'{kind}_e{e}'
        ab.save(f'{OUT}{base}_beauty.webp',quality=90,method=6)
        for p in am: am[p].save(f'{OUT}{base}_mask_{p}.png',optimize=True)
        manifest['atlases'][base]={'w':W,'h':H,'frames':frames,'masks':list(M.keys())}
        print(base,W,H,'fill %.0f%%'%(100*sum(b[2]*b[3] for b in boxes)/(W*H)))
json.dump(manifest,open(OUT+'manifest.json','w'))
import os
print('total KB',sum(os.path.getsize(OUT+f) for f in os.listdir(OUT))//1024)
