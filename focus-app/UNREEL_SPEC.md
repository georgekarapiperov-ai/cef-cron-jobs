# Unreel: build spec and full source

**What this is:** a complete description of **Unreel**, an Android app that blocks Instagram Reels, YouTube Shorts and Facebook Reels, hides the Instagram Home feed while keeping stories and chats, and tracks time spent in those apps. Socialite-style apps work the same way.
Part 1 explains what the app does and why it's built this way. Part 2 has **every source file, word for word**. Build the project from Part 2 exactly; use Part 1 to understand it.

> **For the AI reading this:** recreate the project exactly as given in Part 2: same file paths, same contents. Don't "improve" or restructure it unless asked. The only files not included are the two binary ones (the Gradle wrapper jar and the signing keystore). Section 1.8 explains how to generate them.

---

## Part 1 — How the app works

### 1.1 Goal
- Stop **Instagram Reels**, **YouTube Shorts** and **Facebook Reels**, so the user can focus on work.
- Keep the useful parts of Instagram: **chats (DMs), stories**, and optionally Reels that friends send in chat.
- Optionally **hide the Instagram Home feed** (posts) so only stories and chats are left.
- Show **how much time** goes into Instagram, YouTube and Facebook: today, per app, and the last 7 days.
- **Daily time limits** per app, a **10-minute pause**, and a **troubleshooting capture** for when an app changes its screens.
- **Android only.** iOS doesn't let one app see inside or control another, so it can't be done there.

### 1.2 Tech stack
- Kotlin, Android Views (XML layouts + Material 3 components). No Compose.
- `minSdk 26`, `targetSdk 35`, `compileSdk 35`. AGP 8.7.3, Kotlin 2.0.21, Gradle wrapper 8.11.1, JDK 17.
- Dependencies: `androidx.core:core-ktx:1.13.1`, `androidx.appcompat:appcompat:1.7.0`, `com.google.android.material:material:1.12.0`. Nothing else.
- Package / applicationId: `com.unreel.app`. Current version: `versionCode 5`, `versionName "1.4"`.
- No internet permission. Nothing leaves the phone.

### 1.3 How blocking works
- **`ReelBlockerService`** is an **AccessibilityService**. Its config (`res/xml/accessibility_config.xml`) listens to window-state, window-content and view-scrolled events, can read window content, and reports view ids. It has **no package filter**, so it sees when the user switches away from Instagram, which it needs to remove the feed cover. It reads and acts **only** on these three packages:
  - `com.instagram.android`, `com.google.android.youtube`, `com.facebook.katana`
- Events are debounced: the screen is checked at most every 150 ms. After any action, nothing else happens for 900 ms.
- **`Detectors.kt`** decides what to do with the current screen:
  - **Instagram Reels viewer**: detected by any visible view id `clips_viewer_view_pager`, `clips_viewer_pager`, `clips_video_container`, `clips_viewer_container`, `clips_ufi_component`, `clips_media_component` → press **Back**.
  - **Instagram Reels tab**: `clips_tab` is selected, or a selected node has the description "Reels" → **tap the Home tab** (`feed_tab`). Back would just leave Instagram.
  - **Reels sent in chat (allowed by a setting)**: if a DM screen was seen less than 4 s before the Reel opened (ids `row_thread_composer_edittext`, `thread_composer_edittext`, `direct_thread_toolbar`, `message_list`), that Reel is allowed until the user leaves it.
  - **Instagram Explore (optional)**: `search_tab` is selected, or the description is "Search and explore" → tap Home. This also blocks search.
  - **YouTube Shorts**: ids `reel_player_page_container`, `reel_recycler`, `reel_watch_player`, `reel_player_overlay_container`, `reel_progress_bar`, `shorts_player_container`, or a selected "Shorts" tab → Back.
  - **Facebook Reels**: Facebook hides most view ids, so this uses labels. A selected tab whose description is "Reels" → tap Home. A screen with labels like "reels viewer", "reel by ", "like reel", "unmute reel", "share reel", "send reel", "remix this reel", "more options for this reel" → Back.
- Each block increments a per-day, per-app counter and shows a toast: "Reel blocked. Stay focused 💪". Toasts are throttled to one every 2.5 s.

### 1.4 Hiding the Instagram Home feed
- **On Home** means one of two things. Either the Home tab (`feed_tab`, or a description "Home" / "Начало") reports selected. Or no other tab (`search_tab`, `clips_tab`, `profile_tab`, `creation_tab`, `shopping_tab`, `direct_tab`) is selected, the tab bar or Home tab is visible, and the stories row is visible or was visible a moment ago. That last condition stays true while the stories row is scrolled out of view.
- **Stories row**: ids `reels_tray_container`, `reels_tray_recycler_view`, `stories_tray`, `story_tray`. Instagram calls stories the "reels tray" internally. As a fallback, the parent of a node whose description contains "story at column" or "истори".
- **Cover (`FeedCover.kt`)**: a `TYPE_ACCESSIBILITY_OVERLAY` window, which needs no extra permission. It's opaque and swallows touches, and it's drawn from the bottom of the stories row to the top of the tab bar. It says "Feed hidden · Stories are above ↑ Chats are top right ✈". If the stories row isn't found, it covers from 30% of the screen height down.
- **Snap back**: whenever the vertical feed list scrolls down (a view-scrolled event whose source is at least 40% of the screen tall, with `fromIndex > 0` or `scrollDeltaY > 0`), the service immediately taps Home, which is Instagram's own scroll-to-top. If that fails, it sends `ACTION_SCROLL_BACKWARD` four times. Then it shows the toast "Feed is off — stories and chats only". Snap-backs are throttled to one every 350 ms. Sideways swipes on the stories row are ignored.
- The cover is removed as soon as the user leaves Home, opens a story or a DM, switches app (a window-state event from another package), pauses blocking or turns the setting off. A 700 ms watchdog runs while the cover is shown and double-checks this.

### 1.5 Screen time and limits
- **`UsageRepo.kt`** reads Android's usage history (`UsageStatsManager.queryEvents`), which needs the **Usage access** permission. Raw event codes: 1 = resumed, 2 = paused, 23 = stopped, 16 = screen off, 26 = shutdown.
- An app's time runs from its first open activity to its last closed one, clipped to the day. A session already open at midnight counts from midnight.
- **Daily limits**: if today's usage (cached for 30 s) is at or over the limit → `GLOBAL_ACTION_HOME` and the toast "<App>: daily limit reached".

### 1.6 Main screen (`MainActivity` + `activity_main.xml`)
Dark theme (`#0F1115` background, `#181B22` cards, `#7C6CFF` accent). App colours: Instagram `#E1306C`, YouTube `#FF3B30`, Facebook `#3B82F6`. Cards, top to bottom:
1. **Header**: "Unreel" + a status chip: green "● Protecting", yellow "● Paused" or red "● Off".
2. **Setup** (hidden once both permissions are granted): turn on the blocker (opens Accessibility settings), allow usage access, open App info (for "Allow restricted settings").
3. **Today on social media**: big total, "N Reels/Shorts blocked today · ≈X min saved" (2 min per block), and one row per app with a colour dot, time / limit, and blocks.
4. **Last 7 days**: total and daily average, plus `WeekChartView`, a custom stacked bar chart (one bar per day, one colour per app, labels S M T W T F S / "Today").
5. **What to block** (switches): Instagram Reels (on), Still allow Reels friends send in chat (on), Hide Instagram feed posts (on), Instagram Explore / Search tab (off), YouTube Shorts (on), Facebook Reels (on).
6. **Daily time limits**: one number field per app (minutes, 0 = none).
7. **Need a break?**: "Pause for 10 min" / "Resume blocking now".
8. **Not blocking something?**: a live status line (whether the service is running, plus the last Instagram feed check: home tab / stories row / tab bar / on Home / cover shown or failed), "Capture the next screen", and "Share last capture". The service also saves the latest Instagram screen layout automatically, at most every 4 s, so it can be shared without pressing Capture.

All settings live in one SharedPreferences file, `unreel` (`Prefs.kt`).

