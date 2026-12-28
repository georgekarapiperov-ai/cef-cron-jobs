#!/usr/bin/env bash
# Packs the game files as an update for phones that already have the app, signed with the key the app itself is signed with.
# usage: release.sh <build number> <web folder> <key.p12> <password> <alias> <output folder>
set -euo pipefail
BUILD=$1 WEB=$(cd "$2" && pwd) KEY=$3 PASS=$4 ALIAS=$5
mkdir -p "$6"; OUT=$(cd "$6" && pwd)
NATIVE=$(sed -n 's/^val nativeVersion = \([0-9]*\)$/\1/p' "$(dirname "$0")/app/build.gradle.kts")
[ -n "$NATIVE" ] || { echo "no native version"; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
rm -f "$OUT/web-$BUILD.zip"; (cd "$WEB" && zip -qrX "$OUT/web-$BUILD.zip" .)
keytool -importkeystore -noprompt -srckeystore "$KEY" -srcstorepass "$PASS" -srcalias "$ALIAS" -srckeypass "$PASS" \
  -destkeystore "$TMP/k.p12" -deststoretype PKCS12 -deststorepass "$PASS" -destkeypass "$PASS" 2>/dev/null
openssl pkcs12 -in "$TMP/k.p12" -passin "pass:$PASS" -nodes -nocerts -out "$TMP/k.pem" 2>/dev/null
SIG=$( (printf '%s:' "$BUILD"; cat "$OUT/web-$BUILD.zip") | openssl dgst -sha256 -sign "$TMP/k.pem" | base64 -w0)
printf '{"build":%s,"native":%s,"zip":"web-%s.zip","sig":"%s"}\n' "$BUILD" "$NATIVE" "$BUILD" "$SIG" > "$OUT/version.json"
