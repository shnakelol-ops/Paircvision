#!/usr/bin/env bash
# Creates the project-owned PáircVision A1A test signing key, once, and stores it only in
# GitHub: secrets A1A_KEYSTORE_BASE64 and A1A_KEYSTORE_PASSWORD in the a1a-test-signing
# environment, which only android/** branches may use. Meant to be run from a GitHub
# Codespace (works in a phone browser). The key and password are never printed; only the
# public certificate fingerprint is shown. Requires admin rights on the repository.
#
#   bash android/a1a/scripts/setup-test-signing.sh [--backup] [--replace] [--dry-run]
#
#   --backup   also keep a copy in ~/a1a-signing-backup to download into a password manager
#   --replace  overwrite an existing key (installed apps must be uninstalled once afterwards)
#   --dry-run  create and fingerprint a key locally without touching GitHub
set -euo pipefail

REPO="${REPO:-shnakelol-ops/Paircvision}"
ENV_NAME=a1a-test-signing
ALIAS=paircvision-a1a
BACKUP=0 REPLACE=0 DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --backup) BACKUP=1 ;;
    --replace) REPLACE=1 ;;
    --dry-run) DRY_RUN=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

for tool in keytool openssl base64; do
  command -v "$tool" >/dev/null || { echo "Missing $tool. Install Java 17 (keytool) and try again." >&2; exit 1; }
done

if [ "$DRY_RUN" = 0 ]; then
  command -v gh >/dev/null || { echo "Missing the GitHub CLI (gh)." >&2; exit 1; }
  # The Codespaces token cannot manage secrets; use the owner's own GitHub sign-in instead.
  unset GITHUB_TOKEN GH_TOKEN
  if ! gh auth status --hostname github.com >/dev/null 2>&1; then
    echo "Sign in to GitHub: open the link shown below and enter the one-time code."
    gh auth login --hostname github.com --git-protocol https --web
  fi
  if [ "$(gh api "repos/$REPO" --jq .permissions.admin)" != "true" ]; then
    echo "This GitHub account is not an admin of $REPO." >&2; exit 1
  fi
  if gh secret list --env "$ENV_NAME" --repo "$REPO" 2>/dev/null | grep -q '^A1A_KEYSTORE_BASE64'; then
    if [ "$REPLACE" = 0 ]; then
      echo "A project test key already exists in $ENV_NAME. Nothing changed."
      echo "Its fingerprint is in the summary of any android/** run of the Android A1A APK workflow."
      exit 0
    fi
  fi
fi

umask 077
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
openssl rand -base64 48 | tr -d '/+=\n' | head -c 40 > "$work/pw"
keytool -genkeypair -storetype PKCS12 -keystore "$work/a1a-test.p12" -alias "$ALIAS" \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=PaircVision A1A Test, O=PaircVision" \
  -storepass:file "$work/pw" -keypass:file "$work/pw" 2>/dev/null
fingerprint="$(keytool -list -v -keystore "$work/a1a-test.p12" -alias "$ALIAS" \
  -storepass:file "$work/pw" | awk '/SHA256:/ {print $2; exit}')"

if [ "$DRY_RUN" = 0 ]; then
  gh api --method PUT "repos/$REPO/environments/$ENV_NAME" --silent --input - <<'JSON'
{"deployment_branch_policy": {"protected_branches": false, "custom_branch_policies": true}}
JSON
  # Branch patterns use fnmatch with FNM_PATHNAME: android/* covers android/x, android/**/* covers
  # deeper names such as android/a1a/fix, matching the workflow's android/** trigger.
  existing="$(gh api "repos/$REPO/environments/$ENV_NAME/deployment-branch-policies" \
    --jq '.branch_policies[].name')"
  for pattern in 'android/*' 'android/**/*'; do
    if ! grep -qxF "$pattern" <<<"$existing"; then
      gh api --method POST "repos/$REPO/environments/$ENV_NAME/deployment-branch-policies" \
        --silent -f name="$pattern" -f type=branch
    fi
  done
  base64 -w0 "$work/a1a-test.p12" | gh secret set A1A_KEYSTORE_BASE64 --env "$ENV_NAME" --repo "$REPO"
  gh secret set A1A_KEYSTORE_PASSWORD --env "$ENV_NAME" --repo "$REPO" < "$work/pw"
  echo "Stored the project test key in the $ENV_NAME environment (android/** branches only)."
fi

if [ "$BACKUP" = 1 ]; then
  mkdir -p "$HOME/a1a-signing-backup"
  cp "$work/a1a-test.p12" "$HOME/a1a-signing-backup/a1a-test.p12"
  cp "$work/pw" "$HOME/a1a-signing-backup/a1a-test-password.txt"
  echo "Backup copy: ~/a1a-signing-backup. Download both files to your password manager, then delete the folder."
fi

echo
echo "Certificate SHA-256 fingerprint (public, safe to share):"
echo "$fingerprint"
