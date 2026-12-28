// 東京駅、夜を翔ける
// render(time, quality) は time だけから 1 コマを描く。前のコマの状態を持ち越さない
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { mountWork } from "../../../shared/core/player.js";
import { DURATION, FPS } from "./layout.js";
import { flight } from "./flight.js";
import { pass, screenMaterial, Sprites, spriteUniforms } from "./kit.js";
import { createStation, DOME_GLOBES } from "./station.js";
import { createCity, loadCity } from "./city.js";
import { createGround, createSiteLight, createSky } from "./ground.js";
import { createCars, createLamps, createTrees } from "./street.js";
import { createProps } from "./props.js";
import { createRailway } from "./railway.js";
import { createPost } from "./post.js";
import { createSurfaces } from "./textures.js";
import { createEnvironment } from "./environment.js";

const SHUTTER = 0.8 / FPS;
// 書き出しは 1 コマのあいだを samples 回に分けて描き、動きのぶれと輪郭の滑らかさを同時に得る
const QUALITIES = [
  { height: 540, samples: 1, cost: 0.3 },
  { height: 720, samples: 1, cost: 0.5 },
  { height: 1080, samples: 1, cost: 1 },
  { height: 1080, samples: 20, cost: 18 },
];
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const halton = (i, base) => {
  let [f, r] = [1, 0];
  for (let k = i; k > 0; k = Math.floor(k / base)) {
    f /= base;
    r += f * (k % base);
  }
  return r;
};

