// Fisica Tecnica (16/12/2026): la caserma letta come una termocamera, con i flussi di calore che escono (o entrano)
// dalle superfici. Dati: dati/fisica.json (fisica_ar.py): trasmittanze della relazione E01-E03 e temperatura esterna
// oraria dell'anno tipo CTI di Torino. Calcolo stazionario: q = U·(θi − θe) e θse = θe + U·(θi − θe)·Rse, senza
// infiltrazioni, senza sole e senza ponti termici (ancora da avere).
let C, G, D, T;                       // contesto, gruppo, dati, THREE
export const stato = { pronta: false, stagione: 'inverno', vetri: 0, persiane: false, cappotto: false, ir: false, flussi: true,
  giorno: 29, ora: 6, play: false, ultimo: '' };
export const oggetto = { v: null };
// la caserma sollevabile di questa materia
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const GG = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const INTERVALLI = { inverno: [-10, 2], estate: [20, 40] };
const Q_RIF = 100;                    // W/m² oltre i quali la densità degli sbuffi smette di crescere (il vetro singolo d'inverno ne perde ~155)
const CLASSI_EM = ['vetro_p1', 'vetro_pt', 'porta', 'parete', 'telaio'];
const NEUTRO = 0x2b303b;
const IR = [[0, '#000004'], [.14, '#1b0c41'], [.28, '#4a0c6b'], [.42, '#781c6d'], [.56, '#a52c60'], [.68, '#cf4446'], [.78, '#ed6925'],
  [.88, '#fb9b06'], [.95, '#f7d13d'], [1, '#fcffa4']];
export function irColore(t, out) {     // 0..1 → colore della termocamera
  t = Math.min(1, Math.max(0, t));
  for (let i = 1; i < IR.length; i++) if (t <= IR[i][0]) {
    const a = IR[i - 1], b = IR[i]; return out.set(a[1]).lerp(new T.Color(b[1]), (t - a[0]) / (b[0] - a[0]));
  }
  return out.set(IR[IR.length - 1][1]);
}
export const gradienteCss = () => 'linear-gradient(90deg,' + IR.map(([p, c]) => `${c} ${p * 100}%`).join(',') + ')';
const f1 = (x, n = 1) => x.toFixed(n).replace('.', ',');

const cls = (mat, strato) => {
  if (/Vetro/.test(mat)) return strato === 'Piano primo' ? 'vetro_p1' : 'vetro_pt';
  if (/Telaio legno/.test(mat)) return 'telaio';
  if (/Telaio porta|Anta porta/.test(mat)) return 'porta';
  if (/Persiane/.test(mat)) return 'persiana';
  if (/Intonaco di calce|Pietra grigia/.test(mat)) return 'parete';
  if (/Coppi|Tavolato/.test(mat)) return 'copertura';
  return 'neutro';
};

const mats = {}, colAtt = {}, colObb = {};        // un materiale per classe; colore attuale e di arrivo (si anima)
let emis = null, pts = null, dens = new Array(5).fill(0), densObb = new Array(5).fill(0), segno = 1, segnoObb = 1;
let orig = [], tempo = 0, accumulo = 0, ricalcola = true, quandoCambia = null;

export function avvia(ctx) { C = ctx; T = ctx.THREE; G = ctx.gruppo; }
export const quando = f => { quandoCambia = f; };
export const dati = () => D;

