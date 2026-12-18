// COMALA in realtà aumentata — plastico 1:1000 (1 m = 1 mm). Unità della scena: mm, Y verso l'alto.
// Coordinate del modello (x, y) -> three (x, quota, -y). Dati preparati da prepara_ar.py e nuvole_ar.py.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const $ = s => document.querySelector(s);
// versione presa dall'indirizzo di app.js (index.html): i dati si scaricano di nuovo a ogni pubblicazione
const VER = new URL(import.meta.url).searchParams.get('v') || '';
const dato = f => 'dati/' + f + (VER ? '?v=' + VER : '');
const st = { materia: 'modellazione', modo: null, strade: true, alberi: true, traffico: true, aerea: true, virtuale: false };
let S, B, Q;                                   // scena.json, quota base, quota strade
const mondo = new THREE.Group();
const parti = {};                               // gruppi per materia
let plastico, occlusore, matBianco, renderer, scene, camera, controls, sole;
const orologio = new THREE.Clock();
let nFoto = 0, INF = null, FIS = null;                     // INF: modulo Informatica (informatica.js), caricato alla prima apertura
async function caricaInformatica() {
  if (INF) return INF;
  const m = await import('./informatica.js' + (VER ? '?v=' + VER : ''));
  m.avvia({ THREE, S, dato, gruppo: parti.informatica, CC, sollevabile, fascioDaImpronta, fascioScatola, unisci,
    visore: () => st.modo === 'visore', fotogramma: () => nFoto,
    occhio: () => (renderer?.xr?.isPresenting ? renderer.xr.getCamera() : camera) });
  await m.prepara(); INF = m; window.__inf = m;
  m.quando(aggiornaTempo);
  return m;
}
let FISprom = null;
function caricaFisica() { return FISprom ??= caricaFisica_(); }
async function caricaFisica_() {
  const m = await import('./fisica.js' + (VER ? '?v=' + VER : ''));
  m.avvia({ THREE, S, dato, CC, gruppo: parti.fisica, sollevabile, fascioDaImpronta, visore: () => st.modo === 'visore',
    casaSorgente: () => cas.contenuto, altezza: () => renderer.domElement.height || 800,
    occhio: () => (renderer?.xr?.isPresenting ? renderer.xr.getCamera() : camera) });
  await m.prepara(); FIS = m; window.__fis = m; m.quando(aggiornaFisica);
  return m;
}
const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;

// ------------------------------------------------------------------ caricamento
async function carica() {
  $('#carica').textContent = 'Carico il modello…';
  S = await (await fetch(dato('scena.json'))).json();
  B = S.base; Q = S.quota_strade;
  const gl = new GLTFLoader();
  const [ctx, cas, str, cc0] = await Promise.all(['contesto.glb', 'caserma.glb', 'strade.glb', 'cc0.glb'].map(u => gl.loadAsync(dato(u))));
  // veicoli e persone low poly (Quaternius, CC0; cc0_ar.py): CC[modello] = { carr, vetri, det } geometrie in metri
  cc0.scene.traverse(o => { if (o.isMesh) { const [m, p] = o.name.split('|'); (CC[m] ??= {})[p] = o.geometry; } });
  costruisci(ctx.scene, cas.scene, str.scene);
  $('#carica').textContent = '';
}

// strade colorate dal DBT (strade_ar.py), appena sopra il plastico: si leggono anche sul plastico stampato
const coloriStrade = { carreggiata: 0x3a3d42, tram: 0x6d675d, parcheggio: 0x5b5f66, marciapiede: 0xc2baab,
                       ciclabile_strada: 0xb3473a, ciclabile_marciapiede: 0xb3473a };
function creaStrade(glb) {
  const g = new THREE.Group(); g.name = 'strade';
  glb.traverse(o => {
    if (!o.isMesh) return;
    const nome = Object.keys(coloriStrade).find(k => (o.name + ' ' + (o.parent?.name || '')).includes(k)) || 'carreggiata';
    o.updateWorldMatrix(true, false); const geo = o.geometry.clone().applyMatrix4(o.matrixWorld); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, rivela(new THREE.MeshStandardMaterial({ color: coloriStrade[nome], roughness: nome === 'carreggiata' ? .85 : .95 })));
    m.receiveShadow = true; m.name = nome; g.add(m);
  });
  // mezzeria tratteggiata bianca sulle strade a doppio senso (3 m di tratto, 3 m di vuoto)
  const pezzi = [], N = S.rete.nodi;
  for (const [a, b, sens] of S.rete.archi) {
    if (sens !== 0) continue;
    const [x0, y0] = N[a], [x1, y1] = N[b], L = Math.hypot(x1 - x0, y1 - y0); if (L < 4) continue;
    const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
    for (let t = 1.5; t + 3 < L - 1.5; t += 6) {
      const q = new THREE.PlaneGeometry(3, .16); q.rotateX(-Math.PI / 2); q.rotateY(Math.atan2(uy, ux));
      q.translate(x0 + ux * (t + 1.5), Q + .12, -(y0 + uy * (t + 1.5))); pezzi.push(q);
    }
  }
  if (pezzi.length) { const r = new THREE.Mesh(mergeGeometries(pezzi), rivela(new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: .8 }))); r.name = 'mezzeria'; g.add(r); }
  return g;
}

function costruisci(ctx, cas, str) {
  // plastico: in AR maschera invisibile (nasconde ciò che sta dietro alle masse stampate), in anteprima bianco
  // La maschera NON copre mai le animazioni appoggiate sul plastico: base e fondo delle strade (sotto 2,35 mm) non
  // nascondono niente, e le masse sono ristrette di 0,4 mm verso l'interno; così nascondono solo ciò che sta
  // davvero dietro un edificio, anche con piccoli errori di aggancio.
  occlusore = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  occlusore.onBeforeCompile = sh => {
    sh.uniforms.uSuolo = { value: S.base + .35 }; sh.uniforms.uRientro = { value: .4 };
    sh.vertexShader = 'uniform float uRientro; varying float vQuota;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvQuota = position.y; transformed -= normalize(normal) * uRientro;');
    sh.fragmentShader = 'uniform float uSuolo; varying float vQuota;\n' + sh.fragmentShader.replace('void main() {', 'void main() {\nif (vQuota < uSuolo) discard;');
  };
  matBianco = new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: .95, flatShading: true, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
  plastico = new THREE.Group();
  const ms = []; ctx.traverse(o => { if (o.isMesh) ms.push(o); });
  for (const o of ms) {
    // vertici uniti e normali medie: il restringimento della maschera non apre fessure sugli spigoli
    let g = new THREE.BufferGeometry(); g.setAttribute('position', o.geometry.attributes.position);
    if (o.geometry.index) g.setIndex(o.geometry.index);
    g = mergeVertices(g, 1e-3); g.computeVertexNormals();
    const m = new THREE.Mesh(g, occlusore); m.renderOrder = -1; o.updateWorldMatrix(true, false); m.applyMatrix4(o.matrixWorld); plastico.add(m);
  }
  mondo.add(plastico, creaStrade(str), creaCampi(), ...creaIntro(ctx));

  sole = new THREE.DirectionalLight(0xffffff, 2.2);
  sole.position.set(S.W * .2, 600, S.H * .1); sole.target.position.set(S.W / 2, 0, -S.H / 2);
  mondo.add(sole, sole.target, new THREE.HemisphereLight(0xdfeeff, 0x6b6250, 1.3));

  parti.modellazione = new THREE.Group();
  parti.modellazione.add(creaAlberi(), creaTraffico(), creaDehors(), creaArredi(), creaCaserma(cas));
  parti.geomatica = new THREE.Group();
  parti.informatica = new THREE.Group();
  parti.fisica = new THREE.Group();
  mondo.add(parti.modellazione, parti.geomatica, parti.informatica, parti.fisica);
  impostaMateria(st.materia);
}

// ------------------------------------------------------------------ alberi
// Chiome fatte di più «nuvole» di foglie deformate in modo irregolare, ombreggiate più scure in basso e
// all'interno; tronco con due rami che entrano nella chioma. Tre forme diverse, ogni albero ha la sua tinta.
let semeR = 7;
const rnd = () => (semeR = (semeR * 16807) % 2147483647) / 2147483647;
const rumore = (x, y, z) => Math.sin(x * 3.1 + 1.7) * Math.sin(y * 2.7 + .4) * Math.sin(z * 3.5 + 2.2) + .5 * Math.sin(x * 7.3 + y * 5.1) * Math.sin(z * 6.7 + .9);
function chiomaGeo(nNuvole, allung) {
  const pezzi = [];
  for (let k = 0; k < nNuvole; k++) {
    const r = k === 0 ? .72 : .38 + rnd() * .3;
    let g = new THREE.IcosahedronGeometry(r, 1); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g);
    const a = rnd() * Math.PI * 2, d = k === 0 ? 0 : .35 + rnd() * .3, h = k === 0 ? 0 : (rnd() - .35) * .7;
    g.translate(Math.cos(a) * d, h * allung, Math.sin(a) * d);
    pezzi.push(g);
  }
  const g = mergeGeometries(pezzi);
  const P = g.attributes.position, col = new Float32Array(P.count * 3), c = new THREE.Color(), v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    const n = rumore(v.x * 2, v.y * 2, v.z * 2);
    v.multiplyScalar(1 + n * .13); v.y *= allung; P.setXYZ(i, v.x, v.y, v.z);
    const alto = THREE.MathUtils.clamp((v.y / allung + 1) / 2, 0, 1), fuori = THREE.MathUtils.clamp(Math.hypot(v.x, v.z), 0, 1);
    c.setHSL(.25 + n * .02, .45 + n * .08, .13 + alto * .17 + fuori * .05 + n * .04); col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
function troncoGeo() {                    // tronco semplice: a questa scala i rami non si vedono
  const g = new THREE.CylinderGeometry(.07, .13, 1, 6, 1, true); g.translate(0, .5, 0);
  const col = new Float32Array(g.attributes.position.count * 3), c = new THREE.Color(0x5b4b3c);
  for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
function creaAlberi() {
  const n = S.alberi.length;
  const forme = [chiomaGeo(5, 1), chiomaGeo(6, .85), chiomaGeo(4, 1.25)];
  const matC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 });
  const per = forme.map(() => []);
  S.alberi.forEach((a, i) => per[i % forme.length].push(a));
  const g = new THREE.Group(); g.name = 'alberi';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), e = new THREE.Euler();
  forme.forEach((geo, f) => {
    const ic = new THREE.InstancedMesh(geo, matC, per[f].length);
    per[f].forEach(([x, y, h, d], i) => {
      const hh = Math.max(4, h), r = Math.max(1.6, d / 2);
      q.setFromEuler(e.set(0, rnd() * 6.28, 0));
      m.compose(new THREE.Vector3(x, B + hh * .64, -y), q, new THREE.Vector3(r, hh * .38, r)); ic.setMatrixAt(i, m);
      c.setHSL(.27 + (rnd() - .5) * .08, .35 + rnd() * .3, .78 + rnd() * .22); ic.setColorAt(i, c);   // tinta moltiplicata
    });
    g.add(ic);
  });
  const it = new THREE.InstancedMesh(troncoGeo(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), n);
  S.alberi.forEach(([x, y, h, d], i) => {
    const hh = Math.max(4, h), r = Math.max(1.6, d / 2);
    m.compose(new THREE.Vector3(x, B, -y), q.setFromEuler(e.set(0, rnd() * 6.28, 0)), new THREE.Vector3(r * .9, hh * .55, r * .9)); it.setMatrixAt(i, m);
  });
  g.add(it);
  return g;
}

// ------------------------------------------------------------------ traffico
// Ogni veicolo è fatto di più parti instanziate con la stessa posizione: carrozzeria (colore per veicolo),
// vetri scuri riflettenti e dettagli (ruote, fari, fanali, griglia) con i loro colori.
const veicoli = [];
const CC = {};
// geometrie CC0 nel formato di istanze(): carrozzeria (tinta per istanza), vetri, dettagli (colori dei materiali)
function modelloCC(nome) {
  const m = CC[nome]; if (!m) return null;
  const vuota = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([], 3)); return g; };
  return { carr: m.carr || vuota(), vetri: m.vetri || vuota(), det: m.det || vuota(), L: 0 };
}
function profilo(pt) { const s = new THREE.Shape(); s.moveTo(...pt[0]); pt.slice(1).forEach(p => p.length === 4 ? s.quadraticCurveTo(...p) : s.lineTo(...p)); return s; }
function estrudi(shape, largh, smusso = .06) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: largh - 2 * smusso, bevelEnabled: true, bevelThickness: smusso, bevelSize: smusso, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -(largh - 2 * smusso) / 2); return g;
}
function colora(g, hex) { g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; }
function ruote(L, W, r, assi, lar = .22) {
  const out = [];
  for (const x of assi) for (const z of [-1, 1]) {
    const gomma = new THREE.CylinderGeometry(r, r, lar, 10); gomma.rotateX(Math.PI / 2); gomma.translate(x, r, z * (W / 2 - lar / 2 + .03));
    const cerchio = new THREE.CylinderGeometry(r * .6, r * .6, lar + .02, 6, 1); cerchio.rotateX(Math.PI / 2); cerchio.translate(x, r, z * (W / 2 - lar / 2 + .03));
    out.push(colora(gomma, 0x151515), colora(cerchio, 0xa9adb2));
  }
  return out;
}
function luci(L, W, yF, yR, hF = .12) {
  const out = [];
  for (const z of [-1, 1]) {
    const f = new THREE.BoxGeometry(.06, hF, .32); f.translate(L / 2 + .01, yF, z * (W / 2 - .3)); out.push(colora(f, 0xfff6dc));
    const s = new THREE.BoxGeometry(.06, hF, .36); s.translate(-L / 2 - .01, yR, z * (W / 2 - .28)); out.push(colora(s, 0xb01818));
  }
  return out;
}
// modelli di auto (misure vere in m = mm sul plastico): [lunghezza, larghezza, profilo della carrozzeria, abitacolo]
function modelloAuto(tipo) {
  let L, W, corpo, vetro, tetto;
  if (tipo === 'berlina') {
    L = 4.5; W = 1.8;
    corpo = [[0, .3], [0, .82], [.15, .93, .45, .96], [1.05, .98], [3.3, .98], [4.25, .86], [4.5, .78, 4.48, .55], [4.45, .3]];
    vetro = [[1.05, .97], [1.6, 1.38], [2.75, 1.4], [3.32, .97]];
    tetto = [[1.55, 1.37], [1.62, 1.45], [2.72, 1.46], [2.8, 1.37]];
  } else if (tipo === 'utilitaria') {
    L = 3.9; W = 1.72;
    corpo = [[0, .3], [0, .98], [.05, 1.02], [3.0, 1.0], [3.75, .9], [3.9, .78, 3.9, .55], [3.85, .3]];
    vetro = [[.08, 1.0], [.25, 1.45], [2.35, 1.47], [3.02, .99]];
    tetto = [[.2, 1.44], [.28, 1.52], [2.3, 1.53], [2.4, 1.44]];
  } else {                                   // SUV
    L = 4.55; W = 1.86;
    corpo = [[0, .38], [0, 1.08], [.1, 1.12], [3.45, 1.1], [4.35, 1.0], [4.55, .85, 4.55, .62], [4.5, .38]];
    vetro = [[.12, 1.1], [.3, 1.56], [2.9, 1.6], [3.5, 1.09]];
    tetto = [[.25, 1.55], [.32, 1.65], [2.85, 1.66], [2.95, 1.55]];
  }
  const centra = g => { g.translate(-L / 2, 0, 0); return g; };
  const carr = mergeGeometries([centra(estrudi(profilo(corpo), W)), centra(estrudi(profilo(tetto), W * .9, .03))].map(g => { g = g.toNonIndexed(); g.deleteAttribute('uv'); return g; }));
  carr.computeVertexNormals();
  const vetri = centra(estrudi(profilo(vetro), W * .9, .02)).toNonIndexed(); vetri.computeVertexNormals();
  const r = tipo === 'SUV' ? .36 : .31, ax = tipo === 'utilitaria' ? [-1.25, 1.25] : [-1.4, 1.4];
  const det = mergeGeometries([...ruote(L, W, r, ax), ...luci(L, W, 0.72, .85)]);
  return { carr, vetri, det, L };
}
function modelloBus(L, W, H, finestre = true) {
  const corpo = new THREE.BoxGeometry(L, H - .45, W); corpo.translate(0, .45 + (H - .45) / 2, 0);
  const carr = mergeGeometries([corpo.toNonIndexed()]); carr.deleteAttribute('uv'); carr.computeVertexNormals();
  const fascia = new THREE.BoxGeometry(L * .96, (H - .45) * .45, W + .04); fascia.translate(L * .01, .45 + (H - .45) * .58, 0);
  const parab = new THREE.BoxGeometry(.06, (H - .45) * .55, W * .9); parab.translate(L / 2 + .02, .45 + (H - .45) * .55, 0);
  const vetri = mergeGeometries([fascia.toNonIndexed(), parab.toNonIndexed()]); vetri.deleteAttribute('uv'); vetri.computeVertexNormals();
  const n = Math.max(2, Math.round(L / 8)), ax = Array.from({ length: n }, (_, i) => -L / 2 + 2.2 + i * (L - 4.4) / (n - 1));
  const tetto = colora((() => { const t = new THREE.BoxGeometry(L * .5, .25, W * .7); t.translate(-L * .1, H + .12, 0); return t; })(), 0xcfd3d6);
  const det = mergeGeometries([...ruote(L, W, .5, ax, .3), ...luci(L, W, .8, .9, .2), tetto]);
  return { carr, vetri, det, L };
}
function istanze(mod, n, matCarr) {
  const matV = new THREE.MeshStandardMaterial({ color: 0x1b232c, roughness: .12, metalness: .6 });
  const matD = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6 });
  return [new THREE.InstancedMesh(mod.carr, matCarr, n), new THREE.InstancedMesh(mod.vetri, matV, n), new THREE.InstancedMesh(mod.det, matD, n)];
}
function scatola(l, h, w, y0 = 0) { const b = new THREE.BoxGeometry(l, h, w); b.translate(0, y0 + h / 2, 0); return b; }
function creaTraffico() {
  const g = new THREE.Group(); g.name = 'traffico';
  const N = S.rete.nodi, uscite = N.map(() => []);
  S.rete.archi.forEach(([a, b, s, k], i) => {
    if (S.rete.ok && !S.rete.ok[i]) return;          // tratti fuori dalla carreggiata (strade_ar.py)
    if (s >= 0) uscite[a].push({ a, b, doppio: s === 0, k });
    if (s <= 0) uscite[b].push({ a: b, b: a, doppio: s === 0, k });
  });
  const archi = uscite.flat();
  const E = 1.35;                                                      // veicoli un po' più grandi del vero, per leggerli
  const tipi = CC.NormalCar1 ? ['NormalCar1', 'NormalCar2', 'SUV', 'SportsCar', 'Taxi'] : ['berlina', 'utilitaria', 'SUV'];
  const nAuto = Math.min(80, archi.length), perTipo = tipi.map(() => 0);
  const quale = Array.from({ length: nAuto }, () => (rnd() * tipi.length) | 0); quale.forEach(t => perTipo[t]++);
  const tinte = [0xd8d8d6, 0x232426, 0x8f979f, 0x9e1b1b, 0x1d3f73, 0xf2f2ef, 0x4f555c, 0x6b7f66, 0xb9a98c];
  const matCarr = new THREE.MeshStandardMaterial({ roughness: .32, metalness: .45 });
  const gruppi = tipi.map((t, j) => { const mm = istanze(modelloCC(t) || modelloAuto(t), perTipo[j], matCarr); mm.forEach(x => { x.count = 0; g.add(x); }); return mm; });
  const c = new THREE.Color();
  for (let i = 0; i < nAuto; i++) {
    const mm = gruppi[quale[i]], idx = mm[0].count++; mm[1].count++; mm[2].count++;
    mm[0].setColorAt(idx, c.set(tipi[quale[i]] === 'Taxi' ? 0xf4f4f0 : tinte[(rnd() * tinte.length) | 0]));   // taxi di Torino: bianchi
    const e = archi[(rnd() * archi.length) | 0];
    veicoli.push({ tipo: 'auto', mesh: mm, i: idx, e, t: rnd() * lung(e), v: 7 + rnd() * 5, uscite, k: E });
  }
  // bus e tram GTT sulle loro linee, avanti e indietro
  const linee = S.linee.filter(l => l.ok !== 0);
  const mb = istanze(modelloCC('Bus') || modelloBus(12, 2.55, 3.1), linee.length, new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: .4, metalness: .2 }));
  const mt = istanze(modelloCC('Tram') || modelloBus(28, 2.4, 3.4), linee.length, new THREE.MeshStandardMaterial({ color: 0xe8762c, roughness: .4, metalness: .2 }));
  [...mb, ...mt].forEach(x => { x.count = 0; g.add(x); });
  linee.forEach(l => {
    const cum = [0]; for (let j = 1; j < l.punti.length; j++) cum.push(cum[j - 1] + Math.hypot(l.punti[j][0] - l.punti[j - 1][0], l.punti[j][1] - l.punti[j - 1][1]));
    const mm = l.tipo === 'tram' ? mt : mb, idx = mm[0].count++; mm[1].count++; mm[2].count++;
    veicoli.push({ tipo: 'linea', mesh: mm, i: idx, l, cum, t: rnd() * cum.at(-1), dir: 1, v: l.tipo === 'tram' ? 6 : 7, k: l.tipo === 'tram' ? 1.1 : 1.3 });
  });
  g.traverse(o => { if (o.isInstancedMesh) o.frustumCulled = false; });
  return g;
}
const lung = e => Math.hypot(S.rete.nodi[e.b][0] - S.rete.nodi[e.a][0], S.rete.nodi[e.b][1] - S.rete.nodi[e.a][1]);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _y = new THREE.Vector3(0, 1, 0);
function posa(v, x, y, dx, dy, off) {
  const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
  _p.set(x + dy * off, Q, -(y - dx * off));
  _q.setFromAxisAngle(_y, Math.atan2(dy, dx));
  _s.setScalar(v.k || 1);
  _m.compose(_p, _q, _s);
  for (const m of v.mesh) m.setMatrixAt(v.i, _m);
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
        if (!scelte.length) { const tutti = v.uscite.flat(); v.e = tutti[(Math.random() * tutti.length) | 0]; v.t = 0; break; }   // strada senza uscita (bordo del plastico): riparte altrove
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
  for (const v of veicoli) for (const m of v.mesh) m.instanceMatrix.needsUpdate = true;
}

