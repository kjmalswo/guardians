import { BufferAttribute, BufferGeometry, ShaderMaterial } from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
const { modelLod: lod, spiritAlpha, spiritClearance } = window.GAME_DB.rules

// Share the painted surface and normals across all three index buffers.
export async function decodeGuardian({ vertices, count, lod }, inflate) {
  const [packed, ...indices] = await Promise.all([inflate(vertices), ...lod.map(([, data]) => inflate(data))])
  await MeshoptDecoder.ready
  const bytes = new Uint8Array(count * 12)
  MeshoptDecoder.decodeVertexBuffer(bytes, count, 12, packed)
  const view = new DataView(bytes.buffer)
  const xyz = new Float32Array(count * 3)
  const normals = new Int8Array(count * 3)
  const colors = new Uint8Array(count * 3)
  for (let i = 0; i < xyz.length; i++) {
    const off = Math.floor(i / 3) * 12,
      c = i % 3
    xyz[i] = view.getInt16(off + c * 2, true) / 16384
    normals[i] = bytes[off + 6 + c]
    colors[i] = bytes[off + 9 + c]
  }
  const position = new BufferAttribute(xyz, 3),
    normal = new BufferAttribute(normals, 3, true),
    color = new BufferAttribute(colors, 3, true)
  const levels = lod.map(([length], i) => {
    const faces = new Uint32Array(length)
    MeshoptDecoder.decodeIndexBuffer(new Uint8Array(faces.buffer), length, 4, indices[i])
    const mesh = new BufferGeometry()
    mesh.setAttribute('position', position)
    mesh.setAttribute('normal', normal)
    mesh.setAttribute('color', color)
    mesh.setIndex(new BufferAttribute(faces, 1))
    return mesh
  })
  return [['body', levels.at(-1), null, levels]]
}

export function detailLevel(pixels, current) {
  let level = current ?? 0
  const margin = current === undefined ? 0 : lod.hysteresis
  while (level < lod.pixels.length && pixels > lod.pixels[level] * (1 + margin)) level++
  while (level > 0 && pixels < lod.pixels[level - 1] * (1 - margin)) level--
  return level
}

// Smooth joint weights in the authored rest space work identically at every LOD.
const vertexShader = `
  uniform float phase, effort, stride, pulse;
  varying vec3 paint, N;
  mat2 turn(float a) {float c=cos(a), s=sin(a); return mat2(c,s,-s,c);}
  void main(){
    vec3 p=position, n=normal;
    float breathe=sin(phase*.54), side=sign(p.x);
    #if defined(HAWK) || defined(DRAGON)
      float wing=smoothstep(.17,.39,abs(p.x));
      #ifdef DRAGON
        wing*=smoothstep(-.31,-.16,p.z)*(1.-smoothstep(.27,.37,p.z));
        wing*=max(smoothstep(.4,.5,abs(p.x)),smoothstep(-.15,.08,p.y));
        float tail=smoothstep(.00,.46,-p.z)*(1.-smoothstep(-.34,-.12,p.y));
        p.z+=.105*tail*sin(phase*.73+p.x*4.);
        p.y+=.033*tail*cos(phase*.73+p.x*4.);
      #endif
      float flap=sin(phase-.83*abs(p.x))*(.40+.31*effort);
      float tip=sin(phase-1.5)*smoothstep(.46,1.,abs(p.x));
      mat2 roll=turn(side*wing*(flap+.16*tip));
      vec2 shoulder=vec2(side*.2,.18);
      p.xy=shoulder+roll*(p.xy-shoulder);
      n.xy=roll*n.xy;
      p.z+=wing*abs(p.x)*(.14*cos(phase-.6)-.17*effort);
      p.y+=.014*breathe*(1.-wing);
    #elif defined(SPIDER)
      float leg=smoothstep(.25,.5,abs(p.x));
      float gait=stride+side*1.57+6.5*p.z;
      float stepSize=.025+.105*effort;
      p.z+=leg*stepSize*cos(gait);
      p.y+=leg*stepSize*max(0.,sin(gait));
      p.x+=leg*stepSize*side*.31*sin(gait);
      p.y+=smoothstep(.05,.6,-p.z)*.036*breathe;
      p.z+=smoothstep(.28,.56,p.z)*.074*pulse;
    #elif defined(UNICORN)
      float front=smoothstep(-.1,.24,p.z);
      float gait=stride+3.14159*step(-.105,p.x);
      float legs=(1.-smoothstep(-.51,-.09,p.y))*(1.-smoothstep(.17,.27,p.x));
      vec2 joint=vec2(-.08,mix(-.58,.38,front));
      mat2 swing=turn(legs*(.07+.54*effort)*sin(gait)*mix(-1.,1.,front));
      p.yz=swing*(p.yz-joint)+joint;
      n.yz=swing*n.yz;
      p.y+=legs*.105*effort*max(0.,cos(gait)*mix(-1.,1.,front));
      float locks=smoothstep(.57,.91,-p.z)*smoothstep(.13,.32,p.x);
      p.x+=locks*.085*sin(phase+p.y*3.);
      float neck=smoothstep(.12,.48,p.y)*smoothstep(.11,.49,p.z);
      mat2 nod=turn(neck*(.041*breathe+.29*pulse));
      p.yz=nod*(p.yz-vec2(.14,.39))+vec2(.14,.39);
      n.yz=nod*n.yz;
      p.x+=.036*breathe*smoothstep(.2,.51,-p.x);
    #elif defined(SNAKE)
      float neck=smoothstep(-.54,.68,p.y);
      float sway=sin(phase*.54-p.y*1.8);
      p.x+=neck*sway*(.095+.048*effort);
      p.z+=neck*(.04*breathe+.14*effort);
      p.y+=neck*(.031*cos(phase*.54-p.y)-.055*effort);
      p.xz*=1.+.013*breathe*(1.-neck);
      n.xz=turn(.18*neck*sway)*n.xz;
    #else
      // Diagonal pairs move together. Lift during recovery; settle on the support stroke.
      float front=smoothstep(.0,.36,p.z);
      float hip=-.15;
      #ifdef WOLF
        vec2 joint=vec2(-.09,mix(-.13,.70,front));
      #else
        vec2 joint=vec2(-.09,mix(-.31,.74,front));
      #endif
      float leg=(1.-smoothstep(-.38,-.04,p.y))*(1.-smoothstep(.43,.57,-p.z));
      float walk=sin(stride)*clamp((p.x-hip)*29.,-1.,1.)*mix(-1.,1.,front);
      float lift=max(0.,cos(stride)*clamp((p.x-hip)*29.,-1.,1.)*mix(-1.,1.,front));
      mat2 swing=turn(leg*walk*.46*effort);
      p.yz=swing*(p.yz-joint)+joint;
      n.yz=swing*n.yz;
      p.y+=leg*lift*.082*effort;
      float tail=smoothstep(.22,.88,-p.z)*smoothstep(-.4,-.11,p.y);
      float wag=sin(phase*.83+2.9*p.z-.8*p.y);
      p.x+=tail*wag*(.105+.058*effort);
      p.y+=tail*.05*cos(phase*.83+2.9*p.z);
      float head=smoothstep(.08,.33,p.y)*smoothstep(.28,.63,p.z);
      p.y+=head*(.017*breathe+.022*effort*cos(2.*stride));
      p.x+=head*.015*sin(phase*.41);
      p.x+=(p.x+.12)*.045*breathe*(1.-leg)*(1.-head)*(1.-tail);
    #endif
    N=normalMatrix*n;
    paint=color;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`
