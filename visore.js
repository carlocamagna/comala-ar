// COMALA sul visore Meta Quest (WebXR, 14/12/2026). Stessa scena della web app (app.js), vista nel visore:
//  · plastico vero visto attraverso le telecamere del visore (passthrough), modello agganciato toccando 2 angoli;
//    l'aggancio resta salvato nel visore (ancora persistente), così il set per i professori si prepara una volta;
//  · mani o controller: si indica e si pizzica (o si preme il grilletto); menu accanto al plastico (si trascina e si riduce);
//  · caserma sollevata: si afferra e si gira, con due mani si esplode;
//  · KPI sulle masse (Modellazione), ombre con il sole vero di Torino, vista 1:1 davanti alla facciata dell'area 2.
// Unità: nel mondo XR metri; il modello (mondo) resta in mm del plastico (1 m reale = 1 mm), scalato di 0,001.
let T, A, renderer, scene, camera, sessione, rif;
const st = { fase: 'carico', modo: 'plastico', kpi: null, pagina: 'materia', ora: 15, stagione: 1, virtuale: false, ombre: true, senza: false, rotP: 0, ridotto: false, scalaMenu: +(leggiPresto('comala-menu') || 1) };
function leggiPresto(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
const ancora = { g: null, xr: null, chiesta: null, mat: null };
let vera, cielo, buio, catcher, tappeto, kpiMesh, kpiDati, scheda, menu, avvisoP, guida, tutP;
const ingressi = [];                         // { i, src, ctrl, grip, mano, raggio, punto, hover, premuto, presa }
const _v = new Array(8).fill(0).map(() => null);

export async function avvia(api) {
  A = api; T = api.THREE; ray = new T.Raycaster();
  for (let i = 0; i < _v.length; i++) _v[i] = new T.Vector3();
  renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
  renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFramebufferScaleFactor(1);            // risoluzione piena del visore; la fluidità la regola la foveazione (vedi regolaFoveazione)
  renderer.shadowMap.autoUpdate = false;               // ombre ricalcolate solo ogni tanto (vedi fotogramma)
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  document.getElementById('ar').append(renderer.domElement);
  scene = new T.Scene();
  camera = new T.PerspectiveCamera(50, innerWidth / innerHeight, .01, 4000);
  A.imposta(renderer, scene, camera);

  ancora.g = new T.Group(); ancora.g.matrixAutoUpdate = false; scene.add(ancora.g);
  vera = new T.Group(); scene.add(vera);
  ancora.g.add(A.mondo); A.mondo.scale.setScalar(.001);
  A.mondo.visible = false;
  preparaScena();
  creaIngressi();
  menu = creaMenu();
  avvisoP = creaPannello(560, 120, .19); avvisoP.mesh.visible = false; scene.add(avvisoP.mesh);
  guida = creaPannello(900, 380, .42); guida.mesh.visible = false; scene.add(guida.mesh);
  tutP = creaPannello(1100, 620, 1.2); tutP.mesh.visible = false; scene.add(tutP.mesh);   // tutorial grande, al centro della vista (17/12)
  scheda = creaPannello(620, 300, .17); scheda.mesh.visible = false; scene.add(scheda.mesh);
  buio = new T.Mesh(new T.SphereGeometry(.4, 16, 12), new T.MeshBasicMaterial({ color: 0, side: T.BackSide, transparent: true, opacity: 0, depthTest: false }));
  buio.renderOrder = 999; scene.add(buio);
  renderer.setAnimationLoop(fotogramma);
}

// ------------------------------------------------------------------ sessione
export async function entra() {
  const opz = { requiredFeatures: ['local-floor'], optionalFeatures: ['hand-tracking', 'anchors', 'plane-detection', 'hit-test'] };
  sessione = await navigator.xr.requestSession('immersive-ar', opz);
  await renderer.xr.setSession(sessione);
  try { renderer.xr.setFoveation(fov.f); } catch (e) {}
  rif = renderer.xr.getReferenceSpace();
  sessione.addEventListener('end', () => { st.fase = 'fuori'; document.getElementById('visore-pagina').hidden = false; });
  document.getElementById('visore-pagina').hidden = true;
  A.mondo.visible = false;
  // aggancio già salvato nel visore? (ancora persistente): si riprende, altrimenti si allinea toccando 2 angoli
  const h = leggi('comala-ancora');
  if (h && sessione.restorePersistentAnchor) {
    try {
      ancora.xr = await sessione.restorePersistentAnchor(h);
      st.senza = leggi('comala-senza') === '1'; st.virtuale = st.senza;
      st.fase = 'ripresa'; mostraGuida('ripresa'); return;
    } catch (e) { scrivi('comala-ancora', ''); }
  }
  iniziaAllineamento();
}

// ------------------------------------------------------------------ scena: ombre sul plastico vero, cielo per la vista 1:1
function preparaScena() {
  const { mondo, plastico, S } = A;
  // il plastico vero è una maschera invisibile (come sul telefono); sopra, un «ricevitore» che mostra solo le ombre
  catcher = new T.Group();
  const matOmbra = new T.ShadowMaterial({ opacity: .32, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  plastico.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; const m = new T.Mesh(o.geometry, matOmbra); m.applyMatrix4(o.matrix); m.receiveShadow = true; m.renderOrder = 1; catcher.add(m); } });
  mondo.add(catcher);
  // senza plastico stampato: sotto il plastico virtuale solo una base chiara, poco più grande (niente marker)
  tappeto = new T.Group(); tappeto.visible = false;
  const base = new T.Mesh(new T.PlaneGeometry(S.W + 20, S.H + 20), new T.MeshStandardMaterial({ color: 0xeeece8, roughness: 1 }));
  base.rotation.x = -Math.PI / 2; base.position.set(S.W / 2, -.4, -S.H / 2); base.receiveShadow = true; tappeto.add(base);
  mondo.add(tappeto);
  A.parti.modellazione.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  ['alberi', 'traffico'].forEach(n => mondo.getObjectByName(n)?.traverse(o => { o.castShadow = false; }));
  mondo.traverse(o => { if (o.isMesh && o.parent?.name === 'strade') o.receiveShadow = true; });
  const sole = A.sole;
  sole.castShadow = true; sole.shadow.mapSize.set(2048, 2048); sole.shadow.bias = -.0008; sole.shadow.normalBias = .6;
  aggiornaSole();
  // cielo e nebbia, solo nella vista 1:1 (coprono la stanza)
  const g = new T.SphereGeometry(1500, 32, 16);
  cielo = new T.Mesh(g, new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: {},
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying vec3 p; void main(){ float h = clamp(p.y, -.1, 1.); vec3 c = mix(vec3(.86,.89,.92), vec3(.42,.62,.86), pow(max(h,0.), .55)); if (h < 0.) c = vec3(.80,.81,.80); gl_FragColor = vec4(c, 1.); }' }));
  cielo.renderOrder = -10; cielo.visible = false; scene.add(cielo);
  scene.add(new T.AmbientLight(0xffffff, .25));
}

// sole di Torino: data (21 dicembre, 21 marzo, 21 giugno) e ora solare -> direzione nel modello (nord da scena.json)
function direzioneSole() {
  const I = A.st.materia === 'informatica' && A.INF?.stato.pronta ? A.INF : null;
  let giorni = [355, 80, 172][st.stagione], ora = st.ora;
  if (I) {                                   // ottobre 2026: ora legale fino al 25 (UTC+2), poi UTC+1; Torino 7,68° E
    const d = I.data(); giorni = 273 + d.getDate();
    ora = d.getHours() + d.getMinutes() / 60 - (d.getDate() < 25 ? 2 : 1) + 7.68 / 15;
  }
  const lat = (A.S.latitudine || 45.07) * Math.PI / 180;
  const decl = 23.44 * Math.PI / 180 * Math.sin(2 * Math.PI * (284 + giorni) / 365);
  const H = (ora - 12) * 15 * Math.PI / 180;
  const sinh = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(H);
  const h = Math.asin(sinh);
  let az = Math.acos(THREEclamp((Math.sin(decl) - Math.sin(h) * Math.sin(lat)) / (Math.cos(h) * Math.cos(lat)), -1, 1));
  if (H > 0) az = 2 * Math.PI - az;                         // azimut da nord, in senso orario
  const [nx, ny] = A.S.nord || [0, 1], ex = ny, ey = -nx;    // est = nord ruotato di 90° in senso orario
  const dx = Math.cos(h) * (Math.sin(az) * ex + Math.cos(az) * nx), dy = Math.cos(h) * (Math.sin(az) * ey + Math.cos(az) * ny);
  return { v: new T.Vector3(dx, Math.max(Math.sin(h), .05), -dy).normalize(), alto: h };
}
const THREEclamp = (x, a, b) => Math.min(b, Math.max(a, x));
function aggiornaSole() {
  ombraSubito = true;
  const { sole, S } = A, d = direzioneSole();
  const c = st.modo === 'vera' ? centro1a1() : new T.Vector3(S.W / 2, 0, -S.H / 2);
  sole.target.position.copy(c);
  const dist = st.modo === 'vera' ? 300 : 900;
  sole.position.copy(c).addScaledVector(d.v, dist);
  sole.intensity = d.alto < 0 ? .35 : 1.2 + 1.6 * Math.sin(d.alto);   // di notte (Informatica) resta una luce tenue
  const sc = st.modo === 'vera' ? 1 : .001, r = st.modo === 'vera' ? 110 : 460;   // riquadro delle ombre in mm del modello
  Object.assign(sole.shadow.camera, { left: -r * sc, right: r * sc, top: r * sc, bottom: -r * sc, near: 10 * sc, far: 2 * dist * sc });
  sole.shadow.camera.updateProjectionMatrix();
  sole.castShadow = st.ombre;
}

// ------------------------------------------------------------------ allineamento: due angoli del plastico
// L'utente tocca con la punta dell'indice destro l'angolo del plastico vicino al marker 1 e poi quello vicino al
// marker 2 e tiene fermo il dito un attimo (oppure appoggia la punta del controller e preme il grilletto).
const al = { punti: [], fermo: 0, ultimo: null, anello: null };
function iniziaAllineamento() {
  st.rotP = 0; applicaRotazione();
  st.fase = 'allinea'; al.punti = []; al.fermo = 0; al.ultimo = null; st.senza = false; st.virtuale = false;
  A.mondo.visible = false; ancora.xr = null; scheda.mesh.visible = false;
  mostraGuida('angolo1');
  if (!al.anello) {
    al.anello = new T.Mesh(new T.RingGeometry(.009, .0125, 40, 1, 0, Math.PI * 2), new T.MeshBasicMaterial({ color: 0x5ee7ff, transparent: true, opacity: .9, depthTest: false, side: T.DoubleSide }));
    al.anello.renderOrder = 998; scene.add(al.anello);
  }
}
function puntaDestra() {                // punta dell'indice destro (mano) o del controller destro
  for (const g of ingressi) {
    if (g.src?.handedness !== 'right') continue;
    if (g.src.hand) { const j = g.mano.joints['index-finger-tip']; if (j && j.visible !== false) return { p: j.position.clone(), mano: true }; }
    else return { p: new T.Vector3().setFromMatrixPosition(g.ctrl.matrixWorld), mano: false };
  }
  return null;
}
// posa del plastico virtuale: il raggio della mano trova il tavolo o il pavimento (hit-test del visore; se non c'è,
// il piano del pavimento) e lì si vede il contorno del plastico, girato verso chi guarda
let sagoma = null;
function passoMira(frame) {
  if (!sagoma) {
    const W = A.S.W / 1000, H = A.S.H / 1000, pts = [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2], [-W / 2, -H / 2]];
    sagoma = new T.Group();
    sagoma.add(new T.Line(new T.BufferGeometry().setFromPoints(pts.map(([x, z]) => new T.Vector3(x, 0, z))), new T.LineBasicMaterial({ color: 0x5ee7ff })));
    const piano = new T.Mesh(new T.PlaneGeometry(W, H), new T.MeshBasicMaterial({ color: 0x5ee7ff, transparent: true, opacity: .18, depthWrite: false, side: T.DoubleSide }));
    piano.rotation.x = -Math.PI / 2; sagoma.add(piano);
    sagoma.add(new T.Mesh(new T.RingGeometry(.012, .018, 32).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0x5ee7ff, side: T.DoubleSide })));
    sagoma.renderOrder = 990; scene.add(sagoma);
  }
  let vista = null;
  for (const g of ingressi) {
    g.mira = null;
    if (!g.src || st.fase !== 'posa') continue;
    if (puntaRaggio(g).h) continue;                                      // sta indicando la guida
    let p = null;
    if (g.hit && frame) { const r = frame.getHitTestResults(g.hit); const pose = r[0]?.getPose(rif); if (pose) p = new T.Vector3().copy(pose.transform.position); }
    if (!p) {
      g.ctrl.updateMatrixWorld();
      const o = new T.Vector3().setFromMatrixPosition(g.ctrl.matrixWorld), d = new T.Vector3(0, 0, -1).transformDirection(g.ctrl.matrixWorld);
      if (d.y < -.05) { const t = -o.y / d.y; if (t < 8) p = o.addScaledVector(d, t); }
    }
    if (p) { g.mira = p; if (!vista || g.src.handedness === 'right') vista = p; }
  }
  sagoma.visible = !!vista;
  if (vista) {
    const testa = new T.Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld), f = vista.clone().sub(testa); f.y = 0;
    sagoma.position.copy(vista).add(new T.Vector3(0, .002, 0)); sagoma.rotation.set(0, Math.atan2(-f.x, -f.z), 0);
  }
}
function passoAllineamento(dt) {
  if (st.fase === 'posa') { if (al.anello) al.anello.visible = false; return; }   // posa: si indica e si pizzica (vedi passoMira)
  const t = puntaDestra(); al.anello.visible = !!t;
  if (!t) return;
  al.anello.position.copy(t.p); al.anello.quaternion.copy(renderer.xr.getCamera().quaternion);
  if (!t.mano) return;                        // controller: si conferma col grilletto (vedi seleziona)
  if (vicinoGuida(t.p)) { al.fermo = 0; al.ultimo = null; return; }   // il dito sta premendo i pulsanti della guida
  const v = al.ultimo ? t.p.distanceTo(al.ultimo) / Math.max(dt, 1e-3) : 1; al.ultimo = t.p.clone();
  al.fermo = v < .02 ? al.fermo + dt : 0;
  const k = Math.min(1, al.fermo / 1.1);
  al.anello.geometry.dispose(); al.anello.geometry = new T.RingGeometry(.009, .0125, 40, 1, 0, Math.PI * 2 * Math.max(.02, k));
  if (k >= 1) { (st.fase === 'posa' ? posaVirtuale : registraAngolo)(t.p); al.fermo = -0.8; }
}
function vicinoGuida(p) {
  if (!guida.mesh.visible) return false;
  const l = guida.mesh.worldToLocal(p.clone()), w = guida.mesh.geometry.parameters;
  return Math.abs(l.z) < .08 && Math.abs(l.x) < w.width / 2 + .06 && Math.abs(l.y) < w.height / 2 + .06;
}
// senza plastico stampato: si tocca il tavolo dove va il centro del plastico (o «Mettilo sul pavimento»);
// il plastico virtuale si gira verso chi guarda, con il lato dei marker 1 e 2 davanti
function iniziaPosa() {
  st.rotP = 0; applicaRotazione();
  st.fase = 'posa'; al.punti = []; al.fermo = 0; al.ultimo = null; st.senza = true; st.virtuale = true;
  A.mondo.visible = false; ancora.xr = null; scheda.mesh.visible = false;
  mostraGuida('posa');
}
function posaVirtuale(p, inAria = false) {
  const cam = renderer.xr.getCamera(), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
  const f = p.clone().sub(testa); f.y = 0;
  if (f.lengthSq() < 1e-4) f.set(0, 0, -1).applyQuaternion(cam.quaternion).setY(0);
  f.normalize();
  const d = new T.Vector3(-f.z, 0, f.x);                       // asse x del plastico: verso destra di chi guarda
  const y = inAria ? p.y : p.y - .009;                         // la punta del dito sta circa 9 mm sopra il tavolo
  const o = p.clone().addScaledVector(d, -A.S.W / 2000).addScaledVector(f, -A.S.H / 2000); o.y = y;
  const m = new T.Matrix4().compose(o, new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.atan2(-d.z, d.x)), new T.Vector3(1, 1, 1));
  ancora.mat = m; ancora.g.matrix.copy(m); ancora.chiesta = m.clone();
  al.anello.visible = false; vibra();
  st.fase = 'controllo'; A.mondo.visible = true; mostraPlasticoVirtuale(true);
  mostraGuida('controlloV');
}
function davantiAMe() {
  const cam = renderer.xr.getCamera(), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
  const f = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); f.y = 0; f.normalize();
  // appoggiato sul pavimento vero (y = 0 nello spazio «local-floor»), con il bordo vicino a circa 40 cm dai piedi:
  // l'ancora del visore lo tiene fermo nella stanza e ci si può camminare intorno
  const p = testa.clone().addScaledVector(f, .4 + A.S.H / 2000); p.y = .003;
  posaVirtuale(p, true);
}
function registraAngolo(p) {
  if (al.punti.length && p.distanceTo(al.punti[0]) < .1) { avviso('Troppo vicino al primo angolo'); return; }
  al.punti.push(p.clone()); vibra(); avviso(al.punti.length === 1 ? 'Primo angolo preso' : 'Secondo angolo preso');
  if (al.punti.length === 1) { mostraGuida('angolo2'); return; }
  // posa del plastico: origine nell'angolo del marker 1, asse x verso l'angolo del marker 2, base sul tavolo
  const [p0, p1] = al.punti, d = p1.clone().sub(p0); d.y = 0;
  const lung = d.length(), atteso = A.S.W / 1000;
  const th = Math.atan2(-d.z, d.x);
  const y = (p0.y + p1.y) / 2 - .009;                    // la punta del dito sta circa 9 mm sopra lo spigolo toccato
  const m = new T.Matrix4().compose(new T.Vector3(p0.x, y, p0.z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), th), new T.Vector3(1, 1, 1));
  ancora.mat = m; ancora.g.matrix.copy(m); ancora.chiesta = m.clone();
  al.anello.visible = false;
  const err = Math.abs(lung - atteso);
  st.fase = 'controllo'; A.mondo.visible = true; mostraPlasticoVirtuale(true);
  mostraGuida('controllo', err > .025 ? `Attenzione: tra i due angoli ho misurato ${(lung * 100).toFixed(1)} cm, il plastico ne misura ${(atteso * 100).toFixed(1)}. Forse hai toccato un angolo sbagliato.` : '');
}
async function creaAncora(frame) {          // ancora del visore nella posa del plastico; si salva per le prossime volte
  const m = ancora.chiesta; ancora.chiesta = null;
  if (!frame.createAnchor) return;
  try {
    const p = new T.Vector3(), q = new T.Quaternion(); m.decompose(p, q, new T.Vector3());
    const a = await frame.createAnchor(new XRRigidTransform(p, q), rif);
    ancora.xr = a;
    if (a.requestPersistentHandle) { const h = await a.requestPersistentHandle(); scrivi('comala-ancora', h); scrivi('comala-senza', st.senza ? '1' : ''); }
  } catch (e) { /* senza ancore resta la posa calcolata */ }
}
function conferma() {
  st.fase = 'pronto'; mostraPlasticoVirtuale(st.virtuale); guida.mesh.visible = false;
  A.KPI.cambio = k => { if (st.kpi !== k) { st.kpi = k; if (!k) scheda.mesh.visible = false; disegnaMenu(); } };   // es. «Solleva la caserma» spegne i KPI
  A.impostaMateria(A.st.materia); A.avviaIntro(); disegnaMenu(); mostraMateria(A.st.materia);
  // il tutorial parte a ogni nuova sessione (17/12: il visore passa di mano in mano; prima partiva solo la prima volta)
  if (!st.tutFatto) { st.tutFatto = true; avviaTutorial(2.6); }
  else avviso('Il menu è accanto al plastico: indica e pizzica. Trascinalo dalla barra in alto');
}

