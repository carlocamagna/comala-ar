// Informatica (15/12/2026): occupazione degli edifici nel tempo e colonnine di ricarica, sul plastico.
// Non è il Lab 3: è una rappresentazione d'effetto. Dati da dati/informatica.json (informatica_ar.py):
//  - edifici: persone presenti MISURATE dai sensori (Lab 1, ottobre 2026, ogni 15 minuti), soglie del gruppo 2B;
//  - colonnine: stazioni e prese del KPI K02; occupazione delle prese SIMULATA (lo dice la nota).
// Ogni edificio è una «teca» di vetro che si riempie di luce colorata (altezza = persone / massimo del mese,
// colore = soglie verde, giallo, rosso), con una targhetta e le persone che entrano ed escono dalle porte.
// Le colonnine si accendono verdi, gialle o rosse e quando una presa è occupata c'è l'auto parcheggiata.
// Edifici e colonnine si sollevano (come la caserma) per vederli da vicino.
// Coordinate: modello in metri = mm del plastico; three.js (x, quota, -y).
let T, A, D = null;
const inf = { t: 0, play: false, vel: 2, persone: true, colonnine: true, targhe: true, pronta: false, ultimo: -1,
  fuoco: null, vicino: false };   // fuoco: elemento guardato da vicino; vicino: vista a grandezza reale (marciapiede)
const edi = [], col = [], cbs = [];
let gruppo, pedoni, orologio;
const giorni = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const LIV = [{ nome: 'Tranquillo', c: 0x2fbf71 }, { nome: 'Vivace', c: 0xf2b51d }, { nome: 'Affollato', c: 0xef4b4b }];
const K = 1.4;                                   // persone e colonnine sul plastico: 1,4 volte il vero per leggerle

export function avvia(api) { A = api; T = api.THREE; }
export const stato = inf;
export const dati = () => D;
export const edifici = edi, colonnine = col;
export function quando(fn) { cbs.push(fn); }   // chi disegna i comandi (telefono, visore) si ridisegna al cambio d'ora

export async function prepara() {
  if (inf.pronta) return;
  D = await (await fetch(A.dato('informatica.json'))).json();
  gruppo = A.gruppo;
  // partenza: mercoledì 14 ottobre, ore 7 (il giorno usato nel Lab 1), ferma
  inf.t = passoDi(14, 7);
  D.edifici.forEach((e, i) => edi.push(creaEdificio(e, i)));
  D.colonnine.forEach(c => col.push(creaColonnina(c)));
  pedoni = creaPedoni(); gruppo.add(pedoni.g);
  orologio = targa(512, 150); orologio.sprite.visible = false; gruppo.add(orologio.sprite);
  orologio.sprite.position.set(A.S.W / 2, 95, -A.S.H / 2); orologio.sprite.scale.set(90, 90 * 150 / 512, 1);
  inf.pronta = true; inf.ultimo = -1; aggiorna(0, true);
}

// ------------------------------------------------------------------ tempo
export const passoDi = (giorno, ora) => (giorno - 1) * 96 + Math.round(ora * 4);
export function data(t = inf.t) {
  const d = new Date(D.t0.replace(' ', 'T')); d.setMinutes(d.getMinutes() + Math.floor(t) * D.passo_min); return d;
}
export function etichetta(t = inf.t, breve = false) {
  const d = data(t), hh = String(d.getHours()).padStart(2, '0'), mm = String(d.getMinutes()).padStart(2, '0');
  return breve ? `${d.getDate()} ott · ${hh}:${mm}` : `${giorni[d.getDay()]} ${d.getDate()} ottobre · ${hh}:${mm}`;
}
export function vai(t) { inf.t = ((t % D.n) + D.n) % D.n; inf.ultimo = -1; }
export function suona(on = !inf.play) { inf.play = on; cbs.forEach(f => f()); }

