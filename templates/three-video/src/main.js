// __WORK_TITLE__
// render(time, quality) は time だけから 1 コマを描く。前のコマの状態を持ち越さない
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { mulberry32 } from "../../../shared/core/random.js";
import { lerp, sineIO } from "../../../shared/core/easing.js";
import { mountWork } from "../../../shared/core/player.js";
import { NOISE } from "../../../shared/shaders/noise.js";

const DURATION = 8; // index.html の data-duration と揃える
const FPS = 30;
const QUALITIES = [540, 720, 1080].map((height) => ({ height, cost: (height / 1080) ** 2 }));

function create() {
  const canvas = document.getElementById("stage");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  // 既定では警告だけになり、黒い画面のまま書き出しが通ってしまう
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    throw new Error([vertex, fragment].map((s) => gl.getShaderInfoLog(s)).join("\n"));
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#11181c");
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 50);
  const random = mulberry32(1);
  const uniforms = { uTurn: { value: new THREE.Vector2() } };
  const count = 900;
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.05, 0.05, 0.5),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `${NOISE}
        uniform vec2 uTurn; varying float vLight;
        void main(){
          vec4 p=instanceMatrix*vec4(position,1.0);
          vec3 c=(instanceMatrix*vec4(0.0,0.0,0.0,1.0)).xyz;
          p.xyz+=normalize(c)*(fbm(c*0.9+vec3(uTurn,0.0))-0.5)*1.5;
          vLight=0.35+0.65*max(dot(normalize(mat3(instanceMatrix)*normal),normalize(vec3(0.5,0.8,0.6))),0.0);
          gl_Position=projectionMatrix*viewMatrix*p;
        }`,
      fragmentShader: `varying float vLight; void main(){ gl_FragColor=vec4(pow(vec3(0.93,0.88,0.78)*vLight,vec3(1.0/2.2)),1.0); }`,
    }),
    count,
  );
  // 頂点をシェーダーで動かすので、元の位置での画面外判定は使えない
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const a = i * 2.399963 + random() * 0.1;
    const r = Math.sqrt(1 - y * y);
    dummy.position.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(1.4);
    dummy.lookAt(0, 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  scene.add(mesh);

  const gl = renderer.getContext();
  const pixel = new Uint8Array(4);
  let height = 0;
  return function render(time, quality) {
    if (quality.height !== height) {
      height = quality.height;
      renderer.setSize((height * 16) / 9, height, false);
    }
    // 1 周で元に戻る動きにすると、継ぎ目なくループする
    const p = time / DURATION;
    const a = p * Math.PI * 2;
    uniforms.uTurn.value.set(Math.cos(a), Math.sin(a));
    camera.position.set(Math.sin(a) * 7, lerp(0.6, 1.8, sineIO((p * 2) % 2 > 1 ? 2 - p * 2 : p * 2)), Math.cos(a) * 7);
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
    // 1 画素を読み戻して、描画が終わるのを待つ
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
}

mountWork({ duration: DURATION, fps: FPS, qualities: QUALITIES, create });
