import * as THREE from "three";

/**
 * Loads an HTMLImageElement cleanly with CORS anonymous fallback.
 */
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = async () => {
      // Pre-decode on worker thread so white-to-360 transition stays stutter-free
      if (typeof img.decode === "function") {
        try {
          await img.decode();
        } catch (_) {
          // Safe fallback if decode rejects after load
        }
      }
      resolve(img);
    };
    img.onerror = () => reject(new Error(`Failed to load panorama image: ${url}`));
    img.src = url;
  });
}

/**
 * Builds a seamless 2:1 equirectangular Three.js texture from the provided panorama image.
 * - If the image is already ~2:1 equirectangular, uses it natively without modification.
 * - If the image is a wider painting (like 1672x1200), prepares a 2:1 projection with
 *   soft back-seam blending (behind the initial forward view) and smooth zenith/nadir caps
 *   so there are no hard cuts or pinched pole seams when exploring 360°.
 */
function createEquirectangularTexture(img, maxTextureSize, anisotropy = 4) {
  const aspect = img.width / img.height;

  if (Math.abs(aspect - 2.0) <= 0.12) {
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    return tex;
  }

  const isConstrainedMobile =
    Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 900 ||
    (typeof navigator !== "undefined" &&
      ((navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
        (navigator.deviceMemory && navigator.deviceMemory <= 4)));
  const width = !isConstrainedMobile && maxTextureSize >= 4096 ? 3072 : 2048;
  const height = width / 2;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const padY = Math.round(height * 0.055);
  const bodyHeight = height - padY * 2;

  // Fill top zenith cap (mirrored top sky strip) & bottom nadir cap (mirrored earth strip)
  ctx.save();
  ctx.translate(0, padY);
  ctx.scale(1, -1);
  ctx.drawImage(img, 0, 0, img.width, Math.round(img.height * 0.14), 0, 0, width, padY + 2);
  ctx.restore();

  ctx.save();
  ctx.translate(0, height);
  ctx.scale(1, -1);
  ctx.drawImage(
    img,
    0,
    Math.round(img.height * 0.86),
    img.width,
    Math.round(img.height * 0.14),
    0,
    0,
    width,
    padY + 2
  );
  ctx.restore();

  // Draw main panorama artwork across 360° (u=0.5 centered directly in front of viewer)
  ctx.drawImage(img, 0, padY, width, bodyHeight);

  // Seamless C1 cosine cross-blend along the back seam (x=0 / x=width), directly behind initial view
  const seamWidth = Math.round(width * 0.065);
  const leftData = ctx.getImageData(0, 0, seamWidth, height);
  const rightData = ctx.getImageData(width - seamWidth, 0, seamWidth, height);
  const lp = leftData.data;
  const rp = rightData.data;

  const leftOrig = new Uint8ClampedArray(lp);
  const rightOrig = new Uint8ClampedArray(rp);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * seamWidth * 4;
    for (let x = 0; x < seamWidth; x++) {
      // t=0 right at the seam boundary, t=1 at interior edge of blend strip
      const tLeft = x / Math.max(1, seamWidth - 1);
      const wLeft = 0.25 * (1 + Math.cos(Math.PI * tLeft)); // 0.5 at seam -> 0.0 at seamWidth

      const mirrorIdx = rowOffset + (seamWidth - 1 - x) * 4;
      const idxL = rowOffset + x * 4;
      for (let c = 0; c < 3; c++) {
        lp[idxL + c] = Math.round(
          leftOrig[idxL + c] * (1 - wLeft) + rightOrig[mirrorIdx + c] * wLeft
        );
      }

      const tRight = (seamWidth - 1 - x) / Math.max(1, seamWidth - 1);
      const wRight = 0.25 * (1 + Math.cos(Math.PI * tRight));
      const idxR = rowOffset + x * 4;
      for (let c = 0; c < 3; c++) {
        rp[idxR + c] = Math.round(
          rightOrig[idxR + c] * (1 - wRight) + leftOrig[mirrorIdx + c] * wRight
        );
      }
    }
  }

  ctx.putImageData(leftData, 0, 0);
  ctx.putImageData(rightData, width - seamWidth, 0);

  // Soft polar zenith & nadir feathering so straight-up / straight-down poles feel velvety
  const zenithGrad = ctx.createLinearGradient(0, 0, 0, padY * 1.9);
  zenithGrad.addColorStop(0.0, "rgba(11, 24, 62, 0.92)");
  zenithGrad.addColorStop(1.0, "rgba(11, 24, 62, 0)");
  ctx.fillStyle = zenithGrad;
  ctx.fillRect(0, 0, width, padY * 1.9);

  const nadirGrad = ctx.createLinearGradient(0, height - padY * 1.9, 0, height);
  nadirGrad.addColorStop(0.0, "rgba(26, 20, 14, 0)");
  nadirGrad.addColorStop(1.0, "rgba(26, 20, 14, 0.94)");
  ctx.fillStyle = nadirGrad;
  ctx.fillRect(0, height - padY * 1.9, width, padY * 1.9);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

const ZEE = new THREE.Vector3(0, 0, 1);
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const RIGHT_AXIS = new THREE.Vector3(1, 0, 0);
// -90 deg around X aligns W3C phone back-camera orientation to WebGL -Z look direction
const Q1_CAMERA_OFFSET = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));

