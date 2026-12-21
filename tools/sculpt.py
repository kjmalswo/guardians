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
def scene(name,commands):
    with tempfile.TemporaryDirectory() as tmp:
        out=pathlib.Path(tmp)/'model.glb'
        run=subprocess.run(['sculta','eval','--scene','-o',str(out),'-'],input='\n'.join(commands)+'\n',capture_output=True,text=True)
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
    return groups

def pack(name,groups):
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

def bake(name):
    global joint
    joint='body'
    pack(name,scene(name,parts))
    parts.clear()

from spirits import characters
characters(scene,pack,models)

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
# Keep the user-supplied, painted LOD meshes when rebuilding the Sculta assets.
bundle = pathlib.Path('art/models.js')
if bundle.exists():
    previous = json.loads(bundle.read_text().split('=', 1)[1].strip().rstrip(';'))
    models.update({k: v for k, v in previous.items() if isinstance(v, dict) and 'lod' in v})
bundle.write_text('window.SCULTA_MODELS='+json.dumps(models,separators=(',',':'))+';\n')