// ------------------------------------------------------------------ ingressi: mani e controller
function creaIngressi() {
  for (let i = 0; i < 2; i++) {
    const ctrl = renderer.xr.getController(i), grip = renderer.xr.getControllerGrip(i), mano = renderer.xr.getHand(i);
    scene.add(ctrl, grip, mano);
    const geo = new T.BufferGeometry().setFromPoints([new T.Vector3(0, 0, 0), new T.Vector3(0, 0, -1)]);
    geo.setAttribute('color', new T.Float32BufferAttribute([.37, .91, 1, .37, .91, 1], 3));
    const raggio = new T.Line(geo, new T.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: .55, depthTest: false }));
    raggio.renderOrder = 997; ctrl.add(raggio);
    const punto = new T.Mesh(new T.SphereGeometry(.004, 12, 8), new T.MeshBasicMaterial({ color: 0x5ee7ff, depthTest: false }));
    punto.renderOrder = 997; scene.add(punto);
    const g = { i, src: null, ctrl, grip, mano, raggio, punto, hover: null, premuto: false, presa: null, tocco: false };
    ctrl.addEventListener('connected', e => { g.src = e.data; g.hit = null;
      if (sessione?.requestHitTestSource && e.data.targetRaySpace) sessione.requestHitTestSource({ space: e.data.targetRaySpace }).then(h => { g.hit = h; }).catch(() => {}); });
    ctrl.addEventListener('disconnected', () => { g.src = null; g.presa = null; g.hit?.cancel?.(); g.hit = null; g.mira = null; });
    ctrl.addEventListener('selectstart', () => seleziona(g, true));
    ctrl.addEventListener('selectend', () => seleziona(g, false));
    ingressi.push(g);
  }
}
let ray;
function bersagli() {
  const b = [];
  if (menu.mesh.visible) b.push(menu.mesh);
  if (guida.mesh.visible) b.push(guida.mesh);
  if (tutP.mesh.visible) b.push(tutP.mesh);
  if (scheda.mesh.visible) b.push(scheda.mesh);
  if (st.fase !== 'pronto') return b;
  if (st.sez && A.FIS) A.FIS.strati3D().forEach(l => b.push(l));   // 18/12: strati e vetro della sezione termica
  const cas = A.cas, nuv = A.nuvF;
  if (st.modo === 'plastico' && A.st.materia === 'modellazione' && cas && cas.radice.visible) b.push(cas.pivot);
  if (st.modo === 'plastico' && A.st.materia === 'geomatica' && nuv) A.parti.geomatica.children.forEach(o => o.userData.tocca && b.push(o));
  if (st.modo === 'plastico' && A.st.materia === 'informatica' && A.INF) A.INF.visibili().forEach(o => b.push(o.pivot));
  if (st.modo === 'plastico' && A.st.materia === 'fisica' && A.FIS?.oggetto.v) b.push(A.FIS.oggetto.v.pivot);
  if (st.modo === 'plastico') [cas, nuv, A.FIS?.oggetto.v].forEach(o => o?.man?.visible && b.push(o.man));
  if (st.kpi && kpiMesh?.visible && !cas?.su) b.push(kpiMesh);
  if (st.modo === 'vera') b.push(A.plastico, A.mondo.getObjectByName('strade'));
  return b;
}
// oggetti che si possono toccare (sollevare) nella materia attiva
function toccabiliAttivi() {
  if (st.fase !== 'pronto' || st.modo !== 'plastico') return [];
  const m = A.st.materia;
  if (m === 'modellazione' && A.cas) return A.cas.radice.visible ? [A.cas] : [];
  if (m === 'geomatica' && A.nuvF) return [A.nuvF];
  if (m === 'informatica' && A.INF) return A.INF.visibili();
  if (m === 'fisica' && A.FIS?.oggetto.v) return [A.FIS.oggetto.v];
  return [];
}
function sferaDi(o) {                     // centro e raggio (mondo) dell'oggetto, dalla sua scatola in coordinate locali
  if (!o._sfera) {
    o.pivot.updateMatrixWorld(true);
    const b = new T.Box3().setFromObject(o.pivot), inv = o.pivot.matrixWorld.clone().invert();
    const c = b.getCenter(new T.Vector3()).applyMatrix4(inv), r = b.getSize(new T.Vector3()).length() / 2 / o.pivot.getWorldScale(new T.Vector3()).x;
    o._sfera = { c, r };
  }
  const c = o._sfera.c.clone().applyMatrix4(o.pivot.matrixWorld);
  return { c, r: o._sfera.r * o.pivot.getWorldScale(new T.Vector3()).x };
}
function miraAssistita(o, d, lim) {
  let best = null, bestA = Infinity;
  for (const t of toccabiliAttivi()) {
    if (!visibileRisalendo(t.pivot)) continue;
    const { c, r } = sferaDi(t), v = c.clone().sub(o), dist = v.length();
    if (dist > lim) continue;
    const ang = v.angleTo(d), tol = Math.atan2(r, dist) + 4 * Math.PI / 180;      // 4° di margine attorno all'oggetto
    if (ang < tol && ang < bestA) { bestA = ang; best = { object: t.pivot, point: c, distance: dist, assistito: t }; }
  }
  return best;
}
function puntaRaggio(g) {
  g.ctrl.updateMatrixWorld();
  const o = new T.Vector3().setFromMatrixPosition(g.ctrl.matrixWorld);
  const d = new T.Vector3(0, 0, -1).transformDirection(g.ctrl.matrixWorld);
  ray.set(o, d); ray.far = st.modo === 'vera' || st.sez ? 200 : 4;
  let h = ray.intersectObjects(bersagli().flatMap(maglie), false).find(x => visibileRisalendo(x.object) &&
    !(x.object === menu.mesh && (1 - x.uv.y) * menu.ph > menu.hUsata));
  const pannello = h && (h.object === menu.mesh || h.object === guida.mesh || h.object === tutP.mesh || h.object === scheda.mesh);
  if (!pannello && !(h && toccabiliAttivi().some(t => risale(h.object, t.pivot)))) {
    const a = miraAssistita(o, d, h ? h.distance + .3 : 4); if (a) h = a;
  }
  return { o, d, h };
}
const _maglie = new WeakMap();           // solo le mesh (le linee dei bordi non servono al puntamento)
function maglie(o) {
  if (o.isMesh) return [o];
  let l = _maglie.get(o);
  if (!l) { l = []; o.traverse(x => { if (x.isMesh && x.geometry?.attributes?.position) l.push(x); }); _maglie.set(o, l); }
  return l;
}
function visibileRisalendo(o) { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; }
function seleziona(g, giu) {
  g.premuto = giu;
  if (!giu) { if (g.presa?.tipo === 'cursore') disegnaMenu(); g.presa = null; return; }
  if (st.fase === 'posa') { if (!puntaRaggio(g).h) { if (g.mira) posaVirtuale(g.mira.clone(), true); return; } }
  else if (st.fase === 'allinea' && g.src && !g.src.hand && g.src.handedness === 'right' && !puntaRaggio(g).h) {
    const p = new T.Vector3().setFromMatrixPosition(g.ctrl.matrixWorld); (st.fase === 'posa' ? posaVirtuale : registraAngolo)(p); return; }
  const { h } = puntaRaggio(g); if (!h) return;
  const ob = h.object;
  if (ob === menu.mesh && (1 - h.uv.y) * menu.ph < 58 && !pulsanteA(menu, h.uv)) {   // barra in alto: si trascina il menu
    st.menuFisso = true; g.presa = { tipo: 'sposta', d: h.distance }; disegnaMenu(); return; }
  if (ob === menu.mesh || ob === guida.mesh || ob === tutP.mesh || ob === scheda.mesh) { premiPannello(ob, h.uv, g); return; }
  if (ob === kpiMesh) { mostraScheda(h); return; }
  if (st.sez && A.FIS?.toccaSezione(ray)) { vibra(); return; }
  const man = ob.userData.maniglia;                 // sfera al centro: pizzicata e alzata la mano, l'oggetto sale in verticale
  if (man?.su) { g.presa = { tipo: 'alza', o: man, y0: new T.Vector3().setFromMatrixPosition(g.ctrl.matrixWorld).y, a0: man.alza,
    k: 1 / man.radice.getWorldScale(new T.Vector3()).y }; vibra(); return; }
  const cas = A.cas;
  if (A.st.materia === 'modellazione' && cas && risale(ob, cas.pivot)) {
    if (!cas.su) { sollevaOcchi(cas); vibra(); disegnaMenu(); return; }
    g.presa = { tipo: 'oggetto', o: cas, ...inizioGiro(g), rot0: cas.rot, d0: null, e0: +A.esploso.value };
    return;
  }
  if (A.st.materia === 'geomatica' && A.nuvF && (ob.userData.tocca || risale(ob, A.nuvF.pivot))) {
    if (!A.nuvF.su) { sollevaOcchi(A.nuvF); vibra(); disegnaMenu(); return; }
    g.presa = { tipo: 'oggetto', o: A.nuvF, ...inizioGiro(g), rot0: A.nuvF.rot };
    return;
  }
  if (A.st.materia === 'fisica' && A.FIS?.oggetto.v && risale(ob, A.FIS.oggetto.v.pivot)) {
    const o = A.FIS.oggetto.v;
    if (!o.su) { sollevaOcchi(o); vibra(); disegnaMenu(); return; }
    if (ob.userData.cl) { A.FIS.stato.ultimo = A.FIS.leggi(ob); disegnaMenu(); vibra(); }
    g.presa = { tipo: 'oggetto', o, ...inizioGiro(g), rot0: o.rot }; return;
  }
  if (A.st.materia === 'informatica' && A.INF) {
    const o = A.INF.toccabili().find(o => risale(ob, o.pivot));
    if (o) { if (!o.su) { sollevaOcchi(o); vibra(); disegnaMenu(); return; } g.presa = { tipo: 'oggetto', o, ...inizioGiro(g), rot0: o.rot }; return; }
  }
  if (st.modo === 'vera') teletrasporto(h.point);
}
async function vediDaVicino(o) {
  if (st.modo === 'vera') await vaiVera(false);
  o.su ? A.abbassa(o) : sollevaOcchi(o); disegnaMenu();
}
// 18/12 (richiesta dell'utente: «molto più facile alzare gli oggetti a vista occhi»): sollevato nel visore, l'oggetto
// sale da solo con il centro all'altezza degli occhi; poi, pizzicato, la mano su o giù lo alza o lo abbassa 1:1
function sollevaOcchi(o) { A.solleva(o); aOcchi(o); }
function aOcchi(o) {
  const cam = renderer.xr.getCamera(); cam.updateMatrixWorld();
  const testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld), par = o.pivot.parent; par.updateMatrixWorld(true);
  const ks = par.getWorldScale(new T.Vector3()).y || 1, base = par.localToWorld(new T.Vector3(o.pivot.position.x, 0, o.pivot.position.z));
  const box = new T.Box3().setFromObject(o.contenuto), sNow = o.pivot.scale.y || 1, sFin = o.scala * (o.zoom || 1);
  const hFin = box.isEmpty() ? .2 : Math.min(1.2, (box.max.y - box.min.y) / sNow * sFin);
  o.alza = THREEclamp((testa.y - .1 - hFin / 2 - base.y) / ks, o.alza0, 4000);
}
const risale = (o, p) => { for (let x = o; x; x = x.parent) if (x === p) return true; return false; };
// pizzicando l'oggetto sollevato e spostando la mano a destra o a sinistra lo si gira (30 cm di gesto = mezzo giro)
function inizioGiro(g) {
  g.ctrl.updateMatrixWorld();
  const cam = renderer.xr.getCamera(), r = new T.Vector3(1, 0, 0).applyQuaternion(cam.quaternion); r.y = 0; r.normalize();
  return { p0: new T.Vector3().setFromMatrixPosition(g.ctrl.matrixWorld), destra: r };
}
const yawRaggio = g => { const d = new T.Vector3(0, 0, -1).transformDirection(g.ctrl.matrixWorld); return Math.atan2(d.x, d.z); };
function passoIngressi() {
  const prese = ingressi.filter(g => g.presa?.tipo === 'oggetto');
  if (prese.length === 2 && prese[0].presa.o === A.cas) {             // due mani sulla caserma: allontanarle la esplode
    const a = new T.Vector3().setFromMatrixPosition(prese[0].ctrl.matrixWorld), b = new T.Vector3().setFromMatrixPosition(prese[1].ctrl.matrixWorld);
    const d = a.distanceTo(b); const p = prese[0].presa;
    if (p.d0 == null) { p.d0 = d; p.e0 = +A.esploso.value; }
    A.esploso.value = THREEclamp(p.e0 + (d - p.d0) / .35, 0, 1);
  } else if (prese.length === 1) {                                     // una mano: si gira la caserma come una manopola
    const g = prese[0], p = g.presa; p.d0 = null;
    const dx = new T.Vector3().setFromMatrixPosition(g.ctrl.matrixWorld).sub(p.p0).dot(p.destra);
    p.o.rot = p.rot0 + dx / .3 * Math.PI;
    if (p.a0 == null) { p.a0 = p.o.alza; p.kA = 1 / (p.o.pivot.parent.getWorldScale(new T.Vector3()).y || 1); }   // mano su/giù: alza o abbassa
    const dy = new T.Vector3().setFromMatrixPosition(g.ctrl.matrixWorld).y - p.p0.y;
    p.o.alza = THREEclamp(p.a0 + dy * p.kA, p.o.alza0 * .3, 4000);
  }
  for (const g of ingressi) if (g.presa?.tipo === 'alza') {
    const p = g.presa, y = new T.Vector3().setFromMatrixPosition(g.ctrl.matrixWorld).y;
    p.o.alza = THREEclamp(p.a0 + (y - p.y0) * p.k, p.o.alza0 * .3, 4000);
  }
  for (const g of ingressi) if (g.presa?.tipo === 'sposta') {          // menu trascinato col raggio: resta dove lo lasci
    g.ctrl.updateMatrixWorld();
    const o = new T.Vector3().setFromMatrixPosition(g.ctrl.matrixWorld), d = new T.Vector3(0, 0, -1).transformDirection(g.ctrl.matrixWorld);
    const testa = new T.Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld);
    menu.mesh.position.copy(o).addScaledVector(d, g.presa.d).add(new T.Vector3(0, .02, 0)); menu.mesh.lookAt(testa);
  }
  for (const g of ingressi) {
    const attivo = !!g.src && (st.fase !== 'fuori');
    g.raggio.visible = attivo && !g.tocco; g.punto.visible = false;
    if (!attivo) continue;
    if (g.presa?.tipo === 'cursore') { const { h } = puntaRaggio(g); if (h && h.object === menu.mesh) trascinaCursore(g.presa, h.uv); }
    const { o, h } = puntaRaggio(g);
    const L = h ? h.distance : (st.modo === 'vera' ? 2 : .5);
    g.raggio.scale.z = L;
    if (h) { g.punto.visible = !g.tocco; g.punto.position.copy(h.point); g.punto.scale.setScalar(st.modo === 'vera' && h.distance > 3 ? h.distance / 3 : 1); }
    const nuovo = h && (h.object === menu.mesh) ? pulsanteA(menu, h.uv) : null;
    if (nuovo !== g.hover) { g.hover = nuovo; menu.hover = ingressi.map(x => x.hover).find(Boolean) || null; disegnaMenu(); }
  }
  pokeMenu();
  passoAlone();
}
let alone = null, miraPrima = null;
function passoAlone() {
  if (!alone) {
    alone = new T.Mesh(new T.RingGeometry(.92, 1, 64), new T.MeshBasicMaterial({ color: 0x5ee7ff, transparent: true, opacity: .75, depthTest: false, side: T.DoubleSide }));
    alone.renderOrder = 995; scene.add(alone);
  }
  let mirato = null;
  for (const g of ingressi) {
    if (!g.src || g.presa) continue;
    const { h } = puntaRaggio(g); if (!h) continue;
    const t = toccabiliAttivi().find(t => risale(h.object, t.pivot)); if (t) { mirato = t; break; }
  }
  alone.visible = !!mirato;
  if (mirato) {
    const { c, r } = sferaDi(mirato), cam = renderer.xr.getCamera();
    alone.position.copy(c); alone.quaternion.copy(cam.quaternion); alone.scale.setScalar(Math.max(.02, r * .8));
  }
  if (mirato !== miraPrima) { if (mirato) for (const g of ingressi) g.src?.gamepad?.hapticActuators?.[0]?.pulse?.(.15, 15); miraPrima = mirato; }
}
// il dito indice destro può anche «premere» i pulsanti del menu toccandolo
function pokeMenu() {
  for (const g of ingressi) {
    g.tocco = false;
    if (!g.src?.hand || !menu.mesh.visible || g.src.handedness !== 'right') continue;
    const j = g.mano.joints['index-finger-tip']; if (!j) continue;
    const loc = menu.mesh.worldToLocal(j.position.clone());
    const hm = (menu.hUsata || menu.ph) / menu.ph * menu.h, dentro = Math.abs(loc.x) < menu.w / 2 && loc.y < 0 && loc.y > -hm;
    if (dentro && loc.z < .03) g.tocco = true;
    if (dentro && loc.z < .008 && !g.poke) {
      g.poke = true; const uv = new T.Vector2(loc.x / menu.w + .5, loc.y / menu.h + 1);
      premiPannello(menu.mesh, uv, g, true);
    } else if (!dentro || loc.z > .02) { if (g.poke && g.presa?.tipo === 'cursore') { g.presa = null; disegnaMenu(); } g.poke = false; }
    if (g.poke && g.presa?.tipo === 'cursore') trascinaCursore(g.presa, new T.Vector2(loc.x / menu.w + .5, loc.y / menu.h + 1));
  }
}
function vibra() { for (const g of ingressi) g.src?.gamepad?.hapticActuators?.[0]?.pulse?.(.4, 40); }

