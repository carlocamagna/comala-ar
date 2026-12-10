// COMALA in realtà aumentata — plastico 1:1000 (1 m = 1 mm). Unità della scena: mm, Y verso l'alto.
// Coordinate del modello (x, y) -> three (x, quota, -y). Dati preparati da prepara_ar.py e nuvole_ar.py.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = s => document.querySelector(s);
const st = { materia: 'modellazione', modo: null, alberi: true, traffico: true, aerea: true, virtuale: false };
let S, B, Q;                                   // scena.json, quota base, quota strade
const mondo = new THREE.Group();
const parti = {};                               // gruppi per materia
let plastico, occlusore, matBianco, renderer, scene, camera, controls;
const orologio = new THREE.Clock();
const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;

// ------------------------------------------------------------------ caricamento
async function carica() {
  $('#carica').textContent = 'Carico il modello…';
  S = await (await fetch('dati/scena.json')).json();
  B = S.base; Q = S.quota_strade;
  const gl = new GLTFLoader();
  const [ctx, cas] = await Promise.all(['dati/contesto.glb', 'dati/caserma.glb'].map(u => gl.loadAsync(u)));
  costruisci(ctx.scene, cas.scene);
  $('#carica').textContent = '';
}

function costruisci(ctx, cas) {
  // plastico: in AR maschera invisibile (nasconde ciò che sta dietro alle masse stampate), in anteprima bianco
  occlusore = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  matBianco = new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: .95, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  plastico = new THREE.Group();
  const ms = []; ctx.traverse(o => { if (o.isMesh) ms.push(o); });
  for (const o of ms) {
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry; g.computeVertexNormals();
    const m = new THREE.Mesh(g, occlusore); m.renderOrder = -1; o.updateWorldMatrix(true, false); m.applyMatrix4(o.matrixWorld); plastico.add(m);
  }
  mondo.add(plastico);

  const sole = new THREE.DirectionalLight(0xffffff, 2.2);
  sole.position.set(S.W * .2, 600, S.H * .1); sole.target.position.set(S.W / 2, 0, -S.H / 2);
  mondo.add(sole, sole.target, new THREE.HemisphereLight(0xdfeeff, 0x6b6250, 1.3));

  parti.modellazione = new THREE.Group();
  parti.modellazione.add(creaAlberi(), creaTraffico(), creaCaserma(cas));
  parti.geomatica = new THREE.Group();
  parti.informatica = new THREE.Group();
  mondo.add(parti.modellazione, parti.geomatica, parti.informatica);
  impostaMateria(st.materia);
}

// ------------------------------------------------------------------ alberi
function creaAlberi() {
  const n = S.alberi.length;
  const chioma = new THREE.IcosahedronGeometry(1, 1);
  const tronco = new THREE.CylinderGeometry(.18, .25, 1, 6); tronco.translate(0, .5, 0);
  const ic = new THREE.InstancedMesh(chioma, new THREE.MeshStandardMaterial({ flatShading: true, roughness: .9 }), n);
  const it = new THREE.InstancedMesh(tronco, new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 1 }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  S.alberi.forEach(([x, y, h, d], i) => {
    const hh = Math.max(4, h), r = Math.max(1.6, d / 2);
    m.compose(new THREE.Vector3(x, B + hh * .62, -y), q, new THREE.Vector3(r, hh * .4, r)); ic.setMatrixAt(i, m);
    c.setHSL(.24 + Math.random() * .07, .42, .30 + Math.random() * .1); ic.setColorAt(i, c);
    m.compose(new THREE.Vector3(x, B, -y), q, new THREE.Vector3(r * .5, hh * .5, r * .5)); it.setMatrixAt(i, m);
  });
  const g = new THREE.Group(); g.name = 'alberi'; g.add(ic, it); return g;
}