const fragmentShader = `
  varying vec3 N,paint;
  uniform float pulse, rival, alpha;
  void main(){
    vec3 n=normalize(N);
    float key=max(0.,dot(n,normalize(vec3(-.42,.72,.64))));
    float rim=pow(1.-abs(n.z),3.);
    float gold=smoothstep(.27,.51,paint.r-paint.b)*smoothstep(.46,.7,paint.g);
    vec3 lit=paint*(.63+.49*key+.17*gold)+pow(key,14.)*(.05+gold*.26);
    lit+=rim*mix(vec3(1.,.72,.44),vec3(1.,.18,.28),rival)*(.27+.27*pulse+.41*rival);
    gl_FragColor=vec4(lit,alpha);
  }`
export function guardianMaterial(name, ghost) {
  return new ShaderMaterial({
    vertexColors: true,
    transparent: ghost,
    defines: { [name.toUpperCase()]: 1 },
    vertexShader,
    fragmentShader,
    uniforms: {
      phase: { value: 0 },
      stride: { value: 0 },
      effort: { value: 0 },
      pulse: { value: 0 },
      rival: { value: 0 },
      alpha: { value: 1 },
    },
  })
}

export function poseGuardian(actor, t, heading, moving, cast, hostile, pixels, pet = false) {
  const level = detailLevel(pixels, actor.level)
  if (actor.level !== level) {
    actor.level = level
    actor.body.geometry = actor.levels[level]
  }
  const u = actor.mat.uniforms
  const dt = Math.min(0.1, Math.max(0, t - (actor.lastTime ?? t)))
  const weight = 1 - Math.exp(-dt * 12)
  if (actor.lastTime === undefined) {
    actor.rotation.order = 'YXZ'
    actor.rotation.y = heading
    u.phase.value = pet ? actor.id : 0
    u.stride.value = u.phase.value
  }
  actor.lastTime = t
  const delta = heading - actor.rotation.y
  actor.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * weight
  const effort = (u.effort.value += (+!!moving - u.effort.value) * weight)
  u.phase.value += dt * (4.6 + effort * 3.4)
  u.stride.value += dt * (6 + effort * 7)
  u.pulse.value = cast
  u.rival.value = +hostile
  u.alpha.value = pet ? 1 : spiritAlpha + cast * (1 - spiritAlpha)
  const bank = Math.max(-0.31, Math.min(0.31, Math.sin(delta) * -0.4))
  actor.rotation.z += (bank * effort - actor.rotation.z) * weight
  actor.rotation.x = 0.13 * effort
  if (pet) {
    actor.body.position.y = 0.64 + 0.032 * Math.abs(Math.cos(u.stride.value))
  } else {
    // Preserve clearance above the field when a large winged spirit casts.
    actor.position.y =
      Math.max(1.03, actor.scale.y * spiritClearance) + 0.16 * effort + 0.077 * Math.sin(u.phase.value * 0.88)
  }
}
