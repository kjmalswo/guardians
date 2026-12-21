"""Bake layered Sculta 0.4.7 scenes. Pack GLB vertex attributes for offline playback."""
import math, struct, json, gzip, subprocess, tempfile, pathlib, base64
import numpy as np
from math import sin,cos,pi
gold,ivory,coal,red='ffbf54','fff1c6','141126','ff3621'
models={}
parts=[]
joint='body'
detail=32
def fmt(v):return ','.join(str(round(float(x),5)) for x in v)
def add(mesh,c,p,r=(0,0,0)):
    rgb=[int(c[i:i+2],16)/255 for i in (0,2,4)]
    parts.append(f'{joint}_{len(parts)} = {mesh} | rot({fmt(r)}) | move({fmt(p)}) | color({fmt(rgb)})')
def oval(c,p,s,r=(0,0,0),d=None):
    n=d or detail
    add(f'sphere(1,{n},rings={n//2}) | scale({fmt(s)})',c,p,r)
def spike(c,p,s,r=(0,0,0),tip=.015):
    a,b,l=s
    add(f'cone(1,{tip},{l},{detail}) | scale({fmt((a,b,1))})',c,p,r)
def ring(c,p,a,b,r=(0,0,0)):
    add(f'torus({a},{b},{detail*2},rings=10)',c,p,r)
def slab(c,p,s,r=(0,0,0)):
    add(f'box({fmt(s)}) | bevel("all",{round(min(s)*.15,4)},2)',c,p,r)