// ------------------------------------------------------------------ traffico
const veicoli = [];
function scatola(l, h, w, y0 = 0) { const b = new THREE.BoxGeometry(l, h, w); b.translate(0, y0 + h / 2, 0); return b; }
function creaTraffico() {
  const g = new THREE.Group(); g.name = 'traffico';
  const N = S.rete.nodi, uscite = N.map(() => []);
  for (const [a, b, s, k] of S.rete.archi) {
    if (s >= 0) uscite[a].push({ a, b, doppio: s === 0, k });
    if (s <= 0) uscite[b].push({ a: b, b: a, doppio: s === 0, k });
  }
  const archi = uscite.flat();
  const E = 1.5;                                                       // auto un po' più grandi del vero, per leggerle
  const auto = mergeGeometries([scatola(4.4 * E, 1.1 * E, 1.8 * E), scatola(2.3 * E, .7 * E, 1.6 * E, 1.1 * E)]);
  const nAuto = Math.min(80, archi.length);
  const mi = new THREE.InstancedMesh(auto, new THREE.MeshStandardMaterial({ roughness: .5, metalness: .2 }), nAuto);
  const tinte = [0xd9d9d9, 0x2b2b2b, 0x9aa3ad, 0xb22222, 0x1f4e8c, 0xf0f0f0, 0x5a5f66];
  const c = new THREE.Color();
  for (let i = 0; i < nAuto; i++) {
    mi.setColorAt(i, c.set(tinte[i % tinte.length]));
    const e = archi[(Math.random() * archi.length) | 0];
    veicoli.push({ tipo: 'auto', mesh: mi, i, e, t: Math.random() * lung(e), v: 7 + Math.random() * 5, uscite });
  }
  g.add(mi);
  // bus e tram GTT sulle loro linee, avanti e indietro
  const bus = scatola(12 * 1.3, 3 * 1.3, 2.55 * 1.3), tram = scatola(28 * 1.1, 3.2 * 1.1, 2.4 * 1.1);
  const linee = S.linee;
  const mb = new THREE.InstancedMesh(bus, new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: .4 }), linee.length);
  const mt = new THREE.InstancedMesh(tram, new THREE.MeshStandardMaterial({ color: 0xe8762c, roughness: .4 }), linee.length);
  mb.count = mt.count = 0;
  linee.forEach(l => {
    const cum = [0]; for (let j = 1; j < l.punti.length; j++) cum.push(cum[j - 1] + Math.hypot(l.punti[j][0] - l.punti[j - 1][0], l.punti[j][1] - l.punti[j - 1][1]));
    const mesh = l.tipo === 'tram' ? mt : mb;
    veicoli.push({ tipo: 'linea', mesh, i: mesh.count++, l, cum, t: Math.random() * cum.at(-1), dir: 1, v: l.tipo === 'tram' ? 6 : 7 });
  });
  g.add(mb, mt);
  return g;
}
const lung = e => Math.hypot(S.rete.nodi[e.b][0] - S.rete.nodi[e.a][0], S.rete.nodi[e.b][1] - S.rete.nodi[e.a][1]);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _y = new THREE.Vector3(0, 1, 0);
function posa(v, x, y, dx, dy, off) {
  const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
  _p.set(x + dy * off, Q, -(y - dx * off));
  _q.setFromAxisAngle(_y, Math.atan2(dy, dx));
  v.mesh.setMatrixAt(v.i, _m.compose(_p, _q, _s));
}
function muoviTraffico(dt) {
  const N = S.rete.nodi;
  for (const v of veicoli) {
    if (v.tipo === 'auto') {
      v.t += v.v * dt;
      let L = lung(v.e);
      while (v.t > L) {
        v.t -= L;
        const us = v.uscite[v.e.b].filter(e => e.b !== v.e.a);
        const scelte = us.length ? us : v.uscite[v.e.b];
        if (!scelte.length) { v.t = 0; break; }
        v.e = scelte[(Math.random() * scelte.length) | 0]; L = lung(v.e);
      }
      const A = N[v.e.a], Bn = N[v.e.b], dx = Bn[0] - A[0], dy = Bn[1] - A[1], f = v.t / (L || 1);
      posa(v, A[0] + dx * f, A[1] + dy * f, dx, dy, v.e.doppio ? 1.8 * v.e.k : 0);
    } else {
      const tot = v.cum.at(-1);
      v.t += v.v * dt * v.dir;
      if (v.t > tot) { v.t = tot; v.dir = -1; } else if (v.t < 0) { v.t = 0; v.dir = 1; }
      let j = 1; while (j < v.cum.length - 1 && v.cum[j] < v.t) j++;
      const P = v.l.punti, a = P[j - 1], b = P[j], f = (v.t - v.cum[j - 1]) / ((v.cum[j] - v.cum[j - 1]) || 1);
      const dx = (b[0] - a[0]) * v.dir, dy = (b[1] - a[1]) * v.dir;
      posa(v, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, dx, dy, v.l.tipo === 'tram' ? .9 : 2.2);
    }
  }
  for (const v of veicoli) v.mesh.instanceMatrix.needsUpdate = true;
}

