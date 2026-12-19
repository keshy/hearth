// Procedural textures built pixel by pixel like the C# (Texture2D.SetPixels → DataTexture).
// Row 0 is the bottom of the texture (v = 0), as in Unity, so UVs match the C# meshes.

import { THREE, Mathf, Color, Random } from "../core/Unity.js";
import { Conv } from "../core/Conv.js";

/** Pixel buffer of sRGB floats; finish() turns it into a mip-mapped, repeat-wrapped DataTexture. */
class Pixels {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Float32Array(w * h * 3);
  }
  set(x, y, r, g, b) {
    const i = (y * this.w + x) * 3;
    this.data[i] = r;
    this.data[i + 1] = g;
    this.data[i + 2] = b;
  }
  finish(name, wrap = THREE.RepeatWrapping) {
    const n = this.w * this.h;
    const bytes = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      bytes[i * 4] = Math.round(Mathf.clamp01(this.data[i * 3]) * 255);
      bytes[i * 4 + 1] = Math.round(Mathf.clamp01(this.data[i * 3 + 1]) * 255);
      bytes[i * 4 + 2] = Math.round(Mathf.clamp01(this.data[i * 3 + 2]) * 255);
      bytes[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(bytes, this.w, this.h, THREE.RGBAFormat, THREE.UnsignedByteType);
    return configure(tex, name, wrap);
  }
}

