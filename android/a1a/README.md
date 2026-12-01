# PáircVision Android A1A

Bubblewrap 1.28.1 generated this launcher for `com.paircvision.a1a`. It opens
`https://www.paircvision.com/board` and uses the existing PáircVision launcher
artwork and colours. It targets Android API 36 and supports API 24 and later.

The origin has no Digital Asset Links for this package, so expect a browser
Custom Tab. The installed launcher opens the site from its home screen icon.
Website navigation, storage and offline availability follow the existing site
and the selected browser.

## Build and sign

Use JDK 17 or 21, the Android SDK Platform 36 and Build Tools 36.0.0.
Set `ANDROID_HOME` to the SDK directory and run these commands from this
directory with a dedicated test keystore. Keep the keystore and its password
outside Git. Use that same key and increment the version code for an in-place
update.

```sh
./gradlew assembleRelease
"$ANDROID_HOME/build-tools/36.0.0/zipalign" -P 16 -f 4 \
  app/build/outputs/apk/release/app-release-unsigned.apk a1a-aligned.apk
"$ANDROID_HOME/build-tools/36.0.0/apksigner" sign \
  --ks /path/to/a1a-test.p12 --ks-key-alias paircvision-a1a \
  --out paircvision-a1a.apk a1a-aligned.apk
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --verbose --print-certs \
  paircvision-a1a.apk
```