// ------------------------------------------------------------------ sollevamento (materiali veri, fascio di luce tenue)
const holoU = { a: { value: 0 } };
const matBordi = new THREE.LineBasicMaterial({ color: 0x2b2722, transparent: true, opacity: 0, depthWrite: false });
const matFascio = new THREE.ShaderMaterial({
  uniforms: holoU, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: `varying float vH; void main(){ vH = position.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform float a; varying float vH; void main(){ gl_FragColor = vec4(vec3(1., .97, .9), (1. - vH) * .16 * a); }`
});

// oggetti che si sollevano dal plastico: caserma (Modellazione) e nuvola di facciata (Geomatica)
// radice = { pivot (ruota, si alza, si ingrandisce), fascio (fermo sull'impronta, alto quanto il sollevamento) }
const sollevabili = [];
function sollevabile(nome, contenuto, centro, opz) {
  const radice = new THREE.Group(), pivot = new THREE.Group();
  pivot.position.set(centro[0], 0, -centro[1]);
  contenuto.position.set(-centro[0], 0, centro[1]); pivot.add(contenuto);
  const fascio = new THREE.Mesh(opz.forma, matFascio); fascio.visible = false;
  radice.add(pivot, fascio);
  const o = { nome, radice, pivot, contenuto, fascio, k: 0, su: false, rot: 0, zoom: 1, ...opz };
  sollevabili.push(o); return o;
}
function fascioDaImpronta(anelli) {          // prisma alto 1 sull'impronta (coordinate del modello)
  const forme = anelli.map(r => new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(forme, { depth: 1, bevelEnabled: false }); g.rotateX(-Math.PI / 2); return g;
}
function fascioScatola(x0, x1, z0, z1) { const g = new THREE.BoxGeometry(x1 - x0, 1, z1 - z0); g.translate((x0 + x1) / 2, .5, (z0 + z1) / 2); return g; }
let cas, nuvF;
const strati = [];
function creaCaserma(gltf) {
  const tinte = { 'muri esterni': 0xe6d5b3, 'lesene': 0xd8c39c, 'muri interni': 0xf1eee8, 'finestre': 0x46667e,
                  'porte': 0x7b5534, 'solai': 0xc8c4bc, 'coppi': 0xb4532e };
  const g = new THREE.Group();
  const meshes = [];
  gltf.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const [i, strato, mat] = (o.name || o.parent.name).replace(/_/g, ' ').split('|');
    let geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry; geo.computeVertexNormals();
    const arch = new THREE.MeshStandardMaterial({ color: tinte[mat] ?? 0xdddddd, roughness: .85, flatShading: true });
    const m = new THREE.Mesh(geo, arch); m.userData = { arch, strato, i: +i };
    const bordi = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 35), matBordi); bordi.visible = false; m.add(bordi);
    m.userData.bordi = bordi;
    (strati[+i] ??= new THREE.Group()).add(m);
  }
  strati.forEach(s => s && g.add(s));
  cas = sollevabile('caserma', g, S.caserma.centro, { forma: fascioDaImpronta(S.caserma.impronta), alza: 55, scala: 1.15 });
  return cas.radice;
}
function bordiVisibili(on) { strati.forEach(s => s && s.children.forEach(m => m.userData.bordi.visible = on)); }