// ------------------------------------------------------------------ edifici: teca di vetro che si riempie
const vsh = `varying vec3 vN; varying float vY; varying vec3 vW; varying float vNy;
void main(){ vN = normalize(normalMatrix * normal); vNy = abs(normal.y); vY = position.y; vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz;
gl_Position = projectionMatrix * viewMatrix * w; }`;
const fsh = `uniform vec3 uCol; uniform float uLiv, uBase, uTop, uT, uOn, uS1, uS2;
varying vec3 vN; varying float vY; varying vec3 vW; varying float vNy;
// riga orizzontale sottile alla frazione q dell'altezza (0 = base, 1 = cima della teca), solo sulle pareti
float riga(float q, float spess) { return smoothstep(spess * (uTop - uBase), 0., abs(vY - mix(uBase, uTop, q))) * (1. - vNy); }
void main(){
  float l = .55 + .45 * max(dot(normalize(vN), normalize(vec3(.4,.8,.45))), 0.);
  float f = mix(uBase, uTop, uLiv);
  float tratt = step(.45, fract((vW.x + vW.z) * .22));                // tratteggio delle soglie
  float s1 = riga(uS1, .018) * tratt, s2 = riga(uS2, .018) * tratt;
  float tacche = max(riga(.04 + .96 * .25, .008), max(riga(.04 + .96 * .5, .008), riga(.04 + .96 * .75, .008)));
  if (vY < f) {
    // parte piena: colore del livello, più intenso in alto, con il pelo chiaro che ondeggia
    float g = (vY - uBase) / max(f - uBase, .001);
    vec3 c = uCol * (.5 + .5 * g) * l + uCol * .3;
    float onda = .5 + .5 * sin(uT * 3. + vW.x * .3 + vW.z * .3);
    float bordo = smoothstep(f - 1.2, f, vY);
    c = mix(c, vec3(1.) * .95 + uCol * .25, bordo * (.6 + .3 * onda));
    c = mix(c, vec3(1.), tacche * .25);
    gl_FragColor = vec4(c, .95 * uOn);
  } else {
    // parte vuota: vetro quasi incolore (contrasto netto con la parte piena), tacche e soglie come su un misurino
    vec3 c = mix(vec3(.92, .95, 1.), uCol, .12) * l;
    float spig = smoothstep(uTop - .6, uTop, vY) * (1. - vNy);
    c = mix(c, uCol + .35, spig * .7);
    c = mix(c, vec3(1.), tacche * .6);
    c = mix(c, vec3(.95, .71, .11), s1); c = mix(c, vec3(.94, .29, .29), s2);
    gl_FragColor = vec4(c, (.24 + spig * .5 + vNy * .08 + tacche * .4 + (s1 + s2) * .75) * uOn);
  }
}`;
// superficie della «luce» dentro la teca: sale e scende con le persone, con cerchi che si allargano
const vshS = `varying vec2 vP; void main(){ vP = (modelMatrix * vec4(position,1.)).xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`;
const fshS = `uniform vec3 uCol; uniform vec2 uC; uniform float uT, uR, uOn, uMove; varying vec2 vP;
void main(){
  float d = length(vP - uC) / uR;
  float anelli = .5 + .5 * sin(d * 18. - uT * (2. + 6. * uMove));
  vec3 c = mix(uCol * 1.1, vec3(1.), .1 + .3 * anelli);
  gl_FragColor = vec4(c, (.75 + .2 * anelli) * uOn);
}`;
// punto dentro il poligono (prima corona dell'impronta)
function dentro(r, x, y) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j];
  if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
function creaEdificio(e, i) {
  const forme = e.anelli.map(r => new T.Shape(r.map(([x, y]) => new T.Vector2(x, y))));
  const base = A.S.base, top = e.h + .25;
  // la teca è appena più grande dell'edificio (0,35 m), così copre bene anche il plastico stampato
  const geos = forme.map(sh => { const g = new T.ExtrudeGeometry(sh, { depth: top - base, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, base, 0); return g; });
  const g = A.unisci(geos.map(x => { const y = x.toNonIndexed(); y.deleteAttribute('uv'); return y; }));
  g.computeBoundingBox(); const c = g.boundingBox.getCenter(new T.Vector3());
  const k = 1 + .7 / Math.max(1, g.boundingBox.max.x - g.boundingBox.min.x);
  g.translate(-c.x, 0, -c.z); g.scale(k, 1, k); g.translate(c.x, 0, c.z);
  const max = Math.max(...e.serie), fr = v => .04 + .96 * Math.min(1, v / max);
  const u = { uCol: { value: new T.Color(LIV[0].c) }, uLiv: { value: 0 }, uBase: { value: base }, uTop: { value: top }, uT: { value: 0 }, uOn: { value: 1 },
    uS1: { value: fr(e.soglie[0]) }, uS2: { value: fr(e.soglie[1]) } };
  const mat = new T.ShaderMaterial({ uniforms: u, vertexShader: vsh, fragmentShader: fsh, transparent: true, depthWrite: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const teca = new T.Mesh(g, mat); teca.renderOrder = 2; teca.userData.tocca = true;
  // anello a terra che si allarga quando entra o esce gente
  const onda = new T.Mesh(new T.RingGeometry(.92, 1, 64), new T.MeshBasicMaterial({ color: LIV[0].c, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide }));
  onda.rotation.x = -Math.PI / 2; onda.position.set(e.centro[0], base + .2, -e.centro[1]);
  const r0 = Math.max(g.boundingBox.max.x - g.boundingBox.min.x, g.boundingBox.max.z - g.boundingBox.min.z) / 2;
  // superficie della luce (stessa impronta della teca)
  const gs = A.unisci(forme.map(sh => { const q = new T.ShapeGeometry(sh).toNonIndexed(); q.deleteAttribute('uv'); q.deleteAttribute('normal'); return q; }));
  gs.rotateX(-Math.PI / 2); gs.translate(-c.x, 0, -c.z); gs.scale(k * .985, 1, k * .985); gs.translate(c.x, 0, c.z);
  const uS = { uCol: u.uCol, uC: { value: new T.Vector2(c.x, c.z) }, uT: u.uT, uR: { value: Math.max(10, (g.boundingBox.max.x - g.boundingBox.min.x) / 2) }, uOn: u.uOn, uMove: { value: 0 } };
  const pelo = new T.Mesh(gs, new T.ShaderMaterial({ uniforms: uS, vertexShader: vshS, fragmentShader: fshS, transparent: true, depthWrite: false, side: T.DoubleSide }));
  pelo.renderOrder = 1;   // prima della teca: il vetro del tetto la lascia vedere
  // bolle: persone che entrano (salgono fino alla superficie) o escono (scendono); punti scelti dentro l'impronta
  const NB = 70, pti = [], r0b = e.anelli[0];
  const bx = g.boundingBox; for (let t = 0; pti.length < 120 && t < 4000; t++) {
    const x = bx.min.x + Math.random() * (bx.max.x - bx.min.x), y = -(bx.min.z + Math.random() * (bx.max.z - bx.min.z));
    if (dentro(r0b, x, y)) pti.push([x, y]); }
  const bolle = new T.InstancedMesh(new T.SphereGeometry(1.1, 10, 8), new T.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending }), NB);
  bolle.count = 0; bolle.frustumCulled = false; bolle.renderOrder = 1;
  for (let q = 0; q < NB; q++) bolle.setColorAt(q, new T.Color(0));
  // spigoli del vetro: la teca si legge come un contenitore
  const spigoli = new T.LineSegments(new T.EdgesGeometry(g, 35), new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .55, depthWrite: false }));
  spigoli.renderOrder = 3; spigoli.raycast = () => {};
  const cont = new T.Group(); cont.add(teca, pelo, bolle, spigoli, onda);
  const o = A.sollevabile('inf-' + e.bn, cont, e.centro, { forma: A.fascioDaImpronta(e.anelli), alza: 34, scala: 1.5 });
  gruppo.add(o.radice);
  const tg = targa(512, 300); gruppo.add(tg.sprite);
  return { e, o, teca, u, uS, pelo, base, bolle, pti, vive: [], onda, r0, tg, max, top, ultimo: null, ondaT: 1, liv: 0, livV: 0 };
}
function livello(e, v) { return v < e.soglie[0] ? 0 : v < e.soglie[1] ? 1 : 2; }
// colore continuo tra le soglie (verde → giallo → rosso), così il passaggio si vede crescere
function coloreDi(e, v, out) {
  const [a, b] = e.soglie, c0 = new T.Color(LIV[0].c), c1 = new T.Color(LIV[1].c), c2 = new T.Color(LIV[2].c);
  if (v <= a * .6) return out.copy(c0);
  if (v < a) return out.copy(c0).lerp(c1, (v - a * .6) / (a * .4));
  if (v < b) return out.copy(c1).lerp(c2, Math.max(0, (v - (a + b) / 2) / ((b - a) / 2)));
  return out.copy(c2);
}

