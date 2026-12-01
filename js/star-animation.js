import * as THREE from "three";

/**
 * Generates a soft radial starlight sprite texture on an offscreen canvas.
 */
function createGlowSpriteTexture(size = 128, flareSpikes = false) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
  grad.addColorStop(0.22, "rgba(255, 244, 198, 0.92)");
  grad.addColorStop(0.48, "rgba(246, 196, 86, 0.44)");
  grad.addColorStop(0.8, "rgba(218, 146, 36, 0.10)");
  grad.addColorStop(1.0, "rgba(218, 146, 36, 0.0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  if (flareSpikes) {
    ctx.save();
    ctx.translate(half, half);
    ctx.globalCompositeOperation = "lighter";

    for (let i = 0; i < 2; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      const spikeGrad = ctx.createLinearGradient(-half, 0, half, 0);
      spikeGrad.addColorStop(0.0, "rgba(255, 245, 200, 0)");
      spikeGrad.addColorStop(0.38, "rgba(255, 232, 160, 0.45)");
      spikeGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.95)");
      spikeGrad.addColorStop(0.62, "rgba(255, 232, 160, 0.45)");
      spikeGrad.addColorStop(1.0, "rgba(255, 245, 200, 0)");

      ctx.fillStyle = spikeGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, half * 0.96, size * 0.045, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Computes the 10 perimeter vertices (5 outer tips + 5 inner valleys)
 * of the five-pointed star matching CONFIG.starOverlay calibration.
 */
function buildStarVertices(outerRadius, innerRadiusRatio, rotationDeg) {
  const innerRadius = outerRadius * innerRadiusRatio;
  const rotRad = THREE.MathUtils.degToRad(rotationDeg);
  const vertices = [];

  for (let i = 0; i < 10; i++) {
    // Base angle 0 aligns tip 0 straight UP (+Y); rotationDeg=180 flips tip 0 straight DOWN (-Y)
    const angleFromTop = (i * Math.PI) / 5 + rotRad;
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    vertices.push(
      new THREE.Vector2(
        Math.sin(angleFromTop) * radius,
        Math.cos(angleFromTop) * radius
      )
    );
  }
  return vertices;
}

/**
 * Samples a point + outward normal at normalized distance t in [0, 1) along the 10-edge star loop.
 */
function sampleStarPerimeter(vertices, t) {
  const count = vertices.length;
  const scaled = ((t % 1) + 1) % 1 * count;
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const a = vertices[idx];
  const b = vertices[(idx + 1) % count];

  const x = THREE.MathUtils.lerp(a.x, b.x, frac);
  const y = THREE.MathUtils.lerp(a.y, b.y, frac);

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  // Outward normal for clockwise vertex ordering
  const nx = dy / len;
  const ny = -dx / len;

  return { x, y, nx, ny };
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Manages the Three.js scene graph & shaders for:
 * - Scene 02: Natural White Artwork
 * - Scene 03: Organic Top-to-Bottom Colour Reveal + Particles
 * - Scene 04: Entire 5-Pointed Star Golden Glow, Rays, Outline, Halo & Particles
 */
export class StarAnimationRig {
  constructor(config, whiteTexture, colourTexture) {
    this.config = config;
    this.root = new THREE.Group();
    this.root.name = "ChristmasStarARRoot";

    this._disposables = {
      geometries: [],
      materials: [],
      textures: []
    };

    this.whiteTexture = whiteTexture;
    this.colourTexture = colourTexture;
    this.glowSpriteTex = createGlowSpriteTexture(128, false);
    this.flareSpriteTex = createGlowSpriteTexture(128, true);
    this._disposables.textures.push(this.glowSpriteTex, this.flareSpriteTex);

    this.elapsedTime = 0;

    this._createArtworkLayer();
    this._createRevealParticles();
    this._createStarGlowLayer();
  }

  _trackGeometry(geo) {
    this._disposables.geometries.push(geo);
    return geo;
  }

  _trackMaterial(mat) {
    this._disposables.materials.push(mat);
    return mat;
  }

  _createArtworkLayer() {
    const width = this.config.visuals.artworkWidth;
    const height = width * this.config.visuals.artworkAspect;

    const geometry = this._trackGeometry(new THREE.PlaneGeometry(width, height, 1, 1));

    this.artworkMaterial = this._trackMaterial(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uWhiteTex: { value: this.whiteTexture },
          uColorTex: { value: this.colourTexture },
          uReveal: { value: 0.0 },
          uGlow: { value: 0.0 },
          uTime: { value: 0.0 },
          uBrightness: { value: this.config.visuals.animationBrightness },
          uFeather: { value: this.config.visuals.artworkEdgeFeather }
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uWhiteTex;
          uniform sampler2D uColorTex;
          uniform float uReveal;
          uniform float uGlow;
          uniform float uTime;
          uniform float uBrightness;
          uniform float uFeather;
          varying vec2 vUv;

          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }

          float fbm(vec2 p) {
            float v = 0.0;
            float amp = 0.5;
            for (int i = 0; i < 4; i++) {
              v += amp * noise(p);
              p *= 2.04;
              amp *= 0.5;
            }
            return v;
          }

          // Smooth rounded-rectangle mask to avoid any visible rectangular corners
          float computeOrganicEdgeMask(vec2 uv) {
            vec2 centered = abs(uv - 0.5) * 2.0;
            float radius = 0.08;
            vec2 q = max(centered - (1.0 - radius), 0.0);
            float roundedDist = length(q) / radius;
            float borderMask = 1.0 - smoothstep(1.0 - uFeather * 2.4, 1.0, max(max(centered.x, centered.y), roundedDist * 0.92));

            // Extra gentle softening along the very top edge where cotton touches the paper corners
            float topSoft = smoothstep(0.0, 0.045, 1.0 - uv.y + 0.015 * (1.0 - abs(uv.x - 0.5) * 2.0));
            return borderMask * mix(0.65, 1.0, topSoft);
          }

          void main() {
            vec4 texWhite = texture2D(uWhiteTex, vUv);
            vec4 texColor = texture2D(uColorTex, vUv);

            float edgeMask = computeOrganicEdgeMask(vUv);
            if (edgeMask <= 0.002) discard;

            // Natural white paper opacity in Scene 02 transitioning to full vibrant colour
            float whiteAlpha = clamp(mix(texWhite.a, 0.88, 0.42), 0.0, 1.0);

            // Organic random multi-scale cloud emergence (coloured painting slowly fades up across pockets)
            float macroClouds = fbm(vUv * vec2(3.8, 3.0) + vec2(2.4, 5.1));
            float detailClouds = fbm(vUv * vec2(9.2, 7.6) + vec2(uTime * 0.03, -uTime * 0.03));
            float organicField = clamp(macroClouds * 0.68 + detailClouds * 0.32, 0.0, 1.0);

            float threshold = mix(-0.32, 1.32, uReveal);
            float patchReveal = smoothstep(organicField - 0.30, organicField + 0.22, threshold);
            // Blend with a gentle global fade so colours swell softly everywhere at once
            float colourMask = mix(patchReveal, smoothstep(0.0, 1.0, uReveal), 0.25);

            // Subtle warm golden shimmer right on the softly emerging edges
            float activeEnvelope = smoothstep(0.0, 0.12, uReveal) * smoothstep(1.0, 0.88, uReveal);
            float emergingShimmer = patchReveal * (1.0 - patchReveal) * 4.0 * activeEnvelope;

            // Blend black-and-white artwork to vibrant painted artwork
            vec3 baseColor = mix(texWhite.rgb, texColor.rgb * 1.08, colourMask);

            // Add radiant starlight along the emerging colour regions & Scene 04 crescendo
            vec3 goldGlow = vec3(1.0, 0.78, 0.28);
            vec3 warmWhite = vec3(1.0, 0.95, 0.82);

            baseColor += goldGlow * emergingShimmer * (0.36 * uBrightness);

            // Scene 04: softly warm the Nativity heart without creating a bright rectangular box
            float radialHeart = exp(-distance(vUv, vec2(0.5, 0.5)) * 2.8);
            float innerFade = smoothstep(0.0, 0.42, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
            baseColor += mix(goldGlow, warmWhite, uGlow * 0.5) * uGlow * radialHeart * innerFade * (0.28 * uBrightness);

            float finalAlpha = mix(whiteAlpha, texColor.a, colourMask) * edgeMask;
            finalAlpha = clamp(finalAlpha + emergingShimmer * 0.16 * edgeMask, 0.0, 1.0);
            // Gently dissolve the rectangular artwork seamlessly into the 5-pointed star bloom
            finalAlpha *= mix(1.0, 0.0, smoothstep(0.38, 0.86, uGlow));

            gl_FragColor = vec4(baseColor, finalAlpha);

            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `
      })
    );

    this.artworkMesh = new THREE.Mesh(geometry, this.artworkMaterial);
    this.artworkMesh.position.set(0, 0, 0);
    this.artworkMesh.renderOrder = 1;
    this.root.add(this.artworkMesh);
  }

  _createRevealParticles() {
    const intensity = Math.max(0.2, this.config.visuals.particleIntensity);
    const count = Math.round(110 * intensity);
    const width = this.config.visuals.artworkWidth;
    const height = width * this.config.visuals.artworkAspect;

    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4); // [xNorm, yJitter, speed, size]

    for (let i = 0; i < count; i++) {
      seeds[i * 4 + 0] = (Math.random() - 0.5) * width * 0.92;
      seeds[i * 4 + 1] = (Math.random() - 0.5) * height * 0.88;
      seeds[i * 4 + 2] = 0.55 + Math.random() * 1.1;
      seeds[i * 4 + 3] = 0.45 + Math.random() * 0.85;

      positions[i * 3 + 0] = seeds[i * 4 + 0];
      positions[i * 3 + 1] = seeds[i * 4 + 1];
      positions[i * 3 + 2] = 0.004 + Math.random() * 0.008;
    }

    const geometry = this._trackGeometry(new THREE.BufferGeometry());
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));

    this.revealParticleData = { count, seeds, height };

    this.revealParticlesMaterial = this._trackMaterial(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uSprite: { value: this.glowSpriteTex },
          uTime: { value: 0 },
          uReveal: { value: 0 },
          uAlpha: { value: 0 },
          uPointScale: { value: 52.0 * Math.sqrt(intensity) }
        },
        vertexShader: /* glsl */ `
          attribute vec4 aSeed;
          uniform float uTime;
          uniform float uReveal;
          uniform float uPointScale;
          varying float vTwinkle;
          varying float vSize;

          void main() {
            vec3 pos = position;
            pos.x += sin(uTime * aSeed.z * 2.1 + aSeed.x * 8.0) * 0.022;
            pos.y += sin(uTime * 1.8 + aSeed.y * 24.0) * 0.028 + 0.03 * fract(uTime * 0.35 + aSeed.z);
            vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
            gl_Position = projectionMatrix * mvPosition;

            vTwinkle = 0.55 + 0.45 * sin(uTime * 6.5 * aSeed.z + aSeed.x * 20.0);
            vSize = aSeed.w;
            gl_PointSize = clamp((uPointScale * aSeed.w) / max(-mvPosition.z, 0.35), 4.0, 44.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uSprite;
          uniform float uAlpha;
          varying float vTwinkle;
          varying float vSize;

          void main() {
            vec4 tex = texture2D(uSprite, gl_PointCoord);
            float alpha = tex.a * uAlpha * vTwinkle;
            if (alpha <= 0.01) discard;
            vec3 col = mix(vec3(1.0, 0.78, 0.30), vec3(1.0, 0.96, 0.80), tex.a);
            gl_FragColor = vec4(col, alpha);
          }
        `
      })
    );

    this.revealParticles = new THREE.Points(geometry, this.revealParticlesMaterial);
    this.revealParticles.renderOrder = 3;
    this.revealParticles.visible = false;
    this.root.add(this.revealParticles);
  }

  _createStarGlowLayer() {
    const s = this.config.starOverlay;
    const outerR = s.outerRadius * s.scale;
    const innerRatio = s.innerRadiusRatio;
    const rotDeg = s.rotationDeg;

    this.starGroup = new THREE.Group();
    this.starGroup.position.set(s.offsetX, s.offsetY, s.offsetZ);
    this.root.add(this.starGroup);

    this.starVertices = buildStarVertices(outerR, innerRatio, rotDeg);

    // 1) Analytic 5-Point Star SDF + Luminous Halo + Volumetric Light Rays Shader Quad
    const quadSpan = outerR * 3.4;
    const starQuadGeo = this._trackGeometry(new THREE.PlaneGeometry(quadSpan, quadSpan, 1, 1));

    this.starShaderMaterial = this._trackMaterial(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uIntensity: { value: 0 },
          uOuterR: { value: outerR },
          uInnerRatio: { value: innerRatio },
          uRotRad: { value: THREE.MathUtils.degToRad(rotDeg) },
          uBrightness: { value: this.config.visuals.animationBrightness }
        },
        vertexShader: /* glsl */ `
          varying vec2 vLocalPos;
          void main() {
            vLocalPos = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uIntensity;
          uniform float uOuterR;
          uniform float uInnerRatio;
          uniform float uRotRad;
          uniform float uBrightness;
          varying vec2 vLocalPos;

          // Exact signed distance to a 5-pointed star oriented with tip 0 along +Y at uRotRad=0
          float sdFivePointStar(vec2 p, float rOut, float rInRatio, float rotRad) {
            float c = cos(rotRad);
            float s = sin(rotRad);
            p = mat2(c, s, -s, c) * p;

            const float TWO_PI = 6.28318530718;
            float seg = TWO_PI / 5.0;
            float halfSeg = seg * 0.5;

            float a = atan(p.x, p.y);
            a = mod(a + seg * 5.0 + halfSeg, seg) - halfSeg;
            a = abs(a);

            vec2 q = length(p) * vec2(sin(a), cos(a));
            vec2 tip = vec2(0.0, rOut);
            vec2 valley = (rOut * rInRatio) * vec2(sin(halfSeg), cos(halfSeg));

            vec2 ab = valley - tip;
            vec2 aq = q - tip;
            float h = clamp(dot(aq, ab) / dot(ab, ab), 0.0, 1.0);
            float d = length(aq - ab * h);
            float sgn = sign(dot(aq, vec2(-ab.y, ab.x)));
            return d * sgn;
          }

          void main() {
            if (uIntensity <= 0.001) discard;

            float d = sdFivePointStar(vLocalPos, uOuterR, uInnerRatio, uRotRad);
            float distFromCenter = length(vLocalPos) / max(uOuterR, 0.001);
            float angle = atan(vLocalPos.y, vLocalPos.x);

            // Travelling energy shimmer along the star perimeter
            float perimeterWave = 0.78 + 0.22 * sin(angle * 5.0 - uTime * 3.8);
            float ramp = pow(clamp(uIntensity, 0.0, 1.35), 1.15);

            // 1. Crisp luminous golden outline & full five-pointed star glowing body
            float crispOutline = exp(-abs(d) * 52.0) * perimeterWave;
            float starBodyFill = (1.0 - smoothstep(-0.02, 0.04, d)) * (0.24 + 0.34 * smoothstep(0.2, 0.9, uIntensity));
            float innerEdgeGlow = exp(-max(-d, 0.0) * 6.5) * step(d, 0.0) * 0.65;
            float outerEdgeAura = exp(-max(d, 0.0) * 5.2) * 1.05;

            // 2. Strong luminous halo encompassing the entire star & surrounding air
            float starHalo = exp(-distFromCenter * mix(2.2, 0.88, clamp(uIntensity, 0.0, 1.0)));

            // 3. Emerging light rays radiating from the star's center & 5 points
            float rayBase = pow(max(0.0, cos((angle + uRotRad - 1.5707963) * 5.0)), 6.0);
            float fineRays = 0.5 + 0.5 * sin(angle * 15.0 + uTime * 1.4) * cos(angle * 10.0 - uTime * 0.9);
            float rayDecay = exp(-distFromCenter * mix(1.85, 0.72, clamp(uIntensity, 0.0, 1.0)));
            float rays = (rayBase * 0.75 + fineRays * 0.25) * rayDecay * smoothstep(0.16, 0.82, uIntensity);

            // 4. Incandescent core & full-star bloom crescendo
            float coreBloom = exp(-distFromCenter * distFromCenter * mix(3.2, 0.55, pow(clamp(uIntensity, 0.0, 1.0), 1.6)));

            vec3 warmGold = vec3(1.0, 0.74, 0.22);
            vec3 brightGold = vec3(1.0, 0.89, 0.52);
            vec3 incandescent = vec3(1.0, 0.98, 0.92);

            float power = ramp * uBrightness;
            vec3 color = vec3(0.0);
            color += brightGold * crispOutline * (1.28 * power);
            color += warmGold * (starBodyFill + innerEdgeGlow + outerEdgeAura) * (0.95 * power);
            color += mix(warmGold, brightGold, 0.45) * starHalo * (0.85 * power);
            color += mix(brightGold, incandescent, 0.5) * rays * (0.92 * power);
            color += incandescent * coreBloom * (pow(clamp(uIntensity, 0.0, 1.2), 2.1) * 1.35 * uBrightness);

            // Smooth outer quad boundary falloff so the shader quad never clips visibly
            float quadFade = 1.0 - smoothstep(1.15, 1.65, distFromCenter);
            color *= quadFade;

            float alpha = clamp(
              (crispOutline * 0.85 + (starBodyFill + innerEdgeGlow + outerEdgeAura) * 0.48 + starHalo * 0.58 + rays * 0.45 + coreBloom * 0.85)
              * ramp * uBrightness * quadFade,
              0.0,
              1.0
            );

            if (alpha <= 0.004) discard;
            gl_FragColor = vec4(color, alpha);
          }
        `
      })
    );

    this.starShaderMesh = new THREE.Mesh(starQuadGeo, this.starShaderMaterial);
    this.starShaderMesh.position.set(0, 0, 0.002);
    this.starShaderMesh.renderOrder = 2;
    this.starGroup.add(this.starShaderMesh);

    // 2) 5 Tip Star Flares (positioned on the 5 outer star tips)
    this.tipFlares = [];
    const flareMat = this._trackMaterial(
      new THREE.SpriteMaterial({
        map: this.flareSpriteTex,
        color: new THREE.Color(0xfff1ba),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.tipFlareMaterial = flareMat;

    for (let i = 0; i < 5; i++) {
      const tip = this.starVertices[i * 2];
      const sprite = new THREE.Sprite(flareMat);
      sprite.position.set(tip.x, tip.y, 0.02);
      const baseScale = outerR * 0.42;
      sprite.scale.set(baseScale, baseScale, 1);
      this.starGroup.add(sprite);
      this.tipFlares.push({ sprite, baseScale, phase: i * 1.25 });
    }

    // 3) Animated Golden Comet Particles Travelling Around the 5-Pointed Star Perimeter
    const intensity = Math.max(0.2, this.config.visuals.particleIntensity);
    const perimCount = Math.round(160 * intensity);
    const perimPositions = new Float32Array(perimCount * 3);
    const perimSeeds = new Float32Array(perimCount * 4); // [t0, speed, jitterAmp, size]

    for (let i = 0; i < perimCount; i++) {
      perimSeeds[i * 4 + 0] = i / perimCount + Math.random() * 0.02;
      perimSeeds[i * 4 + 1] = 0.055 + Math.random() * 0.045;
      perimSeeds[i * 4 + 2] = (Math.random() - 0.5) * 0.075;
      perimSeeds[i * 4 + 3] = 0.65 + Math.random() * 1.15;

      const pt = sampleStarPerimeter(this.starVertices, perimSeeds[i * 4 + 0]);
      perimPositions[i * 3 + 0] = pt.x;
      perimPositions[i * 3 + 1] = pt.y;
      perimPositions[i * 3 + 2] = 0.015 + Math.random() * 0.03;
    }

    const perimGeo = this._trackGeometry(new THREE.BufferGeometry());
    perimGeo.setAttribute("position", new THREE.BufferAttribute(perimPositions, 3));
    perimGeo.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(perimCount).map((_, idx) => perimSeeds[idx * 4 + 3]), 1));

    this.perimeterParticleData = { count: perimCount, seeds: perimSeeds, positions: perimPositions };

    this.perimeterMaterial = this._trackMaterial(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uSprite: { value: this.glowSpriteTex },
          uAlpha: { value: 0 },
          uPointScale: { value: 58.0 * Math.sqrt(intensity) }
        },
        vertexShader: /* glsl */ `
          attribute float aSize;
          uniform float uPointScale;
          varying float vSize;
          void main() {
            vSize = aSize;
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            gl_PointSize = clamp((uPointScale * aSize) / max(-mvPosition.z, 0.35), 4.0, 52.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uSprite;
          uniform float uAlpha;
          varying float vSize;
          void main() {
            vec4 tex = texture2D(uSprite, gl_PointCoord);
            float alpha = tex.a * uAlpha;
            if (alpha <= 0.01) discard;
            vec3 col = mix(vec3(1.0, 0.78, 0.25), vec3(1.0, 0.98, 0.88), tex.a);
            gl_FragColor = vec4(col, alpha);
          }
        `
      })
    );

    this.perimeterParticles = new THREE.Points(perimGeo, this.perimeterMaterial);
    this.perimeterParticles.renderOrder = 4;
    this.starGroup.add(this.perimeterParticles);

    // 4) Outward Radiating Starburst Sparks (blooming from the entire star into space)
    const burstCount = Math.round(135 * intensity);
    const burstPos = new Float32Array(burstCount * 3);
    const burstSeeds = new Float32Array(burstCount * 4); // [angle, radiusPhase, speed, size]

    for (let i = 0; i < burstCount; i++) {
      burstSeeds[i * 4 + 0] = Math.random() * Math.PI * 2;
      burstSeeds[i * 4 + 1] = Math.random();
      burstSeeds[i * 4 + 2] = 0.28 + Math.random() * 0.42;
      burstSeeds[i * 4 + 3] = 0.6 + Math.random() * 1.1;
    }

    const burstGeo = this._trackGeometry(new THREE.BufferGeometry());
    burstGeo.setAttribute("position", new THREE.BufferAttribute(burstPos, 3));
    burstGeo.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(burstCount).map((_, idx) => burstSeeds[idx * 4 + 3]), 1));

    this.burstParticleData = { count: burstCount, seeds: burstSeeds, positions: burstPos, outerR };

    this.burstMaterial = this._trackMaterial(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uSprite: { value: this.glowSpriteTex },
          uAlpha: { value: 0 },
          uPointScale: { value: 52.0 * Math.sqrt(intensity) }
        },
        vertexShader: /* glsl */ `
          attribute float aSize;
          uniform float uPointScale;
          void main() {
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            gl_PointSize = clamp((uPointScale * aSize) / max(-mvPosition.z, 0.35), 4.0, 48.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uSprite;
          uniform float uAlpha;
          void main() {
            vec4 tex = texture2D(uSprite, gl_PointCoord);
            float alpha = tex.a * uAlpha;
            if (alpha <= 0.01) discard;
            vec3 col = mix(vec3(1.0, 0.85, 0.42), vec3(1.0, 1.0, 0.94), tex.a);
            gl_FragColor = vec4(col, alpha);
          }
        `
      })
    );

    this.burstParticles = new THREE.Points(burstGeo, this.burstMaterial);
    this.burstParticles.renderOrder = 5;
    this.starGroup.add(this.burstParticles);

    this.starGroup.visible = false;
  }

  /**
   * Updates all AR visuals based on the active scene & normalized progress [0..1].
   */
  update(sceneState, progress, dt) {
    this.elapsedTime += dt;

    this.artworkMaterial.uniforms.uTime.value = this.elapsedTime;
    this.starShaderMaterial.uniforms.uTime.value = this.elapsedTime;

    if (sceneState === "WHITE_HOLD" || sceneState === "SCANNING") {
      this.artworkMaterial.uniforms.uReveal.value = 0.0;
      this.artworkMaterial.uniforms.uGlow.value = 0.0;
      this.revealParticles.visible = false;
      this.starGroup.visible = false;
      return;
    }

    if (sceneState === "COLOUR_REVEAL") {
      const easedReveal = easeInOutCubic(THREE.MathUtils.clamp(progress, 0, 1));
      this.artworkMaterial.uniforms.uReveal.value = easedReveal;
      this.artworkMaterial.uniforms.uGlow.value = 0.0;

      // Subtle random golden motes twinkling across the emerging artwork surface
      const envelope =
        THREE.MathUtils.smoothstep(progress, 0.0, 0.14) *
        (1.0 - THREE.MathUtils.smoothstep(progress, 0.85, 1.0));
      this.revealParticlesMaterial.uniforms.uTime.value = this.elapsedTime;
      this.revealParticlesMaterial.uniforms.uReveal.value = easedReveal;
      this.revealParticlesMaterial.uniforms.uAlpha.value = envelope * 0.78;
      this.revealParticles.visible = envelope > 0.01;
      this.starGroup.visible = false;
      return;
    }

    if (sceneState === "STAR_GLOW" || sceneState === "WHITE_FLASH") {
      const glowProgress =
        sceneState === "WHITE_FLASH" ? 1.0 + progress * 0.35 : THREE.MathUtils.clamp(progress, 0, 1);

      this.artworkMaterial.uniforms.uReveal.value = 1.0;
      this.artworkMaterial.uniforms.uGlow.value = THREE.MathUtils.smoothstep(glowProgress, 0.0, 1.0);
      this.revealParticles.visible = false;

      this.starGroup.visible = true;
      this.starShaderMaterial.uniforms.uIntensity.value = glowProgress;

      // 5 Outer Star Tip Flares
      const flareAlpha =
        THREE.MathUtils.smoothstep(glowProgress, 0.12, 0.65) *
        Math.min(1.0, this.config.visuals.animationBrightness);
      this.tipFlareMaterial.opacity = flareAlpha * 0.92;
      for (const flare of this.tipFlares) {
        const pulse = 0.82 + 0.32 * Math.sin(this.elapsedTime * 4.5 + flare.phase);
        const grow = THREE.MathUtils.lerp(0.65, 1.65, Math.min(glowProgress, 1.25));
        const scale = flare.baseScale * pulse * grow;
        flare.sprite.scale.set(scale, scale, 1);
      }

      // Perimeter Comet Particles orbiting the 5-pointed star outline
      const pData = this.perimeterParticleData;
      const pPosAttr = this.perimeterParticles.geometry.getAttribute("position");
      const speedBoost = 1.0 + glowProgress * 1.4;
      for (let i = 0; i < pData.count; i++) {
        const t0 = pData.seeds[i * 4 + 0];
        const spd = pData.seeds[i * 4 + 1];
        const jitter = pData.seeds[i * 4 + 2];
        const t = t0 + this.elapsedTime * spd * speedBoost;
        const sample = sampleStarPerimeter(this.starVertices, t);
        const breathe = jitter + Math.sin(this.elapsedTime * 3.5 + i) * 0.018;
        pPosAttr.setXYZ(
          i,
          sample.x + sample.nx * breathe,
          sample.y + sample.ny * breathe,
          0.005 + 0.006 * Math.sin(this.elapsedTime * 2.4 + i)
        );
      }
      pPosAttr.needsUpdate = true;
      this.perimeterMaterial.uniforms.uAlpha.value =
        THREE.MathUtils.smoothstep(glowProgress, 0.08, 0.45) * 0.92;

      // Outward Starburst Sparks (kept close to star plane to avoid floating parallax)
      const bData = this.burstParticleData;
      const bPosAttr = this.burstParticles.geometry.getAttribute("position");
      for (let i = 0; i < bData.count; i++) {
        const ang = bData.seeds[i * 4 + 0] + this.elapsedTime * 0.18;
        const rPhase = bData.seeds[i * 4 + 1];
        const spd = bData.seeds[i * 4 + 2];
        const cycle = (rPhase + this.elapsedTime * spd) % 1.0;
        const radius = bData.outerR * (0.28 + cycle * 1.35);
        bPosAttr.setXYZ(
          i,
          Math.cos(ang) * radius,
          Math.sin(ang) * radius,
          0.006 + cycle * 0.045
        );
      }
      bPosAttr.needsUpdate = true;
      this.burstMaterial.uniforms.uAlpha.value =
        THREE.MathUtils.smoothstep(glowProgress, 0.35, 0.92) * 0.85;
    }
  }

  dispose() {
    for (const geo of this._disposables.geometries) {
      geo.dispose();
    }
    for (const mat of this._disposables.materials) {
      mat.dispose();
    }
    for (const tex of this._disposables.textures) {
      tex.dispose();
    }
    this._disposables.geometries.length = 0;
    this._disposables.materials.length = 0;
    this._disposables.textures.length = 0;
  }
}
