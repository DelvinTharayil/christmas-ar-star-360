import * as THREE from "three";
import { MindARThree } from "mindar-image-three";
import { StarAnimationRig } from "./star-animation.js";

/**
 * Formats friendly mobile browser error explanations when camera startup fails.
 */
export async function describeCameraError(err) {
  if (!window.isSecureContext && window.location.hostname !== "localhost") {
    return "Mobile browsers require a secure HTTPS link to access the camera. Please open this experience over HTTPS.";
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return "Camera API is unavailable in this browser. Please open this link in Safari (iOS) or Chrome (Android).";
  }

  let name = err?.name || "";

  // MindAR's internal getUserMedia catch rejects without forwarding the error object;
  // check Permissions API if available so we still give exact guidance.
  if (!name && navigator.permissions?.query) {
    try {
      const status = await navigator.permissions.query({ name: "camera" });
      if (status.state === "denied") {
        name = "NotAllowedError";
      }
    } catch (_) {
      // Safari/Firefox may not support querying 'camera'
    }
  }

  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Camera permission was denied. Please enable camera access for this site in your browser settings and tap Try Again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No camera was found on this device. Please open this experience on a smartphone with a rear camera.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Your camera is currently busy in another app. Please close other camera apps and tap Try Again.";
  }
  return "Camera access is needed to scan the Christmas Star. Please allow camera permission and tap Try Again.";
}

/**
 * Controls MindAR tracking, pose stabilization, asset preloading,
 * and clean hardware camera / WebGL disposal before Scene 06.
 */
export class ARController {
  constructor(containerEl, config, callbacks = {}) {
    this.containerEl = containerEl;
    this.config = config;
    this.callbacks = callbacks;

    this.mindarThree = null;
    this.anchors = [];
    this.activeAnchor = null;
    this.stableRoot = null;
    this.starRig = null;

    this.isTargetVisible = false;
    this.lastSeenTimeMs = 0;
    this.hasSavedPose = false;
    this.isDisposed = false;
    this._lastFrameTime = 0;
    this._lockPoseForFlash = false;

    // Smoothed pose state to stick tightly onto the star without handheld shake
    this._targetPos = new THREE.Vector3();
    this._targetQuat = new THREE.Quaternion();
    this._targetScale = new THREE.Vector3(1, 1, 1);
    this._smoothPos = new THREE.Vector3();
    this._smoothQuat = new THREE.Quaternion();
    this._smoothScale = new THREE.Vector3(1, 1, 1);
  }