// ------------------------------------------------------------------ nuvole di punti (Geomatica)
let nuvoleCaricate = null;
async function caricaNuvole() {
  if (nuvoleCaricate) return nuvoleCaricate;
  nuvoleCaricate = (async () => {
    const info = $('#stato span');
    const leggi = async (f, n) => {
      info.textContent = 'Scarico la nuvola di punti…';
      const buf = await (await fetch('dati/' + f)).arrayBuffer();
      const q = new Uint16Array(buf, 0, n * 3), col = new Uint8Array(buf, n * 6, n * 3), p = S.nuvole.passo;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { pos[3 * i] = q[3 * i] * p; pos[3 * i + 1] = q[3 * i + 2] * p; pos[3 * i + 2] = -q[3 * i + 1] * p; }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
      g.computeBoundingBox(); return g;
    };
    const ga = await leggi(S.nuvole.aerea.file, S.nuvole.aerea.n);
    const aerea = new THREE.Points(ga, scansione(new THREE.PointsMaterial({ size: 1, vertexColors: true })));
    aerea.name = 'aerea'; aerea.userData.dim = 1.0;
    const gf = await leggi(S.nuvole.facciata.file, S.nuvole.facciata.n);
    {   // via i punti del marciapiede sotto lo spiccato del muro (base del plastico = 2 mm)
      const P = gf.attributes.position.array, C = gf.attributes.color.array, tieni = [];
      for (let i = 0; i < P.length / 3; i++) if (P[3 * i + 1] > S.base + .4) tieni.push(i);
      const P2 = new Float32Array(tieni.length * 3), C2 = new Uint8Array(tieni.length * 3);
      tieni.forEach((j, i) => { for (let a = 0; a < 3; a++) { P2[3 * i + a] = P[3 * j + a]; C2[3 * i + a] = C[3 * j + a]; } });
      gf.setAttribute('position', new THREE.BufferAttribute(P2, 3)); gf.setAttribute('color', new THREE.BufferAttribute(C2, 3, true));
      gf.computeBoundingBox();
    }
    const fac = new THREE.Points(gf, scansione(new THREE.PointsMaterial({ size: .35, vertexColors: true })));
    fac.userData.dim = .35;
    // la nuvola della facciata non resta sul plastico: si vede solo quando si solleva la caserma,
    // con la nuvola alle sue coordinate vere, cioè appoggiata sulla facciata dell'area 2
    const casG = cas.contenuto.clone(true);
    const matNeutro = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: .9, flatShading: true,
      polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3 });
    casG.traverse(o => { if (o.isLineSegments) o.visible = false; else if (o.isMesh) o.material = matNeutro; });
    casG.position.set(0, 0, 0); casG.children.forEach(s => s.position.y = 0);
    const gruppo = new THREE.Group(); gruppo.add(casG, fac);
    nuvF = sollevabile('facciata', gruppo, S.caserma.centro, { forma: fascioDaImpronta(S.caserma.impronta), alza: 55, scala: 1.4 });
    nuvF.punti = fac; gruppo.visible = false;
    // bersaglio invisibile per il tocco: tutta l'impronta della caserma
    const [x0, y0, x1, y1] = S.caserma.bounds;
    const bersaglio = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 16, y1 - y0), new THREE.MeshBasicMaterial({ visible: false }));
    bersaglio.position.set((x0 + x1) / 2, 8, -(y0 + y1) / 2); bersaglio.userData.tocca = nuvF;
    parti.geomatica.add(aerea, nuvF.radice, bersaglio);
    dimPunti(); suggerisci();
    if (st.materia === 'geomatica') entrata.t = 0;          // la scansione parte quando la nuvola c'e'
  })();
  return nuvoleCaricate;
}
function dimPunti() {          // in AR le unità sono larghezze del marker: la dimensione dei punti va riscalata
  const k = st.modo === 'ar' ? 1 / S.marker[0].lato : 1;
  parti.geomatica.traverse(o => { if (o.isPoints) o.material.size = o.userData.dim * k * (o.parent?.parent === mondo ? 1 : 1); });
}

// ------------------------------------------------------------------ entrata animata di ogni materia
// Modellazione: tutto cresce dal plastico. Geomatica: la nuvola compare con una passata da scanner.
// Informatica: il pannello entra in dissolvenza.
const entrata = { m: null, t: 1, durata: { modellazione: 1.6, geomatica: 2.6, informatica: .6 } };
const scanU = { lim: { value: 1e6 } };
function scansione(mat) {                // i punti oltre la linea di scansione non si disegnano
  mat.onBeforeCompile = sh => {
    sh.uniforms.uLim = scanU.lim;
    sh.vertexShader = 'varying float vSx;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSx = position.x;');
    sh.fragmentShader = 'uniform float uLim; varying float vSx;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\nif (vSx > uLim) discard;\nfloat bordo = smoothstep(6., 0., uLim - vSx);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = pow(diffuseColor.rgb, vec3(2.2));\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), bordo * .8);');
  };
  return mat;
}
function applicaEntrata() {
  const e = ease(entrata.t), m = entrata.m;
  parti.modellazione.scale.y = m === 'modellazione' ? Math.max(.001, e) : 1;
  scanU.lim.value = m === 'geomatica' ? -10 + e * (S.W + 20) : 1e6;
  $('#info').style.opacity = m === 'informatica' ? e : 1;
  $('#info').style.transform = m === 'informatica' ? `translate(-50%, ${-50 + (1 - e) * 12}%)` : '';
}

