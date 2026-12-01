#!/usr/bin/env bash
# Regression tests for A1A signing: the sign job of .github/workflows/android-a1a-apk.yml and
# android/a1a/scripts/setup-test-signing.sh. Disposable keys only; GitHub is never contacted
# (setup-test-signing.sh talks to android/a1a/tests/fake-gh).
#
#   bash android/a1a/tests/run-signing-tests.sh
#
# Needs bash, ruby (YAML), python3, jq, openssl and keytool (Java 17).
#
# Each check's condition is single-quoted on purpose and evaluated later by check(), so
# variables expand when the check runs (SC2016) and are used only inside those strings (SC2034).
# shellcheck disable=SC2016,SC2034
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
WF="$ROOT/.github/workflows/android-a1a-apk.yml"
SETUP="$ROOT/android/a1a/scripts/setup-test-signing.sh"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"
cp "$ROOT/android/a1a/tests/fake-gh" "$T/bin/gh"
chmod +x "$T/bin/gh"

for tool in ruby python3 jq openssl keytool base64 cmp; do
  command -v "$tool" >/dev/null || { echo "missing $tool" >&2; exit 2; }
done

PASS=0 FAIL=0
check() { # description, shell condition
  if eval "$2"; then PASS=$((PASS + 1)); echo "  ok   $1"
  else FAIL=$((FAIL + 1)); echo "  FAIL $1"; fi
}

# Prints a value from the workflow: a step's run script, or a Ruby expression on the parsed YAML.
wf() { ruby -ryaml -e 'w = YAML.load_file(ARGV[0]); puts eval(ARGV[1])' "$WF" "$1"; }
step_run() { wf "w['jobs']['sign']['steps'].find { |s| s['name'] == '$1' }['run']"; }

# --------------------------------------------------------------------------------------------
echo "== workflow structure"
check "only permission is contents: read" '[ "$(wf "w[\"permissions\"].to_a.inspect")" = "[[\"contents\", \"read\"]]" ]'
check "build job: no environment, no secrets" '[ "$(wf "w[\"jobs\"][\"build\"].key?(\"environment\")")" = false ] && ! wf "w[\"jobs\"][\"build\"].to_s" | grep -q "secrets\."'
check "test job: no environment, no secrets" '[ "$(wf "w[\"jobs\"][\"test\"].key?(\"environment\")")" = false ] && ! wf "w[\"jobs\"][\"test\"].to_s" | grep -q "secrets\."'
check "build and test checkouts do not keep credentials" '[ "$(wf "%w[build test].map { |j| w[\"jobs\"][j][\"steps\"].find { |s| s[\"uses\"].to_s.start_with?(\"actions/checkout@\") }[\"with\"][\"persist-credentials\"] }.uniq.inspect")" = "[false]" ]'
check "sign job runs no repository code (no checkout)" '! wf "w[\"jobs\"][\"sign\"][\"steps\"].map { |s| s[\"uses\"].to_s }" | grep -q "actions/checkout"'
check "sign job needs build and test" '[ "$(wf "w[\"jobs\"][\"sign\"][\"needs\"].sort.inspect")" = "[\"build\", \"test\"]" ]'
ENV_EXPR="$(wf "w['jobs']['sign']['environment']")"
PROT_EXPR="$(wf "w['jobs']['sign']['steps'].find { |s| s['name'] == 'Prepare signing key' }['env']['PROTECTED']")"
check "environment is requested only for the dedicated branch, never for pull requests" '[ "$ENV_EXPR" = "\${{ github.event_name != '"'"'pull_request'"'"' && github.ref == '"'"'refs/heads/android/a1a-twa-feasibility'"'"' && '"'"'a1a-test-signing'"'"' || '"'"''"'"' }}" ]'
cond() { sed -e 's/^\${{ //' -e 's/ }}$//' -e "s/ \&\& 'a1a-test-signing' || ''\$//" <<<"$1"; }
check "PROTECTED uses exactly the environment condition" '[ -n "$(cond "$PROT_EXPR")" ] && [ "$(cond "$ENV_EXPR")" = "$(cond "$PROT_EXPR")" ]'
check "secrets are read only by the Prepare signing key step" '[ "$(wf "w[\"jobs\"][\"sign\"][\"steps\"].select { |s| s.to_s.include?(\"secrets.\") }.map { |s| s[\"name\"] }.inspect")" = "[\"Prepare signing key\"]" ]'
ORDER="$(wf "w['jobs']['sign']['steps'].map { |s| s['name'] || s['uses'].split('@')[0] }.join('|')")"
check "key removal runs after signing and before verify/upload" 'grep -q "Prepare signing key|Zipalign and sign|Remove signing key|Verify and summarise|actions/upload-artifact$" <<<"$ORDER"'
check "key removal runs even after a failure or cancellation" '[ "$(wf "w[\"jobs\"][\"sign\"][\"steps\"].find { |s| s[\"name\"] == \"Remove signing key\" }[\"if\"]")" = "\${{ always() }}" ]'

