"""Sculta spell sculpture library. Local +Y points along the cast and Z is up."""
import base64
from io import BytesIO
from math import pi,sin,cos,tau
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
from spirits import Rig

FIRE=['ed2116','ff7418','ffd657','fff3c1']
VOLT=['7545ff','d077ff','ffe436','fffbc3']
FROST=['2464ee','399bff','75e9ff','ebffff']
WIND=['0da993','21ffe0','96ffdb','eefff9']
VENOM=['5a13a3','a644ff','9ff630','e4ff92']
DRAGON=['a628cf','fe4724','ffaf2c','fff3a6']

def masters(scene):
    # Continuous, swept cross sections keep the silhouette intact when viewed edge-on.
    shapes=['halo = torus(1,0.028,96,rings=12) | color(1,1,1)',
            'core = sphere(1,40,rings=24) | color(1,1,1)']
    for name,turns,top in [('spiral',1.18,1),('crescent',.47,.98),('curl',.88,.32)]:
        layers=[]
        for i in range(73):
            f=i/72
            a=(f-.5)*turns*tau+pi/2
            rad=.96 if name=='crescent' else .17+(top-.17)*f**.76
            w=(.013+.104*sin(pi*f)**.66)
            cross=','.join(f'({(rad+w*cos(t))*cos(a)-.32*w*sin(t)*sin(a):.6f},{(rad+w*cos(t))*sin(a)+.32*w*sin(t)*cos(a):.6f})'
                           for t in (j*tau/16 for j in range(16)))
            layers.append(f'({f:.6f},[{cross}])')
        shapes.append(f'{name} = loft([{",".join(layers)}]) | color(1,1,1)')
    return scene('Spell ribbons',shapes)

def point(a,d,z=0):return np.array([sin(a)*d,cos(a)*d,z])
def copies(n):return [i*tau/n for i in range(n)]

class Spell(Rig):
    def form(self,name,color,scale,pos=(0,0,0),yaw=0,tilt=0):
        c,s=cos(yaw),sin(yaw)
        v,w=cos(tilt),sin(tilt)
        axes=np.array([[c,-s,0],[-s*w,-c*w,v],[-s*v,-c*v,-w]])*np.array(scale).reshape(3,1)
        mat=np.vstack([axes,pos])[:,[0,2,1]]*[1,1,-1]
        self.groups.setdefault('body',{}).setdefault(name,[]).append([color,*mat.round(5).flatten().tolist()])
    def halo(self,c,r,z=0,tilt=0):
        self.form('halo',c,(r,r,r),(0,0,z),0,tilt)
    def orb(self,c,p,r):self.form('core',c,(r,r,r),p)
    def ribbon(self,c,r,z,h,a):
        self.form('crescent',c,(r,h,r),(0,0,z),a)
    def burst(self,palette,count,rad=1,height=.25):
        for i,a in enumerate(copies(count)):
            self('shard',palette[i%3+1],point(a,.24*rad,.03),point(a,rad*(1-.18*(i%2)),height*(1+i%3)),rad*.074,rad*.042)
    def claws(self,palette,count=3,turn=0):
        for i in range(count):
            x=(i-(count-1)/2)*.31
            for color,w,z in [(palette[0],.094,0),(palette[2],.058,.075),(palette[3],.019,.124)]:
                self('shard',color,(x-turn,-.96,z),(x+turn,.96,z),w,.062)
    def comet(self,colors,p,r):
        self.orb(colors[2],p,r)
        for i,a in enumerate(copies(8)):
            v=np.array([cos(a),0,sin(a)])
            self('plume',colors[i%3],p+v*r*.47+[0,r*.63,0],
                 p+v*r*.76-[0,r*(2.67+i%3*.6),0],r*.34,r*.28,v)