/**
 * Scene 06 – Interactive 360° Sphere Panorama Viewer.
 * Supports 3D quaternion gyroscope motion (no gimbal lock), touch/mouse drag,
 * pinch-to-zoom, and mouse wheel zoom.
 */
export class PanoramaViewer {
  constructor(hostEl, config, callbacks = {}) {
    this.hostEl = hostEl;
    this.config = config;
    this.callbacks = callbacks;

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.sphereMesh = null;
    this.texture = null;
    this.preloadedImage = null;
    this._imageWidth = 0;
    this._imageHeight = 0;

    this.rafId = null;
    this.isDisposed = false;

    // Default look orientation (Yaw 170° / Pitch 25° / FOV 95° from config)
    this.initialYaw = config.panorama.initialYaw ?? 170;
    this.initialPitch = config.panorama.initialPitch ?? 25;
    this.targetLon = this.initialYaw;
    this.targetLat = this.initialPitch;
    this.currentLon = this.initialYaw;
    this.currentLat = this.initialPitch;
    this.adaptedInitialFov = config.panorama.initialFov;
    this.targetFov = config.panorama.initialFov;
    this.currentFov = config.panorama.initialFov;
    this.autoDriftEnabled = Boolean(config.panorama.autoDriftSpeed);
    this.invertDrag = Boolean(config.panorama.invertDrag);

    // 3D Quaternion gyroscope state
    this.gyroEnabled = false;
    this.gyroHasReading = false;
    this.gyroPermissionGranted = false;
    this.screenOrientationRad = 0;
    this._deviceEuler = new THREE.Euler();
    this._q0 = new THREE.Quaternion();
    this._rawDeviceQuat = new THREE.Quaternion();
    this._yawAlignQuat = new THREE.Quaternion();
    this._dragYawQuat = new THREE.Quaternion();
    this._dragPitchQuat = new THREE.Quaternion();
    this._targetCamQuat = new THREE.Quaternion();
    this._forwardVec = new THREE.Vector3();

    // Pointer / touch tracking
    this.activePointers = new Map();
    this.lastPinchDistance = null;
    this.isDragging = false;
    this.hasInteracted = false;

    this._lookTarget = new THREE.Vector3();
    this._onResize = this._handleResize.bind(this);
    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onWheel = this._handleWheel.bind(this);
    this._onDeviceOrientation = this._handleDeviceOrientation.bind(this);
    this._onScreenOrientationChange = this._updateScreenOrientation.bind(this);
  }

  async preload() {
    if (!this.preloadedImage) {
      this.preloadedImage = await loadImage(this.config.assets.panorama360);
      this._imageWidth = this.preloadedImage.width || 0;
      this._imageHeight = this.preloadedImage.height || 0;
    }
  }

