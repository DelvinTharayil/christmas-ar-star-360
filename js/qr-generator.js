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
    this.marginInput = document.getElementById("a4-margin-input");
    this.marginValueEl = document.getElementById("a4-margin-value");
    this.presetBtns = Array.from(document.querySelectorAll(".qr-preset-btn"));
    this.a4SheetPreview = document.getElementById("a4-sheet-preview");
    this.statusEl = document.getElementById("qr-status");
    this.qrBox = document.getElementById("qr-code-box");
    this.downloadPosterBtn = document.getElementById("download-poster-btn");
    this.downloadBtn = document.getElementById("download-qr-btn");
    this.printBtn = document.getElementById("print-card-btn");

    this.previewTitle = document.getElementById("preview-title");
    this.previewSubtitle = document.getElementById("preview-subtitle");
    this.previewUrl = document.getElementById("preview-url");

    this.currentUrl = "";
    this.marginMm = 38;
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
      this.previewTitle.textContent =
        this.titleInput.value.trim() || "Christmas Star 360° Experience";
    });

    this.subtitleInput.addEventListener("input", () => {
      this.previewSubtitle.textContent =
        this.subtitleInput.value.trim() || "See the Nativity painting come alive.";
    });

    if (this.marginInput) {
      this._applyA4Margin(Number(this.marginInput.value) || 38);
      this.marginInput.addEventListener("input", () => {
        this._applyA4Margin(Number(this.marginInput.value) || 38);
      });
    }

    for (const btn of this.presetBtns) {
      btn.addEventListener("click", () => {
        const mm = Number(btn.dataset.margin) || 38;
        this._applyA4Margin(mm);
      });
    }

    this.downloadPosterBtn.addEventListener("click", () => this._downloadPosterPng());
    this.downloadBtn.addEventListener("click", () => this._downloadPng());
    this.printBtn.addEventListener("click", () => window.print());
  }

  _applyA4Margin(mm) {
    const clamped = Math.max(15, Math.min(55, Math.round(mm)));
    this.marginMm = clamped;
    if (this.marginInput) {
      this.marginInput.value = String(clamped);
    }
    if (this.a4SheetPreview) {
      this.a4SheetPreview.style.setProperty("--a4-margin-mm", String(clamped));
    }
    if (this.marginValueEl) {
      const boxMm = Math.max(80, 210 - clamped * 2);
      this.marginValueEl.textContent = `${clamped} mm (Box: ${boxMm} mm)`;
    }
    for (const btn of this.presetBtns) {
      btn.classList.toggle("is-active", Number(btn.dataset.margin) === clamped);
    }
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
    this.downloadPosterBtn.disabled = false;
    this.downloadBtn.disabled = false;
    this.printBtn.disabled = false;
    this._setStatus(
      "QR code & 3-step senior-friendly guide poster ready! Download PNG or print directly.",
      false
    );
  }

  _drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, align = "left") {
    ctx.textAlign = align;
    const words = String(text).split(/\s+/);
    let line = "";
    let curY = y;

    for (let i = 0; i < words.length; i++) {
      const testLine = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(testLine).width > maxWidth && line) {
        ctx.fillText(line, x, curY);
        line = words[i];
        curY += lineHeight;
      } else {
        line = testLine;
      }
    }
    if (line) {
      ctx.fillText(line, x, curY);
      curY += lineHeight;
    }
    return curY;
  }

  _downloadPosterPng() {
    if (!this.currentUrl) return;
    const sourceCanvas = this.qrBox.querySelector("canvas");
    const sourceImg = this.qrBox.querySelector("img");
    const qrSource = sourceCanvas || sourceImg;
    if (!qrSource) return;

    // 1. Render the card box cleanly at 1040px wide, matching qr.html content
    const cardW = 1040;
    const cardCanvas = document.createElement("canvas");
    cardCanvas.width = cardW;
    cardCanvas.height = 1800;
    const ctx = cardCanvas.getContext("2d");

    ctx.fillStyle = "#fffdf7";
    ctx.fillRect(0, 0, cardW, 1800);

    const headline = this.previewTitle.textContent.trim() || "Christmas Star 360° Experience";
    ctx.fillStyle = "#120d03";
    ctx.font = "700 50px Georgia, 'Times New Roman', serif";
    let y = this._drawWrappedText(ctx, headline, cardW / 2, 92, cardW - 120, 58, "center");

    const subtitle =
      this.previewSubtitle.textContent.trim() || "See the Nativity painting come alive.";
    ctx.fillStyle = "#332813";
    ctx.font = "400 28px 'Segoe UI', Arial, sans-serif";
    y = this._drawWrappedText(ctx, subtitle, cardW / 2, y + 6, cardW - 140, 36, "center");

    // Framed QR Code
    const qrSize = 390;
    const qrPad = 22;
    const qrBoxY = y + 18;
    const qrBoxX = (cardW - (qrSize + qrPad * 2)) / 2;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(qrBoxX, qrBoxY, qrSize + qrPad * 2, qrSize + qrPad * 2);
    ctx.strokeStyle = "#d7a645";
    ctx.lineWidth = 3;
    ctx.strokeRect(qrBoxX, qrBoxY, qrSize + qrPad * 2, qrSize + qrPad * 2);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrSource, qrBoxX + qrPad, qrBoxY + qrPad, qrSize, qrSize);
    ctx.imageSmoothingEnabled = true;

    y = qrBoxY + qrSize + qrPad * 2 + 34;
    ctx.strokeStyle = "rgba(199, 139, 28, 0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(64, y);
    ctx.lineTo(cardW - 64, y);
    ctx.stroke();

    y += 52;
    ctx.fillStyle = "#120d03";
    ctx.font = "700 40px Georgia, 'Times New Roman', serif";
    ctx.textAlign = "center";
    ctx.fillText("3 Simple Steps to See the 360° Art", cardW / 2, y);

    const steps = [
      {
        title: "Scan QR With Camera",
        body: "Open your Phone Camera, point at the code above, and tap the link that pops up."
      },
      {
        title: "Tap Start & Allow",
        body: "Tap the gold Start Experience button, then tap Allow for Camera."
      },
      {
        title: "Aim at the Painting & Hold Still",
        body: "Take 1 step back so the whole painted scene fits on screen. Keep holding for ~6 seconds as it comes alive, glows white, and opens the 360° view."
      }
    ];

    y += 32;
    const stepX = 64;
    const stepW = cardW - 128;
    const textLeft = stepX + 96;
    const textMaxW = stepX + stepW - textLeft - 28;

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      ctx.font = "400 30px 'Segoe UI', Arial, sans-serif";
      const words = step.body.split(/\s+/);
      let testLine = "";
      let lineCount = 0;
      for (const w of words) {
        const probe = testLine ? `${testLine} ${w}` : w;
        if (ctx.measureText(probe).width > textMaxW && testLine) {
          lineCount++;
          testLine = w;
        } else {
          testLine = probe;
        }
      }
      if (testLine) lineCount++;

      const stepH = 62 + lineCount * 40 + 22;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(stepX, y, stepW, stepH);
      ctx.strokeStyle = "#dfc07c";
      ctx.lineWidth = 2.5;
      ctx.strokeRect(stepX, y, stepW, stepH);

      ctx.fillStyle = "#b97d10";
      ctx.beginPath();
      ctx.arc(stepX + 48, y + 52, 26, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.font = "800 30px 'Segoe UI', Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(i + 1), stepX + 48, y + 62);

      ctx.fillStyle = "#0e0901";
      ctx.font = "700 34px 'Segoe UI', Arial, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(step.title, textLeft, y + 48);

      ctx.fillStyle = "#1c1406";
      ctx.font = "400 30px 'Segoe UI', Arial, sans-serif";
      this._drawWrappedText(ctx, step.body, textLeft, y + 90, textMaxW, 40, "left");

      y += stepH + 20;
    }

    // Bottom Tip box & URL inside card
    const tipY = y + 4;
    ctx.fillStyle = "rgba(215, 166, 69, 0.16)";
    ctx.fillRect(stepX, tipY, stepW, 84);
    ctx.strokeStyle = "rgba(190, 146, 56, 0.5)";
    ctx.lineWidth = 2;
    ctx.strokeRect(stepX, tipY, stepW, 84);

    ctx.fillStyle = "#171104";
    ctx.font = "600 25px 'Segoe UI', Arial, sans-serif";
    this._drawWrappedText(
      ctx,
      "Need Help? Make sure mobile data or Wi-Fi is ON, and avoid standing too close to the star.",
      cardW / 2,
      tipY + 36,
      stepW - 40,
      32,
      "center"
    );

    const urlY = tipY + 122;
    ctx.fillStyle = "#5b4c2f";
    ctx.font = "400 21px 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(this.currentUrl, cardW / 2, urlY);

    const actualCardH = urlY + 48;
    // Card border
    ctx.strokeStyle = "#d7a645";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, cardW - 6, actualCardH - 6);

    // 2. Place card dead-center (horizontally & vertically) on white A4 canvas (1240 x 1754)
    const A4_W = 1240;
    const A4_H = 1754;
    const outCanvas = document.createElement("canvas");
    outCanvas.width = A4_W;
    outCanvas.height = A4_H;
    const outCtx = outCanvas.getContext("2d");

    outCtx.fillStyle = "#ffffff";
    outCtx.fillRect(0, 0, A4_W, A4_H);

    const marginPx = Math.round(((this.marginMm || 38) / 210) * A4_W);
    const availW = Math.max(200, A4_W - marginPx * 2);
    const availH = Math.max(200, A4_H - marginPx * 2);
    const scale = Math.min(availW / cardW, availH / actualCardH);

    const drawW = Math.round(cardW * scale);
    const drawH = Math.round(actualCardH * scale);
    const drawX = Math.round((A4_W - drawW) / 2);
    const drawY = Math.round((A4_H - drawH) / 2);

    outCtx.drawImage(cardCanvas, 0, 0, cardW, actualCardH, drawX, drawY, drawW, drawH);

    const link = document.createElement("a");
    link.download = "christmas-star-guide-poster.png";
    link.href = outCanvas.toDataURL("image/png");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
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
