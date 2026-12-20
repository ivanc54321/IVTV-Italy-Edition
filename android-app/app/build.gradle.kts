plugins {
  alias(libs.plugins.android.application)
}

android {
  namespace = "com.ivtv.player"
  compileSdk = 35

  defaultConfig {
    val buildNumFile = rootProject.file("../installer/build_number.txt")
    val buildNum = if (buildNumFile.exists()) buildNumFile.readText().trim().toIntOrNull() ?: 160 else 160
    applicationId = "com.ivtv.player"
    minSdk = 21
    targetSdk = 33
    versionCode = buildNum
    versionName = "2.0.$buildNum"
  }

  flavorDimensions += "device"
  productFlavors {
    create("mobile") {
      dimension = "device"
      applicationId = "com.ivtv.player"
    }
    create("tv") {
      dimension = "device"
      applicationId = "com.ivtv.player.tv"
    }
  }

  signingConfigs {
    getByName("debug") {
      enableV1Signing = true
      enableV2Signing = true
    }
    create("release") {
      storeFile = file("../ivtv-release.jks")
      storePassword = "ivtv2026release"
      keyAlias = "ivtv"
      keyPassword = "ivtv2026release"
      enableV1Signing = true
      enableV2Signing = true
    }
  }

  buildTypes {
    debug {
      signingConfig = signingConfigs.getByName("debug")
    }
    release {
      isDebuggable = false
      isMinifyEnabled = false
      signingConfig = signingConfigs.getByName("release")
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  buildFeatures {
    compose = false
    aidl = false
    buildConfig = false
    shaders = false
  }

  packaging {
    resources {
      excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
  }
}

kotlin {
  jvmToolchain(17)
}

dependencies {
  // Zero heavy UI dependencies — pure Android Activity + WebView + embedded HTTP/HLS server
}