/** Shared texture setup: sRGB, wrapping, trilinear mipmaps, anisotropy 8. */
export function configure(tex, name, wrap = THREE.RepeatWrapping) {
  tex.name = name;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = wrap;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export const ProceduralTextures = {
  /** Outfield grass with mowing stripes along Z plus fine noise. */
  grass(baseColor, size = 512, stripes = 16) {
    const px = new Pixels(size, size);
    const light = baseColor.mul(1.12);
    const dark = baseColor.mul(0.88);
    for (let y = 0; y < size; y++) {
      const band = Math.floor((y * stripes) / size) % 2 === 0;
      const c = band ? light : dark;
      for (let x = 0; x < size; x++) {
        const n = Mathf.perlinNoise(x * 0.08, y * 0.08) * 0.08 + Random.value * 0.05 - 0.065;
        px.set(x, y, c.r + n, c.g + n * 1.2, c.b + n * 0.6);
      }
    }
    return px.finish("Grass");
  },

  /**
   * Pitch strip: dry straw centre, footmarks at both ends that darken with wear. Beyond the C#:
   * scuffed bowlers' footmarks and, with cracks > 0, a network of hairline cracks.
   */
  pitch(wear, greenness, w = 64, h = 512, cracks = 0) {
    const px = new Pixels(w, h);
    const dry = new Color(0.78, 0.70, 0.52);
    const green = new Color(0.52, 0.62, 0.36);
    const baseC = Color.lerp(dry, green, greenness);
    // Noise frequencies are per C# texel (64 x 512); scale them for higher resolutions.
    const sx = 64 / w, sy = 512 / h;
    // Footmark blobs: a few dark ellipses either side of the stumps, more with wear.
    const marks = [];
    const nMarks = 10 + Math.round(30 * wear);
    for (let i = 0; i < nMarks; i++) {
      const end = i % 2 === 0 ? 1 : -1;
      const along = 0.5 + end * Random.range(0.29, 0.43);
      const across = 0.5 + (Random.value < 0.5 ? -1 : 1) * Random.range(0.08, 0.42);
      marks.push({ u: across, v: along, ru: Random.range(0.03, 0.07), rv: Random.range(0.004, 0.009), k: Random.range(0.3, 1) * (0.25 + 0.75 * wear) });
    }
    for (let y = 0; y < h; y++) {
      const along = y / (h - 1);
      const endWear = Math.max(Mathf.inverseLerp(0.22, 0.06, along), Mathf.inverseLerp(0.78, 0.94, along));
      for (let x = 0; x < w; x++) {
        const u = x / (w - 1);
        const across = Math.abs(u - 0.5) * 2;
        const n = Mathf.perlinNoise(x * sx * 0.3, y * sy * 0.05) * 0.12 + Random.value * 0.06;
        const rough = endWear * (0.25 + 0.45 * wear) * (1 - across * 0.4);
        let r = baseC.r * (0.92 + n) - rough * 0.35;
        let g = baseC.g * (0.92 + n) - rough * 0.9 * 0.35;
        let b = baseC.b * (0.92 + n) - rough * 0.7 * 0.35;
        // Faint rolled stripes down the length.
        const roll = Math.floor(u * 6) % 2 === 0 ? 1.015 : 0.985;
        r *= roll; g *= roll; b *= roll;
        let m = 0;
        for (const f of marks) {
          const du = (u - f.u) / f.ru, dv = (along - f.v) / f.rv;
          const d = du * du + dv * dv;
          if (d < 1) m = Math.max(m, f.k * (1 - d));
        }
        if (m > 0) {
          const fine = 0.7 + 0.6 * Mathf.perlinNoise(x * 0.9, y * 0.9);
          r -= m * 0.16 * fine; g -= m * 0.15 * fine; b -= m * 0.1 * fine;
        }
        if (cracks > 0) {
          const c1 = Math.abs(Mathf.perlinNoise(x * sx * 0.12, y * sy * 0.02) - 0.5);
          const c2 = Math.abs(Mathf.perlinNoise(x * sx * 0.07 + 31.7, y * sy * 0.035 + 7.1) - 0.5);
          const line = Math.min(c1, c2);
          if (line < 0.012 * cracks) { r *= 0.62; g *= 0.6; b *= 0.58; }
        }
        if (across > 0.92) {
          r = Mathf.lerp(r, green.r * 0.9, 0.6);
          g = Mathf.lerp(g, green.g * 0.9, 0.6);
          b = Mathf.lerp(b, green.b * 0.9, 0.6);
        }
        px.set(x, y, r, g, b);
      }
    }
    return px.finish("Pitch", THREE.ClampToEdgeWrapping);
  },

  /** A stand full of spectators: seat colour with speckled shirts, rows darkening upward. */
  crowd(seat, fill, w = 512, h = 128) {
    const px = new Pixels(w, h);
    const shirts = [
      Color.white, new Color(0.1, 0.2, 0.6), new Color(0.9, 0.5, 0.1), new Color(0.8, 0.1, 0.1),
      new Color(0.95, 0.85, 0.2), new Color(0.1, 0.5, 0.2), new Color(0.15, 0.15, 0.15), new Color(0.4, 0.75, 0.95),
    ];
    // Each spectator is a 3 x 6 block: seat-back row, head, then shirt; empty seats show the seat colour.
    const pw = 3, ph = 6;
    for (let row = 0; row * ph < h; row++) {
      for (let col = 0; col * pw < w; col++) {
        const filled = Random.value < fill;
        const shirt = shirts[Random.rangeInt(0, shirts.length)].mul(Random.range(0.65, 1));
        const skin = Conv.skin(Random.value).mul(0.9);
        const seatShade = seat.mul(Random.range(0.85, 1.05));
        for (let dy = 0; dy < ph; dy++) {
          for (let dx = 0; dx < pw; dx++) {
            const x = col * pw + dx, y = row * ph + dy;
            if (x >= w || y >= h) continue;
            let c;
            if (dy === 0) c = seat.mul(0.5);
            else if (!filled) c = seatShade;
            else if (dy >= 4) c = dx === 1 ? skin : seatShade;
            else c = shirt;
            const k = Mathf.lerp(1, 0.8, y / h);
            px.set(x, y, c.r * k, c.g * k, c.b * k);
          }
        }
      }
    }
    return px.finish("Crowd");
  },

  solid(c) {
    const px = new Pixels(2, 2);
    for (let i = 0; i < 4; i++) px.set(i % 2, i >> 1, c.r, c.g, c.b);
    return px.finish("Solid");
  },
};
