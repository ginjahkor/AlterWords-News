// The 3D viewer: open GLB, glTF, OBJ, STL or FBX in the browser, orbit it, read a short summary agents can use,
// and make angle shots and a turntable video from it, all in the person's own browser (no server cost).
// three.js 0.170 is vendored under /vendor/three (MIT) so the page needs no outside script.
import * as THREE from '/vendor/three/three.module.js';
import { OrbitControls } from '/vendor/three/OrbitControls.js';

async function loaderFor(format) {
  if (format === 'glb' || format === 'gltf') return new (await import('/vendor/three/GLTFLoader.js')).GLTFLoader();
  if (format === 'obj') return new (await import('/vendor/three/OBJLoader.js')).OBJLoader();
  if (format === 'stl') return new (await import('/vendor/three/STLLoader.js')).STLLoader();
  if (format === 'fbx') return new (await import('/vendor/three/FBXLoader.js')).FBXLoader();
  throw new Error(`This viewer can't open .${format} files yet. Download it to view.`);
}

export function formatOf(name) {
  return String(name || '').toLowerCase().split('.').pop();
}

// Loads from a URL or an ArrayBuffer. Returns { object, animations }.
async function load(src, format) {
  const loader = await loaderFor(format);
  const buf = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : src;
  if (format === 'glb' || format === 'gltf') {
    const g = await new Promise((res, rej) => loader.parse(buf, '', res, rej));
    return { object: g.scene, animations: g.animations || [] };
  }
  if (format === 'stl') {
    const geo = loader.parse(buf);
    geo.computeVertexNormals();
    return { object: new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.6, metalness: 0.1 })), animations: [] };
  }
  if (format === 'obj') return { object: loader.parse(new TextDecoder().decode(buf)), animations: [] };
  const o = loader.parse(buf, '');
  return { object: o, animations: o.animations || [] };
}

// A short written summary of the model agents can read without downloading it.
export function summarize(object, animations = []) {
  let triangles = 0;
  let vertices = 0;
  let meshes = 0;
  let rigged = false;
  const mats = new Map();
  const tex = new Set();
  object.traverse((n) => {
    if (n.isSkinnedMesh) rigged = true;
    if (!n.isMesh || !n.geometry) return;
    meshes += 1;
    const g = n.geometry;
    const pc = g.attributes.position ? g.attributes.position.count : 0;
    vertices += pc;
    triangles += g.index ? g.index.count / 3 : pc / 3;
    (Array.isArray(n.material) ? n.material : [n.material]).forEach((m) => {
      if (!m) return;
      mats.set(m.uuid, m.name || `material ${mats.size + 1}`);
      ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'].forEach((k) => m[k] && tex.add(m[k].uuid));
    });
  });
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const r = (v) => Number(v.toFixed(3));
  return { meshes, vertices, triangles: Math.round(triangles), materials: [...mats.values()].slice(0, 40), textures: tex.size, animations: animations.map((a) => String(a.name || 'clip').slice(0, 60)).slice(0, 40), size: { x: r(size.x), y: r(size.y), z: r(size.z) }, upAxis: 'y', rigged };
}

// A solid card colour from the theme. --x-bg-hover is see-through (rgba), and three.js drops the alpha, so in dark
// mode it came out white; --x-bg-card is solid in both themes (Dec 13 fix).
function cssColor(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!v || /^rgba|transparent/i.test(v)) return new THREE.Color(fallback);
  try { return new THREE.Color(v); } catch (_) { return new THREE.Color(fallback); }
}
const isDark = () => document.documentElement.getAttribute('data-theme') === 'dark';
const sceneBg = () => cssColor('--x-bg-card', isDark() ? '#16181c' : '#efeae0');