# --------------------------------------------------------------------------------------------
echo "== sign job: Prepare signing key / Remove signing key"
step_run "Prepare signing key" > "$T/prepare.sh"
step_run "Remove signing key" > "$T/remove.sh"
check "step scripts extracted" '[ -s "$T/prepare.sh" ] && [ -s "$T/remove.sh" ]'

# A disposable "project" key, as setup-test-signing.sh would store it.
mkdir -p "$T/key"
openssl rand -hex 20 > "$T/key/pw"
keytool -genkeypair -storetype PKCS12 -keystore "$T/key/k.p12" -alias paircvision-a1a \
  -keyalg RSA -keysize 2048 -validity 2 -dname "CN=A1A disposable test" \
  -storepass:file "$T/key/pw" -keypass:file "$T/key/pw" >/dev/null 2>&1
KB64="$(base64 -w0 "$T/key/k.p12")" KPW="$(cat "$T/key/pw")"
fp() { keytool -list -v -keystore "$1" -alias paircvision-a1a -storepass:file "$2" 2>/dev/null | awk '/SHA256:/{print $2; exit}'; }
KFP="$(fp "$T/key/k.p12" "$T/key/pw")"

prep() { # case protected b64 password
  local d="$T/run/$1"; mkdir -p "$d"; : > "$d/env"
  RUNNER_TEMP="$d" GITHUB_ENV="$d/env" PROTECTED="$2" KEYSTORE_B64="$3" KEYSTORE_PASSWORD="$4" \
    bash -e -o pipefail "$T/prepare.sh" > "$d/out" 2>&1
  echo $? > "$d/rc"
}
D() { echo "$T/run/$1"; }
rc() { cat "$(D "$1")/rc"; }
no_key() { [ ! -e "$(D "$1")/a1a.p12" ] || [ ! -s "$(D "$1")/a1a.p12" ]; }

prep both true "$KB64" "$KPW"
check "protected + both secrets: uses the project key" '[ "$(rc both)" = 0 ] && grep -q "SIGNING_MODE=project test key" "$(D both)/env" && [ "$(fp "$(D both)/a1a.p12" "$(D both)/a1a.pw")" = "$KFP" ]'
check "protected + both secrets: key files are private (600)" '[ "$(stat -c %a "$(D both)/a1a.p12")" = 600 ] && [ "$(stat -c %a "$(D both)/a1a.pw")" = 600 ]'
check "protected: secret values never printed" '! grep -qF "$KPW" "$(D both)/out" && ! grep -qF "${KB64:0:40}" "$(D both)/out"'

for c in "no_b64||$KPW" "no_password|$KB64|" "neither||"; do
  IFS='|' read -r name b64 pw <<<"$c"
  prep "$name" true "$b64" "$pw"
  check "protected + $name: fails explicitly, no temporary key" '[ "$(rc "$name")" != 0 ] && grep -q "::error title=Project signing key missing::" "$(D "$name")/out" && ! grep -q SIGNING_MODE "$(D "$name")/env" && no_key "$name"'
