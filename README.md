# NEON BREAKER

2D pixel-art anime arcade fighting game. Play free in the browser, or run the native iOS app from this repo.

The GitHub Pages site is unchanged: Vite builds `dist/`, and `.github/workflows/deploy.yml` publishes it.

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

## iOS app

The native app lives in [`ios/`](ios/). It is a fullscreen `WKWebView` shell that loads the Vite game from bundled files, so a fight does not need a network connection or a local dev server.

The repo already includes the NEON BREAKER icon at `public/icon-512.png`. The iOS AppIcon is generated from that artwork.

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
- Haptic feedback on menu buttons, touch attacks, hits, combos, KOs, and match end
