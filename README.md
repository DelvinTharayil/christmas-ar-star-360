# Christmas Star – WebAR Interactive Experience

A mobile-first, zero-build static WebAR greeting card experience built with **Vanilla HTML5, CSS3, ES Modules, Three.js (`0.160.0`), MindAR (`1.2.5`), and QRCode.js (`1.0.0`)**.

When visitors scan the printed QR code on a smartphone, the experience guides them through:

1. **AR Camera Activation** – Premium welcome screen (`"Discover the Magic"`) launching the rear mobile camera.
2. **White Artwork Alignment** – Recognises the printed black-and-white Nativity illustration inside the physical cotton star.
3. **Organic Colour Reveal** – Sweeps colour smoothly from top to bottom with shimmering golden paint particles.
4. **Full Star Illumination** – Ignites the entire five-pointed star silhouette (calibrated to `assets/star-reference.jpg`) with glowing edges, travelling golden particles, tip star flares, radial light rays, and a luminous halo.
5. **Golden-White Flash** – Expands into a pure white full-screen transition while cleanly stopping the camera and freeing WebGL tracks.
6. **360° Immersive Panorama** – Smoothly fades from white into an interactive 360-degree Nativity sphere supporting gyroscope phone motion, touch drag, and pinch-to-zoom for as long as visitors wish to explore.

---

## Project Structure

```text
/
├── .nojekyll           # Ensures fast static serving on GitHub Pages
├── .gitignore
├── index.html          # Main mobile-first WebAR & 360° panorama page
├── panorama-test.html  # Standalone 360° panorama feature test lab
├── qr.html             # Administrator QR generator & printable Christmas card
├── styles.css          # Cinematic gold & white styling + print layout
├── config.js           # Asset paths, timings & star geometry calibration
├── README.md
├── js/
│   ├── app.js              # Central state machine & scene sequence controller
│   ├── ar-controller.js    # MindAR tracking, pose smoothing & camera disposal
│   ├── star-animation.js   # Organic colour emergence & 5-pointed star glow shaders
│   ├── panorama.js         # Three.js 360° sphere viewer & quaternion gyro controls
│   └── qr-generator.js     # QRCode.js generator, HTTPS guardrail & PNG export
└── assets/
    ├── white-artwork.webp     # Optimized B&W Nativity artwork (211 KB)
    ├── coloured-artwork.webp  # Optimized coloured Nativity painting (703 KB)
    ├── panorama-360.webp      # Optimized high-quality 360° Nativity artwork (664 KB)
    ├── star-reference.jpg     # Physical cotton star reference photo (141 KB)
    └── targets.mind           # MindAR compiled target (1.04 MB)
```

---

## Deploying Free on GitHub Pages (Recommended)

Because all paths are relative (`./`) and total project assets are under **3 MB**, this works seamlessly on a free **GitHub Pages** HTTPS URL (`https://<your-username>.github.io/<repo-name>/`):