// ------------------------------------------------------------------ targhette (canvas su sprite, sempre rivolte a chi guarda)
function targa(w, h) {
  const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2;
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  const sprite = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
  sprite.renderOrder = 990; sprite.center.set(.5, 0);
  return { c, x: c.getContext('2d'), tex, sprite, w, h };
}
function rr(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
function vetro(x, a, b, w, h, r, tinta = null) {
  x.save(); rr(x, a, b, w, h, r); x.clip();
  x.fillStyle = 'rgba(18,22,30,.62)'; x.fillRect(a, b, w, h);
  const g = x.createLinearGradient(0, b, 0, b + h); g.addColorStop(0, 'rgba(255,255,255,.22)'); g.addColorStop(.45, 'rgba(255,255,255,.06)'); g.addColorStop(1, 'rgba(255,255,255,.12)');
  x.fillStyle = g; x.fillRect(a, b, w, h);
  if (tinta) { const t = x.createRadialGradient(a + w * .15, b, 0, a + w * .15, b, w * .9); t.addColorStop(0, tinta + '40'); t.addColorStop(1, tinta + '00'); x.fillStyle = t; x.fillRect(a, b, w, h); }
  const s = x.createLinearGradient(0, b, 0, b + 18); s.addColorStop(0, 'rgba(255,255,255,.5)'); s.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = s; x.fillRect(a, b, w, 18); x.restore();
  x.lineWidth = 1.5; x.strokeStyle = 'rgba(255,255,255,.32)'; rr(x, a + .75, b + .75, w - 1.5, h - 1.5, r); x.stroke();
}
const font = (p, peso = 500) => `${peso} ${p}px "IBM Plex Sans", system-ui, sans-serif`;
const hex = c => '#' + new T.Color(c).getHexString();
function disegnaTarga(E, v, dv, ora) {
  const { x, w, h } = E.tg, e = E.e, L = livello(e, v);
  x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, w, h);
  vetro(x, 6, 6, w - 12, h - 34, 34, hex(LIV[L].c));
  // punta verso l'edificio: una goccia di vetro
  x.beginPath(); x.arc(w / 2, h - 14, 7, 0, 7); x.fillStyle = 'rgba(255,255,255,.75)'; x.fill();
  x.beginPath(); x.arc(w / 2, h - 14, 11, 0, 7); x.strokeStyle = hex(LIV[L].c); x.lineWidth = 2.5; x.stroke();
  x.textBaseline = 'middle';
  x.font = font(20, 600); x.fillStyle = '#9fb0c0'; x.textAlign = 'left'; x.fillText(e.nome.toUpperCase(), 30, 40);
  if (e.provvisoria) { x.font = font(15); x.fillStyle = '#6f7d8a'; x.textAlign = 'right'; x.fillText('edificio di prova', w - 30, 40); }
  x.font = font(84, 600); x.fillStyle = '#f2f5f8'; x.textAlign = 'left'; x.fillText(String(v), 26, 112);
  const lw = x.measureText(String(v)).width;
  x.font = font(22); x.fillStyle = '#9fb0c0'; x.fillText('persone', 36 + lw, 128);
  // saldo dell'ultimo quarto d'ora: entrate meno uscite
  const su = dv > 0, giu = dv < 0, ct = su ? '#3ddc84' : giu ? '#f5a524' : '#8593a0';
  rr(x, w - 206, 82, 176, 44, 22); x.fillStyle = ct + '30'; x.fill(); x.strokeStyle = 'rgba(255,255,255,.25)'; x.lineWidth = 1.2; x.stroke();
  x.font = font(24, 600); x.fillStyle = ct; x.textAlign = 'center';
  x.fillText((su ? '▲ +' : giu ? '▼ −' : '= ') + Math.abs(dv) + (su ? ' entrate' : giu ? ' uscite' : ''), w - 118, 105);
  // andamento della giornata: area morbida, soglie tratteggiate, punto sull'ora attuale
  const g0 = Math.floor(inf.t / 96) * 96, gx = 30, gy = 160, gw = w - 60, gh = 70, s = e.serie, M = Math.max(E.max, e.soglie[1] * 1.15);
  const px = i => gx + gw * i / 95, py = val => gy + gh - gh * val / M;
  const gr = x.createLinearGradient(0, gy, 0, gy + gh); gr.addColorStop(0, hex(LIV[L].c) + 'aa'); gr.addColorStop(1, hex(LIV[L].c) + '10');
  x.beginPath(); x.moveTo(px(0), gy + gh); for (let i = 0; i < 96; i++) x.lineTo(px(i), py(s[g0 + i] ?? 0)); x.lineTo(px(95), gy + gh); x.closePath(); x.fillStyle = gr; x.fill();
  x.setLineDash([5, 6]); x.lineWidth = 1.2; x.strokeStyle = 'rgba(255,255,255,.28)';
  for (const sg of e.soglie) { x.beginPath(); x.moveTo(gx, py(sg)); x.lineTo(gx + gw, py(sg)); x.stroke(); }
  x.setLineDash([]);
  const i = Math.floor(inf.t) - g0;
  x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(px(i), gy - 4); x.lineTo(px(i), gy + gh); x.stroke();
  x.beginPath(); x.arc(px(i), py(v), 7, 0, 7); x.fillStyle = '#fff'; x.fill(); x.lineWidth = 3; x.strokeStyle = hex(LIV[L].c); x.stroke();
  x.font = font(16); x.fillStyle = '#6f7d8a'; x.textAlign = 'left'; x.fillText('0', gx, gy + gh + 14); x.textAlign = 'center'; x.fillText('12', gx + gw / 2, gy + gh + 14); x.textAlign = 'right'; x.fillText('24', gx + gw, gy + gh + 14);
  x.textAlign = 'left'; x.fillStyle = hex(LIV[L].c); x.font = font(18, 600); x.fillText(`${LIV[L].nome} · pieno al ${Math.round(100 * v / E.max)} %`, gx + 34, gy + gh + 14);
  E.tg.tex.needsUpdate = true;
}
function disegnaOrologio() {
  const { x, w, h } = orologio; x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, w, h);
  vetro(x, 4, 4, w - 8, h - 8, 40, '#8b5cf6');
  const d = data(); x.textBaseline = 'middle'; x.textAlign = 'center';
  x.font = font(60, 600); x.fillStyle = '#f2f5f8'; x.fillText(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, w / 2, 62);
  x.font = font(22); x.fillStyle = '#9fb0c0'; x.fillText(`${giorni[d.getDay()]} ${d.getDate()} ottobre 2026`, w / 2, 112);
  orologio.tex.needsUpdate = true;
}