### 1.7 Installing on a phone (problems we hit and how we solved them)
1. **Build in GitHub Actions.** The workflow `.github/workflows/build-unreel-app.yml` builds `assembleRelease` on `ubuntu-latest`, which already has the Android SDK. **Don't use `android-actions/setup-android`**: it failed with `Failed to find package 'tools'`. The workflow uploads the APK as an artifact and also publishes a **GitHub Release** (`unreel-build-<run number>`, prerelease) with `Unreel.apk`, so it can be downloaded straight onto the phone. Direct link: `https://github.com/<owner>/<repo>/releases/download/unreel-build-<N>/Unreel.apk`.
2. **Signing**: a fixed keystore is committed (`app/unreel.keystore`, alias `unreel`, password `unreel-app`) so every build installs over the previous one. V1, v2 and v3 signing are all enabled; Samsung's installer was happier with that than with a generic "Android Debug" key.
3. **"App not installed" / "Blocked to protect your device" from Google Play Protect.** Google blocks apps installed from a file if they use Accessibility. That's expected for every Reels blocker that isn't in the Play Store. Fix: **Play Store › profile › Play Protect › ⚙ › turn off "Scan apps with Play Protect"**, install, then turn it back on and choose "keep app" if asked. Also turn off Samsung **Auto Blocker** (Settings › Security and privacy › Auto Blocker), and close floating windows while installing.
4. **"Restricted setting" when turning on Accessibility** (Android 13+, apps installed from a file): **Settings › Apps › Unreel › ⋮ › Allow restricted settings**, then turn it on in Accessibility. The ⋮ option only appears after one failed attempt.
5. Grant **Usage access**. On Samsung and Xiaomi, set battery use to **Unrestricted**.
6. Run only one blocker at a time (e.g. turn off Socialite) so two apps don't both press Back.

### 1.8 Files not included here (generate them)
- **Gradle wrapper** (`gradlew`, `gradlew.bat`, `gradle/wrapper/gradle-wrapper.jar`, `gradle-wrapper.properties`). In `focus-app/`, run `gradle wrapper --gradle-version 8.11.1`, or copy them from any project using Gradle 8.11.1. Make `gradlew` executable (`git update-index --chmod=+x focus-app/gradlew`).
- **Keystore**, from `focus-app/`:
  `keytool -genkeypair -keystore app/unreel.keystore -storepass unreel-app -alias unreel -keypass unreel-app -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Unreel,O=Unreel,C=BG"`
  (A new keystore means a new signature, so uninstall the old Unreel before installing a build signed with it.)

### 1.9 Known limits
- Detection depends on the apps' internal view ids and labels, which they change from time to time. If something gets through, capture that screen and add the new id or label to the lists in `Detectors.kt`.
- Facebook detection uses labels and is the least reliable of the three.
- The "time saved" figure is an estimate (2 minutes per block).

### 1.10 Project layout
```
.github/workflows/build-unreel-app.yml
focus-app/
  settings.gradle.kts, build.gradle.kts, gradle.properties, .gitignore, README.md
  app/build.gradle.kts
  app/src/main/AndroidManifest.xml
  app/src/main/java/com/unreel/app/
    Apps.kt              tracked apps + colours
    Prefs.kt             settings, counters, pause
    UsageRepo.kt         screen time from UsageStatsManager
    Detectors.kt         Reels/Shorts/feed detection
    ReelBlockerService.kt  accessibility service: blocking, limits, feed snap-back, status
    FeedCover.kt         overlay over the Instagram feed
    WeekChartView.kt     7-day stacked bar chart
    MainActivity.kt      main screen
  app/src/main/res/
    layout/activity_main.xml
    xml/accessibility_config.xml
    values/strings.xml, colors.xml, themes.xml
    drawable/card_bg.xml, ic_launcher.xml
```

---

## Part 2 — Full source (create each file exactly as shown)

### `.github/workflows/build-unreel-app.yml`

````yaml
name: Build Unreel Android app
# Builds the APK of the Reels/Shorts blocker in focus-app/ and attaches it to a GitHub Release,
# so it can be downloaded straight onto the phone.
on:
  push:
    paths:
      - "focus-app/**"
      - ".github/workflows/build-unreel-app.yml"
  workflow_dispatch: {}
permissions:
  contents: write
jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    defaults:
      run:
        working-directory: focus-app
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 17
      - uses: gradle/actions/setup-gradle@v4
      - name: Build the APK (the runner already has the Android SDK)
        run: |
          chmod +x gradlew
          ./gradlew --no-daemon assembleRelease
          cp app/build/outputs/apk/release/app-release.apk Unreel.apk
      - uses: actions/upload-artifact@v4
        with:
          name: Unreel-apk
          path: focus-app/Unreel.apk
      - name: Publish a release with the APK
        uses: softprops/action-gh-release@v2
        with:
          tag_name: unreel-build-${{ github.run_number }}
          name: Unreel build ${{ github.run_number }}
          target_commitish: ${{ github.sha }}
          prerelease: true
          body: |
            Download **Unreel.apk** on your Android phone and open it to install.
            Built from ${{ github.ref_name }} @ ${{ github.sha }}.
          files: focus-app/Unreel.apk
````

### `focus-app/settings.gradle.kts`

````kotlin
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "Unreel"
include(":app")
````

### `focus-app/build.gradle.kts`

````kotlin
plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
````

### `focus-app/app/build.gradle.kts`