// ------------------------------------------------------------------ materie e opzioni
function impostaMateria(m) {
  st.materia = m;
  document.querySelectorAll('[data-materia]').forEach(b => b.classList.toggle('attiva', b.dataset.materia === m));
  for (const k in parti) parti[k].visible = k === m;
  entrata.m = m; entrata.t = 0; applicaEntrata();
  sollevabili.forEach(o => { if (o.su) abbassa(o); });
  $('#info').hidden = m !== 'informatica';
  $('#info').innerHTML = `<h3>Informatica · Lab 3</h3><p>Qui arriverà l'applicazione che svilupperemo nel Lab 3. Per ora puoi passare a Geomatica o Modellazione.</p>`;
  const op = $('#opzioni'); op.innerHTML = '';
  const chip = (t, k, fn) => { if (op.querySelector(`[data-k=${k}]`)) return; const b = document.createElement('button'); b.textContent = t; b.dataset.k = k; b.classList.toggle('on', st[k]);
    b.onclick = () => { st[k] = !st[k]; b.classList.toggle('on', st[k]); fn(st[k]); }; op.append(b); };
  if (m === 'modellazione') {
    chip('Alberi', 'alberi', v => parti.modellazione.getObjectByName('alberi').visible = v);
    chip('Traffico', 'traffico', v => parti.modellazione.getObjectByName('traffico').visible = v);
    chipAzione();
  }
  if (m === 'geomatica') {
    caricaNuvole().then(() => { if (st.materia !== 'geomatica') return; chip('Nuvola aerea', 'aerea', v => parti.geomatica.getObjectByName('aerea').visible = v); chipAzione(); });
  }
  if (st.modo === 'ar') chipPlastico();
  suggerisci();
}
// prova senza stampa: in AR il plastico si può mostrare bianco invece che come maschera invisibile
function plasticoVirtuale(v) {
  plastico.traverse(o => { if (o.isMesh) { o.material = v ? matBianco : occlusore; o.renderOrder = v ? 0 : -1; } });
}
function chipPlastico() {
  const op = $('#opzioni'); if (op.querySelector('[data-k=virtuale]')) return;
  const b = document.createElement('button'); b.textContent = 'Plastico virtuale'; b.dataset.k = 'virtuale';
  b.classList.toggle('on', st.virtuale);
  b.onclick = () => { st.virtuale = !st.virtuale; b.classList.toggle('on', st.virtuale); plasticoVirtuale(st.virtuale); };
  op.prepend(b);
}
function suggerisci() {
  if (!st.modo) return;
  const t = { modellazione: 'Tocca la caserma per sollevarla', geomatica: 'Tocca la caserma: si solleva con la nuvola della facciata dell’area 2', informatica: '' }[st.materia];
  if (agganciato || st.modo === 'anteprima') $('#stato span').textContent = t || 'Informatica: in arrivo';
}

// ------------------------------------------------------------------ sollevamento, rotazione, esploso
function solleva(o) { sollevabili.forEach(x => x !== o && x.su && abbassa(x)); o.su = true; o.fascio.visible = true;
  $('#ruota').value = 0; $('#zoom').value = 1; o.rot = 0; o.zoom = 1;
  if (o === cas) bordiVisibili(true); $('#pannello').hidden = false; $('#riga-esploso').hidden = o !== cas; aggiornaAzione(); }
function abbassa(o) { o.su = false; $('#pannello').hidden = true; $('#esploso').value = 0; aggiornaAzione(); }
$('#ruota').oninput = e => { const o = attivo(); if (o) o.rot = +e.target.value * Math.PI / 180; };
$('#zoom').oninput = e => { const o = attivo(); if (o) o.zoom = +e.target.value; };
// pulsante «Solleva …» tra le opzioni, così non serve centrare il tocco sull'oggetto
function aggiornaAzione() {
  const b = $('#opzioni [data-k=azione]'); if (!b) return;
  const o = st.materia === 'modellazione' ? cas : nuvF;
  b.textContent = (o?.su ? 'Rimetti ' : 'Solleva ') + (st.materia === 'modellazione' ? 'la caserma' : 'la caserma con la nuvola della facciata');
}
function chipAzione() {
  const op = $('#opzioni'); if (op.querySelector('[data-k=azione]')) return;
  const b = document.createElement('button'); b.dataset.k = 'azione'; b.className = 'azione';
  b.onclick = () => { const o = st.materia === 'modellazione' ? cas : nuvF; if (!o) return; o.su ? abbassa(o) : solleva(o); };
  op.append(b); aggiornaAzione();
}
$('#giu').onclick = () => sollevabili.forEach(o => o.su && abbassa(o));
function animaSollevabili(dt) {
  const esp = +$('#esploso').value;
  for (const o of sollevabili) {
    o.k = THREE.MathUtils.clamp(o.k + (o.su ? dt : -dt) / 1.1, 0, 1);
    const e = ease(o.k);
    o.pivot.position.y = e * o.alza;
    const sc = 1 + e * (o.scala * o.zoom - 1);
    o.pivot.scale.setScalar(sc);
    o.pivot.rotation.y = o.rot * e;
    o.fascio.scale.set(1, Math.max(.001, e * o.alza), 1);
    o.fascio.visible = o.k > 0;
    if (o.su || o.k > 0) holoU.a.value = e;
    if (o === cas) {
      matBordi.opacity = .35 * e;
      strati.forEach((s, i) => s && (s.position.y = (o.su ? esp : 0) * i * 10 * e));
      if (o.k === 0 && !o.su) bordiVisibili(false);
    }
    if (o === nuvF) { o.contenuto.visible = o.k > 0; o.punti.material.size = o.punti.userData.dim * (1 + e * .4) * (st.modo === 'ar' ? 1 / S.marker[0].lato : 1); }
    if (o.k === 0 && !o.su) { o.rot = 0; o.zoom = 1; }
  }
}