  async start() {
    // Ensure container has non-zero layout dimensions for MindAR sizing while staying behind welcome screen
    this.containerEl.classList.remove("is-hidden");

    this.mindarThree = new MindARThree({
      container: this.containerEl,
      imageTargetSrc: this.config.assets.targetMind,
      maxTrack: 1,
      uiLoading: "no",
      uiScanning: "no",
      uiError: "no",
      filterMinCF: this.config.tracking.filterMinCF,
      filterBeta: this.config.tracking.filterBeta,
      warmupTolerance: this.config.tracking.warmupTolerance,
      missTolerance: this.config.tracking.missTolerance
    });

    const { renderer, scene, camera } = this.mindarThree;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

    // Independent stable visual group so brief tracking drops don't flicker or restart
    this.stableRoot = new THREE.Group();
    this.stableRoot.matrixAutoUpdate = false;
    this.stableRoot.visible = false;
    scene.add(this.stableRoot);

    this.starRig = new StarAnimationRig(this.config);
    this.stableRoot.add(this.starRig.root);

    // Register anchors for all compiled lighting variations (unlit, LED-lit, evening LED)
    const targetCount = Math.max(1, this.config.tracking.targetCount || 1);
    this.anchors = [];

    for (let idx = 0; idx < targetCount; idx++) {
      const anchor = this.mindarThree.addAnchor(idx);
      this.anchors.push(anchor);

      anchor.onTargetFound = () => {
        this.activeAnchor = anchor;
        this.isTargetVisible = true;
        this.lastSeenTimeMs = performance.now();
        this.callbacks.onTargetFound?.();
      };

      anchor.onTargetLost = () => {
        const anyVisible = this.anchors.some((a) => a.visible);
        if (!anyVisible) {
          this.isTargetVisible = false;
          this.activeAnchor = null;
          this.callbacks.onTargetLost?.();
        } else {
          this.activeAnchor = this.anchors.find((a) => a.visible) || null;
        }
      };

      anchor.onTargetUpdate = () => {
        if (anchor.visible && !this._lockPoseForFlash) {
          this.activeAnchor = anchor;
          anchor.group.matrix.decompose(
            this._targetPos,
            this._targetQuat,
            this._targetScale
          );

          if (!this.hasSavedPose) {
            this._smoothPos.copy(this._targetPos);
            this._smoothQuat.copy(this._targetQuat);
            this._smoothScale.copy(this._targetScale);
            this.stableRoot.matrix.compose(
              this._smoothPos,
              this._smoothQuat,
              this._smoothScale
            );
            this.stableRoot.matrixWorldNeedsUpdate = true;
          }
          this.hasSavedPose = true;
          this.lastSeenTimeMs = performance.now();
        }
      };
    }

    await this.mindarThree.start();

    // Ensure mobile Safari plays the camera feed inline without fullscreen takeover
    const videoEl = this.mindarThree.video || this.containerEl.querySelector("video");
    if (videoEl) {
      videoEl.setAttribute("playsinline", "");
      videoEl.setAttribute("webkit-playsinline", "");
      videoEl.muted = true;
    }

    this._lastFrameTime = performance.now();

    renderer.setAnimationLoop(() => {
      if (this.isDisposed || document.hidden) return;

      const now = performance.now();
      const dt = Math.min((now - this._lastFrameTime) / 1000, 0.05);
      this._lastFrameTime = now;

      // Apply pose low-pass damping with micro-jitter suppression every frame
      if (this.hasSavedPose && this.activeAnchor?.visible && !this._lockPoseForFlash) {
        const posDiff = this._smoothPos.distanceTo(this._targetPos);
        const angleDiff = this._smoothQuat.angleTo(this._targetQuat);
        const refScale = Math.max(this._targetScale.x, 0.001);

        const isMicroJitter = posDiff < refScale * 0.015 && angleDiff < 0.025;
        const speed = isMicroJitter ? 5.5 : 14.0;
        const alpha = 1 - Math.exp(-speed * dt);

        this._smoothPos.lerp(this._targetPos, alpha);
        this._smoothQuat.slerp(this._targetQuat, alpha);
        this._smoothScale.lerp(this._targetScale, alpha);
        this.stableRoot.matrix.compose(
          this._smoothPos,
          this._smoothQuat,
          this._smoothScale
        );
        this.stableRoot.matrixWorldNeedsUpdate = true;
      }

      const frameState = this.callbacks.onFrame?.(dt, now, {
        isTargetVisible: this.isTargetVisible,
        hasSavedPose: this.hasSavedPose,
        msSinceLastSeen: this.hasSavedPose ? now - this.lastSeenTimeMs : Infinity
      });

      if (frameState) {
        const { sceneState, progress, showOverlay, lockPose } = frameState;
        this._lockPoseForFlash = Boolean(lockPose);
        this.stableRoot.visible = Boolean(showOverlay && this.hasSavedPose);

        if (this.stableRoot.visible) {
          this.starRig.update(sceneState, progress, dt);
        }
      }

      renderer.render(scene, camera);
    });
  }

  /**
   * Stops MindAR tracking, releases all hardware camera MediaStream tracks,
   * and frees Three.js GPU resources before entering Scene 06.
   */
  stopAndDispose() {
    if (this.isDisposed) return;
    this.isDisposed = true;

    if (this.mindarThree) {
      const { renderer, video, controller } = this.mindarThree;

      try {
        renderer?.setAnimationLoop(null);
      } catch (_) {
        // Ignore teardown errors
      }

      try {
        controller?.stopProcessVideo?.();
      } catch (_) {
        // Ignore teardown errors
      }

      const stopStreamOnVideo = (vid) => {
        if (!vid) return;
        const stream = vid.srcObject;
        if (stream && typeof stream.getTracks === "function") {
          for (const track of stream.getTracks()) {
            track.stop();
          }
        }
        vid.srcObject = null;
        vid.remove();
      };

      stopStreamOnVideo(video);
      for (const vid of this.containerEl.querySelectorAll("video")) {
        stopStreamOnVideo(vid);
      }

      // Clear reference so MindAR's internal resize listener cleanly no-ops
      this.mindarThree.video = null;

      try {
        renderer?.dispose();
      } catch (_) {
        // Ignore teardown errors
      }
    }

    if (this.starRig) {
      this.starRig.dispose();
      this.starRig = null;
    }

    this.anchors = [];
    this.activeAnchor = null;
    this.containerEl.innerHTML = "";
    this.containerEl.classList.add("is-hidden");
    this.mindarThree = null;
  }
}
