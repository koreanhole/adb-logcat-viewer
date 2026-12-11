# Feature Specification: Chrome Web Store Automated Publishing

**Feature Branch**: `002-chrome-webstore-publish`
**Status**: Approved

## Overview
Automate uploading and publishing the packaged Chrome Extension `.zip` to the Chrome Web Store on every push to `main` via GitHub Actions, while gracefully skipping CWS upload if developer API secrets are not yet configured.

## Requirements
1. **Conditional CWS Upload & Publish**:
   - Check `CHROME_EXTENSION_ID`, `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, and `CHROME_REFRESH_TOKEN` repository secrets.
   - When all 4 are set: obtain an OAuth2 access token, upload the built `.zip` via Chrome Web Store API v1.1 (`PUT /upload/chromewebstore/v1.1/items/{id}`), verify `uploadState` is `SUCCESS`, and publish (`POST /chromewebstore/v1.1/items/{id}/publish`).
   - When any secret is missing: log a clear notice listing the missing secrets and exit 0 so GitHub Releases continue without failure.
2. **Setup & Review Documentation**:
   - Document one-time Chrome Web Store Developer Dashboard registration, initial item creation, OAuth2 credential generation, `gh secret set` commands, and ready-to-paste permission/privacy justifications in `docs/chrome-webstore-setup.md`.