// ------------------------------------------------------------------ pannelli disegnati su canvas
function creaPannello(pw, ph, larghezza) {
  const c = document.createElement('canvas'); c.width = pw * 2; c.height = ph * 2;
  const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
  const w = larghezza, h = larghezza * ph / pw;
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
  mesh.renderOrder = 996;
  return { c, ctx: c.getContext('2d'), tex, mesh, w, h, pw, ph, zone: [], hover: null };
}
function fondo(P, raggio = 26, h = P.ph) {
  const x = P.ctx; x.setTransform(2, 0, 0, 2, 0, 0);
  if (h === P.ph) { x.clearRect(0, 0, P.pw, P.ph); P.zone = []; }
  raggio = Math.max(raggio, 34);                 // vetro «liquid glass»: velato, riflesso in alto, bordo chiaro
  x.save(); rett(x, 0, 0, P.pw, h, raggio); x.clip();
  x.fillStyle = 'rgba(18,22,30,.74)'; x.fillRect(0, 0, P.pw, h);
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,.2)'); g.addColorStop(.4, 'rgba(255,255,255,.05)'); g.addColorStop(1, 'rgba(255,255,255,.1)');
  x.fillStyle = g; x.fillRect(0, 0, P.pw, h);
  const s = x.createLinearGradient(0, 0, 0, 22); s.addColorStop(0, 'rgba(255,255,255,.45)'); s.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = s; x.fillRect(0, 0, P.pw, 22); x.restore();
  x.strokeStyle = 'rgba(255,255,255,.3)'; x.lineWidth = 1.5; rett(x, .75, .75, P.pw - 1.5, h - 1.5, raggio); x.stroke();
  P.hUsata = h;
}
function fondoDietro(P, h, raggio = 30) {         // il fondo si disegna alla fine, alto quanto il contenuto
  const x = P.ctx; x.save(); x.globalCompositeOperation = 'destination-over'; fondo(P, raggio, Math.min(P.ph - 1, h)); x.restore();
}
function rett(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }
function testo(P, t, a, b, px, colore = '#e8edf2', peso = 500, allinea = 'left') { const x = P.ctx; x.font = `${peso} ${px}px "IBM Plex Sans", system-ui, sans-serif`; x.fillStyle = colore; x.textAlign = allinea; x.textBaseline = 'middle'; x.fillText(t, a, b); }
function testoA(P, t, a, b, larg, px, colore = '#c9d3dc') {     // testo a capo
  const x = P.ctx; x.font = `400 ${px}px "IBM Plex Sans", system-ui, sans-serif`; x.fillStyle = colore; x.textAlign = 'left'; x.textBaseline = 'top';
  let riga = '', y = b;
  for (const p of t.split(' ')) { const prova = riga ? riga + ' ' + p : p; if (x.measureText(prova).width > larg && riga) { x.fillText(riga, a, y); y += px * 1.35; riga = p; } else riga = prova; }
  if (riga) x.fillText(riga, a, y); return y + px * 1.35;
}
function bottone(P, id, t, a, b, w, h, { on = false, colore = null, piccolo = false } = {}) {
  const x = P.ctx, hov = P.hover === id;
  x.fillStyle = on ? (colore || '#5ee7ff') : hov ? 'rgba(255,255,255,.18)' : 'rgba(255,255,255,.08)';
  rett(x, a, b, w, h, h / 2); x.fill();
  const lu = x.createLinearGradient(0, b, 0, b + h * .55); lu.addColorStop(0, on ? 'rgba(255,255,255,.45)' : 'rgba(255,255,255,.2)'); lu.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = lu; rett(x, a + 1.5, b + 1.5, w - 3, h * .55, h / 2.2); x.fill();
  if (hov && !on) { x.strokeStyle = 'rgba(94,231,255,.7)'; x.lineWidth = 2; rett(x, a + 1, b + 1, w - 2, h - 2, h / 2); x.stroke(); }
  testo(P, t, a + w / 2, b + h / 2 + 1, piccolo ? 17 : 20, on ? '#071016' : '#e8edf2', 600, 'center');
  P.zone.push({ id, a, b, w, h });
}
function cursore(P, id, t, val, a, b, w) {
  const x = P.ctx;
  testo(P, t, a, b, 18, '#9aa7b4', 500);
  const y = b + 30;
  x.fillStyle = 'rgba(255,255,255,.12)'; rett(x, a, y - 4, w, 8, 4); x.fill();
  x.fillStyle = '#5ee7ff'; rett(x, a, y - 4, Math.max(8, w * val), 8, 4); x.fill();
  x.beginPath(); x.arc(a + w * val, y, 13, 0, Math.PI * 2); x.fillStyle = '#e8f9ff'; x.fill();
  P.zone.push({ id, a, b: y - 22, w, h: 44, cursore: true });
}
function pulsanteA(P, uv) {
  if (!uv) return null;
  const px = uv.x * P.pw, py = (1 - uv.y) * P.ph;
  const z = P.zone.find(z => px >= z.a && px <= z.a + z.w && py >= z.b && py <= z.b + z.h);
  return z ? z.id : null;
}
function zonaA(P, uv) { const px = uv.x * P.pw, py = (1 - uv.y) * P.ph; return P.zone.find(z => px >= z.a && px <= z.a + z.w && py >= z.b && py <= z.b + z.h); }