  async init() {
    await this.preload();

    const width = this.hostEl.clientWidth || window.innerWidth;
    const height = this.hostEl.clientHeight || window.innerHeight;
    const aspect = width / Math.max(1, height);
    const isConstrainedDevice =
      typeof navigator !== "undefined" &&
      ((navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
        (navigator.deviceMemory && navigator.deviceMemory <= 4));

    // Preserve configured default FOV (clamped within minFov..maxFov)
    const adaptedFov = THREE.MathUtils.clamp(
      this.config.panorama.initialFov,
      this.config.panorama.minFov,
      this.config.panorama.maxFov
    );
    this.adaptedInitialFov = adaptedFov;
    this.targetFov = adaptedFov;
    this.currentFov = adaptedFov;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(adaptedFov, aspect, 0.1, 1100);
    this.camera.position.set(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !isConstrainedDevice,
      powerPreference: "high-performance"
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isConstrainedDevice ? 1.5 : 2));
    this.renderer.setSize(width, height);
    this.hostEl.appendChild(this.renderer.domElement);

    const maxTex = this.renderer.capabilities.maxTextureSize || 2048;
    const anisotropy = Math.min(isConstrainedDevice ? 4 : 8, this.renderer.capabilities.getMaxAnisotropy() || 1);
    this.texture = createEquirectangularTexture(this.preloadedImage, maxTex, anisotropy);
    // Free CPU Image handle once uploaded cleanly onto WebGL GPU texture
    this.preloadedImage = null;

    // 48x32 segments keeps sphere smooth while cutting mobile vertex load by ~36%
    // Invert X scale so interior surface faces inward and artwork is never horizontally mirrored
    const geometry = new THREE.SphereGeometry(500, 48, 32);
    geometry.scale(-1, 1, 1);

    const material = new THREE.MeshBasicMaterial({
      map: this.texture,
      toneMapped: false
    });

    this.sphereMesh = new THREE.Mesh(geometry, material);
    this.scene.add(this.sphereMesh);

    this._attachEvents();
    this._startLoop();
  }

  /**
   * Returns true if explicit DeviceOrientation permission prompt is required and not yet granted.
   */
  needsGyroPermissionPrompt() {
    if (this.gyroPermissionGranted) return false;
    return (
      this.config.panorama.enableGyroscope &&
      typeof window.DeviceOrientationEvent !== "undefined" &&
      typeof window.DeviceOrientationEvent.requestPermission === "function"
    );
  }

  /**
   * Requests motion permission (when required on iOS) and activates quaternion gyro tracking.
   */
  async enableGyroscope() {
    if (!this.config.panorama.enableGyroscope) return false;
    if (typeof window.DeviceOrientationEvent === "undefined") return false;

    if (typeof window.DeviceOrientationEvent.requestPermission === "function") {
      try {
        const result = await window.DeviceOrientationEvent.requestPermission();
        if (result !== "granted") return false;
        this.gyroPermissionGranted = true;
      } catch (_) {
        return false;
      }
    } else {
      this.gyroPermissionGranted = true;
    }

    this._updateScreenOrientation();
    if (!this.gyroEnabled) {
      this.gyroEnabled = true;
      this.gyroHasReading = false;
      window.addEventListener("deviceorientation", this._onDeviceOrientation, true);
      window.addEventListener("orientationchange", this._onScreenOrientationChange);
    }
    return true;
  }

  _updateScreenOrientation() {
    const angle =
      window.screen?.orientation?.angle ??
      (typeof window.orientation === "number" ? window.orientation : 0);
    this.screenOrientationRad = THREE.MathUtils.degToRad(angle);
  }

  _attachEvents() {
    window.addEventListener("resize", this._onResize);

    const el = this.hostEl;
    el.addEventListener("pointerdown", this._onPointerDown);
    window.addEventListener("pointermove", this._onPointerMove);
    window.addEventListener("pointerup", this._onPointerUp);
    window.addEventListener("pointercancel", this._onPointerUp);
    el.addEventListener("wheel", this._onWheel, { passive: false });

    // Auto-enable gyroscope on browsers that don't require iOS permission gesture
    if (this.config.panorama.enableGyroscope && !this.needsGyroPermissionPrompt()) {
      this.enableGyroscope();
    }
  }

  _notifyUserInteraction() {
    this.hasInteracted = true;
    this.callbacks.onInteract?.();
  }

  _handlePointerDown(e) {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.isDragging = true;

    if (this.activePointers.size === 2) {
      this.lastPinchDistance = this._getPinchDistance();
    }
    this._notifyUserInteraction();
  }

