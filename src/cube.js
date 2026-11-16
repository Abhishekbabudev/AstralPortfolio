import * as THREE from 'three';

function faceTexture(title, sub) {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(212,212,216,0.6)'; g.lineWidth = 3;
  g.strokeRect(18, 18, 476, 476);
  g.fillStyle = '#ffffff';
  g.font = '700 66px "Courier New", monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(title, 256, 210, 420);
  g.fillStyle = '#a1a1aa';
  g.font = '600 25px ui-monospace, monospace';
  g.fillText(sub, 256, 290, 420);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

export function initCube(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 0, 7.2);

  const group = new THREE.Group();
  scene.add(group);

  const faces = [
    ['LINKEDIN', 'OPEN PROFILE'], ['GITHUB', 'VIEW REPOS'], ['PORTFOLIO', 'THIS WEBSITE'],
    ['ABHISHEK BABU', 'FULL STACK DEV'], ['EMAIL', 'BABUABHISHEK052'], ['PHONE', '6282224160'],
  ];
  const mats = faces.map(([l, s]) => new THREE.MeshStandardMaterial({
    map: faceTexture(l, s), transparent: true, opacity: 0.92,
    color: 0xffffff, roughness: 0.25, metalness: 0.6,
    emissive: 0x000000,
  }));
  const box = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 3), mats);
  group.add(box);

  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const profileUrls = {
    0: 'https://www.linkedin.com/in/abhishek-babu-655544282/',
    1: 'https://github.com/Abhishekbabu052',
    4: 'mailto:babuabhishek052@gmail.com',
  };
  let pressX = 0, pressY = 0, dragged = false;

  // thin glowing edges (white/silver)
  const edgeMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), edgeMat);
  group.add(edges);

  // ghost trail cubes — rotation echo
  const ghosts = [];
  for (let i = 1; i <= 4; i++) {
    const gm = new THREE.LineBasicMaterial({
      color: 0xd4d4d8, transparent: true, opacity: 0.10 / i, blending: THREE.AdditiveBlending,
    });
    const ge = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), gm);
    const sc = 1 + i * 0.012;
    ge.scale.setScalar(sc);
    group.add(ge);
    ghosts.push({ mesh: ge, quat: new THREE.Quaternion() });
  }

  // soft ambient + point light
  scene.add(new THREE.AmbientLight(0xffffff, 0.5));
  const key = new THREE.DirectionalLight(0xffffff, 1.1); key.position.set(4, 6, 6); scene.add(key);
  const violet = new THREE.PointLight(0x8b5cf6, 0, 14); violet.position.set(2.5, 2, 4); scene.add(violet);

  // orbiting micro-particles around the cube (white trails)
  const PN = 450;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(PN * 3);
  const pSeed = new Float32Array(PN);
  for (let i = 0; i < PN; i++) {
    const r = 2.5 + Math.random() * 2.2, a = Math.random() * Math.PI * 2, b = Math.acos(Math.random() * 2 - 1);
    pPos[i * 3] = r * Math.sin(b) * Math.cos(a);
    pPos[i * 3 + 1] = r * Math.cos(b);
    pPos[i * 3 + 2] = r * Math.sin(b) * Math.sin(a);
    pSeed[i] = Math.random() * 100;
  }
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const pMat = new THREE.PointsMaterial({
    color: 0xd4d4d8, size: 0.05, transparent: true, opacity: 0.75,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const orbit = new THREE.Points(pGeo, pMat);
  scene.add(orbit);

  /* drag interaction with inertia */
  let dragging = false, px = 0, py = 0;
  const velQ = new THREE.Quaternion();
  const tmpQ = new THREE.Quaternion();
  let hovering = false;
  let awake = 0; // 0..1 violet awakening

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  canvas.addEventListener('pointerdown', (e) => { dragging = true; dragged = false; pressX = px = e.clientX; pressY = py = e.clientY; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('pointercancel', () => { dragging = false; });
  canvas.addEventListener('pointerenter', () => { hovering = true; });
  canvas.addEventListener('pointerleave', () => { hovering = false; dragging = false; });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    if (Math.hypot(e.clientX - pressX, e.clientY - pressY) > 6) dragged = true;
    const dx = (e.clientX - px) / canvas.clientHeight * 3;
    const dy = (e.clientY - py) / canvas.clientHeight * 3;
    px = e.clientX; py = e.clientY;
    tmpQ.setFromEuler(new THREE.Euler(dy, dx, 0, 'XYZ'));
    box.quaternion.premultiply(tmpQ);
    edges.quaternion.copy(box.quaternion);
    velQ.copy(tmpQ);
  });
  canvas.addEventListener('pointerup', (e) => {
    if (dragged) return;
    const rect = canvas.getBoundingClientRect();
    pointerNdc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointerNdc, camera);
    const hit = raycaster.intersectObject(box)[0];
    const url = hit && profileUrls[Math.floor(hit.faceIndex / 2)];
    if (url.startsWith('mailto:')) window.location.href = url;
    else if (url) window.open(url, '_blank', 'noopener,noreferrer');
  });

  function resize() {
    const w = canvas.clientWidth || 300, h = canvas.clientHeight || 300;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const clock = new THREE.Clock();
  let frame = 0;
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    // violet awakening on hover/drag
    const target = (hovering || dragging) ? 1 : 0;
    awake += (target - awake) * Math.min(1, dt * 5);
    violet.intensity = awake * 3.2;
    edgeMat.color.setRGB(1, 1, 1).lerp(new THREE.Color(0xb79cff), awake * 0.8);
    for (const m of mats) m.emissive.setRGB(0.1 * awake, 0.05 * awake, 0.25 * awake);

    if (!dragging && !reduced) {
      // inertia + gentle idle spin
      box.quaternion.premultiply(velQ);
      edges.quaternion.copy(box.quaternion);
      velQ.slerp(tmpQ.identity(), Math.min(1, dt * 2.2));
      tmpQ.setFromEuler(new THREE.Euler(0, dt * 0.15, 0));
      box.quaternion.premultiply(tmpQ);
      edges.quaternion.copy(box.quaternion);
    }
    group.position.y = reduced ? 0 : Math.sin(t * 0.7) * 0.12;

    // trail ghosts: echo rotation with decay
    frame++;
    if (frame % 3 === 0) {
      for (let i = ghosts.length - 1; i > 0; i--) ghosts[i].quat.copy(ghosts[i - 1].quat);
      ghosts[0].quat.copy(box.quaternion);
      ghosts.forEach((g) => g.mesh.quaternion.copy(g.quat));
    }

    if (!reduced) orbit.rotation.y += dt * 0.25, orbit.rotation.x = Math.sin(t * 0.3) * 0.15;

    renderer.render(scene, camera);
  });
}