// ------------------------------------------------------------------ icone tonde (tracciati SVG 24×24 disegnati su canvas)
const ICO = {
  meno: ['M6.5 12h11', 0],
  piu: ['M6.5 12h11M12 6.5v11', 0],
  play: ['M9 6.2v11.6c0 .8.9 1.3 1.6.8l8.6-5.8c.6-.4.6-1.2 0-1.6L10.6 5.4C9.9 4.9 9 5.4 9 6.2z', 1],
  pausa: ['M8 5.5h2.6v13H8zM13.4 5.5H16v13h-2.6z', 1],
  persone: ['M12 7.5a3 3 0 1 1-6 0a3 3 0 1 1 6 0M3.5 19.5v-.8a5.5 5.5 0 0 1 11 0v.8M19.4 8.5a2.3 2.3 0 1 1-4.6 0a2.3 2.3 0 1 1 4.6 0M16.8 13.6a4.3 4.3 0 0 1 4 4.3v1.6', 0],
  fulmine: ['M13.2 2.8L5.6 13.4h5.6l-1 7.8 7.6-10.6h-5.6z', 1],
  targa: ['M6 4h12a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM10 16l2 3.5 2-3.5M7.5 8.5h6M7.5 11.5h9', 0],
  edificio: ['M8 3.5h8a2.5 2.5 0 0 1 2.5 2.5v14.5h-13V6A2.5 2.5 0 0 1 8 3.5zM9.5 8h.01M14.5 8h.01M9.5 12h.01M14.5 12h.01M10.5 20.5V17h3v3.5', 0],
  spillo: ['M12 16.5v5M8.5 3.5h7l-1 6 3 3.5h-11l3-3.5z', 0],
  regola: ['M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4', 0],
};
const _p2 = {};
function icona(P, nome, cx, cy, r, { fondo = 'rgba(255,255,255,.14)', glifo = '#fff', alone = null } = {}) {
  const x = P.ctx;
  if (alone) { x.save(); x.shadowColor = alone; x.shadowBlur = r * .9; }
  const g = x.createRadialGradient(cx, cy - r * .6, r * .1, cx, cy, r);
  g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(.35, fondo); g.addColorStop(1, fondo);
  x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fillStyle = fondo; x.fill(); x.fillStyle = g; x.globalAlpha = .55; x.fill(); x.globalAlpha = 1;
  if (alone) x.restore();
  x.lineWidth = 1.2; x.strokeStyle = 'rgba(255,255,255,.45)'; x.beginPath(); x.arc(cx, cy, r - .6, Math.PI * 1.1, Math.PI * 1.9); x.stroke();
  const [d, pieno] = ICO[nome], k = r * 1.05 / 24;
  const p2 = _p2[nome] ||= new Path2D(d);
  x.save(); x.translate(cx - 12 * k, cy - 12 * k); x.scale(k, k);
  if (pieno) { x.fillStyle = glifo; x.fill(p2); } else { x.strokeStyle = glifo; x.lineWidth = 2.1; x.lineCap = x.lineJoin = 'round'; x.stroke(p2); }
  x.restore();
}
function vetroP(P, a, b, w, h, r, tinta = null, on = false) {      // riquadro di vetro dentro il menu
  const x = P.ctx; x.save(); rett(x, a, b, w, h, r); x.clip();
  x.fillStyle = on ? 'rgba(139,92,246,.22)' : 'rgba(255,255,255,.06)'; x.fillRect(a, b, w, h);
  if (tinta) { const t = x.createRadialGradient(a, b, 0, a, b, w); t.addColorStop(0, tinta + '55'); t.addColorStop(1, tinta + '00'); x.fillStyle = t; x.fillRect(a, b, w, h); }
  const s = x.createLinearGradient(0, b, 0, b + 16); s.addColorStop(0, 'rgba(255,255,255,.28)'); s.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = s; x.fillRect(a, b, w, 16);
  x.restore(); x.lineWidth = on ? 2 : 1.2; x.strokeStyle = on ? 'rgba(190,165,255,.85)' : 'rgba(255,255,255,.2)'; rett(x, a + .5, b + .5, w - 1, h - 1, r); x.stroke();
}
const VIOLA = '#8b5cf6', LIVC = ['#2fbf71', '#f2b51d', '#ef4b4b'];
function disegnaInformatica(P, y) {
  const I = A.INF, s = I.stato, x = P.ctx, d = I.data(), t = Math.floor(s.t), g0 = Math.floor(t / 96) * 96;
  const hh = String(d.getHours()).padStart(2, '0'), mm = String(d.getMinutes()).padStart(2, '0');
  // card del tempo: play, ora grande, giorno, velocità, andamento della giornata (somma dei tre edifici)
  vetroP(P, 24, y, 592, 168, 30, VIOLA);
  const hp = P.hover === 'inf-play';
  icona(P, s.play ? 'pausa' : 'play', 82, y + 62, hp ? 38 : 36, { fondo: VIOLA, alone: s.play ? VIOLA : null });
  P.zone.push({ id: 'inf-play', a: 40, b: y + 20, w: 84, h: 84 });
  testo(P, `${hh}:${mm}`, 140, y + 50, 54, '#f2f5f8', 600);
  testo(P, `${I.etichetta().split(' · ')[0]} · ottobre 2026`, 142, y + 92, 18, '#b9c3cd');
  // giorno precedente / successivo
  [['inf-gm', '‹', 510], ['inf-gp', '›', 566]].forEach(([id, t, cx]) => {
    x.beginPath(); x.arc(cx, y + 42, P.hover === id ? 24 : 22, 0, 7); x.fillStyle = P.hover === id ? 'rgba(255,255,255,.24)' : 'rgba(255,255,255,.12)'; x.fill();
    x.strokeStyle = 'rgba(255,255,255,.3)'; x.lineWidth = 1; x.stroke();
    testo(P, t, cx, y + 40, 30, '#fff', 500, 'center'); P.zone.push({ id, a: cx - 26, b: y + 16, w: 52, h: 52 });
  });
  const ed = I.edifici, gx = 44, gw = 552, gy = y + 112, gh = 40;
  const tot = i => ed.reduce((a, E) => a + E.e.serie[g0 + i], 0); let M = 1; for (let i = 0; i < 96; i++) M = Math.max(M, tot(i));
  const gr = x.createLinearGradient(0, gy, 0, gy + gh); gr.addColorStop(0, 'rgba(167,139,250,.8)'); gr.addColorStop(1, 'rgba(167,139,250,.05)');
  x.beginPath(); x.moveTo(gx, gy + gh); for (let i = 0; i < 96; i++) x.lineTo(gx + gw * i / 95, gy + gh - gh * tot(i) / M); x.lineTo(gx + gw, gy + gh); x.closePath(); x.fillStyle = gr; x.fill();
  const mx = gx + gw * (t - g0) / 95; x.fillStyle = '#fff'; x.fillRect(mx - 1.5, gy - 4, 3, gh + 4);
  x.beginPath(); x.arc(mx, gy + gh - gh * tot(t - g0) / M, 6, 0, 7); x.fill();
  P.zone.push({ id: 'inf-ora', a: gx, b: gy - 8, w: gw, h: gh + 12, cursore: true });  // trascinando sul grafico si cambia ora
  y += 184;
  y = testoA(P, 'Tocca un edificio o una colonnina: si solleva davanti a te. Ritocca per rimetterlo giù.', 30, y, 580, 15, '#e8edf2') + 10;
  const l = I.toccabili();
  ed.forEach((E, i) => {
    const o = E.o, id = 'inf-s' + l.indexOf(o), a = 24 + i * 200, v = E.e.serie[t], L = v < E.e.soglie[0] ? 0 : v < E.e.soglie[1] ? 1 : 2;
    vetroP(P, a, y, 188, 66, 24, LIVC[L], o.su);
    if (P.hover === id) { x.strokeStyle = 'rgba(94,231,255,.7)'; x.lineWidth = 2; rett(x, a + 1, y + 1, 186, 64, 23); x.stroke(); }
    icona(P, 'edificio', a + 32, y + 33, 20, { fondo: LIVC[L] });
    testo(P, E.e.nome.replace('Centro Culturale ', ''), a + 62, y + 22, 16, '#f2f5f8', 600);
    testo(P, `${v} persone`, a + 62, y + 46, 15, '#b9c3cd');
    P.zone.push({ id, a, b: y, w: 188, h: 66 });
  });
  y += 80;
  if (s.colonnine) {
    I.colonnine.forEach((C, i) => {             // schede come gli edifici: nome breve e stato a parole («Parzialmente occupata 1/2»)
      const o = C.o, id = 'inf-s' + l.indexOf(o), a = 24 + (i % 3) * 200, b = y + Math.floor(i / 3) * 70, p = I.statoParole(C);
      vetroP(P, a, b, 188, 60, 22, p.colore, o.su);
      if (P.hover === id) { x.strokeStyle = 'rgba(94,231,255,.7)'; x.lineWidth = 2; rett(x, a + 1, b + 1, 186, 58, 21); x.stroke(); }
      icona(P, 'fulmine', a + 30, b + 30, 18, { fondo: p.colore, alone: p.colore });
      testo(P, C.c.codice.slice(-3) + ' · ' + I.nomeBreve(C), a + 58, b + 20, 15, '#f2f5f8', 600);
      testo(P, `${p.parola} ${p.n}/${p.N}`, a + 58, b + 42, p.st === 1 ? 12.5 : 14, p.colore, 600);
      P.zone.push({ id, a, b, w: 188, h: 60 });
    });
    y += 140 - 64;
    y += 64;
    const su = l.find(o => o.su && o.nome.startsWith('col-'));
    if (su) y = testoA(P, I.statoColonnina(su), 30, y, 580, 15, '#e8edf2') + 4;
  }
  return testoA(P, 'Presenze misurate (Lab 1, ottobre 2026) · colonnine simulate', 30, y + 4, 580, 13, '#7d8995') + 14;
}