  _handlePointerMove(e) {
    if (!this.activePointers.has(e.pointerId)) return;

    const prev = this.activePointers.get(e.pointerId);
    const curr = { x: e.clientX, y: e.clientY };
    this.activePointers.set(e.pointerId, curr);

    if (this.activePointers.size === 2) {
      const dist = this._getPinchDistance();
      if (this.lastPinchDistance !== null) {
        const delta = this.lastPinchDistance - dist;
        this.targetFov = THREE.MathUtils.clamp(
          this.targetFov + delta * 0.14,
          this.config.panorama.minFov,
          this.config.panorama.maxFov
        );
      }
      this.lastPinchDistance = dist;
      this._notifyUserInteraction();
      return;
    }

    if (this.activePointers.size === 1) {
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      if (Math.hypot(dx, dy) > 0.5) {
        const dir = this.invertDrag ? -1 : 1;
        const sensitivity = 0.14 * (this.currentFov / this.config.panorama.initialFov);
        this.targetLon -= dx * sensitivity * dir;
        this.targetLat = THREE.MathUtils.clamp(
          this.targetLat + dy * sensitivity * dir,
          -80,
          80
        );
        this._notifyUserInteraction();
      }
    }
  }

  _handlePointerUp(e) {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDistance = null;
    }
    if (this.activePointers.size === 0) {
      this.isDragging = false;
    }
  }

  _handleWheel(e) {
    e.preventDefault();
    this.targetFov = THREE.MathUtils.clamp(
      this.targetFov + e.deltaY * 0.045,
      this.config.panorama.minFov,
      this.config.panorama.maxFov
    );
    this._notifyUserInteraction();
  }

  _getPinchDistance() {
    const pts = Array.from(this.activePointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  _handleDeviceOrientation(e) {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;

    const alpha = THREE.MathUtils.degToRad(e.alpha);
    const beta = THREE.MathUtils.degToRad(e.beta);
    const gamma = THREE.MathUtils.degToRad(e.gamma);

    this._deviceEuler.set(beta, alpha, -gamma, "YXZ");
    this._rawDeviceQuat.setFromEuler(this._deviceEuler);
    this._rawDeviceQuat.multiply(Q1_CAMERA_OFFSET);
    this._rawDeviceQuat.multiply(
      this._q0.setFromAxisAngle(ZEE, -this.screenOrientationRad)
    );

    if (!this.gyroHasReading) {
      // Align initial horizontal yaw to configured initialYaw
      this._forwardVec.set(0, 0, -1).applyQuaternion(this._rawDeviceQuat);
      const currentYaw = Math.atan2(this._forwardVec.x, this._forwardVec.z);
      const desiredForwardYaw = THREE.MathUtils.degToRad(90 - this.initialYaw);
      this._yawAlignQuat.setFromAxisAngle(UP_AXIS, desiredForwardYaw - currentYaw);
      this.gyroHasReading = true;
    }
  }

  _handleResize() {
    if (!this.renderer || !this.camera) return;
    const width = this.hostEl.clientWidth || window.innerWidth;
    const height = this.hostEl.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  _startLoop() {
    let lastTime = performance.now();

    const tick = () => {
      if (this.isDisposed) return;
      this.rafId = requestAnimationFrame(tick);
      if (document.hidden) return;

      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Gentle ambient drift only before the visitor moves or drags (or when explicitly enabled)
      if (
        !this.isDragging &&
        !this.hasInteracted &&
        !this.gyroHasReading &&
        this.autoDriftEnabled &&
        this.config.panorama.autoDriftSpeed
      ) {
        this.targetLon += this.config.panorama.autoDriftSpeed * dt * 60 * 0.25;
      }

      const damp = 1 - Math.exp(-10.0 * dt);
      this.currentLon = THREE.MathUtils.lerp(this.currentLon, this.targetLon, damp);
      this.currentLat = THREE.MathUtils.lerp(this.currentLat, this.targetLat, damp);
      this.currentFov = THREE.MathUtils.lerp(this.currentFov, this.targetFov, damp);

      if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
        this.camera.fov = this.currentFov;
        this.camera.updateProjectionMatrix();
      }

      if (this.gyroHasReading) {
        // Combine aligned 3D phone quaternion with initialPitch & any touch-drag offset
        const dragYawRad = THREE.MathUtils.degToRad(this.initialYaw - this.currentLon);
        const dragPitchRad = THREE.MathUtils.degToRad(this.currentLat);
        this._dragYawQuat.setFromAxisAngle(UP_AXIS, dragYawRad);
        this._dragPitchQuat.setFromAxisAngle(RIGHT_AXIS, dragPitchRad);

        this._targetCamQuat
          .copy(this._dragYawQuat)
          .multiply(this._yawAlignQuat)
          .multiply(this._rawDeviceQuat)
          .multiply(this._dragPitchQuat);

        this.camera.quaternion.slerp(this._targetCamQuat, damp);
      } else {
        const phi = THREE.MathUtils.degToRad(90 - this.currentLat);
        const theta = THREE.MathUtils.degToRad(this.currentLon);

        this._lookTarget.set(
          Math.sin(phi) * Math.cos(theta),
          Math.cos(phi),
          Math.sin(phi) * Math.sin(theta)
        );
        this.camera.lookAt(this._lookTarget);
      }

      this.renderer.render(this.scene, this.camera);
    };

    tick();
  }

  /**
   * Recenters the camera to default Yaw/Pitch/FOV and resets gyro forward alignment.
   */
  resetView() {
    this.targetLon = this.initialYaw;
    this.targetLat = this.initialPitch;
    this.currentLon = this.initialYaw;
    this.currentLat = this.initialPitch;
    this.targetFov = this.adaptedInitialFov;
    this.currentFov = this.adaptedInitialFov;
    this.gyroHasReading = false;
    this.hasInteracted = false;
    if (this.camera) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  setFov(fov) {
    this.targetFov = THREE.MathUtils.clamp(
      fov,
      this.config.panorama.minFov,
      this.config.panorama.maxFov
    );
  }

  setAutoDrift(enabled) {
    this.autoDriftEnabled = Boolean(enabled);
    if (enabled) {
      this.hasInteracted = false;
    }
  }

  setInvertDrag(invert) {
    this.invertDrag = Boolean(invert);
  }

  disableGyroscope() {
    if (!this.gyroEnabled) return;
    this.gyroEnabled = false;
    this.gyroHasReading = false;
    window.removeEventListener("deviceorientation", this._onDeviceOrientation, true);
    window.removeEventListener("orientationchange", this._onScreenOrientationChange);
  }

  async loadImageSource(imageUrl) {
    const img = await loadImage(imageUrl);
    this.preloadedImage = img;
    this._imageWidth = img.width || 0;
    this._imageHeight = img.height || 0;
    if (this.renderer && this.sphereMesh) {
      const maxTex = this.renderer.capabilities.maxTextureSize || 2048;
      const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);
      const nextTex = createEquirectangularTexture(img, maxTex, anisotropy);
      const prevTex = this.texture;
      this.texture = nextTex;
      this.sphereMesh.material.map = nextTex;
      this.sphereMesh.material.needsUpdate = true;
      prevTex?.dispose();
      this.preloadedImage = null;
    }
    return {
      width: img.width,
      height: img.height,
      isNativeEquirectangular: Math.abs(img.width / img.height - 2.0) <= 0.12
    };
  }

  getTelemetry() {
    return {
      lon: this.currentLon,
      lat: this.currentLat,
      fov: this.currentFov,
      gyroEnabled: this.gyroEnabled,
      gyroHasReading: this.gyroHasReading,
      gyroPermissionGranted: this.gyroPermissionGranted,
      imageWidth: this._imageWidth || this.preloadedImage?.width || 0,
      imageHeight: this._imageHeight || this.preloadedImage?.height || 0
    };
  }

  dispose() {
    if (this.isDisposed) return;
    this.isDisposed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    window.removeEventListener("resize", this._onResize);
    window.removeEventListener("orientationchange", this._onScreenOrientationChange);
    this.hostEl.removeEventListener("pointerdown", this._onPointerDown);
    window.removeEventListener("pointermove", this._onPointerMove);
    window.removeEventListener("pointerup", this._onPointerUp);
    window.removeEventListener("pointercancel", this._onPointerUp);
    this.hostEl.removeEventListener("wheel", this._onWheel);
    window.removeEventListener("deviceorientation", this._onDeviceOrientation, true);

    if (this.sphereMesh) {
      this.sphereMesh.geometry?.dispose();
      this.sphereMesh.material?.dispose();
    }
    this.texture?.dispose();
    this.renderer?.dispose();
    this.hostEl.innerHTML = "";
  }
}
