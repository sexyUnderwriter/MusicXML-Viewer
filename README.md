# Score Viewer (Static Web App)

This is a lightweight browser app for viewing score files directly in the browser.

Supported formats:

- MusicXML: `.musicxml`, `.xml`
- Humdrum kern: `.krn`, `.kern`

## Features

- Drag-and-drop or file picker input
- High quality notation rendering:
   - OpenSheetMusicDisplay for MusicXML
   - Verovio for Humdrum kern
- Export MusicXML to Humdrum kern (.krn) in-browser
- Safari note: the app now uses Verovio's classic Humdrum toolkit bundle for broader browser compatibility
- Zoom slider, fit-to-width, and reset zoom
- Static files only (easy to host on Synology DSM Web Station)

## Run Locally

From this folder:

```bash
npm install
npm start
```

Then open:

- http://localhost:8080

Do not open `index.html` directly from disk in Safari or Chrome. The Humdrum conversion and rendering now run on the local Node server, so the app should be accessed over HTTP.

## Deploy On Synology NAS (DSM Web Station)

Use this when you want the viewer available to devices on your local network.

### 1) Install required DSM packages

In Package Center, install:

- Web Station
- Apache HTTP Server 2.4 (recommended profile)

PHP is not required for this project because it is a static app.

### 2) Copy app files to the NAS web root

Copy the full folder into the DSM web share so the final path is:

`/web/musicxml-viewer/`

The folder should contain `index.html`, `styles.css`, and `app.js` directly under `musicxml-viewer`.

### 3) Set permissions on the web folder

In DSM File Station:

1. Right-click `/web/musicxml-viewer` and open Properties.
2. Go to Permissions.
3. Ensure the web service account (for example `http`/`www-data` depending on DSM version) can read files.

If permissions are wrong, you may get 403 errors.

### 4) Configure Web Station

1. Open Web Station.
2. Under Web Service Portal:
   - Option A: Create a name-based virtual host (for example `musicxml.local`).
   - Option B: Use default host and path `/musicxml-viewer/`.
3. Document root should target `/web/musicxml-viewer`.
4. Select Apache HTTP Server 2.4 backend.

### 5) Open from your LAN

Use one of these URLs:

- `http://<NAS_IP>/musicxml-viewer/`
- `http://musicxml.local/` (if you created a virtual host and DNS/local hosts entry)

Example:

- `http://192.168.1.50/musicxml-viewer/`

### 6) Verify deployment

After loading the page:

1. Drag in a supported score file (`.musicxml`, `.xml`, `.krn`, or `.kern`).
2. Confirm score rendering appears.
3. Test zoom and Fit to Width controls.

If the page loads but notation does not render, check browser developer console for blocked CDN access.

### 7) Optional: fully offline NAS deployment

If your NAS network blocks external CDNs:

1. Download these files from jsDelivr:
   - `opensheetmusicdisplay.min.js`
   - `verovio-toolkit-hum.js`
   - `verovio-toolkit-hum.wasm`
2. Place them under `/web/musicxml-viewer/vendor/`.
3. In `index.html`, replace CDN script URLs with local paths:
   - `./vendor/opensheetmusicdisplay.min.js`
   - `./vendor/verovio-toolkit-hum.js`

Note: `verovio-toolkit-hum.js` expects to load `verovio-toolkit-hum.wasm` from the same directory.

## Notes

- This viewer supports MusicXML and Humdrum kern input.
- If your browser blocks external CDN access, mirror both rendering libraries locally and update `index.html` accordingly.
