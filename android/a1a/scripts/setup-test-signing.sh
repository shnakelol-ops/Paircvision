#!/usr/bin/env bash
# Creates (or restores) the project-owned PáircVision A1A test signing key and stores it only
# in the a1a-test-signing GitHub environment as A1A_KEYSTORE_BASE64 and A1A_KEYSTORE_PASSWORD.
# The environment admits only android/* branches, requires the running admin's approval for
# every job that uses it, and does not let administrators bypass that approval.
# Meant to be run by the repository owner in a GitHub Codespace (works in a phone browser).
# The key and password are never printed; only the public certificate fingerprint is shown.
#
#   bash android/a1a/scripts/setup-test-signing.sh                create a key (keeps a backup)
#   bash android/a1a/scripts/setup-test-signing.sh --restore DIR  upload a key from a backup
#   options: --replace  allow overwriting a key that is already stored in GitHub
#            --dry-run  do everything locally and never contact GitHub
set -euo pipefail

readonly REPO=shnakelol-ops/Paircvision
readonly ENV_NAME=a1a-test-signing
readonly ALIAS=paircvision-a1a
readonly BACKUP_DIR="$HOME/a1a-signing-backup"
REPLACE=0 DRY_RUN=0 RESTORE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --replace) REPLACE=1 ;;
    --dry-run) DRY_RUN=1 ;;
    --restore) RESTORE="${2:?--restore needs the backup folder}"; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

die() { echo "STOPPED: $*" >&2; exit 1; }

for tool in keytool openssl base64 cmp jq; do
  command -v "$tool" >/dev/null || die "missing $tool (keytool needs Java 17)."
done

fingerprint_of() { # keystore passwordfile
  keytool -list -v -keystore "$1" -alias "$ALIAS" -storepass:file "$2" 2>/dev/null \
    | awk '/SHA256:/ {print $2; exit}' || true
}

# Prints the names of the secrets in the environment, or nothing if the environment does not
# exist yet. Any other failure stops the script (fail closed).
existing_secrets() {
  local out
  if ! out="$(gh api "repos/$REPO/environments/$ENV_NAME" 2>&1 >/dev/null)"; then
    grep -q 'HTTP 404' <<<"$out" && return 0
    die "could not read the $ENV_NAME environment: $out"
  fi
  gh api "repos/$REPO/environments/$ENV_NAME/secrets" --jq '.secrets[].name' \
    || die "could not list the secrets of $ENV_NAME."
}

if [ "$DRY_RUN" = 0 ]; then
  command -v gh >/dev/null || die "missing the GitHub CLI (gh)."
  # The Codespace token cannot manage secrets; use the owner's own sign-in, revoked at the end.
  unset GITHUB_TOKEN GH_TOKEN
  if ! gh auth status --hostname github.com >/dev/null 2>&1; then
    echo "Sign in to GitHub: open the link shown below and enter the one-time code."
    gh auth login --hostname github.com --git-protocol https --web
  fi
  repo_json="$(gh api "repos/$REPO")" || die "could not read $REPO."
  [ "$(jq -r .permissions.admin <<<"$repo_json")" = true ] || die "this account is not an admin of $REPO."
  # Required reviewers and disabling admin bypass are available on every plan for public
  # repositories; a private repository on a Free/Pro/Team plan cannot enforce them.
  [ "$(jq -r .visibility <<<"$repo_json")" = public ] \
    || die "$REPO is not public, so GitHub may not enforce owner approval. Nothing changed."
  repo_secrets="$(gh api "repos/$REPO/actions/secrets" --jq '.secrets[].name')" \
    || die "could not list repository secrets."
  ! grep -q '^A1A_KEYSTORE_' <<<"$repo_secrets" \
    || die "repository-wide A1A_KEYSTORE_* secrets exist and would bypass the environment. Delete them first."
  current="$(existing_secrets)"
  stored_count="$(grep -cE '^A1A_KEYSTORE_(BASE64|PASSWORD)$' <<<"$current" || true)"
  if [ "$stored_count" = 2 ] && [ "$REPLACE" = 0 ]; then
    echo "A project test key is already stored in $ENV_NAME. Nothing changed."
    echo "To overwrite it (installed apps must then be uninstalled once), add --replace."
    exit 0
  fi
  if [ "$stored_count" = 1 ] && [ "$REPLACE" = 0 ]; then
    echo "Only one of A1A_KEYSTORE_BASE64 / A1A_KEYSTORE_PASSWORD is stored in $ENV_NAME, so"
    echo "builds sign with throwaway keys. Nothing changed. To overwrite it, add --replace"
    echo "(with --restore <folder> to put the saved key back)."
    exit 1
  fi
fi

umask 077
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