def silk_and_starlight():
    lilac,amethyst,pearl,gold='bb8aff','6739dd','fff4ff','ffca51'
    ruby,rose,silk,plum='bd1f5a','ff74ae','ffdce9','502079'
    m=Spell()
    for sign in (-1,1):
        m('shard',lilac,(sign,0,0),(0,1,.02),.086,.054)
        m('blade',pearl,(sign*.75,0,.04),(0,1,.09),.038,.03)
    m('shard',gold,(0,0,0),(0,1,0),.26,.13)
    m('shard',pearl,(0,0,.09),(0,1,.07),.083,.08)
    yield 'horn',m
    m=Spell()
    for a in copies(6):
        m('blade',lilac,point(a,.12),point(a,.99,.27),.09,.07)
        for side in [-1,1]:
            m('shard',pearl,point(a,.49,.12),point(a+side*.34,.76,.2),.04)
    m.halo(amethyst,.72)
    m.orb(gold,(0,0,.14),.17)
    yield 'moonfrost',m
    m=Spell()
    for sign in [-1,1]:
        for i,c in enumerate([amethyst,lilac,pearl]):
            m('plume',c,(sign*(.85-.24*i),-.98,.32-i*.08),(sign*.07,.98-.35*i,.04),.112,.095)
    m('gem',gold,(0,-.63,0),(0,.92,.12),.17)
    yield 'gallop',m
    m=Spell()
    for i,a in enumerate(copies(8)):
        m('plume',lilac if i%2 else pearl,point(a,.8,-.29),point(a+.29,.95,.65 if i%2 else 1),.138,.094)
        m('gem',gold,point(a,.99,.04),point(a,.99,.41),.083)
    m.halo(gold,1);m.halo(lilac,.93,.32)
    m('blade',pearl,(0,-.73,.12),(0,.73,.12),.19)
    m('blade',pearl,(-.73,0,.12),(.73,0,.12),.19)
    yield 'sanctuary',m
    m=Spell()
    for i,c in enumerate([plum,rose,silk]):
        m('shard',c,((i-1)*.18,-1.23,0),(0,.39,.06),.06)
    m.orb(rose,(0,.21,.02),.17)
    m.orb(silk,(0,.25,.11),.12)
    yield 'silk',m
    for kind,n,rings in [('snare',8,3),('loom',8,2),('eclipseWeb',8,2)]:
        m=Spell()
        for i,a in enumerate(copies(n)):
            tip=.55 if kind=='snare' else .13
            m('blade',rose,point(a,0,.02),point(a,1,tip),.027,.021)
            for k in range(1,rings+1):
                radius=.92*k/rings
                h=tip*radius
                m('blade',silk if k==rings else ruby,point(a,radius,h),point(a+tau/n,radius,h),.027,.022)
            if kind=='eclipseWeb':
                m('claw',ruby,point(a,1,.09),point(a+.41,.48,1.06),.14,.12)
                m('shard',rose,point(a,.98,.13),point(a+.41,.48,1.09),.05)
            if kind=='loom':m.orb(rose,point(a,.91,tip),.078)
        m.orb(gold if kind=='eclipseWeb' else silk,(0,0,.07),.12)
        yield kind,m
    m=Spell()
    for i in range(6):
        m.halo(silk if i%2 else rose,1.18,.11*i,(-1)**i*(.43+.12*i))
    yield 'cocoon',m
    m=Spell()
    for a in copies(4):
        m('gem',rose,point(a,.05),point(a,.75,.24),.19)
    m.orb(gold,(0,0,.29),.23)
    yield 'webMark',m