// ------------------------------------------------------------------ tocchi
const ray = new THREE.Raycaster(); ray.params.Points.threshold = .5;
const dita = new Map(); let partenza = null, pizzico = null;
function suTocco(x, y) {
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
  if (st.materia === 'modellazione' && cas) {
    if (ray.intersectObject(cas.pivot, true).some(h => h.object.isMesh && h.object.visible)) { if (!cas.su) solleva(cas); return true; }
  }
  if (st.materia === 'geomatica' && nuvF) {
    const h = ray.intersectObjects(parti.geomatica.children.filter(o => o.userData.tocca), false);
    if (h.length) { if (!nuvF.su) solleva(nuvF); return true; }
  }
  return false;
}
function attivo() { return sollevabili.find(o => o.su); }
function eventi(el) {
  el.addEventListener('pointerdown', e => {
    dita.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dita.size === 1) partenza = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (attivo() && controls) controls.enabled = false;
  });
  el.addEventListener('pointermove', e => {
    if (!dita.has(e.pointerId)) return;
    const prec = dita.get(e.pointerId); dita.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const o = attivo(); if (!o) return;
    if (dita.size !== 1) return;                       // niente pizzico: la dimensione si cambia col cursore
    const dx = e.clientX - prec.x, dy = e.clientY - prec.y;
    if (Math.abs(dx) > Math.abs(dy)) {
      o.rot = THREE.MathUtils.clamp(o.rot + dx * .01, -Math.PI, Math.PI);
      $('#ruota').value = Math.round(o.rot * 180 / Math.PI);
    }
  });
  const fine = e => {
    dita.delete(e.pointerId);
    if (partenza && dita.size === 0 && Math.hypot(e.clientX - partenza.x, e.clientY - partenza.y) < 10 && performance.now() - partenza.t < 450) suTocco(e.clientX, e.clientY);
    if (dita.size < 2) pizzico = null;
    if (dita.size === 0 && controls) controls.enabled = true;
  };
  el.addEventListener('pointerup', fine); el.addEventListener('pointercancel', fine);
  el.addEventListener('wheel', e => { const o = attivo(); if (o) { o.zoom = THREE.MathUtils.clamp(o.zoom * (e.deltaY < 0 ? 1.08 : .92), .5, 2.5); $('#zoom').value = o.zoom; e.preventDefault(); } }, { passive: false });
}

function passo() {
  const dt = Math.min(orologio.getDelta(), .1);
  if (S) { muoviTraffico(dt); animaSollevabili(dt); if (entrata.t < 1) { entrata.t = Math.min(1, entrata.t + dt / entrata.durata[entrata.m]); applicaEntrata(); } }
}