done
check "missing secrets are named in the error" 'grep -q "missing: A1A_KEYSTORE_BASE64\." "$(D no_b64)/out" && grep -q "missing: A1A_KEYSTORE_PASSWORD\." "$(D no_password)/out" && grep -q "missing: A1A_KEYSTORE_BASE64 A1A_KEYSTORE_PASSWORD\." "$(D neither)/out"'

prep corrupt true '!!not base64!!' "$KPW"
check "protected + corrupt keystore: fails, no temporary key" '[ "$(rc corrupt)" != 0 ] && grep -q "Project signing key unreadable" "$(D corrupt)/out" && ! grep -q SIGNING_MODE "$(D corrupt)/env"'
prep wrongpw true "$KB64" "not-the-password"
check "protected + wrong password: fails, no temporary key" '[ "$(rc wrongpw)" != 0 ] && grep -q "Project signing key unreadable" "$(D wrongpw)/out" && ! grep -q SIGNING_MODE "$(D wrongpw)/env"'

prep pr false "" ""
check "unprotected run: throwaway key" '[ "$(rc pr)" = 0 ] && grep -q "SIGNING_MODE=throwaway" "$(D pr)/env" && [ -n "$(fp "$(D pr)/a1a.p12" "$(D pr)/a1a.pw")" ]'
prep pr_with_secrets false "$KB64" "$KPW"
check "unprotected run never uses project secrets even if visible" '[ "$(rc pr_with_secrets)" = 0 ] && grep -q "SIGNING_MODE=throwaway" "$(D pr_with_secrets)/env" && [ "$(fp "$(D pr_with_secrets)/a1a.p12" "$(D pr_with_secrets)/a1a.pw")" != "$KFP" ]'

rm_step() { RUNNER_TEMP="$(D "$1")" bash -e -o pipefail "$T/remove.sh" > /dev/null 2>&1; }
check "Remove signing key deletes the key and password" 'rm_step both && [ ! -e "$(D both)/a1a.p12" ] && [ ! -e "$(D both)/a1a.pw" ]'
check "Remove signing key succeeds when nothing was created" 'rm_step neither'

# --------------------------------------------------------------------------------------------
echo "== setup-test-signing.sh (fake GitHub CLI)"
B=a1a-signing-backup
GOOD_RULES='[{"type":"deletion","ruleset_id":7},{"type":"non_fast_forward","ruleset_id":7},{"type":"pull_request","ruleset_id":7}]'
case_() { # name state-json
  C="$T/setup/$1"; mkdir -p "$C/home"; export FAKE_STATE="$C/state.json"
  jq --argjson r "$GOOD_RULES" '.rules //= $r' <<<"$2" > "$FAKE_STATE"
}
run() { HOME="$C/home" PATH="$T/bin:$PATH" GITHUB_TOKEN=x bash "$SETUP" "$@" > "$C/out" 2> "$C/err"; echo $? > "$C/rc"; }
src() { cat "$C/rc"; }
sj() { jq -r "$1" "$FAKE_STATE"; }
secrets_json() { jq -c ".env_secrets" "$FAKE_STATE"; }
nsec() { jq '.env_secrets // {} | length' "$FAKE_STATE"; }
stored() { jq -r '.env_secrets.A1A_KEYSTORE_BASE64' "$FAKE_STATE" | base64 -d > "$C/s.p12"; jq -j '.env_secrets.A1A_KEYSTORE_PASSWORD' "$FAKE_STATE" > "$C/s.pw"; }
untouched() { [ "$(nsec)" = 0 ] && ! grep -qE "method (PUT|POST|DELETE)" "$FAKE_STATE.log"; }