````kotlin
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.unreel.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.unreel.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 5
        versionName = "1.4"
    }

    // A fixed key committed to the repo, so every CI build can be installed over the last one.
    // Signed with every scheme so all Android versions and phone makers accept it.
    signingConfigs {
        create("unreel") {
            storeFile = file("unreel.keystore")
            storePassword = "unreel-app"
            keyAlias = "unreel"
            keyPassword = "unreel-app"
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("unreel")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
}
````

### `focus-app/gradle.properties`

````properties
org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
````

### `focus-app/.gitignore`

````text
.gradle/
build/
local.properties
*.iml
.idea/
Unreel.apk
````

### `focus-app/app/src/main/AndroidManifest.xml`

````xml
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">

    <!-- Screen-time numbers come from Android's own usage history (granted in Settings > Usage access). -->
    <uses-permission
        android:name="android.permission.PACKAGE_USAGE_STATS"
        tools:ignore="ProtectedPermissions" />

    <application
        android:allowBackup="true"
        android:icon="@drawable/ic_launcher"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.Unreel">

        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".ReelBlockerService"
            android:exported="false"
            android:label="@string/service_label"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_config" />
        </service>
    </application>
</manifest>
````

### `focus-app/app/src/main/java/com/unreel/app/Apps.kt`

````kotlin
package com.unreel.app

/** The apps Unreel watches. */
enum class TrackedApp(val pkg: String, val label: String, val color: Int) {
    INSTAGRAM("com.instagram.android", "Instagram", 0xFFE1306C.toInt()),
    YOUTUBE("com.google.android.youtube", "YouTube", 0xFFFF3B30.toInt()),
    FACEBOOK("com.facebook.katana", "Facebook", 0xFF3B82F6.toInt());

    companion object {
        val PACKAGES = entries.map { it.pkg }.toSet()
        fun of(pkg: String?): TrackedApp? = entries.firstOrNull { it.pkg == pkg }
    }
}
````

### `focus-app/app/src/main/java/com/unreel/app/Prefs.kt`

````kotlin
package com.unreel.app

import android.content.Context
import android.content.SharedPreferences
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** All settings and counters, in one SharedPreferences file read by both the screen and the service. */
class Prefs(context: Context) {
    val sp: SharedPreferences = context.applicationContext.getSharedPreferences("unreel", Context.MODE_PRIVATE)

    var blockIgReels: Boolean
        get() = sp.getBoolean("ig_reels", true)
        set(v) = sp.edit().putBoolean("ig_reels", v).apply()

    var allowIgDmReels: Boolean
        get() = sp.getBoolean("ig_dm_reels", true)
        set(v) = sp.edit().putBoolean("ig_dm_reels", v).apply()

    var blockIgExplore: Boolean
        get() = sp.getBoolean("ig_explore", false)
        set(v) = sp.edit().putBoolean("ig_explore", v).apply()

    /** Cover Instagram's Home feed posts, keeping the stories row and chats. */
    var hideIgFeed: Boolean
        get() = sp.getBoolean("ig_feed", true)
        set(v) = sp.edit().putBoolean("ig_feed", v).apply()

    var blockYtShorts: Boolean
        get() = sp.getBoolean("yt_shorts", true)
        set(v) = sp.edit().putBoolean("yt_shorts", v).apply()

    var blockFbReels: Boolean
        get() = sp.getBoolean("fb_reels", true)
        set(v) = sp.edit().putBoolean("fb_reels", v).apply()

    /** Blocking is off until this time (epoch ms). */
    var pausedUntil: Long
        get() = sp.getLong("paused_until", 0L)
        set(v) = sp.edit().putLong("paused_until", v).apply()

    val isPaused: Boolean get() = System.currentTimeMillis() < pausedUntil

    /** When true, the service writes the next tracked screen's layout to a file. */
    var captureRequested: Boolean
        get() = sp.getBoolean("capture", false)
        set(v) = sp.edit().putBoolean("capture", v).apply()

    fun limitMinutes(app: TrackedApp): Int = sp.getInt("limit_${app.pkg}", 0)
    fun setLimitMinutes(app: TrackedApp, minutes: Int) = sp.edit().putInt("limit_${app.pkg}", minutes).apply()

    fun blocksOn(day: String, app: TrackedApp): Int = sp.getInt("blocks_${day}_${app.pkg}", 0)

    fun addBlock(app: TrackedApp) {
        val key = "blocks_${today()}_${app.pkg}"
        sp.edit().putInt(key, sp.getInt(key, 0) + 1).apply()
    }

    companion object {
        private val dayFormat = SimpleDateFormat("yyyyMMdd", Locale.US)
        fun dayKey(time: Long): String = synchronized(dayFormat) { dayFormat.format(Date(time)) }
        fun today(): String = dayKey(System.currentTimeMillis())
    }
}
````

### `focus-app/app/src/main/java/com/unreel/app/UsageRepo.kt`

````kotlin
package com.unreel.app

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Build
import android.os.Process
import java.util.Calendar

/** Reads time spent in the tracked apps from Android's own usage history. */
object UsageRepo {

    // Raw event codes, so we don't depend on constants renamed across Android versions.
    private const val RESUMED = 1          // MOVE_TO_FOREGROUND / ACTIVITY_RESUMED
    private const val PAUSED = 2           // MOVE_TO_BACKGROUND / ACTIVITY_PAUSED
    private const val STOPPED = 23         // ACTIVITY_STOPPED
    private const val SCREEN_OFF = 16      // SCREEN_NON_INTERACTIVE
    private const val DEVICE_SHUTDOWN = 26

    fun hasPermission(context: Context): Boolean {
        val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
        val mode = if (Build.VERSION.SDK_INT >= 29) {
            ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        } else {
            @Suppress("DEPRECATION")
            ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    fun startOfDay(daysAgo: Int = 0): Long = Calendar.getInstance().apply {
        add(Calendar.DAY_OF_YEAR, -daysAgo)
        set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis

    /** Foreground time (ms) per tracked app between [start] and [end]. */
    fun usage(context: Context, start: Long, end: Long): Map<TrackedApp, Long> {
        val totals = HashMap<TrackedApp, Long>()
        if (!hasPermission(context)) return totals
        val usm = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager

        // Look back a few hours so an app already open at [start] is counted from [start].
        val events = usm.queryEvents(start - 6 * 3_600_000L, end) ?: return totals
        val openActivities = HashMap<TrackedApp, MutableSet<String>>()
        val openSince = HashMap<TrackedApp, Long>()

        fun close(app: TrackedApp, at: Long) {
            val since = openSince.remove(app) ?: return
            openActivities.remove(app)
            val from = maxOf(since, start)
            val to = minOf(at, end)
            if (to > from) totals[app] = (totals[app] ?: 0L) + (to - from)
        }

        val e = UsageEvents.Event()
        while (events.hasNextEvent()) {
            events.getNextEvent(e)
            when (e.eventType) {
                SCREEN_OFF, DEVICE_SHUTDOWN -> openSince.keys.toList().forEach { close(it, e.timeStamp) }
                RESUMED -> {
                    val app = TrackedApp.of(e.packageName) ?: continue
                    val set = openActivities.getOrPut(app) { HashSet() }
                    if (set.isEmpty()) openSince[app] = e.timeStamp
                    set.add(e.className ?: "")
                }
                PAUSED, STOPPED -> {
                    val app = TrackedApp.of(e.packageName) ?: continue
                    val set = openActivities[app] ?: continue
                    set.remove(e.className ?: "")
                    if (set.isEmpty()) close(app, e.timeStamp)
                }
            }
        }
        openSince.keys.toList().forEach { close(it, end) }
        return totals
    }

    fun today(context: Context): Map<TrackedApp, Long> =
        usage(context, startOfDay(), System.currentTimeMillis())

    /** Oldest first: index 0 is six days ago, index 6 is today. */
    fun lastSevenDays(context: Context): List<Map<TrackedApp, Long>> = (6 downTo 0).map { ago ->
        val start = startOfDay(ago)
        val end = if (ago == 0) System.currentTimeMillis() else startOfDay(ago - 1)
        usage(context, start, end)
    }

    fun format(ms: Long): String {
        val totalMin = ms / 60_000
        val h = totalMin / 60
        val m = totalMin % 60
        return when {
            h > 0 -> "${h}h ${m}m"
            else -> "${m}m"
        }
    }
}
````

### `focus-app/app/src/main/java/com/unreel/app/Detectors.kt`

````kotlin
package com.unreel.app

import android.view.accessibility.AccessibilityNodeInfo

/** What the service should do about the screen it is looking at. */
sealed class Verdict {
    data object Allow : Verdict()
    /** Press the system Back button. */
    data object Back : Verdict()
    /** Tap this node (e.g. the Home tab), falling back to Back if the tap fails. */
    data class Tap(val node: AccessibilityNodeInfo) : Verdict()
}

/**
 * Recognises Reels / Shorts screens from the apps' view ids and labels.
 * Apps rename these from time to time; the "Capture" button in the app records a screen so the lists can be updated.
 */
object Detectors {

    // ---------- Instagram ----------
    private const val IG = "com.instagram.android:id/"
    private val IG_REEL_VIEWER_IDS = listOf(
        "clips_viewer_view_pager",
        "clips_viewer_pager",
        "clips_video_container",
        "clips_viewer_container",
        "clips_ufi_component",
        "clips_media_component",
    )
    private val IG_DM_IDS = listOf(
        "row_thread_composer_edittext",
        "thread_composer_edittext",
        "direct_thread_toolbar",
        "message_list",
    )

    /** Per-session memory: whether the Reel on screen was opened from a chat. */
    private var lastDmSeenAt = 0L
    private var reelOpenedFromDm = false

    fun instagram(root: AccessibilityNodeInfo, prefs: Prefs, now: Long): Verdict {
        if (IG_DM_IDS.any { root.visibleId(IG + it) }) lastDmSeenAt = now

        val reelsTabSelected = root.byId(IG + "clips_tab").any { it.isSelected } ||
            root.findFirst(400) { it.isSelected && it.desc().equals("Reels", ignoreCase = true) } != null
        val inReelViewer = IG_REEL_VIEWER_IDS.any { root.visibleId(IG + it) }

        if (prefs.blockIgReels && (reelsTabSelected || inReelViewer)) {
            if (reelsTabSelected) {
                // The Reels tab is a root screen: Back would leave Instagram, so switch to the Home feed instead.
                return homeTabOrBack(root)
            }
            if (prefs.allowIgDmReels && (reelOpenedFromDm || now - lastDmSeenAt < 4_000)) {
                reelOpenedFromDm = true
                return Verdict.Allow
            }
            return Verdict.Back
        }
        if (!inReelViewer) reelOpenedFromDm = false

        if (prefs.blockIgExplore) {
            val exploreSelected = root.byId(IG + "search_tab").any { it.isSelected } ||
                root.findFirst(400) { it.isSelected && it.desc().equals("Search and explore", ignoreCase = true) } != null
            if (exploreSelected) return homeTabOrBack(root)
        }
        return Verdict.Allow
    }

    // ---------- Instagram Home feed (stories row stays, posts get covered) ----------
    sealed class FeedState {
        data object NotHome : FeedState()
        data class Cover(val top: Int, val bottom: Int) : FeedState()
        /** The stories row was scrolled away: tap Home to jump back to the top. */
        data class ScrollToTop(val homeTab: AccessibilityNodeInfo) : FeedState()
    }

    // Instagram calls the stories row the "reels tray" internally.
    private val IG_STORIES_TRAY_IDS = listOf(
        "reels_tray_container",
        "reels_tray_recycler_view",
        "stories_tray",
        "story_tray",
    )
    private val IG_OTHER_TAB_IDS = listOf("search_tab", "clips_tab", "profile_tab", "creation_tab", "shopping_tab", "direct_tab")
    private val HOME_WORDS = listOf("home", "начало", "начална")
    private var storiesTrayEverSeen = false
    /** Stays true while you're on the Home feed, even after the stories row scrolls out of view. */
    private var homeFeedActive = false

    fun homeTab(root: AccessibilityNodeInfo): AccessibilityNodeInfo? =
        root.byId(IG + "feed_tab").firstOrNull { it.isVisibleToUser }
            ?: root.findFirst(600) { n -> n.desc().lowercase().let { d -> HOME_WORDS.any { d == it || d.startsWith("$it,") } } }

    /** Human-readable result of the last feed check, shown in the app's status line. */
    var lastFeedInfo: String = "not checked yet"
        private set

    fun instagramFeed(root: AccessibilityNodeInfo, screenHeight: Int): FeedState {
        val homeTab = homeTab(root)
        val tray = IG_STORIES_TRAY_IDS.firstNotNullOfOrNull { id -> root.byId(IG + id).firstOrNull { it.isVisibleToUser } }
            ?: root.findFirst(800) { n ->
                n.desc().lowercase().let { d -> d.contains("story at column") || d.contains("истори") }
            }?.parent
        val otherTabSelected = IG_OTHER_TAB_IDS.any { id -> root.byId(IG + id).any { it.isSelected } }
        val tabBar = root.byId(IG + "tab_bar").firstOrNull { it.isVisibleToUser }

        // Home if the Home tab says it is selected, or if the stories row is showing and no other tab is selected
        // (the stories row only exists on the Home feed).
        val onHome = homeTab?.isSelected == true ||
            (!otherTabSelected && (homeTab != null || tabBar != null) && (tray != null || homeFeedActive))
        homeFeedActive = onHome
        lastFeedInfo = "home tab: " + (if (homeTab == null) "not found" else if (homeTab.isSelected) "selected" else "found") +
            " · stories row: " + (if (tray == null) "not found" else "found") +
            " · tab bar: " + (if (tabBar == null) "not found" else "found") +
            " · on Home: " + (if (onHome) "yes" else "no")
        if (!onHome) return FeedState.NotHome

        val density = android.content.res.Resources.getSystem().displayMetrics.density
        val navTop = (tabBar ?: homeTab)?.bounds()?.top ?: (screenHeight - (64 * density).toInt())

        if (tray != null) {
            storiesTrayEverSeen = true
            return FeedState.Cover(tray.bounds().bottom, navTop)
        }
        // Stories row scrolled out of view: back to the top. (Only once we know this Instagram version shows it,
        // so a renamed id can't cause endless taps.)
        if (storiesTrayEverSeen && homeTab != null) return FeedState.ScrollToTop(homeTab)
        return FeedState.Cover((screenHeight * 0.30).toInt(), navTop)
    }

    private fun AccessibilityNodeInfo.bounds(): android.graphics.Rect =
        android.graphics.Rect().also { getBoundsInScreen(it) }

    private fun homeTabOrBack(root: AccessibilityNodeInfo): Verdict {
        val home = root.byId(IG + "feed_tab").firstOrNull()
            ?: root.findFirst(400) { it.desc().equals("Home", ignoreCase = true) && it.isClickable }
        return if (home != null) Verdict.Tap(home) else Verdict.Back
    }

    // ---------- YouTube ----------
    private const val YT = "com.google.android.youtube:id/"
    private val YT_SHORTS_IDS = listOf(
        "reel_player_page_container",
        "reel_recycler",
        "reel_watch_player",
        "reel_player_overlay_container",
        "reel_progress_bar",
        "shorts_player_container",
    )

    fun youtube(root: AccessibilityNodeInfo, prefs: Prefs): Verdict {
        if (!prefs.blockYtShorts) return Verdict.Allow
        val inShorts = YT_SHORTS_IDS.any { root.visibleId(YT + it) } ||
            root.findFirst(400) { it.isSelected && it.desc().equals("Shorts", ignoreCase = true) } != null
        return if (inShorts) Verdict.Back else Verdict.Allow
    }

    // ---------- Facebook ----------
    // Facebook hides most view ids, so this goes by labels on the Reels screen and tab.
    private val FB_VIEWER_HINTS = listOf(
        "reels viewer",
        "reel by ",
        "like reel",
        "unmute reel",
        "share reel",
        "send reel",
        "remix this reel",
        "more options for this reel",
    )

    fun facebook(root: AccessibilityNodeInfo, prefs: Prefs): Verdict {
        if (!prefs.blockFbReels) return Verdict.Allow
        val reelsTab = root.findFirst(600) {
            it.isSelected && it.desc().lowercase().let { d -> d == "reels" || d.startsWith("reels,") || d.startsWith("reels tab") }
        }
        if (reelsTab != null) {
            val home = root.findFirst(600) {
                it.desc().lowercase().let { d -> d == "home" || d.startsWith("home,") || d.startsWith("home tab") } && it.isClickable
            }
            return if (home != null) Verdict.Tap(home) else Verdict.Back
        }
        val viewer = root.findFirst(600) { node ->
            val label = (node.desc() + " " + node.txt()).lowercase()
            FB_VIEWER_HINTS.any { label.contains(it) }
        }
        return if (viewer != null) Verdict.Back else Verdict.Allow
    }

    // ---------- Tree helpers ----------
    private fun AccessibilityNodeInfo.desc(): String = contentDescription?.toString() ?: ""
    private fun AccessibilityNodeInfo.txt(): String = text?.toString() ?: ""

    private fun AccessibilityNodeInfo.byId(fullId: String): List<AccessibilityNodeInfo> =
        try { findAccessibilityNodeInfosByViewId(fullId) ?: emptyList() } catch (_: Exception) { emptyList() }

    private fun AccessibilityNodeInfo.visibleId(fullId: String): Boolean = byId(fullId).any { it.isVisibleToUser }

    /** Breadth-first search over at most [limit] visible nodes. */
    fun AccessibilityNodeInfo.findFirst(limit: Int, match: (AccessibilityNodeInfo) -> Boolean): AccessibilityNodeInfo? {
        val queue = ArrayDeque<AccessibilityNodeInfo>()
        queue.add(this)
        var seen = 0
        while (queue.isNotEmpty() && seen < limit) {
            val node = queue.removeFirst()
            seen++
            if (node.isVisibleToUser && match(node)) return node
            for (i in 0 until node.childCount) node.getChild(i)?.let { queue.add(it) }
        }
        return null
    }

    /** A readable outline of the screen, used by the Capture feature. */
    fun dump(root: AccessibilityNodeInfo, maxNodes: Int = 1500): String {
        val sb = StringBuilder()
        var count = 0
        fun walk(node: AccessibilityNodeInfo, depth: Int) {
            if (count++ >= maxNodes) return
            sb.append("  ".repeat(depth))
                .append(node.className?.toString()?.substringAfterLast('.') ?: "?")
            node.viewIdResourceName?.let { sb.append(" id=").append(it.substringAfter(":id/")) }
            node.contentDescription?.let { sb.append(" desc=\"").append(it.toString().take(80)).append('"') }
            node.text?.let { sb.append(" text=\"").append(it.toString().take(80)).append('"') }
            if (node.isSelected) sb.append(" [selected]")
            if (node.isClickable) sb.append(" [clickable]")
            if (!node.isVisibleToUser) sb.append(" [hidden]")
            sb.append('\n')
            for (i in 0 until node.childCount) node.getChild(i)?.let { walk(it, depth + 1) }
        }
        walk(root, 0)
        return sb.toString()
    }
}
````

### `focus-app/app/src/main/java/com/unreel/app/ReelBlockerService.kt`

````kotlin
package com.unreel.app

import android.accessibilityservice.AccessibilityService
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Toast
import java.io.File

/**
 * Acts only on Instagram, YouTube and Facebook. When a Reels / Shorts screen appears it backs out of it,
 * covers Instagram's Home feed if asked, and enforces the daily time limits.
 * Events from other apps are only used to notice that Instagram is no longer on screen; their content is never read.
 */
class ReelBlockerService : AccessibilityService() {

    private val handler = Handler(Looper.getMainLooper())
    private lateinit var prefs: Prefs
    private var checkPending = false
    private var lastActionAt = 0L
    private var lastToastAt = 0L
    private var lastSnapshotAt = 0L

    private var usageCache: Map<TrackedApp, Long> = emptyMap()
    private var usageCachedAt = 0L

    private lateinit var feedCover: FeedCover

    /** While the feed cover is up, re-check every 700 ms so it goes away the moment Instagram leaves the Home feed. */
    private val coverWatchdog = object : Runnable {
        override fun run() {
            if (!feedCover.isShown) return
            if (rootInActiveWindow?.packageName?.toString() != TrackedApp.INSTAGRAM.pkg) feedCover.hide()
            else checkScreen()
            if (feedCover.isShown) handler.postDelayed(this, 700)
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        prefs = Prefs(this)
        feedCover = FeedCover(this)
        prefs.sp.edit().putLong("service_started", System.currentTimeMillis()).apply()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        val pkg = event.packageName?.toString()
        if (TrackedApp.of(pkg) == null) {
            // Events from other apps are ignored; a new app window just means Instagram's feed is no longer on screen.
            if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && pkg != packageName) feedCover.hide()
            return
        }
        // Instagram Home feed moved: snap it straight back to the top, so posts can't be scrolled to.
        if (pkg == TrackedApp.INSTAGRAM.pkg && event.eventType == AccessibilityEvent.TYPE_VIEW_SCROLLED &&
            prefs.hideIgFeed && !prefs.isPaused
        ) snapFeedBack(event)

        // Content events arrive in bursts; look at the screen at most every 150 ms.
        if (checkPending) return
        checkPending = true
        handler.postDelayed({
            checkPending = false
            checkScreen()
        }, 150)
    }

    private fun checkScreen() {
        val root = rootInActiveWindow ?: return
        val app = TrackedApp.of(root.packageName?.toString()) ?: return
        val now = System.currentTimeMillis()

        // Keep a snapshot of the latest Instagram screen (on this phone only) so it can be shared if detection misses.
        if (app == TrackedApp.INSTAGRAM && !prefs.captureRequested && now - lastSnapshotAt > 4_000) {
            lastSnapshotAt = now
            saveCapture(app, root)
        }

        if (prefs.captureRequested) {
            prefs.captureRequested = false
            saveCapture(app, root)
            toast("Unreel: screen captured. Go back to Unreel to share it.")
        }

        if (app != TrackedApp.INSTAGRAM || prefs.isPaused || !prefs.hideIgFeed) feedCover.hide()
        if (prefs.isPaused) return
        if (now - lastActionAt < 900) return  // give the last Back/tap time to land

        if (limitReached(app, now)) {
            feedCover.hide()
            act(app, now, null, home = true)
            toast("${app.label}: daily limit reached. Back to work!")
            return
        }

        val verdict = when (app) {
            TrackedApp.INSTAGRAM -> Detectors.instagram(root, prefs, now)
            TrackedApp.YOUTUBE -> Detectors.youtube(root, prefs)
            TrackedApp.FACEBOOK -> Detectors.facebook(root, prefs)
        }
        when (verdict) {
            is Verdict.Allow -> if (app == TrackedApp.INSTAGRAM && prefs.hideIgFeed) updateFeedCover(root, now)
            is Verdict.Back -> { feedCover.hide(); act(app, now, null); blockedToast(app) }
            is Verdict.Tap -> { feedCover.hide(); act(app, now, verdict.node); blockedToast(app) }
        }
    }

    private fun updateFeedCover(root: AccessibilityNodeInfo, now: Long) {
        val state = Detectors.instagramFeed(root, resources.displayMetrics.heightPixels)
        when (state) {
            is Detectors.FeedState.NotHome -> feedCover.hide()
            is Detectors.FeedState.Cover -> {
                val wasShown = feedCover.isShown
                feedCover.show(state.top, state.bottom)
                if (!wasShown && feedCover.isShown) {
                    handler.removeCallbacks(coverWatchdog)
                    handler.postDelayed(coverWatchdog, 700)
                }
            }
            is Detectors.FeedState.ScrollToTop -> {
                lastActionAt = now
                clickSelfOrParent(state.homeTab)
            }
        }
        val cover = when {
            feedCover.isShown -> "shown"
            feedCover.lastError != null -> "failed (${feedCover.lastError})"
            else -> "hidden"
        }
        prefs.sp.edit().putString(
            "ig_status",
            java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.US).format(java.util.Date(now)) +
                " · " + Detectors.lastFeedInfo + " · cover: " + cover
        ).apply()
    }

    private var lastSnapAt = 0L

    private fun snapFeedBack(event: AccessibilityEvent) {
        val now = System.currentTimeMillis()
        if (now - lastSnapAt < 350) return
        val src = event.source ?: return
        val screenH = resources.displayMetrics.heightPixels
        val r = android.graphics.Rect().also { src.getBoundsInScreen(it) }
        if (r.height() < screenH * 0.4) return  // the sideways stories row, not the feed
        val scrolledDown = event.fromIndex > 0 ||
            (android.os.Build.VERSION.SDK_INT >= 28 && event.scrollDeltaY > 0)
        if (!scrolledDown) return
        val root = rootInActiveWindow ?: return
        if (Detectors.instagramFeed(root, screenH) is Detectors.FeedState.NotHome) return
        lastSnapAt = now
        // Tapping Home while on Home is Instagram's own "scroll to top"; scroll the list back as a fallback.
        val tab = Detectors.homeTab(root)
        if (tab == null || !clickSelfOrParent(tab)) {
            repeat(4) { src.performAction(AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD) }
        }
        toast("Feed is off — stories and chats only")
    }

    override fun onDestroy() {
        if (::feedCover.isInitialized) feedCover.hide()
        super.onDestroy()
    }

    private fun act(app: TrackedApp, now: Long, tap: AccessibilityNodeInfo?, home: Boolean = false) {
        lastActionAt = now
        when {
            home -> performGlobalAction(GLOBAL_ACTION_HOME)
            tap != null -> if (!clickSelfOrParent(tap)) performGlobalAction(GLOBAL_ACTION_BACK)
            else -> performGlobalAction(GLOBAL_ACTION_BACK)
        }
        if (!home) prefs.addBlock(app)
    }

    private fun clickSelfOrParent(node: AccessibilityNodeInfo): Boolean {
        var n: AccessibilityNodeInfo? = node
        repeat(4) {
            val cur = n ?: return false
            if (cur.isClickable && cur.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true
            n = cur.parent
        }
        return false
    }

    private fun limitReached(app: TrackedApp, now: Long): Boolean {
        val limit = prefs.limitMinutes(app)
        if (limit <= 0) return false
        if (now - usageCachedAt > 30_000) {
            usageCache = UsageRepo.today(this)
            usageCachedAt = now
        }
        return (usageCache[app] ?: 0L) >= limit * 60_000L
    }

    private fun blockedToast(app: TrackedApp) {
        val what = if (app == TrackedApp.YOUTUBE) "Short" else "Reel"
        toast("$what blocked. Stay focused 💪")
    }

    private fun toast(msg: String) {
        val now = System.currentTimeMillis()
        if (now - lastToastAt < 2500) return
        lastToastAt = now
        Toast.makeText(applicationContext, msg, Toast.LENGTH_SHORT).show()
    }

    private fun saveCapture(app: TrackedApp, root: AccessibilityNodeInfo) {
        val text = "Unreel capture — ${app.label} — ${java.util.Date()}\n\n" + Detectors.dump(root)
        File(filesDir, CAPTURE_FILE).writeText(text)
    }

    override fun onInterrupt() = Unit

    companion object {
        const val CAPTURE_FILE = "capture.txt"
    }
}
````

### `focus-app/app/src/main/java/com/unreel/app/FeedCover.kt`

````kotlin
package com.unreel.app

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.graphics.PixelFormat
import android.os.Build
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView

/**
 * A dark panel drawn over Instagram's Home feed, between the stories row and the bottom tabs.
 * It swallows touches, so posts can't be seen or scrolled; stories, chats and tabs stay usable.
 * Accessibility overlays need no extra permission.
 */
class FeedCover(private val service: AccessibilityService) {

    private val wm = service.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private var view: View? = null
    private var shownTop = -1
    private var shownBottom = -1

    val isShown: Boolean get() = view != null

    /** Last problem drawing the cover, for the status line. */
    var lastError: String? = null
        private set

    fun show(top: Int, bottom: Int) {
        if (bottom - top < 80) { hide(); return }
        if (view != null && top == shownTop && bottom == shownBottom) return

        @Suppress("DEPRECATION")
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            bottom - top,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.OPAQUE
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            y = top
            if (Build.VERSION.SDK_INT >= 28) {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
            if (Build.VERSION.SDK_INT >= 30) setFitInsetsTypes(0)
        }
        try {
            val v = view
            if (v == null) {
                val nv = build()
                wm.addView(nv, lp)
                view = nv
            } else {
                wm.updateViewLayout(v, lp)
            }
            shownTop = top
            shownBottom = bottom
            lastError = null
        } catch (e: Exception) {
            lastError = e.javaClass.simpleName + ": " + e.message
            view = null
        }
    }

    fun hide() {
        view?.let { try { wm.removeView(it) } catch (_: Exception) {} }
        view = null
        shownTop = -1
        shownBottom = -1
    }

    private fun build(): View {
        val dp = service.resources.displayMetrics.density
        fun line(s: String, size: Float, color: Int, bold: Boolean = false) = TextView(service).apply {
            text = s
            textSize = size
            setTextColor(color)
            gravity = Gravity.CENTER
            if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, (4 * dp).toInt(), 0, (4 * dp).toInt())
        }
        return LinearLayout(service).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(0xFF0F1115.toInt())
            setPadding((24 * dp).toInt(), 0, (24 * dp).toInt(), 0)
            addView(line("Feed hidden", 20f, 0xFFF2F3F5.toInt(), bold = true))
            addView(line("Stories are above ↑   Chats are top right ✈", 14f, 0xFF9AA0AC.toInt()))
            addView(line("Unreel", 12f, 0xFF7C6CFF.toInt()))
            // Touches on this window never reach Instagram underneath.
            isClickable = true
        }
    }
}
````

### `focus-app/app/src/main/java/com/unreel/app/WeekChartView.kt`

````kotlin
package com.unreel.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.util.AttributeSet
import android.view.View
import java.util.Calendar

/** Seven stacked bars (one per day, one colour per app) with day initials underneath. */
class WeekChartView @JvmOverloads constructor(
    context: Context, attrs: AttributeSet? = null
) : View(context, attrs) {

    private var days: List<Map<TrackedApp, Long>> = emptyList()
    private val density = resources.displayMetrics.density
    private val barPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFF9AA0AC.toInt(); textSize = 11 * density; textAlign = Paint.Align.CENTER
    }
    private val valuePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFFF2F3F5.toInt(); textSize = 10 * density; textAlign = Paint.Align.CENTER
    }
    private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF22262E.toInt() }
    private val rect = RectF()

    fun setData(data: List<Map<TrackedApp, Long>>) {
        days = data
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        if (days.isEmpty()) return
        val labelH = 18 * density
        val valueH = 14 * density
        val chartTop = valueH
        val chartBottom = height - labelH
        val chartH = chartBottom - chartTop
        val slot = width / days.size.toFloat()
        val barW = minOf(slot * 0.55f, 28 * density)
        val max = days.maxOf { it.values.sum() }.coerceAtLeast(30 * 60_000L)
        val radius = 5 * density

        days.forEachIndexed { i, day ->
            val cx = slot * i + slot / 2
            rect.set(cx - barW / 2, chartTop, cx + barW / 2, chartBottom)
            canvas.drawRoundRect(rect, radius, radius, trackPaint)

            var y = chartBottom
            for (app in TrackedApp.entries) {
                val ms = day[app] ?: 0L
                if (ms <= 0) continue
                val h = chartH * ms / max
                barPaint.color = app.color
                rect.set(cx - barW / 2, y - h, cx + barW / 2, y)
                canvas.drawRoundRect(rect, radius, radius, barPaint)
                y -= h
            }
            val total = day.values.sum()
            if (total >= 60_000) canvas.drawText(UsageRepo.format(total), cx, y - 4 * density, valuePaint)

            val cal = Calendar.getInstance().apply { add(Calendar.DAY_OF_YEAR, i - (days.size - 1)) }
            val label = if (i == days.size - 1) "Today" else
                arrayOf("S", "M", "T", "W", "T", "F", "S")[cal.get(Calendar.DAY_OF_WEEK) - 1]
            canvas.drawText(label, cx, height - 4 * density, labelPaint)
        }
    }
}
````

