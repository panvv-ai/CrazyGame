#!/usr/bin/env bash
# Build a signed Android release APK and AAB, keep only the latest copies and
# publish the APK to GitHub Releases.
#
# Usage: ./release-android.sh <version>   e.g. ./release-android.sh 1.2.0
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

VERSION="${1:-}"
if [[ -z "$VERSION" ]]; then
  echo "usage: ./release-android.sh <version>   e.g. ./release-android.sh 1.2.0" >&2
  exit 1
fi
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "version must look like 1.2.0" >&2
  exit 1
fi

TAG="mobile-v$VERSION"
DIST="android/build/dist"
APP="android/app/build/outputs/apk/release/app-release.apk"
BUNDLE="android/app/build/outputs/bundle/release/app-release.aab"

step() { printf '\n==> %s\n' "$1"; }

step "Bump Android version to $VERSION"
python3 - "$VERSION" <<'PY'
import re
import sys

version = sys.argv[1]
path = "android/app/build.gradle.kts"
text = open(path, encoding="utf-8").read()

match = re.search(r"versionCode\s*=\s*(\d+)", text)
if not match:
    raise SystemExit("versionCode not found in android/app/build.gradle.kts")
code = int(match.group(1)) + 1

text = re.sub(r"versionCode\s*=\s*\d+", f"versionCode = {code}", text, count=1)
text = re.sub(r'versionName\s*=\s*"[^"]*"', f'versionName = "{version}"', text, count=1)
open(path, "w", encoding="utf-8").write(text)
print(f"versionCode={code} versionName={version}")
PY

if [[ -z "${JAVA_HOME:-}" ]]; then
  if [[ -x "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home/bin/java" ]]; then
    JAVA_HOME="/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
  else
    JAVA_HOME="$(/usr/libexec/java_home -v 21 2>/dev/null || true)"
  fi
  export JAVA_HOME
fi
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"

step "Build signed release APK and AAB"
(cd android && ./gradlew :app:assembleRelease :app:bundleRelease)

step "Keep only the latest build in $DIST"
mkdir -p "$DIST"
find "$DIST" -maxdepth 1 -type f \
  \( -name 'CrazyGame-v*.apk' -o -name 'CrazyGame-v*.apk.sha256' \
     -o -name 'CrazyGame-v*.aab' -o -name 'CrazyGame-v*.aab.sha256' \) \
  -delete
APK="$DIST/CrazyGame-v$VERSION.apk"
AAB="$DIST/CrazyGame-v$VERSION.aab"
CHECKSUM="$APK.sha256"
cp "$APP" "$APK"
cp "$BUNDLE" "$AAB"
(
  cd "$DIST"
  shasum -a 256 "CrazyGame-v$VERSION.apk" > "CrazyGame-v$VERSION.apk.sha256"
  shasum -a 256 "CrazyGame-v$VERSION.aab" > "CrazyGame-v$VERSION.aab.sha256"
)
echo "$APK"
echo "$AAB"

step "Commit and push the release"
git add -A
if git diff --cached --quiet; then
  echo "nothing new to commit"
else
  git commit -m "chore(android): release v$VERSION

Co-Authored-By: Claude Sonnet 5 <noreply@anthropic.com>"
fi
git push origin HEAD

step "Align tag $TAG with the current commit"
git tag -f "$TAG"
git push -f origin "$TAG"

step "Publish GitHub release $TAG"
NOTES="CrazyGame Android $VERSION

- Version name: $VERSION
- Built from $(git rev-parse --short HEAD)"
if gh release view "$TAG" >/dev/null 2>&1; then
  gh release upload "$TAG" "$APK" "$CHECKSUM" --clobber
else
  gh release create "$TAG" "$APK" "$CHECKSUM" \
    --title "CrazyGame v$VERSION" \
    --notes "$NOTES" \
    --target "$(git rev-parse HEAD)"
fi

echo
echo "Done: https://github.com/panvv-ai/CrazyGame/releases/tag/$TAG"
