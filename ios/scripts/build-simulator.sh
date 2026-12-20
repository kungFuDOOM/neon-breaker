#!/bin/bash
# Builds NEON BREAKER for the iOS Simulator without code signing.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
IOS="$ROOT/ios"
DERIVED="${DERIVED_DATA_PATH:-$IOS/DerivedData}"
DESTINATION="${SIMULATOR_DESTINATION:-generic/platform=iOS Simulator}"

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${PATH:-}"

"$IOS/scripts/bundle-web.sh"

xcodebuild \
  -project "$IOS/NeonBreaker.xcodeproj" \
  -scheme NeonBreaker \
  -configuration Debug \
  -destination "$DESTINATION" \
  -derivedDataPath "$DERIVED" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  build

APP="$DERIVED/Build/Products/Debug-iphonesimulator/NeonBreaker.app"
echo "Built $APP"
