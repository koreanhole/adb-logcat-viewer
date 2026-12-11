# Implementation Plan: Chrome Web Store Automated Publishing

1. Extend `.github/workflows/release.yml` with a `Publish to Chrome Web Store` step after GitHub Release creation using `curl` and `jq` (both preinstalled on `ubuntu-latest`).
2. Add `docs/chrome-webstore-setup.md` with step-by-step instructions for initial manual upload, OAuth2 refresh token setup, GitHub Actions secret configuration, and Chrome Web Store listing disclosures.
3. Link `docs/chrome-webstore-setup.md` from `README.md`.
