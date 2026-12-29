// The two model resolutions have different meshes but share the same car
// coordinates. Work in that frame so paint, trim and lamps bend together.
import * as THREE from "three";

const regions = `
  uniform vec4 panelHits;   // front, rear, left, right
  uniform float roofHit, impactPeak;

  vec4 panelMask( vec3 p ) {
    float bumper = smoothstep( 0.02, 0.18, p.y ) * ( 1.0 - smoothstep( 0.62, 0.94, p.y ) );
    float door = smoothstep( 0.09, 0.28, p.y ) * ( 1.0 - smoothstep( 0.60, 0.88, p.y ) );
    float middle = 1.0 - 0.72 * smoothstep( 0.15, 0.53, abs( p.z - 0.48 ) );
    vec2 ends = vec2( smoothstep( 0.67, 0.99, p.z ), 1.0 - smoothstep( 0.01, 0.34, p.z ) );
    vec2 across = 1.0 - 0.60 * smoothstep( vec2( 0.08 ), vec2( 0.51 ), abs( p.xx - vec2( 0.59, 0.44 ) ) );
    vec2 sides = vec2( smoothstep( 0.66, 0.98, p.x ), 1.0 - smoothstep( 0.02, 0.34, p.x ) );
    return vec4( ends * bumper * across, sides * door * middle );
  }

  float roofMask( vec3 p ) {
    return smoothstep( 0.67, 0.95, p.y ) * ( 1.0 - 0.8 * smoothstep( 0.13, 0.44, abs( p.z - 0.49 ) ) );
  }`;

const dents = `
  uniform mat4 meshToPanel;
  uniform mat3 panelToMesh;

  vec3 panelBend( vec3 p ) {
    vec4 hit = panelMask( p ) * smoothstep( vec4( 0.22 ), vec4( 0.92 ), panelHits );
    float top = roofMask( p ) * smoothstep( 0.22, 0.92, roofHit );
    float crossFold = 1.0 - 0.28 * smoothstep( 0.025, 0.18, abs( p.x + p.y * 0.4 - 0.68 ) );
    float doorFold = 1.0 - 0.30 * smoothstep( 0.025, 0.14, abs( p.y - p.z * 0.19 - 0.27 ) );
    float roofFold = 1.0 - 0.24 * smoothstep( 0.028, 0.21, abs( p.z - p.x * 0.24 - 0.38 ) );
    return vec3( ( hit.w - hit.z ) * 0.13 * doorFold,
      -( top * 0.19 * roofFold + ( hit.x + hit.y ) * 0.043 * crossFold ),
      ( hit.y - hit.x ) * 0.10 * crossFold );
  }`;

// Derivatives compare the original and bent triangle in view space. This
// tilts the existing smooth normal, retaining the model's original shading
// on any panel that has not moved.
const dentNormal = `
  #ifndef FLAT_SHADED
    if ( impactPeak > 0.22 ) {
      vec3 before = cross( dFdx( vPanelBase ), dFdy( vPanelBase ) );
      vec3 after = cross( dFdx( vViewPosition ), dFdy( vViewPosition ) );
      if ( min( dot( before, before ), dot( after, after ) ) > 1e-18 ) {
        vec3 a = normalize( before ), b = normalize( after );
        normal = normalize( normal + ( b - a ) * ( dot( normal, a ) < 0.0 ? -1.0 : 1.0 ) );
        nonPerturbedNormal = normal;
      }
    }
  #endif`;

