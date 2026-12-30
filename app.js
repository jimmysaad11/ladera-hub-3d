// Ladera Hub: live model. Units are metres, y is up, south is +z.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MeshoptDecoder as WasmDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const $ = s => document.querySelector(s), V3 = THREE.Vector3, PI = Math.PI;
const Q = new URLSearchParams(location.search), TEST = Q.has('test');
const phone = Q.has('phone') || matchMedia('(pointer:coarse)').matches;
const P = (x, y, z) => new V3(x - 140, z, 145 - y);          // drawing coordinates to the scene

// two qualities on one link: full detail on computers, a lighter set on phones; the button in the page switches
let QL = null; try { QL = localStorage.getItem('ladera-quality'); } catch {} if (Q.has('hi')) QL = 'hi'; if (Q.has('lo')) QL = 'lo';
const HI = QL ? QL === 'hi' : !phone;
const HTEX = new Set(['cobble', 'cobble_n', 'deck', 'deck_n', 'floor', 'floor_n', 'hexpave', 'hexpave_n', 'roof', 'shops', 'signs', 'tree', 'matlas', 'mural', 'msign', 'mfloor', 'mstone', 'mblack', 'mwhite', 'track', 'katlas', 'ksign', 'brick', 'kconc', 'kfloor', 'checker', 'kreal', 'kreal_n', 'brick_n', 'kconc_n', 'kwood']);
// ------------------------------------------------------------ loading with real progress
let got = 0; const TOTAL = HI ? 41e6 : 19e6;
const tick = n => { got += n; const p = Math.min(99, got / TOTAL * 100 | 0); $('#bar i').style.width = p + '%'; $('#pct').textContent = p + '%'; };
async function bytes(url) {
  const r = await fetch(url); if (!r.ok) throw Error(url + ' ' + r.status);
  if (!r.body) { const b = await r.arrayBuffer(); tick(b.byteLength); return new Uint8Array(b); }
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; tick(value.length); }
  const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o;
}
const gunzip = async u => u[0] === 0x1f && u[1] === 0x8b ? new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : u;

const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance', preserveDrawingBuffer: TEST });
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = .40;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
let ratio = Math.min(devicePixelRatio, phone ? 1.6 : 2); renderer.setPixelRatio(ratio);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, .25, 2600);
const aniso = Math.min(HI ? 16 : 8, renderer.capabilities.getMaxAnisotropy());

const tl = new THREE.TextureLoader();
function tex(n, color = true, rep = true) {
  const t = tl.load((HI && HTEX.has(n) ? 'h/' : 't/') + n + '.webp', () => tick(HI ? 260000 : 90000));
  if (color) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
}

const b64 = async u => { const s = JSON.parse(new TextDecoder().decode(await bytes(u)))[0]; if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const o = new Uint8Array(s.length * 3 / 4 - (s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0)); for (let i = 0, k = 0; i < s.length; i += 262144) { const c = atob(s.slice(i, i + 262144)); for (let j = 0; j < c.length; j++) o[k++] = c.charCodeAt(j); } return o; };
const [J, WB, PB, LB, HB] = await Promise.all([bytes('world_data.json').then(b => JSON.parse(new TextDecoder().decode(b))), b64('world.json'), b64('people.json'), b64('light.json').then(gunzip), HI ? b64('high.json') : null]);
// the fast decoder needs WebAssembly; the plain JavaScript one takes over where that is blocked
const MeshoptDecoder = await (WasmDecoder.ready || Promise.reject()).then(() => WasmDecoder, async () => { const m = await import('./meshopt_js.js'); return m.MeshoptDecoder || m.default; });
const BUF = { world: WB, people: PB, high: HB }, best = n => HI && J.mesh[n + '!'] ? n + '!' : n;

// ------------------------------------------------------------ geometry decoding
const cache = {};
function geo(name) {
  if (cache[name]) return cache[name];
  const e = J.mesh[name], b = BUF[e.f], dec = (r, n, s, m) => { const o = new Uint8Array(n * s); MeshoptDecoder.decodeGltfBuffer(o, n, s, b.subarray(r[0], r[0] + r[1]), m, 'NONE'); return o; };
  const g = new THREE.BufferGeometry(), V = e.v;
  const q = new Uint16Array(dec(e.p, V, 8, 'ATTRIBUTES').buffer), p = new Float32Array(V * 3);
  for (let i = 0; i < V; i++) for (let j = 0; j < 3; j++) p[i * 3 + j] = e.lo[j] + q[i * 4 + j] / 65535 * e.sz[j];
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(dec(e.n, V, 4, 'ATTRIBUTES').buffer), 4, true));
  if (e.u) { const u = new Uint16Array(dec(e.u, V, 4, 'ATTRIBUTES').buffer), f = new Float32Array(V * 2); for (let i = 0; i < V * 2; i++) f[i] = e.ul[i & 1] + u[i] / 65535 * e.us[i & 1]; g.setAttribute('uv', new THREE.BufferAttribute(f, 2)); }
  if (e.c) g.setAttribute('aC', new THREE.BufferAttribute(dec(e.c, V, 4, 'ATTRIBUTES'), 4, true));
  if (e.j) { g.setAttribute('aJ', new THREE.BufferAttribute(new Float32Array(dec(e.j, V, 4, 'ATTRIBUTES')), 4)); g.setAttribute('aW', new THREE.BufferAttribute(dec(e.w, V, 4, 'ATTRIBUTES'), 4, true)); }
  const x = dec(e.x, e.i, e.is, 'TRIANGLES'); g.setIndex(new THREE.BufferAttribute(e.is === 4 ? new Uint32Array(x.buffer) : new Uint16Array(x.buffer), 1));
  g.computeBoundingSphere(); return cache[name] = g;
}

// ------------------------------------------------------------ light: sun, sky and the traced bounce light volume
const vol = J.vol, SUN = new V3(...vol.sun), Esun = 11;
function tex3(off) {
  const [x, y, z] = vol.n, N = x * y * z, d = new Uint8Array(N * 4); for (let i = 0; i < N; i++) { d[i * 4] = LB[off + i * 3]; d[i * 4 + 1] = LB[off + i * 3 + 1]; d[i * 4 + 2] = LB[off + i * 3 + 2]; d[i * 4 + 3] = 255; }
  const t = new THREE.Data3DTexture(d, x, y, z); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
const NV = vol.n[0] * vol.n[1] * vol.n[2] * 3, volU = { uV0: { value: tex3(0) }, uV1: { value: tex3(NV) }, uLo: { value: new V3(...vol.lo) }, uSz: { value: new V3(vol.st[0] * vol.n[0], vol.st[1] * vol.n[1], vol.st[2] * vol.n[2]) }, uSt: { value: new V3(...vol.st) }, uT: { value: 0 }, uSun: { value: SUN } };
// a second, finer light volume for the supermarket and its court; it stays off until that part has loaded
{ const one = () => { const t = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1); t.needsUpdate = true; return t; }; Object.assign(volU, { uM0: { value: one() }, uM1: { value: one() }, uMon: { value: 0 }, uMlo: { value: new V3() }, uMsz: { value: new V3(1, 1, 1) }, uMst: { value: new V3() }, uMf: { value: new THREE.Vector4() }, uK0: { value: one() }, uK1: { value: one() }, uKon: { value: 0 }, uKlo: { value: new V3() }, uKsz: { value: new V3(1, 1, 1) }, uKst: { value: new V3() } }); }
const VOL = `
precision highp sampler3D;
uniform sampler3D uV0,uV1;uniform vec3 uLo,uSz,uSt;uniform float uT;varying vec3 vWP;
uniform sampler3D uM0,uM1;uniform vec3 uMlo,uMsz,uMst;uniform vec4 uMf;uniform float uMon;uniform sampler3D uK0,uK1;uniform vec3 uKlo,uKsz,uKst;uniform float uKon;
vec3 mkt(vec3 w){vec2 d=vec2(w.x+140.,145.-w.z)-uMf.xy;return vec3(d.x*uMf.z+d.y*uMf.w,d.y*uMf.z-d.x*uMf.w,w.y+4.);}
vec3 skyAmb(vec3 n){return mix(vec3(.40,.39,.37),vec3(.60,.68,.78),n.y*.5+.5);}
vec3 volE(vec3 wp,vec3 n){vec4 mk_=vec4(0.);if(uMon>.5){vec3 p=(mkt(wp+n*.3)-uMlo+uMst*.5)/uMsz,q=min(p,1.-p)/vec3(.004,.004,.045);float k=clamp(min(q.x,min(q.y,q.z)),0.,1.);if(k>0.){vec3 a=texture(uM0,p).rgb;a=a*a*2.5;vec3 b=(texture(uM1,p).rgb*2.-1.)*3.*dot(a,vec3(.3333));mk_=vec4(max(a+.6667*vec3(dot(b,n)),a*.25),k);if(k>=1.)return mk_.rgb;}}if(uKon>.5){vec3 p=(vec3(wp.x+140.,145.-wp.z,wp.y+4.)+vec3(n.x,-n.z,n.y)*.3-uKlo+uKst*.5)/uKsz,q=vec3(min(p.xy,1.-p.xy)/.004,p.z<.5?p.z*40.+1.2:(1.-p.z)/.045);p.z=max(p.z,.02);float k=clamp(min(q.x,min(q.y,q.z)),0.,1.);if(k>0.){vec3 a=texture(uK0,p).rgb;a=a*a*2.5;vec3 b=(texture(uK1,p).rgb*2.-1.)*3.*dot(a,vec3(.3333));vec4 c=vec4(max(a+.6667*vec3(dot(b,n)),a*.25),k);if(k>=1.)return c.rgb;mk_=c;}}vec3 p=(wp+n*.75-uLo+uSt*.5)/uSz;vec3 a=texture(uV0,p).rgb;a=a*a*${vol.rg.toFixed(2)};vec3 b=(texture(uV1,p).rgb*2.-1.)*3.*dot(a,vec3(.3333));
 vec3 e=max(a+.6667*vec3(dot(b,n)),a*.12);float le_=dot(e,vec3(.3333));e=mix(vec3(le_),e,mix(.10,.45,smoothstep(.12,.9,le_)));vec3 q=min(p,1.-p)/vec3(.04,.02,.05);q.y=p.y<.5?q.y:1.;return mix(mix(skyAmb(n),e,clamp(min(q.x,min(q.y,q.z)),0.,1.)),mk_.rgb,mk_.a);}`;
const sun = new THREE.DirectionalLight(new THREE.Color(1, .93, .80), Esun);
sun.position.copy(SUN).multiplyScalar(400); sun.castShadow = true; { const n = HI && renderer.capabilities.maxTextureSize >= 8192 ? 8192 : phone ? 3072 : 4096; sun.shadow.mapSize.set(n, n); }; sun.shadow.bias = -.0004; sun.shadow.normalBias = .06; sun.shadow.radius = 1.6;
Object.assign(sun.shadow.camera, { left: -235, right: 235, top: 175, bottom: -215, near: 50, far: 800 }); scene.add(sun, sun.target); sun.layers.enable(5);
scene.fog = new THREE.FogExp2(new THREE.Color(.78, .92, 1.12), .00105);

// every material goes through here
function lit(mat, o = {}) {
  const own = mat.userData.own = { value: 0 };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, volU, { uOwn: own }, o.uniforms || {});
    const A = o.color ? 'attribute vec4 aC;varying vec4 vC;' : '', cv = o.color ? 'vC=aC*aC;vC.a=aC.a*aC.a;' : '';
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;${A}${o.vhead || ''}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${o.vnormal || ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vert || ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${cv}vec4 wp_=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwp_=instanceMatrix*wp_;\n#endif\nvWP=(modelMatrix*wp_).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uOwn;${VOL}${o.color ? 'varying vec4 vC;' : ''}${o.fhead || ''}`)
      .replace('#include <map_fragment>', o.color ? (o.mapped ? '#include <map_fragment>\n' : '') + `vec3 tint_=vec3(1.);\n#ifdef USE_COLOR\ntint_=vColor.rgb;\n#endif\n${o.tint ? 'diffuseColor.rgb*=mix(vC.rgb,vC.rgb*tint_,step(.9,vC.a));' : 'diffuseColor.rgb*=vC.rgb;'}${o.frag || ''}` : `#include <map_fragment>\n${o.frag || ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.rough || ''}`).replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${o.metal || ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.normal || ''}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      {vec3 wn_=inverseTransformDirection(normal,viewMatrix);vec3 e_=volE(vWP,wn_);e_+=vec3(.20,.185,.165)*(1.-smoothstep(.05,.42,dot(e_,vec3(.3333))));iblIrradiance=e_*PI*${o.lift || '1.'};
       #ifdef USE_ENVMAP
       if(uOwn>.5)radiance*=clamp(dot(e_,vec3(.3333))*.8+.35,.4,1.15)*${o.own || '1.'};else{float l_=dot(e_,vec3(.3333));radiance=mix(vec3(dot(radiance,vec3(.3333))),radiance,clamp(l_*1.3-.1,0.,1.))*clamp(l_*1.7,.12,1.)*${o.refl || '1.'};}
       #endif
       }`)
      .replace('#include <opaque_fragment>', `${o.out || ''}\n#include <opaque_fragment>`);
    if (o.color && !o.keepColor) s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '');
  };
  mat.customProgramCacheKey = () => JSON.stringify([o.key || '', !!o.color, !!o.tint, !!o.mapped]); return mat;
}
// woven and velvet surfaces catch light along their edges
const SHEEN = '{float s_=pow(1.-abs(dot(normalize(vViewPosition),normal)),2.6)*smoothstep(.66,.8,vC.a);outgoingLight*=1.+s_*1.1;}';
const PV = 'roughnessFactor*=.82+.42*g3(vWP*7.)+.12*g3(vWP*31.);';
const std = p => new THREE.MeshStandardMaterial({ envMapIntensity: 1, side: THREE.DoubleSide, ...p });
const nm = (n, s = 1) => ({ normalMap: tex(n, false), normalScale: new THREE.Vector2(s, s) });
// large tiled floors: break the repeat with slow brightness changes, and add grain close to the camera
const wear = { key: 'wear', frag: `{float w_=sin(vWP.x*.21+sin(vWP.z*.13)*2.)*sin(vWP.z*.17+sin(vWP.x*.11)*2.);diffuseColor.rgb*=1.+w_*.05;}` };
const white = o => lit(std({ roughness: .36, ...o }), { key: 'white', lift: '1.75', frag: 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.93),.55);' });
const TX = {
  floor: lit(std({ map: tex('floor'), ...nm('floor_n', .7), roughness: .48 }), wear), roof: lit(std({ map: tex('roof'), roughness: .75 }), wear),
  marble: lit(std({ map: tex('floor'), color: '#55565c', roughness: .28 }), wear), hexpave: lit(std({ map: tex('hexpave'), ...nm('hexpave_n', .9), roughness: .85 }), wear),
  road: null, cobble: lit(std({ map: tex('cobble'), ...nm('cobble_n', 1.2), roughness: .6 }), wear), asphalt: lit(std({ map: tex('road'), ...nm('asphalt_n', .55), roughness: .9 }), wear),
  deck: lit(std({ map: tex('deck'), ...nm('deck_n', 1), roughness: .7 })), oak: lit(std({ map: tex('oak'), roughness: .5 })), timber: lit(std({ map: tex('oak'), color: '#e8c9a0', roughness: .55 })),
  track: lit(std({ map: tex('track'), roughness: .92 })), terrazzo: lit(std({ map: tex('terrazzo'), roughness: .4 })), grass: lit(std({ map: tex('grass'), roughness: 1 }), wear), concrete: lit(std({ map: tex('concrete'), roughness: .85 })), mono: lit(std({ map: tex('beam'), color: '#f2efe8', roughness: .8 }), wear),
  plaster: white({ map: tex('wclad') }), wband: white({ map: tex('wband') }), black: lit(std({ map: tex('bclad'), color: '#4c4c4c', roughness: .4, }), { key: 'blk', refl: '.14' }),
  water: lit(std({ map: tex('mosaic'), roughness: .06 }), { key: 'water', normal: `{vec2 q=vWP.xz;vec2 g=vec2(cos(q.x*7.+uT*2.1+sin(q.y*3.)*1.4),cos(q.y*8.-uT*1.8+sin(q.x*4.)*1.3))*.05+vec2(cos(q.x*19.-uT*3.3+q.y*9.),cos(q.y*21.+uT*2.9))*.03;normal=normalize((viewMatrix*vec4(normalize(vec3(g.x,1.,g.y)),0.)).xyz);}`, frag: 'diffuseColor.rgb*=.92+.16*sin(vWP.x*9.+uT*2.+sin(vWP.z*7.-uT))*sin(vWP.z*11.-uT*1.6);' }),
  shops: new THREE.MeshBasicMaterial({ map: tex('shops'), color: new THREE.Color(1.75, 1.62, 1.45), fog: false }),
  aroof: lit(std({ map: tex('concrete'), color: '#e6d8c0', roughness: .95 }))
};
Object.assign(TX, { taupe: TX.black, blkpan: TX.black, block: TX.black, asphfar: TX.asphalt, wfloor: TX.oak, timberp: TX.timber, slat: TX.timber, aw: lit(std({ map: tex('plaster'), color: '#efe2c4', roughness: .95 })) });
for (const k of [0, 1, 2]) TX['ban' + k] = lit(std({ map: tex('ban' + k, true, false), roughness: .8, side: THREE.DoubleSide }), { key: 'ban' });
const VCm = {
  flat: lit(std({ roughness: .6 }), { key: 'flat', color: 1, lift: 'mix(1.,1.75,step(.72,vC.b))', rough: 'roughnessFactor=max(.3,vC.a);' }), metal: lit(std({ roughness: .4, metalness: .85 }), { key: 'metal', color: 1, rough: 'roughnessFactor=.38;' }),
  gloss: lit(std({ roughness: .1 }), { key: 'gloss', color: 1 }), leaf: lit(std({ roughness: .8, side: THREE.DoubleSide }), { key: 'leaf', color: 1, frag: 'diffuseColor.rgb*=1.25;' }),
  em: new THREE.MeshBasicMaterial({ color: new THREE.Color(5.5, 4.6, 3.4) })
};
const decal = n => { const t = tex(n, false, false); return new THREE.MeshBasicMaterial({ color: new THREE.Color(3.1, 3.1, 3.1), alphaMap: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); };
const glassFx = (base, tintc) => lit(std({ color: tintc, roughness: .02, transparent: true, depthWrite: false, side: THREE.DoubleSide }), { key: 'glass' + base, out: `{float f_=pow(1.-abs(dot(normalize(vViewPosition),normal)),4.);diffuseColor.a=clamp(${base}+f_*.75,0.,.92);outgoingLight=reflectedLight.indirectSpecular*1.5/max(diffuseColor.a,.12)*.42+reflectedLight.directSpecular*.6+vec3(.012,.016,.017);}` });

function add(m, cast = true, recv = true) { m.castShadow = cast; m.receiveShadow = recv; m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m); return m; }
for (const k in J.mesh) {
  const [g, m] = k.split('|'); if (g !== 'bld' && g !== 'far' || m.endsWith('!')) continue;
  const mat = VCm[m] || TX[m] || decal(m), sign = !VCm[m] && !TX[m];
  const o = add(new THREE.Mesh(geo(best(k)), mat), !sign && m !== 'em' && m !== 'shops' && k !== 'far|asphfar' && k !== 'far|asphalt', !sign); if (sign) o.renderOrder = 3;
}
const gs = add(new THREE.Mesh(geo('glass|gstore'), glassFx('.05', '#ffffff')), false, false), gr = add(new THREE.Mesh(geo('glass|grail'), glassFx('.07', '#e8f4f4')), false, false), gc = add(new THREE.Mesh(geo('glass|gcurt'), glassFx('.16', '#c8d8de')), false, false); gs.renderOrder = 4; gc.renderOrder = 4; gr.renderOrder = 5;

