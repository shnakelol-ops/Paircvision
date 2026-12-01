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

## CI test APK (GitHub Actions)

The `Android A1A APK` workflow (`.github/workflows/android-a1a-apk.yml`) builds,
signs and uploads `paircvision-a1a.apk` for every push to an `android/**` branch
and every pull request into one that touches `android/a1a/`. It does not run for
`main`, deploys nothing and publishes no release.

Download on an Android phone: sign in to GitHub in the phone's browser, open the
run under **Actions → Android A1A APK**, and tap `paircvision-a1a.apk` under
**Artifacts**. The artifact is uploaded unzipped, so the download is the APK
itself. Allow the browser to install unknown apps when Android asks. Artifacts
expire after 30 days. The run summary lists the APK and certificate SHA-256.

If a download arrives as a `.zip` (older artifacts, or `gh run download`), open
**My Files** (Samsung) or **Files by Google**, tap the ZIP in Downloads, choose
**Extract**, then tap the extracted `.apk`.

## Consistent test signing certificate

Android installs an update over an existing app only when both are signed with
the same certificate. Without signing secrets the workflow uses a throwaway key
per run, so each CI APK must be installed after uninstalling the previous one.

To keep one test certificate across builds:

1. On a trusted computer, create a dedicated test keystore. Never reuse it for
   Google Play.

   ```sh
   keytool -genkeypair -storetype PKCS12 -keystore a1a-test.p12 \
     -alias paircvision-a1a -keyalg RSA -keysize 2048 -validity 10000 \
     -dname "CN=PaircVision A1A Test, O=PaircVision"
   base64 -w0 a1a-test.p12 > a1a-test.p12.b64   # macOS: base64 -i a1a-test.p12
   ```

2. In GitHub, open **Settings → Secrets and variables → Actions** and add the
   repository secrets `A1A_KEYSTORE_BASE64` (contents of `a1a-test.p12.b64`) and
   `A1A_KEYSTORE_PASSWORD`. The key alias must be `paircvision-a1a`.
3. Delete `a1a-test.p12.b64`, and keep `a1a-test.p12` and its password in a
   password manager as the only backup. `.gitignore` already excludes keystores.
4. Uninstall any APK signed with another key once, then install the next CI
   build. Later builds update in place when `versionCode` increases.

GitHub masks secret values in logs and does not pass them to pull requests from
forks. Anyone who can push to an `android/**` branch can change the workflow and
read the test key, so use this key for testing only.
