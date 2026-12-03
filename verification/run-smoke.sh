#!/usr/bin/env bash
set -euo pipefail
mkdir -p verification/output/device verification/output/fonts
adb root
adb wait-for-device
# Block all application UIDs, including isolated WebView processes, before launching the app.
adb shell iptables -I OUTPUT -m owner --uid-owner 10000-1999999999 -j REJECT
adb shell ip6tables -I OUTPUT -m owner --uid-owner 10000-1999999999 -j REJECT
adb shell iptables -S OUTPUT > verification/output/ipv4-network-block.txt
adb shell ip6tables -S OUTPUT > verification/output/ipv6-network-block.txt
adb shell am force-stop com.google.android.apps.nexuslauncher
adb shell pm disable-user --user 0 com.google.android.apps.nexuslauncher || true
adb install -r verification/install/app-release.apk
adb install -r -t verification/install/app-release-androidTest.apk
adb shell settings put system font_scale 1.0
adb shell setprop persist.sys.timezone Asia/Shanghai
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
adb shell wm size 780x1680
adb shell wm density 320
adb shell am instrument -w -e profile smoke -e smokeOnly true -e class com.sijihuoyu.app.HtmlParityTest com.sijihuoyu.app.test/androidx.test.runner.AndroidJUnitRunner | tee verification/output/instrumentation-smoke.txt
adb pull /sdcard/Android/data/com.sijihuoyu.app/files/verification/smoke verification/output/device/
if ! grep -q 'OK (1 test)' verification/output/instrumentation-smoke.txt; then
  adb logcat -d -s AndroidRuntime:E > verification/output/android-errors.txt
  exit 1
fi
for font in Roboto-Regular.ttf Roboto-Medium.ttf Roboto-Bold.ttf NotoSansCJK-Regular.ttc; do
  adb pull "/system/fonts/$font" verification/output/fonts/ || true
done
node verification/compare-html.mjs --smoke
