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
export function interventi(v) {           // un solo interruttore: vetri basso-emissivi + cappotto 4 cm (E02 intervento 3)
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
  if (c === 'parete' && stato.cappotto) t += ' · cappotto 4 cm (E02 int. 3)';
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
function separa(v, x0, x1, gap) {                // etichette in fila: centro voluto v.c, larghezza v.w → v.x senza sovrapposizioni
  v.forEach((e, i) => { e.x = Math.max(e.c, x0 + e.w / 2, i ? v[i - 1].x + v[i - 1].w / 2 + gap + e.w / 2 : -Infinity); });
  for (let i = v.length - 1; i >= 0; i--) v[i].x = Math.min(v[i].x, i < v.length - 1 ? v[i + 1].x - v[i + 1].w / 2 - gap - v[i].w / 2 : x1 - v[i].w / 2);
  v.forEach((e, i) => { e.x = Math.max(e.x, x0 + e.w / 2, i ? v[i - 1].x + v[i - 1].w / 2 + gap + e.w / 2 : -Infinity); });
  return v;
}
function aCapo(x, t, W) {                           // righe che stanno in W con il font attuale
  const out = []; let r = '';
  for (const p of t.split(' ')) { const prova = r ? r + ' ' + p : p; if (x.measureText(prova).width > W && r) { out.push(r); r = p; } else r = prova; }
  if (r) out.push(r); return out;
}
export function disegnaStrati(x, W, H, dt, suFondo, nomi = false, largo = false) {   // nomi: etichette degli strati sempre visibili (riquadro «Stratigrafia», 18/12)
  if (!D?.strati) return;
  const k = 1 - Math.exp(-dt * 4);
  SV.esp += ((sezione.esploso ? 1 : 0) - SV.esp) * k; SV.cap += ((stato.cappotto ? 1 : 0) - SV.cap) * k;
  const e = SV.esp, L = D.strati.cap, P = profilo(SV.cap > .5), inverno = P.ti > P.te;
  const stretto = !largo && W < 560, fs = stretto ? 12 : 14;
  if (!suFondo) x.clearRect(0, 0, W, H);
  // intestazione
  x.textBaseline = 'alphabetic'; x.textAlign = 'left';
  x.fillStyle = '#f2f5f8'; x.font = `600 ${stretto ? 16 : 19}px "IBM Plex Sans", system-ui, sans-serif`;
  x.fillText('Parete MLP01 · muratura in mattoni pieni', 0, 22);
  x.fillStyle = '#9aa7b4'; x.font = `400 ${fs}px "IBM Plex Sans", system-ui, sans-serif`;
  x.fillText((SV.cap > .5 ? 'con cappotto 4 cm (E02 int. 3)' : 'com’è oggi') + ` · U ${fc(P.U, 3)} W/(m²K) · ${stretto ? 'sezione in scala' : 'sezione orizzontale in scala'}`, 0, 22 + fs + 6);
  // geometria della sezione
  let righeN = 3;                                   // righe dei nomi: quante ne servono perché le etichette non si tocchino
  if (nomi || e > .02) {
    const lw = L.filter(s => !s.nuovo || SV.cap > .02).map(s => { x.font = `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`; const a = x.measureText(s.nome).width;
      x.font = `400 ${fs - 1}px "IBM Plex Sans", system-ui, sans-serif`; return Math.max(a, x.measureText(`λ ${fc(s.l, 3)} W/(mK)`).width) + 12; });
    righeN = 1; while (righeN < 3 && [...Array(righeN).keys()].some(r => lw.filter((_, i) => i % righeN === r).reduce((t, v) => t + v + 8, 0) > W)) righeN++;
  }
  const top = 64 + righeN * (fs * 2 + 12), bot = H - (stretto ? 122 : 84), hS = bot - top;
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
  // quote sotto la sezione: una riga, testi spostati di lato quando gli strati sono sottili (18/12: niente sovrapposizioni)
  x.strokeStyle = '#9aa7b4'; x.font = `500 ${fs - 1}px "IBM Plex Sans", system-ui, sans-serif`; x.textAlign = 'center';
  const qv = [];
  L.forEach((s, i) => { const [a, w] = xs[i]; if (w <= .5) return;
    x.globalAlpha = s.nuovo ? SV.cap : 1;
    x.beginPath(); x.moveTo(a, bot + 4); x.lineTo(a, bot + 14); x.moveTo(a + w, bot + 4); x.lineTo(a + w, bot + 14); x.moveTo(a, bot + 10); x.lineTo(a + w, bot + 10); x.stroke();
    const t = fc(s.s, 0) + ' cm'; qv.push({ t, c: a + w / 2, w: x.measureText(t).width, al: x.globalAlpha }); x.globalAlpha = 1; });
  const totT = `totale ${fc(L.reduce((t, s, i) => t + (s.nuovo ? s.s * SV.cap : s.s), 0), 0)} cm`, wT = x.measureText(totT).width;
  qv.push({ t: totT, c: xe + 14 + wT / 2, w: wT, al: 1, tot: true });
  const yq = bot + 28;
  separa(qv, 2, W - 2, 10).forEach((v, i) => {
    x.globalAlpha = v.al; x.fillStyle = v.tot ? '#9aa7b4' : '#cfd6dd'; x.fillText(v.t, v.x, yq);
    if (!v.tot && Math.abs(v.x - v.c) > 3) { x.beginPath(); x.moveTo(v.c, bot + 12); x.lineTo(v.x, yq - fs + 1); x.stroke(); }   // richiamo al proprio strato
  }); x.globalAlpha = 1;
  // nomi degli strati: sopra la sezione, distribuiti su una o più righe senza sovrapposizioni, su fondo scuro, con il richiamo
  const eN = nomi ? 1 : e;
  if (eN > .02) {
    x.globalAlpha = eN; x.textAlign = 'center';
    const et = []; x.font = `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`;
    L.forEach((s, i) => { const [a, w] = xs[i]; if (w <= .5) return; const lam = `λ ${fc(s.l, 3)} W/(mK)`;
      const nm = s.nome; let wn = x.measureText(nm).width; x.font = `400 ${fs - 1}px "IBM Plex Sans", system-ui, sans-serif`;
      wn = Math.max(wn, x.measureText(lam).width) + 12; x.font = `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`;
      et.push({ nm, lam, c: a + w / 2, w: wn }); });
    // quante righe servono: si prova con 1, 2, 3 righe (etichette alternate) finché ciascuna riga sta nella larghezza
    const nr = righeN;
    const hR = fs * 2 + 12;
    for (let r = nr - 1; r >= 0; r--) {               // prima le righe alte: i loro richiami passano dietro le etichette basse
      const riga = separa(et.filter((_, i) => i % nr === r), 0, W, 8), yb = top - 8 - r * hR;
      for (const v of riga) {
        x.strokeStyle = 'rgba(207,214,221,.55)'; x.lineWidth = 1; x.beginPath(); x.moveTo(v.x, yb); x.lineTo(v.x, yb + 4); x.lineTo(v.c, top - 2); x.stroke();
        x.fillStyle = 'rgba(16,20,27,.82)'; x.beginPath(); x.roundRect ? x.roundRect(v.x - v.w / 2, yb - fs * 2 - 4, v.w, fs * 2 + 6, 6) : x.rect(v.x - v.w / 2, yb - fs * 2 - 4, v.w, fs * 2 + 6); x.fill();
        x.font = `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`; x.fillStyle = '#f2f5f8'; x.fillText(v.nm, v.x, yb - fs - 3);
        x.font = `400 ${fs - 1}px "IBM Plex Sans", system-ui, sans-serif`; x.fillStyle = '#9aa7b4'; x.fillText(v.lam, v.x, yb - 1);
      }
    }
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
  x.font = `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`; x.fillStyle = '#fff';
  const si = pts2[1], se = pts2[pts2.length - 2];
  const tSi = `θsi ${fc(si[1])} °C`, tSe = `θse ${fc(se[1])} °C`;
  const pill = (t, xx, yy, al) => {                  // testo su fondo scuro: resta leggibile sopra frecce e linee
    const w = x.measureText(t).width, x0 = al === 'right' ? xx - w : xx;
    x.fillStyle = 'rgba(16,20,27,.78)'; x.beginPath(); x.roundRect ? x.roundRect(x0 - 5, yy - fs - 1, w + 10, fs + 7, 5) : x.rect(x0 - 5, yy - fs - 1, w + 10, fs + 7); x.fill();
    x.fillStyle = '#fff'; x.textAlign = al; x.fillText(t, xx, yy);
  };
  const yIntesta = top + 18 + 2 * fs + 10;           // sotto «INTERNO / θi» e «ESTERNO / θe»
  if (si[0] - 10 - x.measureText(tSi).width > 2) pill(tSi, si[0] - 10, Math.max(yIntesta, Y(si[1]) - 10), 'right');
  else pill(tSi, 6, Math.max(yIntesta, Y(si[1]) - 14 - fs), 'left');
  if (se[0] + 10 + x.measureText(tSe).width < W - 2) pill(tSe, se[0] + 10, Math.min(bot - 6, Y(se[1]) + fs + 8), 'left');
  else pill(tSe, W - 6, Math.min(bot - 6, Y(se[1]) + fs + 12), 'right');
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

// ------------------------------------------------------------------ sezione 3D della parete (17/12/2026)
// Richiesta dell'utente: «entrare» nella facciata e mettersi in sezione. A sinistra l'interno (inventato: un'aula studio
// con tavoli, studenti seduti e persone che camminano), a destra l'esterno; in mezzo la parete MLP01 tagliata, con gli
// strati in scala vera. Il taglio passa nel muro pieno oppure in una finestra (vetrocamera 4-12-4, telaio in legno).
// I puntini del calore vanno dal caldo al freddo e sono tanto più fitti quanto più alto è q. Spessori, λ, U e
// temperature: dati/fisica.json (E02, E03); stanza ed esterno sono scenografia, senza misure dichiarate.
// Unità: metri. x attraverso la parete (faccia interna in x = 0, esterno verso +x), y in alto (pavimento interno 0),
// il taglio è il piano z = 0 e la stanza va verso -z.
export const sez = { finestra: false, scala: 1 };   // scala: etichette più grandi sul telefono in verticale
const Z = { g: null, lay: [], esp: 0, cap: 0, fin: null, part: [], acc: [0, 0, 0], pers: [], testi: {}, stag: '', nuovo: true };
const HT = 4.4, HS = 4.0, BOT = -1.2, GE = -0.29, LZ = 8.5, XI = -6.6, DAV = .95, ARC = 2.85, FIN = [-1.35, 0], FIN2 = [-5.1, -3.75];
function trama3(tipo, col) {                     // texture ripetibile di un materiale (1 ripetizione = k metri)
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  x.fillStyle = col; x.fillRect(0, 0, 256, 256);
  if (tipo === 'mattoni') {                      // corsi di 5,5 cm + giunto 1 cm, mattoni da 25 cm (8 corsi in 52 cm)
    const h = 256 / 8, w = 128;
    for (let r = 0; r < 8; r++) for (let j = -1; j < 3; j++) {
      const x0 = j * w + (r % 2 ? w / 2 : 0); x.fillStyle = `hsl(${14 + ((r * 7 + j * 13) % 9) - 4}, ${52 + ((r * 5 + j * 3) % 12)}%, ${38 + ((r * 11 + j * 17) % 10)}%)`;
      x.fillRect(x0 + 2.5, r * h + 2.5, w - 5, h - 5);
    }
  } else if (tipo === 'onde') {
    x.strokeStyle = 'rgba(150,100,0,.55)'; x.lineWidth = 3;
    for (let y = 8; y < 256; y += 22) { x.beginPath(); for (let xx = 0; xx <= 256; xx += 4) x.lineTo(xx, y + 7 * Math.sin(xx / 256 * Math.PI * 4)); x.stroke(); }
  } else if (tipo === 'terra') {
    for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${i % 3 ? '60,40,25' : '170,140,100'},.35)`; x.fillRect((i * 73.3) % 256, (i * 151.7) % 256, 3, 3); }
  } else {
    for (let i = 0; i < 1400; i++) { x.fillStyle = i % 2 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.12)'; x.fillRect((i * 97.13) % 256, (i * 57.71 + i * .37) % 256, 2, 2); }
  }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function scatola(x0, x1, y0, y1, z0, z1, mat, k = 1) {     // parallelepipedo con UV in metri (k metri per ripetizione)
  const g = new T.BoxGeometry(x1 - x0, y1 - y0, z1 - z0); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    uv.setXY(i, (ax > .5 ? p.getZ(i) : p.getX(i)) / k, (ay > .5 ? p.getZ(i) : p.getY(i)) / k);
  }
  return new T.Mesh(g, mat);
}
const matS = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: .85, ...o });
function cartello(w, h = w / 4) {                // etichetta sempre rivolta a chi guarda, testo su canvas
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * h / w);
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  const s = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(w, h, 1); s.renderOrder = 20; s.userData = { c, tex, testo: '', w, h };
  return s;
}
function scriviCartello(s, righe, stile = {}) {   // righe: [[testo, dimensione relativa, colore, peso]]; stile.pallino: colore dello strato
  const k = JSON.stringify([righe, stile]); if (s.userData.testo === k) return; s.userData.testo = k;
  const { c, tex } = s.userData, x = c.getContext('2d'), W = c.width, H = c.height;
  x.clearRect(0, 0, W, H);
  const r = Math.min(H / 2 - 3, 46), forma = () => { x.beginPath(); x.roundRect ? x.roundRect(3, 3, W - 6, H - 6, r) : x.rect(3, 3, W - 6, H - 6); };
  // vetro «liquid glass», come i pannelli del visore: velato, riflesso in alto, bordo chiaro
  x.save(); forma(); x.clip();
  x.fillStyle = 'rgba(18,22,30,.62)'; x.fillRect(0, 0, W, H);
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(255,255,255,.26)'); g.addColorStop(.45, 'rgba(255,255,255,.06)'); g.addColorStop(1, 'rgba(255,255,255,.14)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const sp = x.createLinearGradient(0, 0, 0, H * .3); sp.addColorStop(0, 'rgba(255,255,255,.5)'); sp.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = sp; x.fillRect(r * .6, 0, W - r * 1.2, H * .3); x.restore();
  forma(); x.strokeStyle = 'rgba(255,255,255,.42)'; x.lineWidth = 3; x.stroke();
  const font = (p, px) => `${p || 600} ${px}px "IBM Plex Sans", system-ui, sans-serif`;
  if (stile.pallino) {                           // una riga: pallino, nome in grassetto, spessore in chiaro
    const [nome, cm] = righe, R = H * .17, x0 = H * .42;
    x.fillStyle = stile.pallino; x.beginPath(); x.arc(x0, H / 2, R, 0, 7); x.fill(); x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 2; x.stroke();
    let px = Math.round(H * .44); const largo = () => { x.font = font(600, px); const a = x.measureText(nome).width; x.font = font(400, px); return a + px * .5 + x.measureText(cm).width; };
    while (px > 10 && largo() > W - x0 - R - H * .55) px -= 2;
    x.textBaseline = 'middle'; x.textAlign = 'left'; let xx = x0 + R + H * .2;
    x.font = font(600, px); x.fillStyle = '#f2f5f8'; x.fillText(nome, xx, H / 2 + 1); xx += x.measureText(nome).width + px * .5;
    x.font = font(400, px); x.fillStyle = '#9fd6ea'; x.fillText(cm, xx, H / 2 + 1);
  } else {
    if (stile.barra) { x.fillStyle = stile.barra; x.beginPath(); x.roundRect ? x.roundRect(H * .1, H * .2, H * .07, H * .6, H * .035) : x.rect(H * .1, H * .2, H * .07, H * .6); x.fill(); }   // colore del materiale
    const tot = righe.reduce((a, [, d]) => a + d, 0), u = (H * .8) / tot; let y = H * .1;
    x.textAlign = 'center'; x.textBaseline = 'top';
    for (const [t, d, col, peso] of righe) {
      let px = Math.round(u * d * .86); x.font = font(peso, px);
      while (px > 10 && x.measureText(t).width > W * .88) { px -= 2; x.font = font(peso, px); }   // il testo sta nel cartello
      x.fillStyle = col || '#f2f5f8'; x.fillText(t, W / 2, y + (u * d * .86 - px) / 2); y += u * d; }
  }
  tex.needsUpdate = true;
}
function asta3(mat, r = .012) { const m = new T.Mesh(new T.CylinderGeometry(r, r, 1, 8), mat); m.userData.asta = true; return m; }
function tra(m, a, b) {                          // cilindro unitario steso tra due punti
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1e-4;
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); m.scale.set(1, L, 1);
  m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(dx / L, dy / L, dz / L));
}
// persone (17/12 sera): sagome articolate fatte di capsule, sempre riconoscibili come persone anche nel visore
// (i modelli CC0 del plastico nel Quest apparivano come colonne). Guardano +x; userData.anima(t) muove gambe e braccia.
const GP = {}, geoP = (k, f) => GP[k] ??= f();
const PELLI = [0xf1c7a5, 0xd9a57e, 0xa86f4c, 0xf3d4bb, 0xc68a5e], PANT = [0x2f3a4f, 0x4a4f57, 0x6b5a45, 0x1f2630, 0x3d4a3a],
  CAPELLI = [0x3b2a20, 0x1d1a18, 0x8a6a3e, 0x5a3a26, 0xb98a52];
function arto(l, r, mat) { const piv = new T.Group(), m = new T.Mesh(geoP(`c${l}${r}`, () => new T.CapsuleGeometry(r, l - 2 * r, 4, 10)), mat); m.position.y = -l / 2; piv.add(m); return piv; }
function persona(tipo, maglia, idx = 0) {
  const seduto = tipo.includes('Sitting'), donna = tipo.startsWith('Female');
  const pelle = matS(PELLI[idx % 5]), pant = matS(PANT[(idx + 2) % 5]), cam = matS(maglia), cap = matS(CAPELLI[(idx + 1) % 5]), scarpe = matS(0x24262a);
  const g = new T.Group(), cor = new T.Group(); g.add(cor); cor.position.y = seduto ? .54 : .95;
  const gambe = [], braccia = [];
  for (const s of [-1, 1]) {
    const co = arto(.46, .078, pant); co.position.z = s * .095;
    const st = arto(.46, .062, pant); st.position.y = -.46; co.add(st);
    const pi = new T.Mesh(geoP('pie', () => new T.BoxGeometry(.25, .08, .1)), scarpe); pi.position.set(.06, -.45, 0); st.add(pi);
    cor.add(co); gambe.push([co, st]);
  }
  const bu = new T.Group(); cor.add(bu);
  const tor = new T.Mesh(geoP('tor', () => new T.CapsuleGeometry(.15, .26, 4, 12)), cam); tor.scale.set(.72, 1, 1.28); tor.position.y = .29; bu.add(tor);
  const bac = new T.Mesh(geoP('bac', () => new T.CapsuleGeometry(.13, .06, 4, 10)), pant); bac.scale.set(.82, 1, 1.32); bac.position.y = .03; bu.add(bac);
  const col = new T.Mesh(geoP('col', () => new T.CylinderGeometry(.045, .05, .1, 10)), pelle); col.position.y = .58; bu.add(col);
  const te = new T.Group(); te.position.y = .72; bu.add(te);
  const vi = new T.Mesh(geoP('testa', () => new T.SphereGeometry(.105, 16, 12)), pelle); vi.scale.set(.95, 1.1, .9); te.add(vi);
  const ca = new T.Mesh(geoP('cap', () => new T.SphereGeometry(.113, 16, 10, 0, Math.PI * 2, 0, Math.PI * .55)), cap); ca.position.set(-.012, .02, 0); ca.rotation.z = .25; te.add(ca);
  if (donna) { const co2 = new T.Mesh(geoP('coda', () => new T.CapsuleGeometry(.075, .16, 4, 8)), cap); co2.position.set(-.07, -.07, 0); co2.scale.z = 1.3; te.add(co2); }
  for (const s of [-1, 1]) { const oc = new T.Mesh(geoP('occhio', () => new T.SphereGeometry(.014, 8, 6)), matS(0x1d1d1f)); oc.position.set(.092, .015, s * .035); te.add(oc); }
  for (const s of [-1, 1]) {
    const sp = arto(.3, .052, cam); sp.position.set(0, .5, s * .2); bu.add(sp);
    const av = arto(.27, .043, pelle); av.position.y = -.3; sp.add(av);
    const ma = new T.Mesh(geoP('mano', () => new T.SphereGeometry(.046, 10, 8)), pelle); ma.position.y = -.28; av.add(ma);
    braccia.push([sp, av]);
  }
  if (seduto) {                                  // seduto al tavolo: cosce in avanti, mani sul piano (0,76 m)
    for (const [co, st] of gambe) { co.rotation.z = Math.PI / 2; st.rotation.z = -Math.PI / 2; }
    bu.rotation.z = -.08;
    for (const [sp, av] of braccia) { sp.rotation.z = .35; av.rotation.z = 1.4; }
    g.userData.anima = t => { braccia.forEach(([, av], i) => { av.rotation.z = 1.4 + .06 * Math.sin(t * 9 + i * 2 + idx); }); te.rotation.z = -.12 + .05 * Math.sin(t * .7 + idx); };
  } else {
    g.userData.anima = ph => {                   // camminata: gambe e braccia in opposizione, ginocchio piegato in fase di ritorno
      const a = .42 * Math.sin(ph);
      gambe.forEach(([co, st], i) => { const s = i ? -1 : 1; co.rotation.z = s * a; st.rotation.z = -Math.max(0, -Math.sin(ph + (i ? Math.PI : 0))) * .7; });
      braccia.forEach(([sp, av], i) => { sp.rotation.z = (i ? 1 : -1) * a * .8; av.rotation.z = .25; });
    };
    g.userData.anima(0);
  }
  return g;
}
function costruisciMuro() {                      // strati della parete con le aperture del taglio scelto
  const L = D.strati.cap, aperture = sez.finestra ? [FIN, FIN2] : [FIN2];
  const mats = {
    'Intonaco interno': matS(0xefe4cf, { map: trama3('punti', '#efe4cf') }), 'Mattoni pieni': matS(0xffffff, { map: trama3('mattoni', '#d8cbb5') }),
    'Intonaco esterno': matS(0xffffff, { map: trama3('punti', '#d9cdb5') }), 'Isolante (cappotto)': matS(0xffffff, { map: trama3('onde', '#f3d36b') }),
    'Intonaco nuovo': matS(0xffffff, { map: trama3('punti', '#e6ddcb') }) };
  L.forEach((s, i) => {
    const g = Z.lay[i]; g.clear(); const w = s.s / 100, mt = mats[s.nome], k = s.nome === 'Mattoni pieni' ? .52 : .5; g.userData.mat = mt;
    const y0 = s.nuovo ? GE : BOT;
    const seg = []; let z = -LZ;
    for (const [a, b] of aperture.slice().sort((p, q) => p[0] - q[0])) { seg.push([z, a, false]); seg.push([a, b, true]); z = b; }
    if (z < 0) seg.push([z, 0, false]);
    for (const [a, b, ap] of seg) {
      if (b - a < 1e-3) continue;
      if (!ap) g.add(scatola(0, w, y0, HT, a, b, mt, k));
      else { g.add(scatola(0, w, y0, DAV, a, b, mt, k)); g.add(scatola(0, w, ARC, HT, a, b, mt, k)); }
    }
    if (s.nome === 'Mattoni pieni') {             // serramenti nelle aperture (dentro lo spessore dei mattoni)
      const legno = matS(0x7a4a2a, { roughness: .7 }), vetro = new T.MeshStandardMaterial({ color: 0xbfe3f0, transparent: true, opacity: .3, roughness: .05, metalness: .1, depthWrite: false });
      const pietra = matS(0xd9d4c8);
      for (const [a, b] of aperture) {
        const taglio = b === 0;
        g.add(scatola(.10, .17, DAV, DAV + .08, a, b, legno), scatola(.10, .17, ARC - .08, ARC, a, b, legno));
        g.add(scatola(.10, .17, DAV, ARC, a, a + .08, legno)); if (!taglio) g.add(scatola(.10, .17, DAV, ARC, b - .08, b, legno));
        for (const xv of [.125, .141]) { const v = scatola(xv, xv + .004, DAV + .08, ARC - .08, a + .08, taglio ? b : b - .08, vetro); v.renderOrder = 2; v.userData.vetro = true; g.add(v); }
        g.add(scatola(.17, .44, DAV - .05, DAV, a - .03, b + (taglio ? 0 : .03), pietra));         // davanzale esterno in pietra
        g.add(scatola(-.03, .10, DAV - .03, DAV, a, b, matS(0xb89470)));                           // davanzale interno in legno
      }
    }
  });
  Z.fin = sez.finestra;
}
export function sezione3D(opz = {}) {
  if (Z.g) { Z.palco && (Z.palco.visible = !!opz.palco); return Z.g; }
  const g = new T.Group(); g.name = 'sezione-parete'; Z.g = g;
  // cielo e terreno lontano
  const cg = new T.SphereGeometry(70, 32, 16), cc = []; const p = cg.attributes.position;
  for (let i = 0; i < p.count; i++) cc.push(0, 0, 0);
  cg.setAttribute('color', new T.Float32BufferAttribute(cc, 3));
  Z.cielo = new T.Mesh(cg, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false })); Z.cielo.renderOrder = -10; g.add(Z.cielo);
  const prato = new T.Mesh(new T.CircleGeometry(65, 48, 0, Math.PI), matS(0x7d9358)); prato.rotation.x = Math.PI / 2; prato.position.y = GE - .01; Z.prato = prato; g.add(prato);
  // strati della parete
  D.strati.cap.forEach(() => { const l = new T.Group(); Z.lay.push(l); g.add(l); });
  costruisciMuro();
  // interno (inventato): pavimento, soffitto, pareti di fondo, terra sotto
  const taglio = matS(0x4d4741), terra = matS(0xffffff, { map: trama3('terra', '#7a6450') });
  const pav = scatola(XI, 0, -.35, 0, -LZ, 0, [taglio, taglio, matS(0xcdbfa9, { map: trama3('punti', '#cdbfa9') }), taglio, taglio, taglio], .8);
  pav.material = [taglio, taglio, matS(0xffffff, { map: trama3('punti', '#cdbfa9') }), taglio, taglio, taglio]; g.add(pav);
  g.add(scatola(XI, 0, BOT, -.35, -LZ, 0, terra, 1.2));
  const sof = scatola(XI, 0, HS, HT, -LZ, 0, matS(0xf2eee6)); sof.material = [taglio, taglio, taglio, matS(0xf4f1ea), taglio, taglio]; g.add(sof);
  g.add(scatola(XI - .25, XI, BOT, HT, -LZ, 0, matS(0xece6da)), scatola(XI, 0, 0, HS, -LZ - .25, -LZ, matS(0xe9e2d4)));
  const arredi = new T.Group(); g.add(arredi);
  const legno = matS(0xc8a27a, { roughness: .6 }), ferro = matS(0x3a3d42, { roughness: .5, metalness: .4 });
  const tinte = [0x2f5d8a, 0xb23a48, 0x3e8e5e, 0xe0b04a, 0x6b4ea2, 0xdedede, 0x2b2b2b, 0xd2733c];
  let nt = 0; Z.seduti = [];
  for (const zc of [-2.4, -6.0]) {               // due tavoli lunghi da studio, sedie, studenti, portatili e libri
    const xc = -2.7;
    arredi.add(scatola(xc - .45, xc + .45, .72, .76, zc - 1.2, zc + 1.2, legno, .6));
    for (const [dx, dz] of [[-.4, -1.1], [.4, -1.1], [-.4, 1.1], [.4, 1.1]]) arredi.add(scatola(xc + dx - .025, xc + dx + .025, 0, .72, zc + dz - .025, zc + dz + .025, ferro));
    for (const lato of [-1, 1]) for (const dz of [-.65, .65]) {
      const sx = xc + lato * .78;
      arredi.add(scatola(sx - .2, sx + .2, .43, .47, zc + dz - .2, zc + dz + .2, ferro), scatola(sx + lato * .2 - .02, sx + lato * .2 + .02, .47, .9, zc + dz - .2, zc + dz + .2, ferro));
      for (const [ex, ez] of [[-.17, -.17], [.17, -.17], [-.17, .17], [.17, .17]]) arredi.add(scatola(sx + ex - .015, sx + ex + .015, 0, .43, zc + dz + ez - .015, zc + dz + ez + .015, ferro));
      if ((nt++ % 4) === 3) continue;            // qualche sedia libera
      const p = persona(nt % 2 ? 'Male_Sitting' : 'Female_Sitting', tinte[nt % tinte.length], nt); Z.seduti.push(p);
      p.position.set(sx + lato * .02, 0, zc + dz); p.rotation.y = lato < 0 ? 0 : Math.PI; arredi.add(p);
      const lx = xc + lato * .22;                // portatile davanti allo studente
      arredi.add(scatola(lx - .12, lx + .12, .76, .78, zc + dz - .16, zc + dz + .16, matS(0x9aa1a8, { metalness: .5, roughness: .4 })));
      const sch = new T.Mesh(new T.PlaneGeometry(.3, .2), new T.MeshBasicMaterial({ color: 0xcfe6ff, side: T.DoubleSide }));
      sch.position.set(lx - lato * .11, .88, zc + dz); sch.rotation.set(0, lato < 0 ? -Math.PI / 2 : Math.PI / 2, 0); sch.rotateX(-.25); arredi.add(sch);
    }
    for (let j = 0; j < 3; j++) arredi.add(scatola(xc - .08 + j * .02, xc + .1 + j * .02, .76 + j * .03, .79 + j * .03, zc + .05, zc + .32, matS([0xb02a2a, 0x2b3d5e, 0x4c6b45][j])));
    const lamp = new T.Mesh(new T.CylinderGeometry(.12, .32, .22, 20, 1, true), matS(0x2b2b2b, { side: T.DoubleSide }));
    lamp.position.set(xc, 2.6, zc); arredi.add(lamp);
    const luce = new T.Mesh(new T.CircleGeometry(.3, 20), new T.MeshBasicMaterial({ color: 0xffe2b0 })); luce.rotation.x = Math.PI / 2; luce.position.set(xc, 2.5, zc); arredi.add(luce);
    const filo = asta3(ferro, .006); tra(filo, [xc, 2.7, zc], [xc, HS, zc]); arredi.add(filo);
    const pl = new T.PointLight(0xffd9a8, 5, 9, 1.6); pl.position.set(xc, 2.3, zc); arredi.add(pl);
  }
  for (let j = 0; j < 4; j++) {                  // libreria contro la parete di fondo
    const z0 = -7.6 + j * 1.05;
    arredi.add(scatola(XI, XI + .38, 0, 2.2, z0, z0 + 1, matS(0x6b4a2b)));
    for (let r = 0; r < 4; r++) for (let b = 0; b < 9; b++) arredi.add(scatola(XI + .38, XI + .4, .15 + r * .52, .15 + r * .52 + .3 + ((b * 7 + r) % 3) * .04, z0 + .06 + b * .1, z0 + .14 + b * .1, matS(tinte[(b + r * 3) % tinte.length])));
  }
  const vaso = (x, z) => { arredi.add(scatola(x - .18, x + .18, 0, .4, z - .18, z + .18, matS(0xb4643c)));
    const f = new T.Mesh(new T.IcosahedronGeometry(.45, 1), matS(0x4f7a3a, { flatShading: true })); f.position.set(x, .85, z); arredi.add(f); };
  vaso(-.6, -7.8); vaso(-5.9, -.6);
  // persone che camminano nell'aula
  for (const [x, z0, z1, v, tipo, col] of [[-4.9, -7.6, -.9, 1.05, 'Male_Walking', 0x3e8e5e], [-1.2, -.9, -7.2, .9, 'Female_Walking', 0xb23a48]]) {
    const p = persona(tipo, col, x < -3 ? 3 : 4); arredi.add(p); Z.pers.push({ p, x, z0, z1, v, t: Math.random() });
  }
  // esterno: marciapiede, prato, albero, panchina, lampione, un passante (si sposta col filo esterno della parete)
  const est = new T.Group(); Z.est = est; g.add(est);
  est.add(scatola(.40, 2.6, GE - .12, GE, -LZ, 0, matS(0xffffff, { map: trama3('punti', '#b9b4aa') }), .6));
  est.add(scatola(.40, 9, BOT, GE - .12, -LZ, 0, terra, 1.2));
  Z.erba = scatola(2.6, 9, GE - .12, GE - .02, -LZ, 0, matS(0x7d9358)); est.add(Z.erba);
  const tronco = new T.Mesh(new T.CylinderGeometry(.14, .2, 3.2, 10), matS(0x5a4030)); tronco.position.set(5.2, GE + 1.6, -3.6); est.add(tronco);
  Z.chioma = new T.Mesh(new T.IcosahedronGeometry(1.7, 1), matS(0x5d8a3e, { flatShading: true })); Z.chioma.position.set(5.2, GE + 4.1, -3.6); est.add(Z.chioma);
  Z.rami = new T.Group(); est.add(Z.rami);
  for (let j = 0; j < 7; j++) { const a = j * 2.4, r = asta3(matS(0x5a4030), .045); tra(r, [5.2, GE + 2.6 + (j % 3) * .35, -3.6], [5.2 + Math.cos(a) * 1.3, GE + 3.9 + (j % 2) * .6, -3.6 + Math.sin(a) * 1.3]); Z.rami.add(r); }
  est.add(scatola(3.3, 3.75, GE + .42, GE + .47, -6.6, -5.0, legno), scatola(3.68, 3.75, GE + .47, GE + .9, -6.6, -5.0, legno));
  for (const z of [-6.4, -5.2]) est.add(scatola(3.35, 3.7, GE, GE + .42, z - .03, z + .03, ferro));
  const palo = asta3(ferro, .05); tra(palo, [3.0, GE, -1.6], [3.0, GE + 4.2, -1.6]); est.add(palo);
  const lan = new T.Mesh(new T.SphereGeometry(.18, 12, 8), new T.MeshBasicMaterial({ color: 0xfff4d6 })); lan.position.set(3.0, GE + 4.3, -1.6); est.add(lan);
  const pe = persona('Female_Walking', 0x2f5d8a, 1); est.add(pe); Z.pers.push({ p: pe, x: 1.5, z0: -8, z1: -.8, v: 1.2, t: .3, y: GE });
  // palco di vetro davanti al taglio (solo nel visore: lì si sta in piedi alla quota del pavimento interno)
  Z.palco = new T.Mesh(new T.PlaneGeometry(17, 6), new T.MeshBasicMaterial({ color: 0xbfe3f0, transparent: true, opacity: .12, depthWrite: false }));
  Z.palco.rotation.x = -Math.PI / 2; Z.palco.position.set(1.3, 0, 3); Z.palco.visible = !!opz.palco; g.add(Z.palco);
  const griglia = new T.GridHelper(17, 34, 0x9fd6ea, 0x9fd6ea); griglia.material.transparent = true; griglia.material.opacity = .18; griglia.scale.z = 6 / 17; griglia.position.set(0, .002, 0); Z.palco.add(griglia); griglia.rotation.x = Math.PI / 2;
  // flusso di calore (18/12, richiesta dell'utente: «linee ondulate»): per zona (muro, vetro) fino a 4 linee ondulate
  // che attraversano la parete davanti al taglio, con la punta dal lato freddo; più calore = più linee, più spesse e più
  // veloci; il colore segue la temperatura (arancio caldo → azzurro freddo). Nastri ricalcolati a ogni fotogramma.
  const NP = 90, idx = [];
  for (let j = 0; j < NP; j++) { const a = j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const gTesta = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([0, .5, 0, .9, 0, 0, 0, -.5, 0], 3));
  Z.onde = [0, 1].map(() => [0, 1, 2, 3].map(() => {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array((NP + 1) * 6), 3));
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array((NP + 1) * 8), 4)); geo.setIndex(idx);
    const m = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false }));
    const h = new T.Mesh(gTesta, new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false }));
    m.renderOrder = h.renderOrder = 8; m.frustumCulled = h.frustumCulled = false; g.add(m, h);
    return { m, h };
  }));
  Z.fase = 0;
  // calore: puntini, profilo di temperatura sul piano del taglio, etichette
  Z.pti = new T.InstancedMesh(new T.SphereGeometry(.034, 8, 6), new T.MeshBasicMaterial({ toneMapped: false }), 500);
  Z.pti.count = 0; Z.pti.frustumCulled = false; Z.pti.renderOrder = 6; g.add(Z.pti);
  Z.pti.setColorAt(0, new T.Color());
  const bianco = new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  Z.linea = []; for (let j = 0; j < 16; j++) { const a = asta3(bianco, .016); g.add(a); Z.linea.push(a); }
  Z.nodi = []; for (let j = 0; j < 8; j++) { const n = new T.Mesh(new T.SphereGeometry(.035, 10, 8), bianco); g.add(n); Z.nodi.push(n); }
  const filo = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .85, depthTest: false, toneMapped: false });
  Z.lbT = cartello(1.3, .44);   /* 18/12: scritte più piccole */ Z.lbT.userData.asta = asta3(filo, .005); Z.lbT.userData.punto = new T.Mesh(new T.SphereGeometry(.022, 10, 8), filo);
  Z.lbT.userData.asta.renderOrder = Z.lbT.userData.punto.renderOrder = 19; g.add(Z.lbT, Z.lbT.userData.asta, Z.lbT.userData.punto);
  Z.lbI = cartello(1.7, .66); g.add(Z.lbI);      // 18/12: elemento toccato, con i dati tecnici (3 righe)
  Z.tI = cartello(.9, .36); Z.tE = cartello(.9, .36); g.add(Z.tI, Z.tE);   // temperatura dell'aria interna ed esterna
  // fascia di luce sul taglio dello strato presentato (gli strati da 1-2 cm da soli si vedrebbero poco)
  const mA = () => new T.MeshBasicMaterial({ color: 0xfff3d6, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  Z.alone = new T.Group(); Z.alone.visible = false; g.add(Z.alone);
  for (let j = 0; j < 3; j++) { const m = new T.Mesh(new T.PlaneGeometry(1, 1), mA()); m.renderOrder = 7; Z.alone.add(m); }   // velo leggero e due bordi luminosi
  g.traverse(o => { if (o.isMesh && !o.userData.asta && o !== Z.cielo && o !== Z.pti) { o.castShadow = true; o.receiveShadow = true; } });
  Z.nuovo = true;
  return g;
}
const lerpT = (pts, x) => {                       // temperatura lungo x (punti ordinati per x)
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, ta] = pts[i - 1], [b, tb] = pts[i]; return b - a < 1e-6 ? tb : ta + (tb - ta) * (x - a) / (b - a); }
  return pts[pts.length - 1][1];
};
export function passoSezione(dt) {
  if (!Z.g || !D) return;
  const k = 1 - Math.exp(-dt * 3.5);
  Z.esp += ((sezione.esploso ? 1 : 0) - Z.esp) * k; Z.cap += ((stato.cappotto ? 1 : 0) - Z.cap) * k;
  if (Z.fin !== sez.finestra) costruisciMuro();
  const L = D.strati.cap, gap = Z.esp * .62, xs = [];
  let x = 0, xi = 0;
  L.forEach((s, i) => {
    const kk = s.nuovo ? Z.cap : 1, w = s.s / 100 * kk, l = Z.lay[i];
    l.visible = w > .002; l.position.x = x; l.scale.x = s.nuovo ? Math.max(kk, .01) : 1;
    xs.push([x, w]); if (l.visible) x += w + gap;
    if (s.nome === 'Intonaco esterno') xi = x - gap;
  });
  const xe = x - gap;
  Z.est.position.x = xi - .40;
  // stagione: cielo, prato, albero
  const inv = stato.stagione === 'inverno';
  if (Z.stag !== stato.stagione) {
    Z.stag = stato.stagione;
    const top = new T.Color(inv ? 0x8fa6bd : 0x4f9be0), oriz = new T.Color(inv ? 0xdfe5ea : 0xf5e6c8), giu = new T.Color(inv ? 0x9aa29a : 0x8d9c6e);
    const p = Z.cielo.geometry.attributes.position, c = Z.cielo.geometry.attributes.color, cc = new T.Color();
    for (let i = 0; i < p.count; i++) { const h = p.getY(i) / 70; if (h >= 0) cc.copy(oriz).lerp(top, Math.pow(h, .6)); else cc.copy(oriz).lerp(giu, Math.min(1, -h * 4)); c.setXYZ(i, cc.r, cc.g, cc.b); }
    c.needsUpdate = true;
    Z.erba.material.color.set(inv ? 0x8d9479 : 0x6f9a48); Z.prato.material.color.set(inv ? 0x8d9479 : 0x7d9a52);
    Z.chioma.visible = !inv; Z.rami.visible = inv;
  }
  // persone che camminano avanti e indietro
  for (const w of Z.pers) {
    const Ld = Math.abs(w.z1 - w.z0); w.t += dt * w.v / Ld; const f = w.t % 2, avanti = f < 1, u = avanti ? f : 2 - f;
    const z = w.z0 + (w.z1 - w.z0) * u, dir = Math.sign(w.z1 - w.z0) * (avanti ? 1 : -1);
    const ph = w.t * Ld / w.v * 2.75;           // un passo ogni mezzo ciclo, con il leggero sobbalzo
    w.p.position.set(w.x, (w.y || 0) + Math.abs(Math.sin(ph)) * .03, z); w.p.userData.anima?.(ph);
    w.p.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;            // i modelli guardano +x
  }
  Z.tA = (Z.tA || 0) + dt; for (const s of Z.seduti) s.userData.anima?.(Z.tA);
  // temperature: muro (profilo degli strati) e vetro (Ug, Rsi, Rse)
  const P = profilo(stato.cappotto), ti = P.ti, te = P.te, lo = Math.min(ti, te) - 3, hi = Math.max(ti, te) + 3;
  const Y = t => .35 + (t - lo) / (hi - lo) * 3.3, Xa = -1.5, Xb = xe + 1.9;
  const pM = [[Xa, ti]]; let j = 1;
  L.forEach((s, i) => { if (s.nuovo && !stato.cappotto) return; const [a, w] = xs[i]; pM.push([a, P.th[j]]); j++; pM.push([a + w, P.th[j]]); });
  pM.push([Xb, te]);
  const Ug = uDi('vetro_pt'), qg = Ug * (ti - te), xg = xs[1][0] + .125;
  const pV = [[Xa, ti], [xg, ti - qg * D.strati.Rsi], [xg + .02, te + qg * D.strati.Rse], [Xb, te]];
  // profilo bianco sul piano del taglio (solo nel muro pieno)
  // con la finestra il taglio passa nel vetro: il profilo resta e mostra il salto di temperatura attraverso il vetro
  const pL = sez.finestra ? pV : pM, mostraL = !PR.coda.length;
  Z.linea.forEach((m, i) => { m.visible = mostraL && i < pL.length - 1; if (m.visible) tra(m, [pL[i][0], Y(pL[i][1]), .05], [pL[i + 1][0], Y(pL[i + 1][1]), .05]); });
  Z.nodi.forEach((m, i) => { m.visible = mostraL && i < pL.length - 2; if (m.visible) m.position.set(pL[i + 1][0], Y(pL[i + 1][1]), .05); });
  {                                              // 18/12: temperatura dell'aria ai due capi del profilo (θi dentro, θe fuori)
    let K = Math.min(sez.scala, 1.15) * .9;
    if (C.visore?.()) { const o = C.occhio?.(), w = new T.Vector3(0, 2, 0); Z.g.localToWorld(w);
      if (o) K = Math.min(1.5, Math.max(.6, new T.Vector3().setFromMatrixPosition(o.matrixWorld).distanceTo(w) / 3.6)); }
    for (const [lb, nome, t, xx, caldo] of [[Z.tI, 'Interno · θi', ti, Xa + .45, ti >= te], [Z.tE, 'Esterno · θe', te, Xb - .45, te > ti]]) {
      lb.visible = mostraL; if (!lb.visible) continue;
      scriviCartello(lb, [[nome, .8, '#cfd6dd', 500], [`${fc(t)} °C`, 1.15, caldo ? '#fbbf77' : '#93c5fd', 700]]);
      lb.scale.set(lb.userData.w * K, lb.userData.h * K, 1); lb.center.set(.5, 0); lb.position.set(xx, Y(t) + .12, .05);
    }
  }
  // puntini di calore: zone (muro sotto, vetro, muro sopra) con densità proporzionale a q
  const zone = sez.finestra ? [[.12, DAV - .07, P.q, pM], [DAV + .12, ARC - .12, qg, pV], [ARC + .07, HS - .15, P.q, pM]] : [[.15, HS - .15, P.q, pM]];
  zone.forEach(([y0, y1, q], i) => {
    Z.acc[i] += Math.abs(q) * .045 * (y1 - y0) * dt;
    while (Z.acc[i] >= 1 && Z.part.length < 480) { Z.acc[i] -= 1; const s = Math.sign(q) || 1;
      Z.part.push({ x: s > 0 ? Xa : Xb, y: y0 + Math.random() * (y1 - y0), z: .03 + Math.random() * .03, s, zona: i, v: .5 + Math.random() * .15 }); }
  });
  const M = new T.Matrix4(), col = new T.Color(), freddo = new T.Color(0x60a5fa), caldo = new T.Color(0xfb923c);
  let n = 0;
  Z.part = Z.part.filter(p => { p.x += p.s * p.v * dt; return p.zona < zone.length && p.x >= Xa - .01 && p.x <= Xb + .01; });
  for (const p of Z.part) {
    const t = lerpT(zone[p.zona][3], p.x), f = Math.min(1, (p.x - Xa) / .4, (Xb - p.x) / .4);
    M.makeScale(f, f, f).setPosition(p.x, p.y, p.z); Z.pti.setMatrixAt(n, M);
    Z.pti.setColorAt(n, col.copy(freddo).lerp(caldo, Math.min(1, Math.max(0, (t - Math.min(ti, te)) / Math.max(1, Math.abs(ti - te)))))); n++;
  }
  // linee ondulate: muro (a metà altezza, o sopra la finestra) e vetro
  const fr = sez.finestra ? [[P.q, pM, (ARC + HS) / 2, .22], [qg, pV, (DAV + ARC) / 2, .3]] : [[P.q, pM, 1.75, .36]];
  const qMax = Math.max(60, ...fr.map(([q]) => Math.abs(q))), fuoco = PR.coda.length ? .15 : 1, cT = new T.Color();
  const colT = t => cT.copy(freddo).lerp(caldo, Math.min(1, Math.max(0, (t - Math.min(ti, te)) / Math.max(1, Math.abs(ti - te)))));
  Z.fase += dt;
  Z.onde.forEach((zona, i) => {
    const d = fr[i];
    zona.forEach(({ m, h }, l) => {
      const r = d ? Math.abs(d[0]) / qMax : 0, n = d ? Math.max(1, Math.round(3 * r)) : 0;   // flussi più lievi (18/12)
      m.visible = h.visible = l < n; if (!m.visible) return;
      const [q, pts, yc, passo] = d, s = Math.sign(q) || 1, w = .012 + .018 * r, A = .05, kk = 2 * Math.PI / .75;
      const ph = Z.fase * (1 + 1.8 * r) * s + l * 1.7, yl = yc + (l - (n - 1) / 2) * passo, x0 = Xa + (s > 0 ? .1 : .55), x1 = Xb - (s > 0 ? .55 : .1);
      const pos = m.geometry.attributes.position.array, cc = m.geometry.attributes.color.array, NPt = pos.length / 6 - 1;
      for (let j = 0; j <= NPt; j++) {
        const u = j / NPt, x = x0 + u * (x1 - x0), y = yl + A * Math.sin(kk * x - ph), dy = A * kk * Math.cos(kk * x - ph) * (x1 - x0);
        const L = Math.hypot(x1 - x0, dy), nx = -dy / L * w / 2, ny = (x1 - x0) / L * w / 2;
        pos.set([x + nx, y + ny, .4, x - nx, y - ny, .4], j * 6);
        const c = colT(lerpT(pts, x)), uu = s > 0 ? u : 1 - u, al = .55 * fuoco * Math.min(1, uu / .1 + .15, 1);
        cc.set([c.r, c.g, c.b, al, c.r, c.g, c.b, al], j * 8);
      }
      m.geometry.attributes.position.needsUpdate = m.geometry.attributes.color.needsUpdate = true;
      const xh = s > 0 ? x1 : x0, yh = yl + A * Math.sin(kk * xh - ph);   // punta sul lato verso cui va il calore
      h.position.set(xh + s * .02, yh, .4); h.scale.set(s * (.1 + .07 * r), .13 + .08 * r, 1);
      h.material.color.copy(colT(lerpT(pts, xh))); h.material.opacity = .6 * fuoco;
    });
  });
  Z.pti.visible = !PR.coda.length;
  Z.pti.count = n; Z.pti.instanceMatrix.needsUpdate = true; if (Z.pti.instanceColor) Z.pti.instanceColor.needsUpdate = true;
  // scritte (richiesta dell'utente, 17/12 sera): nessuna fissa. Solo quando si esplodono gli strati: si separano bene
  // e si illuminano uno alla volta, dall'interno verso l'esterno, con nome e spessore scritti grandi.
  // Le temperature e i W/m² stanno nella scheda dei comandi.
  Z.xs = xs; Z.xe = xe;
  passoPresenta(dt);
}
const NOMI3 = { 'Intonaco interno': 'Intonaco interno', 'Mattoni pieni': 'Muratura in mattoni', 'Intonaco esterno': 'Intonaco esterno',
  'Isolante (cappotto)': 'Isolante a cappotto', 'Intonaco nuovo': 'Intonaco nuovo' };
const PR = { coda: [], t: 0, dur: 2.2 };
function voci(quali) {                           // elementi da presentare, dall'interno verso l'esterno
  const L = D.strati.cap, v = [];
  L.forEach((s, i) => { if (s.nuovo && !stato.cappotto) return; if (quali === 'nuovi' && !s.nuovo) return; if (quali === 'finestra') return; v.push({ i }); });
  if (sez.finestra && quali !== 'nuovi') v.splice(quali === 'finestra' ? 0 : 2, 0, { vetro: true });
  return v;
}
export const spessoreVisto = () => Z.xe || .44;     // larghezza della parete come si vede (con l'esploso)
export function presenta(quali = 'tutto', ritardo = 0) { if (!Z.g) return; PR.coda = voci(quali); PR.tot = PR.coda.length; PR.t = -ritardo; }   // solo con gli strati esplosi (richiesta dell'utente)
export const strati3D = () => Z.g ? Z.lay : [];
export function toccaSezione(ray) {             // 18/12: tocco su uno strato (o sul vetro): dati tecnici per 6 s, anche senza esploso
  if (!Z.g) return false;
  const h = ray.intersectObjects([...Z.lay], true).find(x => { for (let o = x.object; o; o = o.parent) if (!o.visible) return false; return true; }); if (!h) return false;
  PR.tot = 1;
  if (h.object.userData.vetro) PR.coda = [{ vetro: true, info: true, dur: 6 }];
  else { const i = Z.lay.findIndex(l => { let o = h.object; while (o) { if (o === l) return true; o = o.parent; } return false; }); if (i < 0) return false; PR.coda = [{ i, info: true, dur: 6 }]; }
  PR.t = 0; return true;
}
export function datiElemento(v) {                // righe del cartello dell'elemento toccato (valori della relazione E02/E03)
  const P = profilo(stato.cappotto), TV = D.tecnici.vetri[stato.vetri === 2 ? 'S2' : 'atto'];
  if (v.vetro) {
    const Ug = uDi('vetro_pt'), q = Ug * (P.ti - P.te), F = D.tecnici.finestra[stato.vetri === 2 ? 'S2' : 'atto'];
    return [stato.vetri === 2 ? 'Vetro basso-emissivo' : 'Vetrocamera 4-12-4', `Ug ${fc(Ug, 2)} · Uw ${fc(F.Uw, 2)} W/(m²K)`, `θ vetro ${fc(P.ti - q * D.strati.Rsi)} → ${fc(P.te + q * D.strati.Rse)} °C`];
  }
  const att = stratiAttivi(), s = D.strati.cap[v.i], j = att.findIndex(x => x === s || (x.nome === s.nome && !!x.nuovo === !!s.nuovo)) + 1;
  return [`${NOMI3[s.nome] || s.nome} · ${fc(s.s, 0)} cm`, `λ ${fc(s.l, 3)} · R ${fc(s.s / 100 / s.l, 3)} m²K/W`,
    j > 0 ? `θ ${fc(P.th[j])} → ${fc(P.th[j + 1])} °C` : 'strato non presente oggi'];
}
function fantasma(i, o) {                        // strato reso trasparente (o < 1) mentre se ne presenta un altro
  const m = Z.lay[i]?.userData.mat; if (!m) return;
  const tr = o < .99; if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; } m.opacity = o; m.depthWrite = !tr;
}
function luce(i, k) {                            // lo strato i si illumina (k da 0 a 1)
  const m0 = Z.lay[i]?.userData.mat;
  Z.lay[i]?.traverse(o => { if (o.isMesh && o.material === m0) { o.material.emissive.setRGB(1, .95, .8); o.material.emissiveIntensity = .07 * k; } });
}
function passoPresenta(dt) {
  let lb = Z.lbT; const a = lb.userData.asta, p = lb.userData.punto;
  if (Z.accesi) { Z.lay.forEach((_, i) => { luce(i, 0); fantasma(i, 1); Z.lay[i].position.z = 0; }); Z.accesi = false; }
  if (!sezione.esploso) PR.coda = PR.coda.filter(x => x.info);
  const v = PR.coda[0]; Z.lbI.visible = false;
  if (!v) { lb.visible = a.visible = p.visible = Z.alone.visible = false; return; }
  const dur = v.dur || PR.dur; PR.t += dt;
  if (PR.t < 0) { PR.t += dt; lb.visible = a.visible = p.visible = Z.alone.visible = false; return; }
  if (v.info && !sezione.esploso && !v.vetro && D.strati.cap[v.i].nuovo && !stato.cappotto) { PR.coda.shift(); return; }
  const k = Math.min(1, PR.t / .4, (dur - PR.t) / .4);
  let xx, testo;
  if (v.vetro) {
    const Ug = uDi('vetro_pt'); xx = Z.xs[1][0] + .135;
    testo = [Ug < 2.5 ? 'Vetro basso-emissivo' : 'Vetrocamera', '4-12-4 · telaio in legno'];
    Z.lay[1].traverse(o => { if (o.userData.vetro) o.material.opacity = .3 + .45 * k; });
    Z.lay.forEach((_, i) => fantasma(i, 1 - .7 * k)); Z.accesi = true;
  } else {
    const s = D.strati.cap[v.i], [x0, w] = Z.xs[v.i]; xx = x0 + w / 2; testo = [NOMI3[s.nome] || s.nome, `${fc(s.s, 0)} cm`]; luce(v.i, k); Z.accesi = true;
    Z.lay.forEach((l, i) => { fantasma(i, i === v.i ? 1 : 1 - .7 * k); l.position.z = i === v.i ? .35 * k : 0; });
  }
  const nV = PR.tot || 1, iV = nV - PR.coda.length + 1;
  const wA = v.vetro ? .06 : Math.max(.05, Z.xs[v.i][1] + .03), y0A = v.vetro ? DAV : (D.strati.cap[v.i].nuovo ? GE : -.35), y1A = v.vetro ? ARC : HS;
  Z.alone.visible = k > 0; const hA = y1A - y0A, [velo, b1, b2] = Z.alone.children;
  velo.material.opacity = .12 * k; velo.scale.set(wA, hA, 1); velo.position.set(xx, (y0A + y1A) / 2, .012);
  for (const [b, sx] of [[b1, -1], [b2, 1]]) { b.material.opacity = .95 * k; b.scale.set(.014, hA, 1); b.position.set(xx + sx * wA / 2, (y0A + y1A) / 2, .014); }
  const colS = v.vetro ? '#bfe3f0' : (STILI[D.strati.cap[v.i].nome] || ['#ccc'])[0];
  if (v.info) { lb.visible = false; lb = Z.lbI; const r = datiElemento(v);
    scriviCartello(lb, [[r[0], 1, '#ffffff', 650], [r[1], .9, '#9fd6ea', 600], [r[2], .9, '#fbbf77', 600]], { barra: colS }); }
  else scriviCartello(lb, [[testo[0], 1, '#ffffff', 650], [testo[1], 1.05, '#9fd6ea', 700]], { barra: colS });
  let K = Math.min(sez.scala, 1.15); const yy = v.vetro ? 2.25 : 2.0, xl = Z.xe / 2;
  if (C.visore?.()) {                            // nel visore il cartello ha sempre la stessa grandezza apparente
    const o = C.occhio?.(), w = new T.Vector3(xl, yy + .5, .35); lb.parent.localToWorld(w);
    if (o) K = Math.min(1.6, Math.max(.6, new T.Vector3().setFromMatrixPosition(o.matrixWorld).distanceTo(w) / 3.6));
  }   // il cartello sta al centro della parete, il filo va allo strato
  lb.scale.set(lb.userData.w * K, lb.userData.h * K, 1); lb.center.set(.5, 0);
  lb.visible = a.visible = p.visible = k > 0;
  lb.material.opacity = a.material.opacity = k;
  const zS = v.vetro ? .05 : .05 + .35 * k;     // lo strato selezionato esce verso chi guarda: il filo lo segue
  lb.position.set(xl, yy + .32 * K + (1 - k) * .06, .45);
  tra(a, [xx, yy, zS], [xl, yy + .32 * K, .45]); p.position.set(xx, yy, zS);
  if (PR.t >= dur) { PR.coda.shift(); PR.t = 0; if (v.vetro) Z.lay[1].traverse(o => { if (o.userData.vetro) o.material.opacity = .3; }); }
}
// riassunto per i comandi della sezione (telefono e visore)
export function testoSezione() {
  const P = profilo(stato.cappotto), Ug = uDi('vetro_pt'), qg = Ug * (P.ti - P.te), f = q => `${Math.abs(Math.round(q))} W/m²`;
  const via = P.q >= 0 ? 'escono' : 'entrano', domani = interventi();
  const altro = (() => { const s = { v: stato.vetri, c: stato.cappotto }; stato.vetri = domani ? 0 : 2; stato.cappotto = !domani;
    const P2 = profilo(stato.cappotto), q2 = sez.finestra ? uDi('vetro_pt') * (P2.ti - P2.te) : P2.q; stato.vetri = s.v; stato.cappotto = s.c; return q2; })();
  const q = sez.finestra ? qg : P.q, U = sez.finestra ? Ug : P.U, dT = P.ti - P.te;
  return {
    ti: `${fc(P.ti)} °C`, te: `${fc(P.te)} °C`, dt: `${fc(dT)} K`,
    formula: `q = ${sez.finestra ? 'Ug' : 'U'}·ΔT = ${fc(U, sez.finestra ? 2 : 3)} × ${fc(Math.abs(dT))}`,
    num: f(q), cosa: `${via} ${sez.finestra ? 'dal vetro' : 'dal muro'} per ogni m²` + (sez.finestra ? ` (muro: ${f(P.q)})` : ''),
    conf: domani ? `Oggi sarebbero ${f(altro)}` : `Domani, con ${sez.finestra ? 'vetri basso-emissivi' : 'cappotto 4 cm'}: ${f(altro)} (${Math.round((Math.abs(altro) / Math.abs(q) - 1) * 100)} %)`,
    fonte: `${fc(P.ti)} °C dentro, ${fc(P.te)} °C fuori (ora più ${stato.stagione === 'inverno' ? 'fredda' : 'calda'} dell’anno tipo CTI). Fonti: E02 parete MLP01; E03 vetrocamera e basso-emissivo; cappotto 4 cm + intonaco 1 cm: E02 intervento 3.`
  };
}
