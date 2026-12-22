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