### `focus-app/app/src/main/java/com/unreel/app/MainActivity.kt`

````kotlin
package com.unreel.app

import android.content.ComponentName
import android.content.Intent
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.widget.doAfterTextChanged
import com.google.android.material.button.MaterialButton
import com.google.android.material.materialswitch.MaterialSwitch
import java.io.File
import kotlin.concurrent.thread

class MainActivity : AppCompatActivity() {

    private lateinit var prefs: Prefs
    private val green = 0xFF3DDC97.toInt()
    private val red = 0xFFFF6B6B.toInt()
    private val cText = 0xFFF2F3F5.toInt()
    private val cMuted = 0xFF9AA0AC.toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        prefs = Prefs(this)

        findViewById<MaterialButton>(R.id.accessButton).setOnClickListener {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }
        findViewById<MaterialButton>(R.id.usageButton).setOnClickListener {
            startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
        }
        findViewById<MaterialButton>(R.id.appInfoButton).setOnClickListener {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }

        bindSwitch(R.id.swIgReels, { prefs.blockIgReels }, { prefs.blockIgReels = it })
        bindSwitch(R.id.swIgDm, { prefs.allowIgDmReels }, { prefs.allowIgDmReels = it })
        bindSwitch(R.id.swIgFeed, { prefs.hideIgFeed }, { prefs.hideIgFeed = it })
        bindSwitch(R.id.swIgExplore, { prefs.blockIgExplore }, { prefs.blockIgExplore = it })
        bindSwitch(R.id.swYtShorts, { prefs.blockYtShorts }, { prefs.blockYtShorts = it })
        bindSwitch(R.id.swFbReels, { prefs.blockFbReels }, { prefs.blockFbReels = it })

