#!/bin/zsh
# Builds Kernel Breach as a native Mac app and installs it to ~/Applications/Kernel Breach.app.
# The app is a WKWebView shell around the web game; the Vite build (../dist) is copied
# into the bundle, so the app runs offline.
#
# Usage: ./build.sh              build web game + app, install
#        ./build.sh --skip-web   reuse the existing ../dist
#        ./build.sh --debug      debug build
#        ./build.sh --selftest   install, then start the game once and check WebGL, pointer lock, audio, save
#        ./build.sh --open       install, then quit the running copy and open the new one
set -euo pipefail
here=${0:A:h}
repo=${here:h}
name="KernelBreach"
display="Kernel Breach"
scratch="$HOME/Library/Developer/$name/build"
config=release
[[ " $* " == *" --debug "* ]] && config=debug

if [[ " $* " != *" --skip-web "* ]]; then
  (cd "$repo" && npm run build --silent) || { echo "web build failed"; exit 1; }
fi
[[ -f "$repo/dist/index.html" ]] || { echo "missing $repo/dist/index.html: run without --skip-web"; exit 1; }

identity="${SIGN_IDENTITY:-}"
if [[ -z "$identity" ]]; then
  identity=$(security find-identity -v -p codesigning 2>/dev/null | grep -m1 -o '"Apple Development: [^"]*"' | tr -d '"' || true)
fi
[[ -n "$identity" ]] || identity=-

build_log=$(mktemp)
build_ok=1
swift build -c "$config" --package-path "$here" --scratch-path "$scratch" > "$build_log" 2>&1 || build_ok=0
grep -E "error|warning|Build complete" "$build_log" | grep -v "^\[" || true
rm -f "$build_log"
[[ "$build_ok" == 1 ]] || { echo "build failed"; exit 1; }
bin="$scratch/$config/$name"
[[ -x "$bin" ]] || { echo "build failed"; exit 1; }

app="$HOME/Applications/$display.app"
mkdir -p "$HOME/Applications"
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$bin" "$app/Contents/MacOS/$name"
sed -e "s/__BUILD__/$(date +%Y%m%d%H%M)/" "$here/Info.plist.in" > "$app/Contents/Info.plist"
cp -R "$repo/dist" "$app/Contents/Resources/web"
if [[ -d "$here/Icon/AppIcon.icon" ]]; then
  car="$here/Resources/Assets.car"
  if [[ ! -f "$car" || -n "$(find "$here/Icon/AppIcon.icon" -newer "$car" | head -1)" ]]; then
    "$here/tools/make_icon.sh"
  fi
  cp -X "$car" "$here/Resources/AppIcon.icns" "$app/Contents/Resources/"
fi
xattr -cr "$app"
codesign --force --deep --sign "$identity" "$app" 2>&1 | grep -v "replacing existing signature" || true
echo "installed $app (signed: ${identity})"

if [[ " $* " == *" --selftest "* ]]; then
  # Through `open`, so the app becomes active: WebKit grants pointer lock only to the key window.
  out=$(mktemp)
  open -W -n --env KB_SELFTEST=1 --stdout "$out" --stderr "$out" "$app"
  cat "$out"
  grep -q '"pointerLock":true' "$out" && grep -q '"audio":true' "$out" && grep -q '"errors":\[\]' "$out" || { rm -f "$out"; echo "selftest failed"; exit 1; }
  rm -f "$out"
  echo "selftest passed"
fi
if [[ " $* " == *" --open "* ]]; then
  osascript -e "quit app \"$display\"" 2>/dev/null || true
  sleep 0.5
  open "$app"
fi
