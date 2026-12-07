import { CONFIG } from "../config.js";
import { ARController, describeCameraError } from "./ar-controller.js";
import { PanoramaViewer } from "./panorama.js";

const STATES = {
  WELCOME: "WELCOME",
  REQUESTING_CAMERA: "REQUESTING_CAMERA",
  SCANNING: "SCANNING",
  ARTWORK_ANIMATION: "ARTWORK_ANIMATION",
  STAR_GLOW: "STAR_GLOW",
  WHITE_FLASH: "WHITE_FLASH",
  PANORAMA: "PANORAMA"
};

class ChristmasStarApp {
  constructor() {
    this.dom = {
      starfieldBg: document.getElementById("starfield-bg"),
      welcomeScreen: document.getElementById("welcome-screen"),
      startBtn: document.getElementById("start-btn"),
      startBtnLabel: document.getElementById("start-btn-label"),
      loadingStatus: document.getElementById("loading-status"),
      permissionError: document.getElementById("permission-error"),
      permissionErrorText: document.getElementById("permission-error-text"),
      retryBtn: document.getElementById("retry-btn"),

      arContainer: document.getElementById("ar-container"),
      scanningOverlay: document.getElementById("scanning-overlay"),
      sequenceStatusPill: document.getElementById("sequence-status-pill"),
      sequenceStatusText: document.getElementById("sequence-status-text"),
      trackingLostHint: document.getElementById("tracking-lost-hint"),

      flashOverlay: document.getElementById("flash-overlay"),
      flashCore: document.getElementById("flash-core"),

      panoramaContainer: document.getElementById("panorama-container"),
      panoramaCanvasHost: document.getElementById("panorama-canvas-host"),
      panoramaHud: document.getElementById("panorama-hud"),
      panoramaHint: document.getElementById("panorama-hint"),
      gyroBtn: document.getElementById("gyro-btn")
    };

    this.state = STATES.WELCOME;
    this.sceneElapsed = 0;
    this.arController = null;
    this.panoramaViewer = null;

    this._flashCommitted = false;
    this._panoramaMounted = false;
  }

  init() {
    this.arController = new ARController(this.dom.arContainer, CONFIG, {
      onTargetFound: () => this._handleTargetFound(),
      onTargetLost: () => this._handleTargetLost(),
      onFrame: (dt, now, tracking) => this._stepARFrame(dt, now, tracking)
    });

    this.panoramaViewer = new PanoramaViewer(
      this.dom.panoramaCanvasHost,
      CONFIG,
      { onInteract: () => this._handlePanoramaInteraction() }
    );

    // Preload 360 panorama silently while visitor views welcome screen
    this.panoramaViewer.preload().catch(() => {});

    this.dom.startBtn.addEventListener("click", () => this._startARExperience());
    this.dom.retryBtn.addEventListener("click", () => this._startARExperience());
    this.dom.gyroBtn.addEventListener("click", () => this._requestGyroPermission());

    window.addEventListener("pagehide", () => this._cleanup());
  }

  async _startARExperience() {
    if (this.state === STATES.REQUESTING_CAMERA) return;
    this.state = STATES.REQUESTING_CAMERA;

    // Request iOS gyroscope permission right inside the initial tap gesture if applicable
    if (this.panoramaViewer.needsGyroPermissionPrompt()) {
      await this.panoramaViewer.enableGyroscope();
    }

    this.dom.permissionError.classList.add("is-hidden");
    this.dom.startBtn.disabled = true;
    this.dom.startBtnLabel.textContent = "Opening Camera…";
    this.dom.loadingStatus.classList.remove("is-hidden");

    try {
      await this.arController.start();

      // Transition from Scene 01 Welcome to Scene 01 Scanning
      this.state = STATES.SCANNING;
      this.sceneElapsed = 0;

      this.dom.welcomeScreen.classList.remove("is-active");
      this.dom.welcomeScreen.classList.add("is-hidden");
      this.dom.starfieldBg.classList.add("is-hidden");

      this.dom.scanningOverlay.classList.remove("is-hidden");
      this.dom.scanningOverlay.classList.remove("is-fading");
    } catch (err) {
      this.state = STATES.WELCOME;
      this.dom.startBtn.disabled = false;
      this.dom.startBtnLabel.textContent = "Start Experience";
      this.dom.loadingStatus.classList.add("is-hidden");

      const msg = await describeCameraError(err);
      this.dom.permissionErrorText.textContent = msg;
      this.dom.permissionError.classList.remove("is-hidden");

      this.arController.stopAndDispose();
      this.arController = new ARController(this.dom.arContainer, CONFIG, {
        onTargetFound: () => this._handleTargetFound(),
        onTargetLost: () => this._handleTargetLost(),
        onFrame: (dt, now, tracking) => this._stepARFrame(dt, now, tracking)
      });
    }
  }

