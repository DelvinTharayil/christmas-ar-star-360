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

/**
 * Manages the Three.js scene graph & shaders for:
 * - Five-Pointed Star Golden Glow, Light Rays, Luminous Halo & Orbiting Particles
 *   anchored directly over the physical hand-painted Christmas Star.
 */
export class StarAnimationRig {
  constructor(config) {
    this.config = config;
    this.root = new THREE.Group();
    this.root.name = "ChristmasStarARRoot";

    this._disposables = {
      geometries: [],
      materials: [],
      textures: []
    };

    this.glowSpriteTex = createGlowSpriteTexture(128, false);
    this.flareSpriteTex = createGlowSpriteTexture(128, true);
    this._disposables.textures.push(this.glowSpriteTex, this.flareSpriteTex);

    this.elapsedTime = 0;

    this._createArtworkAnimationLayer();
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

  _createArtworkAnimationLayer() {
    const a = this.config.artworkOverlay || { width: 1.0, aspect: 0.725, offsetZ: 0.003 };
    const artW = a.width;
    const artH = a.width * a.aspect;
    const pad = 1.14;

    this.artworkGroup = new THREE.Group();
    this.artworkGroup.position.set(0, 0, a.offsetZ);
    this.root.add(this.artworkGroup);

    // 1) Additive Flowing AR Shader (no border line):
    //    Flowing Starry Night sky swirl currents, Bethlehem-to-Manger golden light stream,
    //    and warm breathing candlelight directly over the physical hand-painted artwork
    const quadGeo = this._trackGeometry(new THREE.PlaneGeometry(artW * pad, artH * pad, 1, 1));
    this.artworkShaderMaterial = this._trackMaterial(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uProgress: { value: 0 },
          uAlpha: { value: 0 },
          uAspect: { value: a.aspect },
          uPad: { value: pad },
          uBrightness: { value: this.config.visuals.animationBrightness }
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uProgress;
          uniform float uAlpha;
          uniform float uAspect;
          uniform float uPad;
          uniform float uBrightness;
          varying vec2 vUv;

          void main() {
            if (uAlpha <= 0.004) discard;

            // Map padded quad UV into painting-normalized coordinates (width = 1.0, height = uAspect)
            vec2 p = (vUv - 0.5) * uPad * vec2(1.0, uAspect);

            // Soft feathered rectangular fade across all 4 corners (no visible hard border)
            float maskX = 1.0 - smoothstep(0.36, 0.55, abs(p.x));
            float maskY = 1.0 - smoothstep(0.36 * uAspect, 0.55 * uAspect, abs(p.y));
            float insideMask = maskX * maskY;

            // 1. Flowing Starry Night Sky Currents & Brush-Stroke Waves (upper painting sky)
            float skyMask = smoothstep(-0.08, 0.14, p.y) * insideMask;
            float flowX = p.x * 16.0 - uTime * 4.2 + sin(p.y * 18.0 + uTime * 2.5) * 1.4;
            float ribbonFlow = pow(max(0.0, sin(flowX + cos(p.y * 24.0 - uTime * 3.1) * 1.2)), 2.0);

            vec2 s1 = p - vec2(-0.28, 0.19);
            vec2 s2 = p - vec2(-0.01, 0.15);
            vec2 s3 = p - vec2(0.32, 0.17);
            float w1 = sin(length(s1) * 32.0 - atan(s1.y, s1.x) * 3.0 - uTime * 4.8);
            float w2 = sin(length(s2) * 30.0 + atan(s2.y, s2.x) * 3.0 - uTime * 4.4);
            float w3 = sin(length(s3) * 28.0 - atan(s3.y, s3.x) * 3.0 - uTime * 5.0);
            float swirlCurrents = (
              max(0.0, w1) * exp(-length(s1) * 3.1) +
              max(0.0, w2) * exp(-length(s2) * 3.3) +
              max(0.0, w3) * exp(-length(s3) * 3.3)
            );
            float skyFlow = (swirlCurrents * 0.85 + ribbonFlow * 0.48) * skyMask * smoothstep(0.0, 0.30, uProgress);

            // 2. Bethlehem Star Beacon & Flowing Descending Light Stream (upper-right sky -> manger)
            vec2 bPos = p - vec2(0.24, 0.185);
            float bDist = length(bPos);
            float bAngle = atan(bPos.y, bPos.x);
            float starSpike = pow(max(0.0, abs(cos(bAngle * 2.0))), 10.0) * exp(-bDist * 6.8);
            float downRayAngle = abs(bPos.x) / max(0.04, -bPos.y + 0.05);
            float streamRipple = 0.55 + 0.45 * sin(bPos.y * 38.0 + uTime * 6.4);
            float downRay = step(bPos.y, 0.02)
              * exp(-downRayAngle * 6.4)
              * exp(-max(0.0, -bPos.y) * 2.1)
              * streamRipple;

            // Curved golden stream flowing from Bethlehem star toward the Nativity stable
            vec2 toManger = vec2(-0.38, -0.285);
            float segT = clamp(dot(bPos, toManger) / dot(toManger, toManger), 0.0, 1.0);
            vec2 closestOnStream = bPos - toManger * segT;
            float streamWave = sin(segT * 26.0 - uTime * 6.5) * 0.5 + 0.5;
            float goldenStream = exp(-length(closestOnStream) * 11.5)
              * sin(segT * 3.14159265)
              * (0.45 + 0.55 * streamWave);

            float bethlehem = (exp(-bDist * 8.2) * 0.82 + starSpike + downRay * 0.72 + goldenStream * 0.85)
              * (0.85 + 0.15 * sin(uTime * 5.2))
              * smoothstep(0.0, 0.25, uProgress);

            // 3. Warm Manger & Hanging Lantern Hearth Breathing
            vec2 mPos = p - vec2(-0.14, -0.10);
            vec2 lPos = p - vec2(-0.19, 0.02);
            float pulse = 0.80 + 0.20 * sin(uTime * 5.4);
            float mangerGlow = (exp(-dot(mPos, mPos) * 34.0) * 0.72 + exp(-dot(lPos, lPos) * 95.0) * 0.88)
              * pulse * insideMask * smoothstep(0.05, 0.35, uProgress);

            // 4. Soft Golden-to-White Shimmer Highlights (kept balanced so NormalBlending mist carries the fog texture)
            float mistA = sin(p.x * 7.2 + p.y * 5.4 - uTime * 2.2 + cos(p.y * 6.2 - uTime * 1.4));
            float mistB = sin(p.x * 11.4 - p.y * 8.2 - uTime * 2.9 + sin(p.x * 6.8 + uTime * 1.8));
            float mistDensity = smoothstep(-0.35, 1.0, mistA * 0.55 + mistB * 0.45);
            float whitePhase = smoothstep(0.22, 0.96, uProgress);
            float wholeMist = (0.06 + 0.18 * mistDensity) * insideMask * smoothstep(0.0, 0.22, uProgress);

            vec3 goldCol = vec3(1.0, 0.84, 0.38);
            vec3 skyShimmerCol = vec3(0.55, 0.88, 1.0);
            vec3 warmAmber = vec3(1.0, 0.68, 0.24);
            vec3 coreWhite = vec3(1.0, 0.98, 0.88);
            vec3 mistTint = mix(vec3(1.0, 0.88, 0.56), vec3(0.99, 0.99, 1.0), whitePhase);

            vec3 col = vec3(0.0);
            col += mix(skyShimmerCol, goldCol, 0.42) * skyFlow * 0.68;
            col += mix(goldCol, coreWhite, 0.58) * bethlehem * 0.72;
            col += warmAmber * mangerGlow * 0.52;
            col += mistTint * wholeMist * mix(0.42, 0.65, whitePhase);

            float alpha = clamp(
              (skyFlow * 0.38 + bethlehem * 0.54 + mangerGlow * 0.34 + wholeMist * 0.35)
              * uAlpha * uBrightness * insideMask,
              0.0,
              0.88
            );
            if (alpha <= 0.004) discard;
            gl_FragColor = vec4(col * uAlpha * uBrightness * insideMask, alpha);
          }
        `
      })
    );

    // 1b) Normal-blended Full-Image Mist Veil so dark regions also visibly turn misty-white
    this.mistVeilMaterial = this._trackMaterial(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uTime: { value: 0 },
          uProgress: { value: 0 },
          uAlpha: { value: 0 },
          uAspect: { value: a.aspect },
          uPad: { value: pad }
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uProgress;
          uniform float uAlpha;
          uniform float uAspect;
          uniform float uPad;
          varying vec2 vUv;

          void main() {
            if (uAlpha <= 0.004) discard;

            vec2 p = (vUv - 0.5) * uPad * vec2(1.0, uAspect);
            float maskX = 1.0 - smoothstep(0.36, 0.55, abs(p.x));
            float maskY = 1.0 - smoothstep(0.36 * uAspect, 0.55 * uAspect, abs(p.y));
            float insideMask = maskX * maskY;
            if (insideMask <= 0.004) discard;

            // Drifting swirling fog billows across the whole image
            float m1 = sin(p.x * 6.5 + p.y * 4.8 - uTime * 2.0 + cos(p.y * 5.8 - uTime * 1.5));
            float m2 = sin(p.x * 10.2 - p.y * 7.6 - uTime * 2.7 + sin(p.x * 6.4 + uTime * 1.9));
            float m3 = cos(p.x * 13.5 + p.y * 11.0 - uTime * 3.1);
            float billow = smoothstep(-0.55, 0.95, m1 * 0.45 + m2 * 0.35 + m3 * 0.20);

            float ramp = smoothstep(0.0, 0.95, uProgress);
            float whitePhase = smoothstep(0.18, 0.95, uProgress);

            vec3 warmGoldMist = vec3(1.0, 0.92, 0.70);
            vec3 brightWhiteMist = vec3(0.99, 0.99, 1.0);
            vec3 mistColor = mix(warmGoldMist, brightWhiteMist, whitePhase);

            // Airy golden mist early, billowing toward soft luminous white mist by 2s
            float baseVeil = mix(0.08, 0.42, whitePhase);
            float mistAlpha = (baseVeil + billow * mix(0.24, 0.42, ramp)) * insideMask * uAlpha;
            mistAlpha = clamp(mistAlpha, 0.0, 0.80);
            if (mistAlpha <= 0.004) discard;

            gl_FragColor = vec4(mistColor, mistAlpha);
          }
        `
      })
    );

