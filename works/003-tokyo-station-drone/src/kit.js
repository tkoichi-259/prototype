// 描画の部品: 全画面の処理、形を 1 つのメッシュにまとめる組み立て器、夜の大気、光の粒
import * as THREE from "../../../shared/lib/three/three.module.min.js";

const quadScene = new THREE.Scene();
const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
quad.frustumCulled = false;
quadScene.add(quad);

export function pass(renderer, material, target) {
  quad.material = material;
  renderer.setRenderTarget(target);
  renderer.render(quadScene, quadCamera);
}

export function screenMaterial(uniforms, fragmentShader, extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms, fragmentShader, depthTest: false, depthWrite: false,
    vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }",
    ...extra,
  });
}

// 夜空と地平の明るみ、遠くほど沈む空気。すべての材質が同じ色へ溶けるように 1 か所に置く
export const AIR = /* glsl */ `
vec3 haze(vec3 d){
  float h=max(d.y,0.0);
  // 光害をうっすら帯びた暗い灰色。青へは寄せない
  vec3 c=mix(vec3(0.0270,0.0250,0.0258),vec3(0.0255,0.0238,0.0252),smoothstep(0.02,0.70,h));
  c+=vec3(0.0150,0.0112,0.0082)*exp(-h*9.0)*(0.8+0.25*d.x-0.2*d.z);
  return c;
}
float airDepth(vec3 p){
  float d=distance(p,cameraPosition);
  float y=0.5*(max(p.y,0.0)+abs(cameraPosition.y));
  return d*0.00042*exp(-y/170.0)+max(d-500.0,0.0)*0.0006;
}
vec3 air(vec3 c, vec3 p){
  vec3 v=p-cameraPosition;
  v.y=max(v.y,0.0);
  return mix(haze(normalize(v))*0.85,c,exp(-airDepth(p)));
}
`;

// ずれのない擬似乱数（浮動小数の sin は GPU ごとに値が変わる）
export const HASH = /* glsl */ `
uvec3 pcg(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v; }
vec3 hash(vec3 p){ return vec3(pcg(uvec3(ivec3(floor(p))+32768)))*(1.0/4294967295.0); }
// 周期 1 の帯。画素より細かくなったら平均の濃さへ溶かし、ちらつきを防ぐ
float stripe(float x, float width){
  float w=max(fwidth(x),1e-4); float f=abs(fract(x)-0.5)*2.0;
  float s=1.0-smoothstep(width-w,width+w,1.0-f);
  return mix(s,width,smoothstep(0.35,1.0,w));
}
`;

// 物理に沿った反射。環境光は environment.js が作る絵から、粗さに応じたぼけ具合で取り出す。AIR の後に置く
export const PBR = /* glsl */ `
uniform samplerCube uEnv; uniform float uEnvLod;
vec3 envAt(vec3 d, float rough){ float r=clamp(rough,0.0,1.0); return textureLod(uEnv,d,uEnvLod*r*(2.0-r)).rgb; }
// 分割和の近似（Karis）。絵を 1 枚増やさずに済む
vec3 envSpecular(vec3 f0, float rough, float nv){
  vec4 r=rough*vec4(-1.0,-0.0275,-0.572,0.022)+vec4(1.0,0.0425,1.04,-0.04);
  float a=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y; vec2 k=vec2(-1.04,1.04)*a+r.zw; return f0*k.x+k.y;
}
// 灯り 1 つぶんの照り（GGX）。フレネルは掛けない
float glint(vec3 n, vec3 v, vec3 l, float rough){
  vec3 h=normalize(v+l); float a=max(rough*rough,0.02), a2=a*a, nh=max(dot(n,h),0.0), nl=max(dot(n,l),0.0), nv=abs(dot(n,v))+1e-3;
  float d=nh*nh*(a2-1.0)+1.0; return min(a2/(3.14159*d*d)*0.5/mix(2.0*nl*nv,nl+nv,a)*nl,24.0);
}
vec3 ambient(vec3 albedo, vec3 n, vec3 v, float rough, float metal, float ao){
  float nv=clamp(dot(n,v),0.0,1.0); vec3 r=reflect(-v,n);
  return envAt(n,1.0)*albedo*(1.0-metal)*ao+envAt(r,rough)*envSpecular(mix(vec3(0.04),albedo,metal),rough,nv)*mix(ao,1.0,0.25);
}
`;

const FLOATS = 18;
const v = new THREE.Vector3();
const nv = new THREE.Vector3();
const normalMatrix = new THREE.Matrix3();

// 位置・法線のほかに「壁から見た座標」を頂点へ持たせる。壁のどこにいるかが分かるので、
// 足元から照らす光や煉瓦の目地を、向きの違う壁でも同じ式で描ける
export class Builder {
  constructor() {
    this.data = new Float32Array(FLOATS * 256);
    this.length = 0;
  }

