# NEON BREAKER

2D pixel-art anime arcade fighting game. Play free in the browser, or run the native iOS app from this repo.

The GitHub Pages site is unchanged: Vite builds `dist/`, and `.github/workflows/deploy.yml` publishes it.

- Play: https://kungfudoom.github.io/neon-breaker/
- Privacy Policy: https://kungfudoom.github.io/neon-breaker/privacy.html
- Support: https://kungfudoom.github.io/neon-breaker/support.html
- Bug reports: https://github.com/kungFuDOOM/neon-breaker/issues

## Web

```bash
npm ci
npm test
npm run dev
```

Production build:

```bash
npm run build
npm run preview
```

`privacy.html` and `support.html` live in `public/` and are copied into the GitHub Pages build.

## Online multiplayer

Offline modes are untouched and need no server. **ONLINE** on the title screen opens an optional 1v1 hub:
**Make a Room** (share a 5-character code), **Join with Code**, and **Find a Match** (quick match).
It is casual and anonymous: no accounts, ratings, or stored player data. If a player's game freezes or is
backgrounded for ~15 s mid-fight, they forfeit instead of stalling the opponent.

The backend is a Cloudflare Worker with SQLite-backed Durable Objects in [`worker/`](worker/README.md)
(Free plan compatible). Quick deploy:

```bash
cd worker && npm install && npx wrangler login && npx wrangler deploy
# note the https://<name>.<subdomain>.workers.dev URL, then build the game with
VITE_MULTIPLAYER_WS_URL=wss://<name>.<subdomain>.workers.dev npm run build
```

For GitHub Pages and the iOS workflows set the repo variable `VITE_MULTIPLAYER_WS_URL`. Without it the game
builds normally and Online shows "unavailable". Local dev: `npx wrangler dev` in `worker/`, then open
`http://localhost:5173/?ws=ws://localhost:8787`. The multiplayer client is lazy-loaded, so offline startup is unchanged.

## iOS app

The native app lives in [`ios/`](ios/). It is a fullscreen `WKWebView` shell that loads the Vite game from bundled files, so a fight does not need a network connection or a local dev server.

The repo already includes the NEON BREAKER icon at `public/icon-512.png`. The iOS AppIcon is generated from that artwork as a 1024×1024 RGB image with no alpha channel.

| Setting | Value |
| --- | --- |
| Display name | NEON BREAKER |
| Bundle ID | `com.kungfudoom.neonbreaker` |
| Version | `1.0.0` |
| Build | `1` |
| Deployment target | iOS 16.0 |
| Export compliance | `ITSAppUsesNonExemptEncryption = NO` |
| Privacy | `PrivacyInfo.xcprivacy` declares no tracking and no collected data |

### Open in Xcode

1. Install Node.js 22+ and Xcode.
2. From the repo root:

```bash
npm ci
npm run build
./ios/scripts/bundle-web.sh
open ios/NeonBreaker.xcodeproj
```

3. Choose an iPhone Simulator and press Run.

The Xcode target also runs `ios/scripts/bundle-web.sh` before each build, so opening the project and pressing Run is enough after `npm ci`.

### Simulator from the command line

```bash
./ios/scripts/build-simulator.sh
xcrun simctl boot "iPhone 17"
xcrun simctl install booted ios/DerivedData/Build/Products/Debug-iphonesimulator/NeonBreaker.app
xcrun simctl launch booted com.kungfudoom.neonbreaker
```

Simulator builds pass `CODE_SIGNING_ALLOWED=NO`, so they do not need an Apple Developer certificate.

Pull requests and pushes to `main` also run [`.github/workflows/ios-simulator.yml`](.github/workflows/ios-simulator.yml), which builds the Simulator app on GitHub-hosted macOS without code signing.

### Sign for a device or TestFlight

1. Open `ios/NeonBreaker.xcodeproj` in Xcode.
2. Select the **NeonBreaker** target → **Signing & Capabilities**.
3. Choose your Apple Developer team. Bundle ID: `com.kungfudoom.neonbreaker`.
4. Run on a device, or Product → Archive for TestFlight.

If you regenerate the Xcode project after editing `ios/project.yml`:

```bash
cd ios && xcodegen generate
```

Simulator verification screenshots live in [`docs/ios/`](docs/ios/).

### Native polish

- Offline bundled assets via a custom `nbapp://` scheme
- Fullscreen landscape and portrait, safe-area aware layout from the existing game CSS
- Pinch-zoom, text selection, and rubber-band scrolling disabled
- Status bar hidden; home indicator auto-hides
- Dark neon launch screen and splash so cold start does not flash white
- Retry overlay if bundled game content fails to load
- Ambient `AVAudioSession` that respects the mute switch, and audio suspend/resume across background and foreground
- Haptic feedback on menu buttons, touch attacks, hits, combos, KOs, and match end

## TestFlight upload from GitHub Actions (no local Mac)

After you enroll in the Apple Developer Program, you can archive, sign, and upload NEON BREAKER to TestFlight from GitHub Actions. You do not need a Mac of your own.

1. In [App Store Connect](https://appstoreconnect.apple.com/), create the app record for bundle ID `com.kungfudoom.neonbreaker`. Use these listing URLs:
   - Privacy Policy URL: `https://kungfudoom.github.io/neon-breaker/privacy.html`
   - Support URL: `https://kungfudoom.github.io/neon-breaker/support.html`
2. Create an **Apple Distribution** certificate and an **App Store** provisioning profile for `com.kungfudoom.neonbreaker`. Export the certificate as a `.p12`.
3. In App Store Connect, open **Users and Access → Integrations → App Store Connect API**, create a **Team Key** with App Manager access or higher, and download the `.p8` once.
4. Base64-encode the secret files:

```bash
base64 -i Certificates.p12 | pbcopy
base64 -i NeonBreaker_AppStore.mobileprovision | pbcopy
base64 -i AuthKey_XXXXXXXXXX.p8 | pbcopy
```

5. In the GitHub repo, open **Settings → Secrets and variables → Actions** and add:

| Secret | Value |
| --- | --- |
| `APPLE_TEAM_ID` | 10-character Apple Developer Team ID |
| `BUILD_CERTIFICATE_BASE64` | Base64 of the distribution `.p12` |
| `P12_PASSWORD` | Password used when exporting the `.p12` |
| `BUILD_PROVISION_PROFILE_BASE64` | Base64 of the App Store `.mobileprovision` |
| `KEYCHAIN_PASSWORD` | Any password for the temporary CI keychain |
| `APP_STORE_CONNECT_API_KEY_ID` | API Key ID |
| `APP_STORE_CONNECT_API_ISSUER_ID` | Issuer ID |
| `APP_STORE_CONNECT_API_KEY_BASE64` | Base64 of the `.p8` team key |

6. Open **Actions → iOS TestFlight Upload → Run workflow**. Optionally pass a new build number. The workflow archives a Release build, signs it, validates the IPA, and uploads it to TestFlight with the App Store Connect API key.

`ITSAppUsesNonExemptEncryption` is already `NO`, so TestFlight should not ask export-compliance questions on each upload.
