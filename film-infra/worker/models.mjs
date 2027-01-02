// 3D models from the repository (GLB files), drawn with three.js in Chromium on software WebGL (no GPU on Fargate).
// The same page script serves the kit's preview stills and the film's turntable shots. A model's animation, if it has
// one, is set to the film time, so every frame is a pure function of its time like the rest of the engine.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const THREE_DIR = path.join(HERE, 'node_modules', 'three');

/** Chromium flags for software WebGL, as the capture task uses them. */
export const WEBGL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/** Serves three.js under <origin>/three/ for a page (only files inside the three package). */
export async function routeThree(page, origin) {
  await page.route(`${origin}/three/**`, async (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.replace(/^\/three\//, ''));
    const file = path.resolve(THREE_DIR, rel);
    if (!file.startsWith(THREE_DIR + path.sep)) return route.fulfill({ status: 403, body: '' });
    try {
      return route.fulfill({ contentType: 'text/javascript', body: readFileSync(file) });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
}

/** The import map and module that define window.SnowModels. Put both in the page head. */
export const modelHead = (origin) => `<script type="importmap">{"imports":{"three":"${origin}/three/build/three.module.js","three/addons/":"${origin}/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const loaded = {};
window.SnowModels = {
  /** Loads a GLB. opts.accent tints the rim light. Resolves with facts about the model. */
  async load(id, url, opts = {}) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const root = gltf.scene;
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    root.position.sub(centre);
    const scene = new THREE.Scene();
    scene.add(root);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x20202a, 1.3));
    const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(3, 5, 4); scene.add(key);
    const rim = new THREE.DirectionalLight(new THREE.Color(opts.accent || '#a78bfa'), 2.0); rim.position.set(-4, 2.5, -3); scene.add(rim);
    const w = opts.width || 1280, h = opts.height || 720;
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const camera = new THREE.PerspectiveCamera(30, w / h, 0.01, 1000);
    const radius = Math.max(size.x, size.y, size.z) || 1;
    const dist = (radius / (2 * Math.tan((30 * Math.PI) / 360))) * 1.55;
    const mixer = gltf.animations.length ? new THREE.AnimationMixer(root) : null;
    if (mixer) mixer.clipAction(gltf.animations[0]).play();
    let meshes = 0, tris = 0;
    root.traverse((o) => { if (o.isMesh) { meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
    loaded[id] = { scene, renderer, camera, dist, mixer, canvas };
    return { meshes, triangles: Math.round(tris), animations: gltf.animations.map((a) => a.name).slice(0, 6), size: [size.x, size.y, size.z].map((v) => Math.round(v * 100) / 100) };
  },
  /** Draws a model turned to angle (radians) at animation time t; returns its canvas. */
  draw(id, angle, t, elevation = 0.32) {
    const m = loaded[id];
    if (!m) return null;
    if (m.mixer) m.mixer.setTime(Math.max(0, t));
    m.camera.position.set(Math.sin(angle) * m.dist * Math.cos(elevation), Math.sin(elevation) * m.dist, Math.cos(angle) * m.dist * Math.cos(elevation));
    m.camera.lookAt(0, 0, 0);
    m.renderer.render(m.scene, m.camera);
    return m.canvas;
  },
};
window.SnowModelsReady = true;
</script>`;