  // 頂点が 100 万を超えるので、普通の配列ではなく型付き配列を倍々に広げる
  push(...values) {
    if (this.length + values.length > this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    this.data.set(values, this.length);
    this.length += values.length;
  }

  // どの投光器の組で照らすか（station-lights.js の番号）。組み上げた部品の全頂点へ書く
  lit(set) {
    for (let i = FLOATS - 1; i < this.length; i += FLOATS) this.data[i] = set;
    return this;
  }

  // 頂点を 1 つ足す。w は柱の間隔（光の並ぶ間隔）
  vertex(p, n, uv, mat, w) {
    this.push(p[0], p[1], p[2], n[0], n[1], n[2], p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], uv[2], mat, w, -1);
  }

  quad(a, b, c, d, mat, w = 5, uvs = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], normals = null) {
    v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    nv.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    if (nv.lengthSq() < 1e-9) nv.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    v.cross(nv).normalize();
    const flat = [v.x, v.y, v.z];
    const points = [a, b, c, d];
    for (const i of [0, 1, 2, 0, 2, 3]) this.vertex(points[i], normals ? normals[i] : flat, uvs[i], mat, w);
  }

  box(x0, x1, y0, y1, z0, z1, mat, w = 5) {
    const q = (a, b, c, d) => this.quad(a, b, c, d, mat, w);
    q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  }

  // Three.js の形を足す。dz だけ奥へずらす。uvOf(x, y) が板ごとの座標を返す
  shape(geometry, mat, w = 5, dz = 0, uvOf = null) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const { position: p, normal: n } = g.attributes;
    for (let i = 0; i < p.count; i++) {
      const at = [p.getX(i), p.getY(i), p.getZ(i) + dz];
      this.vertex(at, [n.getX(i), n.getY(i), n.getZ(i)], uvOf ? uvOf(at[0], at[1]) : [0, 0, 0], mat, w);
    }
  }

  // 別の組み立て器の形を、行列で置く。壁から見た座標は置く前の値のまま残す。seed で窓ごとの明かりを変える
  stamp(module, matrix, seed = 0) {
    const s = module.data;
    normalMatrix.getNormalMatrix(matrix);
    for (let i = 0; i < module.length; i += FLOATS) {
      v.set(s[i], s[i + 1], s[i + 2]).applyMatrix4(matrix);
      nv.set(s[i + 3], s[i + 4], s[i + 5]).applyMatrix3(normalMatrix).normalize();
      this.push(v.x, v.y, v.z, nv.x, nv.y, nv.z, s[i + 6], s[i + 7], s[i + 8], s[i + 9], s[i + 10], s[i + 11], s[i + 12], s[i + 13], s[i + 14] + seed, s[i + 15], s[i + 16], s[i + 17]);
    }
  }

  build() {
    const buffer = new THREE.InterleavedBuffer(this.data.slice(0, this.length), FLOATS);
    const g = new THREE.BufferGeometry();
    const add = (name, size, offset) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, size, offset));
    add("position", 3, 0);
    add("normal", 3, 3);
    add("aLocal", 3, 6);
    add("aLocalNormal", 3, 9);
    add("aUv", 3, 12);
    add("aMat", 1, 15);
    add("aWidth", 1, 16);
    add("aSet", 1, 17);
    return g;
  }
}