const scuffs = `
  float panelWear = 0.0;
  if ( impactPeak > 0.015 ) {
    vec4 hit = panelMask( vPanelAt ) * panelHits;
    float endHit = max( hit.x, hit.y ), sideHit = max( hit.z, hit.w );
    float topHit = roofMask( vPanelAt ) * roofHit;
    float damage = max( topHit, max( endHit, sideHit ) );
    vec2 p = endHit > sideHit ? vPanelAt.xy : vPanelAt.zy;
    if ( topHit > max( endHit, sideHit ) ) p = vPanelAt.xz;

    // A rubbed patch with a few broken scratches along the contact line.
    float line = p.y - ( 0.31 + ( p.x - 0.45 ) * 0.12 + sin( p.x * 29.0 ) * 0.007 );
    float run = smoothstep( 0.10, 0.24, p.x ) * ( 1.0 - smoothstep( 0.73, 0.91, p.x ) );
    float grain = 0.72 + 0.28 * sin( p.x * 76.0 + sin( p.y * 36.0 ) ) * sin( p.y * 109.0 - p.x * 23.0 );
    float band = ( 1.0 - smoothstep( 0.03, 0.12, abs( line ) ) ) * run;
    float haze = smoothstep( 0.018, 0.42, damage ) * band * grain * 0.68;
    float edge = min( 0.012, fwidth( line ) * 0.6 );
    vec3 scores = 1.0 - smoothstep( vec3( 0.002 ), vec3( 0.006 + edge ), abs( line - vec3( 0.0, 0.029, -0.021 ) ) );
    scores *= 0.28 + 0.72 * smoothstep( vec3( -0.6 ), vec3( 0.48 ), sin( p.x * vec3( 31.0, 44.0, 50.0 ) + vec3( 1.5, 2.7, 4.1 ) ) );
    float score = max( scores.x, max( scores.y, scores.z ) * 0.72 ) * run * smoothstep( 0.025, 0.38, damage ) * 0.78;

    float brightness = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    vec3 primer = mix( vec3( 0.32, 0.30, 0.27 ), vec3( 0.042, 0.039, 0.034 ),
      smoothstep( 0.07, 0.51, brightness ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, primer, haze );
    diffuseColor.rgb = mix( diffuseColor.rgb, mix( primer, vec3( 0.49, 0.46, 0.40 ), 0.45 ), score );
    panelWear = max( haze, score );
  }`;

function patch(material, uniforms, body, wears) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + (body ? (wears ? ":scuffed" : ":dented") : ":dent-shadow");
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const varying = body ? "varying vec3 vPanelAt, vPanelBase;" : "";
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${varying}\n${regions}\n${dents}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
      ${body ? "vPanelAt = vec3( 0.5 ); vPanelBase = vec3( 0.0 );" : ""}
      if ( impactPeak > 0.015 ) {
        vec3 at = ( meshToPanel * vec4( position, 1.0 ) ).xyz;
        if ( impactPeak > 0.22 ) transformed += panelToMesh * panelBend( at );
        ${body ? "vPanelAt = at; vPanelBase = -( modelViewMatrix * vec4( position, 1.0 ) ).xyz;" : ""}
      }`);
    if (!body) return;
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\n${varying}\n${regions}`)
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>\n${dentNormal}`);
    if (wears) {
      shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>\n${scuffs}`)
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.88, panelWear );")
        .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= 1.0 - panelWear * 0.9;
          material.clearcoatRoughness = mix( material.clearcoatRoughness, 0.64, panelWear );
        #endif`);
    }
  };
}

const level = (n) => Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;

export class BodyDamage {
  constructor({ lo, hi }) {
    const scale = hi.map((v, i) => 1 / (v - lo[i]));
    this.normalise = new THREE.Matrix4().makeScale(...scale);
    this.normalise.setPosition(...lo.map((v, i) => -v * scale[i]));
    this.uniforms = { panelHits: { value: new THREE.Vector4(0, 0, 0, 0) }, roofHit: { value: 0 }, impactPeak: { value: 0 } };
  }

  attach(mesh, wear) {
    const meshToPanel = new THREE.Matrix4().multiplyMatrices(this.normalise, mesh.matrix);
    const panelToMesh = new THREE.Matrix3().setFromMatrix4(meshToPanel).invert();
    const uniforms = { ...this.uniforms, meshToPanel: { value: meshToPanel }, panelToMesh: { value: panelToMesh } };
    patch(mesh.material, uniforms, true, wear);
    if (!mesh.castShadow) return null;
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    patch(depth, uniforms, false, false);
    mesh.customDepthMaterial = depth;
    return depth;
  }

  set(values) {
    const front = level(values?.[0]), rear = level(values?.[1]), left = level(values?.[2]);
    const right = level(values?.[3]), roof = level(values?.[4]);
    this.uniforms.panelHits.value.set(front, rear, left, right);
    this.uniforms.roofHit.value = roof;
    this.uniforms.impactPeak.value = Math.max(front, rear, left, right, roof);
  }
}
