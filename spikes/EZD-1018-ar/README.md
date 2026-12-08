# EZD-1018 spike: AR on iPhone and iPad

Throwaway spike for vault/spikes/EZD-1018.md. Question: how can the web app show, and edit, the model in AR on iPhone
and iPad Safari? Never imported by the app, packages or worker. No package.json and no dependencies (plain Node and a
static page), so it is not a workspace package.

## Files

- `detect.mjs`: the pure decisions the page uses (feature tests to viewing and editing modes, the Quick Look link with
  scaling off, inches to metres, and the Quick Look message that carries no pose).
- `detect.test.mjs`: `node --test spikes/EZD-1018-ar/detect.test.mjs` from the repo root.
- `ar-probe.html`: shows both feature tests on the device, an AR Quick Look link to the served USDZ and any message
  Quick Look sends back.
- `serve.mjs`: serves the page and one USDZ with the type `model/vnd.usdz+zip`.

## Device check (Josh, on an iPhone or iPad)

1. In EZ Draft draw one 120" wall (10'-0") and export the 3D model as USDZ (EZD-1014).
2. On the Mac: `node spikes/EZD-1018-ar/serve.mjs <path to the .usdz>`; open `http://<Mac's address>:8018/` in Safari
   on the iPhone or iPad (same Wi-Fi).
3. The page should show `rel="ar"` true, immersive-ar false or no navigator.xr, Viewing quick-look, Editing none.
   Over plain http the page is not a secure context, so `navigator.xr` is always missing; the WebXR line means
   something only when the page is served over HTTPS.
4. Tap View in AR, place the wall on the floor and tape it: 10'-0" (3.048 m). Try to pinch it bigger: it should stay
   at 100%.
5. Tap the Done banner: the page shows the message `"_apple_ar_quicklook_button_tapped"` and `pose=null`.
