// sRGB と線形光の変換。平均・重ね合わせは線形光で行い、最後に戻す
export const SRGB = /* glsl */ `
vec3 lin(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(.04045, c)); }
vec3 enc(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1./2.4))-.055, step(.0031308, c)); }
`;