    this.mistVeilMesh = new THREE.Mesh(quadGeo, this.mistVeilMaterial);
    this.mistVeilMesh.renderOrder = 1;
    this.artworkGroup.add(this.mistVeilMesh);

    this.artworkShaderMesh = new THREE.Mesh(quadGeo, this.artworkShaderMaterial);
    this.artworkShaderMesh.renderOrder = 2;
    this.artworkGroup.add(this.artworkShaderMesh);

    // 2) Crisp Bethlehem Star Flare Sprite right over the painted star in upper-right sky
    this.bethlehemFlareMat = this._trackMaterial(
      new THREE.SpriteMaterial({
        map: this.flareSpriteTex,
        color: new THREE.Color(0xfff4c8),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.bethlehemFlare = new THREE.Sprite(this.bethlehemFlareMat);
    this.bethlehemFlare.position.set(artW * 0.24, artW * 0.185, 0.014);
    this.bethlehemFlare.scale.set(artW * 0.22, artW * 0.22, 1);
    this.artworkGroup.add(this.bethlehemFlare);

    const isLowPower =
      typeof navigator !== "undefined" &&
      ((navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
        (navigator.deviceMemory && navigator.deviceMemory <= 4));
    const intensity =
      Math.max(0.2, this.config.visuals.particleIntensity) * (isLowPower ? 0.72 : 1.0);
    const artCount = Math.round(170 * intensity);
    const artPos = new Float32Array(artCount * 3);
    const artSizes = new Float32Array(artCount);
    const artPhases = new Float32Array(artCount);
    // [kind (0=swirl, 1=full-canvas gold dust), cx_or_x0, cy_or_y0, radius_or_amp, phase, speed]
    const artSeeds = new Float32Array(artCount * 6);

    const swirlCenters = [
      { x: -0.28 * artW, y: 0.19 * artW },
      { x: -0.01 * artW, y: 0.15 * artW },
      { x: 0.25 * artW, y: 0.18 * artW }
    ];

    for (let i = 0; i < artCount; i++) {
      const isSwirl = i % 3 === 0;
      artSeeds[i * 6 + 0] = isSwirl ? 0 : 1;

      if (isSwirl) {
        const c = swirlCenters[i % swirlCenters.length];
        artSeeds[i * 6 + 1] = c.x;
        artSeeds[i * 6 + 2] = c.y;
        artSeeds[i * 6 + 3] = (0.04 + Math.random() * 0.16) * artW;
        artSeeds[i * 6 + 4] = Math.random() * Math.PI * 2;
        artSeeds[i * 6 + 5] = (0.6 + Math.random() * 0.85) * (i % 6 === 0 ? -1 : 1);
      } else {
        // Seed across the ENTIRE artwork width and height (foreground, stable, village & sky)
        artSeeds[i * 6 + 1] = (-0.46 + Math.random() * 0.92) * artW;
        artSeeds[i * 6 + 2] = (-0.34 + Math.random() * 0.64) * artW;
        artSeeds[i * 6 + 3] = (0.025 + Math.random() * 0.045) * artW;
        artSeeds[i * 6 + 4] = Math.random() * Math.PI * 2;
        artSeeds[i * 6 + 5] = 0.25 + Math.random() * 0.45;
      }

      artSizes[i] = isSwirl ? 0.6 + Math.random() * 1.15 : 0.75 + Math.random() * 1.45;
      artPhases[i] = artSeeds[i * 6 + 4];
    }

    const artGeo = this._trackGeometry(new THREE.BufferGeometry());
    artGeo.setAttribute("position", new THREE.BufferAttribute(artPos, 3));
    artGeo.setAttribute("aSize", new THREE.BufferAttribute(artSizes, 1));
    artGeo.setAttribute("aPhase", new THREE.BufferAttribute(artPhases, 1));

    this.artworkParticleData = { count: artCount, seeds: artSeeds, artW, artH };

    this.artworkParticleMat = this._trackMaterial(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uSprite: { value: this.glowSpriteTex },
          uTime: { value: 0 },
          uAlpha: { value: 0 },
          uPointScale: { value: 50.0 * Math.sqrt(intensity) }
        },
        vertexShader: /* glsl */ `
          attribute float aSize;
          attribute float aPhase;
          uniform float uTime;
          uniform float uPointScale;
          varying float vTwinkle;
          void main() {
            vTwinkle = 0.55 + 0.45 * sin(uTime * 5.2 + aPhase);
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            gl_PointSize = clamp((uPointScale * aSize * (0.85 + 0.25 * vTwinkle)) / max(-mvPosition.z, 0.35), 3.0, 44.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D uSprite;
          uniform float uAlpha;
          varying float vTwinkle;
          void main() {
            vec4 tex = texture2D(uSprite, gl_PointCoord);
            float alpha = tex.a * uAlpha * vTwinkle;
            if (alpha <= 0.01) discard;
            vec3 col = mix(vec3(1.0, 0.80, 0.32), vec3(1.0, 0.98, 0.86), tex.a);
            gl_FragColor = vec4(col, alpha);
          }
        `
      })
    );

    this.artworkParticles = new THREE.Points(artGeo, this.artworkParticleMat);
    this.artworkParticles.renderOrder = 3;
    this.artworkGroup.add(this.artworkParticles);

    this.artworkGroup.visible = false;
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

            // 1. Crisp luminous golden outline & five-pointed star aura (keeps painted center visible early)
            float centerWindow = mix(0.28, 1.0, smoothstep(0.45, 0.92, uIntensity));
            float centerHollow = mix(centerWindow, 1.0, smoothstep(0.25, 0.65, distFromCenter));
            float crispOutline = exp(-abs(d) * 52.0) * perimeterWave;
            float starBodyFill = (1.0 - smoothstep(-0.02, 0.04, d)) * (0.20 + 0.38 * smoothstep(0.25, 0.92, uIntensity)) * centerHollow;
            float innerEdgeGlow = exp(-max(-d, 0.0) * 6.5) * step(d, 0.0) * 0.65;
            float outerEdgeAura = exp(-max(d, 0.0) * 5.2) * 1.05;

            // 2. Strong luminous halo encompassing the entire star & surrounding air
            float starHalo = exp(-distFromCenter * mix(2.2, 0.88, clamp(uIntensity, 0.0, 1.0))) * centerHollow;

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
    const isLowPower =
      typeof navigator !== "undefined" &&
      ((navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
        (navigator.deviceMemory && navigator.deviceMemory <= 4));
    const intensity =
      Math.max(0.2, this.config.visuals.particleIntensity) * (isLowPower ? 0.72 : 1.0);
    const perimCount = Math.round(160 * intensity);
    const perimPositions = new Float32Array(perimCount * 3);
    const perimSeeds = new Float32Array(perimCount * 4); // [t0, speed, jitterAmp, size]

    // Precompute perimeter edge vectors & outward normals once for zero-allocation frame loops
    const edgeMeta = [];
    for (let e = 0; e < this.starVertices.length; e++) {
      const a = this.starVertices[e];
      const b = this.starVertices[(e + 1) % this.starVertices.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      edgeMeta.push({ ax: a.x, ay: a.y, dx, dy, nx: dy / len, ny: -dx / len });
    }
    this.starEdgeMeta = edgeMeta;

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
   * Updates artwork & star transition visuals based on sceneState & normalized progress [0..1].
   */
  update(sceneState, progress, dt) {
    this.elapsedTime += dt;
    this.starShaderMaterial.uniforms.uTime.value = this.elapsedTime;
    this.artworkShaderMaterial.uniforms.uTime.value = this.elapsedTime;
    this.mistVeilMaterial.uniforms.uTime.value = this.elapsedTime;

    if (sceneState === "SCANNING" || sceneState === "WELCOME") {
      this.artworkGroup.visible = false;
      this.starGroup.visible = false;
      return;
    }

    // Active artwork mist & dust: builds steadily to bright white mist at progress=1.0, then dissolves into star glow
    let artAlpha = 0;
    if (sceneState === "ARTWORK_ANIMATION") {
      artAlpha = THREE.MathUtils.smoothstep(progress, 0.0, 0.14);
    } else if (sceneState === "STAR_GLOW") {
      artAlpha = 1.0 - THREE.MathUtils.smoothstep(progress, 0.0, 0.34);
    }

    this.artworkGroup.visible = artAlpha > 0.005;
    if (this.artworkGroup.visible) {
      const pArt = sceneState === "ARTWORK_ANIMATION" ? progress : 1.0;
      const expandOut = sceneState === "ARTWORK_ANIMATION"
        ? THREE.MathUtils.smoothstep(progress, 0.78, 1.0)
        : 1.0;

      this.artworkShaderMaterial.uniforms.uProgress.value = pArt;
      this.artworkShaderMaterial.uniforms.uAlpha.value = artAlpha;
      this.mistVeilMaterial.uniforms.uProgress.value = pArt;
      this.mistVeilMaterial.uniforms.uAlpha.value = artAlpha;
      this.artworkParticleMat.uniforms.uTime.value = this.elapsedTime;

      const bPulse = 0.84 + 0.22 * Math.sin(this.elapsedTime * 4.6);
      const bGrow = THREE.MathUtils.lerp(0.75, 1.35, Math.min(1, pArt * 1.1));
      const bScale = this.artworkParticleData.artW * 0.24 * bPulse * bGrow;
      this.bethlehemFlare.scale.set(bScale, bScale, 1);
      this.bethlehemFlareMat.opacity = artAlpha * Math.min(1.0, this.config.visuals.animationBrightness) * 0.92;

      const aData = this.artworkParticleData;
      const aPosAttr = this.artworkParticles.geometry.getAttribute("position");
      for (let i = 0; i < aData.count; i++) {
        const kind = aData.seeds[i * 6 + 0];
        const v1 = aData.seeds[i * 6 + 1];
        const v2 = aData.seeds[i * 6 + 2];
        const v3 = aData.seeds[i * 6 + 3];
        const phase = aData.seeds[i * 6 + 4];
        const spd = aData.seeds[i * 6 + 5];

        let px;
        let py;
        if (kind < 0.5) {
          // Brisk flowing swirl inside painted Starry Night spirals
          const ang = phase + this.elapsedTime * spd * 1.9;
          const r = v3 * (1.0 + expandOut * 0.34);
          px = v1 + Math.cos(ang) * r;
          py = v2 + Math.sin(ang) * r * 0.78;
        } else {
          // Whole-picture drifting gold dust & mist motes flowing gently across canvas
          const cycle = (phase / (Math.PI * 2) + this.elapsedTime * spd * 0.45) % 1.0;
          px = v1 + Math.sin(this.elapsedTime * 2.2 + phase) * v3 + (cycle - 0.5) * 0.08;
          py = v2 + (cycle - 0.35) * aData.artH * 0.24 + Math.cos(this.elapsedTime * 1.9 + phase) * 0.015;
        }

        const pz = 0.004 + 0.005 * Math.sin(this.elapsedTime * 3.0 + phase);
        aPosAttr.setXYZ(i, px, py, pz);
      }
      aPosAttr.needsUpdate = true;
      this.artworkParticleMat.uniforms.uAlpha.value = artAlpha * 0.88;
    }

    // 5-Pointed Star Transition Layer: warms up smoothly at the tail of ARTWORK_ANIMATION,
    // then takes over across STAR_GLOW -> WHITE_FLASH
    let glowProgress = 0;
    if (sceneState === "ARTWORK_ANIMATION") {
      glowProgress = THREE.MathUtils.smoothstep(progress, 0.80, 1.0) * 0.22;
    } else if (sceneState === "STAR_GLOW") {
      glowProgress = THREE.MathUtils.lerp(0.22, 1.0, THREE.MathUtils.clamp(progress, 0, 1));
    } else if (sceneState === "WHITE_FLASH") {
      glowProgress = 1.0 + progress * 0.35;
    }

    this.starGroup.visible = glowProgress > 0.002;
    if (this.starGroup.visible) {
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
      const perimAlpha = THREE.MathUtils.smoothstep(glowProgress, 0.08, 0.45) * 0.92;
      this.perimeterParticles.visible = perimAlpha > 0.004;
      if (this.perimeterParticles.visible) {
        const pData = this.perimeterParticleData;
        const pPosAttr = this.perimeterParticles.geometry.getAttribute("position");
        const edges = this.starEdgeMeta;
        const edgeCount = edges.length;
        const speedBoost = 1.0 + glowProgress * 1.4;
        for (let i = 0; i < pData.count; i++) {
          const t0 = pData.seeds[i * 4 + 0];
          const spd = pData.seeds[i * 4 + 1];
          const jitter = pData.seeds[i * 4 + 2];
          const scaled = (((t0 + this.elapsedTime * spd * speedBoost) % 1) + 1) % 1 * edgeCount;
          const idx = Math.floor(scaled);
          const frac = scaled - idx;
          const e = edges[idx];
          const breathe = jitter + Math.sin(this.elapsedTime * 3.5 + i) * 0.018;
          pPosAttr.setXYZ(
            i,
            e.ax + e.dx * frac + e.nx * breathe,
            e.ay + e.dy * frac + e.ny * breathe,
            0.005 + 0.006 * Math.sin(this.elapsedTime * 2.4 + i)
          );
        }
        pPosAttr.needsUpdate = true;
        this.perimeterMaterial.uniforms.uAlpha.value = perimAlpha;
      }

      // Outward Starburst Sparks (skip CPU buffer updates before burst threshold)
      const burstAlpha = THREE.MathUtils.smoothstep(glowProgress, 0.35, 0.92) * 0.85;
      this.burstParticles.visible = burstAlpha > 0.004;
      if (this.burstParticles.visible) {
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
        this.burstMaterial.uniforms.uAlpha.value = burstAlpha;
      }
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