export async function prepara() {
  D = await (await fetch(C.dato('fisica.json'))).json();
  const i0 = D.te10.indexOf(Math.min(...D.te10)), i1 = D.te10.indexOf(Math.max(...D.te10));
  D.iFreddo = i0; D.iCaldo = i1;
  stato.giorno = Math.floor(i0 / 24); stato.ora = i0 % 24;
  // copia della caserma (stessa geometria, materiali a infrarossi)
  const sorg = C.casaSorgente(), g = sorg.clone(true), a = [], b = [];
  sorg.traverse(o => o.isMesh && a.push(o)); g.traverse(o => o.isMesh && b.push(o));
  const rimuovi = [];
  g.traverse(o => { if (o.isLineSegments) rimuovi.push(o); });
  rimuovi.forEach(o => o.parent.remove(o));
  b.forEach((m, k) => {
    const u = a[k].userData, c = cls(u.mat || '', u.strato);
    m.userData = { cl: c, mat: u.mat, strato: u.strato }; orig.push([m, a[k].userData.arch, c]);
  });
  g.children.forEach(s => s.position.y = 0);
  for (const c of ['parete', 'vetro_p1', 'vetro_pt', 'telaio', 'porta', 'copertura', 'persiana', 'neutro']) {
    const m = new T.MeshLambertMaterial({ side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); mats[c] = m; colAtt[c] = new T.Color(NEUTRO); colObb[c] = new T.Color(NEUTRO);
  }
  const forma = C.fascioDaImpronta(C.S.caserma.impronta);
  oggetto.v = C.sollevabile('fisica', g, C.S.caserma.perno, { forma, alza: 50, scala: 1.6, maniglia: true });
  G.add(oggetto.v.radice); oggetto.v.senzaFascio = true;     // niente fascio luminoso: confonde la facciata
  creaFacciata(g);
  oggetto.v.fLoc = zona.centro.clone(); oggetto.v.rLoc = 30;      // la vista si centra sulla facciata dell'area 2
  imposta(true);
  stato.pronta = true; quandoCambia?.();
}

// ------------------------------------------------------------------ sbuffi di calore
export const zona = { centro: null, n3: null };
function creaFacciata(g) {
  // la facciata dell'area 2 (S.facciata): 41,9 m in t, centrata a 21 m dall'origine. Coordinate del modello (x, y) → scena (x, quota, −y)
  const F = C.S.facciata, n3 = new T.Vector3(F.n[0], 0, -F.n[1]), t3 = new T.Vector3(F.t[0], 0, -F.t[1]), o3 = new T.Vector3(F.p[0], 0, -F.p[1]);
  const mezzo = 20.95;
  const cen = o3.clone().addScaledVector(t3, 21); zona.n3 = n3; zona.t3 = t3; zona.o3 = o3;
  const v = [new T.Vector3(), new T.Vector3(), new T.Vector3()], nn = new T.Vector3(), e1 = new T.Vector3(), e2 = new T.Vector3();
  const lista = [];                      // triangoli della facciata: { c: classe, p: [9], a: area, d: distanza dal piano }
  g.traverse(m => {
    if (!m.isMesh) return; const p = m.geometry.attributes.position, c = m.userData.cl;
    for (let i = 0; i < p.count; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(p, i + k);
      e1.subVectors(v[1], v[0]); e2.subVectors(v[2], v[0]); nn.crossVectors(e1, e2); const ar = nn.length() / 2; if (ar < 1e-4) continue; nn.normalize();
      if (nn.dot(n3) < .6) continue;                                            // solo le facce che guardano fuori
      const mx = (v[0].x + v[1].x + v[2].x) / 3 - o3.x, mz = (v[0].z + v[1].z + v[2].z) / 3 - o3.z;
      const s = mx * t3.x + mz * t3.z, d = mx * n3.x + mz * n3.z;
      if (Math.abs(s - 21) > mezzo || Math.abs(d) > 2.2) continue;
      lista.push({ c, ar, d, y: (v[0].y + v[1].y + v[2].y) / 3, p: [v[0].x, v[0].y, v[0].z, v[1].x, v[1].y, v[1].z, v[2].x, v[2].y, v[2].z] });
    }
  });
  // piano esterno del muro: la distanza più alta tra i triangoli di parete (94° percentile, per ignorare sporgenze)
  const dm = lista.filter(t => t.c === 'parete').map(t => t.d).sort((x, y) => x - y), dOut = dm.length ? dm[Math.floor(dm.length * .94)] : 0;
  const ok = lista.filter(t => t.c === 'parete' ? (t.d > dOut - .7 && t.d < dOut + .2) : t.d > dOut - .7 && t.d < dOut + 1.3);
  D.aree = {}; for (const t of ok) D.aree[t.c] = (D.aree[t.c] || 0) + t.ar;
  const ys = ok.map(t => t.y); const y0 = Math.min(...ys), y1 = Math.max(...ys);
  zona.centro = cen.clone(); zona.centro.y = (y0 + y1) / 2; zona.y0 = y0; zona.y1 = y1; zona.dOut = dOut;
  // 1) copia a infrarossi: solo i triangoli della facciata, appena fuori dalla superficie vera
  const per = {}; for (const t of ok) (per[t.c] ??= []).push(t);
  zona.ir = new T.Group(); zona.ir.name = 'infrarossi';
  for (const c in per) {
    const pos = []; for (const t of per[c]) for (let k = 0; k < 3; k++) pos.push(t.p[3 * k] + n3.x * .05, t.p[3 * k + 1], t.p[3 * k + 2] + n3.z * .05);
    const ge = new T.BufferGeometry(); ge.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); ge.computeVertexNormals();
    const m = new T.Mesh(ge, mats[c] || mats.neutro); m.userData = { cl: c }; zona.ir.add(m);
  }
  g.add(zona.ir);
  // 2) cornice luminosa attorno alla facciata analizzata
  const w = 2 * mezzo, h = y1 - y0 + 1.2;
  zona.cornice = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(w, h, .1)), new T.LineBasicMaterial({ color: 0xfdba74, transparent: true, opacity: .9 }));
  zona.cornice.position.copy(zona.centro).addScaledVector(n3, dOut + .2); zona.cornice.position.y = (y0 + y1) / 2;
  zona.cornice.rotation.y = Math.atan2(t3.x, t3.z) - Math.PI / 2; g.add(zona.cornice);
  creaEmettitori(g, ok, n3);
}
function creaEmettitori(g, ok, n3) {
  const tri = {}, A = {}; for (const c of CLASSI_EM) { tri[c] = []; A[c] = 0; }
  // sbuffi solo da vetri e porte (dove si perde di più per m²): il muro si legge con gli infrarossi
  for (const t of ok) if (tri[t.c] && /vetro|porta/.test(t.c)) { tri[t.c].push(t); A[t.c] += t.ar; }
  const tot = Object.values(A).reduce((x, y) => x + y, 0), budget = C.visore() ? 300 : 520, rho = Math.min(20, budget / Math.max(1, tot));
  const pos = [], dir = [], fase = [], sog = [], cl = [], dim = [];
  CLASSI_EM.forEach((c, ci) => {
    const L = tri[c]; if (!L.length) return;
    const cum = []; let s = 0; L.forEach(t => { s += t.ar; cum.push(s); });
    const N = Math.round(A[c] * rho);
    for (let k = 0; k < N; k++) {
      const r = Math.random() * s; let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
      const t = L[lo].p; let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      pos.push(t[0] + (t[3] - t[0]) * u + (t[6] - t[0]) * v, t[1] + (t[4] - t[1]) * u + (t[7] - t[1]) * v, t[2] + (t[5] - t[2]) * u + (t[8] - t[2]) * v);
      dir.push(n3.x, 0, n3.z); fase.push(Math.random()); sog.push(Math.random()); cl.push(ci); dim.push(Math.random());
    }
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aDir', new T.Float32BufferAttribute(dir, 3));
  geo.setAttribute('aFase', new T.Float32BufferAttribute(fase, 1));
  geo.setAttribute('aSoglia', new T.Float32BufferAttribute(sog, 1));
  geo.setAttribute('aCl', new T.Float32BufferAttribute(cl, 1));
  geo.setAttribute('aDim', new T.Float32BufferAttribute(dim, 1));
  geo.boundingSphere = new T.Sphere(zona.centro.clone(), 120);
  const mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uScala: { value: 500 }, uSegno: { value: 1 }, uDens: { value: new Array(5).fill(0) }, uCol: { value: new T.Color('#ff9a3d') },
      uCol2: { value: new T.Color('#ffe9b0') }, uVel: { value: .16 } },
    vertexShader: `attribute vec3 aDir; attribute float aFase, aSoglia, aCl, aDim;
      uniform float uT, uScala, uSegno, uVel; uniform float uDens[5];
      varying float vA, vPh;
      void main(){
        float d = uDens[int(aCl + .5)];
        float on = step(aSoglia, d);
        float ph = fract(uT * uVel * (.7 + .6 * aDim) + aFase);
        float dist = ph * 2.2;
        vec3 p = position + aDir * uSegno * dist;
        p.y += ph * ph * (uSegno > 0. ? 1.1 : -0.2);
        p.x += sin(uT * 1.3 + aFase * 40.) * .15 * ph; p.z += cos(uT * 1.1 + aFase * 30.) * .15 * ph;
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        float forma = sin(3.14159 * ph);
        vA = on * forma * (.25 + .35 * d); vPh = ph;
        gl_PointSize = on * uScala * (.6 + 1.0 * ph) * (.7 + .6 * aDim) / max(.1, -mv.z);
        gl_Position = on > .5 ? projectionMatrix * mv : vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: `uniform vec3 uCol, uCol2; varying float vA, vPh;
      void main(){
        float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard;
        float a = (1. - r) * (1. - r) * vA;
        gl_FragColor = vec4(mix(uCol2, uCol, smoothstep(0., .8, vPh)), a);
      }` });
  pts = new T.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 5; pts.name = 'sbuffi';
  g.add(pts); emis = { geo, mat, A };
}

// ------------------------------------------------------------------ calcolo
export const indice = () => stato.giorno * 24 + Math.round(stato.ora);
export function teOra() {                // temperatura esterna interpolata tra le ore (animazione continua)
  const i = stato.giorno * 24 + stato.ora, i0 = Math.floor(i), f = i - i0;
  const a = D.te10[Math.min(8759, i0)] / 10, b = D.te10[Math.min(8759, i0 + 1)] / 10;
  return a + (b - a) * f;
}
const tiOra = () => stato.stagione === 'inverno' ? D.ti.R : D.ti.C;
const nomeS = () => ({ atto: 'atto', 0: 'atto', 1: 'S1', 2: 'S2' });
export function uDi(c) {                 // trasmittanza in uso per la classe, secondo gli interventi scelti
  const K = D.classi[c]; if (!K) return null;
  let u = K.U.atto;
  if (c === 'parete' && stato.cappotto) u = K.U.cap;
  if ((c === 'vetro_p1' || c === 'vetro_pt') && stato.vetri) u = K.U[stato.vetri === 1 ? 'S1' : 'S2'];
  if ((c === 'vetro_p1' || c === 'vetro_pt') && stato.persiane) u = 1 / (1 / u + D.persiane.dR);
  return u;
}
export function qDi(c) { const u = uDi(c); return u == null ? 0 : u * (tiOra() - teOra()); }   // W/m², positivo = verso l'esterno
export function thetaSe(c) {             // temperatura della superficie esterna
  const te = teOra(), u = uDi(c);
  if (c === 'persiana') return te;
  if (u == null) return null;
  return te + u * (tiOra() - te) * D.Rse;
}
function imposta(subito) {               // aggiorna colori e densità di arrivo; con «subito» senza animazione
  if (!D) return;
  const [lo, hi] = INTERVALLI[stato.stagione], c = new T.Color();
  for (const k in mats) {
    const th = k === 'neutro' ? null : thetaSe(k);
    if (th == null) colObb[k].set(NEUTRO); else irColore((th - lo) / (hi - lo), colObb[k]);
    if (subito) colAtt[k].copy(colObb[k]);
  }
  CLASSI_EM.forEach((k, i) => densObb[i] = Math.min(1, Math.abs(qDi(k)) / Q_RIF));
  segnoObb = qDi('parete') >= 0 ? 1 : -1;
  if (subito) { dens = densObb.slice(); segno = segnoObb; }
  mostraMateriali();
}
function mostraMateriali() {              // con gli infrarossi spenti la copia resta invisibile ma toccabile
  for (const c in mats) { mats[c].colorWrite = stato.ir; mats[c].depthWrite = stato.ir; }
  if (zona.cornice) zona.cornice.visible = true;
  if (pts) pts.visible = stato.flussi;
}

// ------------------------------------------------------------------ ogni fotogramma
const _c = new Float32Array(5);
export function aggiorna(dt, forza) {
  if (!stato.pronta) return;
  passoIsolaVisore();
  tempo += dt;
  if (stato.play) {                        // un'ora ogni 0,45 s: la giornata scorre, i colori e gli sbuffi la seguono
    accumulo += dt; stato.ora += dt / .45;
    while (stato.ora >= 24) { stato.ora -= 24; stato.giorno = (stato.giorno + 1) % 365; }
    quandoCambia?.(); ricalcola = true;
  }
  if (ricalcola || forza) { imposta(false); ricalcola = false; }
  const k = 1 - Math.exp(-dt * 5);
  for (const c in mats) { colAtt[c].lerp(colObb[c], k); mats[c].color.copy(colAtt[c]).multiplyScalar(.5); mats[c].emissive.copy(colAtt[c]).multiplyScalar(.62); }
  // cambio di verso: prima gli sbuffi si spengono, poi ripartono nell'altra direzione
  let target = densObb;
  if (segno !== segnoObb) { target = densObb.map(() => 0); if (dens.every(d => d < .03)) segno = segnoObb; }
  dens = dens.map((d, i) => d + (target[i] - d) * (1 - Math.exp(-dt * 3.2)));
  if (emis) {
    const u = emis.mat.uniforms; u.uT.value = tempo; u.uSegno.value = segno; dens.forEach((d, i) => u.uDens.value[i] = d);
    u.uCol.value.set(segno > 0 ? '#ff9a3d' : '#ff5a4a'); u.uCol2.value.set(segno > 0 ? '#ffe9b0' : '#ffc2a8');
    // dimensione in unità del modello: nel visore il mondo è in metri; nella facciata isolata la vista è un'altra
    const cam = vista.cam || C.occhio(), sc = vista.cam ? 1 : pts.getWorldScale(_ws ??= new T.Vector3()).x;
    u.uScala.value = cam.projectionMatrix.elements[5] * ((vista.cam ? vista.h : C.altezza()) / 2) * .8 * Math.min(1, cam.aspect * 1.4) * sc;
  }
}
export function interventi(v) {           // un solo interruttore: vetri basso-emissivi + cappotto 4 cm (ipotesi)
  if (v === undefined) return stato.vetri === 2 && stato.cappotto;
  stato.vetri = v ? 2 : 0; stato.cappotto = !!v; stato.persiane = false; cambia();
}
let _ws = null;
export const vista = { cam: null, h: 0 };    // vista della facciata isolata (telefono), se aperta
export function cambia() { ricalcola = true; quandoCambia?.(); }
export function etichetta() {
  const d = Math.floor(stato.giorno), h = Math.floor(stato.ora) % 24;
  let m = 0, g = d; while (g >= GG[m]) { g -= GG[m]; m++; }
  return `${g + 1} ${MESI[m]} · ${String(h).padStart(2, '0')}:00 · ${f1(teOra())} °C`;
}
export function vaiStagione(s) {
  stato.stagione = s; stato.giorno = Math.floor((s === 'inverno' ? D.iFreddo : D.iCaldo) / 24); stato.ora = (s === 'inverno' ? D.iFreddo : D.iCaldo) % 24;
  cambia();
}
export function intervallo() { return INTERVALLI[stato.stagione]; }
export function suona(v) { stato.play = v ?? !stato.play; cambia(); }

// ------------------------------------------------------------------ lettura di un elemento toccato
export function leggi(mesh) {
  const c = mesh.userData.cl, K = D.classi[c];
  if (mesh.parent !== zona.ir) return 'Fuori dalla facciata dell’area 2: l’analisi termica riguarda solo il tratto in cornice (41,9 m)';
  if (c === 'persiana') return 'Persiane in legno · sulla superficie esterna la temperatura è quella dell’aria · per il flusso si guardano le finestre, chiuse o aperte';
  if (!K) return 'Elemento non calcolato (solai, interni, davanzali…): in grigio · nessun dato di trasmittanza nelle fonti';
  const u = uDi(c), q = qDi(c), th = thetaSe(c), verso = q >= 0 ? 'verso l’esterno' : 'verso l’interno';
  const nomi = { vetro_p1: 'Finestra del primo piano', vetro_pt: 'Finestra del piano terra' };
  let t = `${nomi[c] || K.nome} · U ${f1(u, 2)} W/(m²K) · ${Math.abs(Math.round(q))} W/m² ${verso} · superficie ${f1(th)} °C`;
  if ((c === 'vetro_p1' || c === 'vetro_pt') && stato.persiane) t += ' · persiane chiuse';
  if (c === 'parete' && stato.cappotto) t += ' · cappotto 4 cm (ipotesi)';
  const A = D.aree?.[c]; if (A) t += ` · ${Math.round(A)} m² nella facciata → ${f1(Math.abs(q) * A / 1000)} kW`;
  return t + ' — fonte: ' + K.fonte;
}
export const visibili = () => oggetto.v ? [oggetto.v] : [];
export function toccabili() { return visibili(); }
export const nomeDi = () => 'Caserma · infrarossi';


// ------------------------------------------------------------------ facciata isolata (telefono e iPad)
// solo il tratto dell'area 2: la caserma tagliata da 6 piani attorno alla facciata (stesse geometrie, nessuna copia
// dei dati) e gli sbuffi (stessi punti, stesso materiale). Coordinate del modello, come la vista isolata della caserma.
export function contenutoIsola() {
  const { o3, t3, n3, dOut } = zona, so = t3.dot(o3), no = n3.dot(o3);
  const piani = [new T.Plane(t3.clone(), -(so + 21 - 22.5)), new T.Plane(t3.clone().negate(), so + 21 + 22.5),
    new T.Plane(n3.clone(), -(no + dOut - 9)), new T.Plane(n3.clone().negate(), no + dOut + 4)];
  piani.forEach(p => p.translate(zona.centro.clone().negate()));     // i piani sono nel mondo: la vista isolata ha l'origine al centro della facciata
  const gr = new T.Group(), copie = new Map(), cont = oggetto.v.contenuto;
  cont.traverse(m => {
    if (!m.isMesh || m === pts) return;
    for (let x = m; x; x = x.parent) if (x === zona.ir) return;
    let mm = copie.get(m.material);
    if (!mm) { mm = m.material.clone(); mm.clippingPlanes = piani; mm.clipShadows = true; copie.set(m.material, mm); }
    gr.add(new T.Mesh(m.geometry, mm));
  });
  const p = new T.Points(pts.geometry, pts.material); p.frustumCulled = false; p.renderOrder = 5; gr.add(p);
  return gr;
}
// visore (17/12): «Isola» mostra solo il tratto dell'area 2, ritagliato e grande, al posto dell'intero edificio.
// I piani di taglio sono nelle coordinate del plastico e si riportano nel mondo a ogni fotogramma (l'oggetto si muove).
let iv = null;
export function isolaVisore(on) {
  const o = oggetto.v; if (!o) return;
  if (!on) { if (iv) { o.pivot.remove(iv.g); o.contenuto.visible = true; iv = null; } return; }
  if (iv) return;
  const { o3, t3, n3, dOut } = zona, so = t3.dot(o3), no = n3.dot(o3);
  const loc = [new T.Plane(t3.clone(), -(so + 21 - 22.5)), new T.Plane(t3.clone().negate(), so + 21 + 22.5),
    new T.Plane(n3.clone(), -(no + dOut - 9)), new T.Plane(n3.clone().negate(), no + dOut + 4)];
  const piani = loc.map(p => p.clone()), g = new T.Group(), copie = new Map();
  o.contenuto.traverse(m => {
    if (!m.isMesh || m === pts) return;
    for (let x = m; x; x = x.parent) if (x === zona.ir) return;
    let mm = copie.get(m.material);
    if (!mm) { mm = m.material.clone(); mm.clippingPlanes = piani; copie.set(m.material, mm); }
    const c = new T.Mesh(m.geometry, mm); m.updateWorldMatrix(true, false);
    c.matrix.copy(o.contenuto.matrixWorld).invert().multiply(m.matrixWorld); c.matrix.decompose(c.position, c.quaternion, c.scale);
    c.castShadow = c.receiveShadow = true; g.add(c);
  });
  const p = new T.Points(pts.geometry, pts.material); p.frustumCulled = false; p.renderOrder = 5; g.add(p);
  g.position.set(-zona.centro.x, 0, -zona.centro.z);           // il centro del tratto va sul perno (e sulla maniglia)
  o.pivot.add(g); o.contenuto.visible = false;
  iv = { g, loc, piani };
}
function passoIsolaVisore() {
  if (!iv) return;
  iv.g.updateWorldMatrix(true, false);
  iv.piani.forEach((p, i) => p.copy(iv.loc[i]).applyMatrix4(iv.g.matrixWorld));
}
const CLASSI_Q = ['vetro_p1', 'vetro_pt', 'telaio', 'porta', 'parete'];
export function bilancio() {             // potenza attraverso il tratto, in kW (positiva = persa verso l'esterno)
  const a = D.aree || {}; let fin = 0, muro = 0;
  for (const c of CLASSI_Q) { const w = qDi(c) * (a[c] || 0) / 1000; if (c === 'parete') muro += w; else fin += w; }
  return { tot: fin + muro, finestre: fin, muro };
}
export function riassunto() {
  const b = bilancio(), v = b.tot >= 0 ? 'perde' : 'riceve';
  return `${etichetta()} · il tratto ${v} ${f1(Math.abs(b.tot))} kW (finestre e porte ${f1(Math.abs(b.finestre))}, muro ${f1(Math.abs(b.muro))})`;
}

// ------------------------------------------------------------------ stratigrafia della parete (E02)
// sezione orizzontale in scala, strati esplosi con i nomi, profilo di temperatura stazionario e flusso di calore
const SV = { esp: 0, cap: 0, part: [], acc: 0 };     // valori animati
export const sezione = { esploso: false };
const STILI = { 'Intonaco interno': ['#efe4cf', 'punti'], 'Mattoni pieni': ['#b5532f', 'mattoni'], 'Intonaco esterno': ['#d9cdb5', 'punti'],
  'Isolante (cappotto)': ['#f3d36b', 'onde'], 'Intonaco nuovo': ['#e6ddcb', 'punti'] };
export function stratiAttivi() { return stato.cappotto ? D.strati.cap : D.strati.atto; }
export function profilo(conCap = stato.cappotto) {       // temperature alle interfacce, da dentro a fuori
  const L = conCap ? D.strati.cap : D.strati.atto, Ri = D.strati.Rsi, Re = D.strati.Rse;
  const R = Ri + L.reduce((s, x) => s + x.s / 100 / x.l, 0) + Re, U = 1 / R, ti = tiOra(), te = teOra(), q = U * (ti - te);
  const th = [ti]; let t = ti - q * Ri; th.push(t);
  for (const x of L) { t -= q * x.s / 100 / x.l; th.push(t); }
  th.push(te); return { U, q, th, ti, te };
}
function colT(t, lo, hi) {               // da freddo (azzurro) a caldo (arancio)
  const k = Math.min(1, Math.max(0, (t - lo) / Math.max(1, hi - lo)));
  const a = [96, 165, 250], b = [251, 146, 60];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(',')})`;
}
function trama(x, tipo, x0, y0, w, h) {
  x.save(); x.beginPath(); x.rect(x0, y0, w, h); x.clip(); x.lineWidth = 1;
  if (tipo === 'mattoni') {
    x.strokeStyle = 'rgba(255,235,220,.35)'; const hm = 14;
    for (let y = y0, r = 0; y < y0 + h; y += hm, r++) { x.beginPath(); x.moveTo(x0, y); x.lineTo(x0 + w, y); x.stroke();
      for (let xx = x0 + (r % 2 ? w / 4 : w / 2); xx < x0 + w; xx += w / 2) { x.beginPath(); x.moveTo(xx, y); x.lineTo(xx, y + hm); x.stroke(); } }
  } else if (tipo === 'onde') {
    x.strokeStyle = 'rgba(120,80,0,.45)';
    for (let y = y0 + 6; y < y0 + h; y += 9) { x.beginPath(); for (let xx = 0; xx <= w; xx += 2) x.lineTo(x0 + xx, y + 3 * Math.sin(xx / Math.max(2, w) * Math.PI * 4)); x.stroke(); }
  } else {
    x.fillStyle = 'rgba(0,0,0,.12)';
    for (let i = 0; i < w * h / 60; i++) { const a = (i * 97.13) % 1, b = (i * 57.71) % 1; x.fillRect(x0 + ((i * 13.7) % w), y0 + ((i * 29.3 + i * a * 7) % h), 1.4, 1.4 + b); }
  }
  x.restore();
}
const fc = (v, n = 1) => (Math.round(v * 10 ** n) / 10 ** n).toFixed(n).replace('.', ',');
function aCapo(x, t, W) {                           // righe che stanno in W con il font attuale
  const out = []; let r = '';
  for (const p of t.split(' ')) { const prova = r ? r + ' ' + p : p; if (x.measureText(prova).width > W && r) { out.push(r); r = p; } else r = prova; }
  if (r) out.push(r); return out;
}
export function disegnaStrati(x, W, H, dt, suFondo) {
  if (!D?.strati) return;
  const k = 1 - Math.exp(-dt * 4);
  SV.esp += ((sezione.esploso ? 1 : 0) - SV.esp) * k; SV.cap += ((stato.cappotto ? 1 : 0) - SV.cap) * k;
  const e = SV.esp, L = D.strati.cap, P = profilo(SV.cap > .5), inverno = P.ti > P.te;
  const stretto = W < 560, fs = stretto ? 12 : 14;
  if (!suFondo) x.clearRect(0, 0, W, H);
  // intestazione
  x.textBaseline = 'alphabetic'; x.textAlign = 'left';
  x.fillStyle = '#f2f5f8'; x.font = `600 ${stretto ? 16 : 19}px "IBM Plex Sans", system-ui, sans-serif`;
  x.fillText('Parete MLP01 · muratura in mattoni pieni', 0, 22);
  x.fillStyle = '#9aa7b4'; x.font = `400 ${fs}px "IBM Plex Sans", system-ui, sans-serif`;
  x.fillText((SV.cap > .5 ? 'con cappotto 4 cm (ipotesi)' : 'com’è oggi') + ` · U ${fc(P.U, 3)} W/(m²K) · ${stretto ? 'sezione in scala' : 'sezione orizzontale in scala'}`, 0, 22 + fs + 6);
  // geometria della sezione
  const righeN = 3, top = 64 + righeN * (fs * 2 + 12), bot = H - (stretto ? 122 : 84), hS = bot - top;
  const muro = W * (stretto ? .5 : .46), kx = muro / 45, gap = e * (stretto ? 16 : 26);
  const sp = L.map((s, i) => s.s * kx * (s.nuovo ? SV.cap : 1));
  const tot = sp.reduce((a, b) => a + b, 0) + gap * (L.filter((s, i) => sp[i] > .5).length - 1);
  const x0 = (W - tot) / 2, aria = Math.min(60, x0 - 8);
  // ambienti: interno a sinistra, esterno a destra
  const gi = x.createLinearGradient(0, 0, x0, 0); gi.addColorStop(0, colT(P.ti, 0, 30).replace('rgb', 'rgba').replace(')', ',.05)')); gi.addColorStop(1, colT(P.ti, 0, 30).replace('rgb', 'rgba').replace(')', ',.28)'));
  x.fillStyle = gi; x.fillRect(0, top, x0, hS);
  const xe = x0 + tot, ge = x.createLinearGradient(xe, 0, W, 0); ge.addColorStop(0, colT(P.te, 0, 30).replace('rgb', 'rgba').replace(')', ',.28)')); ge.addColorStop(1, colT(P.te, 0, 30).replace('rgb', 'rgba').replace(')', ',.05)'));
  x.fillStyle = ge; x.fillRect(xe, top, W - xe, hS);
  x.fillStyle = '#f2f5f8'; x.font = `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`;
  x.fillText('INTERNO', 4, top + 18); x.textAlign = 'right'; x.fillText('ESTERNO', W - 4, top + 18);
  x.font = `400 ${fs}px "IBM Plex Sans", system-ui, sans-serif`; x.fillStyle = '#cfd6dd';
  x.textAlign = 'left'; x.fillText(`θi ${fc(P.ti)} °C`, 4, top + 18 + fs + 4); x.textAlign = 'right'; x.fillText(`θe ${fc(P.te)} °C`, W - 4, top + 18 + fs + 4);
  // strati
  const xs = []; let cx = x0;
  L.forEach((s, i) => {
    const w = sp[i]; xs.push([cx, w]); if (w <= .5) return;
    const [col, tipo] = STILI[s.nome] || ['#ccc', 'punti'];
    x.globalAlpha = s.nuovo ? Math.min(1, SV.cap * 1.4) : 1;
    x.fillStyle = col; x.fillRect(cx, top, w, hS); trama(x, tipo, cx, top, w, hS);
    x.strokeStyle = 'rgba(0,0,0,.35)'; x.strokeRect(cx + .5, top + .5, w - 1, hS - 1); x.globalAlpha = 1;
    cx += w + gap;
  });
  // quote sotto la sezione (righe alternate per gli strati sottili)
  x.strokeStyle = '#9aa7b4'; x.fillStyle = '#cfd6dd'; x.font = `500 ${fs - 1}px "IBM Plex Sans", system-ui, sans-serif`; x.textAlign = 'center';
  let riga = 0;
  L.forEach((s, i) => { const [a, w] = xs[i]; if (w <= .5) return;
    const y = bot + 16 + (w < 30 ? (riga++ % 2) * (fs + 4) : 0);
    x.globalAlpha = s.nuovo ? SV.cap : 1;
    x.beginPath(); x.moveTo(a, bot + 4); x.lineTo(a, y - 4); x.moveTo(a + w, bot + 4); x.lineTo(a + w, y - 4); x.moveTo(a, y - 8); x.lineTo(a + w, y - 8); x.stroke();
    x.fillText(fc(s.s, 0) + ' cm', a + w / 2, y + 6); x.globalAlpha = 1; });
  x.fillStyle = '#9aa7b4'; x.textAlign = 'left';
  const totT = `totale ${fc(L.reduce((t, s, i) => t + (s.nuovo ? s.s * SV.cap : s.s), 0), 0)} cm`;
  if (xe + 12 + x.measureText(totT).width < W - 2) x.fillText(totT, xe + 12, bot + 22);
  else { x.textAlign = 'right'; x.fillText(totT, W - 2, bot + 16 + 2 * (fs + 4) + 8); }
  // nomi degli strati (esploso): sopra la sezione, su due righe, con la linea di richiamo
  if (e > .02) {
    x.globalAlpha = e; x.textAlign = 'center';
    let n = 0;
    L.forEach((s, i) => { const [a, w] = xs[i]; if (w <= .5) return;
      const y = top - 10 - (n++ % righeN) * (fs * 2 + 10), cxm = a + w / 2, lam = `λ ${fc(s.l, 3)} W/(mK)`;
      x.font = `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`;
      const mw = Math.max(x.measureText(s.nome).width, x.measureText(lam).width) / 2 + 2, tx = Math.min(W - mw, Math.max(mw, cxm));   // il nome resta dentro il disegno
      x.strokeStyle = 'rgba(207,214,221,.6)'; x.beginPath(); x.moveTo(cxm, y + 4); x.lineTo(cxm, top); x.stroke();
      x.fillStyle = '#f2f5f8'; x.fillText(s.nome, tx, y - fs - 2);
      x.fillStyle = '#9aa7b4'; x.font = `400 ${fs - 1}px "IBM Plex Sans", system-ui, sans-serif`; x.fillText(lam, tx, y + 1); });
    x.globalAlpha = 1;
  }
  // profilo di temperatura: aria interna → superficie interna → strati → superficie esterna → aria esterna
  const lo = Math.min(P.ti, P.te) - 3, hi = Math.max(P.ti, P.te) + 3, Y = t => bot - 14 - (t - lo) / (hi - lo) * (hS - 50);
  const visti = L.map((s, i) => sp[i] > .5);
  // P.th: [θi, θsi, dopo lo strato 1, dopo lo strato 2, …, θe]; negli spazi dell'esploso la temperatura resta quella
  const pts2 = [[x0 - aria, P.th[0]]]; let th = P.th[1];
  L.forEach((s, i) => { const [a, w] = xs[i]; if (!visti[i]) return; pts2.push([a, th]); th = i + 2 < P.th.length - 1 ? P.th[i + 2] : th; pts2.push([a + w, th]); });
  pts2.push([xe + aria, P.te]);
  x.save(); x.shadowColor = 'rgba(255,255,255,.6)'; x.shadowBlur = 8; x.strokeStyle = '#ffffff'; x.lineWidth = 2.5; x.beginPath();
  pts2.forEach(([a, t], i) => i ? x.lineTo(a, Y(t)) : x.moveTo(a, Y(t))); x.stroke(); x.restore();
  x.fillStyle = '#fff'; pts2.slice(1, -1).forEach(([a, t]) => { x.beginPath(); x.arc(a, Y(t), 3, 0, 7); x.fill(); });
  x.font = `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`; x.fillStyle = '#fff';
  const si = pts2[1], se = pts2[pts2.length - 2];
  const tSi = `θsi ${fc(si[1])} °C`, tSe = `θse ${fc(se[1])} °C`;
  if (si[0] - 6 - x.measureText(tSi).width > 2) { x.textAlign = 'right'; x.fillText(tSi, si[0] - 6, Y(si[1]) - 8); }
  else { x.textAlign = 'left'; x.fillText(tSi, 2, Y(si[1]) - 12 - fs); }
  if (se[0] + 6 + x.measureText(tSe).width < W - 2) { x.textAlign = 'left'; x.fillText(tSe, se[0] + 6, Y(se[1]) - 8); }
  else { x.textAlign = 'right'; x.fillText(tSe, W - 2, Y(se[1]) - 12 - fs); }
  // flusso di calore: particelle che attraversano la parete, più fitte con più watt, colorate con la temperatura
  const verso = inverno ? 1 : -1, qa = Math.abs(P.q), nObb = Math.min(90, Math.round(qa * 1.6)), vel = 40 + qa * 2.2;
  SV.acc += dt * nObb / ((xe + aria - (x0 - aria)) / vel);
  while (SV.acc > 1) { SV.acc -= 1; SV.part.push({ x: verso > 0 ? x0 - aria : xe + aria, y: top + 26 + Math.random() * (hS - 60), v: vel * (.85 + Math.random() * .3) }); }
  const tA = xx => { for (let i = 1; i < pts2.length; i++) if (xx <= pts2[i][0]) { const [a, ta] = pts2[i - 1], [b, tb] = pts2[i]; return ta + (tb - ta) * ((xx - a) / Math.max(1e-3, b - a)); } return P.te; };
  SV.part = SV.part.filter(p => { p.x += verso * p.v * dt; return p.x > x0 - aria - 2 && p.x < xe + aria + 2; });
  for (const p of SV.part) {
    const f = Math.min(1, Math.min(p.x - (x0 - aria), xe + aria - p.x) / 18);
    x.globalAlpha = .85 * f; x.fillStyle = colT(tA(p.x), lo, hi);
    x.beginPath(); x.moveTo(p.x + verso * 7, p.y); x.lineTo(p.x - verso * 3, p.y - 4); x.lineTo(p.x - verso * 3, p.y + 4); x.closePath(); x.fill();
  }
  x.globalAlpha = 1;
  // in basso: il conto
  x.textAlign = 'left'; x.fillStyle = '#f2f5f8'; x.font = `600 ${fs + 1}px "IBM Plex Sans", system-ui, sans-serif`;
  const qt = `q = U·(θi − θe) = ${fc(P.U, 3)} × (${fc(P.ti)} − ${P.te < 0 ? '(' + fc(P.te) + ')' : fc(P.te)}) = ${fc(Math.abs(P.q), 0)} W/m² ${inverno ? 'verso l’esterno' : 'verso l’interno'}`;
  const qL = aCapo(x, qt, W);
  x.font = `400 ${fs - 2}px "IBM Plex Sans", system-ui, sans-serif`;
  const nota = 'Calcolo stazionario, Rsi 0,13 e Rse 0,04 m²K/W. Fonte: ' + D.strati.fonte + (SV.cap > .5 ? ' · ' + D.strati.fonte_cap : '');
  let nL = aCapo(x, nota, W);
  if (nL.length > 2) { nL = nL.slice(0, 2); let r = nL[1]; while (r && x.measureText(r + '…').width > W) r = r.slice(0, -1); nL[1] = r + '…'; }
  const lq = fs + 6, ln = fs + 1;                       // il conto e la fonte stanno in fondo, a capo se lo spazio è stretto
  let y = H - 4 - nL.length * ln - qL.length * lq - 2;
  x.fillStyle = '#f2f5f8'; x.font = `600 ${fs + 1}px "IBM Plex Sans", system-ui, sans-serif`;
  qL.forEach(r => { y += lq; x.fillText(r, 0, y); });
  x.fillStyle = '#8593a0'; x.font = `400 ${fs - 2}px "IBM Plex Sans", system-ui, sans-serif`;
  y += 2;
  nL.forEach(r => { y += ln; x.fillText(r, 0, y); });
}