def build():
    yield from silk_and_starlight()
    m=Spell();m.comet(FIRE,np.array([0,.24,0]),.33);yield 'ember',m
    m=Spell()
    for i in range(-3,4):
        a=i*.32
        m('claw',FIRE[1],(0,-.6,0),point(a,1,.17),.142,.17)
        m.orb(FIRE[2],point(a,.91,.29),.107)
    yield 'fanFire',m
    m=Spell()
    for a in copies(3):
        m.ribbon(FIRE[1],.94,0,.24,a)
        m('plume',FIRE[2],point(a,.79,.11),point(a+.69,1,.33),.121,.112)
    m.halo(FIRE[3],.86,.16)
    yield 'orbit',m
    m=Spell();m.comet(FIRE,np.array([0,.3,.07]),.369)
    for i,a in enumerate(copies(6)):
        m('claw',FIRE[1+i%3],(0,.19,0),point(a,.91,.41),.128,.17)
    yield 'wildfire',m
    for name,pal in [('spark',FIRE),('venomHit',VENOM),('windHit',WIND)]:
        m=Spell();m.burst(pal,11);m.orb(pal[3],(0,0,.17),.23);yield name,m
    m=Spell();m.claws(VOLT);yield 'claws',m
    for name,pal in [('bolt',VOLT),('dashTrail',FROST),('rush',VOLT),('link',FIRE)]:
        m=Spell()
        for i in (-1,0,1):
            v=i*.27
            path=[(v,-1,.04),(v+.21,.07,.09),(v-.12,-.07,.12),(v+.27,1,.21)] if name!='dashTrail' else [(v,-1,0),(v,1,0)]
            for a,b in zip(path,path[1:]):
                m('blade',pal[0],a,b,.133,.076)
                m('blade',pal[3 if not i else 2],np.add(a,[0,0,.076]),np.add(b,[0,0,.076]),.061,.038)
        if name=='rush':m.ribbon(VOLT[1],.81,-.17,.29,.84)
        yield name,m
    m=Spell();m.claws(VOLT,3,.62);m.claws(VOLT,3,-.62);m.halo(VOLT[2],.82)
    yield 'frenzy',m
    for name,pal in [('frostSlash',FROST),('windBlade',WIND)]:
        m=Spell()
        for i in range(3):m.ribbon(pal[i+1],1-i*.103,.09*i,.095,.067*i)
        for j in range(-4,5):m('shard',pal[2],point(j*.29,.68),point(j*.29,1.09,.21),.053)
        yield name,m
    for name,count in [('lone',1),('pair',2),('packMoon',3)]:
        m=Spell();m.halo(FROST[2],.91);m.halo(FROST[0],.78,.07)
        for j in range(count):
            a=(j-(count-1)*.5)*1.28
            m('shard',FROST[1],point(a,-.373),point(a,.97,.74),.318,.22)
            m('shard',FROST[3],point(a,-.273,.18),point(a,.97,.84),.083,.174)
            for k in (-1,1):
                m('plate',FROST[2],point(a,.24,.26),point(a+.65*k,.935,.64),.143,.112)
        if count==3:
            for i in copies(7):m('shard',FROST[3],point(i,.93),point(i,1.14,.39),.047)
        yield name,m
    m=Spell()
    for s in (-1,1):
        for i in range(6):
            m('plate',WIND[i%3+1],(0,.36-i*.165,0),(s*(1-i*.084),.882-i*.265,.437),.145,.078)
    m('shard',WIND[3],(0,-1,.17),(0,1,.2),.142)
    yield 'dive',m
    for name,pal in [('cyclone',WIND),('storm',WIND),('mist',VENOM),('mire',VENOM),('gale',WIND)]:
        m=Spell()
        for i,a in enumerate(copies(4)):
            if name=='cyclone':m.form('spiral',pal[1+i%3],(1-i*.066,1.78-i*.136,1-i*.066),yaw=a)
            else:m.ribbon(pal[i%3],1-i*.099,i*.073,.44 if name=='storm' else .17,a)
        if name=='storm':
            for a in copies(9):m('plume',pal[2],point(a,.89),point(a+.625,1,.59),.097,.085)
        if name=='gale':m.burst(DRAGON,12,.79)
        if name=='mire':
            for i,a in enumerate(copies(17)):m.orb(pal[i%4],point(a,.33+.26*(i%3),.05+.061*(i%4)),.055+.034*(i%3))
        if name=='mist':
            for i,a in enumerate(copies(9)):m.form('curl',pal[1+i%2],(.44,.62,.4),point(a,.62),a)
        m.halo(pal[1],1,.026)
        yield name,m
    m=Spell();m('blade',VENOM[2],(0,-.965,0),(0,1,0),.17,.21)
    for a in copies(5):m('claw',VENOM[1],(0,.11,0),[.29*sin(a),-.85,.29*cos(a)],.11)
    yield 'fang',m
    m=Spell();m.burst(VENOM,19,1,.523);m.halo(VENOM[2],.79)
    for a in copies(8):m('claw',VENOM[2],point(a,.51),point(a,.774,.98),.128,.118)
    yield 'rupture',m
    for name in ('brand','skyfire','dual'):
        m=Spell();m.halo(DRAGON[2],.88);m.halo(DRAGON[0],.806,.078)
        for i,a in enumerate(copies(6)):
            pal=WIND if name=='dual' and i%2 else DRAGON
            m('blade',pal[1],point(a,.88),point(a+tau/3,.88,.158),.056)
            if name!='brand':m('claw',pal[2],point(a,.79),point(a+.42,1.172,.638),.123,.107)
        m('gem',DRAGON[1],(0,-.64,.115),(0,.638,.319),.322,.207)
        m('gem',DRAGON[3],(0,-.39,.285),(0,.602,.478),.157,.123)
        yield name,m

