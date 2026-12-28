// 素材の絵（色・法線・粗さ・くぼみの陰）を、起動時に GPU で 1 度だけ焼く。
// 画素ごとに毎回計算しないのは、斜めから見た煉瓦や石がちらつくため。絵にしておけば縮小画像と異方性フィルターが効く。
// どの絵も四辺がつながる。写真や PLATEAU の航空写真は使わない（昼の影が焼き込まれていて夜景に合わない）
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { HASH, pass, screenMaterial } from "./kit.js";

const TILE_NOISE = /* glsl */ `
${HASH}
float tn(vec2 p, vec2 n, float s){
  vec2 i=floor(p), f=p-i; f=f*f*(3.0-2.0*f);
  #define TC(X,Y) hash(vec3(mod(i+vec2(X,Y),n),s)).x
  return mix(mix(TC(0,0),TC(1,0),f.x),mix(TC(0,1),TC(1,1),f.x),f.y);
}
float tfbm(vec2 uv, vec2 n, float s){ float a=0.5,v=0.0; for(int i=0;i<5;i++){ v+=a*tn(uv*n,n,s+float(i)*17.0); n*=2.0; a*=0.5; } return v/0.96875; }
// 花崗岩の粒。x 黒雲母 / y 長石 / z ざらつき
vec3 grain(vec2 uv, float n, float s){
  float a=tn(uv*n,vec2(n),s), b=tn(uv*n*0.61+0.5,vec2(floor(n*0.61)),s+3.0);
  return vec3(smoothstep(0.70,0.86,a),smoothstep(0.62,0.90,b),tn(uv*n*2.0,vec2(n*2.0),s+5.0));
}
// 目地で区切った板。戻り値は目地の縁までの距離 m。id は板の番号、f は板の中の位置 m
float slabs(vec2 m, vec2 size, vec2 count, out vec2 id, out vec2 f){
  vec2 g=m/size; float row=floor(g.y); g.x+=0.5*mod(row,2.0);
  id=vec2(mod(floor(g.x),count.x),mod(row,count.y)); f=fract(g)*size;
  vec2 e=min(f,size-f); return min(e.x,e.y);
}
`;

