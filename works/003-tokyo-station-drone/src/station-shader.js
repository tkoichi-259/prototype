// 駅舎の質感。明るさの大半は station-lights.js の投光器だけで決め、回り込みの光はほとんど足さない。
// 灯りの届かない軒下・窓の抱き・欄干の裏が黒く落ちることが、石と煉瓦の重さになる
import { AIR, HASH, PBR, BUILDER_VARYINGS } from "./kit.js";
import { surfaceGlsl } from "./textures.js";
import { LAMP_GLSL } from "./station-lights.js";

export const STATION_FRAG = /* glsl */ `
${BUILDER_VARYINGS}
${AIR}
${HASH}
${PBR}
${surfaceGlsl("brick", "stone", "slate", "metal")}
${LAMP_GLSL}
const vec3 WARM=vec3(1.0,0.60,0.28);

// 窓の奥の部屋。視線を箱の内側で追い、天井の灯り・壁・床を視差つきで描く
vec3 roomLight(vec3 p, vec3 d, vec2 q, vec3 h){
  float y0=p.y<7.5?0.2:p.y<13.2?8.0:13.9, y1=p.y<7.5?6.9:p.y<13.2?12.9:17.9, wide=min(vWidth,5.0);
  if(p.y>19.0){ y0=floor(p.y/4.0)*4.0; y1=y0+4.4; }
  vec3 room=vec3(wide,y1-y0,5.2);
  vec3 o=vec3(clamp(p.x+wide*0.5,0.0,wide),p.y-y0,0.0);
  vec3 t=vec3((d.x>0.0?room.x-o.x:o.x)/max(abs(d.x),1e-4),(d.y>0.0?room.y-o.y:o.y)/max(abs(d.y),1e-4),room.z/max(d.z,1e-3));
  float s=min(t.x,min(t.y,t.z)); vec3 e=o+d*s;
  vec3 lamp=vec3(room.x*0.5,room.y-1.15,2.1); vec3 to=lamp-e; float fall=1.0/(0.6+dot(to,to)*0.30);
  vec3 wall=mix(vec3(0.62,0.50,0.36),vec3(0.52,0.50,0.44),step(0.6,h.z)), c;
  if(s==t.y) c=d.y>0.0?vec3(0.85,0.78,0.66)*(0.30+1.5*fall):vec3(0.16,0.085,0.045)*(0.2+1.6*fall);
  else {
    float along=s==t.z?e.x:e.z, dado=smoothstep(1.02,1.0,e.y);
    c=mix(wall,vec3(0.20,0.095,0.045),dado)*(0.15+1.5*fall)*(1.0-0.5*smoothstep(0.03,0.0,abs(e.y-1.02)));
    float a=abs(along-room.x*0.32); if(s==t.z){ c=mix(c,vec3(0.11,0.055,0.03),step(a,0.55)*step(e.y,2.35)); float b=max(abs(along-room.x*0.74)-0.42,abs(e.y-1.95)-0.30); c=mix(c,vec3(0.10,0.11,0.09)+0.18*h.z,step(b,0.0)); }
  }
  vec3 lo=lamp-o; float al=max(dot(lo,d),0.0); float d2=dot(lo-d*al,lo-d*al);
  return c*1.3+(3.0*exp(-d2*26.0)+0.35*exp(-d2*2.4))*step(al,s+0.3);
}
// 引いた布。襞の影を縦に落とす。外からも内からも見えるので、消えた窓でも形が残る
float folds(float x, float y, float k){ return 0.55+0.45*sin(x*mix(26.0,44.0,k)+sin(y*4.0+k*9.0)*0.7+k*6.0); }

// 硝子 1 枚。階で性格が違い、点く・消える・明るさ・布の引き方を窓ごとに散らす
vec3 windowLight(vec3 p, vec3 v, vec2 q, vec3 N, vec3 V){
  float id=floor(vUv3.z*811.0+0.5); vec3 h=hash(vec3(id,7.0,3.0)), k=hash(vec3(id,11.0,5.0));
  float ground=step(p.y,7.5), high=step(19.0,p.y), second=(1.0-ground)*step(p.y,13.2);
  // 1 階はほぼ点灯。2・3 階は半分ほどが消えている
  float on=step(h.x,ground>0.5?0.84:high>0.5?0.55:second>0.5?0.46:0.38);
  float level=exp2(mix(-2.3,0.75,h.y*h.y*0.55+h.y*0.45))*mix(1.0,2.4,ground); if(k.z>0.90) level*=1.8;
  vec3 tone=mix(vec3(1.0,0.50,0.17),vec3(1.0,0.72,0.42),k.x); tone=mix(tone,vec3(1.0,0.86,0.66),max(ground*0.75,step(0.88,k.y)));
  vec3 d=normalize(vec3(-v.x,-v.y,max(v.z,0.02)));
  vec2 c2=q+vec2(d.x/0.9,d.y/3.0)*(0.30/max(d.z,0.15)); // 布は硝子の 30 cm 奥
  float open=k.y<0.30?0.0:0.30+0.62*k.z, hang=k.x<0.35?0.98-0.62*fract(k.x*17.0):1.1; // 全部閉じる・両脇へ寄せる・上から半分下ろす
  float cloth=max(smoothstep(open-0.03,open+0.03,abs(c2.x)),smoothstep(hang-0.015,hang+0.015,c2.y)); if(ground>0.5) cloth*=step(0.62,k.y)*0.8;
  float fold=folds(c2.x,c2.y,k.z);
  vec3 room=roomLight(p,d,q,h)*tone;
  vec3 veil=tone*(0.20+0.42*fold)*(0.50+0.62*smoothstep(0.0,0.9,c2.y)+0.30*exp(-pow((c2.y-0.72)*3.2,2.0)*2.0));
  vec3 lit=mix(room,veil,cloth)*level*1.15;
  // 消えた窓。外の光をわずかに受けた布と、その奥の闇。色は冷たい
  vec3 dark=mix(vec3(0.0030,0.0036,0.0044),vec3(0.040,0.047,0.052)*(0.35+0.65*fold)*(0.35+0.65*h.z)*(1.0-0.55*q.y),cloth*step(0.22,h.z));
  vec3 c=mix(dark,lit,on);
  vec4 wave=texture2D(uNoise,vec2(p.x*0.31+vUv3.z,p.y*0.19)); vec3 M=normalize(N+vec3(wave.y-0.5,(wave.x-0.5)*0.6,wave.y-0.5)*0.12);
  vec3 r=reflect(-V,M); float f=0.045+0.955*pow(1.0-clamp(abs(dot(M,V)),0.0,1.0),5.0);
  c=c*(1.0-f)+envAt(r,0.06)*f*1.1;
  // 上の抱きと窓枠の脇は、壁の厚みで暗い
  return c*(1.0-0.55*smoothstep(0.80,1.0,q.y))*(1.0-0.35*smoothstep(0.78,1.0,abs(q.x)));
}

void main(){
  int mat=int(vMat+0.5);
  vec3 n=normalize(vLocalNormal), p=vLocal, N=normalize(vNormal2);
  vec3 V=normalize(cameraPosition-vWorld);
  if(dot(N,V)<0.0&&mat!=5){ N=-N; n=-n; }
  // 部材は縦の軸のまわりにしか回さないので、壁から見た向きと街の向きの差は 1 つの角度で済む
  vec2 turn=vec2(1.0,0.0);
  if(dot(n.xz,n.xz)>0.02) turn=normalize(vec2(dot(n.xz,N.xz),N.x*n.z-N.z*n.x)+vec2(1e-6,0.0));
  vec3 v=vec3(turn.x*V.x-turn.y*V.z,V.y,turn.y*V.x+turn.x*V.z);
  if(mat==5||mat==7||mat==8||mat==9){
    vec3 c; vec2 q=vUv3.xy;
    if(mat==5) c=windowLight(p,v,q,N,V);
    else if(mat==8) c=vec3(1.0,0.86,0.64)*(vUv3.z==0.0?3.2:1.75*(0.35+0.65*smoothstep(1.3,0.1,length(q*vec2(1.0,1.6)-vec2(0.0,1.1))))*(0.86+0.14*step(0.06,abs(fract(q.x*2.5+0.5)-0.5))));
    else if(mat==9) c=n.y<0.0?vec3(1.0,0.87,0.68)*0.34:vec3(0.020,0.021,0.023)+envAt(reflect(-V,N),0.15)*0.10;
    else {
      // 時計。文字盤の目盛りと、9 時 41 分を指す針
      vec2 u=vec2(q.x,q.y*2.0-1.0); float r=length(u), a=atan(u.x,u.y);
      float tick=smoothstep(0.80,0.83,r)*(1.0-smoothstep(0.92,0.95,r))*(1.0-smoothstep(0.035,0.055,abs(fract(a/6.2831853*12.0+0.5)-0.5)*0.5236*r)), hands=0.0;
      for(int i=0;i<2;i++){
        float g=i==0?(9.0+41.0/60.0)/12.0*6.2831853:41.0/60.0*6.2831853; vec2 d=vec2(sin(g),cos(g));
        float s=clamp(dot(u,d),-0.08,i==0?0.46:0.72); hands=max(hands,1.0-smoothstep(0.035,0.06,length(u-d*s)));
      }
      c=vec3(1.0,0.80,0.52)*0.95*(1.0-0.92*max(tick,hands))*(1.0-0.42*r*r)*(1.0-0.5*smoothstep(0.93,1.0,r));
    }
    gl_FragColor=vec4(air(c,vWorld),1.0);
    return;
  }

  // 壁から見た座標に絵を貼る。T と B は絵の横と縦が向く方向
  vec3 an=abs(n), T, B; vec2 u;
  if(an.z>0.6){ u=p.xy; T=vec3(1,0,0); B=vec3(0,1,0); } else if(an.x>0.6){ u=p.zy; T=vec3(0,0,1); B=vec3(0,1,0); } else { u=p.xz; T=vec3(1,0,0); B=vec3(0,0,1); }
  // 同じ部品を並べても絵が揃わないよう、置いた場所で絵をずらす（煉瓦と石の目地の刻みに合わせる）
  float along=dot(vWorld.xz,abs(N.z)>0.5?vec2(1,0):vec2(0,1)); vec2 u0=u;
  if(vWidth<50.0) u.x=u0.x+floor((along-u0.x)/2.88+0.5)*2.88*0.375;
  Surface m; float metal=0.0;
  // 壁一面にわたる大きなむら・中くらいの染み・縦の雨だれ
  vec4 broad=texture2D(uNoise,vec2(along,vWorld.y*1.3)/71.0+0.13), stain=texture2D(uNoise,vec2(along+u.x*0.1,p.y)/19.0), drip=texture2D(uNoise,vec2(along*0.061,p.y*0.017));
  float grime=smoothstep(0.32,0.66,broad.x*0.5+stain.y*0.3+drip.z*0.2);
  // 庇と窓台の下から始まる黒い筋
  float below=exp(-max(7.3-p.y,0.0)*0.55)*step(p.y,7.3)+exp(-max(17.9-p.y,0.0)*0.42)*step(p.y,17.9)*step(8.05,p.y);
  float streak=smoothstep(0.50,0.68,drip.z)*below*step(an.y,0.5);
  float weather=mix(0.52,1.14,grime)*(1.0-0.55*streak);
  if(mat==0||mat==1){
    m=brickAt(u);
    float tint=texture2D(uNoise,vec2(along,p.y)/7.3+0.4).x; m.albedo*=mix(vec3(0.78,0.70,0.66),vec3(1.16,1.10,1.02),smoothstep(0.35,0.65,tint));
    if(mat==1){
      // 白い花崗岩の帯。壁よりわずかに出ていて、下の縁が光り、上の縁に影が付く
      float pitch=1.22, g=p.y/pitch+0.18, side=fract(g)<0.5?1.0:-1.0, away=min(fract(g),1.0-fract(g))*pitch, edge=0.18, w=max(fwidth(p.y),0.004);
      float band=(1.0-smoothstep(edge-w*0.5,edge+w*0.5,away))*step(an.y,0.5);
      Surface s=stoneAt(vec2(u.x,u.y+0.13)); s.n.y+=side*0.75*smoothstep(edge-0.055,edge-0.01,away)*smoothstep(0.10,0.02,w); s.albedo*=0.86+0.28*hash(vec3(floor(u.x/1.2),floor(g+0.5),21.0)).x;
      m=mixSurface(m,s,band); m.ao*=1.0-0.50*(1.0-band)*smoothstep(0.11,0.0,away-edge)*(side>0.0?1.0:0.35);
    }
    m.albedo*=weather;
  } else if(mat==2){ m=stoneAt(u); m.albedo*=mix(0.60,1.05,smoothstep(0.30,0.66,stain.y*0.4+drip.z*0.3+broad.x*0.3))*(1.0-0.5*streak)*mix(vec3(0.92,0.86,0.76),vec3(1.0),stain.x*1.2); }
  else if(mat==3||mat==4){
    vec2 k=vUv3.xy;
    if(k.y>50.0){ T=normalize(vec3(1,0,0)-n*n.x); B=cross(n,T); } else { k=an.x>an.z?vec2(p.z,p.y*1.3):vec2(p.x,p.y*1.3); T=an.x>an.z?vec3(0,0,1):vec3(1,0,0); B=normalize(cross(n,T)+vec3(0,1e-4,0)); if(B.y<0.0) B=-B; }
    if(mat==3){ m=slateAt(k); m.albedo*=mix(0.45,1.35,smoothstep(0.3,0.7,stain.x*0.6+broad.y*0.4)); m.rough=clamp(m.rough-0.06,0.2,1.0); }
    else { m=metalAt(k); metal=0.75; m.albedo*=mix(0.6,1.15,stain.y); }
  } else { m=Surface(vec3(0.47,0.42,0.34)*(0.75+0.35*stain.y),vec2(0.0),0.42,1.0,0.0); } // 白く塗った木の窓枠
  T=normalize(T-n*dot(T,n)); B=normalize(B-n*dot(B,n));
  float rough=clamp(m.rough,0.16,1.0);
  // 遠くて凹凸が画素より細かいところは、粗さへ置き換える
  float fineness=smoothstep(0.35,0.05,max(fwidth(u0.x),fwidth(u0.y))); vec2 relief=m.n*mix(0.35,1.0,fineness);
  vec3 b=normalize(n+T*relief.x*1.35+B*relief.y*1.35);
  vec3 W=normalize(vec3(turn.x*b.x+turn.y*b.z,b.y,-turn.y*b.x+turn.x*b.z));

  vec3 diffuse, spec; lampLight(p,b,v,rough,turn,diffuse,spec);
  // 線路の側と南北の端は、演出の灯りを落としてある
  float show=mix(0.30,1.0,smoothstep(-0.5,0.4,turn.x)); if(vWorld.z<-19.0) show=min(show,0.30);
  diffuse*=show; spec*=show;
  // 照らされた石畳と窓台からの照り返し。下を向いた面だけがほのかに浮く
  float bounce=0.050*exp(-p.y/2.6)+0.022*step(8.05,p.y)*exp(-(p.y-8.05)/2.4);
  diffuse+=WARM*bounce*(0.35+0.65*max(-b.y,0.0))*show+vec3(0.0036,0.0036,0.0042);
  // 広場の側から当たる弱い投光。これが無いと、灯りの間の煉瓦が闇に抜けて壁の面が読めない
  diffuse+=WARM*vec3(1.0,0.92,0.85)*0.150*show*max(dot(W,normalize(vec3(0.0,-0.30,1.0)))*0.8+0.2,0.0)*mix(0.45,1.45,smoothstep(0.35,0.65,texture2D(uNoise,vec2(along/47.0,0.7)).x))*(1.0-0.55*smoothstep(6.0,19.0,p.y))*step(p.y,19.5);
  // 投光器を持たない張り出しの側面は、隣の柱間からこぼれる光だけを受ける
  if(vSet<-0.5&&mat<=2) diffuse+=WARM*show*step(p.y,19.5)*(0.55*exp(-p.y/3.2)+0.26*step(8.05,p.y)*exp(-(p.y-8.05)/3.6));
  // 周りのビルの窓から届く弱い冷たい光。屋根の稜線がかろうじて分かる程度
  diffuse+=vec3(0.82,0.90,1.0)*(mat==3||mat==4?0.22:0.034)*max(dot(W,normalize(vec3(0.45,0.70,0.40)))*0.85+0.15,0.0);
  vec3 f0=mix(vec3(0.04),m.albedo,metal);
  vec3 c=m.albedo*(1.0-metal)*diffuse*m.ao+f0*spec*m.ao*mix(1.2,2.6,metal);
  vec3 r=reflect(-V,W); c+=envAt(r,rough)*envSpecular(f0,rough,clamp(dot(W,V),0.0,1.0))*m.ao*(mat==3||mat==4?1.6:0.16);
  gl_FragColor=vec4(air(c,vWorld),1.0);
}`;
