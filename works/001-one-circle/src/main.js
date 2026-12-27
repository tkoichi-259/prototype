// 1 コマ = サブフレームを線形光で平均したもの（本物のモーションブラー兼アンチエイリアス）
import { mountWork } from "../../../shared/core/player.js";
import { SRGB } from "../../../shared/shaders/color.js";
import { C, draw } from "./scene.js";

const SHUTTER = 0.8; // 露光時間（コマ比）。360 度換算で約 290 度
const QUALITIES = [
  { height: 540, samples: 4 },
  { height: 720, samples: 6 },
  { height: 1080, samples: 8 },
  { height: 1080, samples: 16 },
  { height: 1080, samples: 32 },
].map((q) => ({ ...q, cost: q.samples * (q.height / 1080) ** 2 }));

const VS = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position = vec4(p*2.-1.,0.,1.); }`;

const HEAD = `#version 300 es
precision highp float; precision highp int; out vec4 o;
${SRGB}`;

const FS_SAMPLE = `${HEAD}
uniform sampler2D canvas2d; uniform vec2 res; uniform vec2 jitter; uniform float weight;
uniform bool field; uniform vec2 center;
uniform float w, invL, kappa, amp, phase, bend, h0, inkT, duty, dutyAmp;
uniform vec3 cWhite, cCobalt, cInk;
vec3 stripes(vec2 p){
  // 布のような横ずれ。横方向の微分を常に正に保ち、縞がちぎれて島になるのを防ぐ
  float ph = 6.2832*p.x/1040. + 1.15*sin(6.2832*p.y/1750. + bend) + .55*sin(6.2832*p.y/2600. - .6*bend) + phase;
  float x = p.x + amp*(118.*sin(ph) + 16.*sin(2.*ph + .9));
  vec2 d = vec2(x, p.y) - center;
  // 縦線の束を、同じ点を通る円の束へ曲げる。kappa=0 で直線、1 で同心円
  float a = (1.-kappa)*abs(d.x);
  float r = (a + sqrt(a*a + kappa*(2.-kappa)*(d.x*d.x + d.y*d.y*step(1e-6,kappa))))/(2.-kappa);
  float s = r/w;
  float u = invL > 1e-5 ? log(1. + s*invL)/invL : s;
  if (u < h0) return cInk;
  float v = mod(u, 2.) - 1.;
  float hw = duty + dutyAmp*cos(ph + .6);
  float n = floor((u+1.)*.5); // 墨の縞の番号
  float ink = .5*(1. - smoothstep(0., 1., clamp((inkT - .03*n)/.42, 0., 1.)));
  if (ink > 0. && 1.-abs(v) < ink + 1e-4) return cInk;
  return abs(v) < hw ? cWhite : cCobalt;
}
void main(){
  vec2 uv = gl_FragCoord.xy/res;
  vec4 c = texture(canvas2d, vec2(uv.x, 1.-uv.y));
  vec3 rgb;
  if (field) {
    vec2 p = (gl_FragCoord.xy + jitter)/res*vec2(1920.,1080.); p.y = 1080.-p.y;
    vec3 f = lin(stripes(p));
    vec3 top = c.a > 0. ? lin(c.rgb/c.a) : vec3(0.);
    rgb = mix(f, top, c.a);
  } else rgb = lin(c.rgb);
  o = vec4(rgb*weight, 1.);
}`;

const FS_OUT = `${HEAD} uniform sampler2D acc; void main(){ o = vec4(enc(clamp(texelFetch(acc, ivec2(gl_FragCoord.xy), 0).rgb, 0., 1.)), 1.); }`;

function createRenderer(T) {
  const stage = document.getElementById("stage");
  const gl = stage.getContext("webgl2", { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  if (!gl) throw new Error("WebGL 2 を使えない");
  const float = gl.getExtension("EXT_color_buffer_float");
  if (!float && !gl.getExtension("EXT_color_buffer_half_float")) throw new Error("浮動小数点のバッファに描けない");
  // 32 ビットの加算合成ができない GPU（スマートフォンに多い）では、例外が出ずに真っ黒になるので 16 ビットにする
  const ACC = float && gl.getExtension("EXT_float_blend") ? gl.RGBA32F : gl.RGBA16F;
  const cv = document.createElement("canvas");
  const g = cv.getContext("2d");

  const program = (fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const cache = {};
    return { p, u: (n) => (cache[n] ??= gl.getUniformLocation(p, n)) };
  };
  const sample = program(FS_SAMPLE);
  const out = program(FS_OUT);

  const nearest = () => {
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  };
  const src = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, src);
  nearest();
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const fbo = gl.createFramebuffer();
  let acc = null;
  let W = 0;
  let H = 0;
  const resize = (height) => {
    if (height === H) return;
    H = height;
    W = (height * 16) / 9;
    for (const c of [stage, cv]) { c.width = W; c.height = H; }
    gl.viewport(0, 0, W, H);
    gl.deleteTexture(acc);
    acc = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, acc);
    gl.texStorage2D(gl.TEXTURE_2D, 1, ACC, W, H);
    nearest();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, acc, 0);
  };
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const pixel = new Uint8Array(4);

  return function render(time, { height, samples }) {
    resize(height);
    // 書き出しは秒で時刻を渡してくる。コマ番号に戻して、丸め誤差で露光がずれないようにする
    const frame = Math.round(time * T.fps);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(sample.p);
    gl.uniform2f(sample.u("res"), W, H);
    gl.uniform1f(sample.u("weight"), 1 / samples);
    gl.uniform3fv(sample.u("cWhite"), rgb(C.white));
    gl.uniform3fv(sample.u("cCobalt"), rgb(C.cobalt));
    gl.uniform3fv(sample.u("cInk"), rgb(C.ink));
    for (let i = 0; i < samples; i++) {
      // 露光はコマの時刻から始める。前へはみ出すと、音の頭より先に動いて見える
      const t = (frame + (SHUTTER * (i + 0.5)) / samples) / T.fps;
      g.setTransform(W / 1920, 0, 0, H / 1080, 0, 0);
      const field = draw(g, T, t);
      gl.bindTexture(gl.TEXTURE_2D, src);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      gl.uniform1i(sample.u("field"), field ? 1 : 0);
      if (field) {
        const jx = ((i + 1) * 0.7548776662) % 1;
        const jy = ((i + 1) * 0.5698402910) % 1;
        gl.uniform2f(sample.u("jitter"), jx - 0.5, jy - 0.5);
        gl.uniform2fv(sample.u("center"), field.center);
        for (const k of ["w", "invL", "kappa", "amp", "phase", "bend", "h0", "inkT", "duty", "dutyAmp"]) gl.uniform1f(sample.u(k), field[k]);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(out.p);
    gl.bindTexture(gl.TEXTURE_2D, acc);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 1 画素を読み戻して描画を終わらせる。gl.finish() は完了前に戻ることがある
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
}

mountWork(async () => {
  const response = await fetch(new URL("./timeline.json", import.meta.url));
  if (!response.ok) throw new Error(`timeline.json: ${response.status}`);
  const T = await response.json();
  return { duration: T.duration, fps: T.fps, posterTime: 18.8333, qualities: QUALITIES, create: () => createRenderer(T) };
});