// ------------------------------------------------------------------ persone che entrano ed escono (modelli CC0)
function creaPedoni() {
  const N = 140, tipi = ['Male_Walking', 'Female_Walking'].filter(k => A.CC[k]);
  const g = new T.Group(), mesh = [];
  for (const k of tipi) {
    const m = A.CC[k];
    const a = new T.InstancedMesh(m.carr, new T.MeshStandardMaterial({ roughness: .8 }), N);
    const b = new T.InstancedMesh(m.det, new T.MeshStandardMaterial({ vertexColors: true, roughness: .8 }), N);
    a.count = b.count = 0; a.castShadow = b.castShadow = true; a.frustumCulled = b.frustumCulled = false;
    const tinte = [0x2f5d8a, 0xb23a48, 0x3e8e5e, 0xe0b04a, 0x6b4ea2, 0xdedede, 0x2b2b2b, 0xd2733c];
    for (let i = 0; i < N; i++) a.setColorAt(i, new T.Color(tinte[i % tinte.length]));
    g.add(a, b); mesh.push([a, b]);
  }
  return { g, mesh, vivi: [] };
}
function lancia(E, entra) {
  if (!E.o.radice.visible) return;
  const pr = E.e.porte; if (!pr.length || pedoni.vivi.length >= 130) return;
  const [px, py, nx, ny] = pr[(Math.random() * pr.length) | 0];
  const lat = (Math.random() - .5) * 3, tx = -ny, ty = nx, L = 10 + Math.random() * 6;
  const vicino = [px + nx * .6 + tx * lat * .3, py + ny * .6 + ty * lat * .3], lontano = [px + nx * L + tx * lat, py + ny * L + ty * lat];
  pedoni.vivi.push({ da: entra ? lontano : vicino, a: entra ? vicino : lontano, t: 0, dur: 2.2 + Math.random() * .8,
    tipo: (Math.random() * pedoni.mesh.length) | 0, E });
}
function muoviPedoni(dt) {
  const M = new T.Matrix4(), q = new T.Quaternion(), s = new T.Vector3(), p = new T.Vector3(), Y = new T.Vector3(0, 1, 0);
  const cont = pedoni.mesh.map(() => 0);
  pedoni.vivi = pedoni.vivi.filter(w => (w.t += dt / w.dur) < 1 && w.E.o.radice.visible);
  for (const w of pedoni.vivi) {
    const [a, b] = pedoni.mesh[w.tipo], i = cont[w.tipo]++;
    const x = w.da[0] + (w.a[0] - w.da[0]) * w.t, y = w.da[1] + (w.a[1] - w.da[1]) * w.t;
    const comp = Math.min(1, w.t * 6, (1 - w.t) * 6);               // compare e svanisce (scala) agli estremi
    // il pedone sta nel pivot dell'edificio: se l'edificio è sollevato, cammina con lui
    p.set(x, A.S.base + Math.abs(Math.sin(w.t * 26)) * .08, -y).applyMatrix4(w.E.o.contenuto.matrixWorld).applyMatrix4(mInv());
    const sc = (inf.vicino ? 1 : K) * comp * (w.E.o.pivot.scale.x || 1);
    q.setFromAxisAngle(Y, Math.atan2(w.a[1] - w.da[1], w.a[0] - w.da[0]));
    M.compose(p, q, s.set(sc, sc, sc)); a.setMatrixAt(i, M); b.setMatrixAt(i, M);
  }
  pedoni.mesh.forEach(([a, b], k) => { a.count = b.count = cont[k]; a.instanceMatrix.needsUpdate = b.instanceMatrix.needsUpdate = true; });
}
let _inv = null, _invT = -1;
function mInv() {                                  // dal mondo al sistema del gruppo Informatica (dentro «mondo»)
  if (_invT !== A.fotogramma()) { gruppo.updateWorldMatrix(true, false); _inv = gruppo.matrixWorld.clone().invert(); _invT = A.fotogramma(); }
  return _inv;
}