// ------------------------------------------------------------------ cortile di COMALA: tavoli da picnic e persone sedute
// Come nelle foto iPhone del sopralluogo (30/09): fila di tavoli da picnic in legno perpendicolari alla facciata che dà
// sui campi, studenti seduti uno di fronte all'altro (persone_ar.py). Tutto instanziato, 1,4 volte il vero.
function asta(a, b, r, seg = 6) {                       // cilindro tra due punti
  const A = new THREE.Vector3(...a), Bv = new THREE.Vector3(...b), d = Bv.clone().sub(A), L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, seg, 1); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_y, d.normalize()));
  const m = A.add(Bv).multiplyScalar(.5); g.translate(m.x, m.y, m.z); return g.toNonIndexed();
}
function blocco(l, h, w, x, y, z) { const g = new THREE.BoxGeometry(l, h, w); g.translate(x, y, z); return g.toNonIndexed(); }
function unisci(parti) { const g = mergeGeometries(parti.map(p => { p.deleteAttribute('uv'); return p; })); g.computeVertexNormals(); return g; }
function tavoloPicnic() {                               // asse lungo su +x, 1,80 x 0,72 m, panche a 0,62 m dall'asse
  const p = [blocco(1.8, .05, .72, 0, .75, 0), blocco(1.8, .05, .26, 0, .45, .62), blocco(1.8, .05, .26, 0, .45, -.62)];
  for (const x of [-.65, .65]) {
    p.push(asta([x, 0, .72], [x, .74, .12], .035), asta([x, 0, -.72], [x, .74, -.12], .035), blocco(.06, .05, 1.5, x, .4, 0));
  }
  return unisci(p);
}
function personaSeduta() {                              // guarda +x, seduta su una panca alta 0,45 m
  const maglia = [], pantaloni = [], pelle = [], capelli = [];
  const busto = new THREE.CapsuleGeometry(.16, .3, 3, 8); busto.scale(.8, 1, 1.12); busto.translate(-.03, .8, 0); maglia.push(busto.toNonIndexed());
  for (const z of [-.1, .1]) {
    pantaloni.push(asta([-.02, .52, z], [.42, .54, z * 1.1], .078), asta([.44, .52, z * 1.1], [.47, .07, z * 1.1], .06));
    capelli.push(blocco(.24, .07, .1, .52, .035, z * 1.1));                       // scarpe
    maglia.push(asta([-.02, .99, z * 2.1], [.17, .8, z * 2.4], .055));
    pelle.push(asta([.17, .8, z * 2.4], [.44, .79, z * 1.5], .045));
  }
  const testa = new THREE.SphereGeometry(.105, 10, 8); testa.translate(0, 1.21, 0); pelle.push(testa.toNonIndexed());
  pelle.push(asta([-.01, 1.02, 0], [0, 1.12, 0], .05));
  const ch = new THREE.SphereGeometry(.112, 10, 6, 0, Math.PI * 2, 0, Math.PI * .55); ch.rotateZ(.35); ch.translate(-.012, 1.215, 0); capelli.push(ch.toNonIndexed());
  return [maglia, pantaloni, pelle, capelli].map(unisci);
}
let scalaDehors = () => {};
// vista 1:1 (visore): veicoli e persone alla grandezza vera; sul plastico restano ingranditi per leggerli
function scalaReale(on) {
  veicoli.forEach(v => { v.k0 ??= v.k; v.k = on ? 1 : v.k0; });
  scalaDehors(on ? 1 : 1.4);
}
function creaDehors() {
  const g = new THREE.Group(); g.name = 'dehors';
  const D = S.dehors; if (!D) return g;
  const E = 1.4, sc = new THREE.Vector3(E, E, E), c = new THREE.Color();
  const posa = (mesh, i, x, y, r) => { _p.set(x, B, -y); _q.setFromAxisAngle(_y, r); mesh.setMatrixAt(i, _m.compose(_p, _q, sc)); };
  const tav = new THREE.InstancedMesh(tavoloPicnic(), new THREE.MeshStandardMaterial({ color: 0x8e5a2e, roughness: .75 }), D.tavoli.length);
  D.tavoli.forEach(([x, y, r], i) => posa(tav, i, x, y, r));
  const tinte = [[0xf2f0ec, 0x222326, 0x2b3d5e, 0xb02a2a, 0x8a8d91, 0xc9b48f, 0x4c6b45, 0x8fb2d6, 0xe6e3dc],
                 [0x3b4f72, 0x1f1f22, 0xb8a684, 0x5b5e63, 0x2f3f5c, 0x34363a],
                 [0xf1c7a5, 0xe5b48f, 0xc68a62, 0x8d5a3b, 0xf3d2b8],
                 [0x2a1d14, 0x4a3020, 0x141414, 0x8a6a3a, 0x6b4a2b, 0x2a1d14]];
  let mesh;
  if (CC.Male_Sitting && CC.Female_Sitting) {            // persone CC0 (Quaternius): metà uomini, metà donne, magliette diverse
    const chi = D.persone.map(() => rnd() < .5 ? 'Male_Sitting' : 'Female_Sitting');
    mesh = [];
    for (const k of ['Male_Sitting', 'Female_Sitting']) {
      const lista = D.persone.filter((_, i) => chi[i] === k); if (!lista.length) continue;
      const ma = new THREE.InstancedMesh(CC[k].carr, new THREE.MeshStandardMaterial({ roughness: .85 }), lista.length);
      const md = new THREE.InstancedMesh(CC[k].det, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 }), lista.length);
      lista.forEach(([x, y, r], i) => { posa(ma, i, x, y, r); posa(md, i, x, y, r); ma.setColorAt(i, c.set(tinte[0][(rnd() * tinte[0].length) | 0])); });
      ma.userData.lista = md.userData.lista = lista; mesh.push(ma, md);
    }
  } else {
    const geo = personaSeduta(), n = D.persone.length;
    mesh = geo.map(gg => new THREE.InstancedMesh(gg, new THREE.MeshStandardMaterial({ roughness: .85 }), n));
    D.persone.forEach(([x, y, r], i) => mesh.forEach((m, j) => { posa(m, i, x, y, r); m.setColorAt(i, c.set(tinte[j][(rnd() * tinte[j].length) | 0])); }));
    mesh.forEach(m => m.userData.lista = D.persone);
  }
  tav.userData.lista = D.tavoli;
  // vista 1:1 del visore: tavoli e persone alla grandezza vera (sul plastico sono 1,4 volte il vero, per leggerli)
  scalaDehors = k => { sc.setScalar(k); for (const m of [tav, ...mesh]) { m.userData.lista.forEach(([x, y, r], i) => posa(m, i, x, y, r)); m.instanceMatrix.needsUpdate = true; } };
  g.add(tav, ...mesh);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// ------------------------------------------------------------------ campi da calcio e terminal bus (arredi_ar.py)
// Dati del modello urbano Revit: campi con le linee bianche, porte, pali della luce; terminal bus davanti al
// Palazzo di Giustizia con stalli, paline, panchine, lampioni e pullman in sosta.
function lineeCampo(L, Bc) {                            // segnature nel sistema del campo (x lungo, y largo), linee larghe 0,3 m
  const w = .3, p = [];
  const seg = (x0, y0, x1, y1) => { const l = Math.hypot(x1 - x0, y1 - y0); const q = new THREE.PlaneGeometry(l + w, w); q.rotateZ(Math.atan2(y1 - y0, x1 - x0)); q.translate((x0 + x1) / 2, (y0 + y1) / 2, 0); p.push(q); };
  const ret = (x0, y0, x1, y1) => { seg(x0, y0, x1, y0); seg(x1, y0, x1, y1); seg(x1, y1, x0, y1); seg(x0, y1, x0, y0); };
  const l2 = L / 2, b2 = Bc / 2;
  ret(-l2, -b2, l2, b2); seg(0, -b2, 0, b2);
  const rc = Math.min(9.15, Bc * .15); p.push(new THREE.RingGeometry(rc - w / 2, rc + w / 2, 40)); p.push(new THREE.CircleGeometry(.4, 10));
  const da = Math.min(16.5, L * .16), la = Math.min(40.3, Bc * .66), dp = Math.min(5.5, L * .055), lp = Math.min(18.3, Bc * .3);
  for (const s of [-1, 1]) {
    const x = s * l2; ret(x, -la / 2, x - s * da, la / 2);
    if (L > 50) ret(x, -lp / 2, x - s * dp, lp / 2);
    const dr = Math.min(11, L * .11); const k = new THREE.CircleGeometry(.35, 8); k.translate(x - s * dr, 0, 0); p.push(k);
  }
  const g = mergeGeometries(p.map(q => { q.deleteAttribute('uv'); return q.index ? q.toNonIndexed() : q; }));
  g.rotateX(-Math.PI / 2); return g;               // piano x,y -> x,-z (y del campo = y del plastico)
}
function creaCampi() {
  const g = new THREE.Group(); g.name = 'campi';
  const A = S.arredi; if (!A) return g;
  const erba = [], linee = [];
  for (const c of A.campi) {
    const e = new THREE.PlaneGeometry(c.L + 3, c.B + 3); e.deleteAttribute('uv'); e.rotateX(-Math.PI / 2); e.rotateY(c.a); e.translate(c.c[0], B + .04, -c.c[1]); erba.push(e);
    const l = lineeCampo(c.L, c.B); l.rotateY(c.a); l.translate(c.c[0], B + .09, -c.c[1]); linee.push(l);
  }
  const me = new THREE.Mesh(mergeGeometries(erba), rivela(new THREE.MeshStandardMaterial({ color: 0x4d8a3f, roughness: .95 })));
  const ml = new THREE.Mesh(mergeGeometries(linee), rivela(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .7, emissive: 0x333333 })));
  me.receiveShadow = ml.receiveShadow = true;
  // stalli del terminal bus: rettangoli gialli 3,50 x 15,00 m sulla carreggiata
  const st = [];
  for (const s of A.stalli) {
    const q = new THREE.Shape(); q.moveTo(-7.5, -1.75); q.lineTo(7.5, -1.75); q.lineTo(7.5, 1.75); q.lineTo(-7.5, 1.75); q.lineTo(-7.5, -1.75);
    const h = new THREE.Path(); h.moveTo(-7.2, -1.45); h.lineTo(-7.2, 1.45); h.lineTo(7.2, 1.45); h.lineTo(7.2, -1.45); h.lineTo(-7.2, -1.45); q.holes.push(h);
    const gg = new THREE.ShapeGeometry(q); gg.deleteAttribute('uv'); gg.rotateX(-Math.PI / 2); gg.rotateY(s.a); gg.translate(s.c[0], Q + .14, -s.c[1]); st.push(gg.index ? gg.toNonIndexed() : gg);
  }
  g.add(me, ml);
  if (st.length) { const ms = new THREE.Mesh(mergeGeometries(st), rivela(new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: .7 }))); ms.receiveShadow = true; g.add(ms); }
  return g;
}
function creaArredi() {
  const g = new THREE.Group(); g.name = 'arredi';
  const A = S.arredi; if (!A) return g;
  const uno = new THREE.Vector3(1, 1, 1);
  const posa = (mesh, i, x, y, r, z = B, k = 1) => { _p.set(x, z, -y); _q.setFromAxisAngle(_y, r); mesh.setMatrixAt(i, _m.compose(_p, _q, _s.setScalar(k))); };
  const inst = (geo, mat, lista, f) => { const m = new THREE.InstancedMesh(geo, mat, lista.length); lista.forEach((v, i) => f(m, i, v)); g.add(m); return m; };
  const bianco = new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: .5 });
  const metallo = new THREE.MeshStandardMaterial({ color: 0x7d8288, roughness: .45, metalness: .6 });
  // porte da calcio (palo 0,12 m, larghezza e altezza dal modello), aperte verso l'esterno del campo
  for (const [l, h] of [...new Set(A.porte.map(p => p.l + '|' + p.h))].map(s => s.split('|').map(Number))) {
    const r = .07, geo = unisci([asta([0, 0, -l / 2], [0, h, -l / 2], r), asta([0, 0, l / 2], [0, h, l / 2], r), asta([0, h, -l / 2], [0, h, l / 2], r),
      asta([0, h, -l / 2], [-1, 0, -l / 2], r * .6), asta([0, h, l / 2], [-1, 0, l / 2], r * .6), asta([-1, 0, -l / 2], [-1, 0, l / 2], r * .6)]);
    inst(geo, bianco, A.porte.filter(p => p.l === l && p.h === h), (m, i, p) => posa(m, i, p.xy[0], p.xy[1], p.a, B, 1.3));
  }
  // pali della luce dei campi (16 m, proiettore rivolto al centro del campo più vicino)
  const vicino = xy => A.campi.reduce((a, c) => Math.hypot(c.c[0] - xy[0], c.c[1] - xy[1]) < Math.hypot(a.c[0] - xy[0], a.c[1] - xy[1]) ? c : a);
  const palo = unisci([asta([0, 0, 0], [0, 16, 0], .16), blocco(.3, .3, 1.6, .25, 16.1, 0)]);
  const fari = unisci([(() => { const b = new THREE.BoxGeometry(.12, .9, 1.5); b.rotateZ(-.6); b.translate(.45, 16, 0); return b.toNonIndexed(); })()]);
  const fr = (m, i, xy) => { const c = vicino(xy); posa(m, i, xy[0], xy[1], Math.atan2(c.c[1] - xy[1], c.c[0] - xy[0])); };
  inst(palo, metallo, A.pali, fr);
  inst(fari, new THREE.MeshStandardMaterial({ color: 0xfffbe8, emissive: 0xfff3c4, emissiveIntensity: .9 }), A.pali, fr);
  // recinzione dei campi (polilinee del modello urbano): rete metallica alta 3 m (altezza indicativa), pali ogni 2,5 m
  if (A.recinzione?.length) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const cx = cv.getContext('2d');
    cx.strokeStyle = 'rgba(40,60,48,1)'; cx.lineWidth = 3;
    cx.beginPath(); cx.moveTo(0, 0); cx.lineTo(64, 64); cx.moveTo(64, 0); cx.lineTo(0, 64); cx.stroke();
    const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
    const Hr = 3, pos = [], uv = [], pali = [];
    for (const l of A.recinzione) {
      let s0 = 0;
      for (let i = 1; i < l.length; i++) {
        const [x0, y0] = l[i - 1], [x1, y1] = l[i], L = Math.hypot(x1 - x0, y1 - y0); if (L < .05) continue;
        const a = [x0, B, -y0], b = [x1, B, -y1], a2 = [x0, B + Hr, -y0], b2 = [x1, B + Hr, -y1];
        pos.push(...a, ...b, ...b2, ...a, ...b2, ...a2);
        const u0 = s0 / .5, u1 = (s0 + L) / .5, v = Hr / .5;
        uv.push(u0, 0, u1, 0, u1, v, u0, 0, u1, v, u0, v);
        for (let t = s0 === 0 ? 0 : (2.5 - s0 % 2.5) % 2.5; t <= L; t += 2.5) pali.push([x0 + (x1 - x0) * t / L, y0 + (y1 - y0) * t / L]);
        s0 += L;
      }
    }
    const gr = new THREE.BufferGeometry(); gr.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gr.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); gr.computeVertexNormals();
    const rete = new THREE.Mesh(gr, new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: .05, side: THREE.DoubleSide, depthWrite: false, roughness: .8 }));
    rete.name = 'recinzione'; g.add(rete);
    inst(asta([0, 0, 0], [0, Hr, 0], .05, 5), new THREE.MeshStandardMaterial({ color: 0x2f4536, roughness: .6, metalness: .3 }), pali, (m, i, xy) => posa(m, i, xy[0], xy[1], 0));
  }
  // terminal bus: paline con il numero dello stallo, panchine, lampioni, pullman in sosta
  inst(unisci([asta([0, 0, 0], [0, 2.9, 0], .04), blocco(.05, .45, .45, 0, 2.6, 0)]), metallo, A.paline, (m, i, p) => posa(m, i, p.xy[0], p.xy[1], p.a, B, 1.3));
  inst(unisci([blocco(.45, .05, 1.8, 0, .45, 0), blocco(.05, .4, 1.8, -.2, .68, 0), blocco(.4, .45, .06, 0, .22, -.8), blocco(.4, .45, .06, 0, .22, .8)]),
       new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: .8 }), A.panchine, (m, i, p) => posa(m, i, p.xy[0], p.xy[1], p.a, B, 1.3));
  inst(unisci([asta([0, 0, 0], [0, 5.5, 0], .07), blocco(.4, .55, .4, 0, 5.75, 0)]), new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: .6, metalness: .4 }),
       A.lampioni, (m, i, xy) => posa(m, i, xy[0], xy[1], 0, B, 1.3));
  if (A.pullman.length) {
    const mod = modelloCC('Bus') || modelloBus(12, 2.55, 3.6), mm = istanze(mod, A.pullman.length, new THREE.MeshStandardMaterial({ color: 0x5aa72f, roughness: .35, metalness: .3 }));
    A.pullman.forEach((b, i) => mm.forEach(m => posa(m, i, b.xy[0], b.xy[1], b.a, Q, 1.1))); g.add(...mm);
  }
  g.traverse(o => { if (o.isMesh && o.name !== 'recinzione') o.castShadow = true; });
  return g;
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
  o.alza0 = o.alza;
  if (opz.maniglia) creaManiglia(o);
  sollevabili.push(o); return o;
}
// maniglia al centro di rotazione (punto medio orizzontale): trascinata su o giù alza l'oggetto in verticale,
// senza spostarlo in pianta (la proiezione sul plastico resta la stessa) — per portarlo all'altezza degli occhi
function creaManiglia(o) {
  o.radice.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(o.contenuto).applyMatrix4(o.pivot.matrixWorld.clone().invert());
  const m = new THREE.Group(); m.position.set(0, (isFinite(b.max.y) ? b.max.y : 20) + 7, 0); m.visible = false;
  const sopra = { depthTest: false, depthWrite: false, transparent: true };
  const pezzi = [
    new THREE.Mesh(new THREE.SphereGeometry(3.2, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffffff, ...sopra })),
    new THREE.Mesh(new THREE.TorusGeometry(4.6, .55, 8, 32), new THREE.MeshBasicMaterial({ color: 0x67e8f9, opacity: .9, ...sopra })),
    new THREE.Mesh(new THREE.ConeGeometry(2, 3.2, 16), new THREE.MeshBasicMaterial({ color: 0x67e8f9, ...sopra })),
    new THREE.Mesh(new THREE.ConeGeometry(2, 3.2, 16), new THREE.MeshBasicMaterial({ color: 0x67e8f9, ...sopra })),
    new THREE.Mesh(new THREE.SphereGeometry(9, 12, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }))];
  pezzi[2].position.y = 7.2; pezzi[3].position.y = -7.2; pezzi[3].rotation.x = Math.PI;
  pezzi.forEach(p => { p.renderOrder = 999; p.userData.maniglia = o; m.add(p); });
  o.pivot.add(m); o.man = m;
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(new Array(6).fill(0), 3));
  o.filo = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: .55, depthWrite: false }));
  o.filo.frustumCulled = false; o.filo.visible = false; o.radice.add(o.filo);
}
const _mw = new THREE.Vector3(), _mc = new THREE.Vector3(), _ms = new THREE.Vector3();
function passoManiglia(o) {
  if (!o.man) return;
  const v = o.su && o.k > .6 && !o.ricompatta && !isola.attivo; o.man.visible = o.filo.visible = v;
  if (!v) return;
  const sc = o.pivot.scale.x || 1, t = performance.now() / 1000;
  o.man.scale.setScalar((gesto.alza?.o === o ? 1.25 : 1 + .07 * Math.sin(t * 3)) / sc);
  o.man.children[1].rotation.set(Math.PI / 2, 0, t * .8);
  o.man.getWorldPosition(_mw); o.radice.worldToLocal(_mw);
  const p = o.filo.geometry.attributes.position; p.setXYZ(0, _mw.x, 0, _mw.z); p.setXYZ(1, _mw.x, _mw.y, _mw.z); p.needsUpdate = true;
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
    // dal 14/12 la caserma è la geometria LOD 3 esportata da Revit: colori dei materiali del modello (scena.json)
    const cr = S.caserma.colori?.[mat];
    const arch = new THREE.MeshStandardMaterial({ color: cr ? parseInt(cr.rgb, 16) : (tinte[mat] ?? 0xdddddd),
      roughness: /Lamiera|Ferro/.test(mat) ? .45 : (/Vetro/.test(mat) ? .1 : .85), metalness: /Lamiera|Ferro/.test(mat) ? .5 : 0,
      transparent: !!(cr && cr.trasp), opacity: cr && cr.trasp ? 1 - cr.trasp / 100 * .6 : 1, flatShading: true,
      side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, arch); m.userData = { arch, strato, i: +i, mat };
    // spigoli solo su muri, coperture e solai: su persiane e grate sarebbero un groviglio di linee
    const conBordi = /Intonaco|Coppi|solai|Calcestruzzo/.test(mat);
    const bordi = new THREE.LineSegments(conBordi ? new THREE.EdgesGeometry(geo, 35) : new THREE.BufferGeometry(), matBordi); bordi.visible = false; m.add(bordi);
    m.userData.bordi = bordi;
    (strati[+i] ??= new THREE.Group()).add(m);
  }
  strati.forEach(s => s && g.add(s));
  // centro di rotazione: punto medio orizzontale della caserma (riquadro del modello in pianta)
  const bb = new THREE.Box3().setFromObject(g);
  S.caserma.perno = bb.isEmpty() ? S.caserma.centro : [(bb.min.x + bb.max.x) / 2, -(bb.min.z + bb.max.z) / 2];
  cas = sollevabile('caserma', g, S.caserma.perno, { forma: fascioDaImpronta(S.caserma.impronta), alza: 55, scala: 1.15, maniglia: true });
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
      const buf = await (await fetch(dato(f))).arrayBuffer();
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
    nuvF = sollevabile('facciata', gruppo, S.caserma.perno || S.caserma.centro, { forma: fascioDaImpronta(S.caserma.impronta), alza: 55, scala: 1.4, maniglia: true });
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
// in AR le unità sono larghezze del marker, nel visore metri (mondo scalato): la dimensione dei punti va riscalata
const kPunti = () => st.modo === 'ar' ? 1 / S.marker[0].lato : st.modo === 'visore' ? mondo.getWorldScale(new THREE.Vector3()).x : 1;
function dimPunti() {
  const k = kPunti();
  parti.geomatica.traverse(o => { if (o.isPoints) o.material.size = o.userData.dim * k * (o.parent?.parent === mondo ? 1 : 1); });
}

// ------------------------------------------------------------------ entrata animata di ogni materia
// Modellazione: tutto cresce dal plastico. Geomatica: la nuvola compare con una passata da scanner.
// Informatica: il pannello entra in dissolvenza.
const entrata = { m: null, t: 1, durata: { modellazione: 1.6, geomatica: 2.6, informatica: .6, fisica: .8 } };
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
  const e = ease(Math.max(0, entrata.t)), m = entrata.m;
  parti.modellazione.scale.y = m === 'modellazione' ? Math.max(.001, e) : 1;
  scanU.lim.value = m === 'geomatica' ? -10 + e * (S.W + 20) : 1e6;
  $('#info').style.opacity = m === 'informatica' ? e : 1;
  $('#info').style.transform = m === 'informatica' ? `translate(-50%, ${-50 + (1 - e) * 12}%)` : '';
}

