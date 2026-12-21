"""Faceted lofts, blades and inlays for the swordsman and the six spirits.
Build each Sculta master once. Pose copies in Z-up coordinates, then batch
the transformed vertices by joint for the game's Y-up renderer.
"""
from math import cos, sin, pi
import numpy as np

GOLD, LIGHT, BRONZE = 'f5aa37', 'ffe6a6', 'a6481d'
INK, DARK, STEEL, PEARL = '100e24','24213e','524f83','fff3d9'
RED, SCARLET, RUBY = 'ae102e','ff4239','660c2b'
ICE, CYAN = 'b3faff','41d8ff'
SIDES = (-1, 1)

# Each station gives distance along the spine, section radii and keel offset.
PROFILES = {
    'hull': [(0,.34,.39,0),(.14,.76,.76,0),(.37,.93,.96,.03),
             (.68,1,1,0),(.87,.84,.86,0),(1,.54,.55,0)],
    'plate': [(0,.46,.42,0),(.18,.84,.8,0),(.32,1,1,.08),
              (.69,.86,.67,.26),(.93,.46,.36,.52),(1,.08,.09,.61)],
    'claw': [(0,.65,.58,0),(.12,1,1,0),(.33,.88,.85,.08),
             (.65,.54,.51,.32),(.87,.22,.26,.69),(1,.026,.035,.99)],
    'shard': [(0,.32,.38,0),(.21,.93,.93,0),(.34,1,1,0),
              (.51,.8,.72,0),(.94,.14,.1,0),(1,.028,.035,0)],
    'blade': [(0,.8,.73,0),(.035,1,1,0),(.19,.89,.94,0),
              (.69,.76,.76,.02),(.89,.7,.62,.1),(1,.025,.05,.19)],
    'joint': [(0,.63,.66,0),(.09,.84,.83,0),(.33,1,1,.07),
              (.64,.8,.9,.07),(.88,.66,.65,0),(1,.65,.61,0)],
    'cuff': [(0,.84,.86,0),(.12,1,1,0),(.31,1,1,0),(.71,.95,.94,0),
             (.88,.9,.89,0),(1,.72,.72,0)],
    'plume': [(0,.23,.26,0),(.16,.59,.61,.01),(.35,.97,.95,.18),
              (.52,1,1,.43),(.68,.77,.69,.69),(.82,.45,.47,1.22),
              (.93,.21,.24,1.96),(1,.025,.036,2.66)],
    'fold': [(0,.49,.44,0),(.2,.8,.83,-.46),(.43,1,1,-.24),
             (.67,.89,.72,.65),(.81,.7,.61,.7),(1,.031,.05,-.91)],
    'gem': [(0,.53,.53,0),(.13,.89,.89,0),(.24,1,1,0),
            (.44,.92,.92,0),(.82,.23,.23,0),(1,.04,.04,0)],
}
OCTAGON = [(1,0),(.74,.71),(0,1),(-.74,.71),(-1,0),(-.74,-.71),(0,-1),(.74,-.71)]
KEEL = [(1,0),(.82,.29),(.2,.92),(0,1),(-.2,.92),(-.82,.29),
        (-1,0),(-.69,-.34),(0,-.57),(.69,-.34)]

def masters(scene):
    commands=[]
    for key,sections in PROFILES.items():
        outline=OCTAGON if key in ('hull','joint','cuff','gem') else KEEL
        layers=[]
        for t,w,h,shift in sections:
            pts=','.join(f'({x*w:.5f},{y*h+shift:.5f})' for x,y in outline)
            layers.append(f'({4*t},[{pts}])')
        commands.append(f'{key} = loft([{",".join(layers)}]) | bevel("all",0.021,2) | flat() | color(1,1,1)')
    return scene('loft masters',commands)


class Rig:
    def __init__(self):
        self.groups={}
        self.joint='body'

    def __call__(self,kind,color,start,end,w,h=None,up=(0,0,1)):
        z=np.subtract(end,start)
        length=np.linalg.norm(z)
        z=z/length
        x=np.cross(up,z)
        if np.linalg.norm(x)<1e-6:
            x=np.cross([0,1,0],z)
        x/=np.linalg.norm(x)
        y=np.cross(z,x)
        # Columns in GLB space. Sculta's loft axis Z maps to Three's Y.
        basis=np.array([x*w,z*(length/4),-y*(h or w),start])
        transform=(basis[:,[0,2,1]]*[1,1,-1]).round(6).flatten().tolist()
        self.groups.setdefault(self.joint,{}).setdefault(kind,[]).append([color,*transform])

    def bands(self,color,a,b,radius,places,thickness=.085,up=(0,1,0)):
        d=np.subtract(b,a)
        for t in places:
            self('cuff',color,a+d*t,a+d*(t+thickness),radius,radius,up)

    def jewel(self,p,axis,size,stone):
        d=np.array(axis)*size
        self('gem',GOLD,p-d*.4,p+d*1.12,size)
        self('gem',stone,p+d*.19,p+d*1.32,size*.65)

