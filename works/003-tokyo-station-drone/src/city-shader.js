// ビルの外装。窓は枠より奥へ引っ込め、その奥に天井の灯り・壁・机のある部屋を計算する。
// 枠・ガラス・部屋の 3 段で視差がつくので、平らな壁に光る板を貼ったようには見えない
import { AIR, HASH, PBR } from "./kit.js";
import { surfaceGlsl } from "./textures.js";

export const CITY_VERT = /* glsl */ `
attribute vec4 aLook, aSize; // 種・外装・点灯率・色 / 高さ・頂部の光・棟の性格
varying vec3 vWorld, vFace; flat varying vec4 vLook, vSize;
void main(){ vWorld=position; vFace=normal; vLook=aLook; vSize=aSize; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`;

export const CITY_FRAG = /* glsl */ `
varying vec3 vWorld, vFace; flat varying vec4 vLook, vSize;
${AIR}
${HASH}
${PBR}
${surfaceGlsl("stone")}
float inside(float x, float a, float b, float w){ return smoothstep(a-w,a+w,x)*(1.0-smoothstep(b-w,b+w,x)); }
// 色温度（0 = 2700K、0.5 = 4200K、1 = 6500K）。カメラの白を 4800K 付近に置いた見え方
vec3 kelvin(float k){ return k<0.5?mix(vec3(1.0,0.58,0.26),vec3(1.0,0.88,0.68),k*2.0):mix(vec3(1.0,0.88,0.68),vec3(0.80,0.92,1.0),k*2.0-1.0); }
// 部屋の箱の内側で視線を追う。戻り値 xyz 当たった場所 / w 0 横の壁 1 天井か床 2 奥の壁
vec4 trace(vec3 q, vec3 d, vec3 room){
  vec3 t=vec3((d.x>0.0?room.x-q.x:q.x)/max(abs(d.x),1e-4),(d.y>0.0?room.y-q.y:q.y)/max(abs(d.y),1e-4),room.z/max(d.z,1e-3));
  float s=min(t.x,min(t.y,t.z)); return vec4(q+d*s,s==t.y?1.0:s==t.z?2.0:0.0);
}

void main(){
  vec3 n=normalize(vFace), p=vWorld, V=normalize(cameraPosition-p), c=vec3(0.0);
  if(dot(n,V)<0.0) n=-n;
  float seed=vLook.x*4096.0, tall=step(60.0,vSize.x); int style=int(vLook.y+0.5);
  vec4 soil=texture2D(uNoise,vec2(p.x+p.z,p.y)/53.0+vLook.x);
  // 足元ほど、通りの明かりを受ける
  vec3 street=vec3(1.0,0.72,0.46)*(0.20*exp(-p.y/5.0)+0.012*exp(-p.y/30.0))*mix(0.4,1.4,soil.x);
  if(style==4){
    // 屋上の機械。羽板の並ぶ金属の箱と、足元からの作業灯
    float slat=n.y>0.5?1.0:0.55+0.45*stripe(p.y/0.34,0.5);
    vec3 a=vec3(0.24,0.25,0.27)*slat*(0.6+0.7*soil.y);
    c=ambient(a,n,V,0.45,0.55,slat)*1.3+a*vec3(1.0,0.78,0.52)*0.16*exp(-max(p.y-vSize.x,0.0)*0.55)*step(n.y,0.5)*(0.35+0.65*step(0.5,vLook.x));
  } else if(n.y>0.5){
    // 屋上。防水の継ぎ目・配管の影・水たまり
    vec3 h=hash(vec3(floor(p.xz/7.0),seed)); float line=max(stripe(p.x/3.5,0.03),stripe(p.z/3.5,0.03));
    vec3 a=vec3(0.075,0.078,0.085)*(0.65+0.8*soil.y)*(1.0-0.4*line)*(0.85+0.3*h.x); float pool=smoothstep(0.50,0.62,texture2D(uNoise,p.xz/41.0).x);
    c=ambient(a,n,V,mix(0.80,0.55,pool),0.0,1.0)*0.9+a*vec3(1.0,0.75,0.45)*exp(-(vSize.x-p.y)*0.12)*0.30*vSize.y;
    c+=a*street;
  } else {
    vec3 T=normalize(vec3(-n.z,0.0,n.x)+vec3(1e-6,0.0,0.0));
    float u=dot(p,T), v=p.y;
    vec2 cell=style==0?vec2(3.2,4.1):style==1?vec2(4.8,4.2):style==2?vec2(2.2,4.2):vec2(3.0,4.25);
    float yaw=floor(atan(n.x,n.z)*2.0+0.5);
    vec2 g=vec2(u,v)/cell, id=floor(g), f=g-id;
    vec2 w2=max(fwidth(g),vec2(1e-4));
    vec4 m=style==0?vec4(0.17,0.83,0.24,0.80):style==1?vec4(0.02,0.98,0.30,0.80):style==2?vec4(0.24,0.80,0.12,0.88):vec4(0.035,0.965,0.09,0.95);
    float recess=style==0?0.36:style==1?0.22:style==2?0.42:0.16;
    float coverage=(m.y-m.x)*(m.w-m.z), blur=smoothstep(0.35,1.1,max(w2.x,w2.y));
    vec3 d=vec3(dot(-V,T),-V.y,max(dot(V,n),0.02));
    // 枠の面に開いた穴を通り、奥のガラスに届くか、抱き（穴の側面）に当たるか
    vec2 aa=w2*0.7, slip=d.xy/d.z*recess/cell, k=f+slip*(1.0-blur);
    float hole=inside(f.x,m.x,m.y,aa.x)*inside(f.y,m.z,m.w,aa.y), glass=hole*inside(k.x,m.x,m.y,aa.x)*inside(k.y,m.z,m.w,aa.y), jamb=hole-glass;
    // 15 階ごとに、羽板の機械階をはさむ
    float plant=tall*step(id.y+floor(vLook.x*7.0),1e4)*step(mod(id.y+floor(vLook.x*9.0),15.0),0.5)*step(9.0,id.y);
    glass*=1.0-plant; hole*=1.0-plant; jamb*=1.0-plant;

    // 階ごとに借り手が違う。まるごと消えた階・残業の階・まばらな階
    vec3 storey=hash(vec3(id.y,seed,1.0)), wing=hash(vec3(id.y,seed,2.0+yaw)); int kind_=int(vSize.z+0.5);
    float length_=7.0+floor(wing.x*9.0); vec3 zone=hash(vec3(floor((id.x+wing.z*17.0)/length_)+yaw*57.0,id.y,seed+21.0));
    float span=2.0+floor(wing.y*3.0), rid=floor(id.x/span); vec3 h=hash(vec3(rid*7.0+yaw*131.0,id.y,seed)), one=hash(vec3(id.x+yaw*311.0,id.y,seed+41.0));
    // 借り手の区画。何階かをまとめて借り、横は数十 m 続く。階の束は棟ごとに厚みが違う
    float thick=3.0+floor(vLook.x*4.0), stack=floor((id.y+floor(vLook.x*31.0))/thick), run_=12.0+floor(vLook.x*13.0);
    vec3 block=hash(vec3(stack,seed+51.0,yaw)), let_=hash(vec3(stack,floor(id.x/run_+block.y),seed+52.0+yaw));
    float on, level, temp, mean_;
    if(kind_==1){ // 高密度。階のほとんどが端から端まで点き、抜けは区画と会議室ぶん
      on=step(storey.x,0.74)*step(zone.x,mix(0.96,0.62,step(0.5,storey.z)))*step(h.x,0.94)*step(one.x,0.96); on=max(on,step(h.x,0.07));
      level=mix(0.55,1.35,zone.z)*(0.88+0.24*one.z)*mix(1.0,0.35,step(0.86,zone.y)); temp=clamp(vLook.w+(storey.z-0.5)*0.24-0.50*step(0.90,storey.y),0.0,1.0); mean_=0.52;
    } else if(kind_==2){ // 消灯。残業の 1 部屋か 1 窓だけが散る
      float busy=step(0.86,storey.x)*step(zone.x,0.34);
      on=max(busy*step(h.x,0.66),step(one.x,0.028+0.030*vLook.z)); level=mix(0.28,1.25,one.z*one.z); temp=mix(0.12,0.92,step(0.45,busy>0.5?zone.y:one.y)); mean_=0.055;
    } else { // 区画ごとの偏り。空き・残業まばら・全点灯が、束の単位で隣り合う
      float full=step(0.70,let_.x), sparse=step(0.34,let_.x)*(1.0-full);
      on=full*step(zone.x,0.90)*step(h.x,0.94)+sparse*step(h.x,0.30)*step(one.x,0.75)+(1.0-full-sparse)*step(one.x,0.018);
      level=mix(0.40,1.20,let_.y)*mix(0.45,1.15,one.z)*mix(1.0,0.4,sparse*step(0.5,h.z)); temp=clamp(vLook.w+(let_.z-0.5)*0.95,0.0,1.0); mean_=full*0.70+sparse*0.17+0.008;
    }
    vec3 tone=kelvin(temp); on=min(on,1.0);

    vec3 room=vec3(cell.x*span,cell.y*(m.w-m.z)+0.35,7.5);
    vec3 q=vec3((mod(id.x,span)+k.x)*cell.x,clamp((k.y-m.z)*cell.y+0.1,0.0,room.y),0.0); q.x=clamp(q.x,0.0,room.x);
    vec4 e=trace(q,d,room); float shade;
    // 天井の灯りは、奥へ延びる線・横に並ぶ線・丸い埋め込みの 3 通り
    float kind=storey.y; vec2 l=kind<0.45?vec2(stripe(e.x/1.8+0.25,0.16),0.45+0.55*stripe(e.z/2.4,0.82)):kind<0.75?vec2(stripe(e.z/1.9+0.3,0.20),stripe(e.x/1.6,0.86)):vec2(stripe(e.x/1.2,0.24),stripe(e.z/1.2,0.24));
    float back=exp(-e.z*0.10);
    if(e.w==1.0) shade=d.y>0.0?0.30+3.6*l.x*l.y:0.0;
    // 上から見下ろすと床が見える。机の島と、天井の灯りの照り返し
    if(e.w==1.0&&d.y<=0.0){ vec2 t=e.xz/vec2(1.5,2.6); vec3 isle=hash(vec3(floor(t),rid+id.y*13.0+seed)); float top=inside(fract(t.x),0.06,0.94,fwidth(t.x))*inside(fract(t.y),0.14,0.72,fwidth(t.y))*step(0.18,isle.x);
      shade=(0.07+0.13*back)*(0.7+0.9*l.x*l.y)+top*(0.16+0.26*isle.y)*(1.0-0.75*step(abs(fract(t.x*2.0)-0.5),0.17)*step(abs(fract(t.y)-0.40),0.09)); }
    else {
      shade=(0.17+0.36*smoothstep(0.2,room.y,e.y))*(e.w==2.0?1.0:0.72);
      if(e.w==2.0){ vec3 b=hash(vec3(floor(e.x/1.5),rid,id.y+seed)); shade*=mix(1.0,0.40+0.9*b.y,step(0.55,b.x)*step(e.y,2.2)); }
    }
    // 窓から 2 m の列。机・画面・立つ人の影
    float reach=2.0/d.z; vec3 s=q+d*reach; float seat=floor(s.x/1.1); vec3 desk=hash(vec3(seat,rid,id.y+seed+5.0));
    float front=step(s.y,0.72+0.45*desk.x*step(0.35,desk.y))*step(0.0,s.y)*step(0.0,s.x)*step(s.x,room.x)*step(reach,distance(e.xyz,q));
    shade=mix(shade,0.075,front); vec3 inner=tone*shade;
    inner+=vec3(0.45,0.70,1.0)*0.55*front*step(0.62,desk.z)*step(0.78,s.y)*step(abs(fract(s.x/1.1)-0.5),0.28)*step(0.35,desk.x);
    // 柱
    vec3 pq=q+d*(1.2/d.z); inner*=1.0-0.75*step(abs(pq.x-room.x*0.5),0.30)*step(0.4,hash(vec3(rid,seed,6.0)).x);
    // 下ろしたブラインド。羽根のあいだから灯りが漏れる
    float down_=mix(1.0,0.20+0.75*h.y,step(0.22,zone.y)), blind=step(0.74,h.z)*smoothstep(down_-0.012,down_+0.012,(k.y-m.z)/(m.w-m.z));
    float slats=0.62+0.38*stripe(k.y*cell.y/0.14,0.55);
    inner=mix(inner,tone*(0.12+0.20*k.y)*slats,blind*0.88);
    inner*=1.0-0.45*smoothstep(m.w-0.10,m.w,k.y); // 天井ぎわの下がり壁
    // 消えた部屋にも、廊下の非常灯がかすかに残る
    vec3 dark=vec3(0.0016,0.0019,0.0025)+vec3(0.20,0.24,0.18)*0.022*step(e.w,2.0)*step(1.5,e.w)*step(0.86,h.y);
    vec3 fine=mix(dark,inner*level*(kind_==1?1.25:1.10),on);
    // 遠くでは、画素より細かい部屋を平均の明るさへ溶かす
    vec3 mean=kelvin(kind_==0?temp:vLook.w)*0.34*mean_*mix(0.6,1.4,storey.x)*(1.0-plant);
    vec3 lit=mix(fine*glass,mean*coverage,blur);

    // ガラスの映り込み。1 枚ずつ向きがわずかに違うので、隣と像がずれる
    vec3 warp=hash(vec3(floor(k.x*(style==1?3.0:style==3?2.0:1.0))+id.x*7.0,id.y,seed+31.0))-0.5;
    vec3 M=normalize(n+(T*warp.x*0.045+vec3(0,1,0)*warp.y*0.032)*(1.0-blur)); vec3 R=reflect(-V,M); if(R.y<0.0) R.y*=0.6;
    float nv=max(dot(M,V),0.0), fres=0.055+0.945*pow(1.0-nv,5.0);
    float pane=mix(glass,coverage,blur); vec3 sky=envAt(R,mix(0.05,0.30,blur));
    c=lit*(1.0-fres)+sky*fres*pane*(style==3?1.9:1.4)*vec3(0.86,0.95,1.0);

    // アルミの方立と無目。灯りの消えた面でも、細い線が光を拾う
    float split=style==1?3.0:style==3?2.0:style==0?2.0:1.0;
    float bar=max(stripe(k.x*split+(style==3?0.5:0.0),0.05*split*0.5),1.0-inside(k.y,m.z+0.012,m.w-0.17,aa.y)-inside(k.y,m.w-0.145,m.w-0.012,aa.y))*pane;
    vec3 alu=ambient(vec3(0.56,0.57,0.59),normalize(n+T*0.35*sign(fract(k.x*split)-0.5)),V,0.34,0.9,1.0)*0.55+vec3(0.10)*street+tone*on*level*0.035;
    c=mix(c,alu,clamp(bar,0.0,1.0)*(1.0-blur));

    // 外壁。石・タイルの目地と法線、階ごとの帯、縦の付け柱
    vec3 base=style==3?vec3(0.16,0.175,0.20):style==1?vec3(0.27,0.27,0.285):style==2?vec3(0.25,0.215,0.185):vec3(0.36,0.325,0.285);
    float metal=style==3?0.75:style==1?0.45:0.0; Surface tile=stoneAt(vec2(u,v)*(style==0?0.8:0.5));
    vec3 a=base*mix(vec3(1.0),tile.albedo*1.9,1.0-metal)*(0.62+0.66*soil.z);
    vec3 W=normalize(n+(T*tile.n.x+vec3(0,1,0)*tile.n.y)*(1.0-blur)*0.7);
    // 縁の近くは面取り。左右と上下で向きが変わり、枠が立体に見える
    vec2 lip=vec2(smoothstep(0.045,0.0,abs(f.x-m.x))-smoothstep(0.045,0.0,abs(f.x-m.y)),smoothstep(0.035,0.0,abs(f.y-m.z))-smoothstep(0.035,0.0,abs(f.y-m.w)))*(1.0-blur);
    W=normalize(W+T*lip.x*0.55+vec3(0,1,0)*lip.y*0.55);
    float louvre=plant*(0.40+0.60*stripe(v/0.30,0.5)); a=mix(a,vec3(0.13,0.135,0.145)*louvre,plant);
    float rough=mix(0.72,0.36,metal), shut=mix(1.0,0.45,jamb);
    vec3 wall=ambient(a,W,V,rough,metal,tile.ao*shut)*vec3(0.30,0.32,0.38)+a*street*3.0*(0.55+0.45*W.y+0.45)*shut;
    // 点いた窓の灯りは、枠の内側と下の水切りを照らす
    wall+=a*tone*on*level*(jamb*0.85+0.18*smoothstep(0.10,0.0,abs(f.y-m.z))*(1.0-hole))*(1.0-blur);
    // 31 m の高さで基壇を分け、軒から下を照らす。丸の内の古い街並みの名残
    if(tall>0.5&&style!=3){ float cor=smoothstep(30.2,30.4,v)*smoothstep(31.8,31.6,v); wall=mix(wall,vec3(0.50,0.44,0.36)*(0.02+0.22*exp(-abs(v-30.4)*1.6)),cor);
      wall+=a*vec3(1.0,0.70,0.42)*0.40*mix(0.2,1.5,soil.x)*exp(-max(30.2-v,0.0)*0.20)*step(v,30.2)*(0.35+0.65*stripe(u/cell.x+0.5,0.45)); c*=1.0-cor; }
    c+=wall*(1.0-mix(glass,coverage*(1.0-plant),blur));

    // 足元の店とロビー
    float top_=tall>0.5?8.4:5.2, shop=(1.0-smoothstep(top_-0.1,top_+0.1,v))*step(14.0,vSize.x);
    if(shop>0.0){
      float bay=tall>0.5?7.2:5.4, x=u/bay, num=floor(x); vec3 o=hash(vec3(num,yaw,seed+9.0));
      vec2 at=vec2(fract(x),v)+d.xy/d.z*0.45/vec2(bay,1.0); float open=inside(at.x,0.05,0.95,fwidth(x))*inside(at.y,0.35,top_-1.15,fwidth(v));
      vec3 box=vec3(bay,top_-0.5,tall>0.5?11.0:6.0); vec3 from=vec3(clamp(at.x,0.0,1.0)*bay,clamp(at.y,0.05,box.y),0.0); vec4 r=trace(from,d,box);
      vec3 lamp=kelvin(0.02+0.42*o.y*o.y), look;
      if(r.w==1.0) look=d.y>0.0?vec3(0.34)+4.5*stripe(r.x/1.8,0.13)*stripe(r.z/1.8,0.13):vec3(0.20,0.17,0.14)*(0.6+1.6*stripe(r.x/1.8,0.25)*stripe(r.z/1.8,0.25));
      else {
        // 奥の壁。2 m ごとの柱と、その間を上から洗う光。下は棚の列か、受付の台と絵
        float x1=r.w==2.0?r.x:r.z+3.1, part=fract(x1/2.05), panel=floor(x1/2.05); vec3 w=hash(vec3(panel,num,seed+19.0));
        float wash=exp(-pow((part-0.5)*2.6,2.0))*(0.18+1.15*exp(-(box.y-r.y)*0.42));
        look=mix(vec3(0.46,0.27,0.145),vec3(0.60,0.55,0.47),step(0.5,o.z))*(0.09+wash)*(0.72+0.28*stripe(x1/0.34,0.80)); look*=1.0-0.75*step(part,0.09);
        vec3 goods=hash(vec3(floor(x1/0.23),floor(r.y/0.44),num+seed)); float shelf=step(fract(r.y/0.44),0.80)*step(fract(x1/0.23),0.82);
        vec3 stock=(0.12+0.95*goods.x*goods.x)*mix(vec3(1.0),0.45+vec3(goods.y,goods.z,1.0-goods.y)*0.9,0.55)*shelf+0.55*(1.0-step(fract(r.y/0.44),0.90));
        float art=step(abs(part-0.5),0.30)*step(abs(r.y-2.2),0.85); look=mix(look,(0.10+0.55*w)*vec3(1.0,0.82,0.66),art*step(0.55,w.x)*0.85);
        look=mix(look,stock*(0.55+0.45*wash),step(r.y,2.7)*step(o.x,0.62)*step(0.09,part));
        look=mix(look,vec3(0.085,0.055,0.035)+vec3(0.9,0.6,0.3)*step(1.0,r.y)*0.8,step(r.y,1.08)*step(0.62,o.x));
      }
      vec3 st=from+d*(1.6/d.z); vec3 who=hash(vec3(floor(st.x/0.8),num,seed+17.0)); look*=1.0-0.82*step(0.66,who.x)*step(st.y,1.35+0.4*who.y)*step(abs(fract(st.x/0.8)-0.5),0.24+0.10*step(st.y,1.2));
      // 天井から下がる灯り
      vec3 hang=vec3((floor(from.x/2.4+d.x/d.z*2.6/2.4)+0.5)*2.4,box.y-1.7,2.6), hq=from+d*(2.6/d.z); look+=vec3(1.5)*exp(-dot(hq-hang,hq-hang)*42.0)*step(0.35,o.y);
      vec3 light=lamp*look*(0.62+0.80*o.x)*step(0.12,o.z)+0.004;
      light=light*(1.0-fres)+sky*fres*1.4; light=mix(light,alu*1.3,max(stripe(at.x*(tall>0.5?5.0:3.0),0.05),stripe((at.y-2.75)/40.0,0.0032)));
      vec3 frame=a*(0.4+tile.ao*0.6)*(lamp*0.42*exp(-abs(v-top_+1.2)*1.1)+street*2.6)+ambient(a,W,V,0.4,metal,1.0);
      // 看板の帯
      float sign_=step(0.42,o.y)*inside(v,top_-0.95,top_-0.45,fwidth(v))*inside(fract(x),0.28,0.72,fwidth(x)); frame+=mix(lamp,o.z>0.6?vec3(0.35,0.62,1.0):vec3(1.0,0.40,0.24),0.45)*sign_*0.85*(0.35+0.65*stripe(u/0.55,0.62));
      c=mix(c,mix(frame,light,open),shop);
    }
    // 高密度の棟は、頂部の格子の箱が真っ白に光り、縦の飾り灯が点線で下りる
    if(kind_==1&&vSize.y>0.75){
      float top_=smoothstep(vSize.x-10.5,vSize.x-10.2,v), up_=clamp((v-vSize.x+10.5)/10.5,0.0,1.0);
      float fins=0.30+0.70*stripe(u/1.5,0.42), rails=0.55+0.45*stripe(v/1.75,0.62); float cellGlow=0.65+0.7*hash(vec3(floor(u/1.5),floor(v/1.75),seed+3.0)).x;
      c=mix(c,vec3(0.86,0.94,1.0)*(0.9+4.2*pow(up_,1.4))*fins*rails*cellGlow,top_);
      c+=vec3(0.86,0.94,1.0)*5.0*smoothstep(vSize.x-0.7,vSize.x-0.4,v)*(0.35+0.65*stripe(u/2.2,0.4));
      float line=stripe(u/17.0+0.13,0.020), bead=(0.35+0.65*stripe(v/2.1,0.5))*step(0.18,hash(vec3(floor(v/2.1),floor(u/17.0+0.13),seed+4.0)).x); c+=vec3(0.80,0.90,1.0)*1.5*line*bead*(1.0-top_)*step(24.0,v);
    }
    // 頂部。手すり壁を下から洗う光と、縁の細い線
    float crown=(kind_==1&&vSize.y>0.75?0.0:vSize.y)*smoothstep(vSize.x-7.0,vSize.x-6.6,v), rise=max(v-vSize.x+6.6,0.0);
    vec3 glow=kelvin(step(0.5,vLook.w)*0.85+0.05);
    c+=glow*crown*(0.62*exp(-rise*0.42)*(0.30+0.70*stripe(u/3.0,0.35))*(0.5+0.7*tile.ao)+0.75*smoothstep(vSize.x-0.55,vSize.x-0.40,v));
  }
  gl_FragColor=vec4(air(c,p),1.0);
}`;