// ------------------------------------------------------------------ menu (accanto al plastico)
const MAT = { geomatica: '#14b8a6', modellazione: '#ec4899', informatica: '#8b5cf6', fisica: '#f97316' };
const oggMat = () => A.st.materia === 'modellazione' ? A.cas : A.st.materia === 'fisica' ? A.FIS?.oggetto.v : A.nuvF;
function creaMenu() { const P = creaPannello(640, 820, .30); P.mesh.visible = false; scene.add(P.mesh); P.vis = 0; P.mesh.geometry.translate(0, -P.h / 2, 0); return P; }
function disegnaMenu() {
  const P = menu, x = P.ctx; x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, P.pw, P.ph); P.zone = [];
  const m = A.st.materia;
  testo(P, 'COMALA', 28, 34, 22, '#e8edf2', 600);
  testo(P, st.ridotto ? '▸' : '▾', 112, 35, 18, '#9aa7b4');
  P.zone.push({ id: 'riduci', a: 10, b: 8, w: 118, h: 54 });
  testo(P, st.modo === 'vera' ? 'facciata area 2 · scala 1:1' : 'plastico 1:1000', 128, 35, 16, '#9aa7b4');
  // il menu si può lasciare fermo nello spazio (spillo) e spostare trascinando questa barra; di nuovo lo spillo lo riporta sulla mano
  icona(P, 'spillo', 540, 35, P.hover === 'fissa' ? 21 : 19, { fondo: st.menuFisso ? '#5ee7ff' : 'rgba(255,255,255,.16)', glifo: st.menuFisso ? '#071016' : '#fff' });
  P.zone.push({ id: 'fissa', a: 516, b: 11, w: 48, h: 48 });
  icona(P, 'regola', 592, 35, P.hover === 'pag-imp' ? 21 : 19, { fondo: st.pagina === 'imp' ? '#5ee7ff' : 'rgba(255,255,255,.16)', glifo: st.pagina === 'imp' ? '#071016' : '#fff' });
  P.zone.push({ id: 'pag-imp', a: 568, b: 11, w: 48, h: 48 });
  { const x = P.ctx; x.fillStyle = 'rgba(255,255,255,.28)'; rett(x, 290, 30, 64, 6, 3); x.fill(); }   // maniglia per trascinare
  icona(P, 'meno', 440, 35, P.hover === 'menu-' ? 21 : 19); P.zone.push({ id: 'menu-', a: 416, b: 11, w: 48, h: 48 });
  icona(P, 'piu', 490, 35, P.hover === 'menu+' ? 21 : 19); P.zone.push({ id: 'menu+', a: 466, b: 11, w: 48, h: 48 });
  if (st.ridotto) { fondoDietro(P, 70); P.tex.needsUpdate = true; return; }
  if (st.pagina === 'imp') { fondoDietro(P, disegnaOpzioni(P)); P.tex.needsUpdate = true; return; }
  ['geomatica', 'modellazione', 'informatica', 'fisica'].forEach((k, i) => bottone(P, 'mat-' + k, k[0].toUpperCase() + k.slice(1), 24 + i * 152, 72, 144, 50, { on: m === k, colore: MAT[k], piccolo: true }));
  let y = 146;
  if (m === 'modellazione') {
    const cas = A.cas, su = cas?.su && !cas.ricompatta;
    bottone(P, 'solleva', su ? 'Rimetti sul plastico' : 'Solleva la caserma', 24, y, 288, 50, { on: su });
    bottone(P, 'vera', st.modo === 'vera' ? 'Torna al plastico' : 'Facciata 1:1', 328, y, 288, 50, { on: st.modo === 'vera' });
    y += 66;
    if (su) y = rigaSollevato(P, y, 'la caserma');
    if (su) { cursore(P, 'esploso', 'Esploso  ·  oppure allontana le mani sulla caserma', +A.esploso.value, 40, y, 560); y += 74; }
    x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(28, y + 2, 584, 1.5);
    testo(P, 'KPI sulle masse', 28, y + 22, 18, '#9aa7b4');
    if (st.kpi && kpiDati) testo(P, kpiDati.nomi[st.kpi], 612, y + 22, 17, '#e8edf2', 600, 'right');
    y += 40;
    [['', 'Nessuno'], ['K01', 'K01'], ['K02', 'K02'], ['K03', 'K03'], ['K04', 'K04']].forEach(([k, t], i) =>
      bottone(P, 'kpi-' + (k || 'no'), t, 24 + i * 120, y, 110, 44, { on: (st.kpi || '') === k, piccolo: true }));
    y += 56;
    if (st.kpi && kpiDati) {                    // legenda delle classi: cinque tasselli con il nome dentro
      kpiDati.classi.forEach((c, i) => { x.fillStyle = '#' + c.rgb; rett(x, 24 + i * 120, y, 110, 26, 8); x.fill();
        testo(P, c.nome, 24 + i * 120 + 55, y + 14, 14, '#14181d', 600, 'center'); });
      y += 40;
    }
    y += 8;
  } else if (m === 'geomatica') {
    const n = A.nuvF, su = n?.su && !n.ricompatta;
    bottone(P, 'solleva', su ? 'Rimetti sul plastico' : 'Solleva caserma e nuvola', 24, y, 380, 50, { on: su });
    bottone(P, 'vis-aerea', 'Nuvola aerea', 420, y, 196, 50, { on: A.st.aerea });
    y += 70;
    if (su) y = rigaSollevato(P, y, 'la facciata');
    y = testoA(P, 'La nuvola della facciata dell’area 2 si vede sollevando la caserma: «Isola» per guardarla da sola.', 28, y, 580, 17) + 18;
  } else if (m === 'fisica') {
    y = disegnaFisica(P, y);
  } else if (A.INF?.stato.pronta) {
    y = disegnaInformatica(P, y);
  } else {
    y = testoA(P, 'Informatica: caricamento dei dati…', 28, y + 6, 580, 19) + 18;
  }
  if (st.senza && st.modo === 'plastico') {               // senza plastico stampato: si gira il plastico virtuale
    x.fillStyle = 'rgba(255,255,255,.08)'; x.fillRect(28, y + 2, 584, 1.5);
    testo(P, 'Gira il plastico', 28, y + 24, 18, '#9aa7b4'); y += 44;
    bottone(P, 'rot-s', '⟲  45°', 24, y, 188, 50); bottone(P, 'rot-0', 'Dritto', 226, y, 188, 50, { on: !st.rotP }); bottone(P, 'rot-d', '45°  ⟳', 428, y, 188, 50);
    y += 66;
  }
  fondoDietro(P, y);
  P.tex.needsUpdate = true;
}
function disegnaFisica(P, y) {                  // menu essenziale (17/12): oggi/domani, stagione, isola, entra nella parete
  const F = A.FIS;
  if (!F?.stato.pronta) return testoA(P, 'Fisica Tecnica: caricamento dei dati…', 28, y + 6, 580, 19) + 18;
  const s = F.stato, o = F.oggetto.v, su = o?.su && !o.ricompatta; s.ir = false;
  bottone(P, 'ft-oggi', 'Com’è oggi', 24, y, 288, 50, { on: !F.interventi() });
  bottone(P, 'ft-int', 'Come sarebbe domani', 328, y, 288, 50, { on: F.interventi() });
  y += 64;
  if (st.sez) {                                 // dentro la sezione della parete, a grandezza vera
    bottone(P, 'ft-muro', 'Muro pieno', 24, y, 288, 50, { on: !F.sez.finestra });
    bottone(P, 'ft-fin', 'Con finestra', 328, y, 288, 50, { on: F.sez.finestra });
    y += 64;
    bottone(P, 'ft-inv', 'Inverno', 24, y, 188, 50, { on: s.stagione === 'inverno' });
    bottone(P, 'ft-est', 'Estate', 226, y, 188, 50, { on: s.stagione === 'estate' });
    bottone(P, 'ft-esp', F.sezione.esploso ? 'Ricomponi' : 'Esplodi', 428, y, 188, 50, { on: F.sezione.esploso });
    y += 64;
    bottone(P, 'ft-str', 'Esci dalla sezione', 24, y, 288, 50);
    bottone(P, 'ft-strat', 'Stratigrafia', 328, y, 288, 50, { on: !!st.strat });
    y += 66;
    const t = F.testoSezione(), inv = s.stagione === 'inverno';   // 18/12: temperature interna ed esterna e salto ΔT
    testo(P, 'θi', 28, y + 16, 15, '#cfd6dd'); testo(P, t.ti, 50, y + 16, 22, inv ? '#fbbf77' : '#93c5fd', 700);
    testo(P, 'ΔT', 228, y + 16, 15, '#cfd6dd'); testo(P, t.dt, 254, y + 16, 22, '#ffffff', 700);
    testo(P, 'θe', 420, y + 16, 15, '#cfd6dd'); testo(P, t.te, 444, y + 16, 22, inv ? '#93c5fd' : '#fbbf77', 700);
    y += 38;
    testo(P, t.num, 28, y + 24, 34, '#fbbf77', 700); testo(P, t.formula, 250, y + 26, 16, '#cfd6dd'); y += 46;
    y = testoA(P, t.cosa, 28, y + 2, 584, 17, '#f2f5f8') + 2;
    y = testoA(P, t.conf, 28, y, 584, 16, '#9fd6ea') + 4;
    y = testoA(P, 'Punta uno strato o il vetro e premi: compaiono i suoi dati (s, λ, R, temperature).', 28, y, 584, 16, '#cfd6dd') + 4;
    return testoA(P, t.fonte, 28, y, 584, 13, '#8593a0') + 14;
  }
  bottone(P, 'ft-inv', 'Inverno', 24, y, 188, 50, { on: s.stagione === 'inverno' });
  bottone(P, 'ft-est', 'Estate', 226, y, 188, 50, { on: s.stagione === 'estate' });
  bottone(P, 'solleva', su ? 'Rimetti' : 'Solleva', 428, y, 188, 50, { on: su });
  y += 64;
  bottone(P, 'ft-str', 'Sezione termica', 24, y, 392, 50, { on: true });
  bottone(P, 'isola', st.isola ? 'Mostra tutto' : 'Isola', 428, y, 188, 50, { on: !!st.isola });
  y += 66;
  y = testoA(P, F.riassunto(), 28, y, 584, 15, '#f2f5f8') + 8;
  if (s.ultimo) y = testoA(P, s.ultimo, 28, y, 584, 15, '#cfd6dd') + 8;
  return testoA(P, 'Solo la facciata dell’area 2, ora più fredda (inverno) o più calda (estate) dell’anno tipo CTI. Domani: vetri basso-emissivi e cappotto 4 cm (intervento 3 della E02). Fonte: relazione E01–E03.', 28, y, 584, 13, '#8593a0') + 14;
}
// 18/12 (richiesta dell'utente): stratigrafia semplificata disegnata, in un pannello davanti agli occhi (scritte grandi)
let strP = null, strT = 0;
function mostraStratigrafia(on) {
  if (!strP) { strP = creaPannello(760, 600, 1.35); strP.mesh.visible = false; scene.add(strP.mesh); }
  st.strat = on; strP.mesh.visible = on; strP.posata = false; strT = 1;
}
function passoStratigrafia(dt) {
  if (!strP?.mesh.visible) return;
  if (!st.sez || A.st.materia !== 'fisica') { mostraStratigrafia(false); return; }
  segui(strP, 1.4, .05, dt);
  strT += dt; if (strT < 1 / 15) return;           // 15 disegni al secondo bastano
  const x = strP.ctx; x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, strP.pw, strP.ph);
  x.fillStyle = 'rgba(14,18,24,.94)'; rett(x, 0, 0, strP.pw, strP.ph, 34); x.fill();   // fondo quasi opaco: si legge meglio
  fondo(strP, 30, strP.ph - 1);
  const k = 1.35; x.save(); x.translate(26, 20); x.scale(k, k);                          // tutto più grande (scritte leggibili nel visore)
  A.FIS.disegnaStrati(x, (strP.pw - 80) / k, (strP.ph - 34) / k, strT, true, true, true); x.restore();
  strT = 0; strP.tex.needsUpdate = true;
}
// sezione della parete a grandezza vera (17/12): il plastico si ingrandisce verso la facciata dell'area 2, dissolvenza,
// e si è in piedi davanti al taglio della parete (fisica.js, sezione3D), con l'aula a sinistra e l'esterno a destra
let fisVisore = false;
const sezV = { g: null, tuffo: null };
function tuffo() {
  return new Promise(ok => {
    const F = A.FIS, m = A.mondo, cam = renderer.xr.getCamera();
    const P = F.oggetto.v.contenuto.localToWorld(F.zona.centro.clone()), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
    sezV.tuffo = { t: 0, ok, P, testa, pos: m.position.clone(), sc: m.scale.x, Pp: m.parent.worldToLocal(P.clone()) };
  });
}
function passoTuffo(dt) {
  const u = sezV.tuffo; if (!u) return;
  u.t = Math.min(1, u.t + dt / .9); const e = u.t * u.t, m = A.mondo, f = 1 + 7 * e;
  const P2 = m.parent.worldToLocal(u.P.clone().lerp(u.testa, .5 * e));
  m.position.copy(u.pos).sub(u.Pp).multiplyScalar(f).add(P2); m.scale.setScalar(u.sc * f);
  if (u.t >= 1) { sezV.tuffo = null; u.ok(u); }
}
async function entraSezione(on) {
  const F = A.FIS; if (!F?.stato.pronta || on === !!st.sez) return;
  let u = null;
  if (on) { isola(false); if (st.modo === 'vera') await vaiVera(false); u = await tuffo(); }
  await dissolvenza(async () => {
    if (on) {
      A.mondo.position.copy(u.pos); A.mondo.scale.setScalar(u.sc); A.mondo.visible = false;
      sezV.g ??= new T.Group(); scene.add(sezV.g); sezV.g.add(F.sezione3D({ palco: true })); F.sez.scala = 1;
      const cam = renderer.xr.getCamera(), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
      const fw = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); fw.y = 0; fw.normalize();
      const th = Math.atan2(-fw.x, -fw.z), V = new T.Vector3(-.3, 0, 2.7).applyAxisAngle(new T.Vector3(0, 1, 0), th);
      sezV.g.rotation.set(0, th, 0); sezV.g.position.set(testa.x - V.x, 0, testa.z - V.z);
      st.sez = true;
    } else {
      sezV.g.remove(F.sezione3D()); scene.remove(sezV.g); A.mondo.visible = true; st.sez = false;
    }
    menu.posato = false;
  }, .35);
  disegnaMenu();
}
function rigaSollevato(P, y, cosa) {             // come sul telefono: isola l'oggetto, giralo (anche col gesto)
  bottone(P, 'isola', st.isola ? 'Mostra il plastico' : 'Isola ' + cosa, 24, y, 288, 50, { on: !!st.isola });
  bottone(P, 'gira-s', '⟲', 328, y, 140, 50); bottone(P, 'gira-d', '⟳', 476, y, 140, 50);
  y += 58;
  return testoA(P, 'Pizzicala: mano a destra o sinistra la gira, mano su o giù la alza. Puoi anche camminarci intorno.', 28, y + 4, 580, 15, '#8593a0') + 14;
}
function disegnaOpzioni(P) {
  let y = 80;
  testo(P, 'Sole su Torino (ombre)', 28, y, 18, '#9aa7b4'); y += 24;
  [['Inverno', 0], ['Primavera', 1], ['Estate', 2]].forEach(([t, k], i) => bottone(P, 'sta-' + k, t, 24 + i * 200, y, 188, 44, { on: st.stagione === k, piccolo: true }));
  y += 62;
  cursore(P, 'ora', `Ora solare  ${Math.floor(st.ora)}:${String(Math.round((st.ora % 1) * 60)).padStart(2, '0')}`, (st.ora - 7) / 12, 40, y, 560);
  y += 80;
  bottone(P, 'ombre', st.ombre ? 'Ombre accese' : 'Ombre spente', 24, y, 288, 46, { on: st.ombre, piccolo: true });
  if (!st.senza) bottone(P, 'virtuale', 'Plastico virtuale', 328, y, 288, 46, { on: st.virtuale, piccolo: true });
  y += 62;
  bottone(P, 'riallinea', st.senza ? 'Sposta il plastico virtuale' : 'Allinea di nuovo al plastico', 24, y, 400, 46, { piccolo: true });
  bottone(P, 'esci', 'Esci', 440, y, 176, 46, { piccolo: true });
  y += 62;
  bottone(P, 'tutorial', 'Rivedi il tutorial', 24, y, 288, 46, { piccolo: true });
  y += 62;
  return testoA(P, st.senza ? 'Senza plastico stampato: «Sposta» per rimetterlo in un altro punto, oppure per tornare al plastico vero.' : 'Il modello resta agganciato al plastico anche alle prossime aperture: «Allinea di nuovo» solo se il plastico è stato spostato.', 28, y, 580, 15, '#8593a0') + 16;
}
function trascinaCursore(presa, uv) {
  const z = presa.zona, px = uv.x * menu.pw, v = THREEclamp((px - z.a) / z.w, 0, 1);
  if (z.id === 'esploso') A.esploso.value = v;
  if (z.id === 'ora') { st.ora = 7 + Math.round(v * 12 * 4) / 4; aggiornaSole(); }
  if (z.id === 'ft-ora' && A.FIS) { A.FIS.stato.ora = Math.min(23.75, Math.round(v * 24 * 4) / 4); A.FIS.cambia(); }
  const I = A.INF;
  if (I && z.id === 'inf-ora') {                                       // trascinando sul grafico della giornata
    const g = Math.floor(Math.floor(I.stato.t) / 96);
    I.vai(g * 96 + Math.round(v * 95)); I.aggiorna(0, true); aggiornaSole();
  }
  disegnaMenu();
}
function premiPannello(mesh, uv, g, poke = false) {
  if (mesh === guida.mesh) { const id = pulsanteA(guida, uv); if (id) azioneGuida(id); return; }
  if (mesh === tutP.mesh) { const id = pulsanteA(tutP, uv); if (id) azioneGuida(id); return; }
  if (mesh === scheda.mesh) { scheda.mesh.visible = false; return; }
  const z = zonaA(menu, uv); if (!z) return;
  vibra();
  if (z.cursore) { g.presa = { tipo: 'cursore', zona: z }; trascinaCursore(g.presa, uv); return; }
  const id = z.id;
  if (id === 'pag-imp') st.pagina = st.pagina === 'imp' ? 'materia' : 'imp';
  else if (id.startsWith('mat-')) { const nm = id.slice(4); if (st.modo === 'vera' && id !== 'mat-modellazione') vaiVera(false); isola(false);
    if (nm !== A.st.materia) mostraMateria(nm); A.impostaMateria(nm); colora(); }
  else if (id.startsWith('ft-') && A.FIS) {
    const F = A.FIS, s = F.stato, k = id.slice(3);
    if (k === 'inv' || k === 'est') F.vaiStagione(k === 'inv' ? 'inverno' : 'estate');
    else if (k[0] === 'v' && /^v\d$/.test(k)) { s.vetri = +k[1]; F.cambia(); }
    else if (k === 'pers') { s.persiane = !s.persiane; F.cambia(); }
    else if (k === 'capp') { s.cappotto = !s.cappotto; F.cambia(); }
    else if (k === 'ir') { s.ir = !s.ir; F.cambia(); }
    else if (k === 'oggi' || k === 'int') { const n = k === 'int' && !F.interventi(); F.interventi(k === 'int'); if (n && st.sez && F.sezione.esploso) F.presenta('nuovi', .8); }
    else if (k === 'str') entraSezione(!st.sez);
    else if (k === 'strat') mostraStratigrafia(!st.strat);
    else if (k === 'muro' || k === 'fin') { const n = k === 'fin' && !F.sez.finestra; F.sez.finestra = k === 'fin'; if (n && F.sezione.esploso) F.presenta('finestra', .2); }
    else if (k === 'esp') { F.sezione.esploso = !F.sezione.esploso; if (F.sezione.esploso && st.sez) F.presenta('tutto', .9); }
    else if (k === 'flu') { s.flussi = !s.flussi; F.cambia(); }
    else if (k === 'play') F.suona();
    else if (k === 'gm' || k === 'gp') { s.giorno = (s.giorno + (k === 'gp' ? 1 : 364)) % 365; F.cambia(); }
    s.ultimo = '';
  }
  else if (id === 'solleva') { const o = oggMat(); if (o) { if (st.modo === 'vera') vaiVera(false); if (o.su) { isola(false); A.abbassa(o); } else sollevaOcchi(o); } }
  else if (id === 'isola') isola(!st.isola);
  else if (id === 'gira-s' || id === 'gira-d') { const o = oggMat(); if (o) o.rot += (id === 'gira-d' ? -1 : 1) * Math.PI / 4; }
  else if (id === 'vera') vaiVera(st.modo !== 'vera');
  else if (id.startsWith('kpi-')) { st.kpi = id === 'kpi-no' ? null : id.slice(4); mostraKpi(); }
  else if (id.startsWith('vis-')) { const k = id.slice(4); A.st[k] = !A.st[k]; visibilita(k); }
  else if (id.startsWith('sta-')) { st.stagione = +id.slice(4); aggiornaSole(); }
  else if (id === 'ombre') { st.ombre = !st.ombre; aggiornaSole(); catcher.visible = st.ombre && st.modo === 'plastico' && !st.virtuale; }
  else if (id === 'virtuale') { st.virtuale = !st.virtuale; mostraPlasticoVirtuale(st.virtuale); }
  else if (id === 'riallinea') { if (st.modo === 'vera') vaiVera(false); st.pagina = 'materia'; scrivi('comala-ancora', ''); st.senza ? iniziaPosa() : iniziaAllineamento(); }
  else if (id === 'esci') { sessione?.end(); }
  else if (id === 'tutorial') { st.pagina = 'materia'; avviaTutorial(); }
  else if (id === 'fissa') st.menuFisso = !st.menuFisso;
  else if (id === 'riduci') st.ridotto = !st.ridotto;
  else if (id === 'menu-' || id === 'menu+') { st.scalaMenu = THREEclamp(Math.round((st.scalaMenu + (id === 'menu+' ? .2 : -.2)) * 10) / 10, .6, 2); scrivi('comala-menu', String(st.scalaMenu)); }
  else if (id === 'rot-s' || id === 'rot-d') { st.rotP += (id === 'rot-d' ? -1 : 1) * Math.PI / 4; applicaRotazione(); }
  else if (id === 'rot-0') { st.rotP = 0; applicaRotazione(); }
  else if (id.startsWith('inf-')) {
    const I = A.INF, k = id.slice(4);
    if (k === 'play') I.suona();
    else if (k === 'gm' || k === 'gp') { I.vai(I.stato.t + (k === 'gp' ? 96 : -96)); I.aggiorna(0, true); aggiornaSole(); }
    else if (k[0] === 's' && /^s\d+$/.test(k)) { const o = I.toccabili()[+k.slice(1)]; if (o) vediDaVicino(o); }
    else { I.stato[k] = !I.stato[k]; I.aggiorna(0, true); }
  }
  disegnaMenu();
}
function visibilita(k) {
  const o = k === 'aerea' ? A.parti.geomatica.getObjectByName('aerea') : k === 'strade' ? A.mondo.getObjectByName('strade') : A.parti.modellazione.getObjectByName(k);
  if (o) o.visible = A.st[k];
}
const altezzaMenu = () => (menu.hUsata || menu.ph) / menu.ph * menu.h;
// il menu sta sempre di lato al plastico, alla destra di chi guarda, e gli gira intorno quando ci cammini attorno;
// trascinato dalla barra in alto resta dove lo lasci (lo spillo lo rimette accanto al plastico)
function passoMenu(dt) {
  if (st.fase !== 'pronto') { menu.mesh.visible = false; return; }
  menu.mesh.visible = true; menu.mesh.material.opacity = 1; menu.mesh.scale.setScalar(st.scalaMenu);
  if (st.menuFisso || ingressi.some(g => g.presa?.tipo === 'sposta')) return;
  const cam = renderer.xr.getCamera(), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
  if (testa.lengthSq() < 1e-6) return;
  let voluto;
  if (st.modo === 'vera' || st.sez) {               // vista 1:1 e sezione: in basso a destra, senza coprire la vista
    const f = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); f.y = 0; f.normalize();
    voluto = testa.clone().addScaledVector(f, .55).addScaledVector(new T.Vector3(-f.z, 0, f.x), .32); voluto.y = testa.y - .12;
  } else {
    const c = centroPlastico(), u = testa.clone().sub(c); u.y = 0;
    if (u.lengthSq() < 1e-4) u.set(0, 0, 1); u.normalize();
    const r = new T.Vector3(u.z, 0, -u.x);           // destra di chi guarda il plastico
    const R = Math.max(A.S.W, A.S.H) / 2000;
    voluto = c.clone().addScaledVector(r, R + .04 + menu.w * st.scalaMenu / 2).addScaledVector(u, .1); voluto.y = Math.max(c.y + .36, testa.y - .45);   // plastico sul pavimento: menu comunque a portata di mano
  }
  if (!menu.posato || menu.mesh.position.distanceTo(voluto) > 2) { menu.mesh.position.copy(voluto); menu.posato = true; }
  else menu.mesh.position.lerp(voluto, 1 - Math.exp(-dt * 2.5));
  menu.mesh.lookAt(testa);
}