def characters(scene,pack,models):
    shapes=masters(scene)
    import spellcraft
    shapes.update(spellcraft.masters(scene))
    pack("masters",shapes)
    for key,spell in spellcraft.build():
        models['fx_'+key]={"rig":spell.groups,"icon":spellcraft.icon(key,spell,shapes)}
    for name in ('hero','fox','cat','wolf','hawk','snake','dragon'):
        rig=Rig()
        if name=='hero': warrior(rig)
        elif name=='hawk': hawk(rig)
        elif name=='snake': cobra(rig)
        else: beast(rig,name)
        models[name]={"rig":rig.groups}
        tris=sum(len(shapes[k][1][0])//3 * len(instances)
                 for group in rig.groups.values() for k,instances in group.items())
        print(name,tris,"triangles")


def warrior(m):
    # Seven-and-a-half head figure with a weight-bearing front leg and trailing heel.
    front=(0,1,0)
    m('joint',INK,(0,-.08,1.22),(0,.13,2.43),.352,.226,front)
    m('hull',DARK,(0,.02,1.68),(0,.155,2.41),.415,.241,front)
    m('cuff',BRONZE,(0,0,1.45),(0,.015,1.67),.364,.254,front)
    m('cuff',GOLD,(0,.015,1.633),(0,.035,1.69),.347,.258,front)
    m.jewel((0,.277,1.573),front,.115,SCARLET)
    for s in SIDES:
        leg='legL' if s<0 else 'legR'
        m.joint=leg
        hip=(.176*s,-.036,1.42)
        knee=(.285*s,.25-s*.252,.79)
        ankle=(.39*s,-.13-s*.377,.146)
        m('joint',INK,hip,knee,.189,.201,front)
        m('joint',DARK,knee,ankle,.142,.139,front)
        m('plate',STEEL,knee,ankle,.141,.155,front)
        m.bands(GOLD,knee,ankle,.142,[.26,.81])
        m('shard',BRONZE,(knee[0],knee[1]+.125,.63),(knee[0],knee[1]+.177,1.03),.144,.079,front)
        m('shard',GOLD,(knee[0],knee[1]+.18,.69),(knee[0],knee[1]+.212,1.05),.063,.043,front)
        x,y,z=ankle
        m('hull',INK,(x,y-.129,.116),(x+.08*s,y+.262,.105),.149,.123)
        m('plate',BRONZE,(x,y+.041,.143),(x+.1*s,y+.412,.044),.146,.087)
        m('shard',GOLD,(x,y+.12,.17),(x+.1*s,y+.395,.11),.049,.034)
        m.joint='body'
        for j in range(3):
            m('plate', [STEEL,DARK,INK][j],(.092*s,.256,2.02-j*.135),
              (s*(.51-j*.06),.08,2.39-j*.204),.134,.129,front)
            m('blade',GOLD,(0,.30,2.004-j*.136),
              (s*(.50-j*.066),.183,2.36-j*.192),.032,.044,front)
        for i in range(4):
            # Overlapping, split hanging tassets at the belt.
            src=(s*.237,.109-i*.08,1.57)
            tip=(s*(.57-i*.058),.29-i*.342,1.034-i*.13)
            m('plate', [DARK,STEEL,RED,RUBY][i],src,tip,.18,.124,(s,.1,0))
            m('shard', GOLD,(src[0]+s*.088,src[1],1.46),
              (tip[0]+s*.09,tip[1],tip[2]),.036,.034,(s,.1,0))
        m.joint='armL' if s<0 else 'armR'
        shoulder=(s*.434,.093,2.255)
        elbow=(s*.585,-.16*s,1.907)
        wrist=(s*.728,.27-s*.088,1.657+s*.058)
        m('joint',INK,shoulder,elbow,.14)
        m('joint',DARK,elbow,wrist,.13)
        m('plate',STEEL,elbow,wrist,.143,.18,(s,0,.2))
        m.bands(GOLD,elbow,wrist,.131,[.07,.18,.85])
        m('hull',INK,wrist,tuple(np.add(wrist,(.05*s,.109,-.154))),.126)
        for j in range(3):
            m('plate',[BRONZE,GOLD,PEARL][j],(s*.353,.156,2.31-j*.045),
              (s*(.674+.061*j),-.26-j*.12,2.45-.11*j),.187,.113)
            m('shard', [SCARLET,DARK,STEEL][j],(s*.391,.192,2.326-j*.045),
              (s*(.657+.055*j),-.24-j*.12,2.481-.11*j),.126,.113)
    # Lacquered hilt, cross guard, gilt spine, luminous cutting edge.
    m.joint='armR'
    grip=(.765,.23,1.682)
    axis=np.array([.34,.90,.22])
    def at(t):return grip+axis*t
    m('cuff',INK,at(-.44),at(.22),.055)
    m.bands(GOLD,at(-.44),at(.22),.062,[0,.12,.22,.77,.89])
    m.jewel(at(-.47),-axis,.092,CYAN)
    for s in SIDES:
        m('claw',GOLD,at(.214),at(.35)+np.array([s*.24,-s*.075,.02]),.062,.062)
    m('blade',GOLD,at(.23),at(2.54),.109,.054)
    m('blade',CYAN,at(.28)+[.027,0,.031],at(2.55)+[0,0,.025],.083,.058)
    m('blade',ICE,at(.26)+[.084,-.026,.049],at(2.58),.052,.044)
    # Vermilion scarf and forked ceremonial coat.
    m.joint='cape'
    for i in range(7):
        f=(i-3)/3
        a=(f*.333,-.036,2.322)
        tip=(f*.654-.38,-1.49-.27*cos(f*pi),.7+.36*abs(f))
        m('fold',[RED,RUBY,RED,SCARLET,RUBY,RED,RUBY][i],a,tip,.197,.103,(0,-1,.6))
        if i in (0,3,6):
            m('blade',GOLD,(a[0],a[1]-.106,2.35),(tip[0],tip[1]-.053,tip[2]+.04),.04,.029)
    for j in range(2):
        m('fold',SCARLET if j==0 else RED,(-.08,0,2.41),
          (-1.15-j*.19,-1.38+j*.22,1.99+j*.26),.112,.081,(0,1,0))
    m.joint='body'
    m('joint','a56845',(0,.117,2.31),(0,.179,2.656),.152)
    m('hull','ffc798',(0,.252,2.481),(0,.156,2.921),.19,.218,front)
    m('plate',INK,(0,.16,2.89),(0,.22,2.506),.229,.222,(0,-1,0))
    m('hull',DARK,(0,.272,2.477),(0,.264,2.671),.182,.205,front)
    for s in SIDES:
        m('blade',INK,(s*.014,.44,2.682),(s*.159,.372,2.734),.039,.041,front)
        m('shard',ICE,(s*.03,.475,2.691),(s*.154,.405,2.721),.016,.011,front)
        m('blade',BRONZE,(0,.46,2.568),(s*.192,.325,2.673),.019,.018,front)
        m('claw',INK,(s*.158,.25,2.824),(s*.237,.312,2.59),.071,.074,front)
        for j in range(3):
            m('plume',DARK if j==1 else INK,(s*.06,.01,2.957),
              (s*(.113+.09*j),-.853-.18*j,2.82-j*.137),.115,.108)
    m('cuff',RED,(0,.035,2.894),(0,-.183,2.963),.131,.112)
    m('cuff',RED,(0,.129,2.351),(0,.131,2.532),.289,.274,front)
    m.jewel((0,.393,2.425),front,.076,CYAN)
    # Wind-swept hair with contrasting tips and a winged headband.
    for i in range(-4,5):
        f=i/4
        m('claw',INK if i%2 else DARK,(f*.153,.297,2.77),
          (f*.357-.136,-.39+.16*abs(f),3.112-.27*abs(f)),.114,.105)
        m('shard',STEEL,(f*.16,.29,2.874),
          (f*.35-.136,-.39+.16*abs(f),3.193-.27*abs(f)),.033,.031)
    for s in SIDES:
        m('shard',GOLD,(0,.396,2.761),(s*.312,-.181,3.036),.07,.056)
        m('shard',PEARL,(s*.15,.245,2.8),(s*.389,.015,3.15),.051,.031)
    m.jewel((0,.373,2.797),front,.074,SCARLET)


