# Traitors Night for Android

The game in `../traitors` as an Android app: own icon and start screen, full screen, the game files, fonts and portrait AI inside the app, alerts while it is closed.

| Part | What it does |
| --- | --- |
| `prepare.sh` | copies the game, the MediaPipe library and the fonts into the app |
| `MainActivity` | shows the game; camera, picture chooser, links (`traitorsnight://open?room=…`), back button |
| `AlertService` | listens to the phone's ntfy topic, so alerts arrive without Google services |
| `WebFiles` | serves the game files; loads newer ones from the release if they are signed with the app's own key |
| `release.sh` | packs and signs such an update |
| `test/run.js` | plays through the app on an emulator in GitHub Actions |
| `art/icon.mjs` | draws the icon |

## Releases

A push to `main` that touches the game or the app builds, tests and publishes to the release **traitors-app**. Phones load new game files by themselves. When the Android code changes, raise `nativeVersion` in `app/build.gradle.kts`: phones are then asked to install the new app.

## Signing key

Made once by `signing-key.sh` and kept as `key.p12` in a **draft release** named "Traitors Night signing key", which only people with write access see. Don't publish or delete it. To keep it as a secret instead, store the file as base64 in the repository secret `TRAITORS_KEY_P12` and delete the draft.