// ------------------------------------------------------------------ guida (allineamento) e avvisi
function davanti(P, dist, giu) {
  const cam = renderer.xr.getCamera(), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
  const f = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); f.y = 0; f.normalize();
  P.mesh.position.copy(testa).addScaledVector(f, dist); P.mesh.position.y -= giu; P.mesh.lookAt(testa);
}
// il pannello resta dov'è finché è nel campo visivo; se la testa gira molto lo riporta piano davanti
function segui(P, dist, giu, dt) {
  const cam = renderer.xr.getCamera(), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
  if (testa.lengthSq() < 1e-6) return;                               // prima posa della testa non ancora arrivata
  const f = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); f.y = 0; f.normalize();
  const voluto = testa.clone().addScaledVector(f, dist); voluto.y -= giu;
  const v = P.mesh.position.clone().sub(testa); v.y = 0;
  if (!P.posata || v.normalize().dot(f) < Math.cos(40 * Math.PI / 180) || P.mesh.position.distanceTo(voluto) > .6) { P.insegue = true; }
  if (P.insegue) {
    if (!P.posata) P.mesh.position.copy(voluto); else P.mesh.position.lerp(voluto, 1 - Math.exp(-dt * 4));
    if (P.mesh.position.distanceTo(voluto) < .02) P.insegue = false;
    P.posata = true;
  }
  P.mesh.lookAt(testa);
}
function mostraGuida(tipo, nota = '') {
  tut.on = false; tutP.mesh.visible = false;       // l'aggancio ha la precedenza sul tutorial
  const P = guida; fondo(P, 34); guida.tipo = tipo;
  const titolo = { angolo1: 'Aggancia il modello al plastico · 1 di 2', angolo2: 'Aggancia il modello al plastico · 2 di 2', controllo: 'Il modello coincide con il plastico?',
    ripresa: st.senza ? 'Plastico virtuale già posato' : 'Modello già agganciato', posa: 'Plastico virtuale', controlloV: 'Il plastico virtuale va bene qui?' }[tipo];
  testo(P, titolo, 36, 48, 30, '#e8edf2', 600);
  const corpo = {
    angolo1: 'Con la punta dell’indice destro tocca l’angolo del plastico vicino al marker 1 (in basso a sinistra, pezzo A1) e tieni fermo il dito finché il cerchio si chiude. Con il controller: appoggia la punta sull’angolo e premi il grilletto.',
    angolo2: 'Ora tocca allo stesso modo l’angolo vicino al marker 2 (in basso a destra, pezzo B1).',
    controllo: 'Il plastico virtuale bianco deve coprire quello stampato. Se è spostato, rifai l’aggancio toccando gli angoli con più precisione.',
    ripresa: st.senza ? 'Ho ritrovato il punto in cui avevi messo il plastico virtuale.' : 'Ho ritrovato la posizione salvata nel visore. Se il plastico non è stato spostato, puoi iniziare.',
    posa: 'Indica con la mano (o con il controller) il punto del tavolo o del pavimento dove vuoi il plastico: compare il suo contorno appoggiato lì. Pizzica (o premi il grilletto) per fissarlo. Poi ci puoi camminare intorno.',
    controlloV: 'Il plastico virtuale (54,5 × 66,2 cm) è fissato nella stanza: puoi girarci intorno. Se non ti piace la posizione, rimettilo.' }[tipo];
  let y = testoA(P, corpo, 36, 92, 828, 24);
  if (nota) y = testoA(P, nota, 36, y + 6, 828, 22, '#fbbf24');
  if (tipo === 'controllo' || tipo === 'ripresa' || tipo === 'controlloV') { bottone(P, 'ok', 'Va bene, inizia', 36, 300, 400, 58, { on: true }); bottone(P, 'rifai', st.senza ? 'Rimettilo' : 'Rifai l’aggancio', 456, 300, 400, 58); }
  else if (tipo === 'posa') { bottone(P, 'davanti', 'Mettilo sul pavimento', 36, 300, 400, 58, { on: true }); bottone(P, 'stampato', 'Ho il plastico stampato', 456, 300, 400, 58); }
  else { if (tipo === 'angolo1') bottone(P, 'senza', 'Non ho il plastico: usa quello virtuale', 36, 300, 520, 54, { piccolo: true });
    bottone(P, 'rifai', 'Ricomincia', 656, 300, 200, 54, { piccolo: true }); }
  P.tex.needsUpdate = true; P.mesh.visible = true; guida.posata = false;
}
function azioneGuida(id) {
  vibra();
  if (id === 'tut-salta') { chiudiTutorial(); return; }
  if (id === 'tut-avanti') { if (tut.i >= TUT.length - 1) chiudiTutorial(); else { tut.i++; tut.t = 0; } return; }
  if (id === 'ok') { if (guida.tipo === 'ripresa') { A.mondo.visible = true; } conferma(); }
  if (id === 'rifai') { scrivi('comala-ancora', ''); st.senza ? iniziaPosa() : iniziaAllineamento(); }
  if (id === 'senza') iniziaPosa();
  if (id === 'stampato') iniziaAllineamento();
  if (id === 'davanti') davantiAMe();
}
// ------------------------------------------------------------------ tutorial (17/12, rivisto la sera): 4 schede animate, ~34 s
// Grande, al centro della vista, alla prima apertura; generico (materie, pizzico, girare e sollevare, guardare da
// vicino). Si rivede dalle impostazioni («Rivedi il tutorial»).
const TUT = [
  ['Benvenuto in COMALA', 'Questo è il plastico dell’area COMALA. È diviso in quattro materie: ognuna approfondisce le esercitazioni fatte durante l’anno.'],
  ['Indica e pizzica', 'Punta la mano (o il controller) su un pulsante e unisci pollice e indice per premerlo. Così scegli la materia e usi i comandi del menu.'],
  ['Gira e solleva', 'Cammina intorno al plastico. Pizzica un edificio: sale da solo all’altezza degli occhi. Tenendolo pizzicato, mano a destra o a sinistra lo gira, su o giù lo alza.'],
  ['Guarda da vicino', 'Ogni materia ha i suoi comandi: isola un oggetto, portalo all’altezza degli occhi o entra a grandezza vera. Buona visita!']];
