# Chrome Web Store Publishing Setup

The GitHub Actions workflow (`.github/workflows/release.yml`) automatically uploads and publishes new builds to the Chrome Web Store whenever all four required repository secrets are configured.

## 1. One-Time Developer Dashboard Setup
1. Register a Chrome Web Store Developer account at the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) (one-time \$5 Google registration fee).
2. Download the latest `.zip` archive from this repository's GitHub Releases (or build locally with `npm run package`).
3. Click **New Item** in the Developer Dashboard and upload the `.zip` once to create the listing and obtain your **Extension ID**.

## 2. Ready-to-Paste Store Listing Disclosures

### Single Purpose
> View real-time Android `adb logcat` streams from a local ADB bridge and inspect saved `.log`/`.txt` files with level, tag, and message filtering.

### Permission Justifications
- **`tabs`**: Opens or focuses the extension's `viewer.html` tab when the user clicks the extension toolbar icon.
- **`http://127.0.0.1/*` and `http://localhost/*`**: Connects exclusively to the developer's local ADB bridge (`127.0.0.1:27183`) to list connected ADB devices and stream `adb logcat` output.

### Privacy Policy
This extension does not collect, store, transmit, or sell any user data or telemetry to external servers. All log data stays strictly on the user's local machine.

## 3. Configure OAuth2 Credentials for CI
1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project and enable the **Chrome Web Store API**.
2. Configure the OAuth consent screen and create an **OAuth 2.0 Client ID** (Desktop app or Web application with `http://127.0.0.1` redirect).
3. Obtain a `refresh_token` for scope `https://www.googleapis.com/auth/chromewebstore`.

## 4. Set GitHub Repository Secrets
Run the following commands using `gh`:
```bash
gh secret set CHROME_EXTENSION_ID -R koreanhole/adb-logcat-viewer
gh secret set CHROME_CLIENT_ID -R koreanhole/adb-logcat-viewer
gh secret set CHROME_CLIENT_SECRET -R koreanhole/adb-logcat-viewer
gh secret set CHROME_REFRESH_TOKEN -R koreanhole/adb-logcat-viewer
```
Once all 4 secrets are set, every push to `main` will build, test, create a GitHub Release, and publish to the Chrome Web Store automatically.
