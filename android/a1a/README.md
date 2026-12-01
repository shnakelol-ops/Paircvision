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
**Artifacts**. GitHub usually delivers the download as a `.zip` even though the
APK is uploaded unzipped. To install it: open **My Files** (Samsung) or **Files
by Google** → **Downloads**, tap the `.zip`, choose **Extract**, then tap the
extracted `paircvision-a1a.apk`. Allow the browser or file app to install
unknown apps when Android asks. Artifacts expire after 30 days. The run summary
lists the APK SHA-256, the certificate SHA-256 and the Digital Asset Links
fingerprint.

## Project test signing key

Android installs an update over an existing app only when both are signed with
the same certificate, and Digital Asset Links name that certificate. The project
test key lives only in GitHub, as the secrets `A1A_KEYSTORE_BASE64` and
`A1A_KEYSTORE_PASSWORD` of the `a1a-test-signing` environment. GitHub enforces
three rules on that environment before any job can read the key:

- only `android/*` branches (and deeper `android/...` names) may use it;
- the owner must approve each job that uses it, and administrators cannot skip
  that approval (available on every plan because the repository is public);
- the secrets exist nowhere else; the setup script refuses to run if
  repository-wide `A1A_KEYSTORE_*` secrets exist.

Pull-request builds never match those branch rules (their ref is
`refs/pull/N/merge`) and builds from forks never receive secrets, so they sign
with a throwaway key. The workflow builds the APK in a job without secrets and
signs it in a separate job that runs no repository code. Never use this key for
Google Play, and never commit it.

### Create the key (owner, once, from a phone)

1. In the phone's browser, signed in to GitHub, open
   `https://codespaces.new/shnakelol-ops/Paircvision?ref=android/a1a-twa-feasibility`
   and tap **Create codespace**. Wait for the editor to load.
2. Open the terminal: **☰ menu → Terminal → New Terminal**.
3. Type `bash android/a1a/scripts/setup-test-signing.sh` and press Enter.
4. When asked to sign in, copy the one-time code, open the link shown, paste
   the code and tap **Authorize**. Return to the Codespace tab.
5. The script creates the key, writes a backup to `~/a1a-signing-backup` and
   checks it, configures the environment (owner approval, no admin bypass,
   `android/*` branches), then stores the key and signs the CLI out. It prints
   only the public certificate fingerprint.
6. Save the backup: in the Explorer, open the home folder (**☰ → File → Open
   Folder → `~`**), long-press each file in `a1a-signing-backup`, tap
   **Download**, and attach both files to one item in a password manager.
7. Delete the Codespace at `https://github.com/codespaces` (**⋯ → Delete**) and
   revoke **GitHub CLI** at `https://github.com/settings/applications`.

Running the script again changes nothing while a key is stored, unless
`--replace` is given. If the key in GitHub is ever deleted, upload the saved
backup into a new Codespace (drag the two files into the Explorer) and run
`bash android/a1a/scripts/setup-test-signing.sh --restore <folder>`; add
`--replace` to overwrite a stored key. Restoring keeps the same certificate, so
installed apps keep updating.

### Approving a signing build (owner)

Each push to an `android/*` branch pauses the **Sign A1A APK** job until you
approve it; GitHub emails you and shows **Review deployments** on the run page.
Before tapping **Approve and deploy**:

1. On the run page, check that the branch name starts with `android/`, and note
   the commit shown under the run title (its first 7 characters).
2. Open the branch history:
   `https://github.com/shnakelol-ops/Paircvision/commits/<branch>`.
   The run's commit must be the newest entry, and every entry since the last
   build you approved must be a merge of a pull request you reviewed and
   approved. The APK is built from that whole commit, so an unreviewed commit
   to any file (app code, Gradle files or the workflow) means **Reject**.
3. Open the workflow file history:
   `https://github.com/shnakelol-ops/Paircvision/commits/<branch>/.github/workflows/android-a1a-apk.yml`.
   Its newest entry must also come from a pull request you approved.

Rejecting a run, or not answering within 30 days, leaves the key untouched.