const DUR_T = 8.5;
const tut = { on: false, i: 0, t: 0, r: 0 };
function avviaTutorial(ritardo = 0) {             // il ritardo lascia finire la scheda animata della materia
  tut.on = true; tut.i = 0; tut.t = -ritardo; tutP.posata = false; guida.mesh.visible = false;
  if (!ritardo) { tutP.mesh.visible = true; disegnaTutorial(); }
}
function chiudiTutorial() { tut.on = false; tutP.mesh.visible = false; scrivi('comala-tutorial', '1'); avviso('Il menu è accanto al plastico: indica e pizzica'); }
function passoTutorial(dt) {
  if (!tut.on) return;
  if (st.fase !== 'pronto') { tut.on = false; tutP.mesh.visible = false; return; }
  if (tut.t < 0) { tut.t += dt; if (tut.t >= 0) { tut.t = 0; tutP.posata = false; tutP.mesh.visible = true; disegnaTutorial(); } return; }
  tut.t += dt; tut.r += dt;
  if (tut.t > DUR_T) { if (tut.i < TUT.length - 1) { tut.i++; tut.t = 0; } else tut.t = DUR_T; }
  if (tut.r > 1 / 30) { tut.r = 0; disegnaTutorial(); }
}
function disegnaTutorial() {
  const P = tutP, x = P.ctx; fondo(P, 44);
  const [tit, corpo] = TUT[tut.i], k = Math.min(1, tut.t / .7), ap = 1 - Math.pow(1 - k, 3);
  // disegno animato a sinistra (figure da ~240 px ingrandite 1,9 volte)
  x.save(); x.beginPath(); rett(x, 36, 36, 500, 548, 34); x.clip();
  x.fillStyle = 'rgba(255,255,255,.06)'; x.fillRect(36, 36, 500, 548);
  x.globalAlpha = ap; x.translate(286, 316); x.scale(1.9, 1.9); disegnoTut(x, tut.i === 3 ? 4 : tut.i, tut.t); x.restore();
  // testo a destra (entra scorrendo)
  x.save(); x.globalAlpha = ap; x.translate((1 - ap) * 30, 0);
  testo(P, `${tut.i + 1} di ${TUT.length}`, 576, 84, 24, '#5ee7ff', 600);
  testo(P, tit, 576, 140, 44, '#e8edf2', 600);
  testoA(P, corpo, 576, 186, 488, 29);
  x.restore();
  // avanzamento: un trattino per scheda, quello attuale si riempie
  TUT.forEach((_, j) => { const a0 = 576 + j * 124, w = 112; x.fillStyle = 'rgba(255,255,255,.18)'; rett(x, a0, 470, w, 8, 4); x.fill();
    const f = j < tut.i ? 1 : j > tut.i ? 0 : Math.min(1, tut.t / DUR_T); if (f > 0) { x.fillStyle = '#5ee7ff'; rett(x, a0, 470, Math.max(8, w * f), 8, 4); x.fill(); } });
  bottone(P, 'tut-salta', 'Salta', 576, 506, 200, 70);
  bottone(P, 'tut-avanti', tut.i === TUT.length - 1 ? 'Inizia' : 'Avanti', 792, 506, 272, 70, { on: true });
  P.tex.needsUpdate = true;
}
function disegnoTut(x, i, t) {                     // figure semplici, centrate in (0, 0), circa 240 px
  const cy = '#5ee7ff', bi = '#e8edf2', ondeggia = (p, a = 1) => Math.sin(t * Math.PI * 2 / p) * a;
  const lastra = (y, w = 200, h = 64, col = 'rgba(255,255,255,.14)') => { x.fillStyle = col; x.beginPath(); x.moveTo(0, y - h / 2); x.lineTo(w / 2, y); x.lineTo(0, y + h / 2); x.lineTo(-w / 2, y); x.closePath(); x.fill(); };
  const blocco = (cx, cy0, s, ang, col) => {         // prisma isometrico che può girare
    const c = Math.cos(ang), sn = Math.sin(ang), pts = [[-1, -.6], [1, -.6], [1, .6], [-1, .6]].map(([a, b]) => [cx + (a * c - b * sn) * s, cy0 + (a * sn + b * c) * s * .5]);
    const h = s * .9;
    x.fillStyle = col; x.strokeStyle = 'rgba(0,0,0,.25)'; x.lineWidth = 1.5;
    for (let j = 0; j < 4; j++) { const p = pts[j], q = pts[(j + 1) % 4]; x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.lineTo(q[0], q[1] - h); x.lineTo(p[0], p[1] - h); x.closePath(); x.globalAlpha *= .85; x.fill(); x.globalAlpha /= .85; x.stroke(); }
    x.beginPath(); pts.forEach((p, j) => j ? x.lineTo(p[0], p[1] - h) : x.moveTo(p[0], p[1] - h)); x.closePath(); x.fillStyle = '#d97757'; x.fill(); x.stroke();
  };
  if (i === 0) {                                     // plastico e le quattro materie che compaiono una dopo l'altra
    lastra(70, 230, 84); blocco(0, 66, 30, .5, 'rgba(232,237,242,.9)');
    [['geomatica', 'Geomatica'], ['modellazione', 'Modellazione'], ['informatica', 'Informatica'], ['fisica', 'Fisica Tecnica']].forEach(([m, nome], j) => {
      const k = THREEclamp((t - .4 - j * .9) / .5, 0, 1); if (!k) return;
      const px = j % 2 ? 66 : -66, py = (j < 2 ? -122 : -50) + (1 - k) * 14; x.globalAlpha = k;
      x.fillStyle = MAT[m]; rett(x, px - 62, py - 18, 124, 36, 18); x.fill();
      x.fillStyle = '#fff'; x.font = '600 15px "IBM Plex Sans", system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(nome, px, py + 1);
      x.fillStyle = 'rgba(232,237,242,.85)'; x.font = '400 11px "IBM Plex Sans", system-ui'; x.fillText(['nuvole di punti', 'caserma e KPI', 'persone e colonnine', 'calore della facciata'][j], px, py + 28); x.globalAlpha = 1;
    });
  } else if (i === 1) {                              // raggio dalla mano a un pulsante, pizzico ogni 1,6 s
    const f = (t % 1.6) / 1.6, chiusa = f > .45 && f < .7;
    x.fillStyle = chiusa ? cy : 'rgba(255,255,255,.14)'; rett(x, 10, -96, 120, 44, 22); x.fill();
    x.fillStyle = chiusa ? '#071016' : bi; x.font = '600 17px "IBM Plex Sans", system-ui'; x.textAlign = 'center'; x.fillText('Premi', 70, -68);
    x.strokeStyle = 'rgba(94,231,255,.7)'; x.lineWidth = 3; x.setLineDash([6, 6]); x.beginPath(); x.moveTo(-70, 60); x.lineTo(60, -74); x.stroke(); x.setLineDash([]);
    const d = chiusa ? 4 : 26;                       // pollice e indice
    x.fillStyle = '#f1c7a5'; x.beginPath(); x.arc(-70, 70, 34, 0, Math.PI * 2); x.fill();
    x.fillStyle = bi; x.beginPath(); x.arc(-70 + d * .7, 40 - d * .3, 11, 0, Math.PI * 2); x.fill(); x.beginPath(); x.arc(-70 - d * .2, 40 + d * .6, 11, 0, Math.PI * 2); x.fill();
    if (chiusa) { x.strokeStyle = cy; x.lineWidth = 3; x.beginPath(); x.arc(-70, 42, 22 + (f - .45) * 60, 0, Math.PI * 2); x.stroke(); }
  } else if (i === 2) {                              // la caserma si alza dal plastico e gira
    lastra(70, 230, 80);
    const su = Math.min(1, t / 1.2), e = 1 - Math.pow(1 - su, 3);
    x.fillStyle = 'rgba(0,0,0,.25)'; x.beginPath(); x.ellipse(0, 70, 60 - e * 15, 18 - e * 4, 0, 0, Math.PI * 2); x.fill();
    blocco(0, 50 - e * 80, 56, t > 1.2 ? (t - 1.2) * 1.1 : 0, 'rgba(232,237,242,.95)');
    if (t > 1.2) { x.strokeStyle = cy; x.lineWidth = 3; x.beginPath(); x.ellipse(0, 60, 96, 24, 0, .2, Math.PI - .2); x.stroke();
      const a = Math.PI - .2; x.beginPath(); x.moveTo(96 * Math.cos(a) , 60 + 24 * Math.sin(a)); x.lineTo(96 * Math.cos(a) + 12, 60 + 24 * Math.sin(a) + 6); x.stroke(); }
  } else if (i === 3) {                              // sfera al centro pizzicata e alzata fino agli occhi
    const f = (t % 2.6) / 2.6, e = f < .7 ? (1 - Math.cos(f / .7 * Math.PI)) / 2 : 1, y0 = 40 - e * 120, ox = -55;
    x.strokeStyle = 'rgba(255,255,255,.4)'; x.setLineDash([5, 6]); x.lineWidth = 2; x.beginPath(); x.moveTo(-130, -80); x.lineTo(130, -80); x.stroke(); x.setLineDash([]);
    x.fillStyle = bi; x.font = '500 15px "IBM Plex Sans", system-ui'; x.textAlign = 'right'; x.textBaseline = 'alphabetic'; x.fillText('altezza degli occhi', 128, -90);
    lastra(100, 200, 60);
    x.strokeStyle = 'rgba(94,231,255,.6)'; x.lineWidth = 2; x.beginPath(); x.moveTo(ox, 100); x.lineTo(ox, y0 + 30); x.stroke();
    blocco(ox, y0 + 30, 40, .5, 'rgba(232,237,242,.95)');
    x.fillStyle = cy; x.beginPath(); x.arc(ox, y0, 13 + ondeggia(1.2, 1.5), 0, Math.PI * 2); x.fill();
    x.fillStyle = '#f1c7a5'; x.beginPath(); x.arc(ox + 38, y0 + 4, 18, 0, Math.PI * 2); x.fill();
  } else {                                           // dal plastico alla facciata a grandezza vera
    const f = Math.min(1, t / 2.2), e = (1 - Math.cos(f * Math.PI)) / 2, s = .35 + e * .9;
    x.save(); x.scale(s, s);
    x.fillStyle = '#b07a45'; x.fillRect(-130, -70, 260, 110); x.fillStyle = '#9b4a2e'; x.fillRect(-140, -84, 280, 16);
    x.fillStyle = '#e8e1d2'; for (let j = 0; j < 5; j++) { x.fillRect(-112 + j * 50, -50, 24, 32); x.fillRect(-112 + j * 50, 0, 24, 30); }
    x.restore();
    x.globalAlpha *= e; x.fillStyle = '#8e5a2e'; x.fillRect(-90, 96, 60, 8); x.fillRect(30, 96, 60, 8);
    x.fillStyle = bi; x.beginPath(); x.arc(0, 78, 9, 0, Math.PI * 2); x.fill(); x.fillRect(-7, 88, 14, 26); x.globalAlpha = 1;
  }
}

let tAvviso = 0;
function avviso(t) {
  const P = avvisoP; fondo(P, 60); testo(P, t, P.pw / 2, P.ph / 2, 26, '#e8edf2', 500, 'center');
  P.tex.needsUpdate = true; P.mesh.visible = true; tAvviso = 3.2; davanti(P, .7, .28);
}

// ------------------------------------------------------------------ isola: resta solo l'oggetto sollevato, più grande
function isola(on) {
  if (!on) {
    if (!st.isola) return;
    const z = st.isola; z.nascosti.forEach(o => { o.visible = true; }); z.o.scala = z.scala; z.o.alza = z.alza; st.isola = null; ombraSubito = true;
    if (z.fisica) { A.FIS?.isolaVisore(false); z.o.rot = z.rot; }
    return;
  }
  const o = oggMat(); if (!o || !o.su || st.isola) return;
  const z = st.isola = { o, nascosti: [], scala: o.scala, alza: o.alza };
  for (let x = o.radice; x && x.parent; x = x.parent) {
    for (const f of x.parent.children) if (f !== x && f.visible && !f.isLight && f !== A.sole.target) { f.visible = false; z.nascosti.push(f); }
    if (x.parent === A.mondo) break;
  }
  if (A.st.materia === 'fisica' && A.FIS?.isolaVisore) {   // Fisica: solo il tratto dell'area 2 (41,9 m), largo circa 90 cm
    renderer.localClippingEnabled = true; A.FIS.isolaVisore(true); z.fisica = true; o.scala = o.scala * 12;
    // la facciata esterna (con le dispersioni) si gira verso chi guarda
    const cam = renderer.xr.getCamera(), C = new T.Vector3().setFromMatrixPosition(cam.matrixWorld), Pv = o.pivot.getWorldPosition(new T.Vector3());
    const nW = A.FIS.zona.n3.clone().applyQuaternion(A.mondo.getWorldQuaternion(new T.Quaternion()));
    z.rot = o.rot; o.rot = Math.atan2(-(C.z - Pv.z), C.x - Pv.x) - Math.atan2(-nW.z, nW.x); o.vel = 0;
  } else { o.scala = o.scala * 1.8; o.alza = o.alza * .6; }
  ombraSubito = true;
}

// ------------------------------------------------------------------ scheda animata al cambio di materia (come su telefono e iPad)
// compare sopra il plastico: l'icona si disegna come nella pagina del telefono (stesse figure e tempi), poi si allarga e svanisce
let cartaM = null, tCarta = -1, tRidisegno = 0;
const DUR_C = 1.7, VIA_C = 1.15;
const ICO_M = {
  geomatica: { scan: ['M20 92 Q60 20 100 92', 'M34 92 Q60 42 86 92', 'M48 92 Q60 62 72 92'], drone: 'M48 26h24M60 26v8M44 22h8M68 22h8' },
  modellazione: { blocchi: ['M30 86 L60 100 L90 86 L90 70 L60 84 L30 70Z', 'M30 66 L60 80 L90 66 L90 50 L60 64 L30 50Z', 'M38 46 L60 56 L82 46 L60 34Z'],
    filo: 'M30 70 L30 50 L60 36 L90 50 L90 70 M60 64 L60 84 M38 46 L60 24 L82 46' },
  informatica: { rete: 'M60 60 L24 34 M60 60 L96 30 M60 60 L22 88 M60 60 L98 90 M60 60 L60 16 M24 34 L60 16 L96 30 M22 88 L98 90',
    nodi: [[60, 60, 8], [24, 34, 5], [96, 30, 5], [22, 88, 5], [98, 90, 5], [60, 16, 5]],
    impulsi: [[24, 34, 60, 60, 0], [98, 90, 60, 60, .3], [60, 60, 96, 30, .15], [60, 60, 22, 88, .45]] }
};
const _pm = {};
const path2 = d => _pm[d] ||= new Path2D(d);
const easeOut = t => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const easeBack = t => { t = Math.min(1, Math.max(0, t)); const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
function tracciaPath(x, d, lun, k) { x.setLineDash([lun, lun]); x.lineDashOffset = lun * (1 - easeOut(k)); x.stroke(path2(d)); x.setLineDash([]); }
function disegnaIcona(x, m, t, col) {               // coordinate 0-120 come gli SVG del telefono
  const I = ICO_M[m]; x.lineCap = x.lineJoin = 'round'; x.strokeStyle = '#fff'; x.lineWidth = 2.4;
  if (m === 'geomatica') {
    x.strokeStyle = col; I.scan.forEach((d, i) => tracciaPath(x, d, 160, (t - i * .12) / 1));
    for (let i = 0; i < 26; i++) { const k = easeOut((t - i * .035) / .4); if (k <= 0) continue;
      x.globalAlpha = k; x.fillStyle = '#fff'; x.beginPath(); x.arc(18 + (i * 37) % 86, 70 + (i * 53) % 26, 2.2 * k, 0, 7); x.fill(); }
    x.globalAlpha = 1; x.strokeStyle = '#fff'; x.lineWidth = 3;
    x.save(); x.translate(8 * Math.sin(t / 1.4 * Math.PI - Math.PI / 2), 0); x.stroke(path2(I.drone)); x.restore();
  } else if (m === 'modellazione') {
    I.blocchi.forEach((d, i) => { const k = (t - i * .18) / .5; if (k <= 0) return;
      x.save(); x.globalAlpha = Math.min(1, k * 2); x.translate(0, -30 * (1 - easeBack(k)));
      x.fillStyle = col + '8c'; x.fill(path2(d)); x.strokeStyle = '#fff'; x.stroke(path2(d)); x.restore(); });
    x.strokeStyle = col; x.lineWidth = 1.6; tracciaPath(x, I.filo, 260, (t - .55) / .9);
  } else if (m === 'fisica') {               // termometro che sale e onde di calore
    x.lineWidth = 3.5; x.strokeStyle = '#fff'; rett(x, 52, 14, 16, 62, 8); x.stroke(); x.beginPath(); x.arc(60, 86, 16, 0, 7); x.stroke();
    const k = easeOut((t - .1) / 1.2); x.fillStyle = col; x.beginPath(); x.arc(60, 86, 11, 0, 7); x.fill(); if (k > 0) { rett(x, 57, 84 - 52 * k, 6, 52 * k, 3); x.fill(); }
    x.strokeStyle = '#fdba74';
    [[24, 98], [96, 98], [36, 104], [84, 104]].forEach(([cx, y0], i) => { if (t < .25 * i) return; const ph = ((t - .25 * i) % 1.1) / 1.1;
      x.globalAlpha = Math.sin(Math.PI * ph); x.beginPath();
      for (let s = 0; s <= 20; s++) x.lineTo(cx + 5 * Math.sin(s / 20 * 6.28 + ph * 6), y0 - 40 * s / 20 - 10 * ph);
      x.stroke(); });
    x.globalAlpha = 1;
  } else {
    if (!I) return;
    x.strokeStyle = 'rgba(255,255,255,.5)'; x.lineWidth = 1.6; tracciaPath(x, I.rete, 300, t / .8);
    const s = .85 + .3 * (.5 - .5 * Math.cos(t * Math.PI));
    I.nodi.forEach(([cx, cy, r]) => { x.beginPath(); x.arc(cx, cy, r * s, 0, 7); x.fillStyle = col; x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 2.4; x.stroke(); });
    I.impulsi.forEach(([a, b, c, d, ini]) => { if (t < ini) return; const k = ((t - ini) % .9) / .9;
      x.save(); x.shadowColor = '#fff'; x.shadowBlur = 6; x.fillStyle = '#fff'; x.beginPath(); x.arc(a + (c - a) * k, b + (d - b) * k, 3, 0, 7); x.fill(); x.restore(); });
  }
}
function disegnaCarta(t) {
  const P = cartaM, m = P.m, x = P.ctx, col = MAT[m], W = P.pw, H = P.ph;
  x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, W, H);
  fondo(P, 56);                                                                         // vetro come il menu
  x.save(); rett(x, 0, 0, W, H, 56); x.clip();
  const g = x.createRadialGradient(W / 2, H * .38, 10, W / 2, H * .38, W * .55);         // alone colorato come sul telefono
  g.addColorStop(0, col + '73'); g.addColorStop(1, col + '00'); x.fillStyle = g; x.fillRect(0, 0, W, H); x.restore();
  const sc = .55 + .53 * easeOut(t / 1.5), S = 230 * sc;                                 // l'icona si avvicina
  x.save(); x.translate(W / 2 - S / 2, H * .38 - S / 2); x.scale(S / 120, S / 120);
  x.shadowColor = col; x.shadowBlur = 18; disegnaIcona(x, m, t, col); x.restore();
  const sale = (ini) => { const k = easeOut((t - ini) / .6); return [k, 10 * (1 - k)]; };
  let [k, dy] = sale(.15); x.globalAlpha = k; testo(P, m[0].toUpperCase() + m.slice(1), W / 2, H * .74 + dy, 40, '#fff', 600, 'center');
  [k, dy] = sale(.28); x.globalAlpha = k * .72;
  x.save(); x.font = '500 15px "IBM Plex Sans", system-ui, sans-serif'; if ('letterSpacing' in x) x.letterSpacing = '2px';
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText((A.SOTTOTITOLI?.[m] || '').toUpperCase(), W / 2, H * .85 + dy); x.restore();
  x.globalAlpha = 1; P.tex.needsUpdate = true;
}
function mostraMateria(m) {
  if (!cartaM) { cartaM = creaPannello(520, 420, .34); cartaM.mesh.renderOrder = 994; scene.add(cartaM.mesh); }
  cartaM.m = m; tCarta = 0; tRidisegno = 0; disegnaCarta(0); cartaM.mesh.visible = true; posaCarta();
}
function posaCarta() {                         // sopra il plastico, girata verso chi guarda (nella vista 1:1: davanti)
  const cam = renderer.xr.getCamera(), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
  if (st.modo === 'vera' || !A.mondo.visible) { davanti(cartaM, .9, .05); return; }
  const c = centroPlastico(); c.y += .3 + cartaM.h / 2;
  cartaM.mesh.position.copy(c); cartaM.mesh.lookAt(testa);
}
function passoCarta(dt) {
  if (!cartaM?.mesh.visible || tCarta < 0) return;
  tCarta += dt; tRidisegno -= dt;
  if (tRidisegno <= 0) { disegnaCarta(tCarta); tRidisegno = 1 / 36; }                   // ridisegno a 36 Hz: leggero
  const entra = Math.min(1, tCarta / .35), via = tCarta > VIA_C ? easeOut((tCarta - VIA_C) / .55) : 0;
  cartaM.mesh.material.opacity = entra * (1 - via); cartaM.mesh.scale.setScalar(1 + .6 * via);
  if (tCarta >= DUR_C) { cartaM.mesh.visible = false; tCarta = -1; }
}