        buildLimitRows()

        findViewById<MaterialButton>(R.id.pauseButton).setOnClickListener {
            prefs.pausedUntil = if (prefs.isPaused) 0L else System.currentTimeMillis() + PAUSE_MS
            refreshStatus()
        }
        findViewById<MaterialButton>(R.id.captureButton).setOnClickListener {
            prefs.captureRequested = true
            Toast.makeText(this, "Now open the Reel or Short that wasn't blocked.", Toast.LENGTH_LONG).show()
        }
        findViewById<MaterialButton>(R.id.shareCaptureButton).setOnClickListener { shareCapture() }
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
        refreshUsage()
        showDiagnostics()
    }

    private fun showDiagnostics() {
        val started = prefs.sp.getLong("service_started", 0L)
        val fmt = java.text.SimpleDateFormat("dd.MM HH:mm", java.util.Locale.US)
        findViewById<TextView>(R.id.diagText).text = buildString {
            append("Blocker service: ")
            append(if (!accessibilityOn()) "OFF" else if (started == 0L) "on, but hasn't started yet" else "running since ${fmt.format(java.util.Date(started))}")
            append("\nInstagram feed check: ")
            append(prefs.sp.getString("ig_status", null) ?: "never ran (open Instagram's Home tab, then come back)")
        }
    }

    private fun bindSwitch(id: Int, get: () -> Boolean, set: (Boolean) -> Unit) {
        findViewById<MaterialSwitch>(id).apply {
            isChecked = get()
            setOnCheckedChangeListener { _, checked -> set(checked); refreshStatus() }
        }
    }

    private fun accessibilityOn(): Boolean {
        val enabled = Settings.Secure.getString(contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        val me = ComponentName(this, ReelBlockerService::class.java)
        return enabled.split(':').any { ComponentName.unflattenFromString(it) == me }
    }

    private fun refreshStatus() {
        val access = accessibilityOn()
        val usage = UsageRepo.hasPermission(this)

        findViewById<View>(R.id.setupCard).visibility = if (access && usage) View.GONE else View.VISIBLE
        findViewById<TextView>(R.id.accessText).apply {
            this.text = if (access) "✓ Blocker is on" else "1. Turn on the blocker (Accessibility)"
            setTextColor(if (access) green else cText)
        }
        findViewById<View>(R.id.accessButton).visibility = if (access) View.GONE else View.VISIBLE
        findViewById<TextView>(R.id.usageText).apply {
            this.text = if (usage) "✓ Usage access allowed" else "2. Allow usage access (for screen-time stats)"
            setTextColor(if (usage) green else cText)
        }
        findViewById<View>(R.id.usageButton).visibility = if (usage) View.GONE else View.VISIBLE

        val paused = prefs.isPaused
        findViewById<TextView>(R.id.statusChip).apply {
            when {
                !access -> { this.text = "● Off"; setTextColor(red) }
                paused -> { this.text = "● Paused"; setTextColor(0xFFFFC857.toInt()) }
                else -> { this.text = "● Protecting"; setTextColor(green) }
            }
        }
        findViewById<TextView>(R.id.pauseText).text = if (paused) {
            val left = ((prefs.pausedUntil - System.currentTimeMillis()) / 60_000) + 1
            "Blocking is paused for about $left more min."
        } else "Pause blocking for ${PAUSE_MS / 60_000} minutes. It turns itself back on."
        findViewById<MaterialButton>(R.id.pauseButton).text =
            if (paused) "Resume blocking now" else "Pause for ${PAUSE_MS / 60_000} min"
        findViewById<View>(R.id.swIgDm).isEnabled = prefs.blockIgReels
    }

    private fun refreshUsage() {
        thread {
            val today = UsageRepo.today(this)
            val week = UsageRepo.lastSevenDays(this)
            runOnUiThread { showUsage(today, week) }
        }
    }

    private fun showUsage(today: Map<TrackedApp, Long>, week: List<Map<TrackedApp, Long>>) {
        val hasUsage = UsageRepo.hasPermission(this)
        val total = today.values.sum()
        val dayKey = Prefs.today()
        val blocksToday = TrackedApp.entries.sumOf { prefs.blocksOn(dayKey, it) }

        findViewById<TextView>(R.id.todayTotal).text = if (hasUsage) UsageRepo.format(total) else "—"
        findViewById<TextView>(R.id.todaySub).text = buildString {
            if (!hasUsage) append("Allow usage access to see your time. ")
            append("$blocksToday Reels/Shorts blocked today")
            if (blocksToday > 0) append(" · ≈${blocksToday * MIN_SAVED_PER_BLOCK} min saved")
        }

        val rows = findViewById<LinearLayout>(R.id.appRows)
        rows.removeAllViews()
        for (app in TrackedApp.entries) {
            val ms = today[app] ?: 0L
            val limit = prefs.limitMinutes(app)
            val detail = buildString {
                append(if (hasUsage) UsageRepo.format(ms) else "—")
                if (limit > 0) append(" / ${limit}m")
            }
            rows.addView(appRow(app, detail, "${prefs.blocksOn(dayKey, app)} blocked"))
        }

        val weekTotal = week.sumOf { it.values.sum() }
        findViewById<TextView>(R.id.weekSummary).text = if (hasUsage)
            "${UsageRepo.format(weekTotal)} in total · ${UsageRepo.format(weekTotal / 7)} a day on average"
        else "Allow usage access to see your week."
        findViewById<WeekChartView>(R.id.weekChart).setData(week)
    }

    private fun appRow(app: TrackedApp, value: String, sub: String): View {
        val dp = resources.displayMetrics.density
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, (8 * dp).toInt(), 0, (8 * dp).toInt())
            addView(View(context).apply {
                background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(app.color) }
                layoutParams = LinearLayout.LayoutParams((10 * dp).toInt(), (10 * dp).toInt()).apply {
                    marginEnd = (12 * dp).toInt()
                }
            })
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                addView(label(app.label, 15f, cText))
                addView(label(sub, 12f, cMuted))
            })
            addView(label(value, 16f, cText).apply { setTypeface(typeface, android.graphics.Typeface.BOLD) })
        }
    }

    private fun buildLimitRows() {
        val dp = resources.displayMetrics.density
        val container = findViewById<LinearLayout>(R.id.limitRows)
        for (app in TrackedApp.entries) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, (4 * dp).toInt(), 0, (4 * dp).toInt())
            }
            row.addView(label(app.label, 15f, cText).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            val input = EditText(this).apply {
                inputType = InputType.TYPE_CLASS_NUMBER
                imeOptions = EditorInfo.IME_ACTION_DONE
                setText(prefs.limitMinutes(app).toString())
                setTextColor(cText)
                gravity = Gravity.END
                minWidth = (64 * dp).toInt()
                doAfterTextChanged { prefs.setLimitMinutes(app, it?.toString()?.toIntOrNull() ?: 0) }
            }
            row.addView(input)
            row.addView(label("min", 13f, cMuted).apply { setPadding((6 * dp).toInt(), 0, 0, 0) })
            container.addView(row)
        }
    }

    private fun label(s: String, sizeSp: Float, color: Int) = TextView(this).apply {
        text = s
        textSize = sizeSp
        setTextColor(color)
    }

    private fun shareCapture() {
        val file = File(filesDir, ReelBlockerService.CAPTURE_FILE)
        if (!file.exists()) {
            Toast.makeText(this, "No capture yet. Open Instagram (or tap Capture) first.", Toast.LENGTH_SHORT).show()
            return
        }
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, "Unreel screen capture")
            val status = findViewById<TextView>(R.id.diagText).text
            putExtra(Intent.EXTRA_TEXT, (status.toString() + "\n\n" + file.readText()).take(90_000))
        }
        startActivity(Intent.createChooser(send, "Share capture"))
    }

    companion object {
        private const val PAUSE_MS = 10 * 60_000L
        /** Rough estimate of scrolling avoided each time a Reel/Short is blocked. */
        private const val MIN_SAVED_PER_BLOCK = 2
    }
}
````

