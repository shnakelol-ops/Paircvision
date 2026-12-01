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

- Only runs of `android/a1a-twa-feasibility` (started by merging a pull request
  that changes `android/a1a/`) sign with the **project test key**. They wait for your approval first. If
  either key secret is missing or unreadable, the run **fails** with
  "Project signing key missing" or "Project signing key unreadable". It never
  signs with a temporary key instead.
- Pull requests and other `android/**` branches sign with a **throwaway key**
  made inside the run. Such an APK installs on a clean phone, but it cannot
  update an app signed with the project key.

Download on an Android phone: sign in to GitHub in the phone's browser, open the
run under **Actions → Android A1A APK**, and tap `paircvision-a1a.apk` under
**Artifacts**. GitHub usually delivers the download as a `.zip` even though the
APK is uploaded unzipped. To install it: open **My Files** (Samsung) or **Files
by Google** → **Downloads**, tap the `.zip`, choose **Extract**, then tap the
extracted `paircvision-a1a.apk`. Allow the browser or file app to install
unknown apps when Android asks. Artifacts expire after 30 days. The run summary
lists the commit, the APK SHA-256, the certificate SHA-256 and the Digital Asset
Links fingerprint.

## Project test signing key

Android installs an update over an existing app only when both are signed with
the same certificate, and Digital Asset Links name that certificate. The project
test key lives only in GitHub, as the secrets `A1A_KEYSTORE_BASE64` and
`A1A_KEYSTORE_PASSWORD` of the `a1a-test-signing` environment, plus your own
offline backup. GitHub enforces these rules before any job can read it:

- **One branch.** Only `android/a1a-twa-feasibility` may use the environment.
- **Reviewed code only.** The `protect-android` ruleset makes every `android/**`
  branch accept changes only through a pull request that you approved. It also
  blocks direct pushes, force pushes and deletion, and nobody can bypass it.
- **Your approval for every signing job.** Administrators cannot skip it. This
  works on every plan because the repository is public.
- **No other copies in GitHub.** The setup script refuses to run if
  repository-wide `A1A_KEYSTORE_*` secrets exist.

The build runs in a job without secrets. Signing runs in a separate job that
never checks out or runs repository code, and that job always deletes the key
from the runner, even after a failure. Never use this key for Google Play, and
never commit it.

`android/a1a/tests/run-signing-tests.sh` tests all of this with disposable keys
and a fake GitHub CLI. It runs in every workflow run, and signing waits for it.

### Owner setup (once, Samsung phone, about 15 minutes)

Do these in order, signed in to GitHub in the phone's browser (Chrome or
Samsung Internet). Use the browser's **Desktop site** option if a GitHub
settings page looks cut off.

**1. Protect the Android branches.** You do this once, before any key exists.

1. Open `https://github.com/shnakelol-ops/Paircvision/settings/rules` and tap
   **New ruleset → New branch ruleset**.
2. Set **Ruleset name** to `protect-android` and **Enforcement status** to **Active**.
   Leave **Bypass list** empty.
3. Under **Target branches**, choose **Add target → Include by pattern** and
   enter `android/**`.
4. Tick **Restrict deletions**, **Require a pull request before merging** (set
   **Required approvals** to `1`, tick **Dismiss stale pull request approvals
   when new commits are pushed** and **Require approval of the most recent
   reviewable push**) and **Block force pushes**. Leave everything else as it is.
5. Tap **Create**.

The same rules are in `android/a1a/rulesets/android-branches.json`. On a
computer you can use **New ruleset → Import a ruleset** with that file instead.
From now on, every change to an `android/**` branch needs your approval on its
pull request. A pull request you opened yourself cannot be approved by you, so
let an assistant open it.

**2. Create the key in a Codespace.**

1. Open
   `https://codespaces.new/shnakelol-ops/Paircvision?ref=android/a1a-twa-feasibility`.
   Keep the defaults (**Branch** `android/a1a-twa-feasibility`, no dev container
   configuration, smallest machine) and tap **Create codespace**. Wait for the
   editor to load.
2. Open the terminal: **☰ menu → Terminal → New Terminal**.
3. Check that you are about to run reviewed code. Paste this and press Enter:

   ```sh
   git status -sb | head -1; git log -1 --first-parent --format='%h %s' -- android/a1a/scripts/setup-test-signing.sh; ls -d .devcontainer 2>/dev/null || echo "no dev container"
   ```

   You should see three lines:
   - `## android/a1a-twa-feasibility...origin/android/a1a-twa-feasibility`;
   - a commit whose message names **#416**, or a later pull request you approved
     that changed the script;
   - `no dev container`.

   If any line differs, stop and delete the Codespace.
4. Run `bash android/a1a/scripts/setup-test-signing.sh` and press Enter.
5. When asked to sign in, copy the one-time code, open the link shown (it must
   be `https://github.com/login/device`), paste the code and tap **Authorize**.
   Return to the Codespace tab.
6. The script checks the ruleset, creates the key, writes a backup to
   `~/a1a-signing-backup` and checks it. It then sets the environment
   (`android/a1a-twa-feasibility` only, your approval, no admin bypass), stores
   the key and signs the CLI out. It prints only the public **certificate
   fingerprint**. Copy that line somewhere; the Digital Asset Links file needs it.

If the script prints `STOPPED:`, nothing unsafe happened. Read the message, fix
the cause, and run it again.

**3. Back up the key, then clean up.**

1. In the Explorer, open the home folder (**☰ → File → Open Folder → `~`**).
   Long-press each file in `a1a-signing-backup` and tap **Download**.
2. Store both files together in a password manager that holds file
   attachments, such as 1Password or Bitwarden. Add a second copy on an
   encrypted USB stick if you have one.
3. Delete both files from the phone: **My Files → Downloads**, long-press, then
   **Delete**. Then open **My Files → ⋮ → Recycle bin → Empty**.
4. Delete the Codespace at `https://github.com/codespaces` (**⋯ → Delete**).
5. Revoke **GitHub CLI** at `https://github.com/settings/applications`
   (**Authorized OAuth Apps**).

Running the script again changes nothing while a key is stored, unless
`--replace` is given. If the key in GitHub is ever deleted or only half stored,
start a new Codespace (steps 2.1–2.3). Drag the two backup files into a new
folder in the Explorer and run
`bash android/a1a/scripts/setup-test-signing.sh --restore <folder> --replace`.
Restoring keeps the same certificate, so installed apps keep updating. Clean up
as in step 3 afterwards.

### Approving a signing build (owner)

Each run of `android/a1a-twa-feasibility` pauses the **Sign A1A APK** job until
you approve it. GitHub emails you and shows **Review deployments** on the run
page. Before tapping **Approve and deploy**:

1. Check that the run's branch is `android/a1a-twa-feasibility` and that **Build
   unsigned A1A APK** and **Signing regression tests** both passed.
2. Note the commit shown under the run title (its first 7 characters).
3. Open `https://github.com/shnakelol-ops/Paircvision/commits/android/a1a-twa-feasibility`.
   The run's commit must be the newest entry, and it must be the merge of a pull
   request you approved. The ruleset enforces this, so anything else means
   **Reject**.

Rejecting a run, or not answering within 30 days, leaves the key untouched.

**Starting a signing build.** GitHub shows the **Run workflow** button only for
workflows on `main`, and this one is not there. A signing build therefore starts
when you merge an approved pull request that changes `android/a1a/` into
`android/a1a-twa-feasibility`, for example a version bump. Do not use **Re-run**
on a run that started before the key existed: GitHub may let a re-run skip
approval rules that the first attempt passed.
