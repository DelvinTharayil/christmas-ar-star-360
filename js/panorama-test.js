import { CONFIG } from "../config.js";
import { PanoramaViewer } from "./panorama.js";

class PanoramaTestLab {
  constructor() {
    this.dom = {
      host: document.getElementById("panorama-canvas-host"),
      flashOverlay: document.getElementById("flash-overlay"),
      flashCore: document.getElementById("flash-core"),

      panel: document.getElementById("pano-test-panel"),
      togglePanelBtn: document.getElementById("toggle-panel-btn"),

      statAngles: document.getElementById("stat-angles"),
      statFov: document.getElementById("stat-fov"),
      statGyro: document.getElementById("stat-gyro"),
      statImage: document.getElementById("stat-image"),

      fovSlider: document.getElementById("fov-slider"),
      autoDriftToggle: document.getElementById("auto-drift-toggle"),
      invertDragToggle: document.getElementById("invert-drag-toggle"),

      gyroToggleBtn: document.getElementById("gyro-toggle-btn"),
      recenterBtn: document.getElementById("recenter-btn"),
      replayFlashBtn: document.getElementById("replay-flash-btn"),
      customImageInput: document.getElementById("custom-image-input"),
      customResetRow: document.getElementById("custom-reset-row"),
      customImageName: document.getElementById("custom-image-name"),
      resetDefaultImgBtn: document.getElementById("reset-default-img-btn")
    };

    this.viewer = null;
    this._telemetryTimer = null;
    this._isFlashRunning = false;
  }

  async init() {
    this.viewer = new PanoramaViewer(this.dom.host, CONFIG, {
      onInteract: () => {
        if (this.dom.autoDriftToggle.checked) {
          this.dom.autoDriftToggle.checked = false;
        }
      }
    });

    await this.viewer.init();

    const tel = this.viewer.getTelemetry();
    this.dom.fovSlider.min = String(CONFIG.panorama.minFov);
    this.dom.fovSlider.max = String(CONFIG.panorama.maxFov);
    this.dom.fovSlider.value = String(Math.round(tel.fov));

    this._updateProjectionLabel(
      tel.imageWidth,
      tel.imageHeight,
      Math.abs(tel.imageWidth / Math.max(1, tel.imageHeight) - 2.0) <= 0.12
    );
    this._refreshGyroButton();

    this._bindEvents();
    this._telemetryTimer = setInterval(() => this._updateTelemetry(), 120);
    this._updateTelemetry();
  }

  _bindEvents() {
    this.dom.togglePanelBtn.addEventListener("click", () => {
      const hidden = this.dom.panel.classList.toggle("is-collapsed");
      this.dom.togglePanelBtn.textContent = hidden ? "Show Controls" : "Hide Controls";
    });

    this.dom.fovSlider.addEventListener("input", () => {
      this.viewer.setFov(Number(this.dom.fovSlider.value));
    });

    this.dom.autoDriftToggle.addEventListener("change", () => {
      this.viewer.setAutoDrift(this.dom.autoDriftToggle.checked);
    });

    this.dom.invertDragToggle.addEventListener("change", () => {
      this.viewer.setInvertDrag(this.dom.invertDragToggle.checked);
    });

    this.dom.gyroToggleBtn.addEventListener("click", async () => {
      if (this.viewer.gyroEnabled) {
        this.viewer.disableGyroscope();
      } else {
        await this.viewer.enableGyroscope();
      }
      this._refreshGyroButton();
      this._updateTelemetry();
    });

    this.dom.recenterBtn.addEventListener("click", () => {
      this.viewer.resetView();
      this.dom.autoDriftToggle.checked = Boolean(CONFIG.panorama.autoDriftSpeed);
      this.viewer.setAutoDrift(this.dom.autoDriftToggle.checked);
    });

    this.dom.replayFlashBtn.addEventListener("click", () => this._replayWhiteFlash());

    this.dom.customImageInput.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const objectUrl = URL.createObjectURL(file);
      try {
        const info = await this.viewer.loadImageSource(objectUrl);
        this.viewer.resetView();
        this._updateProjectionLabel(
          info.width,
          info.height,
          info.isNativeEquirectangular
        );
        this.dom.customImageName.textContent = file.name;
        this.dom.customResetRow.classList.remove("is-hidden");
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    });

    this.dom.resetDefaultImgBtn.addEventListener("click", async () => {
      const info = await this.viewer.loadImageSource(CONFIG.assets.panorama360);
      this.viewer.resetView();
      this._updateProjectionLabel(
        info.width,
        info.height,
        info.isNativeEquirectangular
      );
      this.dom.customImageInput.value = "";
      this.dom.customResetRow.classList.add("is-hidden");
    });

    window.addEventListener("pagehide", () => {
      if (this._telemetryTimer) clearInterval(this._telemetryTimer);
      this.viewer?.dispose();
    });
  }

  _refreshGyroButton() {
    if (this.viewer.gyroEnabled) {
      this.dom.gyroToggleBtn.textContent = "Pause 360° Motion";
    } else if (this.viewer.needsGyroPermissionPrompt()) {
      this.dom.gyroToggleBtn.textContent = "Enable 360° Motion";
    } else {
      this.dom.gyroToggleBtn.textContent = "Resume 360° Motion";
    }
  }

  _updateProjectionLabel(w, h, isNative2to1) {
    const mode = isNative2to1 ? "Native 2:1" : "Seamless 2:1";
    this.dom.statImage.textContent = `${w}×${h} (${mode})`;
  }

  _updateTelemetry() {
    if (!this.viewer) return;
    const t = this.viewer.getTelemetry();

    const normLon = (((Math.round(t.lon) % 360) + 360) % 360);
    this.dom.statAngles.textContent = `${normLon}° / ${Math.round(t.lat)}°`;
    this.dom.statFov.textContent = `${Math.round(t.fov)}°`;

    if (document.activeElement !== this.dom.fovSlider) {
      this.dom.fovSlider.value = String(Math.round(t.fov));
    }

    if (!t.gyroEnabled) {
      this.dom.statGyro.textContent = this.viewer.needsGyroPermissionPrompt()
        ? "Tap Enable Motion"
        : "Paused";
    } else if (t.gyroHasReading) {
      this.dom.statGyro.textContent = "Live Sensor Active";
    } else {
      this.dom.statGyro.textContent = "Waiting Sensor";
    }
  }

  _replayWhiteFlash() {
    if (this._isFlashRunning) return;
    this._isFlashRunning = true;

    const fadeMs = CONFIG.timings.panoramaFadeInDuration * 1000;
    const holdMs = 650;

    this.viewer.resetView();
    this.dom.flashOverlay.classList.remove("is-hidden");
    this.dom.flashOverlay.style.opacity = "1";
    this.dom.flashOverlay.style.backgroundColor = "rgb(255, 255, 255)";
    this.dom.flashCore.style.opacity = "1";
    this.dom.flashCore.style.transform = "translate(-50%, -50%) scale(2.1)";

    setTimeout(() => {
      const start = performance.now();
      const tick = (now) => {
        const p = Math.min(1, (now - start) / Math.max(1, fadeMs));
        const eased = 1 - Math.pow(1 - p, 3);
        this.dom.flashOverlay.style.opacity = (1 - eased).toFixed(3);
        if (p < 1) {
          requestAnimationFrame(tick);
        } else {
          this.dom.flashOverlay.classList.add("is-hidden");
          this._isFlashRunning = false;
        }
      };
      requestAnimationFrame(tick);
    }, holdMs);
  }
}

const lab = new PanoramaTestLab();
lab.init();