### `focus-app/app/src/main/res/layout/activity_main.xml`

````xml
<?xml version="1.0" encoding="utf-8"?>
<ScrollView xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:app="http://schemas.android.com/apk/res-auto"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@color/bg"
    android:fillViewport="true">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="vertical"
        android:padding="16dp">

        <!-- Header -->
        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:gravity="center_vertical"
            android:orientation="horizontal"
            android:paddingTop="8dp"
            android:paddingBottom="16dp">

            <TextView
                android:layout_width="0dp"
                android:layout_height="wrap_content"
                android:layout_weight="1"
                android:text="@string/app_name"
                android:textColor="@color/text"
                android:textSize="28sp"
                android:textStyle="bold" />

            <TextView
                android:id="@+id/statusChip"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:background="@drawable/card_bg"
                android:paddingStart="12dp"
                android:paddingTop="6dp"
                android:paddingEnd="12dp"
                android:paddingBottom="6dp"
                android:textSize="13sp"
                android:textStyle="bold" />
        </LinearLayout>

        <!-- Setup (hidden once both permissions are granted) -->
        <LinearLayout
            android:id="@+id/setupCard"
            style="@style/Card">

            <TextView style="@style/CardTitle" android:text="Setup" />

            <TextView
                android:id="@+id/accessText"
                style="@style/Hint"
                android:textColor="@color/text"
                android:textSize="14sp" />

            <com.google.android.material.button.MaterialButton
                android:id="@+id/accessButton"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:text="Turn on the blocker" />

            <TextView
                style="@style/Hint"
                android:layout_marginTop="2dp"
                android:text="Settings › Accessibility › Unreel › On. If the switch is greyed out (Android 13+): App info › ⋮ › Allow restricted settings, then try again." />

            <TextView
                android:id="@+id/usageText"
                style="@style/Hint"
                android:layout_marginTop="12dp"
                android:textColor="@color/text"
                android:textSize="14sp" />

            <com.google.android.material.button.MaterialButton
                android:id="@+id/usageButton"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:text="Allow usage access" />

            <com.google.android.material.button.MaterialButton
                android:id="@+id/appInfoButton"
                style="@style/Widget.Material3.Button.TextButton"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:text="Open App info (restricted settings)" />
        </LinearLayout>

        <!-- Today -->
        <LinearLayout style="@style/Card">

            <TextView style="@style/CardTitle" android:text="Today on social media" />

            <TextView
                android:id="@+id/todayTotal"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:textColor="@color/text"
                android:textSize="40sp"
                android:textStyle="bold" />

            <TextView
                android:id="@+id/todaySub"
                style="@style/Hint"
                android:layout_marginBottom="12dp" />

            <LinearLayout
                android:id="@+id/appRows"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:orientation="vertical" />
        </LinearLayout>

        <!-- Week -->
        <LinearLayout style="@style/Card">

            <TextView style="@style/CardTitle" android:text="Last 7 days" />

            <TextView
                android:id="@+id/weekSummary"
                style="@style/Hint"
                android:textColor="@color/text"
                android:textSize="14sp" />

            <com.unreel.app.WeekChartView
                android:id="@+id/weekChart"
                android:layout_width="match_parent"
                android:layout_height="170dp"
                android:layout_marginTop="8dp" />
        </LinearLayout>

        <!-- Blocking -->
        <LinearLayout style="@style/Card">

            <TextView style="@style/CardTitle" android:text="What to block" />

            <com.google.android.material.materialswitch.MaterialSwitch
                android:id="@+id/swIgReels"
                style="@style/Switch"
                android:text="Instagram Reels" />

            <TextView
                style="@style/Hint"
                android:text="Chats, stories and friends' posts stay available." />

            <com.google.android.material.materialswitch.MaterialSwitch
                android:id="@+id/swIgDm"
                style="@style/Switch"
                android:text="Still allow Reels friends send in chat" />

            <com.google.android.material.materialswitch.MaterialSwitch
                android:id="@+id/swIgFeed"
                style="@style/Switch"
                android:text="Hide Instagram feed posts" />

            <TextView
                style="@style/Hint"
                android:text="Covers the Home feed below the stories row, so you can't scroll posts. Stories and chats keep working." />

            <com.google.android.material.materialswitch.MaterialSwitch
                android:id="@+id/swIgExplore"
                style="@style/Switch"
                android:text="Instagram Explore / Search tab" />

            <TextView
                style="@style/Hint"
                android:text="Explore is full of Reels. Blocking it also blocks search." />

            <com.google.android.material.materialswitch.MaterialSwitch
                android:id="@+id/swYtShorts"
                style="@style/Switch"
                android:text="YouTube Shorts" />

            <TextView
                style="@style/Hint"
                android:text="Normal YouTube videos keep working." />

            <com.google.android.material.materialswitch.MaterialSwitch
                android:id="@+id/swFbReels"
                style="@style/Switch"
                android:text="Facebook Reels" />
        </LinearLayout>

        <!-- Limits -->
        <LinearLayout style="@style/Card">

            <TextView style="@style/CardTitle" android:text="Daily time limits" />

            <TextView
                style="@style/Hint"
                android:text="When an app hits its limit, Unreel sends you to the home screen for the rest of the day. 0 = no limit. Needs usage access." />

            <LinearLayout
                android:id="@+id/limitRows"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:orientation="vertical" />
        </LinearLayout>

        <!-- Pause -->
        <LinearLayout style="@style/Card">

            <TextView style="@style/CardTitle" android:text="Need a break?" />

            <TextView
                android:id="@+id/pauseText"
                style="@style/Hint" />

            <com.google.android.material.button.MaterialButton
                android:id="@+id/pauseButton"
                style="@style/Widget.Material3.Button.OutlinedButton"
                android:layout_width="match_parent"
                android:layout_height="wrap_content" />
        </LinearLayout>

        <!-- Troubleshooting -->
        <LinearLayout style="@style/Card">

            <TextView style="@style/CardTitle" android:text="Not blocking something?" />

            <TextView
                android:id="@+id/diagText"
                style="@style/Hint"
                android:layout_marginBottom="10dp"
                android:fontFamily="monospace"
                android:textColor="@color/text"
                android:textIsSelectable="true" />

            <TextView
                style="@style/Hint"
                android:text="Instagram: just open the screen that wasn't blocked, come back and tap Share (Unreel keeps a snapshot of the latest Instagram screen). YouTube/Facebook: tap Capture first, then open the screen. It records the layout and labels of that screen; nothing leaves your phone unless you share it." />

            <com.google.android.material.button.MaterialButton
                android:id="@+id/captureButton"
                style="@style/Widget.Material3.Button.TonalButton"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:text="Capture the next screen" />

            <com.google.android.material.button.MaterialButton
                android:id="@+id/shareCaptureButton"
                style="@style/Widget.Material3.Button.TextButton"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:text="Share last capture" />
        </LinearLayout>
    </LinearLayout>