// tile: 1 枚が受け持つ大きさ m。surf は 位置 m と uv から、高さ m・色（線形）・粗さを返す
const KINDS = {
  // 煉瓦。焼きむら・欠け・1 個ずつの傾きと、引っ込んだ目地
  brick: { size: 2048, tile: [2.88, 2.88], bump: 1.5, glsl: `
    vec2 id,f; vec2 S=vec2(0.36,0.12);
    float e=slabs(m,S,vec2(8.0,24.0),id,f)+(tn(uv*96.0,vec2(96.0),3.0)-0.5)*0.007-0.0065;
    vec3 k=hash(vec3(id,7.0)), k2=hash(vec3(id,8.0));
    float body=smoothstep(0.0,0.010,e), grit=tfbm(uv,vec2(90.0),5.0), pit=smoothstep(0.66,0.84,tn(uv*230.0,vec2(230.0),9.0));
    h=body*(0.0125+0.005*(k.x-0.5)+(f.x/S.x-0.5)*(k.y-0.5)*0.009+(f.y/S.y-0.5)*(k.z-0.5)*0.007-pit*0.003)+grit*0.0035;
    vec3 fire=mix(vec3(0.40,0.095,0.050),vec3(0.52,0.150,0.070),k2.x);
    fire=mix(fire,vec3(0.205,0.060,0.045),step(0.80,k2.y)*(0.55+0.45*k2.z));
    fire=mix(fire,vec3(0.50,0.235,0.135),step(k2.y,0.09)*0.7);
    fire*=0.74+0.52*grit; fire*=1.0-0.35*pit;
    vec3 mortar=vec3(0.36,0.305,0.255)*(0.70+0.5*grit);
    a=mix(mortar,fire,body); r=mix(0.95,0.62+0.22*grit+0.10*(k.x-0.5),body);` },
  // 白い花崗岩。帯・窓枠・庇
  stone: { size: 2048, tile: [2.4, 2.4], bump: 1.0, glsl: `
    vec2 id,f; float e=slabs(m,vec2(1.2,0.6),vec2(2.0,4.0),id,f); vec3 k=hash(vec3(id,11.0)), g=grain(uv,300.0,21.0);
    float body=smoothstep(0.0015,0.009,e), wear=tfbm(uv,vec2(7.0),23.0), chisel=tfbm(uv,vec2(70.0,46.0),27.0);
    h=body*0.007+chisel*0.0055+g.z*0.0012;
    a=vec3(0.80,0.74,0.65)*(0.88+0.20*k.x)*(0.76+0.46*wear);
    a=mix(a,vec3(0.16,0.145,0.13),g.x*0.55); a=mix(a,vec3(0.86,0.80,0.72),g.y*0.35);
    a*=mix(0.42,1.0,body); r=0.52+0.26*chisel+0.10*wear;` },
  // 屋根の縁・リブ・庇の金属。黒ずんだ銅と鉛の板で、角だけが擦れて光る
  metal: { size: 1024, tile: [4.8, 4.8], bump: 0.8, glsl: `
    vec2 g=m/vec2(0.6,1.2); float col=floor(g.x); g.y+=0.5*mod(col,2.0); vec2 id=vec2(mod(col,8.0),mod(floor(g.y),4.0)), f=fract(g);
    vec3 k=hash(vec3(id,17.0)); float sx=min(f.x,1.0-f.x)*0.6, seam=1.0-smoothstep(0.010,0.024,sx), lap=1.0-smoothstep(0.0,0.03,f.y*1.2);
    float dent=tfbm(uv,vec2(18.0,12.0),31.0), fine=tfbm(uv,vec2(90.0),33.0), run=tfbm(uv,vec2(56.0,4.0),37.0);
    h=seam*0.022+dent*0.020+(k.x-0.5)*0.004-lap*0.008+fine*0.002;
    a=mix(vec3(0.050,0.044,0.040),vec3(0.115,0.098,0.082),smoothstep(0.35,0.65,run*0.6+k.y*0.4))*(0.7+0.6*fine)*(1.0-0.5*lap); r=0.40+0.26*run+0.08*(k.z-0.5);` },
  // 天然スレートの屋根。下の端が上の段に重なる。1 枚ごとの厚み・欠け・濃さの差が、下からの光で段々に光る
  slate: { size: 2048, tile: [4.4, 4.08], bump: 1.7, glsl: `
    vec2 g=m/vec2(0.275,0.255); float row=floor(g.y); g.x+=0.5*mod(row,2.0); vec2 id=vec2(mod(floor(g.x),16.0),mod(row,16.0)), f=fract(g);
    vec3 k=hash(vec3(id,13.0)), k2=hash(vec3(id,14.0)); float sx=min(f.x,1.0-f.x)*0.275; float chip=(tn(uv*140.0,vec2(140.0),43.0)-0.5)*0.05;
    float gap=1.0-smoothstep(0.003,0.010,sx), edge=1.0-smoothstep(0.0,0.07,f.y+chip+0.04*(k2.x-0.5)), fine=tfbm(uv,vec2(60.0,24.0),41.0);
    h=(1.0-f.y)*0.017+k.x*0.009+(f.x-0.5)*(k2.y-0.5)*0.010+fine*0.005-gap*0.012-edge*0.016;
    a=mix(vec3(0.030,0.032,0.037),vec3(0.082,0.083,0.088),k.y*0.65+0.35*fine); a=mix(a,vec3(0.070,0.058,0.055),step(0.84,k.z)*0.7);
    a*=(1.0-0.6*gap)*(1.0-0.6*edge); r=0.40+0.30*fine+0.12*(k.x-0.5);` },
  // 御影石の舗装。板の傾き・角の欠け・磨り減り
  paving: { size: 2048, tile: [4.8, 4.8], bump: 1.3, glsl: `
    vec2 id,f; vec2 S=vec2(0.8,0.6); float e=slabs(m,S,vec2(6.0,8.0),id,f)+(tn(uv*150.0,vec2(150.0),51.0)-0.5)*0.008;
    vec3 k=hash(vec3(id,53.0)), g=grain(uv,420.0,55.0); float body=smoothstep(0.004,0.017,e), wear=tfbm(uv,vec2(9.0),57.0), rub=tfbm(uv,vec2(120.0),59.0);
    h=body*(0.012+(f.x/S.x-0.5)*(k.x-0.5)*0.012+(f.y/S.y-0.5)*(k.y-0.5)*0.010)+rub*0.0042+g.z*0.0010;
    a=vec3(0.205,0.198,0.190)*(0.70+0.62*k.z)*(0.72+0.52*wear);
    a=mix(a,vec3(0.050,0.050,0.052),g.x*0.60); a=mix(a,vec3(0.36,0.345,0.325),g.y*0.42);
    a*=mix(0.30,1.0,body); r=mix(0.95,0.60+0.30*rub-0.12*wear,body);` },
  // アスファルト。骨材の粒と、わだち・補修の跡
  asphalt: { size: 1024, tile: [2.4, 2.4], bump: 1.0, glsl: `
    float n=120.0; vec2 q=uv*n, i=floor(q); float d=9.0, who=0.0;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 c=i+vec2(x,y); vec3 k=hash(vec3(mod(c,n),61.0)); float l=length(c+0.15+0.7*k.xy-q); if(l<d){ d=l; who=k.z; } }
    float stone=smoothstep(0.62,0.22,d), wear=tfbm(uv,vec2(5.0),63.0);
    h=stone*(0.0035+0.003*who)+tfbm(uv,vec2(60.0),65.0)*0.0025;
    a=mix(vec3(0.020,0.020,0.022),mix(vec3(0.055,0.055,0.060),vec3(0.115,0.110,0.105),who*who),stone)*(0.75+0.5*wear); r=0.88-0.16*stone;` },
};