  _handleTargetFound() {
    this.dom.trackingLostHint.classList.add("is-hidden");

    if (this.state === STATES.SCANNING) {
      this.state = STATES.ARTWORK_ANIMATION;
      this.sceneElapsed = 0;
      this.dom.scanningOverlay.classList.add("is-fading");
      this.dom.sequenceStatusText.textContent = "Hold steady — painting coming to life…";
      setTimeout(() => {
        if (this.state !== STATES.SCANNING) {
          this.dom.scanningOverlay.classList.add("is-hidden");
        }
        if (this.state === STATES.ARTWORK_ANIMATION || this.state === STATES.STAR_GLOW) {
          this.dom.sequenceStatusPill.classList.remove("is-hidden");
        }
      }, 600);
    }
  }

  _handleTargetLost() {
    // Sequence state is preserved; grace period logic in _stepARFrame prevents jarring drops
  }

  _stepARFrame(dt, _now, tracking) {
    if (this.state === STATES.SCANNING || this.state === STATES.WELCOME) {
      return { sceneState: this.state, progress: 0, showOverlay: false, lockPose: false };
    }

    if (this.state === STATES.WHITE_FLASH) {
      return { sceneState: STATES.WHITE_FLASH, progress: 1, showOverlay: true, lockPose: true };
    }

    if (this.state === STATES.PANORAMA) {
      return { sceneState: this.state, progress: 1, showOverlay: false, lockPose: true };
    }

    const inGraceWindow = tracking.msSinceLastSeen <= CONFIG.tracking.lostGracePeriodMs;
    const isNearStarClimax =
      this.state === STATES.STAR_GLOW &&
      this.sceneElapsed / CONFIG.timings.starGlowDuration > 0.84;

    const shouldAdvance = tracking.isTargetVisible || inGraceWindow || isNearStarClimax;

    if (!shouldAdvance) {
      this.dom.sequenceStatusPill.classList.add("is-hidden");
      this.dom.trackingLostHint.classList.remove("is-hidden");
      return {
        sceneState: this.state,
        progress: this._getCurrentSceneProgress(),
        showOverlay: false,
        lockPose: false
      };
    }

    this.dom.trackingLostHint.classList.add("is-hidden");
    if (this.dom.scanningOverlay.classList.contains("is-hidden")) {
      this.dom.sequenceStatusPill.classList.remove("is-hidden");
    }
    this.sceneElapsed += dt;

    if (this.state === STATES.ARTWORK_ANIMATION) {
      if (this.sceneElapsed >= CONFIG.timings.artworkAnimationDuration) {
        this.state = STATES.STAR_GLOW;
        this.sceneElapsed = 0;
        this.dom.sequenceStatusText.textContent = "Keep holding steady — opening 360° view…";
      }
    } else if (this.state === STATES.STAR_GLOW) {
      if (this.sceneElapsed >= CONFIG.timings.starGlowDuration) {
        this._beginWhiteFlashSequence();
      }
    }

    return {
      sceneState: this.state,
      progress: this._getCurrentSceneProgress(),
      showOverlay: true,
      lockPose: isNearStarClimax
    };
  }

  _getCurrentSceneProgress() {
    if (this.state === STATES.ARTWORK_ANIMATION) {
      return Math.min(1, this.sceneElapsed / Math.max(0.01, CONFIG.timings.artworkAnimationDuration));
    }
    if (this.state === STATES.STAR_GLOW) {
      return Math.min(1, this.sceneElapsed / Math.max(0.01, CONFIG.timings.starGlowDuration));
    }
    return 1;
  }