case_ create '{}'
run
check "create: succeeds" '[ "$(src)" = 0 ]'
stored
check "create: stored key and password equal the verified backup" 'cmp -s "$C/s.p12" "$C/home/$B/a1a-test.p12" && cmp -s "$C/s.pw" "$C/home/$B/a1a-test-password.txt"'
check "create: backup folder 700, files 600" '[ "$(stat -c %a "$C/home/$B")" = 700 ] && [ "$(stat -c %a "$C/home/$B/a1a-test.p12")" = 600 ] && [ "$(stat -c %a "$C/home/$B/a1a-test-password.txt")" = 600 ]'
FP1="$(fp "$C/s.p12" "$C/s.pw")"
check "create: prints the stored key's fingerprint" '[ -n "$FP1" ] && grep -qx "$FP1" "$C/out"'
check "create: owner approval required, admin bypass off" '[ "$(sj ".put_body.reviewers[0].id")" = 4242 ] && [ "$(sj .put_body.can_admins_bypass)" = false ]'
check "create: environment admits only android/a1a-twa-feasibility" '[ "$(sj "[.policies[].name]|join(\",\")")" = android/a1a-twa-feasibility ]'
check "create: GitHub CLI signed out" '[ "$(sj .logged_out)" = true ]'
PW1="$(cat "$C/s.pw")"
check "create: key and password never printed or passed as arguments" '! grep -qF "$PW1" "$C/out" "$C/err" "$FAKE_STATE.log" && ! grep -qF "$(base64 -w0 "$C/s.p12" | head -c 40)" "$C/out" "$C/err" "$FAKE_STATE.log"'
CREATED="$(cat "$FAKE_STATE")" BACKUP="$C/home/$B"

case_ rerun "$CREATED"; before="$(secrets_json)"; run
check "rerun while stored: nothing changes, no backup" '[ "$(src)" = 0 ] && [ "$(secrets_json)" = "$before" ] && [ ! -e "$C/home/$B" ] && ! grep -qE "^secret set|method PUT" "$FAKE_STATE.log"'
case_ restore_stored "$CREATED"; before="$(secrets_json)"; run --restore "$BACKUP"
check "restore while stored without --replace: nothing changes" '[ "$(src)" = 0 ] && [ "$(secrets_json)" = "$before" ]'
case_ restore_lost "$(jq -c 'del(.env_secrets)' <<<"$CREATED")"; run --restore "$BACKUP"; stored
check "restore after loss: identical key, same fingerprint" '[ "$(src)" = 0 ] && cmp -s "$C/s.p12" "$BACKUP/a1a-test.p12" && grep -qx "$FP1" "$C/out"'
case_ replace "$CREATED"; run --replace; stored
check "--replace: new key stored and backed up" '[ "$(src)" = 0 ] && [ "$(fp "$C/s.p12" "$C/s.pw")" != "$FP1" ] && cmp -s "$C/s.p12" "$C/home/$B/a1a-test.p12"'

case_ half "$(jq -c 'del(.env_secrets.A1A_KEYSTORE_PASSWORD)' <<<"$CREATED")"; before="$(secrets_json)"; run
check "half-stored key: explained, nothing changes" '[ "$(src)" = 1 ] && grep -q "Only one of" "$C/out" && [ "$(secrets_json)" = "$before" ]'
run --restore "$BACKUP" --replace; stored
check "half-stored key: --restore --replace repairs it" '[ "$(src)" = 0 ] && cmp -s "$C/s.p12" "$BACKUP/a1a-test.p12" && cmp -s "$C/s.pw" "$BACKUP/a1a-test-password.txt"'

case_ upload_fail '{"fail":{"secret_set_A1A_KEYSTORE_PASSWORD":true}}'; run
check "password upload fails: stops, names the recovery command, signs out" '[ "$(src)" != 0 ] && grep -q -- "--restore .*a1a-signing-backup --replace" "$C/err" && [ "$(sj .logged_out)" = true ]'
jq '.fail = {}' "$FAKE_STATE" > "$FAKE_STATE.t" && mv "$FAKE_STATE.t" "$FAKE_STATE"
run --restore "$C/home/$B" --replace; stored
check "password upload fails: the printed recovery command repairs it" '[ "$(src)" = 0 ] && cmp -s "$C/s.p12" "$C/home/$B/a1a-test.p12" && cmp -s "$C/s.pw" "$C/home/$B/a1a-test-password.txt"'

