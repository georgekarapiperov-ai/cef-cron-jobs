plugins { id("com.android.application") }

// BUILD counts up with every release. NATIVE only changes when the Android part itself changes: phones load new game
// files by themselves as long as NATIVE stays the same, and are asked to install the new app when it does not.
val build = (System.getenv("BUILD_NUMBER") ?: "1").toInt()
val nativeVersion = 1

android {
    namespace = "app.traitorsnight"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.traitorsnight"
        minSdk = 26
        targetSdk = 35
        versionCode = build
        versionName = "2.$build"
        buildConfigField("int", "BUILD", "$build")
        buildConfigField("int", "NATIVE", "$nativeVersion")
    }
    buildFeatures { buildConfig = true }

    // the release key never sits in this repository, see README.md
    val key = System.getenv("RELEASE_KEY_FILE")
    signingConfigs {
        if (key != null) create("release") {
            storeFile = file(key)
            storeType = "PKCS12"
            storePassword = System.getenv("RELEASE_KEY_PASS")
            keyAlias = "traitors"
            keyPassword = System.getenv("RELEASE_KEY_PASS")
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            if (key != null) signingConfig = signingConfigs.getByName("release")
        }
    }
    androidResources { noCompress += listOf("tflite") }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    lint { abortOnError = true; checkReleaseBuilds = true; disable += listOf("SetJavaScriptEnabled", "OldTargetApi", "BatteryLife", "IconLocation", "IconDensities", "IconMissingDensityFolder", "MonochromeLauncherIcon", "UnusedResources") }
}