// ------------------------------------------------------------ sky
const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uSun: { value: SUN }, uT: volU.uT }, vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.);gl_Position=p.xyww;}',
  fragmentShader: `varying vec3 d;uniform vec3 uSun;uniform float uT;
  float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
  float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<6;i++){s+=a*n(p);p=p*2.03+vec2(17.,9.);a*=.5;}return s;}
  void main(){vec3 v=normalize(d);float y=max(v.y,0.);vec3 c=mix(vec3(1.25,1.55,1.95),vec3(.22,.55,1.45),pow(y,.42));float s=max(dot(v,uSun),0.);c+=vec3(1.,.85,.6)*(pow(s,900.)*30.+pow(s,24.)*.35);
  if(v.y>.02){vec2 p=v.xz/(v.y+.18)*1.5+uT*.004;float f=fb(p+fb(p*1.7)*.5);float k=smoothstep(.56,.80,f)*smoothstep(.02,.16,v.y);c=mix(c,mix(vec3(1.75,1.85,2.),vec3(2.7,2.65,2.5),smoothstep(.55,.95,f)+s*.3),k*.8);}
  if(v.y<0.)c=mix(vec3(1.25,1.5,1.85),vec3(.55,.52,.46),smoothstep(0.,-.12,v.y));
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  }` });
const sky = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), skyMat); sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

// ------------------------------------------------------------ many copies with levels of detail, refreshed as the camera moves
const frus = new THREE.Frustum(), frus2 = new THREE.Frustum(), M4 = new THREE.Matrix4(), sph = new THREE.Sphere(), qt = new THREE.Quaternion(), eu = new THREE.Euler();
const mat4 = q => { const m = new THREE.Matrix4(); m.compose(new V3(q[0], q[1], q[2]), qt.setFromAxisAngle(new V3(0, 1, 0), q[3]), new V3(q[4], q[5], q[6])); return m; };
const lods = [];
class Copies {                                                 // items: {m:Matrix4, p:Vector3, r, c?}; levels: [[geometry, material, maxDistance, castShadow]]
  constructor(items, levels, colored) {
    this.it = items; this.lv = levels.map(([g, mt, d, cast]) => { const k = new THREE.InstancedMesh(g, mt, Math.max(1, items.length)); if (colored) k.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 3), 3); k.count = 0; k.frustumCulled = false; k.castShadow = !!cast; k.receiveShadow = true; scene.add(k); return { k, d }; }); lods.push(this);
  }
  update(cp, all) {
    for (const l of this.lv) l.n = 0;
    for (const i of this.gate && !this.gate() ? [] : this.it) {
      const d = all ? (i.near ? 0 : 1e9) : cp.distanceTo(i.p); let l = this.lv.find(l => d < l.d); if (!l) continue;
      if (!all) { sph.center.copy(i.p); sph.radius = i.r; if (!frus.intersectsSphere(sph) && !(this.twin && mirror.rt && frus2.intersectsSphere(sph))) continue; }
      l.k.instanceMatrix.array.set(i.m.elements, l.n * 16); if (i.c && l.k.instanceColor) l.k.instanceColor.array.set(i.c, l.n * 3); l.n++;
    }
    for (const l of this.lv) { l.k.count = l.n; l.k.visible = l.n > 0; l.k.instanceMatrix.needsUpdate = true; if (l.k.instanceColor) l.k.instanceColor.needsUpdate = true; }
  }
}
const item = (q, r, y = 0) => ({ m: mat4(q), p: new V3(q[0], q[1] + y, q[2]), r, near: Math.abs(q[0]) < 165 && Math.abs(q[2]) < 140, c: q.length > 7 ? q.slice(7, 10) : null });

// furniture on the terraces
for (const n in J.inst) if (J.mesh[`I_${n}|flat`]) {
  const it = J.inst[n].map(q => item(q, 2.5, 1)); for (const k in J.mesh) if (k.startsWith(`I_${n}|`)) { const m = k.split('|')[1]; new Copies(it, [[geo(k), VCm[m] || TX[m], n.startsWith('umb') || n === 'woven' ? 400 : n === 'lamp2' || n === 'stop' ? 330 : phone ? 75 : 130, m !== 'em']]); }
}
// neighbours: apartment buildings, and the offices across South 90th Street
const nbr = (m, apt) => lit(std({ map: tex('plaster'), roughness: .85, metalness: 0 }), { key: 'nb' + apt, color: 1, tint: 1, mapped: 1, rough: 'roughnessFactor=abs(vC.a-.25)<.1?.07:abs(vC.a-.5)<.1?.35:.86;', metal: 'metalnessFactor=abs(vC.a-.5)<.1?.6:0.;', frag: '' });
const aptMat = nbr(0, 1), boxMat = lit(std({ roughness: .9 }), { key: 'aptbox', vhead: 'varying vec3 vB;varying vec3 vBs;varying vec3 vBn;', vert: 'vB=position;vBn=normal.xyz;vBs=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));', fhead: 'varying vec3 vB;varying vec3 vBs;varying vec3 vBn;', frag: `
 {vec3 s=vB*vBs;float u=abs(vBn.x)>.5?s.z:s.x;vec2 c=vec2(fract(u/3.6+.5),fract((vB.y*vBs.y-1.)/3.25));float w=step(.28,c.x)*step(c.x,.72)*step(.26,c.y)*step(c.y,.78);float far=smoothstep(1000.,250.,length(vViewPosition));
 if(abs(vBn.y)<.5)diffuseColor.rgb=mix(diffuseColor.rgb*mix(1.,.9,step(c.y,.08)),vec3(.10,.12,.14),w*mix(.35,.85,far));else diffuseColor.rgb=vec3(.74,.70,.63);}` });
const boxG = new THREE.BoxGeometry(1, 1, 1); boxG.translate(0, .5, 0); const APD = { apt0: [17, 21, 4], apt1: [19, 23, 4], apt2: [16, 19, 4], apt3: [20, 25, 4], apt4: [17, 22, 4], apt5: [18, 20, 4], apt6: [21, 22, 4], apt7: [18, 24, 4], apt8: [22, 20, 3], apt9: [17, 20, 5] };
for (const n in APD) { const near = [], far = [], [w, d, f] = APD[n]; for (const q of J.inst[n]) (Math.hypot(q[0], q[2]) < 430 ? near : far).push(item(q, 19, 7));
  new Copies(near, [[geo('N_' + n), aptMat, phone ? 80 : HI ? 210 : 140, 1], [geo('N_' + n + '~'), aptMat, 1e8, 1]], true);
  new Copies(far.map(i => ({ ...i, m: i.m.clone().multiply(new THREE.Matrix4().makeScale(w, f * 3.25 + 1.8, d)) })), [[boxG, boxMat, 1300]], true); }
for (let k = 0; k < 8; k++) new Copies(J.inst['ofc' + k].map(q => item(q, 32, 14)), [[geo('N_ofc' + k), aptMat, phone ? 260 : 520, 1], [geo('N_ofc' + k + '~'), aptMat, 1e8]]);
// trees and planting
{ const atlas = tex('tree', true, false), bark = tex('bark');
  const lf = lit(std({ map: atlas, alphaTest: .3, side: THREE.DoubleSide, roughness: .9 }), { key: 'tl', frag: 'diffuseColor.a*=1.+smoothstep(20.,160.,length(vViewPosition))*1.1;diffuseColor.rgb*=vec3(1.7,1.75,1.25);' }), bk = lit(std({ map: bark, roughness: 1 }), { key: 'tb' });
  // leaf cards are told from wood by their texture: wood runs past 0..1
  const cut = name => { const g = geo(name), U = g.attributes.uv, id = g.index.array, a = [], b = []; const P_ = g.attributes.position; for (let i = 0; i < id.length; i += 3) { const v = [0, 1, 2].map(k => id[i + k]); const out = v.some(k => U.getX(k) < -.01 || U.getX(k) > 1.01 || U.getY(k) < -.01 || U.getY(k) > 1.01); const trunk = v.every(k => Math.hypot(P_.getX(k), P_.getZ(k)) < .9 && P_.getY(k) < 6); (out || trunk ? b : a).push(...v); } return [a, b].map(x => { const h = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) h.setAttribute(k, g.attributes[k]); h.setIndex(x); return h; }); };
  const [l1, b1] = cut('T_Tree1_LOD1'), [l2, b2] = cut('T_Tree1_LOD2'), T = [];
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (const n in J.inst) if (/^tree/.test(n)) for (const q of J.inst[n]) { const d = Math.hypot(q[0], q[2]); if (d > (phone ? 260 : 420) || d > 170 && rnd() < .45) continue; const h = { tree: 6.5, 'tree.001': 5.2, 'tree.002': 7.5, 'tree.003': 4.2 }[n] || 6, s = h * q[4] / 19 * 1.12; const t = item([q[0], q[1], q[2], q[3], s, s, s], h * q[4] * .8, h * .5); t.c = [.85 + rnd() * .3, .9 + rnd() * .2, .8 + rnd() * .25]; T.push(t); }
  const D = phone ? 40 : HI ? 130 : 85; new Copies(T, [[l1, lf, D, 1], [l2, lf, 1e8, 1]], true); new Copies(T, [[b1, bk, D, 1], [b2, bk, 300, 1]]);
  const vg = lit(std({ roughness: .75, side: THREE.DoubleSide }), { key: 'veg', color: 1, frag: 'diffuseColor.rgb*=vC.a>.5?1.45:1.;' });
  for (const n of ['palm', 'palm.001', 'palm.002', 'fan', 'fan.001', 'cyc', 'cyc.001', 'cyp', 'cyp.001']) if (J.inst[n]) { const k = n.startsWith('fan') ? 'fan.001' : n.startsWith('cyc') ? 'cyc' : n.startsWith('cyp') ? 'cyp' : n; const small = k === 'cyc'; new Copies(J.inst[n].map(q => item(q, small ? 1.2 : 9, small ? .5 : 5)), small ? [[geo('V_' + k), vg, phone ? 30 : 80, 0]] : J.mesh['V_' + k + '~'] ? [[geo('V_' + k), vg, phone ? 40 : HI ? 150 : 90, 1], [geo('V_' + k + '~'), vg, 700, 1]] : [[geo('V_' + k), vg, 600, 1]]); }
  // fan palms were exported as single pieces
  const F = [[69.2, 107.6, 0, 1.1], [151.5, 175.5, 1, 1.2]].map(([x, y, , s], i) => item([x - 140, -3.65, 145 - y, i, s, s, s], 5, 2)); new Copies(F, [[geo('V_fan.001'), vg, 600, 1]]);
  // shrubs: crossed cards with photographed leaves
  const c = [], u = [], nn = [], ix = []; for (let k = 0; k < 6; k++) { const a = k * PI / 3 + .2, tilt = .25 + (k % 2) * .5, w = .78, h = 1.0, cx = Math.cos(a), cz = Math.sin(a), ox = -cz * .16, oz = cx * .16, b = c.length / 3; for (const [i, j] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { c.push(cx * w * i + ox * (1 + j * tilt * 2), h * j - .12, cz * w * i + oz * (1 + j * tilt * 2)); u.push(.03 + (i + 1) / 2 * .44, .065 + j * .345); nn.push(ox, 1, oz); } ix.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(c, 3)); sg.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); sg.setIndex(ix);
  const sh = []; for (const n in J.inst) if (n.startsWith('shrub')) for (const q of J.inst[n]) { const s = q[4] * (.95 + rnd() * .4), i = item([q[0], q[1], q[2], q[3], s, s, s], 1.2, .5); i.c = n === 'shrub.001' && rnd() < .3 ? [1.5, .75, .6] : [.75 + rnd() * .4, .85 + rnd() * .25, .7 + rnd() * .3]; sh.push(i); }
  new Copies(sh, [[sg, lf, phone ? 90 : 240, 1]], true); }

// ------------------------------------------------------------ routes
class Route { constructor(p, loop) { this.p = p.map(q => q.isVector3 ? q : new V3(...q)); if (loop) this.p.push(this.p[0]); this.s = [0]; for (let i = 1; i < this.p.length; i++) this.s.push(this.s[i - 1] + this.p[i].distanceTo(this.p[i - 1])); this.L = this.s.at(-1); }
  at(d, o) { const s = this.s; let a = 0, b = s.length - 1; while (b - a > 1) { const m = a + b >> 1; s[m] <= d ? a = m : b = m; } const k = Math.min(1, Math.max(0, (d - s[a]) / (s[b] - s[a] || 1))), p = this.p[a], q = this.p[b]; o.x = p.x + (q.x - p.x) * k; o.y = p.y + (q.y - p.y) * k; o.z = p.z + (q.z - p.z) * k; o.a = Math.atan2(-(q.z - p.z), q.x - p.x); o.t = Math.atan2(q.y - p.y, Math.hypot(q.x - p.x, q.z - p.z)); return o; } }
