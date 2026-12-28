// 駅舎の投光器と影。灯りも駅舎も動かないので、灯りから見た奥行きを起動時に 1 度だけ焼き、描画では引くだけにする。
// 柱間は同じ形の繰り返しなので、影も部品の種類ごとに 1 組あれば足りる（全部の灯りに持たせると 1,000 枚を超える）
import * as THREE from "../../../shared/lib/three/three.module.min.js";

const TILE = 256;
const GRID = 16;
const PER_SET = 12;
const STRIDE = 3;

export class LampSets {
  constructor() {
    this.sets = [];
  }

  // lamps: { at, to, power, half（広がりの半分・度）, core（芯の割合）, tint（0 電球色 〜 1 白） }
  // casters は影を落とす形（Builder）。座標はどちらも部品の中の値
  add(lamps, casters) {
    if (lamps.length > PER_SET) throw new Error("1 組の投光器が多すぎる");
    this.sets.push({ lamps, casters });
    return this.sets.length - 1;
  }

  bake(renderer) {
    const width = PER_SET * STRIDE;
    const data = new Float32Array(width * this.sets.length * 4);
    const atlas = new THREE.WebGLRenderTarget(TILE * GRID, TILE * GRID, { type: THREE.HalfFloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uAt: { value: new THREE.Vector3() }, uX: { value: new THREE.Vector3() }, uY: { value: new THREE.Vector3() }, uZ: { value: new THREE.Vector3() }, uTan: { value: 1 } },
      vertexShader: `uniform vec3 uAt, uX, uY, uZ; uniform float uTan; varying float vDepth;
        void main(){ vec3 d=position-uAt; vDepth=dot(d,uZ); gl_Position=vec4(dot(d,uX)/uTan,dot(d,uY)/uTan,(vDepth-0.06)*1.002-0.06,vDepth); }`,
      // 逆数で持つと、何も無い所（0 で消した画素）がそのまま無限遠になる
      fragmentShader: "varying float vDepth; void main(){ gl_FragColor=vec4(1.0/vDepth,0.0,0.0,1.0); }",
    });
    const scene = new THREE.Scene();
    const camera = new THREE.Camera();
    renderer.setRenderTarget(atlas);
    renderer.clear();
    let tile = 0;
    for (const [row, { lamps, casters }] of this.sets.entries()) {
      const mesh = new THREE.Mesh(casters.build(), material);
      mesh.frustumCulled = false;
      scene.add(mesh);
      for (const [i, { at, to, power, half, core = 0.35, tint = 0 }] of lamps.entries()) {
        if (tile >= GRID * GRID) throw new Error("影の升が足りない");
        const z = new THREE.Vector3(...to).sub(new THREE.Vector3(...at)).normalize();
        const { x, y } = lampAxes(z);
        const angle = (half * Math.PI) / 180;
        const tan = Math.tan(angle) * 1.02;
        const u = material.uniforms;
        u.uAt.value.set(...at);
        u.uX.value.copy(x);
        u.uY.value.copy(y);
        u.uZ.value.copy(z);
        u.uTan.value = tan;
        atlas.viewport.set((tile % GRID) * TILE, Math.floor(tile / GRID) * TILE, TILE, TILE);
        renderer.setRenderTarget(atlas);
        renderer.render(scene, camera);
        data.set([...at, power, z.x, z.y, z.z, Math.cos(angle), tile, tan, Math.cos(angle * core), tint], (row * width + i * STRIDE) * 4);
        tile++;
      }
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    material.dispose();
    const table = new THREE.DataTexture(data, width, this.sets.length, THREE.RGBAFormat, THREE.FloatType);
    table.needsUpdate = true;
    return { uLamps: { value: table }, uShade: { value: atlas.texture } };
  }
}

function lampAxes(z) {
  const x = new THREE.Vector3().crossVectors(Math.abs(z.y) > 0.98 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0), z).normalize();
  return { x, y: new THREE.Vector3().crossVectors(z, x) };
}

// 使う側の GLSL。glint() と uNoise の後に置く
export const LAMP_GLSL = /* glsl */ `
uniform sampler2D uLamps, uShade;
// 4 点を距離で混ぜる影の判定。縁がゆるく溶ける
float lampShade(vec3 d, vec3 z, float tile, float tan_){
  vec3 x=normalize(cross(abs(z.y)>0.98?vec3(0,0,1):vec3(0,1,0),z)), y=cross(z,x);
  float depth=dot(d,z); vec2 q=clamp((vec2(dot(d,x),dot(d,y))/(depth*tan_)*0.5+0.5)*${TILE}.0-0.5,vec2(0.5),vec2(${TILE - 2}.5));
  ivec2 i=ivec2(floor(q)), o=ivec2(int(tile)%${GRID},int(tile)/${GRID})*${TILE}; vec2 f=q-floor(q); float near=depth-0.022-depth*0.010;
  vec4 s=vec4(texelFetch(uShade,o+i,0).r,texelFetch(uShade,o+i+ivec2(1,0),0).r,texelFetch(uShade,o+i+ivec2(0,1),0).r,texelFetch(uShade,o+i+ivec2(1,1),0).r);
  s=step(s,vec4(1.0/near)); return mix(mix(s.x,s.y,f.x),mix(s.z,s.w,f.x),f.y);
}
// 部品の座標で、1 組の投光器を足し合わせる。turn は部品から街への向き
void lampLight(vec3 p, vec3 n, vec3 v, float rough, vec2 turn, out vec3 diffuse, out vec3 spec){
  diffuse=spec=vec3(0.0); int row=int(floor(vSet+0.5)); if(row<0) return;
  for(int i=0;i<${PER_SET};i++){
    vec4 a=texelFetch(uLamps,ivec2(i*${STRIDE},row),0); if(a.w<=0.0) break;
    vec4 b=texelFetch(uLamps,ivec2(i*${STRIDE}+1,row),0);
    vec3 d=p-a.xyz; float d2=dot(d,d); vec3 l=-d*inversesqrt(d2+1e-6); float c=-dot(l,b.xyz); if(c<b.w) continue;
    float nl=dot(n,l); if(nl<=0.0) continue;
    vec4 k=texelFetch(uLamps,ivec2(i*${STRIDE}+2,row),0);
    float e=a.w*2.7/(0.9+d2)*smoothstep(b.w,k.z,c)*lampShade(d,b.xyz,k.x,k.y); if(e<=0.0) continue;
    // 1 灯ずつ、向きの狂い・硝子の汚れ・球の古さで明るさと色が違う
    vec2 at=vWorld.xz+vec2(-turn.x*d.x-turn.y*d.z,turn.y*d.x-turn.x*d.z); vec4 age=texture2D(uNoise,at*0.0731+a.y*0.013);
    e*=mix(0.42,1.45,smoothstep(0.32,0.66,age.y)); vec3 tone=mix(mix(vec3(1.0,0.48,0.165),vec3(1.0,0.59,0.265),smoothstep(0.3,0.7,age.x)),vec3(1.0,0.79,0.54),k.w);
    diffuse+=tone*e*nl; spec+=tone*e*glint(n,v,l,rough);
  }
}
`;