export const BUILDER_VERT = /* glsl */ `
attribute vec3 aLocal, aLocalNormal, aUv; attribute float aMat, aWidth, aSet;
varying vec3 vWorld, vNormal2, vLocal, vLocalNormal, vUv3; flat varying float vMat, vWidth, vSet;
void main(){
  vec4 w=modelMatrix*vec4(position,1.0);
  vWorld=w.xyz; vNormal2=mat3(modelMatrix)*normal; vLocal=aLocal; vLocalNormal=aLocalNormal; vUv3=aUv; vMat=aMat; vWidth=aWidth; vSet=aSet;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;
export const BUILDER_VARYINGS = "varying vec3 vWorld, vNormal2, vLocal, vLocalNormal, vUv3; flat varying float vMat, vWidth, vSet;";

// 光の粒。1 枚の描画が受け持つ時間のあいだに画面上を動いた軌跡を、線分として描く。
// 点のまま何枚も重ねると、速い場面で光が点線に割れて見えるため
export class Sprites {
  constructor(count, uniforms) {
    this.count = count;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const add = (name, size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
      g.setAttribute(name, a);
      return a;
    };
    this.pos = add("iPos", 3);
    this.vel = add("iVel", 3);
    this.col = add("iCol", 3);
    this.param = add("iParam", 4); // 半径 m / 最小の半径 px / 尾の長さ 秒 / 種類
    g.instanceCount = count;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms, vertexShader: SPRITE_VERT, fragmentShader: SPRITE_FRAG, side: THREE.DoubleSide,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.cursor = 0;
  }

  // kind 0 そのまま / 1 前照灯（前からだけ見える） / 2 尾灯 / 3 明滅する赤い灯 / 4 瞬く電飾
  push([x, y, z], [r, g, b], radius, { minPx = 0.7, trail = 0, kind = 0, velocity = [0, 0, 0] } = {}) {
    const i = this.cursor++;
    if (i >= this.count) throw new Error("光の粒の数が足りない");
    this.pos.setXYZ(i, x, y, z);
    this.vel.setXYZ(i, ...velocity);
    this.col.setXYZ(i, r, g, b);
    this.param.setXYZW(i, radius, minPx, trail, kind);
  }

  move(i, x, y, z, vx, vy, vz) {
    this.pos.setXYZ(i, x, y, z);
    this.vel.setXYZ(i, vx, vy, vz);
  }

  upload() {
    this.pos.needsUpdate = true;
    this.vel.needsUpdate = true;
  }
}

export function spriteUniforms() {
  return {
    uVP0: { value: new THREE.Matrix4() }, uVP1: { value: new THREE.Matrix4() },
    uDt: { value: new THREE.Vector2() }, uRes: { value: new THREE.Vector2(1920, 1080) },
    uPx: { value: 1 }, uTime: { value: 0 },
  };
}

const SPRITE_VERT = /* glsl */ `
attribute vec3 iPos, iVel, iCol; attribute vec4 iParam;
uniform mat4 uVP0, uVP1; uniform vec2 uDt, uRes; uniform float uPx, uTime;
varying vec3 vCol; varying vec2 vQ; flat varying vec2 vLen;
${AIR}
void main(){
  float kind=iParam.w;
  vec4 A=uVP0*vec4(iPos+iVel*(uDt.x-iParam.z),1.0), A0=uVP0*vec4(iPos+iVel*uDt.x,1.0), B=uVP1*vec4(iPos+iVel*uDt.y,1.0);
  gl_Position=vec4(2.0,2.0,2.0,1.0); vCol=vec3(0.0); vQ=vec2(0.0); vLen=vec2(0.0);
  const float N=0.35;
  if(A.w<N&&B.w<N) return;
  if(A.w<N) A=mix(A,B,(N-A.w)/(B.w-A.w)); else if(B.w<N) B=mix(B,A,(N-B.w)/(A.w-B.w));
  if(A0.w<N) A0=A;
  vec2 a=A.xy/A.w*0.5*uRes, b=B.xy/B.w*0.5*uRes, m=A0.xy/A0.w*0.5*uRes;
  vec2 d=b-a; float len=length(d); vec2 dir=len>1e-3?d/len:vec2(1.0,0.0);
  float s=position.y;
  float depth=mix(A.w,B.w,s);
  float real=iParam.x*uPx/depth;
  float r=clamp(real,iParam.y,260.0);
  float k=min(1.0,(real*real)/(r*r));
  // 動いて広がったぶん暗くする。車の尾は長時間露光に見せる演出なので薄めない
  k*=(2.0*r)/(2.0*r+min(length(b-m),len));
  float R=r*2.4;
  vec2 px=mix(a,b,s)+dir*(s*2.0-1.0)*R+vec2(-dir.y,dir.x)*position.x*R;
  vQ=vec2(s*len+(s*2.0-1.0)*R,position.x*R)/r; vLen=vec2(len/r,iParam.z>0.0?1.0:0.0);
  vec3 c=iCol;
  vec3 view=normalize(cameraPosition-iPos);
  if(kind>0.5&&kind<2.5){
    float f=dot(normalize(iVel+vec3(1e-5,0.0,0.0)),view)*(kind<1.5?1.0:-1.0);
    // 真上からは、路面で跳ねた光のぶんだけ見える
    c*=0.16*smoothstep(-0.35,0.0,f)+smoothstep(-0.12,0.45,f)*(kind<1.5?0.45+1.6*pow(max(f,0.0),12.0):1.0);
  } else if(kind>2.5&&kind<3.5){
    float ph=fract(iPos.x*0.137+iPos.z*0.071);
    c*=0.10+0.90*smoothstep(0.15,0.75,0.5+0.5*sin(6.2831853*(uTime/2.1+ph)));
  } else if(kind>3.5){
    float ph=fract(iPos.x*7.13+iPos.y*3.71+iPos.z*5.37);
    c*=0.82+0.30*sin(6.2831853*(uTime*(0.5+0.7*ph)+ph*9.0));
  }
  vCol=c*k*exp(-0.8*airDepth(iPos));
  // 光源そのものが壁に半分埋もれないよう、ほんの少し手前に置く
  float z=mix(A.z/A.w,B.z/B.w,s);
  gl_Position=vec4(px/(0.5*uRes),z-0.00002,1.0);
}`;
const SPRITE_FRAG = /* glsl */ `
varying vec3 vCol; varying vec2 vQ; flat varying vec2 vLen;
void main(){
  float a=clamp(vQ.x,0.0,vLen.x);
  float d2=(vQ.x-a)*(vQ.x-a)+vQ.y*vQ.y;
  float g=exp(-d2*1.5)-exp(-5.76*1.5);
  if(g<=0.0) discard;
  float tail=vLen.y>0.5?pow((a+0.6)/(vLen.x+0.6),1.7):1.0;
  gl_FragColor=vec4(vCol*g*tail,1.0);
}`;
