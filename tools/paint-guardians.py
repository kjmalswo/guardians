"""Bake the reference palettes onto the untextured, +Z-facing GLBs.
Landmarks are in a 1000-unit orthographic cube (X right, Y down, Z back).
The same vertex paint is shared by every level of detail.
"""
from pathlib import Path
import sys
import numpy as np


def normals(p, f):
    a, b, c = (p[f[:, i]] for i in range(3))
    face = np.cross(b - a, c - a)
    n = np.stack([np.bincount(f.ravel(), np.repeat(v, 3), minlength=len(p)) for v in face.T], axis=1)
    return n / np.maximum(1e-12, np.linalg.norm(n, axis=1, keepdims=True))


def rgb(s):
    return np.array(list(bytes.fromhex(s)), float)


def ramp(x, a, b):
    t = np.clip((x-a)/(b-a), 0, 1)
    return t*t*(3-2*t)


def paint(key, p, f):
    x, y, z = ((1 + p * [1,-1,-1]) * 500).T
    n = normals(p, f)
    nx, ny, nz = n.T
    # Base, ridges, recesses, muzzle or belly, ear lining.
    palette = {
        'fox': ('c32226','f14534','430f15','e9ab92','4a1116'),
        'cat': ('e69818','ffc242','502a16','ffda95','81401d'),
        'wolf': ('506783','90a4c0','192332','b1c2d6','263546'),
        'hawk': ('e1d6d4','fff9f1','464456','fff7f1','938288'),
        'snake': ('207035','51ae57','0c2b1c','80c969','124425'),
        'unicorn': ('bea9d0','fff1ff','3c2457','edddfa','74588f'),
        'spider': ('302239','725581','160e20','972153','532041'),
        'dragon': ('8311a0','ce3ade','310b42','d75be7','520b68'),
    }
    base, light, dark, pale, lining = map(rgb, palette[key])
    gold = rgb('ffb438')
    shade = np.clip(0.26 + ny*.25 + nz*.15,0,1)
    col = base+(light-base)*shade[:,None]

    def ink(mask, color, strength=1.):
        a = (mask * strength)[:,None]
        col[:] += (color-col)*a

    def star(cx,cy,r,limit):
        dx,dy=(x-cx)/r,(y-cy)/r
        a=np.arctan2(dx,dy)
        d=np.hypot(dx,dy)
        reach=.44+.56*np.maximum(0,np.cos(8*a))**2
        ink(limit & (d < reach+.07), rgb('8e4111'))
        ink(limit & (d < reach), gold)
        ink(limit & (d < .51), rgb('b1550e'))
        ink(limit & (d < .42), rgb('ffdc6c'))
        ink(limit & (np.hypot(dx+.11,dy+.15)<.16),rgb('fff7cf'))

    def eyes(cx,cy,dx,w,h,slant,limit):
        u=(abs(x-cx)-dx)/w
        v=(y-cy)/h+slant*u
        a = u*u+v*v
        ink(limit & (a<3.3),dark,.62)
        ink(limit & (a<1.92),rgb('180f15'))
        ink(limit & (a<1),rgb('ff940c'))
        ink(limit & (a<.62),rgb('ffdf59'))
        ink(limit & (a<.93) & (abs(u)<.16),rgb('26120c'))

    def necklace(d, center, rad, slope, mask):
        line = y - (center - d*slope)
        ink(mask & (abs(line)<rad*1.7),dark)
        ink(mask & (abs(line)<rad),rgb('eb9222'))
        ink(mask & (abs(line)<rad*.68),gold)
        ink(mask & (abs(line+rad*.45)<rad*.2),rgb('ffec92'))
        gem = d/(rad*1.27)+abs(y-center-rad*.7)/(rad*2.45)
        ink(mask & (gem<1.15),rgb('85400b'))
        ink(mask & (gem<1),gold)
        ink(mask & (gem<.77) & (y<center+rad*.6),rgb('ffdf72'))

    if key == 'unicorn':
        d=abs(x-447)
        # Lavender coat with pearlescent stockings, and locks following the swept mane.
        tail=(z>824)&((x>579)|(y<581))&(y<834)
        mane=(z>194)&(z<473)&(y<368+1.1*(426-x))&(x<412)
        mane|=(y<333)&(z<481)&(d>54)&(z>161)&(x<540)
        mane|=(y<183)&(z>163)&(z<390)
        locks=np.sin(.043*(x+.56*y+.48*z)+2*np.sin(y*.023+z*.008))
        locks[tail]=np.sin((x[tail]-.46*z[tail])*.044+2.4*np.cos(y[tail]*.014))
        ink(mane|tail,dark)
        ink(mane|tail,rgb('ab86cb'),ramp(locks,-.7,.15))
        ink(mane|tail,pale,.88*ramp(locks,.41,1))
        ink((y>566)&~tail,pale,.5)
        ink((y>559)&(y<866)&~tail,lining,ramp(abs(d-57-22*np.sin(.031*y)),11,4))
        ink((y>475)&(y<610)&(z<321)&(d<118),dark,ramp(abs(d-59-.003*(y-600)**2),14,6))
        ear=(y<184)&(d>25)&(z<216)
        ink(ear,pale)
        ink(ear,lining,ramp(abs(d-53),19,9)*ramp(y,173,144))
        ink((z<173)&(y>184)&(y<327),pale,.91)
        ink((z<185)&(y<253-d*.84),lining)
        ink((z<88)&(y>289),lining,.66)
        ink((z<85)&(abs(d-15)<5)&(abs(y-305)<10),dark)
        eyes(447,230,35,7,4.8,.65,z<138)
        star(447,209,21,z<163)
        horn=(d<25)&(z<129)&(y<190)
        ink(horn,rgb('ffdaa2'))
        ink(horn,gold,.74*ramp(np.sin(.43*y+.28*x),-.1,.67))
        ink(horn&(y>173),gold)
        ink(y>899,gold)
        necklace(d,450,8,.73,(z<283)&(d<99)&(y>337))
        ink((d/18+abs(y-470)/35<1)&(z<237),gold)
    elif key == 'spider':
        d=abs(x-500)
        # Trace the curved panels down the abdomen, continuing across the dorsal surface.
        abdomen=(z>456)&(d<195)&(y<556)
        a=np.arctan2(d, np.maximum(1, 433-y+.32*(z-480)))
        bands=a*3.65-.003*(z-500)+.001*(y-350)
        ink(abdomen,dark,.68)
        ink(abdomen&(abs(bands)<.46),pale)
        ink(abdomen&(bands>1.05)&(bands<1.84),light,.87)
        ink(abdomen&(bands>2.45)&(bands<3.26),pale,.9)
        ink(abdomen&(bands>4.1)&(bands<4.6),lining)
        leg=(d>146)&~abdomen
        joint=np.maximum(0,np.sin((y-.56*d+.18*z)*.032))
        ink(leg,dark,.68)
        ink(leg,light,ramp(ny,-.35,.83)*.9)
        ink(leg&(d>181),pale,ramp(joint,.52,.9)*ramp(y,678,528))
        ink(leg,pale,.69*ramp(y,685,812))
        face=(d<151)&(z<358)&(y<649)
        ink(face,light,ramp(y,578,450)*.8)
        ink(face&(y>555-.38*d),dark,.66)
        eyes(500,564,52,22,8,.98,face&(z<285))
        star(500,481,31,face)
        necklace(d,638,7,.78,(d<116)&(z<283)&(y>536))
        ink((d<26)&(z<220)&(y>594)&(y<622),rgb('f6c695'))
        # The supplied mesh already contains its ring.
        ring=(abs(z-440)<10)&(abs(np.hypot(d,y-380)-191)<10)
        ink(ring,gold)
    elif key in ('fox','cat','wolf'):
        cx, sy, ex, ey, nose, chest, size = {
            'fox':(420,281,27,309,362,472,1.),
            'cat':(425,231,35,263,308,447,1.),
            'wolf':(436,312,27,340,390,498,.9)
        }[key]
        d=abs(x-cx)
        # Stripes continue around the flanks and the outside of the tail.
        tail = (z>715) | ((z>594)&(y<479))
        wave = y + .24*(z-460) + 20*np.sin(z*.019)
        ink((z>220)&~tail&(y>345)&(y<620), dark, .86*ramp(abs(wave-518),22,12))
        ink((z>220)&~tail&(y>345)&(y<620),light, .5*ramp(abs(wave-470),18,3))
        tailLine = x - (624 + .27*(y-160) - .0016*(y-165)**2)
        ink(tail, dark, ramp(abs(tailLine),22,13))
        ink(tail, light, .6*ramp(abs(tailLine+58),32,0))
        ink(tail & (y<205),light,.6)
        lower=(y>chest+82)&(y<770)&~tail
        band=(y-chest-120)+1.85*(d-44)-16*np.sin(z*.04)
        ink(lower,dark,.91*ramp(abs(band-39),26,12))
        ink(lower,dark,.6*ramp(abs(band-146),19,9))
        ink((y>nose)&(y<chest+125)&(z<220),dark,.8*ramp(abs(y-chest-96+.9*d),24,10))
        ink((y>nose)&(y<chest)&(z<165)&(d<(chest-y)*.44),pale,.83 if key!='fox' else .08)
        necklace(d,chest,10,.88,(z<194)&(d<84)&(y>nose+16))
        face=(z<158)&(y<nose+13)
        ear_top={'fox':148,'cat':143,'wolf':251}[key]
        ear_height=sy-ear_top
        ear_t=(y-ear_top)/ear_height
        ear_width= (21 if key=='fox' else 27)*ramp(ear_t,.03,.64)
        ear_line=46 if key=='fox' else 77-24*ear_t if key=='cat' else 45-10*ear_t
        ink(face&(ear_t<.86)&(abs(d-ear_line)<ear_width)&(nz>.14),lining)
        ink(face&(ear_t<.8)&(abs(d-ear_line)<ear_width*.67)&(nz>.2),dark,.69)
        cheek = y-ey + .32*d
        ink(face & (cheek>23)&(cheek<48)&(d>13),pale,.74)
        ink(face & (cheek>46)&(d>30),dark,.48)
        ink(face & (y>ey+8) & (d<.49*(y-ey)+4),pale,.84)
        ink(face & (np.hypot(d/(13*size), (y-nose)/8)<1)&(z<24),rgb('2b161a'))
        star(cx,sy,22*size,face)
        eyes(cx,ey,ex,12 if key!='cat' else 15,6 if key!='cat' else 9,1.08,face)
    elif key == 'hawk':
        d=abs(x-500)
        halo=(abs(np.hypot(x-497,y-292)-140)<7)&(abs(z-381)<14)
        wing=(d>104)&~halo
        line=y-274-.68*(d-190)-.0014*(d-248)**2
        ink(wing,dark,ramp(abs(line-80),29,15)*ramp(d,190,254)*ramp(d,455,380))
        ink(wing,light,.43*ramp(ny,-.5,.5))
        ink((d<105)&(y>403)&(z<345),dark,ramp(abs(y-585+d*.92),22,9))
        ink((d<88)&(y<420),pale,.64)
        necklace(d,466,9,1.05,(d<86)&(z<342)&(y>379))
        ink((z<291)&(d<25)&(y>324)&(y<388),gold)
        ink((y>796)&(d>48)&(z<325),gold)
        star(499,290,24,z<285)
        eyes(500,316,33,11,6,1,z<314)
        ink(halo,gold)
    elif key == 'snake':
        halo=(abs(np.hypot(x-502,y-194)-187)<11)&(z>687)&(y<395)
        along=y+.18*x+50*np.sin((x-380)*.008+z*.003)+.12*z
        coils=(y>665)|((y>552)&(z<430))
        ink(coils,dark,.94*ramp(np.cos(along*.035),.12,.55))
        ink(coils,light,.56*ramp(np.cos(along*.035+2),.1,1))
        center=np.interp(y,[250,360,470,590,690],[506,482,440,536,592])
        d=abs(x-center)
        neck=~coils & (y>227)
        ink(neck,dark,ramp(d,55,92))
        ink(neck,pale,ramp(d,80,15)*ramp(nz,.12,.93)*.87)
        ink(neck,dark,.87*ramp(abs(y-525-.42*(x-500)),38,24))
        ink((y<265)&(z<580),light,.62*ramp(nz,0,1))
        necklace(abs(x-484),428,16,.72,(y>313)&(y<508)&(z<724)&(abs(x-484)<101))
        eyes(506,201,52,15,10,1.06,z<550)
        star(506,158,38,z<540)
        ink(halo,gold)
    else:
        d=abs(x-500)
        wing=(d>98)&(y<712)&(z>345)
        rib=np.arctan2(y-238,d-150)
        ink(wing,dark,.86)
        ink(wing,base,ramp(abs(np.sin(rib*4.15)),.34,.84)*.79)
        ink(wing,light,.5*ramp(y,313,660))
        ink(wing,light,.65*ramp(ny,.18,.92))
        ink(wing&(y<302+.43*(d-200)),light,.36)
        ink((y>314)&(z<342)&(d<90),dark,ramp(d,20,76)*.85)
        ink((y>309)&(d<36)&(z<349),pale,.64*ramp(nz,.15,.87)*ramp(d,36,21))
        ink((y>388)&(d<60)&(z<349),dark,.63*ramp(np.cos(.165*(y+.78*d)),.35,.97))
        ink((y>404)&(y<780)&(z<362)&(d>52)&(d<151),dark,.74*ramp(abs(d-74-.26*(y-596)),15,5))
        ink((y>600)&(z>437),dark,.71*ramp(ny,.3,-.7))
        ink((y<259)&(d<71)&(z<361),light,.7)
        ink((y>791)&(z<279),gold)
        ink((d>181)&(z<300)&(y>462)&(y<650),gold)
        necklace(d,384,7,.77,(y>322)&(z<340)&(d<60))
        star(501,256,18,z<310)
        eyes(501,275,16,7.6,4.75,1,z<310)

    # Edge occlusion from local curvature enhances the original carved facets.
    src, dst = f.ravel(),np.roll(f,1,axis=1).ravel()
    weights = np.bincount(src, minlength=len(p)).clip(1)
    mean = np.stack([np.bincount(src, v[dst], minlength=len(p))/weights for v in p.T], axis=1)
    curvature = np.sum((mean-p)*n,axis=1)
    col *= (1-.24*ramp(curvature,.0003,.0035))[:,None]
    # Soften scan noise along smooth faces without blending across creases.
    proximity = np.maximum(0, np.sum(n[src]*n[dst],axis=1))**2
    smooth = np.stack([np.bincount(src, v[dst]*proximity, minlength=len(p)) for v in n.T],axis=1)
    n = n + smooth / weights[:,None]
    n /= np.maximum(1e-12, np.linalg.norm(n,axis=1,keepdims=True))
    return np.clip(col,0,255).astype('uint8'),n


if __name__=='__main__':
    for filename in sys.argv[1:]:
        path=Path(filename)
        raw=path.read_bytes()
        size=int.from_bytes(raw[:4],'little')
        p=np.frombuffer(raw,'<f4',offset=4,count=size*3).reshape(-1,3)
        f=np.frombuffer(raw,'<u4',offset=4+size*12).reshape(-1,3)
        color,n=paint(path.stem,p,f)
        path.with_suffix('.paint').write_bytes(color.tobytes()+np.rint(n*127).astype('i1').tobytes())