def icon(key,spell,shapes):
    """Orthographic portrait of the actual mesh for the HUD, no browser required."""
    pitch=.2 if key=='cyclone' else 1.17 if key in ('brand','skyfire','dual') else .86
    yaw=.54 if key in ('bolt','claws','rush','ember','fang','wildfire','dashTrail') else -.19
    c,s=cos(yaw),sin(yaw)
    u,v=sin(pitch),cos(pitch)
    basis=np.array([[c,0,-s],[-s*u,-v,-c*u],[s*v,-u,c*v]])
    tris=[];inks=[]
    for name,items in spell.groups['body'].items():
        group,idx,_=shapes[name]
        points,norm,_=group[0]
        faces=idx[0].reshape(-1,3)
        for color,*transform in items:
            mat=np.array(transform).reshape(4,3)
            xyz=(points@mat[:3]+mat[3])@basis.T
            n=norm@np.linalg.inv(mat[:3]).T@basis.T
            n/=np.maximum(1e-8,np.linalg.norm(n,axis=1,keepdims=True))
            rgb=np.array(list(bytes.fromhex(color)))
            shine=np.maximum(0,n@np.array([-.52,-.72,-.46]))
            rim=(1-np.abs(n[:,2]))**2
            lit=rgb*(.74+shine*.58)[:,None]+(rim*49+shine**7*102)[:,None]
            tris.append(xyz[faces]);inks.append(lit[faces].mean(1))
    xyz=np.concatenate(tris)
    shade=np.clip(np.concatenate(inks),0,255).astype('uint8')
    order=np.argsort(xyz[:,:,2].mean(1))[::-1]
    pts=xyz[:,:,:2].copy()
    lo=pts.min(axis=(0,1));hi=pts.max(axis=(0,1))
    pts=((pts-(lo+hi)*.5)*332/max(hi-lo)+192).reshape(-1,6)
    image=Image.new('RGBA',(384,384))
    pen=ImageDraw.Draw(image)
    for j in order:pen.polygon(pts[j].tolist(),tuple(shade[j]))
    glow=image.filter(ImageFilter.GaussianBlur(13))
    out=Image.alpha_composite(glow,image).resize((160,160),Image.Resampling.LANCZOS)
    webp=BytesIO()
    out.save(webp,'WEBP',quality=94)
    return 'data:image/webp;base64,'+base64.b64encode(webp.getvalue()).decode()