if [ -n "$RESTORE" ]; then
  [ -f "$RESTORE/a1a-test.p12" ] && [ -f "$RESTORE/a1a-test-password.txt" ] \
    || die "$RESTORE must contain a1a-test.p12 and a1a-test-password.txt."
  cp "$RESTORE/a1a-test.p12" "$work/a1a-test.p12"
  tr -d '\r\n' < "$RESTORE/a1a-test-password.txt" > "$work/pw"
  fingerprint="$(fingerprint_of "$work/a1a-test.p12" "$work/pw")"
  [ -n "$fingerprint" ] || die "the backup keystore does not open with its password or has no $ALIAS key."
else
  [ ! -e "$BACKUP_DIR" ] || die "$BACKUP_DIR already exists. Move or delete it first."
  openssl rand -base64 48 | tr -d '/+=\n' | head -c 40 > "$work/pw"
  keytool -genkeypair -storetype PKCS12 -keystore "$work/a1a-test.p12" -alias "$ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=PaircVision A1A Test, O=PaircVision" \
    -storepass:file "$work/pw" -keypass:file "$work/pw" >/dev/null 2>&1 \
    || die "keytool could not create the key."
  fingerprint="$(fingerprint_of "$work/a1a-test.p12" "$work/pw")"
  # The backup is written and checked before anything is sent to GitHub.
  mkdir -m 700 "$BACKUP_DIR"
  cp "$work/a1a-test.p12" "$BACKUP_DIR/a1a-test.p12"
  cp "$work/pw" "$BACKUP_DIR/a1a-test-password.txt"
  cmp -s "$work/a1a-test.p12" "$BACKUP_DIR/a1a-test.p12" && cmp -s "$work/pw" "$BACKUP_DIR/a1a-test-password.txt" \
    && [ "$(fingerprint_of "$BACKUP_DIR/a1a-test.p12" "$BACKUP_DIR/a1a-test-password.txt")" = "$fingerprint" ] \
    || die "the backup in $BACKUP_DIR could not be verified. Nothing was sent to GitHub."
  echo "Backup verified: $BACKUP_DIR (a1a-test.p12, a1a-test-password.txt)."
fi
[ -n "$fingerprint" ] || die "could not read the certificate fingerprint."

if [ "$DRY_RUN" = 0 ]; then
  owner_id="$(gh api user --jq .id)" || die "could not read your GitHub user id."
  gh api --method PUT "repos/$REPO/environments/$ENV_NAME" --silent --input - <<JSON \
    || die "could not configure the $ENV_NAME environment."
{"reviewers": [{"type": "User", "id": $owner_id}], "prevent_self_review": false,
 "can_admins_bypass": false,
 "deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
JSON
  # Patterns use fnmatch: android/* covers android/x, android/**/* covers android/a/b.
  policies="$(gh api "repos/$REPO/environments/$ENV_NAME/deployment-branch-policies" \
    --jq '.branch_policies[].name')" || die "could not read the branch rules of $ENV_NAME."
  for pattern in 'android/*' 'android/**/*'; do
    grep -qxF "$pattern" <<<"$policies" || gh api --method POST \
      "repos/$REPO/environments/$ENV_NAME/deployment-branch-policies" \
      --silent -f name="$pattern" -f type=branch || die "could not add branch rule $pattern."
  done
  env_json="$(gh api "repos/$REPO/environments/$ENV_NAME")" || die "could not re-read $ENV_NAME."
  jq -e --argjson id "$owner_id" '
      .can_admins_bypass == false
      and .deployment_branch_policy.custom_branch_policies == true
      and any(.protection_rules[]; .type == "required_reviewers"
              and any(.reviewers[]; .reviewer.id == $id))' <<<"$env_json" >/dev/null \
    || die "$ENV_NAME does not show owner approval with admin bypass off. No key was stored."
  base64 -w0 "$work/a1a-test.p12" | gh secret set A1A_KEYSTORE_BASE64 --env "$ENV_NAME" --repo "$REPO" \
    || die "could not store A1A_KEYSTORE_BASE64."
  gh secret set A1A_KEYSTORE_PASSWORD --env "$ENV_NAME" --repo "$REPO" < "$work/pw" \
    || die "could not store A1A_KEYSTORE_PASSWORD."
  stored="$(existing_secrets)"
  [ "$(grep -cE '^A1A_KEYSTORE_(BASE64|PASSWORD)$' <<<"$stored")" = 2 ] \
    || die "the two secrets are not listed in $ENV_NAME after upload."
  echo "Stored the project test key in $ENV_NAME (android/* branches, your approval required)."
  gh auth logout --hostname github.com >/dev/null 2>&1 || true
fi

echo
echo "Certificate SHA-256 fingerprint (public, safe to share):"
echo "$fingerprint"