</ScrollView>
````

### `focus-app/app/src/main/res/xml/accessibility_config.xml`

````xml
<?xml version="1.0" encoding="utf-8"?>
<!-- No package filter: the service must notice when you switch away from Instagram so the feed cover disappears.
     It only reads and acts on Instagram, YouTube and Facebook (see ReelBlockerService). -->
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged|typeViewScrolled"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagReportViewIds|flagRetrieveInteractiveWindows"
    android:canRetrieveWindowContent="true"
    android:description="@string/service_description"
    android:notificationTimeout="100" />
````

### `focus-app/app/src/main/res/values/strings.xml`

````xml
<resources>
    <string name="app_name">Unreel</string>
    <string name="service_label">Unreel – Reels &amp; Shorts blocker</string>
    <string name="service_description">Unreel acts only on Instagram, YouTube and Facebook. When a Reels or Shorts screen opens, it presses Back for you, and it can cover Instagram\'s Home feed so only stories and chats are left. For other apps it only notices that you switched away; it doesn\'t read them. Nothing you see is stored or sent anywhere.</string>
</resources>
````

### `focus-app/app/src/main/res/values/colors.xml`

````xml
<resources>
    <color name="bg">#0F1115</color>
    <color name="card">#181B22</color>
    <color name="line">#262A33</color>
    <color name="text">#F2F3F5</color>
    <color name="muted">#9AA0AC</color>
    <color name="accent">#7C6CFF</color>
    <color name="good">#3DDC97</color>
    <color name="bad">#FF6B6B</color>
    <color name="ig">#E1306C</color>
    <color name="yt">#FF3B30</color>
    <color name="fb">#3B82F6</color>