case_ stale_rules '{"env":{"x":1},"policies":[{"id":1,"type":"branch","name":"android/*"},{"id":2,"type":"branch","name":"main"},{"id":3,"type":"tag","name":"android/a1a-twa-feasibility"}]}'; run
check "old environment branch rules (android/*, main, tag) are removed" '[ "$(src)" = 0 ] && [ "$(sj "[.policies[]|\"\(.type) \(.name)\"]|join(\",\")")" = "branch android/a1a-twa-feasibility" ]'
case_ stale_undeletable '{"env":{"x":1},"policies":[{"id":2,"type":"branch","name":"main"}],"fail":{"policy_delete":true}}'; run
check "an extra branch rule that cannot be removed stops the upload" '[ "$(src)" != 0 ] && [ "$(nsec)" = 0 ]'

for c in \
  'no ruleset|{"rules":[]}' \
  'ruleset without pull requests|{"rules":[{"type":"deletion","ruleset_id":7},{"type":"non_fast_forward","ruleset_id":7}]}' \
  'ruleset allows force pushes|{"rules":[{"type":"deletion","ruleset_id":7},{"type":"pull_request","ruleset_id":7}]}' \
  'ruleset bypassable|{"rulesets":{"7":"always"}}' \
  'rules unreadable|{"fail":{"rules":true}}' \
  'environment read error|{"env":{"x":1},"fail":{"env_get":true}}' \
  'secret list error|{"env":{"x":1},"fail":{"env_secrets_list":true}}' \
  'repository secrets error|{"fail":{"repo_secrets":true}}' \
  'repository-wide secret|{"repo_secrets":["A1A_KEYSTORE_BASE64"]}' \
  'private repository|{"visibility":"private"}' \
  'not an admin|{"admin":false}'; do
  IFS='|' read -r name state <<<"$c"
  case_ "$(tr ' ' _ <<<"$name")" "$state"; run
  check "fails closed: $name (no key made, nothing changed, signed out)" '[ "$(src)" != 0 ] && untouched && [ ! -e "$C/home/$B" ] && [ "$(sj .logged_out)" = true ]'
done
case_ bypass_ignored '{"force_bypass":true}'; run
check "fails closed: GitHub ignores admin-bypass-off (no secret stored)" '[ "$(src)" != 0 ] && [ "$(nsec)" = 0 ]'

case_ wrong_pw '{}'; mkdir -p "$C/bk"; cp "$BACKUP/a1a-test.p12" "$C/bk/"; echo wrong > "$C/bk/a1a-test-password.txt"; run --restore "$C/bk"
check "restore with wrong password: stops before contacting the environment" '[ "$(src)" != 0 ] && untouched'
case_ crlf '{}'; mkdir -p "$C/bk"; cp "$BACKUP/a1a-test.p12" "$C/bk/"; printf '%s\r\n' "$(cat "$BACKUP/a1a-test-password.txt")" > "$C/bk/a1a-test-password.txt"; run --restore "$C/bk"; stored
check "restore with CRLF password file: stored password matches" '[ "$(src)" = 0 ] && cmp -s "$C/s.pw" "$BACKUP/a1a-test-password.txt"'
case_ backup_exists '{}'; mkdir -p "$C/home/$B"; echo keep > "$C/home/$B/old"; run
check "existing backup folder: stops, leaves it untouched" '[ "$(src)" != 0 ] && [ "$(cat "$C/home/$B/old")" = keep ] && untouched'
case_ dry '{}'; run --dry-run
check "--dry-run: never calls GitHub" '[ "$(src)" = 0 ] && [ ! -s "$FAKE_STATE.log" ] && [ -f "$C/home/$B/a1a-test.p12" ]'

echo
echo "Signing regression tests: $PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
