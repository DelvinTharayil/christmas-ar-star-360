# Christmas Star – WebAR Interactive Experience

A mobile-first, zero-build static WebAR greeting card experience built with **Vanilla HTML5, CSS3, ES Modules, Three.js (`0.160.0`), MindAR (`1.2.5`), and QRCode.js (`1.0.0`)**.

When visitors scan the printed QR code on a smartphone, the experience guides them through:

1. **AR Camera Activation** – Premium welcome screen (`"Discover the Magic"`) launching the rear mobile camera.
2. **Painted Artwork AR Animation** – Recognises the hand-painted Nativity illustration inside the physical cotton star (across unlit daylight, warm LED-lit, and evening lighting) and plays an animated golden edge lock, swirling sky starlight trails, a pulsing Bethlehem Star beam, glowing manger warmth, and twinkling particles directly over your painting.
3. **Five-Pointed Star Transition** – Ignites the entire five-pointed star silhouette with glowing edges, travelling comet particles, tip flares, radial light rays, and a luminous bloom.
4. **Golden-White Flash & 360° Panorama** – Expands into a pure white full-screen transition while stopping the camera and cleanly fades into the interactive 360-degree Nativity panorama.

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
│   ├── ar-controller.js    # Multi-lighting MindAR tracking, pose smoothing & disposal
│   ├── star-animation.js   # Five-pointed star SDF glow, rays & particle shaders
│   ├── panorama.js         # Three.js 360° sphere viewer & quaternion gyro controls
│   └── qr-generator.js     # QRCode.js generator, HTTPS guardrail & PNG export
└── assets/
    ├── panorama-360.webp   # Optimized high-quality 360° Nativity artwork (664 KB)
    ├── star-reference.jpg  # Hand-painted physical cotton star reference photo (282 KB)
    └── targets.mind        # MindAR multi-lighting target compiled from painted star (2.14 MB)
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

## 1. Artwork Assets

All active assets live inside `/assets/` and are configured in [`config.js`](config.js):

- **`assets/targets.mind`** – Multi-lighting MindAR tracking target compiled from the hand-painted Nativity illustration (Target `0`: unlit room light, Target `1`: warm LEDs on, Target `2`: evening backlit LEDs).
- **`assets/panorama-360.webp`** – Panoramic artwork rendered inside the 360-degree sphere (`Yaw: 170° / Pitch: 25° / FOV: 110°` default).
- **`assets/star-reference.jpg`** – Reference photo of the physical hand-painted cotton star.

---

## 2. Recompiling `targets.mind` (If Artwork Changes)

1. Open the official **MindAR Image Target Compiler**:
   [https://hiukim.github.io/mind-ar-js-doc/tools/compile/](https://hiukim.github.io/mind-ar-js-doc/tools/compile/)
2. Upload flat cropped photos of the Nativity artwork inside the star (and match `CONFIG.tracking.targetCount` in `config.js` to the number of uploaded targets).
3. Click **Start** → **Download compiled**, and replace `assets/targets.mind`.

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
   - the hand-painted physical cotton Christmas star (unlit daylight, warm LEDs on, or evening backlit), or
   - `assets/star-reference.jpg` displayed clearly on a screen or printed on paper.
5. Watch the full sequence play automatically:
   - **Artwork AR Animation (`4.0s`)**: When locked onto the painted Nativity scene, sky swirl waves shimmer across the Starry Night strokes, the Bethlehem Star casts glowing rays downward, warm candlelight breathes over the manger, and twinkling golden particles float across the painting.
   - **Star Transition (`4.0s`)**: Energy expands outward to illuminate the entire 5-pointed physical cotton star with travelling comet particles, tip flares, and radial light beams.
   - **White Flash**: A golden-white bloom expands across the screen and stops the camera cleanly.
   - **360° Panorama**: The interactive 360° Nativity sky panorama fades in (drag, pinch-to-zoom, and gyroscope motion control; stays open indefinitely).

> **Tip:** To tune your star alignment against the physical cotton star, adjust `CONFIG.starOverlay` (`offsetX`, `offsetY`, `scale`, `outerRadius`, `innerRadiusRatio`, `rotationDeg`) in `config.js`.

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
3. Click **Generate QR & Guide Poster**.
4. Choose how to print or export the senior-friendly 3-step signage:
   - **Download Poster w/ Steps (PNG)**: Exports a crisp `1240×1754` A4-proportion poster (`christmas-star-guide-poster.png`) with the QR code and all 3 plain-language visitor steps.
   - **Download QR Only (PNG)**: Exports just the `1024×1024` print-ready QR code with white margins.
   - **Print Instruction Poster**: Prints the complete 3-step sign cleanly on A4 / Letter paper to mount beside the Christmas Star.

---

## 7. Customizing Settings

Open [`config.js`](config.js) in any text editor to customize:
- `timings.artworkAnimationDuration`, `timings.starGlowDuration` (plus flash/fade timings)
- `artworkOverlay.width`, `aspect`, `offsetZ`
- `starOverlay.offsetX`, `offsetY`, `scale`, `outerRadius`, `innerRadiusRatio`, `rotationDeg`
- `visuals.particleIntensity`, `visuals.animationBrightness`
- `panorama.initialYaw`, `initialPitch`, `initialFov`, `minFov`, `maxFov`