def bake(name):
    global joint
    joint='body'
    with tempfile.TemporaryDirectory() as tmp:
        out=pathlib.Path(tmp)/'model.glb'
        run=subprocess.run(['sculta','eval','--scene','-o',str(out),'-'],input='\n'.join(parts)+'\n',capture_output=True,text=True)
        if run.returncode: raise ValueError(name+run.stderr[:500]+run.stdout[:240])
        raw=out.read_bytes()
    n=struct.unpack_from('<I',raw,12)[0]
    gltf=json.loads(raw[20:20+n])
    def read(i):
        a=gltf['accessors'][i]
        view=gltf['bufferViews'][a['bufferView']]
        return np.frombuffer(raw,dtype={5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']],offset=28+n+view.get('byteOffset',0)+a.get('byteOffset',0),count=a['count']*(3 if a['type']=='VEC3' else 1))
    groups={}
    for node in gltf['nodes']:
        prim=gltf['meshes'][node['mesh']]['primitives'][0]
        pos=read(prim['attributes']['POSITION']).reshape(-1,3)
        norm=read(prim['attributes']['NORMAL']).reshape(-1,3)
        color=gltf['materials'][prim['material']]['pbrMetallicRoughness']['baseColorFactor'][:3]
        group=node['name'].split('_')[0]
        g=groups.setdefault(group,[[],[],0])
        g[0].append((pos,norm,color))
        g[1].append(read(prim['indices']).astype('<u4')+g[2])
        g[2]+=len(pos)
    data=bytearray()
    meta=[]
    for group,(v,idx,l) in groups.items():
        ix=np.concatenate(idx)
        meta.append([group,l,len(ix)])
        data+=np.rint(np.concatenate([x[0] for x in v])*1024).astype('<i2').tobytes()
        data+=np.rint(np.concatenate([x[1] for x in v])*127).astype('i1').tobytes()
        data+=np.rint(np.concatenate([np.tile(x[2],(len(x[0]),1)) for x in v])*255).astype('u1').tobytes()
        data+=ix.astype('<u4').tobytes()
    models[name]=[meta,base64.b64encode(gzip.compress(data,6,mtime=0)).decode()]
    print(name,sum(m[2] for m in meta)//3,'triangles',flush=True)
    parts.clear()
# Independent playable swordsman with split robe, pauldrons, bracers and nodachi
detail=32
navy='182447'
cloth='2b4072'
silk='9d1429'
oval(navy,(0,0,1.11),(.384,.273,.544))
for i in range(4):
    oval(cloth,(0,.021,1.04+i*.094),(.365+i*.019,.292,.122))
    ring(gold,(0,0,1.016+i*.094),.322+i*.014,.019)
for s in (-1,1):
    joint='left' if s<0 else 'right'
    oval(coal,(s*.199,.005,.382),(.156,.169,.38))
    slab(navy,(s*.201,.046,.119),(.293,.446,.225))
    ring(gold,(s*.201,0,.301),.165,.032)
    for i in range(3):
        slab(cloth,(s*(.26+i*.04),0,.898-i*.118),(.205,.542,.214),(0,-s*18,0))
    oval(navy,(s*.441,.106,1.19),(.163,.176,.34),(21,0,0))
    oval(coal,(s*.517,.316,1.019),(.147,.307,.148))
    for i in range(3):
        slab(gold if i==2 else cloth,(s*(.431+i*.046),.017,1.487-i*.074),(.318,.493,.12),(0,s*12,0))
    ring(gold,(s*.517,.438,1.025),.15,.031,(90,0,0))
    if s==1:
        slab('d4ffff',(.596,1.367,1.307),(.108,1.657,.061),(20,0,-6))
        slab('72bdfe',(.648,1.36,1.287),(.053,1.64,.063),(20,0,-6))
        spike(ivory,(.75,2.245,1.625),(.067,.06,.312),(-70,0,-6))
        ring(gold,(.524,.632,1.04),.154,.045,(110,0,0))
    joint='body'
    for i in range(4):
        slab(silk,(s*(.19+i*.042),-.323-i*.142,1.39-i*.234),(.434,.126,.4),(-30,s*11,0))
    spike(gold,(s*.218,.205,2.093),(.08,.047,.497),(16,s*31,0))
oval(coal,(0,0,1.793),(.358,.324,.401))
oval(ivory,(0,.19,1.802),(.287,.202,.267))
oval(navy,(0,.226,1.717),(.309,.188,.152))
oval('191932',(0,-.03,1.976),(.387,.363,.246))
oval(coal,(0,-.293,2.153),(.138,.201,.175))
for i in range(5):
    oval(coal,((i-2)*.041,-.603,1.994),(.065,.413,.123),(33,0,(i-2)*12))
ring(silk,(0,0,1.556),.347,.103)
ring(gold,(0,0,1.955),.362,.027)
oval(gold,(0,-.401,1.316),(.129,.047,.16))
bake('hero')
for name,fur,light,accent in [('fox','fff1d4','ffffff','ff470d'),('cat','332558','8263d1','ffe155'),('wolf','42688a','b7e2ff','57eaff'),('dragon','a73124','ffb447','53ffdb')]:
    cat=name=='cat'
    dragon=name=='dragon'
    oval(fur,(0,0,.84),(.49,1.04,.49))
    oval(light,(0,.52,1),(.55,.56,.59))
    oval(fur,(0,.87,1.42),(.57,.54,.54))
    oval(light,(0,1.24,1.26),(.32,.36,.21))
    oval(coal,(0,1.55,1.32),(.15,.09,.09))
    ring(gold,(0,.59,1.17),.535,.055,(-45,0,0))
    for side in (-1,1):
        s=side
        for j in range(3):
            spike(light,(s*(.45-j*.034),.68-j*.14,1.43-j*.14),(.21,.23,.66),(50,42*s,0))
        spike(fur,(s*.38,.74,1.93),(.235,.20,.8 if not cat else .61),(12,20*s,0))
        spike(accent,(s*.38,.85,1.93),(.135,.12,.58 if not cat else .4),(12,20*s,0))
        oval(coal,(s*.278,1.308,1.54),(.173,.065,.093),(0,-22*s,-26*s))
        oval(accent,(s*.286,1.346,1.55),(.103,.043,.048),(0,-20*s,-26*s))
        for t in (-1,1):
            joint='left' if s*t>0 else 'right'
            y=t*.61
            oval(fur,(s*.32,y,.63),(.235,.305,.45),(-16*t,0,0))
            oval(light,(s*.33,y,.32),(.139,.142,.31))
            ring(gold,(s*.33,y,.31),.15,.032)
            oval(fur,(s*.33,y+.09,.124),(.17,.253,.121))
            for k in range(3):spike(ivory,(s*.33+(k-1)*.085,y+.3,.126),(.038,.044,.15),(-90,0,0))
        joint='body'
        if dragon:
            spike(gold,(s*.42,.48,2.035),(.13,.12,1.18),(43,s*17,0))
            for i in range(6):
                oval(fur,(s*(.85+i*.138),-.12-i*.15,1.44),(.155,.59-i*.05,.56-i*.052),(20,-s*35,s*17))
                spike(gold,(s*(.94+i*.138),-.39-i*.15,1.76-i*.05),(.085,.085,.56),(60,s*29,0))
    for i in range(5):
        oval(gold if i%2==0 else accent,(0,.36-i*.225,1.35-i*.023),(.225-i*.026,.21,.091))
    spike(gold,(0,1.25,1.83),(.12,.1,.385),(38,0,0))
    oval(accent,(0,1.304,1.76),(.082,.052,.108))
    joint='tail'
    for angle in (range(-72,73,18) if name=='fox' else [0]):
        a=angle*pi/180
        for i in range(10):
            u=i/10
            x=sin(a)*u*1.8+.13*sin(u*6.28)
            y=-.72-cos(a)*u*1.82
            z=.82+u*u*1.08+cos(a)*u*.4
            rad=(.16+.142*sin(pi*u)-.116*u) if not cat else .091
            oval(accent if i>=7 else fur,(x,y,z),(rad,.31,rad),(-u*49,0,angle),24)
        spike(accent,(x+sin(a)*.15,y-cos(a)*.15,z+.2),(.112,.125,.62),(42,0,angle))
    bake(name)
# Hawk with overlapping primary and secondary flight feathers
oval('1b7b89',(0,0,1.17),(.48,.91,.51))
oval(ivory,(0,.55,1.34),(.385,.491,.407))
spike(gold,(0,1.08,1.22),(.156,.16,.49),(-109,0,0))
for i in range(-3,4):
    oval('86ece7',(i*.133,-1.04,1.2),(.137,.73-abs(i)*.06,.082),(0,0,i*10))
for s in (-1,1):
    oval(coal,(s*.216,.909,1.46),(.09,.078,.063))
    joint='wingL' if s<0 else 'wingR'
    for j in range(3):
        for i in range(10-j*2):
            x=.44+(i*.189)*(1-.21*j)
            oval(['07485c','24b7b8','b9fff2'][j],(s*x,.29-.032*i-.15*j,1.16+x*.27+j*.098),(.19,.98-j*.24,.08),(0,-s*14,s*(18+i*3)))
            oval(gold,(s*x,.51-.032*i-.15*j,1.235+x*.27+j*.098),(.031,.37,.03),(0,-s*14,s*(18+i*3)))
    joint='body'
bake('hawk')
for i in range(37):
    u=i/36
    a=u*2*pi
    r=.31-.197*u
    oval('36ad77' if i%5 else gold,(sin(a)*(.45+u*.45),cos(a)*.78-.25,1.24-u*.99),(r,r+.05,r),d=28)
oval('57e68f',(0,.76,1.46),(.44,.6,.315))
for s in (-1,1):
    oval('166952',(s*.329,.302,1.18),(.337,.178,.631),(22,-s*22,0))
    oval(gold,(s*.36,.403,1.25),(.205,.095,.48),(22,-s*22,0))
    oval(red,(s*.27,1.076,1.575),(.078,.087,.081))
    spike(ivory,(s*.18,1.2,1.225),(.064,.04,.33),(161,0,0))
    spike(gold,(s*.27,.45,1.744),(.1,.13,.48),(37,s*30,0))
bake('snake')
# Obsidian masks, clawed sentinels and crowned boss
for name,c in [('imp','ff424b'),('seer','da67ff'),('brute','ff892d'),('boss','ff2849')]:
    detail={'imp':24,'seer':28,'brute':32,'boss':58}[name]
    boss=name=='boss'
    armor='47345d' if name=='seer' else '463550'
    oval(coal,(0,0,.88),(.59,.44,.73))
    spike(armor,(0,0,.54),(.58,.4,1),(180,0,0),.34)
    oval('d6b6a6',(0,.23,1.33),(.469,.355,.525))
    for s in (-1,1):
        spike(coal,(s*.438,.015,1.8),(.178,.2,.962),(29,s*21,0))
        spike(c,(s*.56,-.167,2.123),(.071,.079,.38),(27,s*20,0))
        oval(coal,(s*.201,.539,1.36),(.211,.056,.125),(0,-s*25,0))
        oval(c,(s*.202,.577,1.36),(.149,.046,.056),(0,-s*25,0))
        for i in range(3):
            spike('d6b6a6',(s*(.045+i*.097),.51,1.064),(.045,.062,.254),(180,s*7,0))
        joint='left' if s<0 else 'right'
        oval(armor,(s*.58,0,1),(.3,.32,.348))
        oval(coal,(s*.68,.228,.758),(.169,.32,.2))
        for i in range(3):
            spike(c,(s*(.518+.129*i),.53,.59),(.071,.079,.442),(-123,0,0))
        if name in ('brute','boss'):
            for i in range(4):
                spike(gold if boss else c,(s*(.55+i*.154),-.14,1.38-i*.113),(.17,.186,.698),(23,s*(26+i*12),0))
            slab(armor,(s*.849,.33,.703),(.4,.56,.6))
        joint='body'
    for i in range(3):
        spike(c if i==1 else armor,(0,-.031,1.94-i*.08),(.07+i*.035,.106,.664),(36,0,0))
    if boss:
        for s in (-1,1):
            for i in range(7):
                # Layered gold-edged lamellar armor around the crown
                a=i*.33
                x,y=s*.55*sin(a),.41*cos(a)
                oval(armor,(x,y,.83),(.134,.122,.248),(-24*cos(a),s*29*sin(a),0))
                spike(gold,(x*1.17,y*1.17,.64),(.081,.07,.31),(169,s*14,0))
                spike(armor,(x*1.34,y*1.47-.26,1.59),(.129,.131,.94),(34,s*39,0))
                oval(c,(x*1.34,y*1.47-.26,1.64),(.086,.117,.17))
    if name in ('boss','seer'):
        ring(c,(0,-.2,1.57),.844,.047,(90,0,0))
        for i in range(-5,6):
            a=i*.34
            spike(gold if boss else c,(sin(a)*.937,-.2,1.57+cos(a)*.937),(.082,.076,.458),(0,a*180/pi,0))
    bake(name)
detail=48
# Circular shrine, modeled as a radial repeating bay
for i in range(1,7):
    r=i*2.48
    points=[(sin(a)*b,cos(a)*b) for b in [r,r+2.455] for a in ([-.097,.097] if b==r else [.097,-.097])]
    add(f'extrude2d([{",".join("("+fmt(p)+")" for p in points)}],-0.22,-0.01)','344155' if i%2 else '30394c',(0,0,0))
slab('514653',(0,16.84,.106),(3.26,.96,.37))
for s in (-1,1):
    slab('be925e',(s*.805,16.75,.303),(1.45,.056,.075),(0,0,8*s))
for i in range(5):slab('bd8554',((i-2)*.47,15.91,.012),(.065,.42 if i==2 else .19,.036))
# Inlaid petals and a two-tone radial border at the edge of the sanctuary
for s in (-1,1):
    for i in range(3):
        slab(['74654f','61534e','686057'][i],(s*(.233+.051*i),4.82-i*.58,.003),(.037,3.65-i*.45,.018),(0,0,s*(8+i*4)))
    slab('856a4e',(s*.571,14.18,.005),(.064,1.84,.016),(0,0,s*38))
    slab('4b5062',(s*.484,10.54,.004),(.046,1.42,.022),(0,0,-s*45))
    slab('77604c',(s*.32,7.22,.004),(.045,1.065,.02),(0,0,-s*36))
slab('ce9653',(0,13.81,.021),(.21,.21,.043),(0,0,45))
slab('c19265',(0,6.62,.025),(.14,.14,.044),(0,0,45))
bake('bay')
for r,h,z,c in [(1.05,.44,.21,'4a4659'),(.86,.33,.54,'87705b'),(.7,2.15,1.7,'343348'),(.864,.26,2.79,'9e7650'),(1.074,.21,3,'534554')]:
    add(f'cyl({r},{h},8)',c,(0,0,z))
for i in range(8):
    a=pi*i/4
    slab('fd8744',(.66*sin(a),.66*cos(a),1.8),(.075,.066,1.28),(0,0,-45*i))
    spike(gold,(.825*sin(a),.825*cos(a),3.32),(.113,.123,.85))
ring(gold,(0,0,3.16),.82,.067)
oval('ff5722',(0,0,3.36),(.63,.63,.45))
bake('brazier')
detail=128
add('cyl(17.1,0.83,192)','202737',(0,0,-.455))
for i,r in enumerate([2.4,4.94,9.91,14.86,15.49,16.197]):
    ring('bf8454' if i!=4 else 'ff7032',(0,0,0),r,.032 if i!=4 else .056)
for i in range(16):
    a=2*pi*i/16
    slab('a07550',(sin(a)*1.36,cos(a)*1.36,.01),(.09,1.71,.034),(0,0,-i*22.5+21))
bake('floor')
pathlib.Path('art/models.js').write_text('window.SCULTA_MODELS='+json.dumps(models,separators=(',',':'))+';\n')
