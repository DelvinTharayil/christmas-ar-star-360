import { CONFIG } from "../config.js";

const BLOCKED_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]"
]);

function isPrivateOrLocalHostname(hostname) {
  const host = (hostname || "").toLowerCase();
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith(".local")) {
    return true;
  }
  if (/^10\./.test(host) || /^192\.168\./.test(host)) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
    return true;
  }
  return false;
}

/**
 * Validates that the QR target is a real public HTTPS URL (never localhost or file://).
 */
function validatePublicHttpsUrl(rawValue) {
  const trimmed = (rawValue || "").trim();
  if (!trimmed) {
    return { valid: false, error: "Please enter the published HTTPS URL of your WebAR site." };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (_) {
    return { valid: false, error: "Please enter a valid URL starting with https://" };
  }

  if (parsed.protocol !== "https:") {
    return {
      valid: false,
      error: "The QR code must use https:// so mobile browsers allow camera access."
    };
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      valid: false,
      error:
        "Localhost and private LAN addresses cannot be used for printed QR cards. Enter your deployed public HTTPS URL."
    };
  }

  return { valid: true, url: parsed.toString() };
}

class QRCardGenerator {
  constructor() {
    this.form = document.getElementById("qr-form");
    this.urlInput = document.getElementById("ar-url-input");
    this.titleInput = document.getElementById("card-title-input");
    this.subtitleInput = document.getElementById("card-subtitle-input");
    this.statusEl = document.getElementById("qr-status");
    this.qrBox = document.getElementById("qr-code-box");
    this.downloadBtn = document.getElementById("download-qr-btn");
    this.printBtn = document.getElementById("print-card-btn");

    this.previewTitle = document.getElementById("preview-title");
    this.previewSubtitle = document.getElementById("preview-subtitle");
    this.previewUrl = document.getElementById("preview-url");

    this.currentUrl = "";
  }

  init() {
    // Auto-populate if hosted on a live public HTTPS domain or configured in config.js
    const configured = (CONFIG.qr?.defaultDeployedUrl || "").trim();
    if (configured && validatePublicHttpsUrl(configured).valid) {
      this.urlInput.value = configured;
      this._generateQR(configured);
    } else if (
      window.location.protocol === "https:" &&
      !isPrivateOrLocalHostname(window.location.hostname)
    ) {
      const liveExperienceUrl = new URL("./index.html", window.location.href).toString();
      this.urlInput.value = liveExperienceUrl;
      this._generateQR(liveExperienceUrl);
    }

    this.form.addEventListener("submit", (e) => {
      e.preventDefault();
      this._handleGenerateSubmit();
    });

    this.titleInput.addEventListener("input", () => {
      this.previewTitle.textContent = this.titleInput.value.trim() || "Discover the Magic";
    });

    this.subtitleInput.addEventListener("input", () => {
      this.previewSubtitle.textContent =
        this.subtitleInput.value.trim() || "Scan & point your camera at the Christmas Star";
    });

    this.downloadBtn.addEventListener("click", () => this._downloadPng());
    this.printBtn.addEventListener("click", () => window.print());
  }

  _setStatus(message, isError = false) {
    if (!message) {
      this.statusEl.classList.add("is-hidden");
      this.statusEl.textContent = "";
      return;
    }
    this.statusEl.textContent = message;
    this.statusEl.classList.remove("is-hidden", "is-error", "is-success");
    this.statusEl.classList.add(isError ? "is-error" : "is-success");
  }

  _handleGenerateSubmit() {
    const check = validatePublicHttpsUrl(this.urlInput.value);
    if (!check.valid) {
      this._setStatus(check.error, true);
      return;
    }
    this._generateQR(check.url);
  }

  _generateQR(url) {
    if (typeof window.QRCode === "undefined") {
      this._setStatus("QRCode.js failed to load from CDN. Check your internet connection.", true);
      return;
    }

    this.qrBox.innerHTML = "";

    // Render crisp high-resolution internal canvas (512x512) scaled cleanly in preview
    new window.QRCode(this.qrBox, {
      text: url,
      width: 512,
      height: 512,
      colorDark: "#141008",
      colorLight: "#ffffff",
      correctLevel: window.QRCode.CorrectLevel.H
    });

    // QRCode.js draws onto a canvas and sets an <img> src asynchronously, then hides the canvas.
    // Keep the visible <img> (or fallback canvas if no <img>) sized cleanly at 220x220.
    const canvas = this.qrBox.querySelector("canvas");
    const img = this.qrBox.querySelector("img");
    if (img) {
      img.style.width = "220px";
      img.style.height = "220px";
      img.style.display = "block";
    } else if (canvas) {
      canvas.style.width = "220px";
      canvas.style.height = "220px";
      canvas.style.display = "block";
    }

    this.currentUrl = url;
    this.previewUrl.textContent = url;
    this.downloadBtn.disabled = false;
    this.printBtn.disabled = false;
    this._setStatus("QR code ready. Download PNG or print directly on your Christmas card.", false);
  }

  _downloadPng() {
    if (!this.currentUrl) return;

    const sourceCanvas = this.qrBox.querySelector("canvas");
    const sourceImg = this.qrBox.querySelector("img");
    const source = sourceCanvas || sourceImg;
    if (!source) return;

    // Export 1024x1024 PNG with generous white quiet-zone border for reliable print scanning
    const exportSize = 1024;
    const quietZone = 96;
    const outCanvas = document.createElement("canvas");
    outCanvas.width = exportSize;
    outCanvas.height = exportSize;

    const ctx = outCanvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, exportSize, exportSize);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      source,
      quietZone,
      quietZone,
      exportSize - quietZone * 2,
      exportSize - quietZone * 2
    );

    const link = document.createElement("a");
    link.download = "christmas-star-webar-qr.png";
    link.href = outCanvas.toDataURL("image/png");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}

const generator = new QRCardGenerator();
generator.init();