// ------------------------------------------------------------------ realtà aumentata (MindAR, marker intorno al plastico)
// Il plastico è fermo sul tavolo: la sua posizione si stima in un riferimento fisso (dato dal giroscopio del telefono)
// e si filtra. Così quando il telefono ruota il modello resta fermo subito, il tremolio dei marker si smorza e, se i
// marker escono dall'inquadratura, il modello resta al suo posto per qualche secondo.
const giro = { q: null, no: false, eG: 0, eC: 0, qG: null, qC: null };
const qX = new THREE.Quaternion(-Math.sqrt(.5), 0, 0, Math.sqrt(.5)), eulG = new THREE.Euler(), assZ = new THREE.Vector3(0, 0, 1);
function orientamento(e) {
  if (e.alpha == null) return;
  const r = THREE.MathUtils.DEG2RAD, ang = (screen.orientation?.angle ?? window.orientation ?? 0) * r;
  eulG.set(e.beta * r, e.alpha * r, -e.gamma * r, 'YXZ');
  giro.q = new THREE.Quaternion().setFromEuler(eulG).multiply(qX).multiply(new THREE.Quaternion().setFromAxisAngle(assZ, -ang));
}
function permessoMovimento() {          // va chiamata dentro il tocco su «Avvia»: Safari chiede «Consenti»
  const DOE = window.DeviceOrientationEvent;
  if (DOE && typeof DOE.requestPermission === 'function')
    return DOE.requestPermission().then(r => { if (r === 'granted') addEventListener('deviceorientation', orientamento); }).catch(() => {});
  addEventListener('deviceorientation', orientamento); return Promise.resolve();
}
let agganciato = false;
async function avviaAR() {
  st.modo = 'ar';
  if (location.hash.includes('prova')) { st.virtuale = true; plasticoVirtuale(true); }
  chipPlastico();
  $('#intro').hidden = true; $('#hud').hidden = false;
  const { MindARThree } = await import('mindar-image-three');
  const mind = new MindARThree({ container: $('#ar'), imageTargetSrc: 'marker/targets.mind', maxTrack: 2,
    uiLoading: 'no', uiScanning: 'no', uiError: 'no', filterMinCF: .001, filterBeta: 1, missTolerance: 10, warmupTolerance: 4 });
  ({ renderer, scene, camera } = mind);
  scene.add(mondo); mondo.matrixAutoUpdate = false; mondo.visible = false;
  // da coordinate del plastico (mm) a coordinate del marker (larghezza del marker = 1, immagine nel piano XY)
  const off = S.marker.map(m => new THREE.Matrix4().makeScale(1 / m.lato, 1 / m.lato, 1 / m.lato)
    .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).multiply(new THREE.Matrix4().makeTranslation(-m.x, 0, m.y)));
  const anc = S.marker.map((m, i) => mind.addAnchor(i));
  dimPunti();
  await mind.start();
  eventi(renderer.domElement); eventi(document.querySelector('#ar'));

  const Rwc = new THREE.Matrix4(), Rcw = new THREE.Matrix4(), M = new THREE.Matrix4(), stima = new THREE.Matrix4();
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), K = new THREE.Vector3();          // stima filtrata
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), k = new THREE.Vector3();
  const pm = new THREE.Vector3(), qm = new THREE.Quaternion(), km = new THREE.Vector3();
  let haStima = false, perso = 0, tPerso = 0; const a1 = new THREE.Quaternion();
  renderer.setAnimationLoop(() => {
    const conGiro = !!giro.q && !giro.no;
    if (conGiro) { Rwc.makeRotationFromQuaternion(giro.q); Rcw.copy(Rwc).invert(); } else { Rwc.identity(); Rcw.identity(); }
    // misura: media dei marker visibili, nel riferimento fisso
    let n = 0;
    anc.forEach((a, i) => {
      if (!a.group.visible) return;
      M.multiplyMatrices(Rwc, a.group.matrix).multiply(off[i]).decompose(p, q, k);
      if (n === 0) { pm.copy(p); qm.copy(q); km.copy(k); }
      else { pm.lerp(p, 1 / (n + 1)); qm.slerp(q, 1 / (n + 1)); km.lerp(k, 1 / (n + 1)); }
      n++;
    });
    if (n && giro.q && !giro.no) {     // autocontrollo: col giroscopio giusto la misura nel riferimento fisso cambia meno
      const i = anc.findIndex(a => a.group.visible); a1.setFromRotationMatrix(anc[i].group.matrix);
      if (giro.qG) { giro.eG += qm.angleTo(giro.qG); giro.eC += a1.angleTo(giro.qC); }
      giro.qG = (giro.qG || new THREE.Quaternion()).copy(qm); giro.qC = (giro.qC || new THREE.Quaternion()).copy(a1);
      if (giro.eC > .8) { if (giro.eG > .6 * giro.eC) { giro.no = true; haStima = false; console.warn('giroscopio escluso'); } giro.eG = giro.eC = 0; }
    } else if (giro.qG) giro.qG = null;
    if (n) {
      const mm = pm.distanceTo(P) / Math.max(K.x, 1e-6), ang = Q.angleTo(qm);   // scarto in mm del plastico e in radianti
      if (!haStima || mm > 120 || ang > .5) { P.copy(pm); Q.copy(qm); K.copy(km); haStima = true; }
      else {
        // fermo: correzione lenta (niente tremolio); se lo scarto cresce, si recupera più in fretta
        const a = conGiro ? THREE.MathUtils.clamp(.025 + mm / 400 + ang * .4, .025, .5) : THREE.MathUtils.clamp(.12 + mm / 150 + ang * .8, .12, .6);
        P.lerp(pm, a); Q.slerp(qm, a); K.lerp(km, a);
      }
      perso = 0; tPerso = performance.now();
      if (!agganciato) { agganciato = true; $('#stato').classList.add('ok'); suggerisci(); entrata.t = 0; }
    } else perso++;
    // senza marker: con il giroscopio il modello resta fermo per 8 s, senza giroscopio per circa 1 s
    const tieni = conGiro ? performance.now() - tPerso < 8000 : perso < 45;
    if (haStima && tieni) {
      stima.compose(P, Q, K); mondo.matrix.multiplyMatrices(Rcw, stima); mondo.matrixWorldNeedsUpdate = true; mondo.visible = true;
      if (n === 0 && agganciato) $('#stato span').textContent = 'Inquadra di nuovo un marker per riallineare';
      else if (n && $('#stato span').textContent.startsWith('Inquadra')) suggerisci();
    } else if (agganciato || (haStima && !tieni)) {
      agganciato = false; haStima = false; mondo.visible = false; $('#stato').classList.remove('ok');
      $('#stato span').textContent = 'Inquadra uno dei marker intorno al plastico';
    }
    passo(); renderer.render(scene, camera);
  });
}

