/**
 * Christmas Star WebAR – Central Configuration
 * ============================================
 * Adjust URLs, asset paths, animation durations, star geometry calibration,
 * and visual intensity here without editing any core application logic.
 */

export const CONFIG = {
  /**
   * Asset paths relative to index.html.
   * targets.mind is compiled from the hand-painted Nativity star artwork
   * across unlit daylight, warm LED-lit, and evening backlit conditions.
   */
  assets: {
    targetMind: "./assets/targets.mind",
    panorama360: "./assets/panorama-360.webp",
    starReference: "./assets/star-reference.jpg"
  },

  /**
   * Scene timing durations (in seconds).
   */
  timings: {
    // Scene 02: Live flowing light currents & swirling sky sparkles over the scanned painting (2s)
    artworkAnimationDuration: 2.0,

    // Scene 03: Entire five-pointed star golden glow & crescendo into transition
    starGlowDuration: 4.0,

    // Scene 04: Rapid golden-white expansion to cover the viewport
    whiteFlashRampDuration: 0.75,

    // Scene 04: Pure white hold while stopping AR camera & mounting 360 scene
    whiteFlashHoldDuration: 1.0,

    // Scene 05: Smooth fade from pure white into the 360 panorama
    panoramaFadeInDuration: 1.4
  },

  /**
   * Pre-transition AR animation bounds over the scanned Nativity artwork
   * (MindAR anchor units: artwork width = 1.0, height = ~0.725).
   */
  artworkOverlay: {
    width: 1.0,
    aspect: 0.725,
    offsetZ: 0.003
  },

  /**
   * Calibrated 5-pointed star overlay geometry relative to the printed artwork.
   * Coordinates use MindAR anchor units (printed artwork width = 1.0, height = ~0.716).
   * Calibrated against assets/star-reference.jpg (physical cotton star with 1 point down).
   */
  starOverlay: {
    // Horizontal & vertical center offset relative to the Nativity artwork center
    offsetX: -0.04,
    offsetY: -0.04,
    // Keep Z nearly flush with the printed star surface to prevent parallax drift
    offsetZ: 0.002,

    // Uniform scale multiplier for fine-tuning the whole star silhouette
    scale: 1.0,

    // Outer tip radius & inner valley ratio derived from star-reference.jpg
    outerRadius: 1.17,
    innerRadiusRatio: 0.50,

    // 180° aligns one point straight down and two points up (matching star-reference.jpg).
    // Set to 0 if adapting to a star hung with one point straight up.
    rotationDeg: 180
  },

  /**
   * Visual quality & intensity controls.
   */
  visuals: {
    // Multiplier for particle count & visibility (e.g. 0.5 = subtle, 1.0 = balanced, 1.5 = rich)
    particleIntensity: 1.0,

    // Multiplier for star outline, halo, and light ray brightness (0.5 - 2.0)
    animationBrightness: 1.0
  },

  /**
   * MindAR image tracking & stabilization tuning.
   * Lower filterMinCF & filterBeta strongly suppress handheld jitter.
   */
  tracking: {
    // Number of lighting-variation targets compiled inside targets.mind (0=unlit, 1=LED, 2=evening LED)
    targetCount: 3,
    filterMinCF: 0.0001,
    filterBeta: 0.001,
    warmupTolerance: 4,
    missTolerance: 18,
    // Grace period (ms) to hold the last stable pose during brief hand wobble
    lostGracePeriodMs: 1200
  },

  /**
   * Scene 06 – 360-degree panorama viewer settings.
   */
  panorama: {
    initialYaw: 170,
    initialPitch: 25,
    initialFov: 110,
    minFov: 40,
    maxFov: 110,
    autoDriftSpeed: 0.035,
    enableGyroscope: true,
    invertDrag: false
  },

  /**
   * QR Generator defaults (for qr.html).
   */
  qr: {
    // Optional: set your final deployed HTTPS URL here (never localhost)
    defaultDeployedUrl: ""
  }
};