async function create() {
  const canvas = document.getElementById("stage");
  const credit = document.querySelector(".credit");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
  // 既定では警告だけになり、黒い画面のまま書き出しが通ってしまう
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    throw new Error([vertex, fragment].map((s) => gl.getShaderInfoLog(s)).join("\n"));
  };
  const gl = renderer.getContext();

  // 素材の絵と環境光は、起動時に 1 度だけ焼く
  const environment = createEnvironment(renderer);
  const shared = { ...createSurfaces(renderer), uEnv: { value: environment.texture }, uEnvLod: { value: environment.lod }, uLights: { value: createSiteLight() } };
  const light = spriteUniforms();
  const scene = new THREE.Scene();
  scene.environment = environment.texture;
  scene.matrixWorldAutoUpdate = false;
  const city = createCity(await loadCity(), shared);
  const beacons = new Sprites(city.beacons.length, light);
  for (const p of city.beacons) beacons.push(p, [9, 0.55, 0.25], 0.42, { minPx: 0.95, kind: 3 });
  // ドームの肩に並ぶ丸い灯り
  const globes = new Sprites(DOME_GLOBES.length, light);
  for (const p of DOME_GLOBES) globes.push(p, [4.2, 3.0, 1.75], 0.24, { minPx: 0.8 });
  const railway = createRailway(light, shared);
  const cars = createCars(light, shared);
  const mirrorUniforms = { uMirror: { value: null }, uMirrorVP: { value: new THREE.Matrix4() }, uUp: { value: new THREE.Vector2(0, 1) }, uSeed: { value: 0 } };
  const ground = createGround(mirrorUniforms, shared);
  // 細かい物は、ぼけた路面の照りには写らないので、鏡の側では描かない
  const details = [...createTrees(light, shared), ...createProps(light, shared)];
  scene.add(createSky(), city.mesh, createStation(renderer, shared), beacons.mesh, globes.mesh, ground, ...railway.meshes, ...cars.meshes, ...details, ...createLamps(light));
  scene.updateMatrixWorld(true);

  // 位置は自分で行列へ書く。鏡の側のカメラは、上下を反転した行列をそのまま使う
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.35, 4200);
  const mirror = new THREE.PerspectiveCamera(60, 16 / 9, 0.35, 4200);
  camera.matrixAutoUpdate = mirror.matrixAutoUpdate = false;
  camera.matrixWorldAutoUpdate = mirror.matrixWorldAutoUpdate = false;
  const euler = new THREE.Euler(0, 0, 0, "YXZ");
  const flip = new THREE.Matrix4().makeScale(1, -1, 1);
  function aim(cam, t, jx, jy) {
    const p = flight(t);
    cam.fov = p.fov;
    cam.updateProjectionMatrix();
    cam.projectionMatrix.elements[8] += jx;
    cam.projectionMatrix.elements[9] += jy;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.matrixWorld.makeRotationFromEuler(euler.set(p.pitch, -p.yaw, -p.roll)).setPosition(p.x, p.y, p.z);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    return p;
  }
  const ghost = new THREE.PerspectiveCamera(60, 16 / 9, 0.35, 4200);
  const viewProjection = (out, t, jx, jy) => {
    aim(ghost, t, jx, jy);
    return out.multiplyMatrices(ghost.projectionMatrix, ghost.matrixWorldInverse);
  };

  const type = THREE.HalfFloatType;
  const plain = new THREE.WebGLRenderTarget(4, 4, { type });
  const smoothEdges = new THREE.WebGLRenderTarget(4, 4, { type, samples: 4 });
  // 縮小画像を作っておき、粗い面の反射はぼけた段から取る
  const reflection = new THREE.WebGLRenderTarget(4, 4, { type, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const canBlendFloat = gl.getExtension("EXT_color_buffer_float") && gl.getExtension("EXT_float_blend");
  const sum = new THREE.WebGLRenderTarget(4, 4, { type: canBlendFloat ? THREE.FloatType : type, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const settled = new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false });
  const add = screenMaterial({ uMap: { value: null }, uWeight: { value: 1 } },
    // 突出して明るい 1 回が点になって残らないよう、上限を設ける
    "varying vec2 vUv; uniform sampler2D uMap; uniform float uWeight; void main(){ gl_FragColor=vec4(min(texture2D(uMap,vUv).rgb,vec3(60.0))*uWeight,1.0); }",
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
  const copy = screenMaterial({ uMap: { value: null } }, "varying vec2 vUv; uniform sampler2D uMap; void main(){ gl_FragColor=texture2D(uMap,vUv); }");
  const { post, resize } = createPost(renderer);

  let shown = null;
  function prepare(quality) {
    if (quality === shown) return;
    const [w, h] = [(quality.height * 16) / 9, quality.height];
    renderer.setSize(w, h, false);
    for (const t of [plain, smoothEdges, sum, settled]) t.setSize(w, h);
    // 乾いた路面の鈍い照りにしか使わないので、粗い絵で足りる
    reflection.setSize(w / 4, h / 4);
    resize(w, h);
    shown = quality;
  }

  const up = new THREE.Vector3();
  function sample(t, step, jx, jy, index, target) {
    const [w, h] = [target.width, target.height];
    railway.update(t);
    cars.update(t);
    const p = aim(camera, t, jx, jy);
    viewProjection(light.uVP0.value, t - step / 2, jx, jy);
    viewProjection(light.uVP1.value, t + step / 2, jx, jy);
    light.uDt.value.set(-step / 2, step / 2);
    light.uTime.value = t;

    // 路面に映る街。同じ射影のまま世界を上下に反転すると、地面の画素と同じ位置に反射が並ぶ
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirror.matrixWorld.multiplyMatrices(flip, camera.matrixWorld);
    mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert();
    mirrorUniforms.uMirrorVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const [v0, v1] = [light.uVP0.value.clone(), light.uVP1.value.clone()];
    light.uVP0.value.multiply(flip);
    light.uVP1.value.multiply(flip);
    light.uRes.value.set(w / 4, h / 4);
    light.uPx.value = h / 8 / Math.tan((p.fov * Math.PI) / 360);
    for (const mesh of [ground, ...details]) mesh.visible = false;
    renderer.setRenderTarget(reflection);
    renderer.clear();
    renderer.render(scene, mirror);
    for (const mesh of [ground, ...details]) mesh.visible = true;
    light.uVP0.value.copy(v0);
    light.uVP1.value.copy(v1);
    up.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
    mirrorUniforms.uUp.value.set((up.x * 9) / 16, up.y);
    mirrorUniforms.uMirror.value = reflection.texture;
    mirrorUniforms.uSeed.value = index;
    light.uRes.value.set(w, h);
    light.uPx.value = h / 2 / Math.tan((p.fov * Math.PI) / 360);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
  }

  const pixel = new Uint8Array(4);
  return function render(time, quality) {
    prepare(quality);
    const n = quality.samples;
    let result = smoothEdges;
    if (n === 1) sample(time, SHUTTER, 0, 0, 0, smoothEdges);
    else {
      renderer.setRenderTarget(sum);
      renderer.clear();
      add.uniforms.uMap.value = plain.texture;
      add.uniforms.uWeight.value = 1 / n;
      for (let i = 0; i < n; i++) {
        const t = time + ((i + 0.5) / n - 0.5) * SHUTTER;
        const [jx, jy] = [(halton(i + 1, 2) - 0.5) * 1.3, (halton(i + 1, 3) - 0.5) * 1.3];
        sample(t, SHUTTER / n, (jx * 2) / plain.width, (jy * 2) / plain.height, i, plain);
        pass(renderer, add, sum);
      }
      copy.uniforms.uMap.value = sum.texture;
      pass(renderer, copy, settled);
      result = settled;
    }
    post(result, 1 - smooth(25.0, 25.95, time), Math.round(time * FPS));
    credit.style.opacity = (smooth(23.7, 24.3, time) * (1 - smooth(25.0, 25.7, time)) * 0.72).toFixed(3);
    // 1 画素を読み戻して、描画が終わるのを待つ
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
}

mountWork({ duration: DURATION, fps: FPS, posterTime: 23.2, qualities: QUALITIES, create });