def beast(m,name):
    fox,cat,wolf,dragon=(name==key for key in ('fox','cat','wolf','dragon'))
    fur,crest,edge,gem={
        'fox':('ffccb0',PEARL,'ff4e20',RED),
        'cat':('25194c','63448b','ffe151','fff79c'),
        'wolf':('31588e','9ecbfa','53e9ff',ICE),
        'dragon':('762145','dd4337','ffc44c','4fffd4')
    }[name]
    # Deep barrel, narrow flank and elevated shoulder blade. Felines crouch low.
    height=.836 if cat else 1.024
    length=1.24 if dragon else 1.09 if cat else .97
    thick=.32 if cat else .49 if wolf else .44
    m('hull',fur,(0,-length,height),(0,.85,height+.076),thick,thick*.98)
    m('hull',crest,(0,.24,height),(0,1,height+.15),thick*1.07,thick*1.14)
    m('joint',fur,(0,.48,height),(0,.913,height+.568),thick*.817,thick)
    for s in SIDES:
        for end in SIDES:
            # Digitigrade profile, staggered stride: hip, knee, hock, paw.
            m.joint='left' if end*s<0 else 'right'
            x=s*thick*.72
            y=end*(.655 if end>0 else length*.71)
            lead=s*end*.16
            hip=(x,y,height+.055)
            knee=(x*1.15,y-end*.16+lead,height*.57)
            hock=(x*1.24,y+lead+.14*end,.192)
            paw=(x*1.33,y+lead+.336*end+.134,.099)
            m('joint',fur,hip,knee,.209 if end>0 else .239,.246,(s,0,0))
            m('joint',crest,knee,hock,.121,.151,(s,0,0))
            m('plate',fur,hock,(paw[0],paw[1]-.062,.141),.128,.106)
            m('plate',fur,(paw[0],paw[1]-.17,.126),(paw[0],paw[1]+.16,.052),.16,.141)
            m.bands(GOLD,knee,hock,.154,[.4,.59],.118)
            for j in (-1,0,1):
                m('claw',edge if cat or dragon else LIGHT,(paw[0]+j*.08,paw[1],.083),
                  (paw[0]+j*.088,paw[1]+.232-.057*abs(j),.006),.05,.042)
        m.joint='body'
        # Layered cheek and neck blades. Wolf has a deep, silver-tipped mane.
        for i in range(6 if wolf else 3):
            a=(s*thick*.53,.862-.094*i,height+.355-.087*i)
            tip=(s*(thick+.24-.019*i),.204-.079*i,height+.63-.207*i)
            m('plate',crest if i%2==0 else fur,a,tip,.193,.187,(s,0,.5))
            m('shard',edge if i==0 else LIGHT,(a[0]+.1*s,a[1],a[2]+.051),
              (tip[0]+.116*s,tip[1],tip[2]+.08),.043,.078,(s,0,.5))
    # Mask with a tapered muzzle, cut brow line and inner ear planes.
    z=height+(.39 if cat else .625 if wolf else .54)
    muzzle=1.54 if cat else 2.05 if dragon else 1.85 if wolf else 1.78
    m('hull',fur,(0,.552,z),(0,1.364,z+.024),.397,.366)
    m('plate',PEARL if fox or wolf else crest,(0,1.079,z-.034),(0,muzzle,z-.137),.296,.204)
    m('gem',INK,(0,muzzle-.047,z-.041),(0,muzzle+.044,z-.108),.091)
    for s in SIDES:
        ear=(s*(.422 if fox else .355),.65,z+(.779 if fox else .609))
        m('claw',crest if not cat else fur,(s*.206,.997,z+.131),ear,.173,.138,(0,1,0))
        m('shard',edge,(s*.21,1.099,z+.249),(ear[0],ear[1]+.121,ear[2]),.094,.071,(0,1,0))
        m('shard',INK,(s*.086,1.402,z+.02),(s*.414,1.153,z+.162),.095,.082)
        m('shard',edge if not dragon else gem,(s*.113,1.449,z+.048),(s*.428,1.196,z+.179),.049,.059)
        m('shard',LIGHT,(s*.161,1.465,z+.091),(s*.34,1.299,z+.174),.026,.035)
        m('blade',GOLD,(s*.08,1.346,z+.141),(s*.51,.968,z+.372),.063,.065)
        for j in range(3):
            m('claw',crest if j%2==0 else fur,(s*.246,1.157,z+.025-j*.077),
              (s*(.61-j*.048),.633,z+.176-j*.17),.124,.143,(s,0,.22))
        if cat or dragon:
            for j in range(3):
                m('blade',GOLD,(s*.125,1.371,z-.024-j*.051),
                  (s*(.69+.153*j),1.182-.202*j,z-.162+j*.141),.018,.016)
        if dragon:
            m('claw',GOLD,(s*.212,.854,z+.132),(s*.581,-.349,z+.845),.157,.108)
            for j in range(3):
                m('claw',LIGHT,(s*(.282+.076*j),.577-.25*j,z+.337+j*.152),
                  (s*(.558+j*.083),.351-.34*j,z+.848+.034*j),.088,.09)
            m('plume',gem,(s*.194,1.73,z-.139),(s*1.29,.55,z+.264),.039,.06)
            m('shard',PEARL,(s*.194,1.633,z-.034),(s*.191,1.727,z-.359),.059,.049)
    m.jewel((0,1.222,z+.291),(0,.61,.79),.105,gem)
    for j in range(5 if not dragon else 9):
        y=.622-j*(.185 if dragon else .266)
        m('shard',GOLD if j%2==0 else edge,(0,y,height+.342),
           (0,y-.376,height+(.894 if dragon else .516)),.133,.087)
    if wolf:
        for s in SIDES:
            for i in range(4):
                m('claw',crest if i%2==0 else ICE,(s*.218,.792,height+.341),
                  (s*(.471+i*.067),-.479+i*.147,height+.93-i*.203),.189,.152,(s,0,.7))
            m('claw',PEARL,(s*.175,1.479,z-.126),(s*.196,1.538,z-.397),.056,.057)
    if dragon:
        for s in SIDES:
            m('joint',GOLD,(s*.176,.257,height+.16),(s*1.33,.13,2.157),.096)
            m('blade',LIGHT,(s*1.31,.115,2.135),(s*2.61,-.523,2.497),.097,.073)
            for i in range(8):
                f=i/7
                start=(s*(.54+1.01*f),.16-.175*f,1.68+.508*f)
                tip=(s*(.65+2.054*f),-1.83+1.34*f,1.14+1.24*f)
                m('plate',RUBY if i%2 else SCARLET,start,tip,.292,.146)
                m('shard',GOLD,(start[0],start[1],start[2]+.13),tip,.054,.088)
    m.joint='tail'
    if cat or dragon:
        knots=[(0,-.75,height),(.37,-1.59,.75),(.958,-1.932,1.083),
               (1.24,-1.701,1.581),(1.06,-1.211,1.84)]
        if dragon:knots=[(0,-1.019,.878),(-.561,-1.89,.558),(-1.615,-2.231,.788),
                          (-2.187,-1.842,1.181),(-2.34,-.91,1.43)]
        for j,(a,b) in enumerate(zip(knots,knots[1:])):
            width=(.29-j*.048) if dragon else .094
            m('joint',fur,np.subtract(a,np.subtract(b,a)*.12),np.add(b,np.subtract(b,a)*.12),width)
            m.bands(GOLD,a,b,width*1.03,[.07,.43],.157)
            if dragon:
                m('claw',edge,a,(a[0]-.214,a[1]-.221,a[2]+.619),.111,.109)
        m('shard',edge,knots[-2],(.586,-.959,2.186) if cat else (-2.563,-.22,1.93),.162,.134)
    else:
        for j in (range(-4,5) if fox else [0]):
            theta=j*.35
            d=np.array([sin(theta),-cos(theta),0])
            start=np.array([0,-.637,height])
            end=start+d*(2.22 if fox else 1.98)
            end[2]+=1.12-.19*abs(j) if fox else .02
            mid=(end+start)/2
            m('plume',crest if fox else fur,start,end,.279 if fox else .381,.25)
            for k in SIDES:
                tangent=np.array([-d[1],d[0],0])*k
                m('plume',fur if fox else crest,start+tangent*.072,mid+d*.6+tangent*.313,.155,.132)
            m('plume',edge if fox else PEARL,mid+[0,0,.14],end+d*.19+[0,0,.237],.192,.191)
            m('claw',GOLD,mid+[0,0,.264],end+d*.132+[0,0,.663],.048,.051)