1. Create a new **public** repository on [github.com/new](https://github.com/new) (e.g., `christmas-star`).
2. Upload all files and folders (`index.html`, `qr.html`, `styles.css`, `config.js`, `.nojekyll`, `js/`, `assets/`) or push via Git:
   ```bash
   git init
   git add .
   git commit -m "Christmas Star WebAR"
   git branch -M main
   git remote add origin https://github.com/<your-username>/christmas-star.git
   git push -u origin main
   ```
3. In your GitHub repository, go to **Settings → Pages**.
4. Under **Build and deployment → Source**, choose **Deploy from a branch**, select **`main`** and **`/ (root)`**, and click **Save**.
5. Wait ~30–60 seconds and open your live free HTTPS URL:
   `https://<your-username>.github.io/christmas-star/`
6. Open `https://<your-username>.github.io/christmas-star/qr.html` to auto-populate your live HTTPS URL, generate the high-resolution QR code, and download the PNG or print your Christmas card!

---

## 1. Placing or Updating Artwork Assets

All required assets are already placed inside `/assets/` and wired in [`config.js`](config.js):

- **`assets/white-artwork.png`** – The flat black-and-white Nativity illustration printed on the star (used as the tracking reference and Scene 02 overlay).
- **`assets/coloured-artwork.png`** – The coloured version of the exact same illustration (used for the Scene 03 reveal).
- **`assets/panorama-360.png`** – The panoramic image rendered inside the 360-degree sphere in Scene 06 (works with both the current `1672×1200` artwork via seamless equirectangular projection in `js/panorama.js` and any true `2:1` equirectangular replacement).
- **`assets/star-reference.jpg`** – Reference photograph of the physical cotton star (used to calibrate the bottom-pointing 5-point star offset & scale in `config.js`).
- **`assets/targets.mind`** – Compiled MindAR target matching `white-artwork.png` (`2225×1593`).

> **Note:** If you swap `white-artwork.png`, you **must** recompile `targets.mind` from the new image so MindAR recognizes it accurately.

---

## 2. Generating or Updating `targets.mind`

The repository currently includes `assets/targets.mind` compiled for `assets/white-artwork.png`. If you ever update `white-artwork.png`:

1. Open the official **MindAR Image Target Compiler**:
   [https://hiukim.github.io/mind-ar-js-doc/tools/compile/](https://hiukim.github.io/mind-ar-js-doc/tools/compile/)
2. Upload **`assets/white-artwork.png`** (always use the flat printed artwork, **never** the full-room photo `star-reference.jpg`).
3. Click **Start** to compile the tracking features.
4. Click **Download compiled** to download `targets.mind`.
5. Replace `assets/targets.mind` in this project.

---

## 3. Running Locally Over HTTPS

Mobile browsers (`iOS Safari` and `Android Chrome`) **block `getUserMedia` camera access** on plain `http://` URLs (except `http://localhost` on the same machine). To test on your phone over Wi-Fi, serve the folder over HTTPS:

### Option A – Instant HTTPS Tunnel (Easiest for Phone Testing)
1. Start a local static server from the project root:
   ```bash
   python -m http.server 8080
   ```
2. Expose `8080` over HTTPS using **Cloudflare Tunnel** (`cloudflared tunnel --url http://localhost:8080`) or **ngrok** (`ngrok http 8080`).
3. Open the generated `https://...` URL on your phone.

### Option B – Local Self-Signed HTTPS Server
If you have **mkcert** or **OpenSSL** installed (for example via Git for Windows):
```bash
openssl req -x509 -newkey rsa:2048 -keyout key.pem -out cert.pem -days 365 -nodes -subj "/CN=localhost"
python -c "import http.server, ssl; s = http.server.ThreadingHTTPServer(('0.0.0.0', 8443), http.server.SimpleHTTPRequestHandler); s.socket = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER).wrap_socket(s.socket, server_side=True); s.socket.context.load_cert_chain('cert.pem', 'key.pem'); s.serve_forever()"
```
*(Or use any static HTTPS server such as Caddy: `caddy file-server --listen :8443 --tls internal`.)*

---

## 4. Testing on a Mobile Phone

1. Deploy or tunnel the site over **HTTPS**.
2. Open the HTTPS URL in **Mobile Safari (iOS)** or **Google Chrome (Android)**.
3. Tap **Start Experience** and allow **Camera** permission.
4. Point the rear camera steadily at either:
   - the physical cotton Christmas star with the printed Nativity artwork, or
   - `assets/white-artwork.png` displayed clearly on a bright monitor or printed on paper.
5. Watch the full sequence play automatically:
   - Scene 02: White artwork locks cleanly (`1.0s`)
   - Scene 03: Top-to-bottom organic colour reveal with golden particles (`4.0s`)
   - Scene 04: Entire 5-pointed star silhouette glows with rays, halo & orbiting particles (`4.5s`)
   - Scene 05: Golden-white flash turns pure white (`~1.75s` total, camera stops cleanly)
   - Scene 06: Interactive 360° Nativity panorama fades in (drag, pinch-to-zoom, optional iOS motion button)
   - Scene 07: Auto-redirect countdown (`20s`, resets when you look around) or instant **Continue** button

> **Tip:** To verify your star alignment against the physical cotton star, tweak `CONFIG.starOverlay` (`offsetX`, `offsetY`, `scale`, `outerRadius`, `innerRadiusRatio`, `rotationDeg`) in `config.js`.

---

## 5. Publishing on Static HTTPS Hosting

Because this project uses **zero build steps**, you can upload the entire folder directly to any free static HTTPS host:

- **GitHub Pages:** Push to a repository → *Settings → Pages → Deploy from branch (`main` / root)*.
- **Netlify:** Drag and drop the project folder onto [app.netlify.com/drop](https://app.netlify.com/drop).
- **Cloudflare Pages / Vercel:** Upload the folder as a static site (no build command needed; output directory `.`).

---

## 6. Generating & Printing the Final QR Code

1. Once deployed, open `https://<your-deployed-domain>/qr.html`.
2. Enter your **published HTTPS AR URL** (for example `https://christmas-star.netlify.app/`).
   - `qr.html` validates the address and intentionally blocks `localhost`, private LAN IPs, and non-HTTPS links so a printed card never points to an unreachable URL.
3. Click **Generate QR Code**.
4. Click **Download QR (PNG)** for a high-resolution `1024×1024` print-ready QR code with white margins, or **Print Christmas Card** to print the card layout directly.

---

## 7. Changing the Destination Website URL & Settings

Open [`config.js`](config.js) in any text editor and update:

```js
destinationUrl: "https://your-destination-website.com/",
```

You can also customize:
- `timings.colourRevealDuration`, `timings.starGlowDuration`, `timings.panoramaAutoRedirectDelay`
- `starOverlay.offsetX`, `offsetY`, `scale`, `outerRadius`, `innerRadiusRatio`, `rotationDeg`
- `visuals.particleIntensity`, `visuals.animationBrightness`