// ------------------------------------------------------------------ animazione d'ingresso
// Quando il plastico viene agganciato (o si apre il modello virtuale): un'onda parte dal centro, accende gli
// spigoli degli edifici in ciano e colora le strade al suo passaggio; poi entra la materia scelta.
const introU = { r: { value: 1e6 }, c: { value: new THREE.Vector2() }, a: { value: 0 } };
const intro = { t: 1, dur: 2.4 };
function rivela(mat) {                  // il materiale compare solo dentro il raggio dell'onda, con un bordo luminoso
  mat.onBeforeCompile = sh => {
    sh.uniforms.uR = introU.r; sh.uniforms.uC = introU.c;
    sh.vertexShader = 'varying vec2 vPi;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPi = position.xz;');
    sh.fragmentShader = 'uniform float uR; uniform vec2 uC; varying vec2 vPi;\n' + sh.fragmentShader
      .replace('void main() {', 'void main() {\nfloat dI = distance(vPi, uC); if (dI > uR) discard;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(.37,.91,1.), smoothstep(14., 0., uR - dI) * .85);');
  };
  return mat;
}
let spigoli, anello;
function creaIntro(ctx) {
  const geos = [];
  ctx.traverse(o => { if (o.isMesh) { o.updateWorldMatrix(true, false); geos.push(new THREE.EdgesGeometry(o.geometry.clone().applyMatrix4(o.matrixWorld), 30)); } });
  const mat = new THREE.ShaderMaterial({
    uniforms: { uR: introU.r, uC: introU.c, uA: introU.a }, transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float uR, uA; uniform vec2 uC; varying vec3 vP;
      void main(){ float d = uR - distance(vP.xz, uC); if (d < 0.) discard;
        float fronte = smoothstep(40., 0., d), alto = .5 + .5 * smoothstep(0., 30., vP.y);
        gl_FragColor = vec4(mix(vec3(.05,.62,.8), vec3(.55,.95,1.), fronte), (fronte * .7 + .3) * uA * alto); }`
  });
  spigoli = new THREE.LineSegments(mergeGeometries(geos.map(g => { g.deleteAttribute('normal'); g.deleteAttribute('uv'); return g; }).filter(g => g.attributes.position.count)), mat);
  spigoli.frustumCulled = false; spigoli.renderOrder = 5; spigoli.visible = false;
  anello = new THREE.Mesh(new THREE.RingGeometry(.96, 1, 128), new THREE.MeshBasicMaterial({ color: 0x19b8de, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  anello.rotation.x = -Math.PI / 2; anello.renderOrder = 6; anello.visible = false;
  return [spigoli, anello];
}
function avviaIntro() {
  intro.t = 0; introU.c.value.set(S.W / 2, -S.H / 2); introU.r.value = 0;
  spigoli.visible = anello.visible = true;
  entrata.t = -.45;                       // la materia entra mentre l'onda sta finendo
}
const introRmax = () => Math.hypot(S.W, S.H) / 2 + 30;
function animaIntro(dt) {
  if (intro.t >= 1) return;
  intro.t = Math.min(1, intro.t + dt / intro.dur);
  const k = Math.min(1, intro.t / .75), R = ease(k) * introRmax();
  introU.r.value = intro.t >= 1 ? 1e6 : R;
  introU.a.value = intro.t < .75 ? 1 : 1 - (intro.t - .75) / .25;
  anello.position.set(S.W / 2, S.base + .3, -S.H / 2); anello.scale.setScalar(Math.max(.01, R));
  anello.material.opacity = (1 - k) * .9;
  if (intro.t >= 1) { anello.visible = false; spigoli.visible = !$('#allinea').hidden; if (spigoli.visible) { introU.r.value = 1e6; introU.a.value = 2.5; } }
}

// ------------------------------------------------------------------ materie e opzioni
function impostaMateria(m) {
  st.materia = m;
  document.querySelectorAll('[data-materia]').forEach(b => b.classList.toggle('attiva', b.dataset.materia === m));
  for (const k in parti) parti[k].visible = k === m;
  entrata.m = m; entrata.t = 0; applicaEntrata();
  sollevabili.forEach(o => { if (o.su) abbassa(o); });
  $('#info').hidden = true;
  if (m !== 'informatica' && INF) INF.mostra(false);
  barraTempo(m === 'informatica'); barraFisica(m === 'fisica'); legendaFisica();
  const op = $('#opzioni'); op.innerHTML = '';
  const chip = (t, k, fn) => { if (op.querySelector(`[data-k=${k}]`)) return; const b = document.createElement('button'); b.textContent = t; b.dataset.k = k; b.classList.toggle('on', st[k]);
    b.onclick = () => { st[k] = !st[k]; b.classList.toggle('on', st[k]); fn(st[k]); }; op.append(b); };
  if (m === 'modellazione') {
    // strade, alberi e traffico sempre accesi: menu essenziale (scelta dell'utente, 14/12)
    chipAzione(); chipKpi();
  }
  if (m === 'informatica') {
    caricaInformatica().then(I => { if (st.materia !== 'informatica') return;
      // menu essenziale (scelta dell'utente, 14/12): persone, colonnine e targhette sempre accese
      chipSolleva(); aggiornaTempo(); });
  }
  if (m === 'fisica') {
    caricaFisica().then(F => { if (st.materia !== 'fisica') return;
      chipFisica(); chipAzione(); aggiornaFisica(); legendaFisica();
      if (!F.oggetto.v.su) solleva(F.oggetto.v);
      if (renderer && !(typeof eVisore !== 'undefined' && eVisore)) { inqF = { t: 0, da: null }; renderer.domElement.addEventListener('pointerdown', () => { inqF = null; }, { once: true }); } });
  }
  if (m === 'geomatica') {
    caricaNuvole().then(() => { if (st.materia !== 'geomatica') return; chip('Nuvola aerea', 'aerea', v => parti.geomatica.getObjectByName('aerea').visible = v); chipAzione(); });
  }
  if (st.modo === 'ar') chipPlastico();
  suggerisci(); legendaKpi();
}
// ------------------------------------------------------------------ Fisica Tecnica: infrarossi, flussi di calore, barra del tempo (fisica.js)
const NOMI_VETRI = ['Vetri: come sono', 'Vetri: vetrocamera', 'Vetri: basso-emissivi'];
function chipFisica() {
  const op = $('#opzioni'), F = FIS, S_ = F.stato;
  const nuovo = (k, fn, testo) => { if (op.querySelector(`[data-k=${k}]`)) return; const b = document.createElement('button'); b.dataset.k = k;
    b.onclick = () => { fn(); aggiornaFisica(); }; b.textContent = testo(); op.append(b); b.testo = testo; };
  // menu essenziale (scelta dell'utente, 16/12): facciata isolata, stratigrafia, stagione, interventi sì/no
  S_.ir = false;
  nuovo('f-isola', () => { const o = F.oggetto.v; if (!o.su) solleva(o); setTimeout(() => apriIsola(o), o.k > .9 ? 0 : 700); }, () => 'Isola la facciata');
  nuovo('f-strati', () => apriStrati(), () => 'Sezione termica');
  nuovo('f-stag', () => { F.vaiStagione(S_.stagione === 'inverno' ? 'estate' : 'inverno'); }, () => S_.stagione === 'inverno' ? 'Inverno' : 'Estate');
  nuovo('f-int', () => { F.interventi(!F.interventi()); }, () => F.interventi() ? 'Come sarebbe domani' : 'Com’è oggi');
}
function barraFisica(on) {
  let b = $('#ftempo');
  if (!b && on && false) {
    b = document.createElement('div'); b.id = 'ftempo';
    b.innerHTML = `<button class="play" aria-label="Avvia o ferma">▶</button>
      <div class="info"><b></b><span>anno tipo CTI · Torino</span></div>
      <div class="traccia"><canvas></canvas><input type="range" min="0" max="23.75" step=".25" aria-label="Ora del giorno"></div>`;
    document.body.append(b);
    b.querySelector('.play').onclick = () => { if (FIS) { FIS.suona(); aggiornaFisica(); } };
    b.querySelector('input').oninput = e => { if (FIS) { FIS.stato.ora = +e.target.value; FIS.cambia(); } };
  }
  if (b) b.hidden = true;                    // dal 16/12 sera niente barra dell'ora: ora più fredda o più calda dell'anno tipo
}
let ftGiorno = -1, inqF = null;
// all'apertura la vista si porta di fronte alla facciata principale (verso sud-sud-ovest), un po' dall'alto
function inquadraFisica(dt) {
  if (!inqF || st.modo !== 'anteprima' || !controls || volo.t < 1) return;
  inqF.da ??= camera.position.clone();
  inqF.t = Math.min(1, inqF.t + dt / 2.2);
  const o = FIS.oggetto.v, n3 = FIS.zona.n3;
  fuocoDi(o, _f);
  const dir = new THREE.Vector3(n3.x * .93, .2, n3.z * .93);          // davanti alla facciata dell'area 2, da fuori
  camera.position.lerpVectors(inqF.da, _f.clone().addScaledVector(dir, 120 * Math.max(1, 1.15 / camera.aspect)), ease(inqF.t));
  if (inqF.t >= 1) inqF = null;
}
function aggiornaFisica() {
  const F = FIS; if (!F || !F.stato.pronta) return;
  document.querySelectorAll('#opzioni [data-k^=f-]').forEach(b => { if (b.testo) b.textContent = b.testo(); }); legendaFisica();
  const b = $('#ftempo'); if (!b || b.hidden) return;
  b.querySelector('.play').textContent = F.stato.play ? '❚❚' : '▶';
  b.querySelector('.play').classList.toggle('on', F.stato.play);
  b.querySelector('.info b').textContent = F.etichetta();
  const r = b.querySelector('input'); if (document.activeElement !== r) r.value = F.stato.ora;
  const cv = b.querySelector('canvas'); if (!cv.clientWidth) return;
  if (cv.width !== cv.clientWidth * 2) { cv.width = cv.clientWidth * 2; cv.height = cv.clientHeight * 2; ftGiorno = -1; }
  const w = cv.width, h = cv.height, x = cv.getContext('2d'), D = F.dati(), d0 = Math.floor(F.stato.giorno) * 24;
  x.clearRect(0, 0, w, h);
  const v = [...Array(25).keys()].map(i => D.te10[Math.min(8759, d0 + i)] / 10), lo = Math.min(...v, 0) - 1, hi = Math.max(...v) + 1;
  const Y = t => h - 5 - (h - 10) * (t - lo) / (hi - lo);
  const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(251,155,6,.7)'); gr.addColorStop(1, 'rgba(120,28,109,.15)');
  x.beginPath(); x.moveTo(0, h); v.forEach((t, i) => x.lineTo(w * i / 24, Y(t))); x.lineTo(w, h); x.closePath(); x.fillStyle = gr; x.fill();
  x.strokeStyle = 'rgba(255,255,255,.3)'; x.setLineDash([6, 6]); x.beginPath(); x.moveTo(0, Y(0)); x.lineTo(w, Y(0)); x.stroke(); x.setLineDash([]);
}
function legendaFisica() {
  let l = $('#ft-legenda');
  if (st.materia !== 'fisica' || !FIS?.stato.pronta) { l?.remove(); return; }
  if (!l) { l = document.createElement('div'); l.id = 'ft-legenda'; $('#hud').append(l); }
  const chiave = FIS.stato.stagione + FIS.interventi();
  if (l.dataset.k === chiave) return; l.dataset.k = chiave;
  const ora = FIS.stato.stagione === 'inverno' ? 'l’ora più fredda' : 'l’ora più calda';
  l.innerHTML = `<b>Dispersioni di calore · facciata dell’area 2 (41,9 m)</b>
    <small>${FIS.riassunto()} · ${ora} dell’anno tipo CTI di Torino. Più sbuffi = più watt per m² (U·ΔT). Calcolo stazionario, senza sole e ponti termici · fonte: relazione E01–E03</small>`;
}
// ------------------------------------------------------------------ Informatica: barra del tempo e sollevamento
// barra in basso: ▶/❚❚, giorno e ora, cursore su tutto ottobre (con l'andamento delle presenze dei tre edifici
// disegnato dietro, fine settimana più scuri) e velocità
function barraTempo(on) {
  let b = $('#tempo');
  if (!b && on) {
    b = document.createElement('div'); b.id = 'tempo';
    b.innerHTML = `<button class="play" aria-label="Avvia o ferma">▶</button>
      <div class="info"><b></b><span>presenze misurate · ottobre 2026</span></div>
      <div class="traccia"><canvas></canvas><input type="range" min="0" max="2975" step="1" aria-label="Momento del mese"></div>
      <button class="sel nuovo" aria-label="Scegli un edificio o una colonnina da vedere da vicino"><span>Vedi da vicino</span></button>
      <div class="scelta" hidden></div>`;
    document.body.append(b);
    b.querySelector('.play').onclick = () => INF && INF.suona();
    b.querySelector('input').oninput = e => { if (INF) { INF.vai(+e.target.value); INF.aggiorna(0, true); } };
    b.querySelector('.sel').onclick = e => { if (inVicino()) { lasciaVicino(); return; } const l = b.querySelector('.scelta'); l.hidden = !l.hidden; e.currentTarget.classList.remove('nuovo'); chipSolleva(); };
  }
  if (b) b.hidden = !on || st.modo === 'visore';     // nel visore i comandi sono nel menu sulla mano
}
function aggiornaTempo() {
  const b = $('#tempo'); if (!b || !INF || b.hidden) return;
  const I = INF, D = I.dati();
  b.querySelector('.play').textContent = I.stato.play ? '❚❚' : '▶';
  b.querySelector('.play').classList.toggle('on', I.stato.play);
  b.querySelector('.info b').textContent = I.etichetta();
  if (!b.querySelector('.scelta').hidden) chipSolleva();
  const r = b.querySelector('input'); r.max = D.n - 1; if (document.activeElement !== r) r.value = Math.floor(I.stato.t);
  const cv = b.querySelector('canvas');
  if (!cv.dataset.ok && cv.clientWidth) {           // andamento del mese: somma dei tre edifici
    cv.width = cv.clientWidth * 2; cv.height = cv.clientHeight * 2; const x = cv.getContext('2d'), w = cv.width, h = cv.height;
    const tot = D.edifici[0].serie.map((_, i) => D.edifici.reduce((a, e) => a + e.serie[i], 0)), M = Math.max(...tot);
    for (let g = 0; g < 31; g++) { const d = I.data(g * 96).getDay(); if (d === 0 || d === 6) { x.fillStyle = 'rgba(255,255,255,.06)'; x.fillRect(w * g * 96 / D.n, 0, w * 96 / D.n, h); } }
    const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(139,92,246,.75)'); gr.addColorStop(1, 'rgba(139,92,246,.08)');
    x.beginPath(); x.moveTo(0, h); tot.forEach((v, i) => x.lineTo(w * i / (D.n - 1), h - (h - 4) * v / M)); x.lineTo(w, h); x.closePath(); x.fillStyle = gr; x.fill();
    cv.dataset.ok = 1;
  }
}
// scelta compatta sopra la barra del tempo: edifici e colonnine da sollevare (le colonnine sono troppo piccole da
// toccare sul plastico). Un tocco solleva, un secondo tocco rimette giù.
function chipSolleva() {
  const l = $('#tempo .scelta'); if (!l || !INF || st.materia !== 'informatica') return;
  const I = INF, tocc = I.toccabili(), su = tocc.find(o => o.su);
  $('#tempo .sel').classList.toggle('on', !!su || !l.hidden);
  $('#tempo .sel span').textContent = su ? 'Rimetti giù' : 'Vedi da vicino';
  if (l.hidden) return;
  // ogni voce: icona tonda del colore attuale, nome e stato (persone presenti / prese occupate), aggiornati col tempo
  const voce = (o, nome, sotto, tipo, col) => `<button data-i="${tocc.indexOf(o)}" class="${o.su ? 'on' : ''}"><i class="${tipo}" style="--c:${col}"></i>
    <span class="t"><b>${nome}</b><small>${sotto}</small></span></button>`;
  const ed = I.edifici.map(E => { const { v, colore } = I.livelloEdificio(E); return voce(E.o, E.e.nome.replace('Centro Culturale ', ''), `${v} persone`, 'ed', colore); });
  const co = I.colonnine.map(C => { const p = I.statoParole(C); return voce(C.o, C.c.codice.slice(-3) + ' · ' + I.nomeBreve(C), `${p.parola} ${p.n}/${p.N}`, 'co', p.colore); });
  l.innerHTML = `<p>Tocca per sollevarlo e guardarlo da vicino</p><span>Edifici</span>${ed.join('')}<span>Colonnine di ricarica</span>${co.join('')}`;
  l.querySelectorAll('button').forEach(b => b.onclick = () => { const o = tocc[+b.dataset.i]; o.su ? lasciaVicino() : vediDaVicino(o); l.hidden = true; chipSolleva(); });
}
// ------------------------------------------------------------------ Informatica: «vedi da vicino» (15/12)
// Edificio o colonnina: si solleva (gli altri si nascondono) e in anteprima la camera lo inquadra da vicino, dall'alto
// a circa 40°; «Rimetti giù» lo riabbassa e riporta la vista dov'era. In AR lo si guarda muovendo il telefono.
const vic = { salva: null, segui: false, seguiT: 0 };
const inVicino = () => !!INF?.toccabili().find(o => o.su);
function vediDaVicino(o) {
  if (!INF) return;
  solleva(o);
  if (st.modo === 'anteprima') { vic.salva ??= { p: camera.position.clone(), t: controls.target.clone() }; vic.segui = o; vic.seguiT = 0; }
  chipSolleva();
}
function lasciaVicino() {
  const su = INF?.toccabili().find(o => o.su);
  if (su) { abbassa(su); if (st.modo === 'anteprima' && vic.salva) { vic.segui = false; voloCamera(vic.salva.p, vic.salva.t, 1.4); } }
  vic.salva = null; chipSolleva();
}
const _g = new THREE.Vector3(), _d = new THREE.Vector3();
function seguiEdificio(dt) {
  const o = vic.segui; if (!o || !o.su) { vic.segui = false; return; }
  vic.seguiT += dt; if (vic.seguiT > 2.6) { vic.segui = false; return; }
  fuocoDi(o, _g); const R = INF.raggioDi(o) * o.pivot.scale.x;
  _d.copy(camera.position).sub(controls.target); _d.y = 0; if (_d.lengthSq() < 1e-6) _d.set(0, 0, 1); _d.normalize();
  _d.multiplyScalar(Math.cos(.7)).add(new THREE.Vector3(0, Math.sin(.7), 0));
  const dist = Math.max(controls.minDistance * 1.5, R / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.1);
  camera.position.lerp(_g.clone().addScaledVector(_d, dist), 1 - Math.exp(-dt * 3));
}
// volo della camera della scena (anteprima)
const fly = { t: 1, dur: 1.4, p0: new THREE.Vector3(), p1: new THREE.Vector3(), t0: new THREE.Vector3(), t1: new THREE.Vector3() };
function voloCamera(p, t, dur = 1.6) { fly.p0.copy(camera.position); fly.t0.copy(controls.target); fly.p1.copy(p); fly.t1.copy(t); fly.t = 0; fly.dur = dur; }
function passoVicino(dt) {
  if (st.modo !== 'anteprima') return;
  if (fly.t < 1) {
    fly.t = Math.min(1, fly.t + dt / fly.dur); const e = ease(fly.t);
    camera.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.t0, fly.t1, e);
  } else if (vic.segui) seguiEdificio(dt);
}

// transizione tra le materie: un'icona animata della materia che «ti porta» nel suo mondo
const ICONE = {
  geomatica: `<svg viewBox="0 0 120 120"><g class="scan"><path d="M20 92 Q60 20 100 92" /><path d="M34 92 Q60 42 86 92" /><path d="M48 92 Q60 62 72 92" /></g>
    <g class="punti">${Array.from({ length: 26 }, (_, i) => `<circle cx="${18 + (i * 37) % 86}" cy="${70 + ((i * 53) % 26)}" r="2.2" style="animation-delay:${(i * .035).toFixed(2)}s"/>`).join('')}</g>
    <path class="drone" d="M48 26h24M60 26v8M44 22h8M68 22h8" /></svg>`,
  modellazione: `<svg viewBox="0 0 120 120"><g class="blocchi"><path d="M30 86 L60 100 L90 86 L90 70 L60 84 L30 70Z" style="animation-delay:.0s"/>
    <path d="M30 66 L60 80 L90 66 L90 50 L60 64 L30 50Z" style="animation-delay:.18s"/><path d="M38 46 L60 56 L82 46 L60 34Z" style="animation-delay:.36s"/></g>
    <path class="filo" d="M30 70 L30 50 L60 36 L90 50 L90 70 M60 64 L60 84 M38 46 L60 24 L82 46" /></svg>`,
  informatica: `<svg viewBox="0 0 120 120"><g class="rete"><path d="M60 60 L24 34 M60 60 L96 30 M60 60 L22 88 M60 60 L98 90 M60 60 L60 16 M24 34 L60 16 L96 30 M22 88 L98 90" /></g>
    <g class="nodi"><circle cx="60" cy="60" r="8"/><circle cx="24" cy="34" r="5"/><circle cx="96" cy="30" r="5"/><circle cx="22" cy="88" r="5"/><circle cx="98" cy="90" r="5"/><circle cx="60" cy="16" r="5"/></g>
    <g class="impulsi"><circle r="3"><animateMotion dur=".9s" repeatCount="indefinite" path="M24 34 L60 60"/></circle><circle r="3"><animateMotion dur=".9s" begin=".3s" repeatCount="indefinite" path="M98 90 L60 60"/></circle>
    <circle r="3"><animateMotion dur=".9s" begin=".15s" repeatCount="indefinite" path="M60 60 L96 30"/></circle><circle r="3"><animateMotion dur=".9s" begin=".45s" repeatCount="indefinite" path="M60 60 L22 88"/></circle></g></svg>`,
};
ICONE.fisica = `<svg viewBox="0 0 120 120"><g class="term"><rect x="52" y="14" width="16" height="62" rx="8"/><circle cx="60" cy="86" r="16"/><rect class="mercurio" x="57" y="32" width="6" height="52" rx="3"/></g>
  <g class="onde"><path d="M24 98 Q30 88 24 78 T24 58"/><path d="M96 98 Q102 88 96 78 T96 58"/><path d="M36 104 Q42 94 36 84 T36 64"/><path d="M84 104 Q90 94 84 84 T84 64"/></g></svg>`;
const SOTTOTITOLI = { geomatica: 'rilievo · nuvole di punti', modellazione: 'BIM · LOD 3 · KPI', informatica: 'sensori · dati nel tempo', fisica: 'infrarossi · flussi di calore' };
function transizione(m) {                    // solo quando l'utente cambia materia (pulsanti in basso)
  if (m === st.materia) return;
  document.querySelector('#transizione')?.remove();
  const d = document.createElement('div'); d.id = 'transizione'; d.dataset.m = m;
  d.innerHTML = `<div class="icona">${ICONE[m]}</div><h2>${m[0].toUpperCase() + m.slice(1)}</h2><p>${SOTTOTITOLI[m]}</p>`;
  document.body.append(d);
  setTimeout(() => d.classList.add('via'), 1150);
  setTimeout(() => d.remove(), 1700);
}
// prova senza stampa: in AR il plastico si può mostrare bianco invece che come maschera invisibile
function plasticoVirtuale(v) {
  plastico.traverse(o => { if (o.isMesh) { o.material = v ? matBianco : occlusore; o.renderOrder = v ? 0 : -1; } });
}

// ------------------------------------------------------------------ KPI sulle masse (Modellazione: telefono, iPad e visore)
// dati/kpi.json (kpi_ar.py): ogni massa del modello urbano con K01–K04. Dal 15/12 ci sono anche le tre masse della
// caserma (edifici 138, 147, 151, segnate «cas»): con un KPI acceso il modello LOD 3 si nasconde e la caserma è
// colorata come gli altri edifici.
const KPI = { dati: null, mesh: null, k: null, prom: null, cambio: null };
function caricaKpi() {
  return KPI.prom ??= (async () => {
    KPI.dati = await (await fetch(dato('kpi.json'))).json();
    const geos = [];
    KPI.dati.masse.forEach((m, i) => {
      for (const r of m.anelli) {
        const g = new THREE.ExtrudeGeometry(new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x, y))), { depth: m.h - S.base + .1, bevelEnabled: false });
        g.rotateX(-Math.PI / 2); g.translate(0, S.base, 0);
        const gi = g.index ? g.toNonIndexed() : g;
        gi.setAttribute('massa', new THREE.Float32BufferAttribute(new Array(gi.attributes.position.count).fill(i), 1));
        geos.push(gi);
      }
    });
    const g = unisci(geos); g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
    KPI.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, transparent: true, opacity: .92,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    KPI.mesh.name = 'kpi'; KPI.mesh.castShadow = true; KPI.mesh.visible = false;
    parti.modellazione.add(KPI.mesh);
    return KPI;
  })();
}
function classeKpi(v) { let c = KPI.dati.classi[0]; for (const k of KPI.dati.classi) if (v >= k.da) c = k; return c; }
function coloraKpi() {
  if (!KPI.mesh || !KPI.k) return;
  const ms = KPI.mesh.geometry.attributes.massa.array, col = KPI.mesh.geometry.attributes.color, c = new THREE.Color();
  for (let i = 0; i < ms.length; i++) {
    const v = KPI.dati.masse[ms[i]].kpi[KPI.k];
    if (v) c.set('#' + classeKpi(v[0]).rgb).convertSRGBToLinear(); else c.setRGB(.6, .6, .6);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
}
async function mostraKpi(k) {
  KPI.k = k || null;
  if (KPI.k) { await caricaKpi(); if (KPI.k !== (k || null)) return; coloraKpi(); }
  if (KPI.mesh) KPI.mesh.visible = !!KPI.k;
  if (cas) { if (KPI.k && cas.su) abbassa(cas); cas.radice.visible = !KPI.k; }
  legendaKpi();
  if (KPI.cambio) KPI.cambio(KPI.k);
}
// nome e valori della massa toccata (per la scheda del visore e la riga di stato del telefono)
function kpiDiMassa(i) {
  const m = KPI.dati.masse[i];
  const nome = m.cas ? 'Caserma COMALA · edificio ' + m.n : /^\d+$/.test(m.n) ? 'Edificio ' + m.n : m.n;
  return { nome, m };
}
const NOMI_KPI_BREVI = { K01: 'Caldo estivo', K02: 'Mobilità elettrica', K03: 'Vulnerabilità sociale', K04: 'Accessibilità' };
// telefono e iPad: un pulsante che passa K01 → K02 → K03 → K04 → spento, legenda delle classi in basso
function chipKpi() {
  const op = $('#opzioni'); if (op.querySelector('[data-k=kpi]')) return;
  const b = document.createElement('button'); b.dataset.k = 'kpi';
  b.onclick = () => { const l = ['K01', 'K02', 'K03', 'K04', null]; mostraKpi(l[(l.indexOf(KPI.k) + 1) % l.length]); };
  op.append(b); legendaKpi();
}
function legendaKpi() {
  const b = $('#opzioni [data-k=kpi]');
  if (b) { b.textContent = KPI.k ? KPI.k + ' · ' + NOMI_KPI_BREVI[KPI.k] : 'KPI sulle masse'; b.classList.toggle('on', !!KPI.k); }
  let l = $('#kpi-legenda');
  const on = !!KPI.k && st.materia === 'modellazione' && st.modo && st.modo !== 'visore';
  if (!l && on) { l = document.createElement('div'); l.id = 'kpi-legenda'; ($('#hud') || document.body).append(l); }
  if (!l) return;
  l.hidden = !on; if (!on) return;
  l.innerHTML = `<b>${KPI.k} · ${KPI.dati.nomi[KPI.k]}</b><div>${KPI.dati.classi.map(c => `<span style="--c:#${c.rgb}">${c.nome}</span>`).join('')}</div>`;
  $('#stato span').textContent = 'Tocca un edificio per leggere il suo valore';
}
function chipPlastico() {
  const op = $('#opzioni'); if (op.querySelector('[data-k=virtuale]')) return;
  const b = document.createElement('button'); b.textContent = 'Plastico virtuale'; b.dataset.k = 'virtuale';
  b.classList.toggle('on', st.virtuale);
  b.onclick = () => { st.virtuale = !st.virtuale; b.classList.toggle('on', st.virtuale); plasticoVirtuale(st.virtuale); };
  op.prepend(b);
  const al = document.createElement('button'); al.textContent = 'Allinea'; al.dataset.k = 'allinea';
  al.onclick = () => mostraAllinea($('#allinea').hidden);
  op.prepend(al);
}
function suggerisci() {
  if (!st.modo) return;
  const t = { modellazione: 'Tocca la caserma per sollevarla', geomatica: 'Tocca la caserma: si solleva con la nuvola della facciata dell’area 2',
    informatica: 'Premi ▶ e guarda la giornata: tocca un edificio o una colonnina per sollevarlo',
    fisica: 'Tocca un elemento della caserma: tipo, trasmittanza, flusso e fonte' }[st.materia];
  if (agganciato || st.modo === 'anteprima') $('#stato span').textContent = t;
}

// ------------------------------------------------------------------ sollevamento, rotazione, esploso
function solleva(o) { if (o === cas && KPI.k) mostraKpi(null);   // con i KPI la caserma è una massa: per sollevarla si spengono
  sollevabili.forEach(x => x !== o && x.su && abbassa(x)); o.su = true; o.ricompatta = null; o.fascio.visible = true;
  $('#ruota').value = 0; $('#zoom').value = 1; o.rot = 0; o.zoom = 1; o.tilt = 0; o.vel = 0;
  // pannello piccolo in basso a sinistra, solo per l'esploso della caserma (per rimetterla c'è il pulsante a destra)
  if (o === cas) bordiVisibili(true); $('#pannello').hidden = o !== cas; $('#riga-esploso').hidden = o !== cas; aggiornaAzione();
  $('#stato span').textContent = INF && st.materia === 'informatica' ? INF.nomeDi(o) + ' · tocca «Rimetti» per riabbassarlo' : 'Resta ferma: girale intorno · trascina la sfera al centro per alzarla'; }
function abbassa(o) {
  $('#pannello').hidden = true;
  // caserma esplosa: prima i piani si ricompattano (1,2 s), poi scende sul plastico
  const esp = +$('#esploso').value;
  if (o === cas && o.su && esp > .01) { o.ricompatta = { da: esp, t: 0 }; aggiornaAzione(); return; }
  o.su = false; o.ricompatta = null; $('#esploso').value = 0; aggiornaAzione(); suggerisci();
  if (st.materia === 'informatica') chipSolleva();
}
$('#ruota').oninput = e => { const o = attivo(); if (o) { o.rot = +e.target.value * Math.PI / 180; o.vel = 0; } };
$('#zoom').oninput = e => { const o = attivo(); if (o) o.zoom = +e.target.value; };
// pulsante «Solleva …» tra le opzioni, così non serve centrare il tocco sull'oggetto
const oggettoMat = () => st.materia === 'modellazione' ? cas : st.materia === 'fisica' ? FIS?.oggetto.v : nuvF;
function aggiornaAzione() {
  const b = $('#opzioni [data-k=azione]'); if (!b) return;
  const o = oggettoMat();
  b.classList.toggle('giu', !!(o?.su && !o.ricompatta));
  b.textContent = (o?.su && !o.ricompatta ? 'Rimetti ' : 'Solleva ') + (st.materia === 'geomatica' ? 'caserma e nuvola' : 'la caserma');
  // con l'oggetto sollevato compare «Isola …»: la vista a pagina intera solo dell'oggetto
  let i = $('#opzioni [data-k=isola]');
  if (o?.su && !o.ricompatta && o !== FIS?.oggetto.v) {
    if (!i) { i = document.createElement('button'); i.dataset.k = 'isola'; i.className = 'azione'; i.onclick = () => apriIsola(attivo()); b.after(i); }
    i.textContent = o === nuvF ? 'Isola la facciata' : 'Isola la caserma';
  } else if (i) i.remove();
}
function chipAzione() {
  const op = $('#opzioni'); if (op.querySelector('[data-k=azione]')) return;
  const b = document.createElement('button'); b.dataset.k = 'azione'; b.className = 'azione';
  b.onclick = () => { const o = oggettoMat(); if (!o) return; o.su ? abbassa(o) : solleva(o); };
  op.append(b); aggiornaAzione();
}
$('#giu').onclick = () => sollevabili.forEach(o => o.su && abbassa(o));
const _dx = new THREE.Vector3(), _qm = new THREE.Quaternion(), _qy = new THREE.Quaternion();
function animaSollevabili(dt) {
  for (const o of sollevabili) {
    if (o.ricompatta) {                    // l'esploso si richiude piano, poi la caserma torna sul plastico
      const r = o.ricompatta; r.t = Math.min(1, r.t + dt / 1.2);
      $('#esploso').value = r.da * (1 - ease(r.t));
      if (r.t >= 1) { o.ricompatta = null; o.su = false; $('#esploso').value = 0; aggiornaAzione(); }
    }
    const esp = +$('#esploso').value;
    o.k = THREE.MathUtils.clamp(o.k + (o.su ? dt : -dt) / 1.1, 0, 1);
    const e = ease(o.k);
    o.pivot.position.y = e * o.alza;
    const sc = 1 + e * (o.scala * o.zoom - 1);
    o.pivot.scale.setScalar(sc);
    if (o.su && !dita.size && Math.abs(o.vel || 0) > .01) {        // inerzia dopo il gesto
      o.rot += o.vel * dt; o.vel *= Math.pow(.04, dt); aggiornaCursori(o);
    }
    // inclinazione attorno all'asse orizzontale che va da sinistra a destra sullo schermo
    _dx.set(1, 0, 0).applyQuaternion(camera.quaternion);
    mondo.getWorldQuaternion(_qm).invert(); _dx.applyQuaternion(_qm); _dx.y = 0;
    if (_dx.lengthSq() < 1e-6) _dx.set(1, 0, 0); _dx.normalize();
    o.pivot.quaternion.setFromAxisAngle(_dx, (o.tilt || 0) * e).multiply(_qy.setFromAxisAngle(_y, o.rot * e));
    o.fascio.scale.set(1, Math.max(.001, e * o.alza), 1);
    o.fascio.visible = o.k > 0 && !o.senzaFascio;
    if (o.su || o.k > 0) holoU.a.value = e;
    if (o === cas) {
      matBordi.opacity = .35 * e;
      strati.forEach((s, i) => s && (s.position.y = (o.su ? esp : 0) * i * 10 * e));
      if (o.k === 0 && !o.su) bordiVisibili(false);
    }
    if (o === nuvF) { o.contenuto.visible = o.k > 0; o.punti.material.size = o.punti.userData.dim * (1 + e * .4) * kPunti(); }
    passoManiglia(o);
    if (o.k === 0 && !o.su) { o.rot = 0; o.zoom = 1; o.tilt = 0; o.vel = 0; o.alza = o.alza0; }
  }
  // modello virtuale: con un oggetto sollevato la vista gira attorno al SUO centro (per la nuvola: il centro della
  // facciata dell'area 2), non al centro del plastico; lo zoom non sposta più il centro (zoomToCursor spento)
  if (controls && st.modo === 'anteprima' && !isola.attivo && volo.t >= 1) {
    const o = sollevabili.find(x => x.su || x.k > 0);
    if (o) {
      controls.target.lerp(fuocoDi(o, _f), 1 - Math.exp(-dt * 5)); controls.zoomToCursor = false;
    } else controls.zoomToCursor = true;
  }
}
const _f = new THREE.Vector3();
function fuocoDi(o, out) {               // centro dell'oggetto (coordinate del contenuto) portato nel mondo
  if (!o.fLoc) {
    o.pivot.updateMatrixWorld(true);
    const b = o === nuvF ? o.punti.geometry.boundingBox.clone() : new THREE.Box3().setFromObject(o.contenuto)
      .applyMatrix4(o.contenuto.matrixWorld.clone().invert());
    o.fLoc = b.getCenter(new THREE.Vector3()); o.rLoc = b.getSize(new THREE.Vector3()).length() / 2;
  }
  o.pivot.updateMatrixWorld(true);
  return out.copy(o.fLoc).applyMatrix4(o.contenuto.matrixWorld);
}

// ------------------------------------------------------------------ tocchi
const ray = new THREE.Raycaster(); ray.params.Points.threshold = .5;
const dita = new Map(); let partenza = null;
function suTocco(x, y) {
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
  if (st.materia === 'modellazione' && KPI.k && KPI.mesh?.visible) {      // KPI accesi: il tocco legge il valore della massa
    const h = ray.intersectObject(KPI.mesh, false)[0];
    if (h) { const { nome, m } = kpiDiMassa(KPI.mesh.geometry.attributes.massa.array[h.face.a]), v = m.kpi[KPI.k];
      $('#stato span').textContent = nome + ' · ' + KPI.k + ' ' + (v ? v[0].toFixed(2).replace('.', ',') + ' · ' + classeKpi(v[0]).nome : 'nessun valore');
      return true; }
  }
  if (st.materia === 'modellazione' && cas && cas.radice.visible) {
    if (ray.intersectObject(cas.pivot, true).some(h => h.object.isMesh && h.object.visible)) { if (!cas.su) solleva(cas); return true; }
  }
  if (st.materia === 'fisica' && FIS?.stato.pronta) {
    const o = FIS.oggetto.v, h = ray.intersectObject(o.pivot, true).find(h => h.object.isMesh && h.object.visible && h.object.userData.cl);
    if (h) { if (!o.su) solleva(o); else $('#stato span').textContent = FIS.leggi(h.object); return true; }
  }
  if (st.materia === 'informatica' && INF) {
    const l = INF.visibili(), h = ray.intersectObjects(l.map(o => o.pivot), true).find(h => h.object.isMesh && h.object.visible);
    if (h) { const o = l.find(o => risaleA(h.object, o.pivot)); if (o && !o.su) vediDaVicino(o); return !!o; }
  }
  if (st.materia === 'geomatica' && nuvF) {
    const h = ray.intersectObjects(parti.geomatica.children.filter(o => o.userData.tocca), false);
    if (h.length) { if (!nuvF.su) solleva(nuvF); return true; }
  }
  return false;
}
function attivo() { return sollevabili.find(o => o.su); }
const risaleA = (o, p) => { for (let x = o; x; x = x.parent) if (x === p) return true; return false; };
// Tocchi sull'oggetto sollevato (pensati per telefono e iPad):
//  un dito  -> ruota (di lato) e inclina (su e giù), con un po' di inerzia quando si lascia;
//  due dita -> girano l'oggetto come una manopola e lo ingrandiscono col pizzico.
// Nel modello virtuale, se il tocco parte fuori dall'oggetto si muove la vista (orbita, pizzico = zoom).
function toccaOggetto(o, x, y) {         // il dito prende l'oggetto se lo tocca, con 24 px di tolleranza
  const r = renderer.domElement.getBoundingClientRect(), v = new THREE.Vector2();
  for (const [ox, oy] of [[0, 0], [24, 0], [-24, 0], [0, 24], [0, -24]]) {
    v.set(((x + ox - r.left) / r.width) * 2 - 1, -((y + oy - r.top) / r.height) * 2 + 1); ray.setFromCamera(v, camera);
    if (ray.intersectObject(o.pivot, true).some(h => (h.object.isMesh || h.object.isPoints) && h.object.visible)) return true;
  }
  return false;
}
const gesto = { oggetto: false, ang: 0, dist: 0, alza: null };
const angDita = () => { const [a, b] = [...dita.values()]; return Math.atan2(b.y - a.y, b.x - a.x); };
const distDita = () => { const [a, b] = [...dita.values()]; return Math.hypot(b.x - a.x, b.y - a.y); };
function aggiornaCursori(o) {
  const g = THREE.MathUtils.euclideanModulo(o.rot + Math.PI, Math.PI * 2) - Math.PI;
  $('#ruota').value = Math.round(g * 180 / Math.PI); $('#zoom').value = o.zoom;
}
function eventi(el) {
  el.addEventListener('pointerdown', e => {
    dita.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const o = attivo();
    if (dita.size === 1) {
      partenza = { x: e.clientX, y: e.clientY, t: performance.now() };
      // l'oggetto sollevato resta FERMO (scelta dell'utente, 14/12): le dita muovono solo la vista (girare intorno, zoom)
      gesto.oggetto = false;
      if (o) o.vel = 0;
    }
    if (dita.size === 1 && o?.man?.visible) {          // dito sulla maniglia: alza o abbassa in verticale
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      if (ray.intersectObject(o.man, true).length) {
        o.man.getWorldPosition(_mw); const dist = _mw.distanceTo(camera.getWorldPosition(_mc));
        const k = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / r.height / o.radice.getWorldScale(_ms).y;
        gesto.alza = { o, y: e.clientY, a0: o.alza, k }; partenza = null; if (controls) controls.enabled = false;
      }
    }
    if (dita.size === 2 && gesto.oggetto) { gesto.ang = angDita(); gesto.dist = distDita(); }
    if (gesto.oggetto && controls) controls.enabled = false;
  });
  el.addEventListener('pointermove', e => {
    if (!dita.has(e.pointerId)) return;
    const prec = dita.get(e.pointerId); dita.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesto.alza) { const g = gesto.alza; g.o.alza = THREE.MathUtils.clamp(g.a0 + (g.y - e.clientY) * g.k, g.o.alza0 * .3, 1000); return; }
    const o = attivo(); if (!o || !gesto.oggetto) return;
    if (dita.size === 1) {
      const dx = e.clientX - prec.x, dy = e.clientY - prec.y, k = 6 / Math.max(innerWidth, 600);   // stesso gesto, stessa rotazione su ogni schermo
      o.rot += dx * k; o.vel = dx * k / Math.max(e.timeStamp - (prec.t || e.timeStamp - 16), 8) * 1000;
      o.tilt = THREE.MathUtils.clamp((o.tilt || 0) + dy * k, -.6, .6);
      dita.get(e.pointerId).t = e.timeStamp;
    } else if (dita.size === 2) {
      const a = angDita(), d = distDita();
      let da = a - gesto.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      o.rot -= da; o.zoom = THREE.MathUtils.clamp(o.zoom * d / (gesto.dist || d), .5, 2.5);
      gesto.ang = a; gesto.dist = d; o.vel = 0;
    }
    aggiornaCursori(o);
  });
  const fine = e => {
    dita.delete(e.pointerId);
    if (partenza && dita.size === 0 && Math.hypot(e.clientX - partenza.x, e.clientY - partenza.y) < 10 && performance.now() - partenza.t < 450) suTocco(e.clientX, e.clientY);
    if (dita.size === 1 && gesto.oggetto) { const o = attivo(); if (o) o.vel = 0; }
    if (dita.size === 0) { if (controls) controls.enabled = true; gesto.oggetto = false; gesto.alza = null; }
  };
  el.addEventListener('pointerup', fine); el.addEventListener('pointercancel', fine);
}

function passo(dt = Math.min(orologio.getDelta(), .1)) {
  nFoto++;
  if (S) { muoviTraffico(dt); animaSollevabili(dt); animaIntro(dt); if (INF && st.materia === 'informatica') INF.aggiorna(dt); if (FIS && st.materia === 'fisica') { FIS.aggiorna(dt); inquadraFisica(dt); } if (entrata.t < 1) { entrata.t = Math.min(1, entrata.t + dt / entrata.durata[entrata.m]); applicaEntrata(); } }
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
  preparaAllinea();
  eventi(renderer.domElement); eventi(document.querySelector('#ar'));

  const Rwc = new THREE.Matrix4(), Rcw = new THREE.Matrix4(), M = new THREE.Matrix4(), stima = new THREE.Matrix4();
  const P = new THREE.Vector3(), Q = new THREE.Quaternion(), K = new THREE.Vector3();          // stima filtrata
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), k = new THREE.Vector3();
  const pm = new THREE.Vector3(), qm = new THREE.Quaternion(), km = new THREE.Vector3();
  let haStima = false, perso = 0, tPerso = 0; const a1 = new THREE.Quaternion();
  const vis = [], zA = new THREE.Vector3(), pA = new THREE.Vector3();
  const filtro = { t: performance.now(), v: new THREE.Vector3(), vNuova: new THREE.Vector3(), pPrec: new THREE.Vector3() };
  // iPad girato (orizzontale <-> verticale): cambia l'inquadratura, quindi si riparte dalla posa dei marker e si riallinea
  addEventListener('resize', () => { haStima = false; auto.fatti = 0; auto.buoni = 0; auto.lento = false; auto.prossimo = performance.now() + 800; });
  // correzione di ogni marker (fogli del tappetino uniti a mano: un marker può essere spostato di qualche mm).
  // Si impara da sola quando se ne vedono due insieme e resta salvata nel telefono.
  const cal = S.marker.map(() => ({ x: 0, y: 0, r: 0 }));
  try { const v = JSON.parse(localStorage.getItem('comala-marker') || 'null'); if (v?.length === cal.length) v.forEach((c, i) => Object.assign(cal[i], c)); } catch (e) {}
  const calM = cal.map(() => new THREE.Matrix4());
  const faiCalM = i => { const m = S.marker[i], c = cal[i];
    calM[i].makeTranslation(m.x + c.x, 0, -m.y - c.y).multiply(new THREE.Matrix4().makeRotationY(c.r)).multiply(new THREE.Matrix4().makeTranslation(-m.x, 0, m.y)); };
  cal.forEach((c, i) => faiCalM(i));
  const Mi = new THREE.Matrix4(), Mm = new THREE.Matrix4(), E = new THREE.Matrix4(), tE = new THREE.Vector3(), qE = new THREE.Quaternion(), sE = new THREE.Vector3(), eY = new THREE.Euler();
  let salvaCal = 0;
  function impara(vis, pm, qm, km) {
    const buoni = vis.filter(v => v.fronte > .35); if (buoni.length < 2) return;
    Mm.compose(pm, qm, km);
    for (const v of buoni) {
      // scarto tra la posa data da questo marker e la media, nel sistema del plastico (mm), attorno al marker
      const m = S.marker[v.i];
      E.copy(Mi.compose(v.p, v.q, v.k).invert()).multiply(Mm);
      E.premultiply(new THREE.Matrix4().makeTranslation(-m.x, 0, m.y)).multiply(new THREE.Matrix4().makeTranslation(m.x, 0, -m.y));
      E.decompose(tE, qE, sE); eY.setFromQuaternion(qE, 'YXZ');
      const c = cal[v.i], g = .02;
      c.x = THREE.MathUtils.clamp(c.x + g * tE.x, -8, 8); c.y = THREE.MathUtils.clamp(c.y - g * tE.z, -8, 8); c.r = THREE.MathUtils.clamp(c.r + g * eY.y, -.035, .035);
    }
    // la media delle correzioni resta zero: l'insieme non scivola (la posizione assoluta la dà l'allineamento automatico)
    const mx = cal.reduce((s, c) => s + c.x, 0) / cal.length, my = cal.reduce((s, c) => s + c.y, 0) / cal.length, mr = cal.reduce((s, c) => s + c.r, 0) / cal.length;
    cal.forEach((c, i) => { c.x -= mx; c.y -= my; c.r -= mr; faiCalM(i); });
    if (performance.now() > salvaCal) { salvaCal = performance.now() + 3000; try { localStorage.setItem('comala-marker', JSON.stringify(cal)); } catch (e) {} }
  }
  renderer.setAnimationLoop(() => {
    const conGiro = !!giro.q && !giro.no;
    if (conGiro) { Rwc.makeRotationFromQuaternion(giro.q); Rcw.copy(Rwc).invert(); } else { Rwc.identity(); Rcw.identity(); }
    // misura: media PESATA dei marker visibili, nel riferimento fisso. Un marker visto di fronte e da vicino dà una
    // posa precisa, uno visto di sbieco o lontano no: girando intorno al plastico contano di più quelli buoni.
    let n = 0, Wt = 0; vis.length = 0;
    anc.forEach((a, i) => {
      if (!a.group.visible) return;
      M.multiplyMatrices(Rwc, a.group.matrix).multiply(off[i]).multiply(calM[i]).decompose(p, q, k);
      zA.setFromMatrixColumn(a.group.matrix, 2).normalize(); pA.setFromMatrixPosition(a.group.matrix);
      const fronte = Math.max(.06, -zA.dot(pA.clone().normalize())), w = fronte * fronte / Math.max(pA.length(), 1e-3);
      vis.push({ i, p: p.clone(), q: q.clone(), k: k.clone(), fronte });
      if (n === 0) { pm.copy(p); qm.copy(q); km.copy(k); }
      else { const f = w / (Wt + w); pm.lerp(p, f); qm.slerp(q, f); km.lerp(k, f); }
      Wt += w; n++;
    });
    if (n >= 2) impara(vis, pm, qm, km);
    if (n && giro.q && !giro.no) {     // autocontrollo: col giroscopio giusto la misura nel riferimento fisso cambia meno
      const i = anc.findIndex(a => a.group.visible); a1.setFromRotationMatrix(anc[i].group.matrix);
      if (giro.qG) { giro.eG += qm.angleTo(giro.qG); giro.eC += a1.angleTo(giro.qC); }
      giro.qG = (giro.qG || new THREE.Quaternion()).copy(qm); giro.qC = (giro.qC || new THREE.Quaternion()).copy(a1);
      if (giro.eC > .8) { if (giro.eG > .6 * giro.eC) { giro.no = true; haStima = false; console.warn('giroscopio escluso'); } giro.eG = giro.eC = 0; }
    } else if (giro.qG) giro.qG = null;
    if (n) {
      const mm = pm.distanceTo(P) / Math.max(K.x, 1e-6), ang = Q.angleTo(qm);   // scarto in mm del plastico e in radianti
      const ora = performance.now(), dt = THREE.MathUtils.clamp((ora - filtro.t) / 1000, 1 / 120, .1); filtro.t = ora;
      if (!haStima || mm > 120 || ang > .5) { P.copy(pm); Q.copy(qm); K.copy(km); haStima = true; filtro.v.set(0, 0, 0); filtro.pPrec.copy(pm); }
      else {
        // filtro adattivo (tipo «One Euro»): da fermi liscia molto (niente tremolio), quando si cammina intorno al
        // plastico la velocità stimata alza la frequenza di taglio e il modello segue subito, senza restare indietro
        filtro.vNuova.copy(pm).sub(filtro.pPrec).divideScalar(dt); filtro.pPrec.copy(pm);
        filtro.v.lerp(filtro.vNuova, 1 - Math.exp(-dt * 2 * Math.PI * 1.0));
        const vel = filtro.v.length() / Math.max(K.x, 1e-6);                  // mm/s del plastico rispetto al telefono
        const fc = (conGiro ? .25 : .9) + .08 * vel, a = 1 - Math.exp(-dt * 2 * Math.PI * fc);
        // rotazione: col giroscopio l'orientamento del plastico nel riferimento fisso non cambia camminando
        const ar = conGiro ? THREE.MathUtils.clamp(.03 + ang * .5, .03, .5) : THREE.MathUtils.clamp(a + ang * .8, .08, .7);
        P.lerp(pm, a); Q.slerp(qm, ar); K.lerp(km, Math.min(a, .1));
      }
      // telefono fermo (stima che non si muove) -> allineamento automatico, qualche volta dopo ogni aggancio
      { // fermo = il marker si muove poco rispetto alla fotocamera (fotogramma e posa coincidono)
        const i = anc.findIndex(a => a.group.visible), lato = S.marker[i].lato;
        const v = new THREE.Vector3().setFromMatrixPosition(anc[i].group.matrix), sp = auto.vPrec ? v.distanceTo(auto.vPrec) * lato : 99;
        auto.fermo = (auto.iPrec === i && sp < .6) ? auto.fermo + 1 : 0; auto.vPrec = v; auto.iPrec = i;
      }
      if (auto.fermo > 12 && (auto.lento || auto.fatti < 8) && performance.now() > auto.prossimo && haStima) {
        auto.prossimo = performance.now() + (auto.lento ? 15000 : 1500);
        const M0 = new THREE.Matrix4().multiplyMatrices(Rcw, new THREE.Matrix4().compose(P, Q, K));
        try { provaAllineamento(mind.video, M0); } catch (e) { console.warn('allineamento automatico', e); auto.fatti = 99; auto.lento = false; }
      }
      perso = 0; tPerso = performance.now();
      if (!agganciato) { agganciato = true; $('#stato').classList.add('ok'); suggerisci(); avviaIntro(); }
    } else perso++;
    // senza marker: con il giroscopio il modello resta fermo per 8 s, senza giroscopio per circa 1 s
    const tieni = conGiro ? performance.now() - tPerso < 8000 : perso < 45;
    if (haStima && tieni) {
      stima.compose(P, Q, K); mondo.matrix.multiplyMatrices(Rcw, stima).multiply(corrM); mondo.matrixWorldNeedsUpdate = true; mondo.visible = true;
      if (n === 0 && agganciato) $('#stato span').textContent = 'Inquadra di nuovo un marker per riallineare';
      else if (n && $('#stato span').textContent.startsWith('Inquadra')) suggerisci();
    } else if (agganciato || (haStima && !tieni)) {
      agganciato = false; haStima = false; mondo.visible = false; auto.fatti = 0; auto.buoni = 0; auto.lento = false; $('#stato').classList.remove('ok');   // il plastico può essere stato spostato: si riallinea
      $('#stato span').textContent = 'Inquadra uno dei marker intorno al plastico';
    }
    passo(); renderer.render(scene, camera);
  });
}

// ------------------------------------------------------------------ allineamento fine al plastico stampato (solo AR)
// Piccole correzioni (stampa un po' ritirata, tappetino non perfetto): spostamento 0,5 mm, rotazione 0,2°, scala 0,2 %,
// quota 0,2 mm. Restano salvate nel telefono (solo comodità: senza salvataggio si riparte da zero).
const corr = { x: 0, y: 0, z: 0, r: 0, k: 1 }, corrM = new THREE.Matrix4();
try { Object.assign(corr, JSON.parse(localStorage.getItem('comala-allinea') || '{}')); } catch (e) {}
function aggiornaCorr() {
  matCorr(corr, corrM);
  const v = $('#allinea-val');
  if (v) v.textContent = `x ${corr.x.toFixed(1)} mm · y ${corr.y.toFixed(1)} mm · rotazione ${corr.r.toFixed(1)}° · scala ${(corr.k * 100).toFixed(1)} % · quota ${corr.z.toFixed(1)} mm`;
  try { localStorage.setItem('comala-allinea', JSON.stringify(corr)); } catch (e) {}
}
function mostraAllinea(on) {
  $('#allinea').hidden = !on;
  if (spigoli) { spigoli.visible = on || intro.t < 1; if (on) { introU.r.value = 1e6; introU.a.value = 2.5; } }
  $('#opzioni [data-k=allinea]')?.classList.toggle('on', on);
}
function preparaAllinea() {
  aggiornaCorr();
  $('#allinea').addEventListener('click', e => {
    const a = e.target.closest('button')?.dataset.a; if (!a) return;
    const passi = { x: .5, y: .5, r: .2, k: .002, z: .2 };
    if (a === 'zero') Object.assign(corr, { x: 0, y: 0, z: 0, r: 0, k: 1 });
    else if (a === 'fatto') return mostraAllinea(false);
    else if (a === 'auto') { auto.fatti = 0; auto.buoni = 0; auto.lento = false; auto.prossimo = 0; $('#stato span').textContent = 'Allineamento automatico: tieni fermo il telefono'; return; }
    else { const c = a[0], s = a[1] === '+' ? 1 : -1; corr[c] = +(corr[c] + s * passi[c]).toFixed(4); }
    aggiornaCorr();
  });
}

// ------------------------------------------------------------------ allineamento automatico (AR)
// A telefono fermo si prende un fotogramma della fotocamera, se ne ricavano i contorni (bordi delle masse stampate) e
// si cerca la piccola correzione (spostamento, rotazione, scala) che fa cadere gli spigoli del modello sui contorni
// veri. Si ripete qualche volta e si applica a metà ogni volta, così una misura sbagliata non sposta tutto.
const auto = { punti: null, cv: null, g: null, prossimo: 0, fatti: 0, fermo: 0, buoni: 0 };
function matCorr(c, out = new THREE.Matrix4()) {
  const cx = S.W / 2, cz = -S.H / 2;
  return out.makeTranslation(cx + c.x, c.z, cz - c.y).multiply(new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(c.r)))
    .multiply(new THREE.Matrix4().makeScale(c.k, c.k, c.k)).multiply(new THREE.Matrix4().makeTranslation(-cx, 0, -cz));
}
function puntiSpigoli() {               // punti ogni 1,5 mm sugli spigoli delle masse stampate, con la direzione dello spigolo
  const a = spigoli.geometry.attributes.position, out = [];
  for (let i = 0; i < a.count; i += 2) {
    const x0 = a.getX(i), y0 = a.getY(i), z0 = a.getZ(i), x1 = a.getX(i + 1), y1 = a.getY(i + 1), z1 = a.getZ(i + 1);
    const L = Math.hypot(x1 - x0, y1 - y0, z1 - z0); if (L < .5) continue;
    const n = Math.max(1, Math.round(L / 1.5)), d = [(x1 - x0) / L, (y1 - y0) / L, (z1 - z0) / L];
    for (let j = 0; j < n; j++) { const t = (j + .5) / n; out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, ...d]); }
  }
  for (let i = out.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [out[i], out[j]] = [out[j], out[i]]; }
  return new Float32Array(out.slice(0, 3500).flat());
}
const NB = 6;                            // classi di orientamento dei contorni (30° l'una)
function mappaDistanze(src, sw, sh, w, h, maschera) {   // contorni del fotogramma (Sobel) dentro la sagoma del plastico,
  // divisi per orientamento, e per ogni classe la distanza di ogni pixel dal contorno più vicino con quell'orientamento
  if (!auto.cv) { auto.cv = document.createElement('canvas'); auto.g = auto.cv.getContext('2d', { willReadFrequently: true }); }
  auto.cv.width = w; auto.cv.height = h; auto.g.drawImage(src, 0, 0, w, h);
  const px = auto.g.getImageData(0, 0, w, h).data, gr = new Float32Array(w * h), mag = new Float32Array(w * h), ori = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) gr[i] = .299 * px[4 * i] + .587 * px[4 * i + 1] + .114 * px[4 * i + 2];
  const ist = new Uint32Array(256);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (!maschera[i]) continue;
    const gx = gr[i - w + 1] + 2 * gr[i + 1] + gr[i + w + 1] - gr[i - w - 1] - 2 * gr[i - 1] - gr[i + w - 1];
    const gy = gr[i + w - 1] + 2 * gr[i + w] + gr[i + w + 1] - gr[i - w - 1] - 2 * gr[i - w] - gr[i - w + 1];
    mag[i] = Math.min(255, Math.hypot(gx, gy) / 4); ist[mag[i] | 0]++;
    let t = Math.atan2(gy, gx); if (t < 0) t += Math.PI; ori[i] = Math.min(NB - 1, (t / Math.PI * NB) | 0);
  }
  const dentro = maschera.reduce((a, b) => a + b, 0);
  let soglia = 255, conta = 0; while (soglia > 8 && conta < dentro * .12) conta += ist[soglia--];   // il 12 % più marcato
  // non-massimi soppressi in modo semplice: un pixel è contorno se è più marcato dei vicini lungo il gradiente
  const INF = 1e4, d = Array.from({ length: NB }, () => new Float32Array(w * h).fill(INF));
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; if (mag[i] <= soglia) continue;
    const t = (ori[i] + .5) / NB * Math.PI, dx = Math.round(Math.cos(t)), dy = Math.round(Math.sin(t));
    if (mag[i] < mag[i + dy * w + dx] || mag[i] < mag[i - dy * w - dx]) continue;
    const o = ori[i];
    d[o][i] = 0; d[(o + 1) % NB][i] = 0; d[(o + NB - 1) % NB][i] = 0;          // tolleranza di ±30°
  }
  for (const D of d) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (x) D[i] = Math.min(D[i], D[i - 1] + 1); if (y) D[i] = Math.min(D[i], D[i - w] + 1, x ? D[i - w - 1] + 1.4 : INF, x < w - 1 ? D[i - w + 1] + 1.4 : INF); }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (x < w - 1) D[i] = Math.min(D[i], D[i + 1] + 1); if (y < h - 1) D[i] = Math.min(D[i], D[i + w] + 1, x < w - 1 ? D[i + w + 1] + 1.4 : INF, x ? D[i + w - 1] + 1.4 : INF); }
  }
  return { d, w, h };
}
let rtProf, scenaProf, gruppoProf;
function profonditaPlastico(Mp, sorgente, w, h, rett, tela) {
  // la tela 3D e l'immagine della fotocamera possono avere inquadrature diverse: si rende la profondità con la stessa
  // camera e la si legge nelle coordinate dell'immagine
  if (!scenaProf) {
    scenaProf = new THREE.Scene(); gruppoProf = new THREE.Group(); gruppoProf.matrixAutoUpdate = false; scenaProf.add(gruppoProf);
    const md = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    plastico.traverse(o => { if (o.isMesh) gruppoProf.add(new THREE.Mesh(o.geometry, md)); });
  }
  const W = Math.round(tela.width / 2), H = Math.round(tela.height / 2);
  if (!rtProf || rtProf.width !== W || rtProf.height !== H) { rtProf?.dispose(); rtProf = new THREE.WebGLRenderTarget(W, H); }
  gruppoProf.matrix.copy(Mp); gruppoProf.matrixWorldNeedsUpdate = true; scenaProf.updateMatrixWorld(true);
  const prima = renderer.getRenderTarget(), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
  renderer.setRenderTarget(rtProf); renderer.setClearColor(0xffffff, 1); renderer.clear(); renderer.render(scenaProf, camera);
  renderer.setRenderTarget(prima); renderer.setClearColor(cc, ca);   // in AR lo sfondo deve restare trasparente (si vede la fotocamera)
  const buf = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(rtProf, 0, 0, W, H, buf);
  const d = new Float32Array(w * h).fill(1), maschera = new Uint8Array(w * h);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const cx = rett.left + (u + .5) / w * rett.width, cy = rett.top + (v + .5) / h * rett.height;      // pixel dell'immagine -> schermo
    const X = Math.floor((cx - tela.left) / tela.width * W), Y = H - 1 - Math.floor((cy - tela.top) / tela.height * H);
    if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    const k = (Y * W + X) * 4;
    // RGBADepthPacking di three.js: profondità = r/256^3 + g/256^2 + b/256 + a (valori 0..1, con 255/256)
    const dd = (buf[k] * 1 / (256 * 256 * 256) + buf[k + 1] / (256 * 256) + buf[k + 2] / 256 + buf[k + 3]) / 255 * (255 / 256) ;
    if (buf[k] === 255 && buf[k + 1] === 255 && buf[k + 2] === 255 && buf[k + 3] === 255) continue;   // sfondo
    d[v * w + u] = dd;
  }
  // maschera: sagoma del plastico allargata di 3 pixel
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) if (d[v * w + u] < 1)
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const vv = v + a, uu = u + b; if (vv >= 0 && uu >= 0 && vv < h && uu < w) maschera[vv * w + uu] = 1; }
  return { d, maschera };
}
// sorgente = video della fotocamera (o tela), rett = dove sta sullo schermo; M0 = posizione del plastico senza correzione
function stimaAllineamento(sorgente, sw, sh, rett, M0) {
  if (!auto.punti) auto.punti = puntiSpigoli();
  const w = 400, h = Math.round(w * sh / sw), tela = renderer.domElement.getBoundingClientRect();
  camera.updateMatrixWorld();
  const PV = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), T = new THREE.Matrix4(), C = new THREE.Matrix4();
  // profondità del plastico vista dalla fotocamera (posa attuale), alla risoluzione della mappa: serve a sapere quali
  // spigoli si vedono davvero e dove cercare i contorni (non sui marker, sul tappetino o sul tavolo)
  const Mp = new THREE.Matrix4().multiplyMatrices(M0, matCorr(corr, C));
  const prof = profonditaPlastico(Mp, sorgente, w, h, rett, tela);
  const dm = mappaDistanze(sorgente, sw, sh, w, h, prof.maschera);
  const P = auto.punti, CAP = 4, vis = new Uint8Array(P.length / 6);
  { // spigoli visibili alla posa attuale (test di profondità con 1 % di tolleranza)
    const e = T.multiplyMatrices(PV, Mp).elements, n0 = camera.near, f0 = camera.far, lin = d => n0 * f0 / (f0 - d * (f0 - n0));
    for (let i = 0, j = 0; i < P.length; i += 6, j++) {
      const x = P[i], y = P[i + 1], z = P[i + 2], ww = e[3] * x + e[7] * y + e[11] * z + e[15]; if (ww <= 0) continue;
      const nx = (e[0] * x + e[4] * y + e[8] * z + e[12]) / ww, ny = (e[1] * x + e[5] * y + e[9] * z + e[13]) / ww, nz = (e[2] * x + e[6] * y + e[10] * z + e[14]) / ww;
      const u = (((tela.left + (nx + 1) / 2 * tela.width) - rett.left) / rett.width * w) | 0, v = (((tela.top + (1 - ny) / 2 * tela.height) - rett.top) / rett.height * h) | 0;
      if (u < 1 || v < 1 || u >= w - 1 || v >= h - 1) continue;
      let ds = 1; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) ds = Math.max(ds === 1 ? 0 : ds, prof.d[(v + a) * w + u + b]);
      const dp = nz * .5 + .5, lp = lin(dp), ls = lin(ds);
      if (lp - ls < lp * .01) vis[j] = 1;
    }
  }
  const costo = c => {
    const e = T.multiplyMatrices(PV, M0).multiply(matCorr(c, C)).elements; let s = 0, n = 0;
    const pr = (x, y, z) => { const w0 = e[3] * x + e[7] * y + e[11] * z + e[15]; if (w0 <= 0) return null;
      const nx = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w0, ny = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w0;
      return [((tela.left + (nx + 1) / 2 * tela.width) - rett.left) / rett.width * dm.w, ((tela.top + (1 - ny) / 2 * tela.height) - rett.top) / rett.height * dm.h]; };
    for (let i = 0, j = 0; i < P.length; i += 6, j++) {
      if (!vis[j]) continue;
      const a = pr(P[i], P[i + 1], P[i + 2]), b = pr(P[i] + P[i + 3], P[i + 1] + P[i + 4], P[i + 2] + P[i + 5]); if (!a || !b) continue;
      const u = a[0] | 0, v = a[1] | 0;
      if (u < 2 || v < 2 || u >= dm.w - 2 || v >= dm.h - 2) continue;
      // direzione del gradiente atteso = perpendicolare allo spigolo proiettato
      let t = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2; t = ((t % Math.PI) + Math.PI) % Math.PI;
      s += Math.min(dm.d[Math.min(NB - 1, (t / Math.PI * NB) | 0)][v * dm.w + u], CAP); n++;
    }
    return n > 250 ? s / n : Infinity;
  };
  if (auto.debug) {                       // solo per le prove: cosa vede l'algoritmo
    const e = T.multiplyMatrices(PV, M0).multiply(matCorr(corr, C)).elements, pts = [];
    for (let i = 0, j = 0; i < P.length; i += 6, j++) {
      const x = P[i], y = P[i + 1], z = P[i + 2], w0 = e[3] * x + e[7] * y + e[11] * z + e[15]; if (w0 <= 0) continue;
      const nx = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w0, ny = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w0;
      pts.push([((tela.left + (nx + 1) / 2 * tela.width) - rett.left) / rett.width * dm.w, ((tela.top + (1 - ny) / 2 * tela.height) - rett.top) / rett.height * dm.h, vis[j]]);
    }
    auto.dbg = { dm, pts, prof };
  }
  const inizio = { ...corr }, c0 = costo(inizio);
  let best = { ...inizio }, cb = c0;
  const passi = { x: 2, y: 2, r: .6, k: .006 }, lim = { x: 10, y: 10, r: 4 };
  for (let liv = 0; liv < 5; liv++) {
    for (let giri = 0, meglio = true; meglio && giri < 6; giri++) {
      meglio = false;
      for (const p of ['x', 'y', 'r', 'k']) for (const s of [1, -1]) {
        const c = { ...best }; c[p] += s * passi[p];
        if (p === 'k' ? Math.abs(c.k - 1) > .04 : Math.abs(c[p]) > lim[p]) continue;
        const v = costo(c); if (v < cb - 1e-4) { cb = v; best = c; meglio = true; }
      }
    }
    for (const p in passi) passi[p] /= 2;
  }
  return { ok: isFinite(c0) && cb < c0 * .96, prima: c0, dopo: cb, corr: best };
}
function provaAllineamento(video, M0) {
  if (!video?.videoWidth) return;
  const r = stimaAllineamento(video, video.videoWidth, video.videoHeight, video.getBoundingClientRect(), M0);
  auto.fatti++;
  if (!r.ok) return;
  const salto = Math.hypot(r.corr.x - corr.x, r.corr.y - corr.y) + Math.abs(r.corr.r - corr.r) * 3 + Math.abs(r.corr.k - corr.k) * 300;
  for (const p of ['x', 'y', 'r', 'k']) corr[p] += (r.corr[p] - corr[p]) * .6;
  aggiornaCorr();
  auto.buoni = salto < .6 ? auto.buoni + 1 : 0;
  if (auto.buoni >= 2) {                 // allineato: da qui solo un controllo ogni 15 s (anche girando intorno al plastico)
    if (!auto.lento) { $('#stato span').textContent = 'Allineato al plastico'; setTimeout(suggerisci, 2500); }
    auto.lento = true; auto.fatti = 0; auto.buoni = 0;
  }
}

// ------------------------------------------------------------------ modello virtuale (senza plastico e senza fotocamera)
// Il plastico stampato è ricostruito in 3D, bianco, appoggiato sul tappetino dei marker sopra un tavolo:
// serve a vedere grafica, animazioni e materie prima di avere la stampa. La parte AR non cambia.
function legno() {                       // venatura del tavolo disegnata su un canvas (nessuna immagine esterna)
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const g = c.getContext('2d');
  g.fillStyle = '#8d6a4b'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 90; i++) {
    const y = Math.random() * 512, a = .03 + Math.random() * .07;
    g.strokeStyle = Math.random() < .5 ? `rgba(60,38,20,${a})` : `rgba(190,150,110,${a})`; g.lineWidth = 1 + Math.random() * 4;
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin(x / 90 + i) * 5);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const tour = { attivo: false, t: 0, i: -1 };
// giro automatico: ogni passo = [durata in s, azione]
const passiGiro = [
  [4, () => impostaMateria('modellazione')],
  [3.5, () => solleva(cas)],
  [3, () => { giroEsploso = 1; }],
  [3, () => { giroEsploso = 0; }],
  [2, () => abbassa(cas)],
  [4.5, () => impostaMateria('geomatica')],
  [5, () => nuvF && solleva(nuvF)],
  [2, () => nuvF && abbassa(nuvF)],
  [4, () => impostaMateria('informatica')],
  [6, () => impostaMateria('fisica')],
];
let giroEsploso = null;
function avviaGiro(on) {
  tour.attivo = on; tour.t = 0; tour.i = -1; giroEsploso = null;
  controls.autoRotate = on;
  const b = $('#opzioni [data-k=giro]'); if (b) { b.classList.toggle('on', on); b.textContent = on ? 'Ferma il giro' : 'Giro automatico'; }
}
function passoGiro(dt) {
  if (!tour.attivo) return;
  tour.t -= dt;
  if (tour.t <= 0) { tour.i = (tour.i + 1) % passiGiro.length; const [d, f] = passiGiro[tour.i]; tour.t = d; f(); chipVirtuali(); }
  if (giroEsploso !== null) {            // l'esploso si apre e si chiude piano, come col cursore
    const e = $('#esploso'); e.value = THREE.MathUtils.clamp(+e.value + Math.sign(giroEsploso - e.value) * dt * .6, 0, 1);
  }
}
function chipVirtuali() {                // pulsanti propri del modello virtuale, in cima alle opzioni
  const op = $('#opzioni');
  if (!op.querySelector('[data-k=giro]')) {
    const b = document.createElement('button'); b.dataset.k = 'giro'; b.textContent = tour.attivo ? 'Ferma il giro' : 'Giro automatico';
    b.classList.toggle('on', tour.attivo); b.onclick = () => avviaGiro(!tour.attivo); op.prepend(b);
  }
  if (!op.querySelector('[data-k=vista]')) {
    const b = document.createElement('button'); b.dataset.k = 'vista'; b.textContent = 'Rimetti la vista';
    b.onclick = () => { volo.da.copy(camera.position); volo.t = 0; }; op.querySelector('[data-k=giro]').after(b);
  }
}
function mostraGesti() {             // promemoria dei gesti, sparisce da solo o al primo tocco
  const d = document.createElement('div'); d.id = 'gesti';
  const touch = matchMedia('(pointer: coarse)').matches;
  d.innerHTML = touch
    ? '<b>Un dito</b> gira intorno · <b>due dita</b> spostano · <b>pizzico</b> zoom<br><b>Tocca la caserma</b> per sollevarla: resta ferma, girale intorno e avvicinati'
    : '<b>Trascina</b> per girare intorno · <b>tasto destro</b> per spostare · <b>rotella</b> per lo zoom<br><b>Clic sulla caserma</b> per sollevarla: resta ferma, girale intorno e avvicinati';
  $('#hud').append(d);
  const via = () => { d.classList.add('via'); setTimeout(() => d.remove(), 600); };
  setTimeout(via, 7000); addEventListener('pointerdown', via, { once: true });
}
// menu di destra riducibile (richiesta dell'utente, 14/12): la scelta resta salvata nel dispositivo
function riduciMenu(r) {
  $('#opzioni').classList.toggle('ridotto', r); $('#riduci').classList.toggle('chiuso', r);
  $('#riduci').setAttribute('aria-label', r ? 'Apri il menu' : 'Riduci il menu');
  try { localStorage.setItem('comala-menu-ridotto', r ? '1' : ''); } catch (e) {}
}
$('#riduci').onclick = () => riduciMenu(!$('#opzioni').classList.contains('ridotto'));
try { if (localStorage.getItem('comala-menu-ridotto')) riduciMenu(true); } catch (e) {}
// anche la barra Esploso si riduce a una pastiglia (richiesta dell'utente, 14/12)
function riduciEsploso(r) {
  $('#pannello').classList.toggle('ridotto', r); $('#riduci-esploso').textContent = r ? 'Esploso ▸' : 'Esploso ◂';
  $('#riduci-esploso').setAttribute('aria-label', r ? 'Apri la barra Esploso' : 'Riduci la barra Esploso');
  try { localStorage.setItem('comala-esploso-ridotto', r ? '1' : ''); } catch (e) {}
}
$('#riduci-esploso').onclick = () => riduciEsploso(!$('#pannello').classList.contains('ridotto'));
try { if (localStorage.getItem('comala-esploso-ridotto')) riduciEsploso(true); } catch (e) {}
// ------------------------------------------------------------------ vista isolata (richiesta dell'utente, 14/12)
// L'oggetto sollevato si apre in una pagina a schermo intero, da solo, con una vista propria che gira attorno al suo
// centro. Entrata: la vista si avvicina all'oggetto («entra nel COMALA») e la pagina si dissolve sopra; uscita: la vista
// si allontana e si torna al plastico. Funziona uguale nel modello virtuale e in AR (in AR il plastico resta sotto).
const isola = { attivo: false, o: null, fase: null, t: 0, el: null, r: null, sc: null, cam: null, ctl: null, gr: null, strati: [],
                da: new THREE.Vector3(), cen: new THREE.Vector3(), dir: new THREE.Vector3(), R: 1, salva: null, anim: 0 };
function apriIsola(o) {
  if (!o || isola.attivo) return;
  if (typeof tour !== 'undefined' && tour.attivo) avviaGiro(false);
  isola.attivo = true; isola.o = o; isola.fase = 'entra'; isola.t = 0;
  fuocoDi(o, _f);
  const pagina = document.createElement('div'); pagina.id = 'isola';
  pagina.innerHTML = `<div class="barra"><button class="torna">‹ Torna al plastico</button><span>${o === cas ? 'Caserma · modello LOD 3' : fisO(o) ? 'Facciata dell’area 2 · dispersioni di calore' : 'Facciata dell’area 2 · nuvola di punti'}</span></div>
    ${fisO(o) ? `<div class="esp fis"><button data-f="stag" type="button"></button><button data-f="int" type="button"></button><button data-f="strati" type="button">Sezione termica</button></div><p class="riass"></p>`
      : o === cas
      ? '<div class="esp"><button class="rid" type="button">Esploso ◂</button><input data-r="esp" type="range" min="0" max="1" step="0.01" aria-label="Esploso"></div>'
      : '<div class="esp"><button class="rid" type="button">Punti ◂</button><input data-r="punti" type="range" min="0.08" max="0.6" step="0.01" value="0.22" aria-label="Dimensione dei punti"><button class="muro on" type="button">Muro</button></div>'}
    <p class="aiuto">Un dito gira intorno · pizzico zoom · due dita inclinano</p>`;
  document.body.append(pagina); isola.el = pagina;
  // vista propria
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(3e6 / (innerWidth * innerHeight)))); r.setSize(innerWidth, innerHeight);
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; r.localClippingEnabled = true; pagina.prepend(r.domElement); isola.r = r;
  const sc = new THREE.Scene(); isola.sc = sc;
  sc.add(new THREE.HemisphereLight(0xffffff, 0x6b6152, 1.5));
  const l = new THREE.DirectionalLight(0xffffff, 2.3); l.position.set(-.6, 1, .5); sc.add(l);
  const l2 = new THREE.DirectionalLight(0xbfd8ff, .6); l2.position.set(.7, .3, -.8); sc.add(l2);
  // contenuto: stesse geometrie dell'oggetto (nessuna copia dei dati), coordinate del modello
  const gr = new THREE.Group(); isola.gr = gr; isola.strati = [];
  const bordi = new THREE.LineBasicMaterial({ color: 0x2a2622, transparent: true, opacity: .28 });
  if (fisO(o)) gr.add(FIS.contenutoIsola());
  else if (o === cas) {
    strati.forEach((s, i) => { if (!s) return; const g = new THREE.Group(); g.userData.i = i;
      s.children.forEach(m => { const n = new THREE.Mesh(m.geometry, m.userData.arch); n.add(new THREE.LineSegments(m.userData.bordi.geometry, bordi)); g.add(n); });
      gr.add(g); isola.strati.push(g); });
  } else {
    // della caserma resta solo il pezzo dietro la facciata (scatola attorno alla nuvola), così non la copre
    const b = o.punti.geometry.boundingBox.clone().expandByVector(new THREE.Vector3(5, 0, 5)); b.min.y = -1; b.max.y += 3;
    b.translate(o.fLoc.clone().negate());
    const piani = [[1, 0, 0, -b.min.x], [-1, 0, 0, b.max.x], [0, 1, 0, -b.min.y], [0, -1, 0, b.max.y], [0, 0, 1, -b.min.z], [0, 0, -1, b.max.z]]
      .map(([x, y, z, c]) => new THREE.Plane(new THREE.Vector3(x, y, z), c));
    const neutro = new THREE.MeshStandardMaterial({ color: 0xe9e6df, roughness: .9, flatShading: true, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3,
      clippingPlanes: piani, side: THREE.DoubleSide });
    isola.muro = [];
    strati.forEach(s => s && s.children.forEach(m => { const n = new THREE.Mesh(m.geometry, neutro); isola.muro.push(n); gr.add(n); }));
    isola.punti = new THREE.Points(o.punti.geometry, new THREE.PointsMaterial({ size: .22, vertexColors: true })); gr.add(isola.punti);
  }
  gr.position.copy(o.fLoc).negate(); sc.add(gr);                       // centro dell'oggetto = origine della vista
  const R = fisO(o) ? 25 * Math.max(1, .9 / (innerWidth / innerHeight)) : Math.max(o.rLoc, 5); isola.R = R;
  const cam = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, R / 50, R * 40); isola.cam = cam;
  // stessa direzione da cui lo si guardava: l'entrata è continua
  const camW = camera.getWorldPosition(new THREE.Vector3()), qm = mondo.getWorldQuaternion(new THREE.Quaternion()).invert();
  isola.dir.copy(camW).sub(_f).applyQuaternion(qm).normalize(); if (isola.dir.y < .15) { isola.dir.y = .15; isola.dir.normalize(); }
  if (o === nuvF) {                        // facciata: si parte di fronte alla nuvola (normale al muro, verso l'esterno)
    const P = o.punti.geometry.attributes.position.array, c = o.fLoc; let xx = 0, zz = 0, xz = 0;
    for (let i = 0; i < P.length; i += 30) { const dx = P[i] - c.x, dz = P[i + 2] - c.z; xx += dx * dx; zz += dz * dz; xz += dx * dz; }
    const a = .5 * Math.atan2(2 * xz, xx - zz), n = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));   // perpendicolare all'asse principale
    const cc = new THREE.Vector3(S.caserma.centro[0], 0, -S.caserma.centro[1]).sub(c); if (n.dot(cc) > 0) n.negate();
    isola.dir.copy(n).multiplyScalar(.9).add(new THREE.Vector3(0, .42, 0)).normalize();
  }
  if (fisO(o)) { const n = FIS.zona.n3; isola.dir.set(n.x * .95, .2, n.z * .95).normalize(); }   // di fronte alla facciata, da fuori
  isola.dist = R / Math.sin(THREE.MathUtils.degToRad(17.5)) * .72;
  cam.position.copy(isola.dir).multiplyScalar(isola.dist * 2.4);
  const ctl = new OrbitControls(cam, r.domElement); isola.ctl = ctl;
  ctl.enableDamping = true; ctl.dampingFactor = .08; ctl.enablePan = false; ctl.rotateSpeed = .7;
  ctl.minDistance = R * .35; ctl.maxDistance = R * 5; ctl.minPolarAngle = .05; ctl.maxPolarAngle = Math.PI * .8;
  ctl.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
  ctl.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  ctl.autoRotateSpeed = .8; ctl.enabled = false;
  r.domElement.addEventListener('pointerdown', () => { ctl.autoRotate = false; }, { once: true });
  // comandi della pagina
  pagina.querySelector('.torna').onclick = chiudiIsola;
  const esp = pagina.querySelector('[data-r=esp]'); if (esp) esp.value = $('#esploso').value;
  // barra in basso, uguale a quella dell'Esploso: si riduce a una pastiglia (stessa scelta salvata)
  const barra = pagina.querySelector('.esp'), rid = barra.querySelector('.rid'), nome = o === cas ? 'Esploso' : 'Punti';
  if (rid) {
  const riduci = v => { barra.classList.toggle('ridotto', v); rid.textContent = nome + (v ? ' ▸' : ' ◂');
    try { localStorage.setItem('comala-esploso-ridotto', v ? '1' : ''); } catch (e) {} };
  rid.onclick = () => riduci(!barra.classList.contains('ridotto'));
  try { if (localStorage.getItem('comala-esploso-ridotto')) riduci(true); } catch (e) {}
  }
  if (fisO(o)) {                         // Fisica: stagione, interventi, stratigrafia; sotto, il bilancio del tratto
    const agg = () => { barra.querySelector('[data-f=stag]').textContent = FIS.stato.stagione === 'inverno' ? 'Inverno' : 'Estate';
      barra.querySelector('[data-f=int]').textContent = FIS.interventi() ? 'Come sarebbe domani' : 'Com’è oggi';
      pagina.querySelector('.riass').textContent = FIS.riassunto(); aggiornaFisica(); };
    barra.querySelector('[data-f=stag]').onclick = () => { FIS.vaiStagione(FIS.stato.stagione === 'inverno' ? 'estate' : 'inverno'); agg(); };
    barra.querySelector('[data-f=int]').onclick = () => { FIS.interventi(!FIS.interventi()); agg(); };
    barra.querySelector('[data-f=strati]').onclick = () => apriStrati();
    agg(); FIS.vista.cam = cam; FIS.vista.h = r.domElement.height;
  }
  // facciata: dimensione dei punti e muro della caserma acceso/spento
  const pt = pagina.querySelector('[data-r=punti]'); if (pt) pt.oninput = () => isola.punti.material.size = +pt.value;
  const mu = pagina.querySelector('.muro'); if (mu) mu.onclick = () => { const on = !mu.classList.contains('on'); mu.classList.toggle('on', on); isola.muro.forEach(m => m.visible = on); };
  // modello virtuale: la vista principale intanto si avvicina all'oggetto
  if (st.modo === 'anteprima') {
    isola.salva = { pos: camera.position.clone(), tgt: controls.target.clone() };
    isola.da.copy(camera.position); controls.enabled = false;
  }
  isola.onResize = () => { cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); r.setSize(innerWidth, innerHeight); if (fisO(o)) FIS.vista.h = r.domElement.height; };
  addEventListener('resize', isola.onResize);
  isola.prima = performance.now();
  r.setAnimationLoop(passoIsola);
}
function fisO(o) { return !!(FIS && o && o === FIS.oggetto.v); }
// sezione della parete (Fisica, 17/12): la vista «entra» nella facciata dell'area 2 e si mette in sezione; sotto, una
// scena 3D a grandezza vera (fisica.js, sezione3D): interno inventato a sinistra, esterno a destra, strati in scala.
let strPag = null;
const sz = { t: 0, fase: null, r: null, sc: null, cam: null, ctl: null, el: null, da: null, cDa: null, base: null, salva: null, prima: 0 };
function apriStrati() {
  if (!FIS?.stato.pronta || strPag) return;
  const p = document.createElement('div'); p.id = 'strati';
  p.innerHTML = `<div class="barra"><button class="torna" type="button">‹ Esci dalla sezione</button><span>Parete MLP01 · facciata dell’area 2 · tocca uno strato per i suoi dati</span></div>
    <div class="scheda"><div class="temp"><span class="ti"><i>θi</i><b></b></span><span class="dt"><i>ΔT</i><b></b></span><span class="te"><i>θe</i><b></b></span></div>
      <b class="num"></b><span class="cosa"></span><span class="form"></span><span class="conf"></span></div>
    <div class="disegno" hidden><button class="chiudi" type="button" aria-label="Chiudi">✕</button><canvas></canvas></div>
    <div class="comandi">
      <div class="seg"><button data-s="oggi" type="button">Com’è oggi</button><button data-s="domani" type="button">Come sarebbe domani</button></div>
      <div class="seg"><button data-s="muro" type="button">Muro pieno</button><button data-s="fin" type="button">Con finestra</button></div>
      <div class="seg"><button data-s="inv" type="button">Inverno</button><button data-s="est" type="button">Estate</button></div>
      <button data-s="esp" type="button" class="solo">Esplodi gli strati</button>
      <button data-s="strat" type="button" class="solo">Stratigrafia</button>
    </div><p class="fonte"></p>`;
  document.body.append(p); strPag = p; sz.el = p;
  const r = new THREE.WebGLRenderer({ antialias: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(3e6 / (innerWidth * innerHeight)))); r.setSize(innerWidth, innerHeight);
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  p.prepend(r.domElement); sz.r = r;
  const sc = new THREE.Scene(); sz.sc = sc;
  sc.add(new THREE.HemisphereLight(0xffffff, 0x8a7f70, 1.3));
  const sole = new THREE.DirectionalLight(0xfff1dc, 2.2); sole.position.set(9, 10, 5); sole.castShadow = true;
  sole.shadow.mapSize.set(1024, 1024); Object.assign(sole.shadow.camera, { left: -10, right: 10, top: 8, bottom: -4, far: 40 }); sc.add(sole);
  sc.add(FIS.sezione3D({ palco: false }));
  const cam = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, .05, 300); sz.cam = cam;
  const ctl = new OrbitControls(cam, r.domElement); sz.ctl = ctl;
  Object.assign(ctl, { enableDamping: true, dampingFactor: .08, enablePan: false, rotateSpeed: .6, minDistance: 2, maxDistance: 18,
    minPolarAngle: .5, maxPolarAngle: 1.62, minAzimuthAngle: -1.25, maxAzimuthAngle: 1.25, enabled: false });
  ctl.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
  // percorso della vista: da fuori, davanti alla facciata, si gira fino a guardare il taglio
  sz.tg = new THREE.Vector3(-.1, 1.9, -1.4);
  const lontano = innerWidth / innerHeight < 1 ? 1.75 : 1;
  sz.pA = new THREE.Vector3(9.5, 2.3, -1.4); sz.pB = new THREE.Vector3(-.2, 2.4, 7.4 * lontano);
  ctl.target.copy(sz.tg); cam.position.copy(sz.pA);
  // comandi
  const agg = () => {
    const s = FIS.testoSezione(), d = FIS.interventi(), q = (k, v) => p.querySelector(`[data-s=${k}]`).classList.toggle('on', v);
    q('oggi', !d); q('domani', d); q('muro', !FIS.sez.finestra); q('fin', FIS.sez.finestra);
    q('inv', FIS.stato.stagione === 'inverno'); q('est', FIS.stato.stagione === 'estate'); q('esp', FIS.sezione.esploso);
    p.querySelector('[data-s=esp]').textContent = FIS.sezione.esploso ? 'Ricomponi gli strati' : 'Esplodi gli strati';
    p.querySelector('.num').textContent = s.num; p.querySelector('.cosa').textContent = s.cosa; p.querySelector('.conf').textContent = s.conf;
    p.querySelector('.ti b').textContent = s.ti; p.querySelector('.te b').textContent = s.te; p.querySelector('.dt b').textContent = s.dt; p.querySelector('.form').textContent = s.formula;
    const caldoI = FIS.stato.stagione === 'inverno'; p.querySelector('.ti b').style.color = caldoI ? '#fbbf77' : '#93c5fd'; p.querySelector('.te b').style.color = caldoI ? '#93c5fd' : '#fbbf77';
    q('strat', !p.querySelector('.disegno').hidden);
    p.querySelector('.fonte').textContent = s.fonte; aggiornaFisica();
  };
  const az = { oggi: () => FIS.interventi(false), domani: () => FIS.interventi(true), muro: () => FIS.sez.finestra = false, fin: () => FIS.sez.finestra = true,
    inv: () => FIS.vaiStagione('inverno'), est: () => FIS.vaiStagione('estate'), strat: () => { const t = p.querySelector('.disegno'); t.hidden = !t.hidden; }, esp: () => { FIS.sezione.esploso = !FIS.sezione.esploso; if (FIS.sezione.esploso) FIS.presenta('tutto', .9); } };
  const prima = { domani: () => !FIS.interventi(), fin: () => !FIS.sez.finestra };
  p.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { const k = b.dataset.s, nuovo = prima[k]?.(); az[k](); agg();
    if (nuovo && FIS.sezione.esploso) FIS.presenta(k === 'domani' ? 'nuovi' : 'finestra', k === 'domani' ? .8 : .2); });
  p.querySelector('.torna').onclick = chiudiStrati;
  p.querySelector('.disegno .chiudi').onclick = () => { p.querySelector('.disegno').hidden = true; agg(); };
  sz.agg = agg;
  // 18/12: un tocco (non un trascinamento) su uno strato o sul vetro mostra i suoi dati tecnici per qualche secondo
  const ray = new THREE.Raycaster(); let giu = null;
  r.domElement.addEventListener('pointerdown', e => { giu = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  r.domElement.addEventListener('pointerup', e => {
    if (!giu || sz.fase !== 'dentro' || Math.hypot(e.clientX - giu.x, e.clientY - giu.y) > 8 || performance.now() - giu.t > 450) return; giu = null;
    const b = r.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1), cam);
    FIS.toccaSezione(ray);
  });
  agg();
  // entrata: la vista del plastico (o della facciata isolata) si tuffa nella facciata dell'area 2
  sz.fase = 'entra'; sz.t = 0; sz.salva = null; sz.isolaCam = null; sz.espPrima = FIS.sezione.esploso; sz.distVoluta = 0;
  const o = FIS.oggetto.v;
  if (isola.attivo && fisO(isola.o)) {
    sz.isolaCam = { pos: isola.cam.position.clone() }; isola.ctl.enabled = false;
  } else if (st.modo === 'anteprima') {
    sz.salva = { pos: camera.position.clone(), tgt: controls.target.clone() }; controls.enabled = false;
  }
  sz.nW = FIS.zona.n3.clone().applyQuaternion(o.contenuto.getWorldQuaternion(new THREE.Quaternion())).normalize();
  sz.onResize = () => { cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); r.setSize(innerWidth, innerHeight); FIS.sez.scala = innerWidth < innerHeight ? 1.45 : 1; };
  FIS.sez.scala = innerWidth < innerHeight ? 1.45 : 1;
  addEventListener('resize', sz.onResize);
  sz.prima = performance.now(); r.setAnimationLoop(passoStratiPag);
}
const orbita = (tg, a, b, e, out) => {          // da a verso b girando attorno al bersaglio (coordinate sferiche)
  const sa = new THREE.Spherical().setFromVector3(a.clone().sub(tg)), sb = new THREE.Spherical().setFromVector3(b.clone().sub(tg));
  let dt = sb.theta - sa.theta; if (dt > Math.PI) dt -= 2 * Math.PI; if (dt < -Math.PI) dt += 2 * Math.PI;
  return out.setFromSpherical(new THREE.Spherical(THREE.MathUtils.lerp(sa.radius, sb.radius, e), THREE.MathUtils.lerp(sa.phi, sb.phi, e), sa.theta + dt * e)).add(tg);
};
function passoStratiPag() {
  const ora = performance.now(), dt = Math.min((ora - sz.prima) / 1000, .1); sz.prima = ora;
  const { cam, ctl, r, sc, el } = sz;
  if (sz.fase === 'entra') {
    sz.t += dt;
    // 1) tuffo nella facciata (1,2 s): la distanza si riduce di 40 volte, la direzione va verso la normale della facciata
    const e1 = ease(Math.min(1, sz.t / 1.2));
    if (sz.salva) {
      fuocoDi(FIS.oggetto.v, _f);
      const d0 = sz.salva.pos.distanceTo(sz.salva.tgt), dir = sz.salva.pos.clone().sub(sz.salva.tgt).normalize().lerp(sz.nW, e1).normalize();
      controls.target.lerpVectors(sz.salva.tgt, _f, e1); camera.position.copy(controls.target).addScaledVector(dir, d0 * Math.pow(.025, e1));
    } else if (sz.isolaCam) {
      const n = FIS.zona.n3, d0 = sz.isolaCam.pos.length(), dir = sz.isolaCam.pos.clone().normalize().lerp(n, e1).normalize();
      isola.cam.position.copy(dir).multiplyScalar(d0 * Math.pow(.04, e1)); isola.cam.lookAt(0, 0, 0);
    }
    // 2) la sezione compare (0,8–1,3 s) e la vista si gira da fuori fino al taglio (0,8–3,4 s)
    el.style.opacity = THREE.MathUtils.smoothstep(sz.t, .8, 1.3);
    if (sz.t > 1.3 && st.modo === 'anteprima' && !isola.attivo) mondo.visible = false;
    const e2 = ease(THREE.MathUtils.clamp((sz.t - .8) / 2.6, 0, 1));
    orbita(sz.tg, sz.pA, sz.pB, e2, cam.position); cam.lookAt(sz.tg);
    if (sz.t > 1.2) el.classList.add('su');
    if (sz.t >= 3.4) { sz.fase = 'dentro'; ctl.enabled = true; }
  } else if (sz.fase === 'esce') {
    sz.t += dt; const e = ease(Math.min(1, sz.t / 1.1));
    el.style.opacity = 1 - THREE.MathUtils.smoothstep(sz.t, 0, .45);
    if (sz.salva) {
      fuocoDi(FIS.oggetto.v, _f); mondo.visible = true;
      const d1 = sz.salva.pos.distanceTo(sz.salva.tgt), dir = sz.nW.clone().lerp(sz.salva.pos.clone().sub(sz.salva.tgt).normalize(), e).normalize();
      controls.target.lerpVectors(_f, sz.salva.tgt, e); camera.position.copy(controls.target).addScaledVector(dir, d1 * Math.pow(.025, 1 - e));
    } else if (sz.isolaCam) {
      const d1 = sz.isolaCam.pos.length(), dir = FIS.zona.n3.clone().lerp(sz.isolaCam.pos.clone().normalize(), e).normalize();
      isola.cam.position.copy(dir).multiplyScalar(d1 * Math.pow(.04, 1 - e)); isola.cam.lookAt(0, 0, 0);
    }
    if (sz.t >= 1.1) { fineStrati(); return; }
  }
  FIS.passoSezione(dt);
  const dis = el.querySelector('.disegno');      // 18/12: stratigrafia semplificata disegnata (riquadro sopra la sezione)
  if (dis && !dis.hidden) {
    const cv = dis.querySelector('canvas'), b = cv.getBoundingClientRect(), k = Math.min(devicePixelRatio, 2);
    if (cv.width !== Math.round(b.width * k) || cv.height !== Math.round(b.height * k)) { cv.width = Math.round(b.width * k); cv.height = Math.round(b.height * k); }
    const c2 = cv.getContext('2d'); c2.setTransform(k, 0, 0, k, 0, 0); FIS.disegnaStrati(c2, b.width, b.height, dt, false, true);
  }
  if (sz.fase === 'dentro') {                    // con l'esploso la parete si allarga: la vista la segue per tenerla al centro
    const d = (-.1 + Math.max(0, FIS.spessoreVisto() - .44) / 2 - ctl.target.x) * (1 - Math.exp(-dt * 3));
    ctl.target.x += d; cam.position.x += d;
    if (sz.espPrima !== FIS.sezione.esploso) { sz.espPrima = FIS.sezione.esploso; sz.distVoluta = cam.position.distanceTo(ctl.target) * (sz.espPrima ? 1.3 : 1 / 1.3); }
    if (sz.distVoluta) { const D = cam.position.distanceTo(ctl.target), n = D + (sz.distVoluta - D) * (1 - Math.exp(-dt * 3));
      cam.position.sub(ctl.target).setLength(n).add(ctl.target); if (Math.abs(n - sz.distVoluta) < .01) sz.distVoluta = 0; }
    ctl.update();
  }
  r.render(sc, cam);
}
function chiudiStrati() {
  if (!strPag || sz.fase === 'esce') return;
  sz.fase = 'esce'; sz.t = 0; sz.ctl.enabled = false;
  if (st.modo === 'anteprima') mondo.visible = true;
  if (isola.el) { const b = isola.el.querySelector('.esp.fis'); if (b) { b.querySelector('[data-f=stag]').textContent = FIS.stato.stagione === 'inverno' ? 'Inverno' : 'Estate';
    b.querySelector('[data-f=int]').textContent = FIS.interventi() ? 'Come sarebbe domani' : 'Com’è oggi'; isola.el.querySelector('.riass').textContent = FIS.riassunto(); } }
}
function fineStrati() {
  const r = sz.r; r.setAnimationLoop(null); removeEventListener('resize', sz.onResize);
  sz.sc.remove(FIS.sezione3D()); sz.ctl.dispose(); r.dispose(); r.forceContextLoss(); sz.el.remove();
  if (sz.salva) controls.enabled = true;
  if (sz.isolaCam && isola.ctl) isola.ctl.enabled = true;
  strPag = null; Object.assign(sz, { fase: null, r: null, sc: null, cam: null, ctl: null, el: null, salva: null, isolaCam: null });
  aggiornaFisica();
}
function chiudiIsola() {
  if (!isola.attivo || isola.fase === 'esce') return;
  const esp = isola.el.querySelector('[data-r=esp]'); if (esp) $('#esploso').value = esp.value;
  isola.fase = 'esce'; isola.t = 0; isola.ctl.enabled = false; isola.ctl.autoRotate = false;
  isola.distUscita = isola.cam.position.length();
  if (st.modo === 'anteprima') {             // la vista principale riparte da vicino all'oggetto e si allontana
    mondo.visible = true;
    const vicino = fuocoDi(isola.o, new THREE.Vector3());
    const dirW = isola.cam.position.clone().normalize().applyQuaternion(mondo.getWorldQuaternion(new THREE.Quaternion()));
    isola.da.copy(vicino).addScaledVector(dirW, isola.R * 1.15 * (isola.o.scala || 1));
    controls.target.copy(vicino); camera.position.copy(isola.da);
    isola.salva.dir = isola.salva.pos.clone().sub(isola.salva.tgt);
  }
}
function passoIsola() {
  const ora = performance.now(), dt = Math.min((ora - isola.prima) / 1000, .1); isola.prima = ora;
  const { cam, ctl, r, sc, el } = isola;
  if (isola.fase === 'entra') {
    isola.t = Math.min(1, isola.t + dt / 1.4); const e = ease(isola.t);
    // la pagina compare nella seconda metà; la sua vista si avvicina da 2,4 a 1 volta la distanza giusta
    el.style.opacity = THREE.MathUtils.smoothstep(isola.t, .35, .85);
    cam.position.copy(isola.dir).multiplyScalar(isola.dist * (2.4 - 1.4 * e));
    if (st.modo === 'anteprima') {          // sotto, la vista del plastico va incontro all'oggetto
      fuocoDi(isola.o, _f); controls.target.lerp(_f, Math.min(1, e * 1.5));
      camera.position.lerpVectors(isola.da, _f.clone().add(isola.da.clone().sub(_f).multiplyScalar(.25)), e);
    }
    if (isola.t >= 1) { isola.fase = 'dentro'; ctl.enabled = true; ctl.autoRotate = !fisO(isola.o); if (st.modo === 'anteprima') mondo.visible = false; }
  } else if (isola.fase === 'esce') {
    isola.t = Math.min(1, isola.t + dt / 1.2); const e = ease(isola.t);
    // «esce dal COMALA»: la vista isolata si allontana e svanisce, quella del plastico torna dov'era
    cam.position.setLength(isola.distUscita * (1 + 1.6 * e));
    el.style.opacity = 1 - THREE.MathUtils.smoothstep(isola.t, .05, .6);
    if (st.modo === 'anteprima') {
      const s = isola.salva; fuocoDi(isola.o, _f);
      const tgt = _f.clone().lerp(s.tgt, e); controls.target.copy(tgt);
      const dalla = isola.da.clone().sub(_f), verso = s.dir;
      const d = THREE.MathUtils.lerp(dalla.length(), verso.length(), e);
      camera.position.copy(tgt).add(dalla.normalize().lerp(verso.clone().normalize(), e).normalize().multiplyScalar(d));
    }
    if (isola.t >= 1) { fineIsola(); return; }
  }
  // esploso della caserma nella vista isolata
  const esp = el.querySelector('[data-r=esp]');
  if (esp) isola.strati.forEach(g => g.position.y = +esp.value * g.userData.i * 10);
  ctl.update(); r.render(sc, cam);
}
function fineIsola() {
  const r = isola.r; r.setAnimationLoop(null);
  removeEventListener('resize', isola.onResize);
  if (FIS) FIS.vista.cam = null;
  isola.ctl.dispose(); r.dispose(); r.forceContextLoss(); isola.el.remove();          // libera la memoria grafica (iPad)
  if (st.modo === 'anteprima') { controls.enabled = true; mondo.visible = true; }
  Object.assign(isola, { attivo: false, o: null, fase: null, el: null, r: null, sc: null, cam: null, ctl: null, gr: null, strati: [], muro: [], punti: null });
}
const volo = { t: 1, da: new THREE.Vector3(), a: new THREE.Vector3() };   // ingresso della camera, come avvicinarsi al tavolo
function avviaAnteprima() {
  st.modo = 'anteprima';
  $('#intro').hidden = true; $('#hud').hidden = false; $('#stato').classList.add('ok');
  // risoluzione limitata a circa 4 milioni di pixel: su iPad grandi Safari ha poca memoria per la grafica
  const dpr = Math.min(devicePixelRatio, 2, Math.sqrt(4e6 / (innerWidth * innerHeight)));
  renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight); $('#ar').append(renderer.domElement);
  renderer.domElement.addEventListener('webglcontextlost', () => setTimeout(() => { throw new Error('Grafica 3D persa (memoria del browser): ricarica la pagina'); }));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  scene = new THREE.Scene();
  const fondo = new THREE.Color(0x2a2622); scene.background = fondo; scene.fog = new THREE.Fog(fondo, 1800, 4200);
  camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 10, 8000);
  const centro = new THREE.Vector3(S.W / 2, 0, -S.H / 2);
  controls = new OrbitControls(camera, renderer.domElement); controls.target.copy(centro);
  controls.enableDamping = true; controls.dampingFactor = .08; controls.autoRotateSpeed = .7;
  controls.minDistance = 15; controls.maxDistance = 2200; controls.maxPolarAngle = Math.PI * .47;
  // gesti come nelle app 3D più diffuse: un dito/sinistro ruota, due dita/destro sposta, pizzico/rotella zoom verso il punto
  controls.zoomToCursor = true; controls.screenSpacePanning = false; controls.rotateSpeed = .6; controls.zoomSpeed = 1.1;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  setTimeout(mostraGesti, 3400);
  volo.a.set(S.W * .5, 330, 160); volo.da.set(S.W * 1.6, 1500, 1500); volo.t = 0;
  camera.position.copy(volo.da); controls.update();

  // plastico bianco opaco, come il PLA stampato
  plastico.traverse(o => { if (o.isMesh) { o.material = matBianco; o.renderOrder = 0; o.castShadow = o.receiveShadow = true; } });
  matBianco.color.set(0xf2f0ec);
  // ombre: sole sul plastico, caserma e alberi
  sole.castShadow = true; sole.shadow.mapSize.set(2048, 2048); sole.shadow.bias = -.0015; sole.shadow.normalBias = 1.2;
  Object.assign(sole.shadow.camera, { left: -650, right: 650, top: 650, bottom: -650, near: 1, far: 2500 });
  sole.position.set(S.W * -.3, 700, -S.H * .2); sole.intensity = 2.6;
  parti.modellazione.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  // tappetino dei marker (A0 verticale, come quello da stampare) e tavolo di legno
  const ox = (841 - S.W) / 2, oy = (1189 - S.H) / 2;
  const carta = new THREE.Mesh(new THREE.PlaneGeometry(841, 1158), new THREE.MeshStandardMaterial({ color: 0xfbfaf7, roughness: 1 }));
  carta.rotation.x = -Math.PI / 2; carta.position.set(-ox + 841 / 2, -.4, oy - 1158 / 2); carta.receiveShadow = true; mondo.add(carta);
  const tl = new THREE.TextureLoader();
  S.marker.forEach(m => { const map = tl.load('marker/marker' + m.n + '.png'); map.colorSpace = THREE.SRGBColorSpace;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(m.lato, m.lato), new THREE.MeshStandardMaterial({ map, roughness: 1 }));
    p.rotation.x = -Math.PI / 2; p.position.set(m.x, -.2, -m.y); p.receiveShadow = true; mondo.add(p); });
  const tavolo = new THREE.Mesh(new THREE.BoxGeometry(2600, 40, 1900), new THREE.MeshStandardMaterial({ map: legno(), roughness: .7 }));
  tavolo.position.set(S.W / 2, -21.5, -S.H / 2); tavolo.receiveShadow = true; mondo.add(tavolo);
  scene.add(mondo);

  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  eventi(renderer.domElement); suggerisci();
  // se si tocca il modello durante il giro, il giro si ferma e si continua a mano
  renderer.domElement.addEventListener('pointerdown', () => { if (tour.attivo) avviaGiro(false); volo.t = 1; vic.segui = false; });
  // i pulsanti delle materie in basso tolgono le opzioni: le rimetto
  const imposta0 = impostaMateria; window.__ar.impostaMateria = m => { imposta0(m); chipVirtuali(); };
  document.querySelectorAll('#materie button').forEach(b => b.onclick = () => { if (tour.attivo) avviaGiro(false); transizione(b.dataset.materia); imposta0(b.dataset.materia); chipVirtuali(); });
  chipVirtuali(); setTimeout(avviaIntro, 900);
  renderer.setAnimationLoop(() => {
    const dt = Math.min(orologio.getDelta(), .1);
    if (volo.t < 1) { volo.t = Math.min(1, volo.t + dt / 2.6); camera.position.lerpVectors(volo.da, volo.a, ease(volo.t)); controls.target.copy(centro); }
    passoGiro(dt); passoVicino(dt);
    passo(dt); controls.update(); renderer.render(scene, camera);
  });
}

// ------------------------------------------------------------------ visore Meta Quest (visore.js, WebXR)
// Il sito riconosce il browser del Quest e mostra la sua pagina d'ingresso; ?visore=1 la forza (prove), ?visore=0 la toglie.
const parVisore = new URLSearchParams(location.search).get('visore');
const eVisore = parVisore === '1' || (parVisore !== '0' && /OculusBrowser|Quest/i.test(navigator.userAgent));
let modVisore = null;
async function preparaVisore() {
  document.documentElement.dataset.visore = '1';
  $('#intro').hidden = true; $('#visore-pagina').hidden = false;
  const msg = $('#visore-stato'), bt = $('#visore-entra');
  try {
    // prove sul computer: ?visore=1&emula=1 carica l'emulatore WebXR di Meta (IWER) con un Quest 3 finto
    if (new URLSearchParams(location.search).get('emula')) {
      const { XRDevice, metaQuest3 } = await import('https://cdn.jsdelivr.net/npm/iwer@2.9.2/build/iwer.module.js');
      const dev = new XRDevice(metaQuest3); dev.installRuntime({ forceInstall: true }); dev.position.set(0, 1.6, .55);
      window.__xr = dev;
    }
    const ok = navigator.xr && await navigator.xr.isSessionSupported('immersive-ar');
    if (!ok) { msg.textContent = 'Questo browser non apre la realtà mista (WebXR): apri la pagina nel browser del Meta Quest.'; return; }
    msg.textContent = 'Carico il modello…';
    await pronto;
    st.modo = 'visore';
    modVisore = await import('./visore.js' + (VER ? '?v=' + VER : ''));
    await document.fonts?.ready;
    await modVisore.avvia({
      THREE, mondo, parti, st, dato, unisci, ease, sollevabili,
      get S() { return S; }, get plastico() { return plastico; }, get sole() { return sole; },
      get cas() { return cas; }, get nuvF() { return nuvF; }, esploso: $('#esploso'),
      ICONE, SOTTOTITOLI,
      KPI, caricaKpi, mostraKpi, classeKpi, kpiDiMassa,
      solleva, abbassa, impostaMateria, passo, avviaIntro, plasticoVirtuale, dimPunti, scalaReale, caricaInformatica, get INF() { return INF; }, caricaFisica, get FIS() { return FIS; }, transizione,
      imposta: (r, s, c) => { renderer = r; scene = s; camera = c; }
    });
    msg.textContent = 'Pronto. Mettiti davanti al plastico, dal lato dei marker 1 e 2. Se non hai il plastico stampato, dentro potrai usare quello virtuale.';
    window.__visore = modVisore;
    bt.disabled = false;
  } catch (e) { msg.textContent = 'Errore: ' + e.message; throw e; }
  bt.onclick = () => modVisore.entra().catch(e => { msg.textContent = 'Non riesco ad aprire la realtà mista: ' + e.message; });
}

// ------------------------------------------------------------------ avvio
document.querySelectorAll('.card').forEach(b => b.onclick = () => { st.materia = b.dataset.materia;
  document.querySelectorAll('.card').forEach(c => c.classList.toggle('attiva', c === b)); });
document.querySelectorAll('#materie button').forEach(b => b.onclick = () => { transizione(b.dataset.materia); impostaMateria(b.dataset.materia); });
const pronto = carica().catch(e => { $('#carica').textContent = 'Errore nel caricamento: ' + e.message; throw e; });
$('#avvia').onclick = async () => { permessoMovimento(); await pronto; impostaMateria(st.materia);
  avviaAR().catch(e => { $('#stato span').textContent = 'Fotocamera non disponibile: ' + e.message; }); };
$('#anteprima').onclick = async () => {
  $('#carica').textContent = 'Carico il modello…';
  try { await pronto; impostaMateria(st.materia); avviaAnteprima(); }
  catch (e) { $('#carica').textContent = 'Errore: ' + e.message; throw e; }
};
// link diretto per materia (un QR per ogni docente): …/#geomatica, #modellazione, #informatica
const daLink = location.hash.slice(1).split('-');
if (['geomatica', 'modellazione', 'informatica', 'fisica'].includes(daLink[0])) {
  st.materia = daLink[0];
  document.querySelectorAll('#intro [data-materia]').forEach(b => b.classList.toggle('attiva', b.dataset.materia === st.materia));
}
if (eVisore) preparaVisore();
else if (daLink.includes('anteprima')) pronto.then(() => { impostaMateria(st.materia); avviaAnteprima(); });
['gesturestart', 'gesturechange', 'dblclick'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
window.__ar = { auto, plasticoVirtuale, stimaAllineamento, matCorr, corr, get plastico() { return plastico; }, get renderer() { return renderer; }, THREE, modelloAuto, get scene() { return scene; }, get camera() { return camera; }, get controls() { return controls; }, S: () => S, st, mondo, sollevabili, impostaMateria, solleva: n => solleva(sollevabili.find(o => o.nome === n)), apriIsola: () => apriIsola(attivo()), chiudiIsola, isola };
