// 整数ハッシュを土台にしたノイズ一式（GLSL ES 3.00）。hash3i・vnoise・fbm・curl
export const NOISE = /* glsl */ `
// 整数ハッシュ。sin を使うハッシュは GPU ごとに値が変わる
uvec3 pcg3d(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return v; }
vec3 hash3i(ivec3 p){ return vec3(pcg3d(uvec3(p+32768)))*(1.0/4294967295.0); }
#define HX(X,Y,Z) hash3i(i+ivec3(X,Y,Z)).x
float vnoise(vec3 p){
  ivec3 i=ivec3(floor(p)); vec3 f=fract(p); vec3 u=f*f*f*(f*(f*6.0-15.0)+10.0);
  return mix(mix(mix(HX(0,0,0),HX(1,0,0),u.x),mix(HX(0,1,0),HX(1,1,0),u.x),u.y),mix(mix(HX(0,0,1),HX(1,0,1),u.x),mix(HX(0,1,1),HX(1,1,1),u.x),u.y),u.z);
}
float fbm(vec3 p){ float a=0.5,s=0.0; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+vec3(17.1,3.7,9.2); a*=0.5; } return s; }
// 2 つのスカラー場の勾配の外積。発散が 0 なので粒子が一点に溜まらない
vec3 curl(vec3 p){
  ivec3 i=ivec3(floor(p)); vec3 f=fract(p);
  vec3 u=f*f*f*(f*(f*6.0-15.0)+10.0); vec3 du=30.0*f*f*(f*(f-2.0)+1.0);
  vec2 a=hash3i(i).xy, b=hash3i(i+ivec3(1,0,0)).xy, c=hash3i(i+ivec3(0,1,0)).xy, d=hash3i(i+ivec3(1,1,0)).xy;
  vec2 e=hash3i(i+ivec3(0,0,1)).xy, g=hash3i(i+ivec3(1,0,1)).xy, h=hash3i(i+ivec3(0,1,1)).xy, k=hash3i(i+ivec3(1,1,1)).xy;
  vec2 dx=mix(mix(b-a,d-c,u.y),mix(g-e,k-h,u.y),u.z)*du.x;
  vec2 dy=mix(mix(c-a,d-b,u.x),mix(h-e,k-g,u.x),u.z)*du.y;
  vec2 dz=mix(mix(e-a,g-b,u.x),mix(h-c,k-d,u.x),u.y)*du.z;
  return cross(vec3(dx.x,dy.x,dz.x),vec3(dx.y,dy.y,dz.y));
}
`;