def hawk(m):
    m('hull','0c516b',(0,-1.11,1.183),(0,1.02,1.29),.488,.449)
    m('hull',PEARL,(0,.44,1.38),(0,1.317,1.37),.354,.327)
    m('claw',GOLD,(0,1.13,1.31),(0,1.701,1.172),.139,.142,(0,0,-1))
    for i in range(-4,5):
        m('plate','128193' if i%2 else '73e9dc',(0,-.49,1.15),
          (i*.211,-2.283+.128*abs(i),1.32),.186,.094)
        m('blade',GOLD,(0,-.63,1.26),(i*.189,-2.13+.128*abs(i),1.382),.037,.043)
    for s in SIDES:
        m('blade',INK,(s*.081,1.378,1.437),(s*.452,.741,1.612),.097,.083)
        m('shard',GOLD,(s*.136,1.358,1.477),(s*.45,.823,1.616),.053,.063)
        for i in range(4):
            m('claw',PEARL if i%2 else LIGHT,(s*.149,.871,1.587),
              (s*(.641-.062*i),.101-.062*i,1.59+.064*i),.095,.101)
        m.joint='wingL' if s<0 else 'wingR'
        for row,(plumage,count) in enumerate([('083959',13),('077b8a',11),('35d5bf',9),('caffea',7)]):
            for i in range(count):
                u=i/(count-1)
                x=.24+u*1.473
                start=(s*x,.49+.132*u,1.275+x*.288+row*.091)
                reach=(1-.179*row)
                tip=(s*(x+(.14+1.47*u)*reach),.539-(2.013-1.775*u*u)*reach,
                     1.343+x*.288+reach*(.611*u-.23)+row*.084)
                m('plate',plumage,start,tip,.207-row*.016,.117)
                if row==0 or row==2:
                    m('blade',GOLD if row==2 else '47cbfa',np.add(start,[0,0,.085]),
                      np.add(tip,[0,0,.081]),.027,.048)
        m('claw',GOLD,(s*.35,.548,1.537),(s*1.991,.775,2.109),.087,.077)
        m.joint='body'
    m.jewel((0,.956,1.676),(0,.23,.97),.128,'07bfc1')


