// 夜の街の環境光。駅前広場から見回した景色（暗い空・ビルの窓・街灯・駅舎の灯り）を式で描き、PMREM で粗さごとにぼかす。
// 主な使い道はガラスと金属の映り込み。拡散の回り込みに使うと影が灰色に浮くので、使う側でごく弱く絞る
import * as THREE from "../../../shared/lib/three/three.module.min.js";
import { AIR, HASH } from "./kit.js";

const SIZE = 512;

export function createEnvironment(renderer) {
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 64, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: "varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader: `varying vec3 vDir; ${AIR} ${HASH}
      void main(){
        vec3 d=normalize(vDir); float el=asin(clamp(d.y,-1.0,1.0)), az=atan(d.x,d.z)/6.2831853+0.5;
        vec3 c=haze(d);
        // 奥から手前へ 3 列のビル。窓は階ごとにまとまって点く
        for(int i=0;i<3;i++){
          float fi=float(i), n=74.0-fi*22.0, x=az*n, id=floor(x), f=x-id; vec3 k=hash(vec3(id,fi,91.0));
          float top=(0.10+0.10*fi)+(0.20+0.20*fi)*k.x*k.x, gap=0.03+0.12*k.y;
          if(el<top&&el>0.0&&f>gap){
            float rows=el*(150.0-34.0*fi), cols=f*(26.0-3.0*fi); vec3 w=hash(vec3(id*31.0+floor(cols/3.0),floor(rows),fi+93.0));
            float pane=smoothstep(0.12,0.3,fract(rows))*smoothstep(0.0,0.2,fract(cols));
            vec3 tone=mix(vec3(1.0,0.66,0.36),vec3(0.80,0.92,1.0),step(0.35,k.z*0.7+w.y*0.3));
            c=vec3(0.0030,0.0033,0.0042)+tone*pane*step(w.x,k.y<0.4?0.05:k.y<0.7?0.30:0.80)*(0.15+0.9*w.z);
          }
        }
        // 駅舎の側（-z）は、低い位置に暖かい壁が続く
        float station=smoothstep(0.10,0.55,-d.z)*smoothstep(0.24,0.17,el)*step(0.0,el);
        c=mix(c,vec3(1.0,0.50,0.21)*(0.45+0.75*step(0.45,fract(az*90.0))*step(0.35,fract(el*26.0))),station*0.85);
        // 街灯
        vec2 q=vec2(az*46.0,el); vec3 l=hash(vec3(floor(q.x),0.0,99.0)); vec2 o=vec2((fract(q.x)-0.5)*0.137,el-(0.05+0.16*l.x));
        c+=mix(vec3(1.0,0.66,0.36),vec3(0.95,0.97,1.0),step(0.72,l.y))*22.0*smoothstep(0.017,0.006,length(o))*step(0.45,l.z);
        // 足元は乾いた舗装。駅舎の側だけが照り返しで明るい
        if(d.y<0.0) c=vec3(0.0060,0.0050,0.0044)+vec3(0.070,0.038,0.017)*exp(d.y*7.0)*smoothstep(-0.2,0.8,-d.z);
        gl_FragColor=vec4(c,1.0);
      }`,
  }));
  sky.frustumCulled = false;
  scene.add(sky);
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0, 0.1, 100, { size: SIZE });
  generator.dispose();
  sky.geometry.dispose();
  sky.material.dispose();
  return { texture: target.texture, lod: target.texture.mipmaps.length - 1 };
}
