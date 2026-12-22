// The look of the light, as one post-process pass over the 3D view.
// Daylight photos are graded for the time of day; at night the city's own
// lights are added: lit windows on walls, street lamps on roads and a glow
// over built-up areas, while parks and water stay dark. Lights are placed in
// city coordinates (meters east/north/up of the city's origin) so they stay
// put as the bird moves.
export const SKY_GLSL = `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform vec3 tint;
uniform float bright;
uniform float desat;
uniform float night;
uniform float lamps;
uniform mat3 toLocal;
uniform vec3 camLocal;
uniform float groundZ;
in vec2 v_textureCoordinates;

float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }

const vec3 WARM = vec3(1.0, 0.74, 0.40);
const vec3 COOL = vec3(0.80, 0.90, 1.0);
const vec3 SODIUM = vec3(1.0, 0.58, 0.22);
const vec3 LED = vec3(0.92, 0.95, 1.0);

void main() {
  vec4 c = texture(colorTexture, v_textureCoordinates);
  float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  vec3 col = mix(c.rgb, vec3(l), desat) * tint * bright;

  if (night > 0.01) {
    float depth = czm_readDepth(depthTexture, v_textureCoordinates);
    if (depth > 0.0 && depth < 1.0) {
      vec4 eye = czm_inverseProjection * vec4(2.0 * v_textureCoordinates - 1.0, depth, 1.0);
      eye /= eye.w;
      vec3 p = toLocal * (mat3(czm_inverseView) * eye.xyz) + camLocal;
      vec3 n = normalize(cross(dFdx(p), dFdy(p)));
      float footprint = length(fwidth(p));

      // What the daylight photo shows: grey and beige are built up; green
      // is trees and grass, blue is water. Only built-up places get lights.
      float mx = max(c.r, max(c.g, c.b));
      float sat = mx - min(c.r, min(c.g, c.b));
      float green = smoothstep(0.02, 0.08, c.g - max(c.r, c.b));
      float water = smoothstep(0.03, 0.10, c.b - max(c.r, c.g));
      float built = (1.0 - smoothstep(0.12, 0.30, sat)) * (1.0 - green) * (1.0 - water) * smoothstep(0.06, 0.18, mx);
      // Water and open plazas are smooth; streets and buildings are busy
      // with detail, which is where the lights are.
      vec2 px = 3.0 / czm_viewport.zw;
      vec3 W = vec3(0.299, 0.587, 0.114);
      float l1 = dot(texture(colorTexture, v_textureCoordinates + vec2(px.x, 0.0)).rgb, W);
      float l2 = dot(texture(colorTexture, v_textureCoordinates - vec2(px.x, 0.0)).rgb, W);
      float l3 = dot(texture(colorTexture, v_textureCoordinates + vec2(0.0, px.y)).rgb, W);
      float l4 = dot(texture(colorTexture, v_textureCoordinates - vec2(0.0, px.y)).rgb, W);
      float lc = dot(c.rgb, W);
      float busy = smoothstep(0.015, 0.07, abs(l1 - l2) + abs(l3 - l4) + 0.5 * abs(4.0 * lc - l1 - l2 - l3 - l4));
      built *= busy;

      vec3 light = vec3(0.0);
      float wall = 1.0 - smoothstep(0.25, 0.45, abs(n.z));
      if (wall > 0.0) {
        vec2 h = normalize(n.xy + 1e-5);
        float along = dot(p.xy, vec2(-h.y, h.x));
        float plane = floor(dot(p.xy, h) / 3.0);
        vec2 g = vec2(along / 2.8, p.z / 3.4);
        vec2 cell = floor(g);
        vec2 f = fract(g);
        float pane = step(0.18, f.x) * step(f.x, 0.82) * step(0.28, f.y) * step(f.y, 0.82);
        float lit = step(0.45, hash3(vec3(cell, plane)));
        vec3 hue = mix(WARM, COOL, step(0.78, hash3(vec3(cell.yx, plane + 7.0))));
        vec3 near = pane * lit * hue * (0.75 + 0.5 * hash2(cell + plane));
        vec3 far = hue * 0.26;
        light += wall * mix(near, far, smoothstep(0.35, 1.6, footprint)) * 1.7;
      }
      // Street lamps light pools on the ground; roofs stay dark.
      float flat_ = smoothstep(0.55, 0.8, abs(n.z)) * (1.0 - smoothstep(4.0, 10.0, p.z - groundZ));
      if (flat_ > 0.0) {
        vec2 cell = floor(p.xy / 24.0);
        vec2 spot = (cell + 0.2 + 0.6 * vec2(hash2(cell), hash2(cell + 3.1))) * 24.0;
        float d = length(p.xy - spot);
        vec3 hue = mix(SODIUM, LED, step(0.55, hash2(cell + 5.3)));
        float pool = exp(-d * d / 40.0) * step(0.3, hash2(cell + 9.7));
        vec3 avg = mix(SODIUM, LED, 0.45) * 0.15;
        light += flat_ * mix(hue * pool * 1.5, avg, smoothstep(1.0, 4.0, footprint));
      }
      float reach = 1.0 - smoothstep(7000.0, 12000.0, length(eye.xyz));
      col += light * built * reach * night * lamps;
    }
  }
  out_FragColor = vec4(col, c.a);
}`;

// A soft glow around anything brighter than the night city, so lights halo
// the way they do from the air.
export const GLOW_GLSL = `
uniform sampler2D colorTexture;
uniform float night;
in vec2 v_textureCoordinates;
void main() {
  vec4 c = texture(colorTexture, v_textureCoordinates);
  if (night < 0.01) {
    out_FragColor = c;
    return;
  }
  vec2 px = 1.0 / czm_viewport.zw;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.39996;
    float r = 2.0 + float(i) * 0.7;
    acc += max(texture(colorTexture, v_textureCoordinates + vec2(cos(a), sin(a)) * r * px).rgb - 0.33, 0.0);
  }
  out_FragColor = vec4(c.rgb + acc / 16.0 * 1.1 * night, c.a);
}`;
