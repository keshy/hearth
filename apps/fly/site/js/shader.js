// The look of the light, as one post-process pass over the 3D view. The
// city photos are taken in daylight, so they are graded for the time of day.
export const SKY_GLSL = `
uniform sampler2D colorTexture;
uniform vec3 tint;
uniform float bright;
uniform float desat;
in vec2 v_textureCoordinates;
void main() {
  vec4 c = texture(colorTexture, v_textureCoordinates);
  float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  out_FragColor = vec4(mix(c.rgb, vec3(l), desat) * tint * bright, c.a);
}`;

// Headset lenses bend the picture into a pincushion, so each eye's half is
// pre-bent into a barrel that the lens straightens out again.
export const LENS_GLSL = `
uniform sampler2D colorTexture;
uniform float k1;
uniform float k2;
uniform float aspect;
in vec2 v_textureCoordinates;
void main() {
  vec2 uv = v_textureCoordinates;
  float right = step(0.5, uv.x);
  vec2 eye = vec2(uv.x * 2.0 - right, uv.y);
  vec2 p = (eye - 0.5) * vec2(aspect, 1.0);
  float r2 = dot(p, p) * 4.0;
  vec2 q = p * (1.0 + k1 * r2 + k2 * r2 * r2) / (1.0 + k1 + k2) / vec2(aspect, 1.0) + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) {
    out_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  out_FragColor = texture(colorTexture, vec2((q.x + right) * 0.5, q.y));
}`;