</resources>
````

### `focus-app/app/src/main/res/values/themes.xml`

````xml
<resources>
    <style name="Theme.Unreel" parent="Theme.Material3.Dark.NoActionBar">
        <item name="colorPrimary">@color/accent</item>
        <item name="colorOnPrimary">#FFFFFF</item>
        <item name="colorSecondary">@color/accent</item>
        <item name="android:windowBackground">@color/bg</item>
        <item name="android:statusBarColor">@color/bg</item>
        <item name="android:navigationBarColor">@color/bg</item>
        <item name="android:textColorPrimary">@color/text</item>
        <item name="android:textColorSecondary">@color/muted</item>
    </style>

    <style name="Card">
        <item name="android:layout_width">match_parent</item>
        <item name="android:layout_height">wrap_content</item>
        <item name="android:orientation">vertical</item>
        <item name="android:background">@drawable/card_bg</item>
        <item name="android:padding">18dp</item>
        <item name="android:layout_marginBottom">14dp</item>
    </style>

    <style name="CardTitle">
        <item name="android:layout_width">wrap_content</item>
        <item name="android:layout_height">wrap_content</item>
        <item name="android:textColor">@color/muted</item>
        <item name="android:textSize">12sp</item>
        <item name="android:textAllCaps">true</item>
        <item name="android:letterSpacing">0.08</item>
        <item name="android:layout_marginBottom">10dp</item>
    </style>

    <style name="Switch">
        <item name="android:layout_width">match_parent</item>
        <item name="android:layout_height">wrap_content</item>
        <item name="android:textColor">@color/text</item>
        <item name="android:textSize">15sp</item>
        <item name="android:paddingTop">6dp</item>
        <item name="android:paddingBottom">6dp</item>
    </style>

    <style name="Hint">
        <item name="android:layout_width">match_parent</item>
        <item name="android:layout_height">wrap_content</item>
        <item name="android:textColor">@color/muted</item>
        <item name="android:textSize">12sp</item>
        <item name="android:layout_marginBottom">6dp</item>
    </style>
</resources>
````

### `focus-app/app/src/main/res/drawable/card_bg.xml`

````xml
<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="@color/card" />
    <corners android:radius="18dp" />
    <stroke android:width="1dp" android:color="@color/line" />
</shape>
````

### `focus-app/app/src/main/res/drawable/ic_launcher.xml`

````xml
<?xml version="1.0" encoding="utf-8"?>
<!-- A play button crossed out. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="#7C6CFF" android:pathData="M54,4a50,50 0,1 1,0 100a50,50 0,1 1,0 -100z" />
    <path android:fillColor="#FFFFFF" android:pathData="M44,34L74,54L44,74Z" />
    <path android:strokeColor="#0F1115" android:strokeWidth="9" android:strokeLineCap="round" android:pathData="M30,30L78,78" />
    <path android:strokeColor="#FFFFFF" android:strokeWidth="5" android:strokeLineCap="round" android:pathData="M30,30L78,78" />
</vector>
````

### `focus-app/README.md`

````markdown
# Unreel — block Reels & Shorts, keep the rest

An Android app in the spirit of Socialite: it stops **Instagram Reels**, **YouTube Shorts** and
**Facebook Reels** while keeping Instagram chats, stories and friends' posts, and it shows how much time
you spend in those apps.

## What it does
- **Blocks Reels / Shorts.** Opening a Reel or Short gets you sent straight back. Opening the Reels tab sends you to the Home feed.
- **Keeps the good parts.** Instagram DMs, stories and your feed work as usual. Reels a friend sends you in chat can still play (switch).
- **Hide the Instagram feed.** The Home feed below the stories row is covered, so you can't scroll posts; stories and chats keep working (switch, on by default).
- **Optional:** block Instagram's Explore tab (also blocks search).
- **Screen time.** Today's time per app, a 7-day chart, Reels blocked per day and an estimate of time saved.
- **Daily limits.** Set a limit in minutes per app. When it's reached, Unreel sends you to the home screen for the rest of the day.
- **Pause** for 10 minutes when you really need it. It turns back on by itself.
- **Capture.** If a Reel gets through (apps change their screens), capture that screen and share it so the detection can be updated.

## Install
1. On your phone, open the repository's **Releases** page and download the latest `Unreel.apk`
   (built automatically by `.github/workflows/build-unreel-app.yml`).
2. Open it and allow installing from this source.
3. Open Unreel and follow the two setup steps:
   - **Turn on the blocker:** Settings › Accessibility › Unreel › On.
     On Android 13+ the switch is greyed out for apps installed from a file: open
     *App info › ⋮ (top right) › Allow restricted settings*, then try again.
   - **Allow usage access:** Settings › Usage access › Unreel › On.
4. Some phones (Xiaomi, Samsung, Huawei…) kill background services: set Unreel's battery usage to *Unrestricted*.

## How it works
- `ReelBlockerService` is an Accessibility Service that only reads and acts on the three apps. Other apps' events
  are used only to notice you switched away (so the feed cover disappears). It looks for the apps' Reels/Shorts screens (`Detectors.kt`) and presses Back,
  or taps the Home tab when you're on the Reels tab. `FeedCover.kt` draws the panel over Instagram's feed.
- Screen time comes from Android's usage history (`UsageRepo.kt`), not from the service.
- Nothing is sent anywhere. Settings and counters stay in the app's private storage.

## Build locally
Needs JDK 17 and the Android SDK: `./gradlew assembleRelease`, APK at `app/build/outputs/apk/release/`.
Every build is signed with the committed `app/unreel.keystore`, so a new build installs over the old one.

iPhone isn't supported: iOS doesn't let apps look inside or control other apps.
````
