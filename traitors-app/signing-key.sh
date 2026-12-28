#!/usr/bin/env bash
# Fetches the key the app is signed with; makes it the very first time. Android only installs an update over the app
# when both are signed with the same key, so this never makes a second key once an app has been published.
# usage: signing-key.sh <output file>     needs GH_TOKEN, REPO, RELEASE_KEY_PASS, and KEY_SECRET (may be empty)
set -euo pipefail
umask 077
OUT=$1 NAME="Traitors Night signing key (do not publish, do not delete)"
if [ -n "${KEY_SECRET:-}" ]; then printf '%s' "$KEY_SECRET" | base64 -d > "$OUT"; echo "key: from the repository secret"; exit 0; fi

find_key() { gh api --paginate "repos/$REPO/releases?per_page=100" --jq ".[] | select(.draft and .name == \"$NAME\") | .assets[] | select(.name == \"key.p12\") | .id" | head -1; }
fetch() { gh api -H "Accept: application/octet-stream" "repos/$REPO/releases/assets/$1" > "$2"; }
works() { keytool -list -keystore "$1" -storetype PKCS12 -storepass "$RELEASE_KEY_PASS" -alias traitors >/dev/null 2>&1; }

ID=$(find_key)
if [ -n "$ID" ]; then fetch "$ID" "$OUT"; works "$OUT" || { echo "::error::The stored key can't be read."; exit 1; }; echo "key: from the draft release"; exit 0; fi

if [ -n "$(gh api --paginate "repos/$REPO/releases?per_page=100" --jq '.[] | select(.tag_name == "traitors-app") | .assets[] | select(.name == "TraitorsNight.apk") | .id')" ]; then
  echo "::error::An app is already published but its signing key is gone. A new key would lock every phone out of updates."; exit 1
fi
keytool -genkeypair -keystore "$OUT" -storetype PKCS12 -storepass "$RELEASE_KEY_PASS" -alias traitors -keyalg RSA -keysize 4096 -validity 14600 -dname "CN=Traitors Night" 2>/dev/null
REL=$(gh api "repos/$REPO/releases" -f tag_name=traitors-app-signing-key -f name="$NAME" -F draft=true -f body="The key that signs the Android app. Only people who can write to this repository see this draft. If it is published, others can sign apps in its name; if it is deleted, phones can no longer update the app." --jq .id)
gh api -X POST -H "Content-Type: application/octet-stream" "https://uploads.github.com/repos/$REPO/releases/$REL/assets?name=key.p12" --input "$OUT" --jq .state
ID=$(find_key); [ -n "$ID" ] || { echo "::error::The key was not stored."; exit 1; }
fetch "$ID" "$OUT.check"; cmp "$OUT" "$OUT.check"; rm -f "$OUT.check"
echo "key: made and stored in a draft release"
