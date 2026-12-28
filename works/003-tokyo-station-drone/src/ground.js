// 空と、乾いた地面。地面は上下を反転して描いた街（反射の絵）を強くぼかし、低い角度でだけ鈍く照らせる
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { NOISE } from "../../../shared/shaders/noise.js";
import { AVENUE, CANOPIES, CROSSING, ROTARY, STREET, TREES, LAMPS } from "./layout.js";
import { BUSES, PINES, TAXI_ROW } from "./scatter.js";
import { ROAD_LAMPS } from "./traffic.js";
import { AIR, HASH, PBR } from "./kit.js";
import { surfaceGlsl } from "./textures.js";

export function createSky() {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: "varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.0); }",
    fragmentShader: `varying vec3 vDir; ${AIR} ${NOISE}
      void main(){
        vec3 d=normalize(vDir); vec3 c=haze(d);
        // 街の明かりを下から受ける薄い雲。座標を別のむらで歪め、濃い所と切れ目を大きく偏らせる
        if(d.y>0.004){
          vec2 q=d.xz/(d.y+0.22); vec2 w=vec2(fbm(vec3(q*0.55,3.0)),fbm(vec3(q*0.55+7.3,5.0)))-0.5;
          float big=fbm(vec3(q*0.42+w*0.9,8.0)), body=fbm(vec3(q*vec2(1.0,1.5)+w*2.4,2.0)), fine=fbm(vec3(q*vec2(3.4,4.6)+w*3.6,6.0));
          float cloud=smoothstep(0.42,0.70,body+0.55*(big-0.5)+0.16*(fine-0.5))*smoothstep(0.30,0.55,big);
          c+=(vec3(0.0780,0.0650,0.0595)*exp(-d.y*1.6)+vec3(0.0190,0.0168,0.0164))*cloud*(0.65+0.7*fine);
          c*=1.0-0.20*smoothstep(0.50,0.34,big);
        }
        gl_FragColor=vec4(c,1.0);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

// 街灯と足元灯が地面を照らす明るさを、上から見た 1 枚の絵にしておく（画素ごとに全部の灯りを足すと重い）
export function createSiteLight() {
  const [w, h] = [1536, 1536];
  const area = { x0: -700, z0: -800, x1: 700, z1: 600 };
  const cell = (area.x1 - area.x0) / w;
  const data = new Float32Array(w * h * 4);
  // 高さ y の灯りの真下が最も明るく、距離とともに急に落ちる。ガウス分布だと模型のような丸い染みになる
  const splat = (x, z, y, power, tint) => {
    const [cx, cz] = [(x - area.x0) / cell, (z - area.z0) / cell];
    const reach = Math.min(y * 8, 60);
    const r = reach / cell;
    for (let j = Math.max(0, Math.floor(cz - r)); j < Math.min(h, cz + r); j++) {
      for (let i = Math.max(0, Math.floor(cx - r)); i < Math.min(w, cx + r); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cz) * cell;
        const e = power * ((1 + (d / y) ** 2) ** -1.7 + 0.10 / (1 + (d / y / 2.5) ** 2)) * Math.max(0, 1 - d / reach);
        for (let k = 0; k < 3; k++) data[(j * w + i) * 4 + k] += e * tint[k];
      }
    }
  };
  const age = (x, z) => 0.55 + 0.9 * Math.abs(Math.sin(x * 12.9 + z * 7.3)); // 灯りごとの明るさの差
  for (const t of TREES) if (t.lit > 0.2) splat(t.x, t.z, 1.6, 0.34 * t.lit, [1, 0.82, 0.58]);
  for (const p of PINES) splat(p.x, p.z + 1, 1.4, 0.5, [1, 0.80, 0.54]);
  for (const [x, z, y] of LAMPS) splat(x, z, y, 1.35 * age(x, z), [1, 0.80, 0.55]);
  for (const c of CANOPIES) splat(c.x, (c.z0 + c.z1) / 2, 3.2, 1.7, [1, 0.88, 0.68]);
  for (const b of BUSES) splat(b.x, b.z, 2.6, 0.24, [0.9, 0.95, 1]);
  ROAD_LAMPS.forEach(([x, z], i) => splat(x, z, 9, 1.6 * age(x, z), i % 3 ? [0.92, 0.95, 1] : [1, 0.78, 0.5]));
  for (let i = 0; i < w * h; i++) data[i * 4 + 3] = 1;
  // 32 ビットの絵を補間できない GPU があるので 16 ビットにする
  const half = Uint16Array.from(data, (x) => THREE.DataUtils.toHalfFloat(Math.min(x, 60)));
  const texture = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// 地面の高さに届く光。人・車・小物も同じ式で照らし、立っている場所と明るさを合わせる
export const SITE_LIGHT = /* glsl */ `
uniform sampler2D uLights;
vec3 lampsAt(vec2 p){ vec2 m=(p-vec2(-700.0,-800.0))/1400.0; return m.x>0.0&&m.x<1.0&&m.y>0.0&&m.y<1.0?texture2D(uLights,m).rgb:vec3(0.0); }
// 駅舎の壁が照り返す暖色。壁ぎわは強く、数 m で急に落ちる
vec3 facadeAt(vec2 p){
  if(p.y<-0.5) return vec3(0.0);
  float z=max(p.y-1.0,0.0), side=smoothstep(170.0,120.0,abs(p.x)), mid=1.0+0.9*exp(-p.x*p.x/220.0);
  return (vec3(1.0,0.62,0.32)*0.75*exp(-z/4.5)+vec3(1.0,0.66,0.38)*0.17*mid*exp(-z/24.0)+vec3(1.0,0.72,0.46)*0.045*exp(-z/90.0))*side;
}
`;

const n = (x) => x.toFixed(2);

export function createGround(uniforms, shared) {
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, ...shared },
    vertexShader: "varying vec3 vWorld; void main(){ vWorld=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }",
    fragmentShader: `varying vec3 vWorld;
      uniform sampler2D uMirror; uniform mat4 uMirrorVP; uniform vec2 uUp; uniform float uSeed;
      ${AIR} ${NOISE} ${HASH} ${PBR} ${surfaceGlsl("paving", "asphalt")} ${SITE_LIGHT}
      float roundBox(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.0))+min(max(q.x,q.y),0.0)-r; }
      float soft(float d, float w){ return 1.0-smoothstep(-w,w,d); }
      float box2(vec2 p, vec2 c, vec2 h){ vec2 q=abs(p-c)-h; return max(q.x,q.y); }
      void main(){
        vec2 p=vWorld.xz; float w=max(fwidth(p.x)+fwidth(p.y),0.002)*0.5;
        vec2 a=vec2(p.x-${n(AVENUE)},p.y); float s=p.y-${n(STREET)}, ax=abs(a.x);
        // 車道
        float ring=abs(roundBox(vec2(abs(p.x)-${n(ROTARY.x)},p.y-${n(ROTARY.z)}),vec2(${n(ROTARY.hw)},${n(ROTARY.hd)}),${n(ROTARY.r)}))-5.0;
        float street=abs(s)-10.0;
        float lanes=max(abs(ax-22.5)-6.0,-s);
        float cross1=max(abs(p.y-${n((CROSSING[0] + CROSSING[1]) / 2)})-6.0,-1.0);
        float outer=abs(p.y-348.0)-17.0;
        float link=max(abs(abs(p.x)-${n(ROTARY.x)})-6.5,max(${n(ROTARY.z + ROTARY.hd)}-p.y,s));
        // バスの停まる帯と、タクシーの列
        float bay=roundBox(vec2(abs(p.x)-${n(ROTARY.x)},p.y-74.6),vec2(28.0,2.4),1.2);
        float rank_=roundBox(vec2(abs(p.x)-${n((TAXI_ROW.x0 + TAXI_ROW.x1) / 2)},p.y-${n(TAXI_ROW.z)}),vec2(${n((TAXI_ROW.x1 - TAXI_ROW.x0) / 2 + 4)},2.2),1.0);
        float road=min(min(min(ring,street),min(lanes,cross1)),min(min(outer,link),min(bay,rank_)));
        // 通りの向こうは皇居の側。行幸通りの正面だけ石畳が続き、その外は暗い緑地
        float beyond=step(366.0,p.y), palace=beyond*(1.0-soft(ax-44.0,w)*step(p.y,470.0));
        float back=step(p.y,-20.0);
        float far=min(smoothstep(260.0,320.0,abs(p.x))+back,1.0);
        float asphalt=max(soft(road,w),far)*(1.0-beyond);
        // 御影石の舗装。大判の石が並ぶ中央の道は、向きを変え、石の色をまとまりごとに変える
        float axis=soft(abs(p.x)-19.0,w)*step(0.0,p.y)*step(p.y,106.0);
        vec4 stain=texture2D(uNoise,p/93.0), spot=texture2D(uNoise,p/27.0+0.37), wide=texture2D(uNoise,p/310.0+0.11);
        Surface slab=mixSurface(pavingAt(p),pavingAt(p.yx*0.62),axis);
        vec3 lay=hash(vec3(floor(p/vec2(2.4,1.2)),31.0)), field=hash(vec3(floor(p/vec2(9.6,4.8)),33.0));
        vec3 stone=slab.albedo*mix(vec3(0.72,0.71,0.70),vec3(0.90,0.86,0.80),axis)*(0.60+0.75*spot.y)*mix(0.74,1.20,lay.x*0.55+field.x*0.45);
        // 靴とタイヤの擦れ、ガムや油の染み
        stone*=1.0-0.45*smoothstep(0.56,0.70,stain.x)*(0.5+spot.x); stone*=1.0-0.5*smoothstep(0.80,0.86,texture2D(uNoise,p/6.3).w);
        float grid=max(stripe(p.x/9.5,0.055),stripe(p.y/9.5,0.055));
        stone=mix(stone,vec3(0.034,0.034,0.036)*(0.5+slab.ao),grid*axis*0.75);
        // 芝。冬なので枯れ色が勝つ
        float rim=-roundBox(vec2(abs(p.x)-${n(ROTARY.x)},p.y-${n(ROTARY.z)}),vec2(${n(ROTARY.hw - 7)},${n(ROTARY.hd - 7)}),8.0), lawn=soft(-rim,w*2.0);
        float grass=fbm(vec3(p*3.1,4.0)), hedge=smoothstep(0.0,0.3,rim)*smoothstep(2.6,2.2,rim);
        vec3 turf=mix(vec3(0.085,0.095,0.042),vec3(0.190,0.155,0.080),smoothstep(0.40,0.60,spot.y))*(0.30+1.4*grass);
        turf=mix(turf,vec3(0.018,0.028,0.014)*(0.2+4.8*spot.w*grass),hedge);
        stone=mix(stone,turf,lawn);
        // アスファルト。継ぎ当て・わだち・油・細かなひび
        Surface coarse=asphaltAt(p);
        vec3 patch_=hash(vec3(floor((p+vec2(3.0,1.0))/vec2(13.0,7.0)),5.0)); float seam=max(stripe((p.x+3.0)/13.0,0.006),stripe((p.y+1.0)/7.0,0.010))*step(0.6,patch_.x);
        float wheel=street<0.0?smoothstep(0.35,0.9,abs(sin((abs(s)-1.0)*1.309))):0.5;
        vec3 tar=coarse.albedo*(0.55+0.85*spot.x)*mix(0.78,1.18,wide.x)*mix(1.0,0.62,step(0.74,patch_.x))*mix(0.86,1.12,wheel);
        float crack=smoothstep(0.030,0.0,abs(texture2D(uNoise,p/41.0).y-0.5))*smoothstep(0.52,0.62,stain.y); tar*=(1.0-0.45*crack)*(1.0-0.6*seam);
        Surface top_=mixSurface(slab,coarse,asphalt); top_.n*=1.0-0.6*lawn;
        // 縁石。車道より少し高い白っぽい石と、際の影
        float kerb=(soft(abs(road-0.13)-0.12,w))*(1.0-beyond)*(1.0-far), joint=1.0-0.6*stripe((p.x+p.y)/1.0,0.03);
        vec3 albedo=mix(stone,tar,asphalt); albedo=mix(albedo,vec3(0.27,0.26,0.245)*(0.6+0.7*spot.w)*joint,kerb*0.9);
        albedo*=1.0-0.65*soft(abs(road+0.10)-0.10,w)*(1.0-far)*(1.0-beyond);
        // 点字ブロック
        float tactile=soft(abs(road-1.5)-0.15,w)*step(p.y,136.0)*step(60.0,p.y)*(1.0-lawn)*(1.0-far); albedo=mix(albedo,vec3(0.23,0.165,0.040)*(0.5+0.9*spot.w),tactile*0.85);
        // 線。交差点の中と横断歩道には引かない
        float mark=0.0, walk=0.0;
        float inA=soft(abs(ax-0.0)-8.0,w)*soft(abs(s)-9.2,w), nearA=step(ax,12.5)*step(abs(s),10.0);
        float inB=soft(abs(ax-22.5)-5.4,w)*soft(abs(s-15.0)-2.0,w), inC=soft(abs(abs(p.x)-${n(ROTARY.x)})-5.8,w)*soft(abs(p.y-100.0)-1.9,w);
        walk=max(inA*stripe(s/0.92,0.47),max(inB*stripe(a.x/0.92,0.47),inC*stripe(p.x/0.92,0.47)));
        float open=1.0-max(step(ax,30.5)*step(abs(s),10.0),step(abs(abs(p.x)-${n(ROTARY.x)}),8.0)*step(s,0.0)*step(-12.0,s));
        mark=max(mark,step(road,-0.5)*soft(abs(road+0.55)-0.075,w)*open);
        mark=max(mark,(soft(abs(s-0.17)-0.06,w)+soft(abs(s+0.17)-0.06,w))*open);
        mark=max(mark,soft(abs(abs(s)-4.9)-0.07,w)*step(0.55,fract(p.x/10.0))*open);
        mark=max(mark,soft(abs(ax-22.5)-0.07,w)*step(0.5,fract(p.y/10.0))*step(20.0,s)*step(p.y,330.0));
        // 停止線
        mark=max(mark,soft(abs(ax-11.2)-0.22,w)*soft(abs(s)-9.4,w)); mark=max(mark,soft(abs(ax-22.5)-5.4,w)*soft(abs(s-18.6)-0.22,w));
        // 導流帯。先の細る縁取りと、斜めの太い帯
        vec2 z=vec2(ax-31.0,s); float taper=2.1*smoothstep(0.0,17.0,z.x)*step(z.x,29.0), zone=max(abs(z.y)-taper,max(-z.x,z.x-29.0));
        mark=mix(mark,max(soft(abs(zone+0.10)-0.09,w),step(zone,-0.1)*stripe((z.x-z.y*1.35)/3.4,0.24)),soft(zone,w)*step(0.0,z.x));
        vec2 y=vec2(ax-22.5,s-24.5); float tz=max(abs(y.x)-1.1*(1.0-smoothstep(-3.5,14.0,y.y)),max(-3.5-y.y,y.y-14.0));
        mark=max(mark,max(soft(abs(tz+0.08)-0.07,w),step(tz,-0.08)*stripe((y.y+abs(y.x)*1.2)/1.7,0.28)));
        // 塗りは擦れて、骨材の頭だけが抜ける
        float worn=smoothstep(0.24,0.52,spot.w*0.7+coarse.ao*0.35)*mix(0.55,1.0,smoothstep(0.36,0.60,stain.y));
        albedo=mix(albedo,vec3(0.40,0.395,0.38)*(0.65+0.5*coarse.ao),clamp(max(mark,walk),0.0,1.0)*asphalt*worn*(1.0-far)*0.92);
        // マンホール
        vec2 lid=p/vec2(17.0,13.0); vec3 lk=hash(vec3(floor(lid),71.0)); float lr=length((fract(lid)-0.2-0.6*lk.xy)*vec2(17.0,13.0));
        float iron=soft(lr-0.33,w)*step(0.55,lk.z)*(1.0-lawn)*(1.0-far); albedo=mix(albedo,vec3(0.045,0.043,0.040)*(0.6+0.8*stripe(p.x/0.09,0.5)),iron); albedo*=1.0-0.7*soft(abs(lr-0.35)-0.02,w)*step(0.55,lk.z)*(1.0-far);
        // 遠くの街区の通り
        albedo=mix(albedo,vec3(0.007,0.010,0.008),palace);

        // 光
        float zf=max(p.y-1.0,0.0);
        vec3 lamps=lampsAt(p), wall=facadeAt(p);
        // 壁ぎわは投光器の並びに合わせて、明るい所と暗い所が交互に来る
        wall*=mix(1.0,0.35+1.3*texture2D(uNoise,vec2(p.x/37.0,0.3)).y,exp(-zf/9.0));
        vec3 light=vec3(0.046,0.045,0.047)*mix(0.7,1.3,wide.x)+wall+lamps; vec2 toward=vec2(0.0,-0.55*exp(-zf/30.0));
        vec2 q=vec2(1.4,0.0); toward+=vec2(lampsAt(p+q.xy).g-lampsAt(p-q.xy).g,lampsAt(p+q.yx).g-lampsAt(p-q.yx).g)*2.6/(lamps.g+0.05);
        light+=vec3(1.0,0.76,0.50)*far*(0.02+0.22*pow(vnoise(vec3(p*0.045,8.0)),3.0))*(1.0-palace);
        vec3 v=cameraPosition-vWorld; float dist=length(v); v/=dist;
        float rough=clamp(top_.rough*mix(1.0,0.82,smoothstep(0.52,0.66,stain.x)*(1.0-asphalt)),0.50,1.0); rough=mix(rough,0.42,iron);
        float detail=1.0/(1.0+dist*0.02); vec3 N=normalize(vec3(top_.n.x,1.0,top_.n.y));
        vec3 L=normalize(vec3(toward.x,0.85,toward.y)); float lambert=max(dot(N,L),0.0)/L.y;
        vec3 c=albedo*light*lambert*top_.ao+envAt(vec3(0,1,0),1.0)*albedo*0.5;

        // 乾いた面の鈍い照り。像は結ばず、強い灯りの下だけがぼうっと縦に伸びる
        vec4 m=uMirrorVP*vec4(vWorld,1.0); vec2 uv=m.xy/m.w*0.5+0.5+top_.n*0.020*detail;
        vec3 jitter=hash(vec3(gl_FragCoord.xy,uSeed));
        float spread=rough*(0.35+0.65*rough)*0.36+0.002; vec2 across=vec2(uUp.y,-uUp.x);
        float lod=clamp(log2(spread*float(textureSize(uMirror,0).y)*0.34),0.0,5.0);
        vec3 r=vec3(0.0); float sum=0.0;
        for(int i=0;i<6;i++){
          float e=(float(i)+jitter.x)/6.0*2.0-1.0; e*=0.35+0.65*abs(e); float k=exp(-2.6*e*e);
          vec2 o=uUp*e*spread+across*(jitter.y-0.5+e*0.35)*spread*0.22;
          r+=min(textureLod(uMirror,clamp(uv+o,0.002,0.998),lod).rgb,vec3(5.0))*k; sum+=k;
        }
        r/=sum;
        vec3 spec=envSpecular(vec3(0.034),rough,max(v.y,0.0));
        float gloss=mix(0.55,1.25,smoothstep(0.35,0.65,spot.x))*mix(0.55,1.0,top_.ao)*(1.0-0.85*lawn)*(1.0-0.8*palace);
        c=c*(1.0-spec.r)+r*spec*gloss;
        gl_FragColor=vec4(air(c,vWorld),1.0);
      }`,
  });
  // 遠くまで 1 枚にすると奥行きの精度が足りないので、四角を分けて敷く
  const g = new THREE.PlaneGeometry(5200, 5200, 40, 40).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}