// ------------------------------------------------------------------ anteprima senza fotocamera
function avviaAnteprima() {
  st.modo = 'anteprima';
  $('#intro').hidden = true; $('#hud').hidden = false; $('#stato').classList.add('ok');
  renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight); $('#ar').append(renderer.domElement);
  scene = new THREE.Scene(); scene.background = new THREE.Color(0x1a1f26);
  camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 1, 6000);
  camera.position.set(S.W * .5, 520, 380);
  controls = new OrbitControls(camera, renderer.domElement); controls.target.set(S.W / 2, 0, -S.H / 2); controls.update();
  plastico.traverse(o => { if (o.isMesh) { o.material = matBianco; o.renderOrder = 0; } });
  // tavolo e marker, per controllare le posizioni
  const tl = new THREE.TextureLoader();
  S.marker.forEach(m => { const p = new THREE.Mesh(new THREE.PlaneGeometry(m.lato, m.lato), new THREE.MeshBasicMaterial({ map: tl.load('marker/marker' + m.n + '.png') }));
    p.rotation.x = -Math.PI / 2; p.position.set(m.x, .1, -m.y); mondo.add(p); });
  scene.add(mondo);
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  eventi(renderer.domElement); suggerisci();
  renderer.setAnimationLoop(() => { passo(); controls.update(); renderer.render(scene, camera); });
}

// ------------------------------------------------------------------ avvio
document.querySelectorAll('.card').forEach(b => b.onclick = () => { st.materia = b.dataset.materia;
  document.querySelectorAll('.card').forEach(c => c.classList.toggle('attiva', c === b)); });
document.querySelectorAll('#materie button').forEach(b => b.onclick = () => impostaMateria(b.dataset.materia));
const pronto = carica().catch(e => { $('#carica').textContent = 'Errore nel caricamento: ' + e.message; throw e; });
$('#avvia').onclick = async () => { permessoMovimento(); await pronto; impostaMateria(st.materia);
  avviaAR().catch(e => { $('#stato span').textContent = 'Fotocamera non disponibile: ' + e.message; }); };
$('#anteprima').onclick = async () => { await pronto; impostaMateria(st.materia); avviaAnteprima(); };
// link diretto per materia (un QR per ogni docente): …/#geomatica, #modellazione, #informatica
const daLink = location.hash.slice(1).split('-');
if (['geomatica', 'modellazione', 'informatica'].includes(daLink[0])) {
  st.materia = daLink[0];
  document.querySelectorAll('#intro [data-materia]').forEach(b => b.classList.toggle('attiva', b.dataset.materia === st.materia));
}
if (daLink.includes('anteprima')) pronto.then(() => { impostaMateria(st.materia); avviaAnteprima(); });
['gesturestart', 'gesturechange', 'dblclick'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
window.__ar = { get camera() { return camera; }, get controls() { return controls; }, S: () => S, st, mondo, sollevabili, impostaMateria, solleva: n => solleva(sollevabili.find(o => o.nome === n)) };