// noise は、汚れ・雨だれ・揺らぎに使い回す 4 枚のむら。x 大きなうねり / y 中くらい / z 縦に流れる雨だれ / w 細かい
const NOISE_MAP = "gl_FragColor=vec4(tfbm(vUv,vec2(7.0),71.0),tfbm(vUv,vec2(31.0),73.0),tfbm(vUv,vec2(48.0,3.0),75.0),tfbm(vUv,vec2(110.0),77.0));";

function texture(size, type, anisotropy) {
  const target = new THREE.WebGLRenderTarget(size, size, {
    type, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy,
  });
  return target;
}

export function createSurfaces(renderer) {
  const anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const uniforms = {};
  const noise = texture(1024, THREE.HalfFloatType, 4);
  pass(renderer, screenMaterial({}, `varying vec2 vUv; ${TILE_NOISE} void main(){ ${NOISE_MAP} }`), noise);
  uniforms.uNoise = { value: noise.texture };
  for (const [name, { size, tile, bump, glsl }] of Object.entries(KINDS)) {
    const surf = `varying vec2 vUv; ${TILE_NOISE}
      const vec2 TILE=vec2(${tile.map((x) => x.toFixed(3)).join(",")});
      void surf(vec2 uv, out float h, out vec3 a, out float r){ vec2 m=uv*TILE; ${glsl} }`;
    const height = texture(size, THREE.HalfFloatType, 1);
    pass(renderer, screenMaterial({}, `${surf} void main(){ float h,r; vec3 a; surf(vUv,h,a,r); gl_FragColor=vec4(h*100.0,r,0.0,1.0); }`), height);
    const albedo = texture(size, THREE.UnsignedByteType, anisotropy);
    const relief = texture(size, THREE.UnsignedByteType, anisotropy);
    const uHeight = { value: height.texture };
    // 8 ビットに暗い色を収めるため、色は平方根で持つ。w は、周りより低いところほど暗い陰
    pass(renderer, screenMaterial({ uHeight }, `${surf} uniform sampler2D uHeight;
      void main(){ float h,r; vec3 a; surf(vUv,h,a,r); float o=0.0; for(int i=2;i<=5;i++) o+=max(textureLod(uHeight,vUv,float(i)).r-h*100.0,0.0);
        gl_FragColor=vec4(sqrt(clamp(a,0.0,1.0)),clamp(1.0-o*0.24,0.15,1.0)); }`), albedo);
    // xy 法線 / z 粗さ / w 高さ
    pass(renderer, screenMaterial({ uHeight }, `varying vec2 vUv; uniform sampler2D uHeight;
      void main(){ vec2 t=vec2(1.0/${size.toFixed(1)},0.0); vec2 m=vec2(${(200 / size).toFixed(6)})*vec2(${tile.map((x) => x.toFixed(3)).join(",")});
        float x0=textureLod(uHeight,vUv-t.xy,0.0).r, x1=textureLod(uHeight,vUv+t.xy,0.0).r, y0=textureLod(uHeight,vUv-t.yx,0.0).r, y1=textureLod(uHeight,vUv+t.yx,0.0).r;
        vec3 n=normalize(vec3(vec2(x0-x1,y0-y1)/m*${bump.toFixed(2)},1.0)); vec2 c=textureLod(uHeight,vUv,0.0).rg;
        gl_FragColor=vec4(n.xy*0.5+0.5,c.g,clamp(c.r*0.25,0.0,1.0)); }`), relief);
    height.dispose();
    const key = name[0].toUpperCase() + name.slice(1);
    uniforms[`u${key}A`] = { value: albedo.texture };
    uniforms[`u${key}N`] = { value: relief.texture };
  }
  return uniforms;
}

// 使う側の GLSL。素材の名前を渡すと、その分の宣言と取り出し方を返す
export const surfaceGlsl = (...names) => /* glsl */ `
uniform sampler2D uNoise;
struct Surface { vec3 albedo; vec2 n; float rough; float ao; float height; };
Surface readSurface(sampler2D A, sampler2D N, vec2 uv){
  vec4 a=texture2D(A,uv), n=texture2D(N,uv);
  return Surface(a.rgb*a.rgb,n.xy*2.0-1.0,n.z,a.w,n.w);
}
Surface mixSurface(Surface a, Surface b, float k){ return Surface(mix(a.albedo,b.albedo,k),mix(a.n,b.n,k),mix(a.rough,b.rough,k),mix(a.ao,b.ao,k),mix(a.height,b.height,k)); }
${names.map((name) => {
  const key = name[0].toUpperCase() + name.slice(1);
  return `uniform sampler2D u${key}A, u${key}N; Surface ${name}At(vec2 m){ return readSurface(u${key}A,u${key}N,m/vec2(${KINDS[name].tile.map((x) => x.toFixed(3)).join(",")})); }`;
}).join("\n")}
`;