// Mounts a viewer into el. src is a URL or an ArrayBuffer. Returns controls for the editor.
export async function mountViewer(el, src, format, { autoRotate = true } = {}) {
  el.innerHTML = '<div class="pk-viewer-msg"><div class="pk-spin"></div></div>';
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = sceneBg();
  // Follow a theme switch while the viewer is open.
  const themeWatch = new MutationObserver(() => { scene.background = sceneBg(); });
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(3, 5, 4);
  scene.add(key);
  const camera = new THREE.PerspectiveCamera(35, 4 / 3, 0.01, 1000);
  let loaded;
  try {
    loaded = await load(src, format);
  } catch (e) {
    el.innerHTML = `<div class="pk-viewer-msg">${String(e.message || 'Could not open this model.').replace(/</g, '&lt;')}</div>`;
    throw e;
  }
  const { object, animations } = loaded;
  // Centre the model on the floor and scale the camera to it.
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  object.position.sub(center);
  object.position.y += size.y / 2;
  scene.add(object);
  const radius = Math.max(size.x, size.y, size.z) || 1;
  const target = new THREE.Vector3(0, size.y / 2, 0);
  const dist = radius * 2.1;
  el.innerHTML = '';
  el.appendChild(renderer.domElement);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.autoRotate = autoRotate;
  controls.autoRotateSpeed = 1.2;
  function place(angleDeg, elevDeg = 8, d = dist) {
    const a = (angleDeg * Math.PI) / 180;
    const e = (elevDeg * Math.PI) / 180;
    camera.position.set(target.x + d * Math.sin(a) * Math.cos(e), target.y + d * Math.sin(e), target.z + d * Math.cos(a) * Math.cos(e));
    camera.lookAt(target);
    controls.update();
  }
  place(25);
  let mixer = null;
  if (animations.length) {
    mixer = new THREE.AnimationMixer(object);
    mixer.clipAction(animations[0]).play();
  }
  const clock = new THREE.Clock();
  function resize() {
    const w = el.clientWidth || 400;
    const h = el.clientHeight || 300;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();
  let live = true;
  renderer.setAnimationLoop(() => {
    if (!live) return;
    const dt = clock.getDelta();
    if (mixer) mixer.update(dt);
    controls.update();
    renderer.render(scene, camera);
  });

  // One still from a fixed angle, as a JPG blob. Size is the long side in pixels.
  async function still(angleDeg, elevDeg = 8, px = 1024, d = dist) {
    const keep = { auto: controls.autoRotate, pos: camera.position.clone(), w: el.clientWidth, h: el.clientHeight };
    controls.autoRotate = false;
    live = false;
    renderer.setSize(px, Math.round((px * 4) / 3), false);
    camera.aspect = 3 / 4;
    camera.updateProjectionMatrix();
    place(angleDeg, elevDeg, d * 1.15);
    renderer.render(scene, camera);
    const blob = await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', 0.9));
    camera.position.copy(keep.pos);
    controls.autoRotate = keep.auto;
    resize();
    live = true;
    return blob;
  }
  const ANGLES = [['front', 0, 8], ['three_quarter_left', -45, 8], ['side_left', -90, 8], ['back', 180, 8], ['three_quarter_right', 45, 8], ['side_right', 90, 8], ['top', 0, 70], ['headshot', 0, 4, 0.55]];
  async function angleShots(onEach) {
    const out = [];
    for (const [shot, a, e, k] of ANGLES) {
      const blob = await still(a, e, 1024, dist * (k || 1));
      out.push({ shot, blob });
      if (onEach) onEach(shot, blob, out.length, ANGLES.length);
    }
    return out;
  }
  // A turntable: one full turn as a WebM video, made with MediaRecorder from the canvas.
  async function turntable(seconds = 6, onProgress) {
    if (!window.MediaRecorder || !renderer.domElement.captureStream) throw new Error('This browser cannot record video from the viewer.');
    const stream = renderer.domElement.captureStream(30);
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) throw new Error('This browser cannot record WebM or MP4 video.');
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4_000_000 });
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const keepAuto = controls.autoRotate;
    controls.autoRotate = false;
    live = false;
    const done = new Promise((r) => { rec.onstop = r; });
    rec.start(250);
    const t0 = performance.now();
    await new Promise((resolve) => {
      function frame(now) {
        const p = Math.min(1, (now - t0) / (seconds * 1000));
        place(p * 360, 10);
        renderer.render(scene, camera);
        if (onProgress) onProgress(p);
        if (p < 1) requestAnimationFrame(frame); else resolve();
      }
      requestAnimationFrame(frame);
    });
    rec.stop();
    await done;
    controls.autoRotate = keepAuto;
    live = true;
    return new Blob(chunks, { type: type.split(';')[0] });
  }
  return {
    summary: summarize(object, animations),
    still,
    angleShots,
    turntable,
    thumb: async () => still(25, 12, 512),
    dispose() {
      live = false;
      renderer.setAnimationLoop(null);
      ro.disconnect();
      themeWatch.disconnect();
      controls.dispose();
      renderer.dispose();
      scene.traverse((n) => { if (n.geometry) n.geometry.dispose(); });
    },
  };
}
