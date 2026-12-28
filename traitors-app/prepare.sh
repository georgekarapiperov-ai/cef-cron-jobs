#!/usr/bin/env bash
# Copies the game (../traitors) into the app, together with the AI library and the fonts, so the app starts without a download.
# usage: ./prepare.sh [target folder]
set -euo pipefail
cd "$(dirname "$0")"
OUT="$(mkdir -p "${1:-app/src/main/assets/web}" && cd "${1:-app/src/main/assets/web}" && pwd)"
rm -rf "${OUT:?}"/*
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
WEB=../traitors
mkdir -p "$OUT/ai/lib/wasm" "$OUT/fonts" "$OUT/avatars" "$OUT/licenses"
cp "$WEB"/index.html "$WEB"/portrait.js "$WEB"/mqtt.min.js "$WEB"/qrcode.js "$WEB"/manifest.json "$WEB"/*.png "$OUT/"
cp "$WEB"/avatars/*.jpg "$OUT/avatars/"
cp "$WEB"/ai/*.jpg "$WEB"/ai/*.tflite "$OUT/ai/"

get() { # package version sha512
  curl -fsSL --retry 4 -o "$TMP/p.tgz" "https://registry.npmjs.org/$1/-/${1##*/}-$2.tgz"
  [ "$(openssl dgst -sha512 -binary "$TMP/p.tgz" | base64 -w0)" = "$3" ] || { echo "wrong checksum: $1"; exit 1; }
  rm -rf "$TMP/package"; tar -xzf "$TMP/p.tgz" -C "$TMP"
  if [ -f "$TMP/package/LICENSE" ]; then cp "$TMP/package/LICENSE" "$OUT/licenses/${1##*/}.txt"; fi
}
get @mediapipe/tasks-vision 0.10.21 "TuhKH+credq4zLksGbYrnvJ1aLIWMc5r0UHwzxzql4BHECJwIAoBR61ZrqwGOW6ZmSBIzU1t4VtKj8hbxFaKeA=="
cp "$TMP"/package/vision_bundle.mjs "$OUT/ai/lib/"
cp "$TMP"/package/wasm/vision_wasm_internal.* "$OUT/ai/lib/wasm/"
: > "$OUT/fonts/fonts.css"
font() { # package version sha512 family
  get "$1" "$2" "$3"; cp "$TMP"/package/files/*-wght-normal.woff2 "$OUT/fonts/"
  sed -e "s/'$4 Variable'/'$4'/g" -e "s#\./files/#./#g" "$TMP/package/index.css" >> "$OUT/fonts/fonts.css"
}
font @fontsource-variable/cinzel 6.0.0 "bw4rRs/NJLAjtbxGNqhUBFCEdd8VosSbzVEK7xzc7CNygp+B49/jIgPUFfTtO+6/tJrPPl9QMGxrqbGvvQj0Rw==" Cinzel
font @fontsource-variable/manrope 6.0.0 "O4giCPekPifcPoOHtKctNVySRelMBhV90JWQr5hWvU/nwRndJ2vl18owMAxeGh4mn2FY2L4+nEyBKLt2wxm9nQ==" Manrope
python3 - "$OUT/index.html" <<'PY'
import re, sys
p = sys.argv[1]; s = open(p, encoding="utf-8").read()
s, a = re.subn(r'<link rel="preconnect" href="https://fonts\.[^>]*>\n', "", s)
s, b = re.subn(r'<link rel="stylesheet" href="https://fonts\.googleapis\.com[^>]*>', '<link rel="stylesheet" href="fonts/fonts.css">', s)
assert (a, b) == (2, 1), "font links changed"
open(p, "w", encoding="utf-8").write(s)
PY
du -sh "$OUT"