  /**
   * SCENE 05 – Expanding golden-white flash -> pure white screen -> stop camera -> Scene 06.
   */
  _beginWhiteFlashSequence() {
    if (this._flashCommitted) return;
    this._flashCommitted = true;
    this.state = STATES.WHITE_FLASH;
    this.dom.sequenceStatusPill.classList.add("is-hidden");
    this.dom.trackingLostHint.classList.add("is-hidden");

    const rampMs = CONFIG.timings.whiteFlashRampDuration * 1000;
    const holdMs = CONFIG.timings.whiteFlashHoldDuration * 1000;
    const fadeMs = CONFIG.timings.panoramaFadeInDuration * 1000;

    this.dom.flashOverlay.classList.remove("is-hidden");
    this.dom.flashOverlay.style.opacity = "1";
    this.dom.flashOverlay.style.backgroundColor = "rgba(255, 255, 255, 0)";
    this.dom.flashCore.style.opacity = "0";
    this.dom.flashCore.style.transform = "translate(-50%, -50%) scale(0.15)";

    const rampStart = performance.now();

    const animateRamp = (now) => {
      const t = Math.min(1, (now - rampStart) / Math.max(1, rampMs));
      const eased = t * t * (3 - 2 * t);

      const scale = 0.15 + eased * 1.95;
      this.dom.flashCore.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      this.dom.flashCore.style.opacity = Math.min(1, eased * 1.45).toFixed(3);

      const bgAlpha = Math.max(0, (eased - 0.35) / 0.65);
      this.dom.flashOverlay.style.backgroundColor = `rgba(255, 255, 255, ${bgAlpha.toFixed(3)})`;

      if (t < 1) {
        requestAnimationFrame(animateRamp);
      } else {
        this._holdWhiteAndMountPanorama(holdMs, fadeMs);
      }
    };

    requestAnimationFrame(animateRamp);
  }

  async _holdWhiteAndMountPanorama(holdMs, fadeMs) {
    this.dom.flashOverlay.style.backgroundColor = "rgb(255, 255, 255)";
    this.dom.flashCore.style.opacity = "1";

    // Safely stop MindAR camera & free WebGL AR resources while viewport is pure white
    this.arController.stopAndDispose();

    this.dom.panoramaContainer.classList.remove("is-hidden");

    const mountPromise = (async () => {
      if (!this._panoramaMounted) {
        this._panoramaMounted = true;
        await this.panoramaViewer.init();
      }
    })();

    const waitPromise = new Promise((resolve) => setTimeout(resolve, holdMs));
    await Promise.all([mountPromise, waitPromise]);

    this._revealPanoramaFromWhite(fadeMs);
  }

  /**
   * SCENE 06 – Smooth fade from pure white into the 360-degree panorama.
   */
  _revealPanoramaFromWhite(fadeMs) {
    this.state = STATES.PANORAMA;

    if (this.panoramaViewer.needsGyroPermissionPrompt()) {
      this.dom.gyroBtn.classList.remove("is-hidden");
    }

    this.dom.panoramaHud.classList.remove("is-hidden");
    requestAnimationFrame(() => {
      this.dom.panoramaHud.classList.add("is-visible");
    });

    const fadeStart = performance.now();
    const fadeTick = (now) => {
      const t = Math.min(1, (now - fadeStart) / Math.max(1, fadeMs));
      const eased = 1 - Math.pow(1 - t, 3);
      this.dom.flashOverlay.style.opacity = (1 - eased).toFixed(3);

      if (t < 1) {
        requestAnimationFrame(fadeTick);
      } else {
        this.dom.flashOverlay.classList.add("is-hidden");
      }
    };
    requestAnimationFrame(fadeTick);
  }

  async _requestGyroPermission() {
    const granted = await this.panoramaViewer.enableGyroscope();
    this.dom.gyroBtn.classList.add("is-hidden");
    if (granted) {
      this._handlePanoramaInteraction();
    }
  }

  _handlePanoramaInteraction() {
    if (this.state !== STATES.PANORAMA) return;
    this.dom.panoramaHint.classList.add("is-faded");
  }

  _cleanup() {
    this.arController?.stopAndDispose();
    this.panoramaViewer?.dispose();
  }
}

const app = new ChristmasStarApp();
app.init();
