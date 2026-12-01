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
expire after 30 days. The run summary lists the APK SHA-256, the certificate
SHA-256 and the Digital Asset Links fingerprint.

If a download arrives as a `.zip` (older artifacts, or `gh run download`), open
**My Files** (Samsung) or **Files by Google**, tap the ZIP in Downloads, choose
**Extract**, then tap the extracted `.apk`.

## Project test signing key

Android installs an update over an existing app only when both are signed with
the same certificate, and Digital Asset Links name that certificate. The project
test key lives only in GitHub, as the secrets `A1A_KEYSTORE_BASE64` and
`A1A_KEYSTORE_PASSWORD` of the `a1a-test-signing` environment. That environment
admits only `android/**` branches, so pull requests and every other branch
(including other agents' work) sign with a throwaway key instead. Never use this
key for Google Play, and never commit it.

Create it once, from a phone, with a GitHub Codespace (needs repository admin):

1. In the phone's browser, signed in to GitHub, open
   `https://codespaces.new/shnakelol-ops/Paircvision?ref=android/a1a-twa-feasibility`
   and tap **Create codespace**. Wait for the editor to load.
2. Open the terminal: **☰ menu → Terminal → New Terminal**.
3. Type `bash android/a1a/scripts/setup-test-signing.sh` and press Enter.
4. When asked to sign in, copy the one-time code, open the link shown, paste
   the code and tap **Authorize**. Return to the Codespace tab.
5. The script stores the key and prints its certificate SHA-256 fingerprint,
   which is public. Copy it into `public/.well-known/assetlinks.json` and
   `twa-manifest.json` `fingerprints`.
6. Delete the Codespace at `https://github.com/codespaces` (**⋯ → Delete**).

The key and password are generated inside the Codespace, sent straight to GitHub
encrypted, and never shown. Running the script again does nothing unless
`--replace` is given. GitHub secrets cannot be read back, so if the key is ever
lost, run the script with `--replace`, add the new fingerprint to
`assetlinks.json` and uninstall the app once. To keep an offline copy instead,
add `--backup` and download `~/a1a-signing-backup` into a password manager before
deleting the Codespace.
