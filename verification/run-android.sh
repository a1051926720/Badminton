#!/usr/bin/env bash
set -euo pipefail
mkdir -p verification/output/device verification/output/fonts
# Tests launch the activity directly; the emulator launcher can ANR when display sizes change.
adb shell am force-stop com.google.android.apps.nexuslauncher
adb shell pm disable-user --user 0 com.google.android.apps.nexuslauncher || true
adb install -r app/build/outputs/apk/release/app-release.apk
adb install -r -t app/build/outputs/apk/androidTest/release/app-release-androidTest.apk
adb shell settings put system font_scale 1.0
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
for profile in phone narrow tablet; do
  case "$profile" in
    phone) adb shell wm size 780x1680; adb shell wm density 320 ;;
    narrow) adb shell wm size 640x1440; adb shell wm density 320 ;;
    tablet) adb shell wm size 1200x1920; adb shell wm density 240 ;;
  esac
  adb shell pm clear com.sijihuoyu.app
  adb shell am instrument -w -e profile "$profile" -e class com.sijihuoyu.app.HtmlParityTest com.sijihuoyu.app.test/androidx.test.runner.AndroidJUnitRunner | tee "verification/output/instrumentation-$profile.txt"
  adb pull "/sdcard/Android/data/com.sijihuoyu.app/files/verification/$profile" verification/output/device/
  if ! grep -q 'OK (1 test)' "verification/output/instrumentation-$profile.txt"; then
    adb logcat -d -s AndroidRuntime:E > verification/output/android-errors.txt
    exit 1
  fi
done
for font in Roboto-Regular.ttf Roboto-Medium.ttf Roboto-Bold.ttf NotoSansCJK-Regular.ttc; do
  adb pull "/system/fonts/$font" verification/output/fonts/ || true
done
node verification/compare-html.mjs