// nel visore le nuvole di punti si disegnano con un punto ogni 3 (aerea) o ogni 2 (facciata), punti un po' più grandi
function alleggerisciNuvole() {
  A.parti.geomatica.traverse(o => {
    if (!o.isPoints || o.userData.leggera) return;
    const n = o.geometry.attributes.position.count, k = n > 800000 ? 3 : 2, idx = new Uint32Array(Math.ceil(n / k));
    for (let i = 0, j = 0; i < n; i += k) idx[j++] = i;
    // meno punti ma più grandi (dim è letto da dimPunti): senza compensare la nuvola rada nel plastico virtuale spariva
    o.geometry.setIndex(new T.BufferAttribute(idx, 1)); o.userData.dim *= k === 3 ? 2.4 : 1.9; o.userData.leggera = true;
  });
  A.dimPunti();
}

// ------------------------------------------------------------------ rotazione del plastico virtuale (attorno al centro)
let ombraSubito = true, nOmbra = 0;
function applicaRotazione() {
  if (st.modo === 'vera') return;
  const th = st.senza ? st.rotP : 0, c = new T.Vector3(A.S.W / 2000, 0, -A.S.H / 2000);
  A.mondo.rotation.set(0, th, 0);
  A.mondo.position.copy(c).sub(c.clone().applyAxisAngle(new T.Vector3(0, 1, 0), th));
  ombraSubito = true;
}
function centroPlastico() { return A.mondo.localToWorld(new T.Vector3(A.S.W / 2, 0, -A.S.H / 2)); }

// ------------------------------------------------------------------ plastico virtuale / maschera
function mostraPlasticoVirtuale(v) {
  const tr = A.mondo.getObjectByName('traffico'); if (tr) tr.visible = true;      // macchine, bus e tram sempre in movimento (17/12)
  A.plasticoVirtuale(v || st.senza || st.modo === 'vera');
  if (tappeto) tappeto.visible = st.senza && st.modo === 'plastico' && A.mondo.visible;
  catcher.visible = st.ombre && !v && !st.senza && st.modo === 'plastico';
}

// ------------------------------------------------------------------ KPI sulle masse
// stessi dati e stessa mesh del telefono (app.js: A.KPI); con un KPI acceso la caserma è una massa colorata come le altre
async function caricaKpi() { await A.caricaKpi(); kpiDati = A.KPI.dati; kpiMesh = A.KPI.mesh; }
async function mostraKpi() {
  if (st.kpi) await caricaKpi();
  await A.mostraKpi(st.kpi);
  if (!st.kpi) scheda.mesh.visible = false;
  disegnaMenu();
}
function classeDi(v) { return A.classeKpi(v); }
function colora() { if (st.kpi && A.KPI.mesh) A.mostraKpi(st.kpi); }
function mostraScheda(h) {
  const { nome, m } = A.kpiDiMassa(kpiMesh.geometry.attributes.massa.array[h.face.a]);
  const P = scheda; fondo(P, 28);
  testo(P, nome, 30, 40, 26, '#e8edf2', 600);
  let y = 86;
  for (const k of ['K01', 'K02', 'K03', 'K04']) {
    const v = m.kpi[k]; const on = k === st.kpi;
    testo(P, k + '  ' + kpiDati.nomi[k], 30, y, on ? 19 : 17, on ? '#e8edf2' : '#9aa7b4', on ? 600 : 500);
    if (v) { const c = classeDi(v[0]); const x = P.ctx; x.fillStyle = '#' + c.rgb; rett(x, 400, y - 11, 120 * v[0] + 4, 22, 6); x.fill();
      testo(P, v[0].toFixed(2).replace('.', ',') + '  ' + v[1], 590, y, 17, '#e8edf2', 600, 'right'); }
    y += 50;
  }
  P.tex.needsUpdate = true; P.mesh.visible = true;
  const cam = renderer.xr.getCamera(), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
  P.mesh.position.copy(h.point).add(new T.Vector3(0, .09, 0)); P.mesh.lookAt(testa);
}

// ------------------------------------------------------------------ vista 1:1 davanti alla facciata dell'area 2
function centro1a1() { const q = st.punto; if (q) return new T.Vector3(q.x, q.z0, -q.y); const f = A.S.facciata; return new T.Vector3(f.p[0], A.S.base, -f.p[1]); }
// punto (facoltativo): {x, y, dx, dy, z0} = dove stare e dove guardare (coordinate del modello) e quota del terreno;
// senza punto: davanti alla facciata dell'area 2
async function vaiVera(on, punto = null) {
  if (on === (st.modo === 'vera') && !punto) return;
  await dissolvenza(async () => {
    const { mondo, S } = A;
    isola(false); A.sollevabili.forEach(o => { o.su = false; o.k = 0; o.ricompatta = null; });
    A.esploso.value = 0; scheda.mesh.visible = false;
    if (on) {
      st.modo = 'vera'; st.punto = punto;
      const f = S.facciata, cam = renderer.xr.getCamera(), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
      const fw = new T.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); fw.y = 0; fw.normalize();
      // punto di vista: 9 m davanti alla facciata (tra i dehors e la recinzione del campo), guardando la facciata;
      // con Informatica: sul marciapiede davanti alla colonnina scelta
      const sx = punto ? punto.x : f.p[0] + f.n[0] * 9, sy = punto ? punto.y : f.p[1] + f.n[1] * 9;
      const verso = punto ? new T.Vector3(punto.dx, 0, -punto.dy) : new T.Vector3(-f.n[0], 0, f.n[1]);   // verso dove si guarda (three)
      const th = Math.atan2(-fw.z, fw.x) - Math.atan2(-verso.z, verso.x);
      vera.position.set(testa.x, 0, testa.z); vera.rotation.set(0, th, 0);
      vera.add(mondo); mondo.scale.setScalar(1); mondo.rotation.set(0, 0, 0); mondo.position.set(-sx, -(punto ? punto.z0 : S.base), sy);
      cielo.visible = true; scene.fog = new T.Fog(0xdde3e8, 120, 900);
    } else {
      st.modo = 'plastico'; st.punto = null;
      if (A.INF) { A.INF.stato.fuoco = null; A.INF.stato.vicino = false; A.INF.aggiorna(0, true); }
      ancora.g.add(mondo); mondo.scale.setScalar(.001); applicaRotazione();
      cielo.visible = false; scene.fog = null;
    }
    if (kpiMesh) kpiMesh.visible = !on && !!st.kpi;
    if (A.cas) A.cas.radice.visible = on || !st.kpi;      // nella vista 1:1 la caserma torna LOD 3
    A.scalaReale(on);
    mostraPlasticoVirtuale(st.virtuale); aggiornaSole(); A.dimPunti();
  });
  disegnaMenu();
}
function teletrasporto(p) {                 // nella vista 1:1: si indica il terreno e si pizzica per spostarsi lì
  const cam = renderer.xr.getCamera(), testa = new T.Vector3().setFromMatrixPosition(cam.matrixWorld);
  dissolvenza(async () => { vera.position.x += testa.x - p.x; vera.position.z += testa.z - p.z; }, .18);
}
let fade = null;
function dissolvenza(fn, dur = .3) {
  return new Promise(ok => { fade = { t: 0, dur, fn, ok, fatto: false }; });
}
function passoDissolvenza(dt) {
  const cam = renderer.xr.getCamera(); buio.position.setFromMatrixPosition(cam.matrixWorld);
  if (!fade) { buio.material.opacity = 0; buio.visible = false; return; }
  buio.visible = true; fade.t += dt;
  const a = fade.t / fade.dur;
  if (a >= 1 && !fade.fatto) { fade.fatto = true; Promise.resolve(fade.fn()).then(() => { fade.t2 = 0; }); }
  if (!fade.fatto) buio.material.opacity = Math.min(1, a);
  else if (fade.t2 != null) { fade.t2 += dt; buio.material.opacity = Math.max(0, 1 - fade.t2 / fade.dur); if (fade.t2 >= fade.dur) { const ok = fade.ok; fade = null; ok(); } }
}

// ------------------------------------------------------------------ fotogramma
let tPrec = 0, infVisore = false;
// foveazione automatica: bordi più nitidi quando il visore ce la fa, più leggeri se scende sotto ~65 fotogrammi al secondo
const fov = { f: .5, somma: 0, n: 0 };
function regolaFoveazione(dt) {
  fov.somma += dt; fov.n++;
  if (fov.somma < 2) return;
  const fps = fov.n / fov.somma, prima = fov.f; fov.somma = 0; fov.n = 0;
  if (fps < 65) fov.f = Math.min(1, fov.f + .25); else if (fps > 70.5) fov.f = Math.max(.25, fov.f - .25);
  if (fov.f !== prima) try { renderer.xr.setFoveation(fov.f); } catch (e) {}
}
function fotogramma(t, frame) {
  const dt = Math.min(.1, tPrec ? (t - tPrec) / 1000 : .016); tPrec = t;
  let passato = false;
  try {
    if (frame && st.fase !== 'carico' && st.fase !== 'fuori') {
      if (ancora.chiesta) creaAncora(frame);
      if (ancora.xr && frame.trackedAnchors?.has(ancora.xr)) {
        const p = frame.getPose(ancora.xr.anchorSpace, rif);
        if (p) { ancora.g.matrix.fromArray(p.transform.matrix); ancora.g.matrixWorldNeedsUpdate = true;
          if (st.fase === 'ripresa' && !A.mondo.visible) { A.mondo.visible = true; mostraPlasticoVirtuale(true); } }
      }
      if (st.fase === 'allinea' || st.fase === 'posa') passoAllineamento(dt);
      passoMira(frame);
      if (guida.mesh.visible) segui(guida, .75, .12, dt);
      if (tutP.mesh.visible) segui(tutP, 1.05, .04, dt);
      if (tAvviso > 0) { tAvviso -= dt; avvisoP.mesh.material.opacity = Math.min(1, tAvviso / .4); if (tAvviso <= 0) avvisoP.mesh.visible = false; }
      passoIngressi(); passoMenu(dt); passoDissolvenza(dt); passoCarta(dt); passoTuffo(dt); passoTutorial(dt); passoStratigrafia(dt);
      if (st.sez) { if (A.st.materia !== 'fisica') entraSezione(false); else A.FIS.passoSezione(dt); } if (frame) regolaFoveazione(dt);
      if (A.nuvF && !A.nuvF._visore) { A.nuvF._visore = true; A.nuvF.alza = 120; A.nuvF.scala = 1.6; alleggerisciNuvole(); }
      if (A.cas && !A.cas._visore) { A.cas._visore = true; A.cas.alza = 120; A.cas.scala = 1.6; }
      if (A.INF && !infVisore) { infVisore = true;
        A.INF.toccabili().forEach(o => { if (o.nome.startsWith('inf-')) { o.alza = 80; o.scala = 1.8; } else { o.alza = 60; o.scala = 8; } });
        A.INF.quando(() => { if (st.fase === 'pronto') { aggiornaSole(); disegnaMenu(); } }); aggiornaSole(); disegnaMenu(); }
      if (A.FIS?.stato.pronta && !fisVisore) { fisVisore = true; if (st.fase === 'pronto') disegnaMenu(); }   // dati di Fisica arrivati: il menu smette di dire «caricamento»
      passato = true; A.passo(dt);
    }
  } catch (e) {
    // l'animazione (scansione della nuvola, entrata delle materie) non deve fermarsi per un errore altrove
    if (!passato && st.fase !== 'carico' && st.fase !== 'fuori') try { A.passo(dt); } catch (_) { }
    if (!fotogramma.errore) { fotogramma.errore = true; avviso('Errore: ' + e.message); console.error(e); }
  }
  if (ombraSubito || ++nOmbra % 6 === 0 || A.sollevabili.some(o => o.k > 0 && o.k < 1)) { renderer.shadowMap.needsUpdate = true; ombraSubito = false; }
  renderer.render(scene, camera);
}

// ------------------------------------------------------------------ memoria del visore
function leggi(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
function scrivi(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }

// per le prove con l'emulatore (nessun effetto sul visore)
export const prova = { st, tut, avviaTutorial, sollevaOcchi, entraSezione, get tutP() { return tutP; }, ancora, ingressi, al, registraAngolo, iniziaPosa, posaVirtuale, davantiAMe, conferma, premiPannello, vaiVera, mostraKpi, aggiornaSole,
  get menu() { return menu; }, get guida() { return guida; }, get A() { return A; }, sferaDi, get alone() { return alone; }, get kpiMesh() { return kpiMesh; }, get renderer() { return renderer; } };