const lerpA = (a, b, k) => { let d = (b - a) % (2 * PI); if (d > PI) d -= 2 * PI; if (d < -PI) d += 2 * PI; return a + d * k; };
// shadows of moving things, laid on the ground along the sun
const flatShadow = (vhead, vert) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilZPass: THREE.IncrementStencilOp, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, uniforms: { ...volU, ...(vhead.u || {}) },
  vertexShader: `varying vec3 vWP;uniform vec3 uSun;${vhead.h || ''}void main(){vec3 transformed=position;vec3 objectNormal=normal.xyz;${vert || ''}vec4 w=instanceMatrix*vec4(transformed,1.);float g=instanceMatrix[3].y;float h=max(0.,w.y-g);w.x-=uSun.x/uSun.y*h;w.z-=uSun.z/uSun.y*h;w.y=g+.03;vWP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader: `${VOL}void main(){vec3 e=volE(vWP,vec3(0.,1.,0.));gl_FragColor=vec4(.01,.015,.03,.62*smoothstep(.22,.42,dot(e,vec3(.333))));}` });

// ------------------------------------------------------------ people (Microsoft Rocketbox), walking on routes
const people = [], RIDES = [];
{ let sd = 11; const rnd = () => { sd = sd + 0x6D2B79F5 | 0; let t = Math.imul(sd ^ sd >>> 15, 1 | sd); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }, PPL = J.people, adult = PPL.map((p, i) => i).filter(i => !PPL[i].child);
  const bag = {}, pick = (g = 'a') => { if (!bag[g]?.length) bag[g] = adult.filter(i => g === 'a' || PPL[i].g === g).map(i => [rnd(), i]).sort((a, b) => a[0] - b[0]).map(q => q[1]); return bag[g].pop(); };
  const mk = (k, c, x) => people.push({ k, c, ph: rnd() * 1000, a: 0, p: new V3(), s: .98 + rnd() * .05, ...x });
  const keep = phone ? .5 : .8;
  for (const r of J.dyn.routes) { const R = new Route(r.p), n = r.l === 4 ? 1 : R.L > 45 ? 3 : 2; for (let i = 0; i < n; i++) if (rnd() < (phone ? .75 : 1)) { const k = pick(), d = rnd() * R.L * 2; mk(k, 'walk', { R, d, bounce: 1 }); if (rnd() < .3) mk(rnd() < .35 ? 12 + (rnd() * 2 | 0) : pick(), 'walk', { R, d: d + .1, bounce: 1, off: .72, spd: PPL[k].sp }); } }
  J.dyn.walk.forEach((w, j) => { const R = new Route(w); for (let i = 0; i < (phone ? 16 : 28); i++) mk(pick(), 'walk', { R, d: rnd() * R.L, rev: j }); });
  for (const n in J.inst) if (/^P_(sit|talk|stand)/.test(n)) { const c = n.split('_')[1], g = /Female/.test(n) ? 'f' : 'm', kid = /Child/.test(n); for (const q of J.inst[n]) { if (rnd() > (c === 'sit' ? keep * .75 : keep)) continue; if (J.dyn.esc.some(e => { const t = Math.max(0, Math.min(1, ((q[0] - e[0]) * (e[3] - e[0]) + (q[2] - e[2]) * (e[5] - e[2])) / ((e[3] - e[0]) ** 2 + (e[5] - e[2]) ** 2))); return Math.hypot(e[0] + (e[3] - e[0]) * t - q[0], e[2] + (e[5] - e[2]) * t - q[2]) < .8 && q[1] > -10; })) continue; mk(kid ? (g === 'f' ? 12 : 13) : pick(g), c, { p: new V3(q[0], q[1], q[2]), a: q[3] }); } }
  people.mk = mk; people.rnd = rnd; people.mkRide = (i, d) => mk(pick(), 'stand', { ride: i, d });
}
const NB = 22, NR = J.people[0].frames;
const PM = J.people.map(p => {
  const e = J.mesh['P_' + p.n].b, raw = new Uint16Array(BUF.people.slice(e[0], e[0] + e[1]).buffer), t = new THREE.DataTexture(raw, NB * 3, NR, THREE.RGBAFormat, THREE.HalfFloatType); t.needsUpdate = true;
  const u = { uB: { value: t } }, h = `attribute vec4 aJ;attribute vec4 aW;attribute vec3 iA;uniform sampler2D uB;
  mat4 bn(float j,float r){int x=int(j+.5)*3,y=int(r+.5);vec4 a=texelFetch(uB,ivec2(x,y),0),b=texelFetch(uB,ivec2(x+1,y),0),c=texelFetch(uB,ivec2(x+2,y),0);return mat4(a.x,b.x,c.x,0.,a.y,b.y,c.y,0.,a.z,b.z,c.z,0.,a.w,b.w,c.w,1.);}
  mat4 sk(float r){return bn(aJ.x,r)*aW.x+bn(aJ.y,r)*aW.y+bn(aJ.z,r)*aW.z+bn(aJ.w,r)*aW.w;}`, vn = 'mat4 S_=sk(iA.x)*(1.-iA.z)+sk(iA.y)*iA.z;S_/=max(.001,S_[3][3]);objectNormal=mat3(S_)*objectNormal;', vv = 'transformed=(S_*vec4(transformed,1.)).xyz;';
  const im = tl.load((HI ? 'h/P_' : 't/P_') + p.n + '.webp', () => tick(HI ? 370000 : 80000)); im.colorSpace = THREE.SRGBColorSpace; im.flipY = false; im.anisotropy = 8;
  const nr = HI ? tl.load('h/N_' + p.n + '.webp', () => tick(48000)) : null; if (nr) { nr.flipY = false; nr.anisotropy = 4; }
  const m = lit(std({ map: im, normalMap: nr, normalScale: new THREE.Vector2(.85, -.85), roughness: .62, alphaTest: .45, side: THREE.DoubleSide }), { key: 'man', uniforms: u, vhead: h, vnormal: vn, vert: vv, refl: '.5', frag: 'diffuseColor.rgb=max(diffuseColor.rgb*1.06,vec3(.016));float sk_=smoothstep(.02,.16,diffuseColor.r-diffuseColor.b)*step(diffuseColor.b,diffuseColor.g)*step(diffuseColor.g,diffuseColor.r);', out: '{vec3 v_=normalize(vViewPosition);float w_=pow(1.-max(0.,dot(v_,normal)),3.);outgoingLight+=diffuseColor.rgb*(vec3(.55,.2,.1)*sk_+vec3(.16))*w_*dot(reflectedLight.indirectDiffuse,vec3(.5));}' });
  const mkL = n => { const g = geo('P_' + p.n + n).clone(), N = 140; const iA = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); iA.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', iA); const k = new THREE.InstancedMesh(g, m, N); k.frustumCulled = false; k.receiveShadow = true; k.count = 0; k.layers.enable(5); scene.add(k); return { k, iA, n: 0, N }; };
  const lv = [mkL(HI ? '!' : ''), mkL('~')], sg = geo('P_' + p.n + '~').clone(), sa = new THREE.InstancedBufferAttribute(new Float32Array(420), 3); sg.setAttribute('iA', sa); const sk = new THREE.InstancedMesh(sg, flatShadow({ h, u }, vn + vv), 140); sk.frustumCulled = false; sk.count = 0; sk.renderOrder = 1; scene.add(sk); lv.push({ k: sk, iA: sa, n: 0, N: 140 }); return lv;
});
const O = {};
const n1 = new V3(), n2 = new V3(), near1 = (p, d) => { if (d < 2.9) return true; if (d > 6) return false; n1.copy(orbit.target).sub(camera.position).setY(0).normalize(); n2.copy(p).sub(camera.position).setY(0).normalize(); return n1.dot(n2) > .962; };
function stepPeople(dt, cp) {
  for (const l of PM) for (const q of l) q.n = 0; const near = phone ? 22 : HI ? 34 : 38, far = phone ? 95 : 190, one = new V3(1, 1, 1);
  for (const m of people) {
    const I = J.people[m.k], c = I.clips[m.c]; let rate = m.c === 'walk' ? 20 : 2.7 * (m.c === 'talk' ? 1.9 : 1);
    if (m.R) { const sp = m.spd || I.sp; m.d += sp * dt; rate = 20 * sp / I.sp; const L = m.R.L; let d; if (m.bounce) { m.d %= 2 * L; d = m.d > L ? 2 * L - m.d : m.d; } else { m.d %= L; d = m.rev ? L - m.d : m.d; } m.R.at(d, O); const back = m.bounce ? m.d > L : m.rev, a = O.a + (back ? PI : 0); m.a = lerpA(m.a, a, Math.min(1, dt * 5) || 1); m.p.set(O.x, O.y, O.z); if (m.off) { m.p.x += Math.sin(m.a) * m.off; m.p.z += Math.cos(m.a) * m.off; } }
    m.ph += dt * rate; const d = cp.distanceTo(m.p); if (d > far || mode === 'walk' && d < 2.0 || mode === 'air' && near1(m.p, Math.min(d, Math.hypot(cp.x - m.p.x, cp.y - m.p.y - 1.3, cp.z - m.p.z)))) continue; sph.center.copy(m.p); sph.center.y += 1; sph.radius = 1.6; if (!frus.intersectsSphere(sph)) continue;
    const f = m.ph % c[1], a = f | 0, b = (a + 1) % c[1], g = m.c !== 'walk' && b === 0 ? 0 : f - a;
    M4.compose(m.p, qt.setFromAxisAngle(up, m.a), one.setScalar(m.s));
    const put = l => { if (l.n >= l.N) return; l.k.instanceMatrix.array.set(M4.elements, l.n * 16); const q = l.iA.array; q[l.n * 3] = c[0] + a; q[l.n * 3 + 1] = c[0] + b; q[l.n * 3 + 2] = g; l.n++; };
    put(PM[m.k][d < near ? 0 : 1]); if (d < near * 1.8 && m.c !== 'sit') put(PM[m.k][2]);
  }
  for (const l of PM) for (const q of l) { q.k.count = q.n; q.k.visible = q.n > 0; if (q.n) { q.k.instanceMatrix.needsUpdate = true; q.iA.needsUpdate = true; } }
}
const up = new V3(0, 1, 0);

// ------------------------------------------------------------ cars
const CK = ['focus', 'x5', 'm6', 'pickup'], cars = [], PAINT = ['#f3f3f1', '#eeeeec', '#0c0c0e', '#101013', '#b9bdc1', '#a7abb0', '#6c7177', '#3a3e44', '#c8bfae', '#1a2745', '#5e1217', '#f1f1ef'].map(c => new THREE.Color(c));
{ let sd = 5; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647, rc = () => { const c = PAINT[rnd() * PAINT.length | 0]; return [c.r, c.g, c.b]; }, rk = () => { const r = rnd(); return r < .50 ? 0 : r < .85 ? 1 : r < .985 ? 2 : 3; };
  for (const l of J.dyn.lanes) { const R = new Route(l.p), main = l.k === 'main', a0 = 0; for (let d = rnd() * l.gap; d < R.L - 5; d += l.gap * (.75 + rnd() * (main ? .9 : 1.3))) cars.push({ R, d, v: l.sp, v0: l.sp, k: rk(), c: rc(), p: new V3(), a: null, w: 0, lane: l, main }); }
  for (const c of cars) (c.lane.cs ??= []).push(c);
  for (const q of J.cars) cars.push({ k: CK.indexOf(q[0]), p: new V3(q[1], q[3], -q[2]), a: q[4], t: -q[5], c: q.slice(6), w: 0 }); }
const CL = CK.map(k => {
  const w = J.wheels[k + '_lo'], u = { uWh: { value: new V3(w[0], w[1], w[2]) } };
  const spin = `if(abs(aC.a*aC.a-.5)<.2){float cx=transformed.x<0.?uWh.x:uWh.y;vec2 q=vec2(transformed.x-cx,transformed.y-uWh.z);float s=sin(iW),c=cos(iW);q=mat2(c,s,-s,c)*q;transformed.x=cx+q.x;transformed.y=uWh.z+q.y;}`;
  const h = 'attribute float iW;uniform vec3 uWh;', m = lit(std({ roughness: .3 }), { key: 'car', color: 1, tint: 1, uniforms: u, vhead: h + 'varying vec2 vRM;', vert: spin + 'vRM=uv;', fhead: 'varying vec2 vRM;', rough: 'roughnessFactor=max(.04,vRM.x);', metal: 'metalnessFactor=vRM.y;' });
  const N = 700, mk = (n, mt, c) => { const g = geo('C_' + k + n).clone(), iW = new THREE.InstancedBufferAttribute(new Float32Array(N), 1); g.setAttribute('iW', iW); const o = new THREE.InstancedMesh(g, mt, N); if (c) o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); o.frustumCulled = false; o.receiveShadow = true; o.count = 0; scene.add(o); return { k: o, iW, n: 0, N }; };
  const s = mk('~', flatShadow({ h: '', u: {} }, ''), 0); s.k.renderOrder = 1; return [mk(HI ? '!' : '', m, 1), mk('~', m, 1), s];
});
function stepCars(dt, cp) {
  for (const l of CL) for (const q of l) q.n = 0; const near = phone ? 35 : HI ? 60 : 80, one = new V3(1, 1, 1);
  for (const c of cars) {
    if (c.R) {                                                  // keep a gap to the car ahead in the same lane
      let g = 1e9; for (const o of c.lane.cs) { if (o === c) continue; let x = o.d - c.d; if (x < 0) x += c.R.L; if (x < g) g = x; }
      c.v += (Math.min(c.v0, Math.max(0, (g - 7) * .9)) - c.v) * Math.min(1, dt * 1.5); c.d = (c.d + c.v * dt) % c.R.L; c.R.at(c.d, O); c.p.set(O.x, O.y + .02, O.z); c.a = c.a === null || c.d < 3 ? O.a : lerpA(c.a, O.a, Math.min(1, dt * 4)); c.t = O.t; c.w -= c.v * dt / .34;
    }
    const d = cp.distanceTo(c.p); if (d > (phone ? 300 : 620)) continue; sph.center.copy(c.p); sph.radius = 3; if (!frus.intersectsSphere(sph)) continue;
    M4.compose(c.p, qt.setFromEuler(eu.set(0, c.a, c.t || 0, 'YZX')), one); const L = CL[c.k], put = l => { if (l.n >= l.N) return; l.k.instanceMatrix.array.set(M4.elements, l.n * 16); if (l.k.instanceColor) l.k.instanceColor.array.set(c.c, l.n * 3); l.iW.array[l.n] = c.w % (2 * PI); l.n++; };
    put(L[d < near ? 0 : 1]); if (d < 140) put(L[2]);
  }
  for (const l of CL) for (const q of l) { q.k.count = q.n; q.k.visible = q.n > 0; if (q.n) { q.k.instanceMatrix.needsUpdate = true; q.iW.needsUpdate = true; if (q.k.instanceColor) q.k.instanceColor.needsUpdate = true; } }
}

// ------------------------------------------------------------ monorail trains
const CARL = 11.8, NL = 4.6;
function trainCar(nose) {
  const xs = nose ? [-CARL / 2, 0, CARL / 2 - NL] : [-CARL / 2, CARL / 2], N = 44, pos = [], id = []; if (nose) for (let i = 1; i <= 22; i++) xs.push(CARL / 2 - NL + NL * Math.sin(i / 22 * PI / 2));
  for (const x of xs) { const t = nose ? Math.max(0, (x - CARL / 2 + NL) / NL) : 0, top = 3.2 - 1.75 * Math.pow(Math.max(0, (t - .08) / .92), 1.75) - .28 * Math.pow(t, 14), bot = -1.12 + .62 * Math.pow(t, 5), w = 1.56 * (1 - .20 * t * t - .22 * Math.pow(t, 9)), cy = (top + bot) / 2, h = (top - bot) / 2, e = 2 / (nose ? 6.5 - 3.4 * t : 6.5);
    for (let j = 0; j < N; j++) { const a = j / N * 2 * PI, c = Math.cos(a), s = Math.sin(a), k = .93 + .07 * Math.min(1, (1 - Math.max(0, s)) * 2.2); pos.push(x, cy + h * Math.sign(s) * Math.pow(Math.abs(s), e), w * k * Math.sign(c) * Math.pow(Math.abs(c), e)); } }
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < N; j++) { const a = i * N + j, b = i * N + (j + 1) % N, c = a + N, d = b + N; id.push(a, c, b, b, c, d); }
  for (const e of [0, xs.length - 1]) { const o = pos.length / 3; let cy = 0; for (let j = 0; j < N; j++) cy += pos[(e * N + j) * 3 + 1] / N; pos.push(xs[e] + (e ? .05 : 0), cy, 0); for (let j = 0; j < N; j++) id.push(o, e * N + j, e * N + (j + 1) % N); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(id); g.computeVertexNormals(); return g;
}
// white body, one dark glass band, raked black visor, teal and yellow ribbons
const trainMat = lit(std({ roughness: .2, metalness: 0, side: THREE.DoubleSide }), { key: 'train', vhead: 'varying vec3 vL;', vert: 'vL=position;', fhead: 'varying vec3 vL;', rough: 'roughnessFactor=dot(diffuseColor.rgb,vec3(.33))<.06?.06:.24;', frag: `
 {float x=vL.x,y=vL.y,z=abs(vL.z);vec3 W=vec3(.90,.915,.925),K=vec3(.012,.015,.018),c=W;
 float xe=uNose>.5?2.55+(1.0-y)*-.9:6.;bool side=z>1.22;
 if(side&&y>.92&&y<2.34&&x<xe){c=K;for(int i=0;i<2;i++){float q=x-(i==0?-3.1:1.0);if(abs(q)<.78){c=abs(abs(q)-.76)<.022||abs(q)<.018?vec3(.30,.32,.33):K;}}if(fract((x+5.9)/1.02)<.03)c=vec3(.05);}
 if(side&&y<=.92&&y>-.42)for(int i=0;i<2;i++){float q=x-(i==0?-3.1:1.0);if(abs(abs(q)-.76)<.014||abs(q)<.012)c=vec3(.45);}
 if(side&&y<2.6&&y>-.55){float a=.62+.55*sin(x*.9+uCar*2.1),b=.22+.5*sin(x*.9+uCar*2.1+.75);if(abs(y-a)<.085)c=vec3(.02,.33,.32);if(abs(y-b)<.05)c=vec3(.86,.62,.03);if(abs(y-a+.34)<.03)c=vec3(.02,.33,.32);}
 if(uNose>.5){float v=.62+.30*smoothstep(3.0,5.9,x)-.05;if(x>2.05&&y>v+.02&&z<1.16-.10*(y-1.))c=K;if(x>2.75&&y>.70&&y<.86&&z>.78&&z<1.18)c=vec3(1.,.97,.92)*3.;if(x>1.7&&x<=2.05&&y>2.6&&z<1.16)c=K;}
 if(y<-.62)c=vec3(.10,.105,.11);if(y>2.95&&z<.9&&fract(x*.5)<.7&&x<1.6)c=vec3(.62,.64,.65);diffuseColor.rgb=c;}`, uniforms: {} });
{ const mk = n => { const m = trainMat.clone(); const o = trainMat.onBeforeCompile; m.onBeforeCompile = s => { o(s); s.uniforms.uNose = { value: n }; s.uniforms.uCar = { value: n * 1.7 }; s.fragmentShader = s.fragmentShader.replace('varying vec3 vL;', 'varying vec3 vL;uniform float uNose,uCar;'); }; m.customProgramCacheKey = () => 'train' + n; return m; }; trainMat.a = mk(0); trainMat.b = mk(1); }
const gN = trainCar(true), gM = trainCar(false), trains = [0, 1, 0, 1].map((b, n) => [J.dyn.train[b], b, n]).map(([p, i, n]) => { const R = new Route(i ? p.slice().reverse() : p), cs = [0, 1, 2, 3].map(j => { const o = new THREE.Mesh(j === 0 || j === 3 ? gN : gM, j === 0 || j === 3 ? trainMat.b : trainMat.a); o.receiveShadow = true; o.frustumCulled = true; if (j) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.0, 3.0, 2.55), VCdark()); b.position.set(CARL / 2 + .35, 1.25, 0); if (j === 3) b.position.x *= -1, b.visible = false; o.add(b); } scene.add(o); return o; }); return { R, cs, d: [470, 640, 960, 170][n] }; });
function VCdark() { return VCdark.m ??= lit(std({ color: '#15171a', roughness: .8 })); }
function stepTrains(dt) { for (const t of trains) { t.d += 14 * dt; if (t.d > t.R.L + 60) t.d = 60; t.cs.forEach((o, j) => { const d = t.d - j * (CARL + .7); o.visible = d > 8 && d < t.R.L - 8; if (!o.visible) return; const a = t.R.at(d + 4, {}), b = t.R.at(d - 4, {}); o.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + .02, (a.z + b.z) / 2); o.rotation.y = Math.atan2(-(a.z - b.z), a.x - b.x) + (j === 3 ? PI : 0); }); } }

// ------------------------------------------------------------ escalators: 15 units at the places and levels of the drawing
const ESC = J.dyn.esc.map((e, i) => { const b = new V3(e[0], e[1], e[2]), t = new V3(e[3], e[4], e[5]), L = Math.hypot(t.x - b.x, t.z - b.z), H = t.y - b.y, inc = Math.min(L - 2.4, H / Math.tan(PI / 6)), s0 = (L - inc) / 2, dx = (t.x - b.x) / L, dz = (t.z - b.z) / L; return { b, t, L, H, inc, s0, dx, dz, a: Math.atan2(-dz, dx), dir: i % 2 ? -1 : 1, y: s => { const k = Math.max(0, Math.min(1, (s - s0) / inc)); return b.y + H * k; } }; });
{ const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#6d7075'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#26282b'; for (let i = 0; i < 128; i += 6) x.fillRect(i, 0, 3, 128); x.fillStyle = '#f2b20c'; x.fillRect(0, 0, 128, 13); x.fillRect(0, 0, 7, 128); x.fillRect(121, 0, 7, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.center.set(.5, .5); t.rotation = -PI / 2; ESC.map = t; }
const stepG = new THREE.BoxGeometry(.405, .24, 1); stepG.translate(0, -.12, 0); const stepN = ESC.reduce((s, e) => s + Math.ceil((e.L - 2) / .4) + 1, 0);
const steps = new THREE.InstancedMesh(stepG, [0, 1, 2, 3, 4, 5].map(i => lit(std({ map: ESC.map, roughness: .45, metalness: .35 }), { key: 'step' })), stepN); steps.frustumCulled = false; steps.receiveShadow = true; scene.add(steps);
{ const pg = new THREE.BoxGeometry(1.08, .05, 1.24), cg = new THREE.BoxGeometry(.09, .06, 1.0), pm = lit(std({ color: '#9a9da1', metalness: .8, roughness: .42 })), cm = lit(std({ color: '#e2a30a', roughness: .5 })), a = new THREE.InstancedMesh(pg, pm, ESC.length * 2), b = new THREE.InstancedMesh(cg, cm, ESC.length * 2); let n = 0; for (const e of ESC) for (const s of [.54, e.L - .54]) { const y = s < 2 ? e.b.y : e.t.y; qt.setFromAxisAngle(new V3(0, 1, 0), e.a); a.setMatrixAt(n, M4.compose(new V3(e.b.x + e.dx * s, y + .012, e.b.z + e.dz * s), qt, new V3(1, 1, 1))); const k = s < 2 ? 1.08 : e.L - 1.08; b.setMatrixAt(n++, M4.compose(new V3(e.b.x + e.dx * k, y + .015, e.b.z + e.dz * k), qt, new V3(1, 1, 1))); } a.receiveShadow = true; a.frustumCulled = b.frustumCulled = false; scene.add(a, b); }
ESC.forEach((e, i) => { const n = 2 + (i % 3); for (let k = 0; k < n; k++) people.mkRide(i, 1.5 + (e.L - 3) * (k + .3 * (i % 2)) / n); });
let belt = 0;
function stepEsc(dt) {
  belt = (belt + .5 * dt) % .4; let n = 0; const one = new V3(1, 1, 1), p = new V3();
  for (const e of ESC) { qt.setFromAxisAngle(up, e.a); const o = e.dir > 0 ? belt : .4 - belt; for (let s = .9 + o; s < e.L - .85; s += .4) { p.set(e.b.x + e.dx * s, e.y(s) + .004, e.b.z + e.dz * s); if (n < stepN) steps.setMatrixAt(n++, M4.compose(p, qt, one)); } }
  steps.count = n; steps.instanceMatrix.needsUpdate = true;
  for (const m of people) if (m.ride !== undefined) { const e = ESC[m.ride]; m.d += .5 * dt * e.dir; if (m.d > e.L - .8) m.d = .8; if (m.d < .8) m.d = e.L - .8; const q = Math.round(m.k % 2) ? .2 : -.2; m.p.set(e.b.x + e.dx * m.d - e.dz * q, e.y(m.d), e.b.z + e.dz * m.d + e.dx * q); m.a = e.a + (e.dir < 0 ? PI : 0); }
}

// ------------------------------------------------------------ fountains
{ const na = Math.atan2(20.65, 48.7), Qp = (s, t) => [104 + Math.cos(na) * s - Math.sin(na) * t, 143.5 + Math.sin(na) * s + Math.cos(na) * t], J_ = [[124, 103.6, 2.9], [129.5, 105.4, 2.9], [135, 107.2, 2.9], [148.5, 111.4, 2.9], ...[11, 13.6, 19, 21.5, 24, 29.4, 32].map(s => [...Qp(s, 4.7), 3.4])], N = 420, a = [], b = [];
  for (const [x, y, h] of J_) for (let i = 0; i < N; i++) { const p = P(x, y, -3.62); a.push(p.x, p.y, p.z); b.push(Math.random(), Math.random() * 6.283, Math.random(), h); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.setAttribute('q', new THREE.Float32BufferAttribute(b, 4));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: volU.uT, uR: { value: 1 } }, vertexShader: `attribute vec4 q;uniform float uT,uR;varying float a;void main(){float v=sqrt(2.*9.8*q.w*(.82+.18*q.z)),T=2.*v/9.8;float t=fract(uT/T+q.x)*T;float r=(.05+.24*q.z*q.z)*t;vec3 p=position+vec3(cos(q.y)*r,max(0.,v*t-4.9*t*t),sin(q.y)*r);vec4 m=viewMatrix*vec4(p,1.);gl_Position=projectionMatrix*m;gl_PointSize=clamp(uR*(.045+.05*q.z)/-m.z,1.,22.);a=.75*smoothstep(1.,.75,t/T);}`, fragmentShader: `varying float a;void main(){vec2 c=gl_PointCoord-.5;float d=smoothstep(.5,.1,length(c));gl_FragColor=vec4(2.3,2.45,2.6,a*d);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  }` }); const f = new THREE.Points(g, m); f.frustumCulled = false; f.renderOrder = 6; scene.add(f); renderer.fountain = m; }

// ------------------------------------------------------------ the supermarket: its own files, fetched after the mall is on screen
const MF = { x: 0, y: 0, c: 1, s: 0 }, U_ = (u, v, z) => P(MF.x + u * MF.c - v * MF.s, MF.y + u * MF.s + v * MF.c, z - 4);   // plan coordinates of the supermarket drawing
{ const t = [56.15967, 95.02816]; Object.assign(MF, { x: t[0], y: t[1], c: Math.cos(23.000331 * PI / 180), s: Math.sin(23.000331 * PI / 180), a: 23.000331 * PI / 180 }); }
const GRIME = `float g3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec4 h=vec4(0.,1.,57.,58.)+dot(i,vec3(1.,57.,113.));vec4 a=fract(sin(h)*43758.5),b=fract(sin(h+113.)*43758.5);vec4 c=mix(a,b,f.z);vec2 d=mix(c.xz,c.yw,f.x);return mix(d.x,d.y,f.y);}float grime(vec3 p){float a=g3(p*1.3)*.5+g3(p*3.1)*.27+g3(p*7.7)*.15+g3(p*19.)*.08;return smoothstep(.42,.72,a)*.7+smoothstep(.70,.74,g3(p*9.)*.5+g3(p*41.)*.5)*1.6;}`;
// polished floors: the room above is drawn once more upside down and shows, softly, in the floor
const mirror = { on: { value: 0 }, t: { value: null }, m: { value: new THREE.Matrix4() }, y: -3.99, rt: null, cam: new THREE.PerspectiveCamera(),
  glsl: 'uniform sampler2D uRt;uniform mat4 uRm;uniform float uRon;', uni() { return { uRt: this.t, uRm: this.m, uRon: this.on }; },
  out: (k, blur) => `if(uRon>.5){vec3 I_=normalize(vWP-cameraPosition),n_=inverseTransformDirection(normal,viewMatrix);float d_=length(vWP-cameraPosition),f_=.045+.955*pow(1.-max(0.,dot(-I_,n_)),5.);vec4 q_=uRm*vec4(vWP,1.);vec2 u_=q_.xy/q_.w*.5+.5+(n_.xz)*.06;float b_=${blur};vec3 r_=textureLod(uRt,u_,b_).rgb*.5;float e_=exp2(b_)*.0011;r_+=(textureLod(uRt,u_+vec2(e_,e_*2.2),b_).rgb+textureLod(uRt,u_-vec2(e_,e_*2.2),b_).rgb)*.25;outgoingLight+=min(r_,vec3(6.))*f_*${k};}`,
  init() { if (!HI || phone) return; this.rt = this.t.value = null; const r = this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 0 }); this.t.value = r.texture; this.size(); },
  size() { if (this.rt) { const b = renderer.getDrawingBufferSize(new THREE.Vector2()); this.rt.setSize(Math.max(4, b.x >> 1), Math.max(4, b.y >> 1)); } },
  place() { const c = this.cam, y = this.y, d = new V3(), u = new V3(); c.fov = camera.fov; c.aspect = camera.aspect; c.near = camera.near; c.far = 90; c.updateProjectionMatrix(); camera.getWorldDirection(d); u.set(0, 1, 0).applyQuaternion(camera.quaternion); c.position.copy(camera.position); c.position.y = 2 * y - c.position.y; d.y *= -1; c.up.set(u.x, -u.y, u.z); c.lookAt(c.position.clone().add(d)); c.updateMatrixWorld(); this.m.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); },
  active() { const p = camera.position, b = MIR.find(b => p.y > b[4] && p.y < b[5] && b[0](p.x + 140, 145 - p.z)); if (b) this.y = b[6]; return !!this.rt && !!b; },
  render() { const a = this.active(); this.on.value = 0; if (a) { renderer.setRenderTarget(this.rt); const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(), au = renderer.shadowMap.needsUpdate; renderer.setClearColor(0x556070, 1); renderer.shadowMap.needsUpdate = false; renderer.clear(); this.cam.layers.set(5); renderer.render(scene, this.cam); renderer.shadowMap.needsUpdate = au; renderer.setRenderTarget(null); renderer.setClearColor(cc, ca); } this.on.value = a ? 1 : 0; } };
const mkt2 = (x, y) => { x -= MF.x; y -= MF.y; return [x * MF.c + y * MF.s, y * MF.c - x * MF.s]; };
const MIR = [[(x, y) => x > 108 && x < 209 && y > 119 && y < 166, 0, 0, 0, -4, 0, -3.99], [(x, y) => { const q = mkt2(x, y); return q[0] > 13.5 && q[0] < 41 && q[1] > 16 && q[1] < 50; }, 0, 0, 0, -4, -.4, -3.99], [(x, y) => x > 177 && x < 230.4 && y > 125 && y < 181, 0, 0, 0, -9.6, -4.3, -9.6]];
// one fine light volume at a time: the corridor's, or the arcade's below it
function probe(at, mats) {
  const p0 = camera.position.clone(), hit = frus.intersectsSphere, tm = renderer.toneMapping, vis = [[arInside, at.y < -4.25], [khInside, at.y > -4.25], [mkInside, true]], md = mirror.on.value;
  camera.position.copy(at); camera.updateMatrixWorld(); frus.intersectsSphere = () => true; for (const [l, v] of vis) for (const o of l) o.visible = v; volK.pick(); for (const l of lods) l.update(at); mirror.on.value = 0;
  const cr = new THREE.WebGLCubeRenderTarget(phone ? 128 : 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cc = new THREE.CubeCamera(.15, 220, cr), pm = new THREE.PMREMGenerator(renderer); cc.position.copy(at); scene.add(cc); renderer.toneMapping = THREE.NoToneMapping; cc.update(renderer, scene); scene.remove(cc); renderer.toneMapping = tm;
  const t = pm.fromCubemap(cr.texture).texture; cr.dispose(); frus.intersectsSphere = hit; delete frus.intersectsSphere; camera.position.copy(p0); camera.updateMatrixWorld(); mirror.on.value = md; lastP.set(1e9, 0, 0);
  for (const m of mats) if (m && m.isMeshStandardMaterial && m.userData.own) { m.envMap = t; m.userData.own.value = 1; m.needsUpdate = true; } return t;
}
const volK = { now: '', pick() { const p = camera.position, X = p.x + 140, Y = 145 - p.z, k = p.y < -4.25 && X > 150 && X < 290 && Y > 90 && Y < 215 ? 'arcade' : 'khan'; if (this.now === k || !this[k]) { if (this.now !== k) volU.uKon.value = 0; return; } const { a, b, v } = this[k]; volU.uK0.value = a; volU.uK1.value = b; volU.uKlo.value.set(...v.lo); volU.uKst.value.set(...v.st); volU.uKsz.value.set(...v.n.map((n, i) => n * v.st[i])); volU.uKon.value = 1; this.now = k; } };
const below = () => camera.position.y < -4.25;
const arInside = [], mkInside = [], mkMid = U_(26, 30, 2), khInside = [], khMid = P(158, 143, -2), zoneP = {};
const arMid = P(207, 152, -7), LOAD = { 1: () => loadMarket(), 2: () => loadKhan(), 3: () => loadArcade() };
const loadMarket = () => loadZone('market'), loadKhan = () => loadZone('khan');
function loadZone(zone) {
  const mk = zone === 'market', gz = k => geo(zone + ':' + k);
  return zoneP[zone] ??= (async () => {
    const [D, raw] = await Promise.all([zone + '_data.json', zone + '.json'].map(async u => { const r = await fetch(u); if (!r.ok) throw Error(u); return r.json(); }));
    const un = s => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
    BUF[zone] = un(raw[0]); const L = await gunzip(un(raw[1])); raw.length = 0; for (const k in D.mesh) J.mesh[zone + ':' + k] = D.mesh[k];
    const v = D.vol, N = v.n[0] * v.n[1] * v.n[2], t3 = off => { const d = new Uint8Array(N * 4); for (let i = 0; i < N; i++) { d[i * 4] = L[off + i * 3]; d[i * 4 + 1] = L[off + i * 3 + 1]; d[i * 4 + 2] = L[off + i * 3 + 2]; d[i * 4 + 3] = 255; } const t = new THREE.Data3DTexture(d, ...v.n); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
    const load = (n, rep = true, nc) => new Promise((ok, no) => tl.load((HI ? 'h/' : 't/') + n + '.webp', t => { if (!nc) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; ok(t); }, undefined, () => no(Error(n))));
    const wdT = await load('kwood'), [wdN, wdR] = HI ? await Promise.all([load('kwood_n', true, 1), load('kwood_r', true, 1)]) : [], flR = HI ? await load('floor_r', true, 1) : undefined; const [atlas, msign, ...tx] = await Promise.all(mk ? [load('matlas', false), load('msign', false), load('mural'), load('mfloor'), load('mstone'), load('mblack'), load('mwhite')] : [load('katlas', false), load('ksign', false), load('brick'), load('kconc'), load('kfloor'), load('checker'), load('kreal', false)]), [mural, mfloor, mstone, mblack, mwhite] = tx;
    if (!mk) { volK.khan = { a: t3(0), b: t3(N * 3), v }; volK.now = ''; } else { volU.uM0.value = t3(0); volU.uM1.value = t3(N * 3); volU.uMlo.value.set(...v.lo); volU.uMst.value.set(...v.st); volU.uMsz.value.set(...v.n.map((n, i) => n * v.st[i])); volU.uMf.value.set(MF.x, MF.y, MF.c, MF.s); volU.uMon.value = 1; }
    // materials; the lines of light on the ceiling are mirrored in the floor and in smooth surfaces
    const led = `float led_(vec3 wp,vec3 r,float w){vec3 o=mkt(wp);if(r.y<.02||o.x<13.2)return 0.;vec2 g=vec2(r.x*uMf.z-r.z*uMf.w,-r.z*uMf.z-r.x*uMf.w);float t=(3.08-o.z)/r.y;if(t<0.)return 0.;vec2 p=o.xy+g*t;float x=(p.x-18.9)/2.94;float d=abs(x-floor(x+.5))*2.94;w*=1.+t*.35;return exp(-d*d/(w*w))*step(17.5,p.y)*step(p.y,45.)*step(14.,p.x)*step(p.x,40.)*min(1.,.16/w);}`;
    const refl = (k, w) => `{vec3 I_=normalize(vWP-cameraPosition),n_=inverseTransformDirection(normal,viewMatrix),r_=reflect(I_,n_);float f_=.04+.96*pow(1.-max(0.,dot(-I_,n_)),5.);outgoingLight+=vec3(1.,.97,.92)*led_(vWP,r_,${w})*f_*${k};}`;
    const prod = lit(std({ map: atlas, roughness: .5, metalness: 0 }), { key: mk ? 'mkP' : 'khP', color: 1, mapped: 1, lift: '1.22', refl: '.3', rough: 'roughnessFactor=max(.14,vC.a);' + PV, fhead: led + GRIME, own: '.85', out: SHEEN + (mk ? `if(vC.a<.42&&uOwn<.5)${refl('9.', '.16')}` : '') });
    const wood = lit(std({ map: mk ? tex('oak') : wdT, normalMap: wdN, normalScale: new THREE.Vector2(.8, .8), roughnessMap: wdR, roughness: wdR ? 1 : .5 }), { key: 'mkW', color: 1, mapped: 1, lift: '1.2', refl: '.3' });
    const sign = new THREE.MeshBasicMaterial({ map: msign, color: mk ? new THREE.Color(2.3, 2.25, 2.1) : new THREE.Color(1.7, 1.6, 1.45) }), glow = mk ? new THREE.Color(3.6, 3.5, 3.3) : new THREE.Color(5, 4.1, 2.9);
    // polished floor of the corridor: the row of warm lamps shows in it as soft pools
    const lamps = `float lmp_(vec3 wp,vec3 r){if(r.y<.03)return 0.;float t=(2.8-(wp.y+4.))/r.y;vec3 p=wp+r*t;vec2 g=vec2(p.x+140.,145.-p.z);float a=p.x+140.<157.5?.40907:p.x+140.>195.4?0.:-.7854;vec2 o=p.x+140.<157.5?vec2(132.,142.4):p.x+140.>195.4?vec2(200.,128.5):vec2(180.,142.);vec2 q=vec2(cos(a)*(g.x-o.x)+sin(a)*(g.y-o.y),-sin(a)*(g.x-o.x)+cos(a)*(g.y-o.y));if(abs(q.y)>5.2)return 0.;float row=floor(q.y/3.4+.5);float sh=abs(row)<.5?1.5:0.;vec2 d=vec2(mod(q.x-sh+1.5,3.)-1.5,q.y-row*3.4);float w=.16+.05*t;return exp(-dot(d,d)/(w*w))*min(1.,.05/(w*w));}`;
    const shine = k => `{vec3 I_=normalize(vWP-cameraPosition),n_=inverseTransformDirection(normal,viewMatrix),r_=reflect(I_,n_);float f_=.04+.96*pow(1.-max(0.,dot(-I_,n_)),5.);outgoingLight+=vec3(1.,.84,.6)*lmp_(vWP,r_)*f_*${k};}`;
    const [qn, bn, cn] = !mk && HI ? await Promise.all([load('kreal_n', false, 1), load('brick_n', true, 1), load('kconc_n', true, 1)]) : [], nv = k => new THREE.Vector2(k, k);
    const base = { P: prod, W: wood, E: new THREE.MeshBasicMaterial({ color: glow, side: THREE.DoubleSide }), G: glassFx('.05', '#ffffff'), SG: sign };
    const MM = mk ? { ...base, MF: lit(std({ map: mfloor, roughnessMap: flR, roughness: flR ? .8 : .32 }), { key: 'mkF', refl: '.12', own: '.4', uniforms: mirror.uni(), fhead: led + mirror.glsl, out: 'if(uRon<.5)' + refl('13.', '.07') + mirror.out('1.25', '2.6') }), CT: TX.floor, ST: lit(std({ map: mstone, color: new THREE.Color(1.18, 1.16, 1.12), roughness: .9 }), { key: 'mkS', lift: '1.35' }), SB: lit(std({ map: mblack, color: new THREE.Color(1.7, 1.68, 1.64), roughness: .14 }), { key: 'mkSB', lift: '1.2', refl: '.6', own: '.8' }), SW: lit(std({ map: mwhite, roughness: .16 }), { key: 'mkSW', lift: '1.4', refl: '.4', own: '.35' }), MU: lit(std({ map: mural, roughness: .85 }), { key: 'mkM' }) }
      : { ...base, RL: lit(std({ map: tx[4], normalMap: qn, normalScale: nv(.9), roughness: .5 }), { key: 'khR', color: 1, mapped: 1, lift: '1.3', refl: '.55', rough: 'roughnessFactor=max(.18,vC.a);' + PV, fhead: GRIME, out: SHEEN }),
        TR: lit(std({ map: atlas, roughness: .3 }), { key: 'khT', color: 1, mapped: 1, lift: '1.25', refl: '.8', rough: 'roughnessFactor=max(.16,vC.a*.6)+gr_*.5;', fhead: GRIME, frag: 'float gr_=grime(vWP);diffuseColor.rgb*=1.-.2*gr_;' }),
        BR: lit(std({ map: tx[0], normalMap: bn, normalScale: nv(1.1), roughness: .9 }), { key: 'khB', lift: '1.25' }), CN: lit(std({ map: tx[1], normalMap: cn, normalScale: nv(1), roughness: .85 }), { key: 'khC', lift: '1.1' }), KF: lit(std({ map: tx[2], roughnessMap: flR, roughness: flR ? .8 : .3 }), { key: 'khF', refl: '.18', own: '.3', lift: '1.25', uniforms: mirror.uni(), fhead: lamps + mirror.glsl, out: 'if(uRon<.5)' + shine('30.') + mirror.out('1.5', '2.7') }), CK: lit(std({ map: tx[3], roughnessMap: flR, roughness: flR ? .85 : .35 }), { key: 'khG', refl: '.14', own: '.3', lift: '1.15', uniforms: mirror.uni(), fhead: lamps + mirror.glsl, out: 'if(uRon<.5)' + shine('22.') + mirror.out('1.15', '3.') }) };
    const RN = Object.keys(D.mesh).filter(k => /^R_.*[^~]$/.test(k));
    const pick = k => !HI && D.mesh[k + '~'] ? k + '~' : k;
    for (const k in D.mesh) if (!/^[MR]_/.test(k) && !k.endsWith('~')) { const m = MM[k] || MM.P, g = gz(pick(k)); const o = add(new THREE.Mesh(g, m), mk && (k === 'Po' || k === 'ST' || k === 'W'), m !== MM.E && m !== MM.SG && m !== MM.G); if (m === MM.G) o.renderOrder = 5; if (mk && m !== MM.MF) o.layers.enable(5); if (!mk) { khInside.push(o); if (m !== MM.KF && m !== MM.CK) o.layers.enable(5); } else if (/^(Pc|Pn|Pf|Pg|MU|SG|E)$/.test(k)) mkInside.push(o); await new Promise(r => setTimeout(r)); }
    // shelving seen from further away: one photo of each unit, taken once from its own geometry
    const names = [...new Set(Object.keys(D.mesh).filter(k => k.startsWith('M_')).map(k => k.slice(2).split('|')[0]))], full = n => mk ? /^(till|aframe|ch\d|cart)$/.test(n) : !/^(rk_|arches)/.test(n), far = names.filter(n => !full(n)), CS = HI ? 512 : 256, NC = 8;
    const rt = new THREE.WebGLRenderTarget(CS * NC, CS * NC, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8 }), oc = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 5), sc = new THREE.Scene();
    const flat = m => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { m: { value: m }, w: { value: m ? 0 : 1 } }, vertexShader: 'attribute vec4 aC;varying vec4 c;varying vec2 q;varying vec3 n;void main(){c=aC*aC;q=uv;n=normal.xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform sampler2D m;uniform float w;varying vec4 c;varying vec2 q;varying vec3 n;void main(){vec3 a=w>.5?vec3(1.):texture2D(m,q).rgb*c.rgb;a*=.62+.38*abs(normalize(n).z)+.12*max(0.,n.y);gl_FragColor=vec4(sqrt(clamp(a,0.,1.)),1.);}' });
    const oakT = MM.W.map; if (!oakT.image) await new Promise(r => { const f = () => oakT.image ? r() : setTimeout(f, 60); f(); }); const FM = { P: flat(atlas), W: flat(oakT), E: flat(null) }, keepT = renderer.getRenderTarget(), ac = renderer.autoClear; renderer.autoClear = false; const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(); renderer.setRenderTarget(rt); renderer.setClearColor(0x0a0a0b, 1); renderer.clear(); const shOff = renderer.shadowMap.needsUpdate; const FG = {};
    far.forEach((n, i) => { const g = gz(`M_${n}|P`); g.computeBoundingBox(); const b = g.boundingBox, w = (b.max.x - b.min.x) / 2, h = b.max.y; Object.assign(oc, { left: -w, right: w, top: h, bottom: 0 }); oc.position.set(0, 0, -2); oc.rotation.y = PI; oc.updateProjectionMatrix(); oc.updateMatrixWorld(); const ms = ['P', 'W', 'E'].filter(q => D.mesh[`M_${n}|${q}`]).map(q => { const o = new THREE.Mesh(gz(`M_${n}|${q}`), FM[q]); o.frustumCulled = false; sc.add(o); return o; });
      const cx = i % NC, cy = i / NC | 0; rt.viewport.set(cx * CS, cy * CS, CS, CS); renderer.setRenderTarget(rt); renderer.render(sc, oc); ms.forEach(o => sc.remove(o));
      const e = .5 / CS, u0 = (cx + e) / NC, u1 = (cx + 1 - e) / NC, v0 = (cy + e) / NC, v1 = (cy + 1 - e) / NC, z = .05, d = b.max.z, X = w, pos = [X, 0, z, -X, 0, z, -X, h, z, X, h, z, X, 0, d, X, 0, z, X, h, z, X, h, d, -X, 0, z, -X, 0, d, -X, h, d, -X, h, z, X, h, z, -X, h, z, -X, h, d, X, h, d], dk = [u0 + (u1 - u0) * .012, v1 - (v1 - v0) * .012], uv = [u0, v0, u1, v0, u1, v1, u0, v1], nn = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1]; for (const q of [[1, 0, 0], [-1, 0, 0], [0, 1, 0]]) for (let k = 0; k < 4; k++) { uv.push(...dk); nn.push(...q); }
      const f = new THREE.BufferGeometry(); f.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); f.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); f.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); f.setIndex([0, 4, 8, 12].flatMap(k => [k, k + 1, k + 2, k, k + 2, k + 3])); FG[n] = f; });
    renderer.setRenderTarget(keepT); renderer.autoClear = ac; renderer.setClearColor(cc, ca); renderer.shadowMap.needsUpdate = shOff;
    const imp = lit(std({ map: rt.texture, roughness: .55 }), { key: 'mkI', refl: '.2', lift: '1.22', frag: 'diffuseColor.rgb*=diffuseColor.rgb;' }), ND = phone ? 4.5 : HI ? 10 : 6.5;
    for (const n of names) for (const g of ['P', 'W', 'E', 'G', 'SG']) { const k = `M_${n}|${g}`; if (!D.mesh[k]) continue; if (!mk && g === 'P' && /^(truck|cart)/.test(n)) MM.Pn = MM.TR; else MM.Pn = MM[g]; const it = D.inst[n].map(q => item(q, 1.5, 1)), dyn = full(n); const c = new Copies(it, dyn ? [[gz(k), MM.Pn, n === 'cart' ? 45 : mk ? 90 : 75, mk && n !== 'till' && n !== 'aframe']] : g === 'P' ? [[gz(k), MM.P, ND, 0], [FG[n], imp, 95, 0]] : [[gz(k), MM[g], ND, 0]]); if (g === 'G') c.lv[0].k.renderOrder = 5; if (g === 'E') c.lv[0].k.receiveShadow = false; for (const l of c.lv) l.k.layers.enable(5); c.twin = 1; if (!mk) { c.twin = 1; c.gate = () => !below(); } }
    for (const k of RN) { const n = k.slice(2), v = /^vine|^pot/.test(n), c = new Copies(D.inst[n].map(q => item(q, v ? 2.6 : 1.8, n[0] === 'v' ? -1 : 1)), HI ? [[gz(k), MM.RL, phone ? 6 : v ? 11 : 9, 0], [gz(k + '~'), MM.RL, v ? 60 : 75, 0]] : [[gz(k + '~'), MM.RL, phone ? 34 : 60, 0]]); for (const l of c.lv) l.k.layers.enable(5); c.twin = 1; c.gate = () => !below(); }
    if (!mirror.rt) mirror.init();
    if (mk) {
    // staff and shoppers
    const w3 = (u, v) => U_(u, v, .012), A = d => d * PI / 180 + MF.a, st = (k, u, v, d, c = 'stand') => people.mk(k, c, { p: w3(u, v), a: A(d) }), ad = J.people.map((p, i) => i).filter(i => !J.people[i].child), rk = () => ad[people.rnd() * ad.length | 0], biz = J.people.map((p, i) => i).filter(i => /Business/.test(J.people[i].n));
    for (const [u, v, d] of [[18.0, 26.3, -90], [20.8, 26.3, -90], [23.5, 26.3, -90], [18.6, 21.15, 90], [24.1, 21.15, 90]]) st(biz[(u * 7 | 0) % biz.length], u, v, d); for (const u of [20.4, 26.6]) st(biz[(u | 0) % biz.length], u, 47.85, -90);
    for (const [u, v, d, c] of [[24.75, 36.6, 0], [30.45, 36.2, 180], [18.0, 34.0, 90], [19.3, 38.0, 90], [38.75, 35.3, 0], [39.1, 30.2, 0], [15.9, 38.4, 180], [24.0, 29.6, 180], [29.4, 29.8, 0], [22.8, 45.4, 90], [29.6, 45.3, 90], [18.9, 24.65, 90], [34.7, 28.7, 180], [23.2, 42.3, 180, 'talk'], [22.45 + 1.5, 41.6, 120, 'talk']]) if (!phone || people.rnd() < .6) st(rk(), u, v, d, c);
    for (const p of [[[17, 23.9], [22.7, 23.7], [24.1, 26.6], [24.2, 33], [24.3, 38.4], [23.6, 44], [26.5, 45.2], [33.6, 44.7]], [[31.6, 15.6], [32.4, 19.9], [31.2, 21.3], [27.8, 21.6], [27.6, 26.6], [31.9, 27.0], [38.9, 27.1], [39.0, 40]], [[27.9, 39.3], [27.9, 32.1], [34.7, 31.8], [36.1, 32.2], [36.0, 39.6], [28.6, 39.8]], [[17.9, 45.2], [17.7, 38.2], [18.0, 32.9], [24.4, 32.2]], [[10, 19.5], [9.9, 25.5], [9.8, 31], [13.6, 30.9], [13.7, 24.4], [17, 23.8]], [[34.7, 32.0], [38.4, 31.9]]]) { const R = new Route(p.map(q => w3(...q))); for (let i = 0; i < (phone ? 1 : 2); i++) people.mk(rk(), 'walk', { R, d: people.rnd() * R.L * 2, bounce: 1 }); }
    for (const u of [7.2, 12.25]) for (const [x, y, d] of [[-.98, .75, 0], [.98, -.75, 180], [.98, .75, 180], [-.98, 0, 0]]) if (people.rnd() < .55) people.mk(rk(), 'sit', { p: w3(u + x, 28.04 + y), a: A(d) });
    } else {
    const A = d => d * PI / 180, w3 = (x, y) => P(x, y, -3.988), ad = J.people.map((p, i) => i).filter(i => !J.people[i].child), rk = () => ad[people.rnd() * ad.length | 0], biz = J.people.map((p, i) => i).filter(i => /Business_Male/.test(J.people[i].n)), T = 23.44;
    const st = (k, x, y, d, c = 'stand') => { const q = w3(x, y); if (!VIEWS.slice(COR0).some(v => Math.hypot(v[1].x - q.x, v[1].z - q.z) < 2.6)) people.mk(k, c, { p: q, a: A(d) }); };
    for (const [x, y, d, c] of [[113.9, 139.7, T + 90], [122.2, 143.0, T + 90], [126.6, 144.9, T + 90], [130.7, 146.6, T + 90, 'talk'], [131.6, 146.9, T + 200, 'talk'], [139.0, 149.8, T + 90], [143.2, 151.6, T + 90], [134.2, 143.6, T + 90], [145.2, 148.2, T + 90], [128.6, 139.7, T - 90], [141.6, 145.6, T - 90], [154.6, 146.1, T - 90], [160.2, 159.0, T + 90], [165, 160.9, T + 90], [169.6, 158.7, 45], [170.6, 149.1, -135], [167.9, 146.4, 45], [173.6, 143.8, -45], [176.7, 141.0, 135], [188.0, 140.4, 45], [191.0, 137.4, 45], [184.4, 131.2, -135], [190.4, 125.2, -135], [202.3, 125.9, -90], [148.5, 145.9, T - 90]]) if (!phone || people.rnd() < .6) st(rk(), x, y, d, c);
    for (const p of [[[108, 134.6], [116, 136.4], [119.8, 136.4], [123, 139.4], [130, 143.0], [140, 147.3], [150, 150.9], [155.2, 153.2], [155.6, 157.3], [163.8, 161.2], [170.5, 156.6], [175.3, 149.6], [183, 141.8], [192, 132.6], [199, 130.6], [208, 131.2]], [[108, 136.2], [115.6, 139.6], [118.6, 140.3], [128, 144.3], [139.4, 148.4], [146.5, 151.8], [146.6, 157.4]], [[208, 126.7], [201, 127.9], [192.7, 130.5], [181.3, 140.2], [173.4, 148.9], [178.8, 151.0]], [[118.7, 135.3], [129, 141.3], [139, 145.6], [147.6, 148.2]], [[186, 138.5], [177, 147.4], [171.5, 153.6], [165.5, 160.2]]]) { const R = new Route(p.map(q => w3(...q))); for (let i = 0; i < (phone ? 2 : 4); i++) people.mk(rk(), 'walk', { R, d: people.rnd() * R.L * 2, bounce: 1 }); }
    for (const [x, y] of [[174.6, 154.3], [176.5, 152.3], [180.05, 148.7], [182.0, 146.7]]) for (const a of [0, 90, 180, 270]) if (people.rnd() < .5) people.mk(rk(), 'sit', { p: w3(x + Math.sin(A(a)) * .74, y - Math.cos(A(a)) * .74), a: A(a + 90) });
    for (const [x, y, a] of [[116.5, 141.6, T + 270], [119.95, 143.1, T + 270], [133.7, 148.75, T + 270], [117.5, 131.4, T + 90], [121.9, 133.2, T + 90], [124.2, 134.25, T + 90], [179.2, 134.2, 45], [199.6, 134.0, 270], [202.8, 134.0, 270], [135.35, 140.75, T + 180], [133.4, 139.95, T]]) if (people.rnd() < .75) people.mk(rk(), 'sit', { p: w3(x, y), a: A(a) });
    }
    renderer.shadowMap.needsUpdate = true; lastP.set(1e9, 0, 0); if (mk) probe(U_(26.5, 31, 1.7), Object.values(MM).filter(m => m !== TX.floor)); else { const a = Object.values(MM), pr = probe(P(158, 146, -2.2), a); } return true;
  })().catch(e => { delete zoneP[zone]; console.warn(zone, e.message); return false; });
}

// ------------------------------------------------------------ the arcade and the khan, under the lower ground floor
function loadArcade() {
  return zoneP.arcade ??= (async () => {
    const [D, raw] = await Promise.all(['arcade_data.json', 'arcade.json'].map(async u => { const r = await fetch(u); if (!r.ok) throw Error(u); return r.json(); }));
    const un = s => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
    BUF.arcade = un(raw[0]); const L = await gunzip(un(raw[1])); raw.length = 0; for (const k in D.mesh) J.mesh['arcade:' + k] = D.mesh[k]; const gz = k => geo('arcade:' + k);
    const v = D.vol, N = v.n[0] * v.n[1] * v.n[2], t3 = off => { const d = new Uint8Array(N * 4); for (let i = 0; i < N; i++) { d[i * 4] = L[off + i * 3]; d[i * 4 + 1] = L[off + i * 3 + 1]; d[i * 4 + 2] = L[off + i * 3 + 2]; d[i * 4 + 3] = 255; } const t = new THREE.Data3DTexture(d, ...v.n); t.format = THREE.RGBAFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
    const load = (n, rep = true, nc) => new Promise((ok, no) => tl.load((HI ? 'h/' : 't/') + n + '.webp', t => { if (!nc) t.colorSpace = THREE.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; ok(t); }, undefined, () => no(Error(n))));
    const [atlas, scr, stone, carpet, maple, oak, tile, plas, mash, conc, wal, names, plank, lime, dado, ceil, beam, band, nameT, seb] = await Promise.all([load('areal', false), load('asign', false), load('astone'), load('acarpet'), load('amaple'), load('aoak'), load('nfloor'), load('nstucco'), load('nmash'), load('kconc'), load('qwood'), load('anames', false), load('qplank'), load('nmarb'), load('ndado'), load('nceil'), load('nbeam'), load('nband'), load('nname', false), load('nsebka')]);
    const [an, cn, on, kn, wn, wr, or_, fr, pn, tn, tr, bn, br, ln, hn, sn, dn, dr, en, in_, pn2] = HI ? await Promise.all([load('areal_n', false, 1), load('acarpet_n', true, 1), load('aoak_n', true, 1), load('kconc_n', true, 1), load('qwood_n', true, 1), load('qwood_r', true, 1), load('aoak_r', true, 1), load('floor_r', true, 1), load('nstucco_n', true, 1), load('nfloor_n', true, 1), load('nfloor_r', true, 1), load('qplank_n', true, 1), load('qplank_r', true, 1), load('mlime_n', true, 1), load('nceil_n', true, 1), load('nsebka_n', true, 1), load('ndado_n', true, 1), load('ndado_r', true, 1), load('nbeam_n', true, 1), load('nband_n', true, 1), load('nname_n', true, 1)]) : [], nv = k => new THREE.Vector2(k, k);
    volK.arcade = { a: t3(0), b: t3(N * 3), v }; volK.now = '';
    const lum = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); lum.onBeforeCompile = s => { s.vertexShader = 'attribute vec4 aC;varying vec3 vL;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvL=aC.rgb*aC.rgb;'); s.fragmentShader = 'varying vec3 vL;\n' + s.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb=vL*3.4;'); }; lum.customProgramCacheKey = () => 'arL';
    // old brass: warm, dark, and really metal
    const BRASS = 'float br_=step(.36,vC.r)*step(vC.b*4.5,vC.r)*step(vC.a,.34);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.50,.30,.115)*(.72+.5*g3(vWP*23.)),br_);metalnessFactor=br_*.92;';
    const plk = (key, c) => lit(std({ map: plank, normalMap: bn, normalScale: nv(1.1), roughnessMap: br, roughness: br ? 1 : .55, color: c }), { key, color: 1, mapped: 1, lift: '1.2', refl: '.3', own: '.8' });
    const fl = (map, key, k, b, x = {}) => lit(std({ map, roughnessMap: fr, roughness: fr ? .8 : .34, ...x }), { key, refl: '.16', own: '.3', lift: '1.15', uniforms: mirror.uni(), fhead: mirror.glsl, out: mirror.out(k, b) });
    const MA = { P: lit(std({ map: atlas, normalMap: an, normalScale: nv(.8), roughness: .5 }), { key: 'arP', color: 1, mapped: 1, lift: '1.25', refl: 'vec3(.5,.4,.32)', rough: 'roughnessFactor=max(.08,vC.a);' + PV, fhead: GRIME, own: '.9', metal: BRASS, out: SHEEN }), L: lum, S: new THREE.MeshBasicMaterial({ map: scr, side: THREE.DoubleSide, color: new THREE.Color(1.5, 1.5, 1.5) }), SG: new THREE.MeshBasicMaterial({ map: names, side: THREE.DoubleSide, transparent: true, depthWrite: false, color: new THREE.Color(2.4, 2.1, 1.7) }), G: glassFx('.05', '#ffffff'),
      AF: fl(stone, 'arF', '2.0', '2.4'), LN: fl(maple, 'arN', '3.2', '1.2', { roughness: .22 }), KT: lit(std({ map: tile, normalMap: tn, normalScale: nv(1), roughnessMap: tr, roughness: tr ? 1 : .24 }), { key: 'arT', refl: '.2', own: '.4', lift: '1.12', uniforms: mirror.uni(), fhead: mirror.glsl + GRIME, frag: 'diffuseColor.rgb*=.62+.12*g3(vWP*.8)-.03*grime(vWP*.7);', out: mirror.out('1.7', '2.2') }), WF: plk('arB', '#ffffff'), WC: lit(std({ map: ceil, normalMap: hn, normalScale: nv(1.2), roughness: .5 }), { key: 'arH', color: 1, mapped: 1, lift: '1.6', refl: '.3', own: '.6' }), WB: lit(std({ map: beam, normalMap: en, normalScale: nv(1.2), roughness: .5 }), { key: 'arH', color: 1, mapped: 1, lift: '1.6', refl: '.3', own: '.6' }),
      KS: lit(std({ map: lime, normalMap: ln, normalScale: nv(.5), roughness: .8 }), { key: 'arS', color: 1, mapped: 1, rough: 'roughnessFactor=max(.1,vC.a);', lift: '1.15', refl: '.2', own: '.5' }), MD: lit(std({ map: dado, normalMap: dn, normalScale: nv(1), roughnessMap: dr, roughness: dr ? 1 : .2 }), { key: 'arV', lift: '1.2', refl: '.5', own: '.8' }), IB: lit(std({ map: band, normalMap: in_, normalScale: nv(1.3), roughness: .7 }), { key: 'arV', lift: '1.5', refl: '.3', own: '.4' }), PN: lit(std({ map: nameT, normalMap: pn2, normalScale: nv(1.2), roughness: .6, emissiveMap: nameT, emissive: new THREE.Color(.55, .5, .42) }), { key: 'arV', lift: '1.6', refl: '.3', own: '.4' }), AC: lit(std({ map: carpet, normalMap: cn, normalScale: nv(1.4), roughness: 1 }), { key: 'arC', lift: '1.2', refl: '0.' }),
      OK: lit(std({ map: oak, normalMap: on, normalScale: nv(.9), roughnessMap: or_, roughness: or_ ? 1 : .55 }), { key: 'arO', color: 1, mapped: 1, lift: '1.25', refl: '.35' }), WD: lit(std({ map: wal, normalMap: wn, normalScale: nv(1.3), roughnessMap: wr, roughness: wr ? 1 : .5 }), { key: 'arW', color: 1, mapped: 1, lift: '1.5', refl: '.35' }), DW: lit(std({ map: conc, normalMap: kn, normalScale: nv(.8), color: new THREE.Color(.33, .32, .31), roughness: .8 }), { key: 'arD', lift: '1.2', refl: '.25' }), KQ: lit(std({ map: seb, normalMap: sn, normalScale: nv(1.6), roughness: .85 }), { key: 'arQ', lift: '1.15', refl: '.2', own: '.5' }), KP: lit(std({ map: plas, normalMap: pn, normalScale: nv(1.6), roughness: .86 }), { key: 'arK', lift: '1.15', refl: '.2', own: '.5', fhead: GRIME, frag: 'diffuseColor.rgb*=.90+.18*g3(vWP*.55);' }), MS: lit(std({ map: mash, alphaTest: .5, roughness: .55 }), { key: 'arM', lift: '1.3', refl: '.3' }) };
    for (const k in D.mesh) if (!/^R_/.test(k)) { const o = add(new THREE.Mesh(gz(k), MA[k]), false, !/^(L|S|SG|G)$/.test(k)); if (k === 'G') o.renderOrder = 5; if (k === 'SG') o.renderOrder = 4; arInside.push(o); if (!/^(AF|LN|KT)$/.test(k)) o.layers.enable(5); await new Promise(r => setTimeout(r)); }
    const mt = q => { const m = new THREE.Matrix4().compose(new V3(q[0], q[1], q[2]), new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), q[3]), new V3(q[4], q[6], q[5])); return m; }, gate = () => below();
    for (const n in D.inst) { const e = D.mesh['R_' + n], b = [0, 1, 2].map(i => Math.max(Math.abs(e.lo[i]), Math.abs(e.lo[i] + e.sz[i]))), r = Math.hypot(...b), it = () => D.inst[n].map(q => ({ m: mt(q), p: new V3(q[0], q[1] + (e.lo[1] + e.sz[1] / 2) * q[6], q[2]), r })), lo = D.mesh[`R_${n}~`], leaf = /^(palm|fern|leaf|vine)/.test(n), nr = leaf ? 13 : 11;
      const cs = [new Copies(it(), HI && lo ? [[gz('R_' + n), MA.P, phone ? 6 : nr, 0], [gz(`R_${n}~`), MA.P, 70, 0]] : [[gz(lo ? `R_${n}~` : 'R_' + n), MA.P, phone ? 45 : 70, 0]])]; for (const g of ['L', 'S', 'G']) if (D.mesh[`R_${n}|${g}`]) { const c = new Copies(it(), [[gz(`R_${n}|${g}`), MA[g], g === 'G' ? 18 : 70, 0]]); if (g === 'G') c.lv[0].k.renderOrder = 5; c.lv[0].k.receiveShadow = false; cs.push(c); }
      for (const c of cs) { c.gate = gate; c.twin = 1; for (const l of c.lv) l.k.layers.enable(5); } }
    if (!mirror.rt) mirror.init();
    // players, guests and staff
    const A = d => d * PI / 180, w3 = (x, y, z = .012) => P(x, y, z - 9.6), ad = J.people.map((p, i) => i).filter(i => !J.people[i].child), rk = () => ad[people.rnd() * ad.length | 0], biz = J.people.map((p, i) => i).filter(i => /Business_Male/.test(J.people[i].n)), clear = q => !VIEWS.slice(AR0).some(v => Math.abs(v[1].y - q.y) < 3.2 && Math.hypot(v[1].x - q.x, v[1].z - q.z) < 2.2);
    const st = (x, y, d, c = 'stand', k = rk(), z) => { const q = w3(x, y, z); if (clear(q) && (!phone || people.rnd() < .6)) people.mk(k, c, { p: q, a: A(d) }); };
    for (const [x, y, d, c] of [[198.6, 129.4, 180], [195.7, 137.6, 0], [201.2, 136.2, 0], [208.1, 144.9, 90], [210.6, 141.8, 180], [207.8, 148.6, 90], [189.9, 142.7, -45], [187.8, 140.5, 45], [195.0, 141.4, 135], [197.0, 139.6, 135, 'talk'], [200.5, 148.7, 45], [201.9, 147.4, 45], [203.9, 150.4, -135], [206.0, 147.9, -135], [212.7, 141.9, 0], [208.2, 140.4, -90], [209.3, 140.5, -90, 'talk'], [216.6, 141.8, 90], [211.9, 164.1, 200], [214.4, 162.2, 160], [201.2, 143.0, -80], [204.3, 143.5, -90], [200.4, 140.8, 90], [223.0, 163.0, 30, 'talk'], [224.0, 163.6, 210, 'talk'], [225.4, 141.0, 170], [206.4, 159.0, -50]]) st(x, y, d, c);
    for (const [x, y, d] of [[217.0, 143.9, -90], [208.6, 137.2, 90], [211.3, 137.2, 90], [218.98, 144.7, 0], [218.98, 146.0, 0]]) if (people.rnd() < 2) people.mk(biz[x * 7 % biz.length | 0], 'stand', { p: w3(x, y), a: A(d) });
    const sit = (x, y, d, z = .012) => { const q = w3(x, y, z); if (clear(q) && (!phone || people.rnd() < .5)) people.mk(rk(), 'sit', { p: q, a: A(d) }); };
    for (const k of ['dchair']) for (const q of D.inst[k]) if (people.rnd() < .36) { const p = new V3(q[0], q[1], q[2]); if (clear(p)) people.mk(rk(), 'sit', { p: p.clone().add(new V3(0, .005, 0)), a: q[3] + PI / 2 }); }
    for (const k of ['armt', 'armk', 'sofat', 'sofac']) for (const q of D.inst[k]) if (people.rnd() < .4) { const p = new V3(q[0], q[1], q[2]); if (clear(p)) people.mk(rk(), 'sit', { p, a: q[3] + PI / 2 }); }
    for (const u of [245.6, 249.1, 251.4]) { const x = (u + 30.35) * Math.SQRT1_2, y = (u - 30.35) * Math.SQRT1_2; sit(x, y, 135, .46); } { const x = (252.4 + 27.9) * Math.SQRT1_2, y = (252.4 - 27.9) * Math.SQRT1_2; st(x, y, -135, 'stand', rk(), .612); }
    for (const p of [[[215.6, 140.3], [212.6, 141.0], [206.9, 141.2], [206.6, 144.2], [207.2, 151.6], [211.0, 154.4], [214.2, 157.2], [211.6, 160.0]], [[204.6, 141.0], [203.2, 139.6], [200.0, 139.6], [195.0, 139.0], [193.6, 134.0], [199.9, 133.8]], [[199.4, 153.0], [202.8, 156.6], [205.0, 158.8], [205.2, 162.4]], [[216.4, 140.2], [220.2, 139.6], [225.4, 140.6], [221.5, 141.3], [221.5, 144.4], [222.9, 148.4], [223.0, 156], [223.2, 162.8]]]) { const R = new Route(p.map(q => w3(...q))); for (let i = 0; i < (phone ? 1 : 2); i++) people.mk(rk(), 'walk', { R, d: people.rnd() * R.L * 2, bounce: 1 }); }
    { const { KT, KP, WD, WF, WC, WB, KS, KQ, MD, IB, PN, MS, ...ar } = MA, G2 = MA.G; probe(P(224.6, 152, -7.0), [KT, KP, WD, WF, WC, WB, KS, KQ, MD, IB, PN, MS]); probe(P(206.5, 145.5, -7.4), Object.values(ar)); }
    lastP.set(1e9, 0, 0); return true;
  })().catch(e => { delete zoneP.arcade; console.warn('arcade', e.message); return false; });
}

// ------------------------------------------------------------ cameras: aerial, and walking inside
const orbit = new OrbitControls(camera, canvas); Object.assign(orbit, { enableDamping: true, dampingFactor: .07, maxPolarAngle: 1.52, minDistance: 1.6, maxDistance: 520, zoomToCursor: true, rotateSpeed: .55 });
const VIEWS = [
  ['المنظر العام', P(34, 12, 92), P(142, 134, 0)], ['شارع التسعين', P(203, -11.8, -1.4), P(120, -23.4, .8)], ['المونوريل', P(172, -10.9, 8.2), P(118, -34.9, 5.6)], ['الواجهة الرئيسية', P(176, 79, -2.4), P(140, 113, 1.6)], ['الساحة والسلالم', P(163.6, 98.6, -2.2), P(158.2, 119, -.6)],
  ['التراس', P(187.5, 107.2, 2.1), P(158, 121.5, 2.6)], ['السوبر ماركت', P(43, 105.5, 1.6), P(74, 124, .6)], ['الجزيرة الوسطى', P(147, -7.5, 2.8), P(137.5, 14, .4)], ['ممر لاديرا', P(123.15, 137.87, -2.0), P(142, 147.6, -2.5), 2], ['عربيات الأكل', P(126.4, 141.9, -2.2), P(130.6, 137.4, -2.7), 2], ['المعارض', P(132.35, 139.29, -2.1), P(121.6, 144.6, -2.6), 2], ['الألعاب', P(181.58, 147.90, -2.0), P(169.4, 146.6, -3.0), 2], ['ساحة السوبر ماركت', U_(10.3, 17.6, 2.5), U_(10.9, 30, .7), 1], ['جوه السوبر ماركت', U_(24.75, 20.2, 2.25), U_(23.9, 34, 1.1), 1], ['اللحوم والفاكهة', U_(20.4, 32.1, 1.85), U_(20.8, 38, 1.15), 1], ['المخبز', U_(23.95, 41.3, 1.75), U_(23.75, 47, 1.7), 1], ['التلاجات', U_(37.9, 26.9, 1.75), U_(40.1, 33, 1.3), 1], ['المدخل الجانبي', P(243, 87, 6), P(212, 118, -.5)], ['الروف', P(110, 118, 24), P(160, 152, 13)]];
const COR0 = VIEWS.length; VIEWS.push(...[
  ['المدخل', 114.03, 137.92, 126, 145.0], ['البرفانات', 118.2, 137.4, 113.8, 141.3], ['الجلسات الجلد', 120.7, 137.4, 121.2, 132.4], ['الأنتيكات والشنط', 126.6, 140.6, 123.6, 145.7], ['عربية القهوة', 128.6, 143.4, 129.9, 136.9], ['البار والطرابيزات', 138.01, 142.92, 135.8, 138.6], ['عربية البرجر', 142.6, 148.3, 142.4, 142.6], ['الآيس كريم', 142.3, 146.9, 146.2, 150.2], ['بوابة الأقواس', 157.30, 153.20, 149.9, 150.5], ['ركن التصوير', 155.2, 155.8, 151.4, 152.6],
  ['ركن الكتب', 153.90, 147.39, 153.9, 144], ['معرض الفنانين', 160.62, 157.01, 164.4, 162.2], ['البلياردو', 173.4, 149.9, 170.4, 145.8], ['البينج بونج', 177.9, 144.9, 174.6, 141.9], ['طرابيزات الجلوس', 178.2, 147.4, 176, 153.2], ['التحف ومستحضرات التجميل', 186.6, 138.2, 190.3, 140], ['ورش الفن', 185, 134.3, 182.6, 130.2], ['رسم السيراميك', 191.5, 129.4, 188.9, 124.8], ['الصالون', 200.8, 129.4, 200.9, 134.2], ['عربية المخبز', 200.4, 128.6, 201.9, 123.4]
].map(q => [q[0], P(q[1], q[2], -2.36), P(q[3], q[4], -2.85), 2]));
// arcade and khan: eye and target heights are above the floor at -9.60
const AR0 = VIEWS.length; VIEWS.push(...[
  ['المدخل', 217.3, 139.6, 1.9, 204, 143.0, 1.1], ['الاستقبال', 213.3, 141.2, 1.75, 217.4, 143.2, 1.1], ['السناك بار', 208.47, 143.69, 1.75, 210.4, 137.6, 1.4], ['البلياردو', 205.50, 140.20, 2.1, 198.4, 130.6, .7], ['قعدة البلياردو', 200.1, 134.0, 1.8, 200.9, 127, .8], ['حارات البولينج', 200.55, 162.0, 2.35, 185.2, 146.6, .9], ['مدرج البولينج', 199.85, 153.9, 3.0, 188.7, 151.0, .7], ['ماكينات الأركيد', 200.0, 146.05, 1.7, 203.0, 148.7, 1.05], ['صف الأركيد التاني', 208.0, 151.0, 1.75, 203.7, 148.0, 1.05], ['محطات الكمبيوتر', 197.38, 148.69, 1.8, 199.3, 150.0, .85],
  ['سباق السيارات', 208.89, 165.87, 1.75, 207.5, 169.3, .95], ['الواقع الافتراضي', 208.9, 164.3, 1.75, 213.6, 163.1, 1.25], ['الكراسي الدوّارة', 212.53, 159.51, 1.8, 207.6, 157.8, 1.1], ['بوكسات البلايستيشن', 213.73, 159.27, 1.85, 217.6, 149, 1.2], ['جوه البوكس', 215.20, 147.30, 1.55, 218.6, 146.3, 1.3], ['تنس الطاولة', 205.92, 154.16, 1.9, 210.0, 146, .8], ['الهوكي والفوسبول', 191.24, 137.50, 2.0, 194.2, 142.4, .7], ['المدرج الصغير', 190.73, 141.29, 1.9, 185.6, 137.4, 1.1], ['المدخل المشترك', 225.5, 140.7, 1.8, 218.9, 140.6, 1.9]
].map(q => [q[0], P(q[1], q[2], q[3] - 9.6), P(q[4], q[5], q[6] - 9.6), 3]));
const KN0 = VIEWS.length; VIEWS.push(...[
  ['من الشارع', 234.2, 143.2, 3.5, 229.0, 155.5, 2.6], ['المدخل', 227.3, 137.1, 1.7, 223.4, 144.5, 2.1], ['الكاونتر', 223.6, 146.9, 1.75, 219.3, 144.9, 1.25], ['الصالة', 226.5, 146.3, 1.7, 226.6, 160, .95], ['ركن المشربية', 223.12, 151.57, 1.65, 219.6, 151.2, 1.0], ['قعدة الشباك', 225.0, 158.9, 1.7, 229.0, 153.6, 1.3], ['الارتفاع الكامل', 225.1, 149.4, 1.9, 227.4, 158, 3.0], ['السلم', 218.6, 171.0, 1.75, 215.7, 167.9, 1.4], ['القعدة الجانبية', 221.59, 164.43, 1.75, 227.2, 168.2, .9],
  ['الميزانين', 221.9, 147.6, 4.7, 222.7, 160, 3.9], ['من الميزانين لتحت', 223.53, 149.51, 4.75, 228.4, 161.5, .7], ['قعدات الميزانين', 218.70, 168.50, 4.65, 223.4, 171.3, 3.7], ['طرابيزات الميزانين', 222.52, 155.04, 4.6, 219.4, 151.6, 3.6]
].map(q => [q[0], P(q[1], q[2], q[3] - 9.6), P(q[4], q[5], q[6] - 9.6), 3]));
const NB0 = VIEWS.length; VIEWS.push(['مسجد الفاروق', P(268, 322, 16), P(240, 243, 3)], ['مستشفى تبارك', P(300, 95, 14), P(255, 140, 0)]);
const XT0 = VIEWS.length; VIEWS.push(['الجزيرة من ناحية المول', P(128, 92, 3.2), P(139.6, 72, 0)], ['الممشى الرياضي', P(108.5, 155.4, -1.7), P(130, 164.5, -3.6)], ['الجناح الغربي', P(61, 157, 2.6), P(70, 146.5, 2.3)]);
const seq = (a, n) => Array.from({ length: n }, (_, i) => a + i), GROUPS = [['من برّه', [0, 3, 7, 1, 2, 17, 18, 6, XT0, NB0, NB0 + 1]], ['المول', [4, 5, XT0 + 1, XT0 + 2]]];
// the four finished zones open as pre-rendered 360 pictures (t360/): each view is [name, , , , station id]
const PANO = [["لاديرا سوبر ماركت", [["s-s1", "المدخل"], ["s-s2", "الكاشير"], ["s-s3", "اللحوم والفاكهة"], ["s-s4", "المخبز"], ["s-s5", "التلاجات"], ["s-s6", "البقالة"], ["s-s7", "الساحة"]]], ["ممر لاديرا", [["c-c1", "المدخل"], ["c-c2", "الجلسات والبرفانات"], ["c-c3", "الأنتيكات والشنط"], ["c-c4", "عربية القهوة"], ["c-c5", "عربية البرجر"], ["c-c6", "بوابة الأقواس"], ["c-c7", "ركن التصوير"], ["c-c8", "معرض الفنانين"], ["c-c9", "البلياردو والألعاب"], ["c-c10", "التحف ومستحضرات التجميل"], ["c-c11", "الصالون وعربية المخبز"]]], ["منطقة الترفيه", [["a-a1", "المدخل والاستقبال"], ["a-a2", "السناك بار وتنس الطاولة"], ["a-a3", "البلياردو"], ["a-a4", "حارات البولينج"], ["a-a5", "مدرج البولينج"], ["a-a6", "الأركيد"], ["a-a7", "الواقع الافتراضي"], ["a-a8", "بوكسات البلايستيشن"], ["a-a9", "الهوكي والفوسبول"]]], ["خان لاديرا", [["k-p1", "المدخل"], ["k-p2", "الصالة"], ["k-p3", "ركن القهوة"], ["k-p4", "جلسة المشربية"], ["k-p5", "قعدة الشباك"], ["k-p6", "القعدة الجانبية"], ["k-p7", "السلم"], ["k-p8", "الميزانين"], ["k-p9", "الجلسات الخاصة"], ["k-p10", "المطبخ"], ["k-p11", "الحمامات"], ["k-p12", "الأوفيس"]]]];
for (const [name, l] of PANO) { GROUPS.push([name, seq(VIEWS.length, l.length)]); VIEWS.push(...l.map(q => [q[1], null, null, 0, q[0]])); }
let pano = null;
function open360(id) { if (pano) return; keys.clear(); drop(-1); pano = document.createElement('iframe'); pano.id = 'pano'; pano.title = 'جولة 360'; pano.allow = 'fullscreen'; pano.src = 't360/index.html#' + id; document.body.append(pano); pano.onload = () => pano?.contentWindow.focus(); document.body.dataset.pano = 1; if (!TEST) renderer.setAnimationLoop(null); }
function close360() { if (!pano) return; pano.remove(); pano = null; delete document.body.dataset.pano; if (mode === 'air') chips(-1); last = performance.now(); if (!TEST) renderer.setAnimationLoop(t => frame(t)); }
addEventListener('message', e => { if (pano && e.source === pano.contentWindow && e.data === 'ladera360-close') close360(); });
let openG = -1, curV = -1, menu = null; let fly = null, mode = 'air', last = performance.now(), play = true;
function callTrain() { // bring a train past the viewer when the monorail view is opened
  const c = P(118, -34.4, 5); trains.slice(0, 2).forEach((t, j) => { let b = 1e9, d = 0; for (let s = 0; s < t.R.L; s += 5) { const q = t.R.at(s, {}), k = Math.hypot(q.x - c.x, q.z - c.z); if (k < b) { b = k; d = s; } } t.d = d - (j ? 150 : 45); }); }
function busy(p) { if (p) { const t = $('#wait'); t.hidden = false; p.then(ok => { t.hidden = ok; if (!ok) { t.textContent = 'الجزء ده ما اتحمّلش. جرّب تاني.'; setTimeout(() => { t.hidden = true; t.textContent = 'بنجهّز المكان…'; }, 3500); } }); } }
function go(i, now) { drop(-1); const v = VIEWS[i]; if (v[4]) return open360(v[4]); setMode('air'); orbit.maxPolarAngle = Math.max(1.52, v[1].clone().sub(v[2]).angleTo(up) + .02); if (v[3]) busy(LOAD[v[3]]()); if (i === 2) callTrain(); if (now) { camera.position.copy(v[1]); orbit.target.copy(v[2]); orbit.update(); } else fly = { p0: camera.position.clone(), t0: orbit.target.clone(), p1: v[1], t1: v[2], k: 0 }; chips(i); }
const nav = J.dyn.nav, masks = await Promise.all([1, 2, 3, 4, 5, 6, 7].map(async i => { const im = new Image(); im.src = `t/nav${i}.png`; await im.decode(); const c = document.createElement('canvas'); c.width = nav.nx; c.height = nav.ny; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, nav.nx, nav.ny).data, o = new Uint8Array(nav.nx * nav.ny); for (let k = 0; k < o.length; k++) o[k] = d[k * 4] > 127 ? 1 : 0; return o; }));
const free = (l, x, z) => { const i = (x - nav.x0) / nav.s | 0, j = (-z - nav.y0) / nav.s | 0; return i >= 0 && j >= 0 && i < nav.nx && j < nav.ny && masks[l][j * nav.nx + i]; };
const LV = [['الشارع', -1, P(150, 95.5, 0), .8], ['الساحة', 0, P(150.5, 105.8, 0), -.72], ['الأرضي', 1, P(184.5, 109, 0), 1.16], ['الأول', 2, null, 0], ['الثاني', 3, null, 0], ['الروف', 4, null, 0], ['السوبر ماركت', 0, U_(17.4, 23.75, 0), -PI / 2 + MF.a, 1], ['ممر لاديرا', 0, P(116.2, 137.5, -4), -PI / 2 + .409, 1, 2], ['الأركيد', 0, P(213.4, 140.4, -9.6), PI * .43, 6, 3], ['خان لاديرا', 0, P(225.4, 146.4, -9.6), .02, 6, 3], ['ميزانين الخان', 0, P(222.4, 148.2, -6.6), 0, 7, 3]];
const LV360 = { 6: 's-s2', 7: 'c-c1', 8: 'a-a1', 9: 'k-p2', 10: 'k-p8' };
const wk = { l: 0, p: new V3(), yaw: 0, pitch: 0, f: 0, r: 0, ride: null, cool: 0, bob: 0 }, street = J.dyn.walk[1].map(q => new V3(...q));
const streetY = (x, z) => { let b = 1e9, y = 0; for (const q of street) { const d = (q.x - x) ** 2 + (q.z - z) ** 2; if (d < b) { b = d; y = q.y; } } return y; };
function enter(b) { const L = LV[b]; if (LV360[b]) return open360(LV360[b]); setMode('walk'); const i = L[4] ?? b; if (L[4]) busy(LOAD[L[5] || 1]()); wk.l = i; let s = L[2], yaw = L[3]; if (!s) { let best = -1;                                       // the longest clear, bright view along a corridor
    for (const r of J.dyn.routes) if (r.l === i) for (let q = 0; q < r.p.length; q += 2) { const w = r.p[q], g = [0, 1, 2].map(a => Math.max(0, Math.min(vol.n[a] - 1, Math.round((w[a] + (a === 1 ? 1.6 : 0) - vol.lo[a]) / vol.st[a])))), li = LB[(g[0] + g[1] * vol.n[0] + g[2] * vol.n[0] * vol.n[1]) * 3];
      for (let a = 0; a < 24; a++) { const y = a * PI / 12; let d = 0; while (d < 32 && free(i - 1, w[0] - Math.sin(y) * d, w[2] - Math.cos(y) * d)) d += .5; const v = d + li * .14; if (v > best) { best = v; s = new V3(...w); yaw = y; } } } } wk.p.set(s.x, i ? nav.l[i - 1].z : streetY(s.x, s.z), s.z); wk.yaw = yaw; wk.pitch = .04; wk.ride = null; wk.cool = 1; levels(b); }
function stepWalk(dt) {
  wk.cool -= dt; const key = k => keys.has(k) ? 1 : 0; let f = wk.f + key('KeyW') + key('ArrowUp') - key('KeyS') - key('ArrowDown'), r = wk.r + key('KeyD') - key('KeyA'); wk.yaw -= (key('ArrowRight') - key('ArrowLeft')) * dt * 1.6;
  if (wk.ride) { const R = wk.ride, e = R.e; R.s += R.d * 1.1 * dt; wk.p.set(e.b.x + e.dx * R.s, e.y(R.s), e.b.z + e.dz * R.s); if (R.s < -.7 || R.s > e.L + .7) { const y = R.s < 0 ? e.b.y : e.t.y; let bi = 0, bd = 9; nav.l.forEach((q, i) => { const d = Math.abs(q.z - y); if (d < bd) { bd = d; bi = i + 1; } }); if (bd > .7) bi = 0; wk.l = bi; wk.ride = null; wk.cool = 2; levels(bi); let k = 0; while (bi && !free(bi - 1, wk.p.x, wk.p.z) && k++ < 12) { wk.p.x += e.dx * .4 * R.d; wk.p.z += e.dz * .4 * R.d; } } }
  else {
    const m = Math.hypot(f, r); if (m > .05) { const s = (keys.has('ShiftLeft') ? 5 : 2.6) * dt / Math.max(1, m), sx = -Math.sin(wk.yaw), cz = -Math.cos(wk.yaw), x = (sx * f - cz * r) * s, z = (cz * f + sx * r) * s, ok = wk.l ? (a, b) => free(wk.l - 1, a, b) : () => true; if (ok(wk.p.x + x, wk.p.z)) wk.p.x += x; if (ok(wk.p.x, wk.p.z + z)) wk.p.z += z; wk.bob += s * 3.6; if (!wk.l) wk.p.y += (streetY(wk.p.x, wk.p.z) - wk.p.y) * Math.min(1, dt * 6); }
    if (wk.cool < 0 && m > .05) for (const e of ESC) for (const [q, s, d] of [[e.b, -.2, 1], [e.t, e.L + .2, -1]]) if (Math.abs(q.y - wk.p.y) < .8 && Math.hypot(q.x - wk.p.x, q.z - wk.p.z) < 1.5) { wk.ride = { e, s, d }; wk.yaw = Math.atan2(-e.dx * d, -e.dz * d); }
  }
  camera.position.set(wk.p.x, wk.p.y + 1.66 + Math.sin(wk.bob) * .02, wk.p.z); camera.rotation.set(wk.pitch, wk.yaw, 0, 'YXZ');
}
function setMode(m) { if (m === mode) return; mode = m; orbit.enabled = m === 'air'; document.body.dataset.mode = m; if (m === 'air') { const d = new V3(); camera.getWorldDirection(d); orbit.target.copy(camera.position).addScaledVector(d, 30); chips(-1); } }
const keys = new Set(); addEventListener('keydown', e => { if (e.target.closest?.('dialog')) return; keys.add(e.code); if (mode === 'walk' && /Arrow|Space/.test(e.code)) e.preventDefault(); }); addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
let look = null; canvas.addEventListener('pointerdown', e => { fly = null; if (mode === 'walk' && !look) { look = { id: e.pointerId, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); } });
canvas.addEventListener('pointermove', e => { if (look && look.id === e.pointerId) { wk.yaw += (e.clientX - look.x) * .0042; wk.pitch = Math.max(-1.1, Math.min(1.1, wk.pitch + (e.clientY - look.y) * .0036)); look.x = e.clientX; look.y = e.clientY; } });
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, e => { if (look?.id === e.pointerId) look = null; });
{ const j = $('#joy'), n = j.firstElementChild; let id = null; const mv = e => { const b = j.getBoundingClientRect(), R = b.width / 2; let x = (e.clientX - b.left - R) / R, y = (e.clientY - b.top - R) / R; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } wk.f = -y; wk.r = x; n.style.transform = `translate(${x * R * .55}px,${y * R * .55}px)`; }; j.addEventListener('pointerdown', e => { id = e.pointerId; j.setPointerCapture(id); mv(e); }); j.addEventListener('pointermove', e => id === e.pointerId && mv(e)); for (const t of ['pointerup', 'pointercancel']) j.addEventListener(t, () => { id = null; wk.f = wk.r = 0; n.style.transform = ''; }); }

// ------------------------------------------------------------ controls
$('#views').innerHTML = `<div id="menu" hidden></div><div class="row" id="zones">${GROUPS.map((g, i) => `<button data-g="${i}" aria-expanded="false"><span>${g[0]}</span><i>▴</i></button>`).join('')}</div>`;
openG = curV = -1; menu = $('#menu');
function drop(g) { openG = g; menu.hidden = g < 0; document.querySelectorAll('#zones button').forEach((b, k) => b.setAttribute('aria-expanded', k === g)); if (g >= 0) { menu.innerHTML = `<b>${GROUPS[g][0]}: ${GROUPS[g][1].length} ${VIEWS[GROUPS[g][1][0]][4] ? 'نقطة 360' : 'لقطة'}</b>` + GROUPS[g][1].map(i => `<button data-i="${i}" aria-pressed="${i === curV}">${VIEWS[i][0]}</button>`).join(''); menu.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }); } }
function shift(d) { const g = GROUPS.find(q => q[1].includes(curV)) || GROUPS[0], l = g[1], k = l.indexOf(curV); go(l[(k + d + l.length) % l.length]); } $('#lv').innerHTML = LV.map((v, i) => `<button data-i="${i}">${v[0]}</button>`).join('');
const mark = (s, i) => document.querySelectorAll(s + ' button').forEach((b, k) => { b.setAttribute('aria-pressed', k === i); if (k === i) b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); });
function chips(i) { curV = i; document.querySelectorAll('#zones button').forEach((b, k) => { const on = GROUPS[k][1].includes(i); b.setAttribute('aria-pressed', on); b.firstElementChild.textContent = on ? GROUPS[k][0] + '، ' + VIEWS[i][0] : GROUPS[k][0]; if (on) b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }); $('#step').hidden = i < 0; } function levels(i) { mark('#lv', i); }
$('#views').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.g) drop(openG === +b.dataset.g ? -1 : +b.dataset.g); else { go(+b.dataset.i); drop(-1); } }; $('#prev').onclick = () => shift(-1); $('#next').onclick = () => shift(1); canvas.addEventListener('pointerdown', () => drop(-1)); addEventListener('keydown', e => { if (e.key === 'Escape') drop(-1); }); $('#lv').onclick = e => { const b = e.target.closest('button'); if (b) enter(+b.dataset.i); };
$('#air').onclick = () => go(0); $('#walk').onclick = () => enter(1);
$('#play').onclick = () => { play = !play; $('#play').textContent = play ? 'إيقاف الحركة' : 'تشغيل الحركة'; };
$('#ql').textContent = HI ? 'الجودة: عالية' : 'الجودة: خفيفة'; $('#ql').onclick = () => { try { localStorage.setItem('ladera-quality', HI ? 'lo' : 'hi'); location.reload(); } catch { $('#ql').hidden = true; } };
$('#info').onclick = () => $('#credits').showModal(); $('#credits button').onclick = () => $('#credits').close();
const fs = $('#full'); if (!document.documentElement.requestFullscreen) fs.hidden = true; fs.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => { fs.hidden = true; });

// ------------------------------------------------------------ contact shading (high quality): darkens corners, joints and the ground under things
let post = null;
if (HI && !Q.has('noao')) {
  const mk = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, ...o }), main = mk({ samples: 4, stencilBuffer: true }), aoT = mk({ type: THREE.UnsignedByteType, depthBuffer: false }); main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedInt248Type); main.depthTexture.format = THREE.DepthStencilFormat;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), sc = new THREE.Scene().add(quad); quad.frustumCulled = false;
  const U = { tC: { value: main.texture }, tD: { value: main.depthTexture }, tA: { value: aoT.texture }, tB: { value: null }, uP: { value: new THREE.Vector4() }, uS: { value: new THREE.Vector2() } }, vs = 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}', com = 'varying vec2 v;uniform sampler2D tC,tA;uniform highp sampler2D tD;uniform vec4 uP;uniform vec2 uS;float zz(vec2 u){float d=texture2D(tD,u).x;return uP.x*uP.y/(uP.y-d*(uP.y-uP.x));}vec3 pp(vec2 u,float z){return vec3((u*2.-1.)*uP.zw*z,-z);}';
  const A = new THREE.ShaderMaterial({ uniforms: U, vertexShader: vs, depthTest: false, depthWrite: false, fragmentShader: com + `
  void main(){float z=zz(v);if(z>260.){gl_FragColor=vec4(1.);return;}vec3 p=pp(v,z);vec2 e=1./uS;
   vec3 l=p-pp(v-vec2(e.x,0.),zz(v-vec2(e.x,0.))),r=pp(v+vec2(e.x,0.),zz(v+vec2(e.x,0.)))-p,d=p-pp(v-vec2(0.,e.y),zz(v-vec2(0.,e.y))),t=pp(v+vec2(0.,e.y),zz(v+vec2(0.,e.y)))-p;
   vec3 n=normalize(cross(abs(l.z)<abs(r.z)?l:r,abs(d.z)<abs(t.z)?d:t));
   float R=mix(.55,1.6,smoothstep(8.,90.,z)),s=clamp(R/(uP.w*2.*z),3.*e.y,.09),ph=fract(52.9829189*fract(dot(mod(gl_FragCoord.xy,4.),vec2(.06711056,.00583715))*37.))*6.2832,o=0.;
   for(int i=0;i<16;i++){float k=(float(i)+.5)/16.,a=ph+float(i)*2.39996;vec2 u=v+vec2(cos(a)*uS.y/uS.x,sin(a))*s*sqrt(k);vec3 q=pp(u,zz(u))-p;float L=dot(q,q);o+=max(0.,dot(q,n)-.012-.0016*z)/(L+.02)*max(0.,1.-L/(R*R*1.6));}
   gl_FragColor=vec4(clamp(1.-o*R*.125,.22,1.));}` });
  const blT = mk({ depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); U.tB.value = blT.texture;
  const Bm = new THREE.ShaderMaterial({ uniforms: { tC: U.tC, uS: U.uS }, vertexShader: vs, depthTest: false, depthWrite: false, fragmentShader: 'varying vec2 v;uniform sampler2D tC;uniform vec2 uS;void main(){vec3 s=vec3(0.);for(int i=0;i<4;i++)for(int j=0;j<4;j++){vec3 c=min(texture2D(tC,v+(vec2(float(i),float(j))-1.5)/uS).rgb,vec3(9.));float l=dot(c,vec3(.3,.55,.15));s+=max(vec3(0.),c)*smoothstep(1.5,3.2,l);}gl_FragColor=vec4(s/16.,1.);}' });
  const F = new THREE.ShaderMaterial({ uniforms: U, vertexShader: vs, depthTest: false, depthWrite: false, fragmentShader: com + `
  uniform sampler2D tB;vec3 bl(float m,vec2 px){vec2 o=exp2(m)*px;vec3 c=textureLod(tB,v,m).rgb*.25;c+=(textureLod(tB,v+vec2(o.x,0.),m).rgb+textureLod(tB,v-vec2(o.x,0.),m).rgb+textureLod(tB,v+vec2(0.,o.y),m).rgb+textureLod(tB,v-vec2(0.,o.y),m).rgb)*.125;c+=(textureLod(tB,v+o,m).rgb+textureLod(tB,v-o,m).rgb+textureLod(tB,v+vec2(o.x,-o.y),m).rgb+textureLod(tB,v+vec2(-o.x,o.y),m).rgb)*.0625;return c;}
  void main(){vec4 c=texture2D(tC,v);float z=zz(v),a=0.,w=0.;vec2 e=1./uS;for(int i=0;i<4;i++)for(int j=0;j<4;j++){vec2 u=v+(vec2(float(i),float(j))-1.5)*e;float k=max(.001,1.-abs(zz(u)-z)/(.02*z+.08));a+=texture2D(tA,u).x*k;w+=k;}a/=w;
   vec2 b_=4./uS;vec3 g_=bl(.6,b_)*.34+bl(1.8,b_)*.3+bl(3.,b_)*.22+bl(4.2,b_)*.14;
   gl_FragColor=vec4(g_*.55+max(vec3(0.),c.rgb)*mix(vec3(a),vec3(1.),smoothstep(2.2,5.,dot(c.rgb,vec3(.33)))),1.);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
  }` });
  post = { size(w, h) { main.setSize(w, h); aoT.setSize(w, h); blT.setSize(Math.max(4, w >> 2), Math.max(4, h >> 2)); U.uS.value.set(w, h); }, render() { const t = Math.tan(camera.fov * PI / 360); U.uP.value.set(camera.near, camera.far, t * camera.aspect, t); renderer.setRenderTarget(main); renderer.clear(); renderer.render(scene, camera); quad.material = A; renderer.setRenderTarget(aoT); renderer.render(sc, cam); quad.material = Bm; renderer.setRenderTarget(blT); renderer.render(sc, cam); quad.material = F; renderer.setRenderTarget(null); renderer.render(sc, cam); } };
}
// ------------------------------------------------------------ start
function size() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); if (post) { const b = renderer.getDrawingBufferSize(new THREE.Vector2()); post.size(b.x, b.y); } mirror.size(); camera.aspect = w / h; camera.fov = w < h ? 66 : 48; camera.updateProjectionMatrix(); renderer.fountain.uniforms.uR.value = h * ratio / (2 * Math.tan(camera.fov * PI / 360)); } size(); addEventListener('resize', size);
THREE.DefaultLoadingManager.itemStart('gate'); await new Promise(r => { THREE.DefaultLoadingManager.onLoad = r; THREE.DefaultLoadingManager.itemEnd('gate'); setTimeout(r, 25000); });
for (const l of lods) l.update(camera.position, true);
renderer.shadowMap.needsUpdate = true;
// reflections: the real surroundings seen from the plaza, once
{ const cr = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cc = new THREE.CubeCamera(.5, 1500, cr), pm = new THREE.PMREMGenerator(renderer), tm = renderer.toneMapping; cc.position.copy(P(150, 92, 3)); scene.add(cc); renderer.toneMapping = THREE.NoToneMapping; const hide = [gs, gr, gc]; hide.forEach(o => o.visible = false); scene.environment = pm.fromScene(new THREE.Scene().add(sky.clone()), 0, .1, 10, { size: 128 }).texture; cc.update(renderer, scene); hide.forEach(o => o.visible = true); renderer.toneMapping = tm; scene.environment = pm.fromCubemap(cr.texture).texture; scene.remove(cc); }
go(0, true); const vp = new THREE.Matrix4(), lastP = new V3(1e9, 0, 0), lastQ = new THREE.Quaternion(); let acc = 0, slow = 0, frames = 0;
function frame(now, fdt) {
  const dt = fdt ?? Math.min(.05, (now - last) / 1000); last = now; const md = play ? dt : 0; volU.uT.value += md;
  if (fly) { fly.k = Math.min(1, fly.k + dt / 2.2); const k = fly.k, e = k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; camera.position.lerpVectors(fly.p0, fly.p1, e); camera.position.y += Math.sin(e * PI) * Math.min(18, fly.p0.distanceTo(fly.p1) * .12); orbit.target.lerpVectors(fly.t0, fly.t1, e); camera.lookAt(orbit.target); if (k >= 1) fly = null; }
  else if (mode === 'walk') stepWalk(dt); else { orbit.update(); camera.position.y = Math.max(camera.position.y, orbit.target.y < -4.3 ? -9.35 : -2.4); }
  camera.updateMatrixWorld(); vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frus.setFromProjectionMatrix(vp); if (mirror.rt) { mirror.active(); mirror.place(); frus2.setFromProjectionMatrix(mirror.m.value); }
  if (lastP.distanceToSquared(camera.position) > .04 || Math.abs(lastQ.dot(camera.quaternion)) < .99998) { for (const l of lods) l.update(camera.position); lastP.copy(camera.position); lastQ.copy(camera.quaternion); }
  if (mkInside.length) { const near = camera.position.distanceToSquared(mkMid) < 80 ** 2; for (const o of mkInside) o.visible = near; }
  if (khInside.length) { const near = camera.position.distanceToSquared(khMid) < 105 ** 2; for (const o of khInside) o.visible = near && !below(); }
  if (arInside.length) { const p = camera.position, near = below() && p.distanceToSquared(arMid) < 80 ** 2; for (const o of arInside) o.visible = near; } volK.pick();
  stepEsc(md); stepPeople(md, camera.position); stepCars(md, camera.position); stepTrains(md); mirror.render(); if (post) post.render(); else renderer.render(scene, camera);
  frames++; if (fdt === undefined && frames > 40) { slow = slow * .95 + (now - acc) * .05; if (slow > 38 && ratio > .9 && frames % 60 === 0) { ratio = Math.max(.9, ratio * .85); renderer.setPixelRatio(ratio); size(); } } acc = now;
}
$('#bar i').style.width = '100%'; $('#pct').textContent = '100%'; frame(performance.now(), .016); document.body.dataset.ready = 1; document.body.dataset.mode = 'air'; { const h = location.hash.slice(1); if (PANO.some(z => z[1].some(q => q[0] === h))) setTimeout(() => open360(h), 0); }
if (TEST) window.T = { market: loadMarket, khan: loadKhan, arcade: () => loadArcade(), AR0, KN0, U_, MF, people, trains, go, enter, camera, orbit, P, wk, renderer, run: (n = 1, dt = .033) => { for (let i = 0; i < n; i++) frame(performance.now(), dt); return renderer.info.render; }, set: (a, b) => { setMode('air'); fly = null; camera.position.copy(P(...a)); orbit.target.copy(P(...b)); orbit.update(); } };
else { renderer.setAnimationLoop(t => frame(t)); if (!phone) setTimeout(() => loadMarket().then(loadKhan).then(loadArcade), 1500); }

// ------------------------------------------------------------ حالة الوحدات: بتوصل من بوابة البستاني (postMessage) وبتتلوّن على مناسيب الأدوار
{
  const U = { g: new THREE.Group(), list: [], st: null, fl: 'G0', on: true, ready: false };
  scene.add(U.g); U.g.visible = false;
  const COL = { A: 0x19a34f, R: 0xf2b20c, S: 0xd0192a, X: 0x8a8f96 }, LBL = { A: 'متاحة', R: 'محجوزة', S: 'مباعة', X: 'مش معروضة' };
  const FL = [['R02', 'الثاني'], ['R01', 'الأول'], ['G0', 'الأرضي'], ['G1', 'G1'], ['G2', 'G2']];
  const mats = {}, mat = (k, e) => mats[k + e] || (mats[k + e] = e
    ? new THREE.LineBasicMaterial({ color: COL[k], transparent: true, opacity: .95, depthTest: false, fog: false })
    : new THREE.MeshBasicMaterial({ color: COL[k], transparent: true, opacity: k === 'X' ? .16 : .42, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  const fmt = n => (n == null || n === '' || isNaN(+n)) ? '' : Math.round(+n).toLocaleString('en-US');
  const box = $('#ust'), chipsU = $('#ustF'), card = $('#ucard');
  function kOf(c) { const s = U.st && U.st[c]; return s ? (s.s === 'A' || s.s === 'R' ? s.s : 'S') : 'X'; }
  function paint() {
    if (!U.ready) return;
    U.list.forEach(m => { const u = m.userData, k = kOf(u.c); m.material = mat(k, 0); m.children[0].material = mat(k, 1); m.visible = u.k === U.fl; });
    U.g.visible = U.on && !!U.st;
    const n = {}; U.list.forEach(m => { const u = m.userData; (n[u.k] = n[u.k] || { t: 0, a: 0 }).t++; if (kOf(u.c) === 'A') n[u.k].a++; });
    chipsU.innerHTML = FL.filter(f => n[f[0]]).map(f => `<button data-f="${f[0]}" aria-pressed="${f[0] === U.fl}">${f[1]}<small>${n[f[0]].a} متاحة</small></button>`).join('');
    $('#ustT').setAttribute('aria-pressed', U.on); $('#ustT').textContent = U.on ? 'إخفاء' : 'إظهار';
  }
  fetch('units.json').then(r => r.json()).then(J => {
    J.u.forEach(u => {
      const sh = new THREE.Shape(u.p.map(q => new THREE.Vector2(q[0], -q[1]))), g = new THREE.ExtrudeGeometry(sh, { depth: 3.2, bevelEnabled: false });
      g.rotateX(-PI / 2); g.translate(0, u.y + .06, 0);
      const m = new THREE.Mesh(g, mat('X', 0)), e = new THREE.LineSegments(new THREE.EdgesGeometry(g, 35), mat('X', 1));
      m.renderOrder = 30; e.renderOrder = 31; m.frustumCulled = e.frustumCulled = false; m.userData = u; m.add(e); U.g.add(m); U.list.push(m);
    });
    U.ready = true; paint(); if (parent !== window) parent.postMessage({ type: 'ladera-ready' }, '*');
  }).catch(e => console.warn('units', e.message));
  addEventListener('message', e => {
    if (e.source !== parent || !e.data || e.data.type !== 'ladera-status') return;
    U.st = e.data.units || {}; box.hidden = false; paint();
  });
  chipsU.onclick = e => { const b = e.target.closest('button'); if (!b) return; U.fl = b.dataset.f; U.on = true; card.hidden = true; paint(); };
  $('#ustT').onclick = () => { U.on = !U.on; card.hidden = true; paint(); };
  // لمسة على وحدة (من غير سحب) بتفتح كارت بياناتها
  const rc = new THREE.Raycaster(), pm = new THREE.Vector2(); let dn = null;
  canvas.addEventListener('pointerdown', e => { dn = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', e => {
    if (!dn || Math.hypot(e.clientX - dn.x, e.clientY - dn.y) > 6 || !U.g.visible) { dn = null; return; } dn = null;
    const b = canvas.getBoundingClientRect(); pm.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); rc.setFromCamera(pm, camera);
    const h = rc.intersectObjects(U.list.filter(m => m.visible), false)[0]; if (!h) { card.hidden = true; return; }
    const u = h.object.userData, s = (U.st && U.st[u.c]) || {}, k = kOf(u.c), fl = (FL.find(f => f[0] === u.k) || [0, u.k])[1];
    card.innerHTML = `<button class="x" aria-label="قفل">×</button><b>${u.c}</b><span class="st" style="--c:#${COL[k].toString(16).padStart(6, '0')}">${s.l || LBL[k]}</span><p>الدور: ${fl}${s.a ? ' · ' + fmt(s.a) + ' م²' : ''}</p>${s.p ? `<p class="pr">${fmt(s.p)} جنيه</p>` : ''}${k !== 'X' ? '<button class="go">تفاصيل الوحدة وحاسبة السداد</button>' : ''}`;
    card.hidden = false;
    card.querySelector('.x').onclick = () => { card.hidden = true; };
    const go = card.querySelector('.go'); if (go) go.onclick = () => parent.postMessage({ type: 'ladera-open', code: u.c }, '*');
  });
}