// ------------------------------------------------------------------ colonnine: luce di stato e auto nei posti
const STATO = [0x2fbf71, 0xf2b51d, 0xef4b4b];
function creaColonnina(c) {
  const cont = new T.Group(), [x, y] = c.p, base = c.y;
  // fusto (Ø 0,40 × 1,50 come la famiglia Revit), ingrandito come le persone
  const fusto = new T.Mesh(new T.CylinderGeometry(.2, .22, 1.5, 16), new T.MeshStandardMaterial({ color: 0xe9edf0, roughness: .4, metalness: .2 }));
  fusto.position.y = .75;
  const testa = new T.Mesh(new T.CylinderGeometry(.23, .23, .22, 16), new T.MeshStandardMaterial({ color: 0x2fbf71, emissive: 0x2fbf71, emissiveIntensity: 1.4 }));
  testa.position.y = 1.42;
  // ingrandita sul plastico per vederla, quasi al vero quando è sollevata (accanto alle auto)
  const asta = new T.Group(); asta.add(fusto, testa); asta.position.set(x, base, -y);
  // alone a terra che pulsa (si vede da lontano anche se la colonnina è piccola)
  const alone = new T.Mesh(new T.CircleGeometry(4.2, 48), new T.ShaderMaterial({
    uniforms: { uCol: { value: new T.Color(0x2fbf71) }, uT: { value: 0 }, uA: { value: 1 } }, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vU; void main(){ vU = uv - .5; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform vec3 uCol; uniform float uT, uA; varying vec2 vU;
      void main(){ float r = length(vU) * 2.; float a = (1. - r) * .35 + smoothstep(.06, 0., abs(r - fract(uT * .5))) * .55 * (1. - r);
      gl_FragColor = vec4(uCol, a * uA); }` }));
  alone.rotation.x = -Math.PI / 2; alone.position.set(x, base + .12, -y);
  cont.add(asta, alone);
  // posti auto: riga a terra e auto (visibile solo con la presa occupata)
  const tipi = ['NormalCar1', 'NormalCar2', 'SUV', 'SportsCar'].filter(k => A.CC[k]);
  const stalli = c.stalli.map((s, i) => {
    const g = new T.Group(); g.position.set(s.p[0], s.y, -s.p[1]); g.rotation.y = s.ang;
    const riga = new T.LineSegments(new T.EdgesGeometry(new T.PlaneGeometry(5.2, 2.3).rotateX(-Math.PI / 2)), new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .7 }));
    riga.position.y = .03;
    const auto = new T.Group(), m = A.CC[tipi[(i + c.codice.length) % tipi.length]];
    const carr = new T.Mesh(m.carr, new T.MeshStandardMaterial({ color: [0x274b7a, 0x9aa3ad, 0x7a2430, 0xf4f4f0, 0x2c2f33][(i * 3 + c.codice.charCodeAt(6)) % 5], roughness: .35, metalness: .3 }));
    const vetri = new T.Mesh(m.vetri, new T.MeshStandardMaterial({ color: 0x1b232c, roughness: .12, metalness: .6 }));
    const det = new T.Mesh(m.det, new T.MeshStandardMaterial({ vertexColors: true, roughness: .6 }));
    [carr, vetri, det].forEach(z => z.castShadow = true);
    auto.add(carr, vetri, det); auto.scale.setScalar(1.3); auto.visible = false;
    g.add(riga, auto);
    return { g, riga, auto, k: 0 };
  });
  stalli.forEach(s => cont.add(s.g));
  // zolla di contesto: si vede solo con la colonnina sollevata (marciapiede chiaro, strada scura)
  const zolla = new T.Group(); zolla.visible = false;
  const s0 = c.stalli[0], ang = s0.ang, n = c.verso;
  const largo = 6 + 5.5 * c.stalli.length;
  const strada = new T.Mesh(new T.BoxGeometry(largo, .3, 5.5), new T.MeshStandardMaterial({ color: 0x3a3d42, roughness: .9 }));
  const marc = new T.Mesh(new T.BoxGeometry(largo, .45, 3.2), new T.MeshStandardMaterial({ color: 0xc9c1b2, roughness: .9 }));
  const mx = c.stalli.reduce((a, s) => a + s.p[0], 0) / c.stalli.length, my = c.stalli.reduce((a, s) => a + s.p[1], 0) / c.stalli.length;
  strada.position.set(mx + n[0] * .55, s0.y - .16, -(my + n[1] * .55)); strada.rotation.y = ang;
  marc.position.set(mx - n[0] * 3.75, base - .2, -(my - n[1] * 3.75)); marc.rotation.y = ang;
  zolla.add(strada, marc); cont.add(zolla);
  const o = A.sollevabile('col-' + c.codice, cont, [mx - n[0] * 1, my - n[1] * 1], { forma: A.fascioScatola(mx - largo / 2, mx + largo / 2, -my - 5, -my + 5), alza: 26, scala: 6 });
  gruppo.add(o.radice);
  const tg = targa(600, 100); gruppo.add(tg.sprite);              // pillola con lo stato sopra la colonnina
  return { c, o, testa, alone, asta, stalli, zolla, tg, chiave: '' };
}
// targhetta della colonnina: «Libera 0/2», «Parzialmente occupata 1/2», «Occupata 2/2»
const FULMINE = 'M13.2 2.8L5.6 13.4h5.6l-1 7.8 7.6-10.6h-5.6z';
// potenza massima di una presa (CSV K02, «tipi di presa», verificata sulla mappa Plenitude il 04/12/2026)
const kwPresa = C => { const m = /(\d+(?:[.,]\d+)?)\s*kW/.exec(C.c.tipi || ''); return m ? m[1].replace('.', ',') + ' kW' : C.c.potenza + ' kW'; };
function disegnaStatoColonnina(C, n) {
  const { x, w, h } = C.tg, N = C.stalli.length, st = C.stato, col = hex(STATO[st]);
  const testoS = st === 0 ? 'Libera' : st === 1 ? 'Parzialmente occupata' : 'Occupata';
  x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, w, h);
  const kw = kwPresa(C);
  x.font = font(25, 600); const lt = x.measureText(testoS).width; x.font = font(27, 700); const lc = x.measureText(`${n}/${N}`).width;
  x.font = font(21, 600); const lk = x.measureText(kw).width;
  const lw = Math.min(w - 8, 84 + lt + 18 + lc + 18 + lk + 30 + 24), a = (w - lw) / 2, hh = h - 14;
  vetro(x, a, 4, lw, hh, hh / 2, col);
  const cx = a + 42, cy = 4 + hh / 2;
  x.save(); x.shadowColor = col; x.shadowBlur = 16; x.beginPath(); x.arc(cx, cy, 24, 0, 7); x.fillStyle = col; x.fill(); x.restore();
  const g = x.createRadialGradient(cx, cy - 14, 2, cx, cy, 24); g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.beginPath(); x.arc(cx, cy, 24, 0, 7); x.fillStyle = g; x.fill();
  x.save(); x.translate(cx - 13, cy - 13); x.scale(26 / 24, 26 / 24); x.fillStyle = '#fff'; x.fill(new Path2D(FULMINE)); x.restore();
  x.textBaseline = 'middle'; x.textAlign = 'left';
  x.font = font(25, 600); x.fillStyle = '#f2f5f8'; x.fillText(testoS, a + 80, cy + 1);
  x.font = font(27, 700); x.fillStyle = col; x.fillText(`${n}/${N}`, a + 80 + lt + 16, cy + 1);
  // potenza della presa in una piccola pillola chiara
  const kx = a + 80 + lt + 16 + lc + 16;
  rr(x, kx, cy - 18, lk + 26, 36, 18); x.fillStyle = 'rgba(255,255,255,.14)'; x.fill(); x.strokeStyle = 'rgba(255,255,255,.3)'; x.lineWidth = 1.2; x.stroke();
  x.font = font(21, 600); x.fillStyle = '#e8edf2'; x.fillText(kw, kx + 13, cy + 1);
  C.tg.tex.needsUpdate = true;
}
function presaOccupata(c, i, t) { return c.sessioni[i].some(([a, b]) => t >= a && t < b); }

// ------------------------------------------------------------------ passo di animazione
let tempo = 0;
export function aggiorna(dt, forza = false) {
  if (!inf.pronta) return;
  tempo += dt;
  if (inf.play) { inf.t += dt * inf.vel; if (inf.t >= D.n) inf.t -= D.n; }
  const i = Math.floor(inf.t), cambiato = i !== inf.ultimo;
  const col_ = new T.Color();
  const fuoco = inf.fuoco || [...edi.map(E => E.o), ...col.map(C => C.o)].find(o => o.su) || null;
  const vede = o => !fuoco || fuoco === o;
  const cam = A.occhio?.(), occhio = cam ? new T.Vector3().setFromMatrixPosition(cam.matrixWorld).applyMatrix4(mInv()) : null;
  for (const E of edi) {
    const v = E.e.serie[i], vp = E.e.serie[(i - 1 + D.n) % D.n], dv = v - vp;
    if (cambiato || forza) {
      if (inf.targhe) disegnaTarga(E, v, dv, i);
      // persone animate: una ogni ~5 di saldo, distribuite nel quarto d'ora (solo mentre scorre il tempo)
      if (inf.play && inf.persone && dv !== 0 && !forza) {
        const n = Math.min(9, Math.max(1, Math.round(Math.abs(dv) / 5)));
        for (let k = 0; k < n; k++) setTimeout(() => lancia(E, dv > 0), k / n * 1000 / inf.vel);
        const nb = Math.min(14, Math.max(2, Math.round(Math.abs(dv) / 2)));
        for (let q = 0; q < nb; q++) E.vive.push({ p: E.pti[(Math.random() * E.pti.length) | 0], t: -Math.random() * .9 / inf.vel * 2, su: dv > 0, dur: 1.3 + Math.random() * .6 });
        if (E.vive.length > 70) E.vive.splice(0, E.vive.length - 70);
        if (Math.abs(dv) >= 8) { E.ondaT = 0; E.onda.material.color.setHex(dv > 0 ? 0x3ddc84 : 0xf5a524); }
      }
      E.liv = v / Math.max(E.max, 1);
      coloreDi(E.e, v, col_); E.colT = col_.clone();
    }
    // riempimento e colore scorrono morbidi verso il valore del quarto d'ora
    E.livV += (E.liv - E.livV) * (1 - Math.exp(-dt * 5)); if (forza) E.livV = E.liv;
    E.u.uLiv.value = .04 + .96 * E.livV; E.u.uT.value = tempo;
    const hF = E.base + (E.top - E.base) * E.u.uLiv.value;
    E.pelo.position.y = hF; E.uS.uMove.value += ((Math.abs(E.liv - E.livV) > .002 ? 1 : 0) - E.uS.uMove.value) * Math.min(1, dt * 3);
    muoviBolle(E, dt, hF);
    if (E.colT) E.u.uCol.value.lerp(E.colT, forza ? 1 : 1 - Math.exp(-dt * 4));
    E.ondaT = Math.min(1, E.ondaT + dt / 1.6);
    const r = E.r0 * (1 + E.ondaT * .9); E.onda.scale.set(r, r, 1); E.onda.material.opacity = (1 - E.ondaT) * .7;
    // targhetta sopra la teca (anche quando l'edificio è sollevato)
    const top = new T.Vector3(E.e.centro[0], E.top + 6, -E.e.centro[1]).applyMatrix4(E.o.contenuto.matrixWorld).applyMatrix4(mInv());
    E.tg.sprite.position.copy(top); const ks = 1 + (E.o.pivot.scale.x - 1) * .35;
    // da vicino la targhetta non deve coprire la scena: al massimo ~1/4 della distanza dall'occhio
    const dist = occhio ? top.distanceTo(occhio) : 1e9, lw = Math.min(56 * ks, dist * .26);
    E.tg.sprite.scale.set(lw, lw * E.tg.h / E.tg.w, 1);
    E.o.radice.visible = vede(E.o); E.tg.sprite.visible = inf.targhe && vede(E.o);
  }
  for (const C of col) {
    C.o.radice.visible = inf.colonnine && vede(C.o);
    let n = 0; C.stalli.forEach((s, k) => { const occ = presaOccupata(C.c, k, i); n += occ; s.occ = occ; });
    const st = n === 0 ? 0 : n < C.stalli.length ? 1 : 2;
    C.testa.material.color.setHex(STATO[st]); C.testa.material.emissive.setHex(STATO[st]);
    C.alone.material.uniforms.uCol.value.setHex(STATO[st]); C.alone.material.uniforms.uT.value = tempo * (n ? 1.6 : .6);
    C.stato = st;
    const chiave = st + '-' + n; if (chiave !== C.chiave || forza) { C.chiave = chiave; disegnaStatoColonnina(C, n); }
    // sopra la testa della colonnina, anche quando è sollevata; da vicino non copre la scena
    const sc = 2.4 - 1.2 * (C.o.k || 0), cima = new T.Vector3(C.c.p[0], C.c.y + 1.6 * sc + (inf.vicino ? .35 : 1.2), -C.c.p[1]).applyMatrix4(C.o.contenuto.matrixWorld).applyMatrix4(mInv());
    const kc = 1 + (C.o.pivot.scale.x - 1) * .12, dc = occhio ? cima.distanceTo(occhio) : 1e9, lc = Math.min(41 * kc, dc * (inf.vicino ? .22 : .27));
    C.tg.sprite.position.copy(cima); C.tg.sprite.scale.set(lc, lc * C.tg.h / C.tg.w, 1); C.tg.sprite.visible = inf.colonnine && inf.targhe && vede(C.o);
    for (const s of C.stalli) {                     // l'auto arriva (scivola dentro) e riparte
      s.k = THREE_clamp(s.k + (s.occ ? dt : -dt) * 2.5, 0, 1); if (forza) s.k = s.occ ? 1 : 0;
      s.auto.visible = s.k > 0; s.auto.position.x = (1 - s.k) * 6; s.auto.scale.setScalar((inf.vicino ? 1 : 1.3) * Math.min(1, s.k * 3));
      s.riga.material.color.setHex(s.occ ? 0xef4b4b : 0x2fbf71);
    }
    C.zolla.visible = C.o.k > 0;
    const kk = inf.vicino ? 1 : C.o.k || 0; C.asta.scale.setScalar(inf.vicino ? 1 : 2.4 - 1.2 * kk); C.alone.scale.setScalar(inf.vicino ? .3 : 1 - .55 * kk);
  }
  orologio.sprite.visible = false;          // 15/12: niente orologio fluttuante sul plastico (intralciava): l’ora è nel menu
  if ((cambiato || forza) && orologio.sprite.visible) disegnaOrologio();
  if (pedoni) muoviPedoni(dt);
  if (cambiato) { inf.ultimo = i; cbs.forEach(f => f(true)); }
}
let _mb, _cb, _bi;
function muoviBolle(E, dt, hF) {
  if (!_mb) { _mb = new T.Matrix4(); _cb = new T.Color(); _bi = new T.Color(1, 1, 1); }
  let n = 0;
  E.vive = E.vive.filter(b => (b.t += dt / b.dur) < 1);
  for (const b of E.vive) {
    if (b.t < 0) continue;
    const a = Math.sin(Math.PI * b.t);                          // compare e svanisce
    const y = b.su ? E.base + .5 + (hF - E.base - .5) * b.t : hF - (hF - E.base - .5) * b.t;
    _mb.makeTranslation(b.p[0] + Math.sin(b.t * 9 + b.p[1]) * .4, y, -b.p[1]); E.bolle.setMatrixAt(n, _mb);
    E.bolle.setColorAt(n, _cb.copy(E.u.uCol.value).lerp(_bi, .5).multiplyScalar(a * 1.2)); n++;
  }
  E.bolle.count = n; E.bolle.instanceMatrix.needsUpdate = true; if (E.bolle.instanceColor) E.bolle.instanceColor.needsUpdate = true;
}
const THREE_clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export function mostra(on) { if (!inf.pronta) return; if (!on) { inf.play = false; pedoni.vivi = []; } }
// oggetti toccabili (per sollevarli): teche e colonnine
export function toccabili() { return [...edi.map(E => E.o), ...(inf.colonnine ? col.map(C => C.o) : [])]; }
export const visibili = () => toccabili().filter(o => o.radice.visible);
export function nomeDi(o) {
  const E = edi.find(x => x.o === o); if (E) return E.e.nome;
  const C = col.find(x => x.o === o); return C ? 'Colonnina ' + C.c.indirizzo : '';
}
// piccolo riassunto per la colonnina sollevata
// raggio dell'elemento (m del modello, prima del sollevamento): serve per inquadrarlo
export function raggioDi(o) {
  const E = edi.find(x => x.o === o); if (E) { const b = E.teca.geometry.boundingBox, d = b.getSize(new T.Vector3()); return d.length() / 2; }
  const C = col.find(x => x.o === o); return C ? (6 + 5.5 * C.stalli.length) / 2 + 2 : 20;
}
export const eColonnina = o => col.some(C => C.o === o);
export function nomeBreve(C) {                  // «Bixio», «Adriano 8», «Cavalli 33»
  return C.c.indirizzo.replace(/\s*\(.*\)$/, '').replace(/^(Corso|Via|Piazza)\s+/, '').replace(/^(Francesco|Nino|Giovanni Carlo)\s+/, '');
}
export function statoParole(C) {                // stesso testo della targhetta sopra la colonnina
  const n = C.stalli.filter(z => z.occ).length, N = C.stalli.length, st = C.stato || 0;
  return { parola: st === 0 ? 'Libera' : st === 1 ? 'Parzialmente occupata' : 'Occupata', n, N, colore: hex(STATO[st]), st };
}
export const livelloEdificio = E => { const v = E.e.serie[Math.floor(inf.t)]; return { v, colore: hex(LIV[livello(E.e, v)].c) }; };
export function statoColonnina(o) {
  const C = col.find(x => x.o === o); if (!C) return '';
  const n = C.stalli.filter(s => s.occ).length;
  return `${C.c.indirizzo} · ${C.c.operatore} · ${C.stalli.length} ${C.stalli.length > 1 ? 'prese' : 'presa'} da ${kwPresa(C)} · occupate ${n} di ${C.stalli.length}`;
}