def cobra(m):
    # Overlapping diamond scales follow a tapered, S-shaped spine.
    knots=[]
    for i in range(21):
        u=i/20
        a=u*2.62*pi+.43
        knots.append(np.array([(1.245-.825*u)*cos(a),(.864-.465*u)*sin(a)-.536, .153+.624*u]))
    knots.extend(np.array(p) for p in [(-.451,-.538,.86),(-.301,-.498,1.153),(-.116,-.169,1.623),(0,.24,1.954)])
    for i,(a,b) in enumerate(zip(knots,knots[1:])):
        rad=min(.274,.048+i*.017)
        d=b-a
        m('joint','12574b',a-d*.36,b+d*.43,rad,rad)
        m('shard','79ed89' if i%3 else GOLD,b+[0,0,rad*.83],a-d*.93+[0,0,rad*1.39],rad*.773,rad*.41)
        if i%4==1:m.bands(GOLD,a,b,rad*1.07,[.35],.316)
    for s in SIDES:
        for i in range(8):
            f=i/7
            base=(s*.088,.044-f*.26,1.978-f*.701)
            end=(s*(1.088-.453*f),-.565,.641+f*.963)
            m('plate','29b065' if i%2 else '075658',base,end,.225,.17,(0,1,0))
            m('shard',GOLD,(base[0],base[1]+.111,base[2]+.09),
              (end[0],end[1]+.137,end[2]+.06),.054,.105,(0,1,0))
        m('blade',GOLD,(s*.186,.149,1.864),(s*.891,-.42,2.42),.107,.094)
        m('claw',PEARL,(s*.196,1.116,1.77),(s*.146,1.239,1.266),.066,.074)
        m('claw','38cc73',(s*.297,.39,1.938),(s*.713,-.171,2.199),.144,.136)
    m('plate','0a5a43',(0,-.027,1.955),(0,1.574,1.632),.575,.328)
    m('plate','55d970',(0,.196,2.131),(0,1.408,1.786),.433,.251)
    for s in SIDES:
        m('shard',INK,(s*.186,1.255,1.888),(s*.586,.466,2.097),.134,.142)
        m('shard','ff7135',(s*.235,1.172,1.992),(s*.59,.596,2.148),.068,.087)
        m('blade',RED,(0,1.287,1.706),(s*.127,1.923,1.581),.021,.019)
    m.jewel((0,.602,2.31),(0,.43,.9),.136,'bbff48')
