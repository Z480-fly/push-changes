#!/usr/bin/env bash
# Tests for push-changes.sh. Run: bash tests/test.sh
#
# Each test builds a throwaway "origin" (a bare repository on disk) and a
# clone, so no network access is needed. Works with bash 3.2 and newer.
set -uo pipefail

SCRIPT="$(cd "$(dirname "$0")/.." && pwd)/push-changes.sh"
# The shell that runs the script. Set TEST_BASH=/bin/bash on macOS to test
# with bash 3.2.
TEST_BASH="${TEST_BASH:-bash}"
ROOT=$(mktemp -d "${TMPDIR:-/tmp}/push-changes-test.XXXXXX")
trap 'rm -rf "$ROOT"' EXIT

# Keep the tests independent of the user's git settings.
export HOME="$ROOT/home"
export XDG_CONFIG_HOME="$ROOT/home/.config"
export GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME="Test" GIT_AUTHOR_EMAIL="test@example.com"
export GIT_COMMITTER_NAME="Test" GIT_COMMITTER_EMAIL="test@example.com"
export PUSH_CHANGES_RETRY_DELAY=0
unset PUSH_CHANGES_TRIES
mkdir -p "$HOME"
git config --global init.defaultBranch main
git config --global advice.detachedHead false

PASSED=0
FAILED=0
FAILED_NAMES=""
CURRENT_TEST=""
TEST_FAILED=0
OUT=""
RC=0

fail() {
  echo "    FAIL: $*"
  TEST_FAILED=1
}

assert_rc() {
  [ "$RC" -eq "$1" ] || fail "exit code $RC, expected $1. Output:
$OUT"
}

assert_eq() {
  # $1 = actual, $2 = expected, $3 = what
  [ "$1" = "$2" ] || fail "$3: got '$1', expected '$2'"
}

assert_contains() {
  case "$OUT" in
    *"$1"*) ;;
    *) fail "output does not contain '$1'. Output:
$OUT" ;;
  esac
}

assert_not_contains() {
  case "$OUT" in
    *"$1"*) fail "output contains '$1'. Output:
$OUT" ;;
    *) ;;
  esac
}

# Run the script; set OUT (stdout and stderr) and RC.
run() {
  OUT=$("$TEST_BASH" "$SCRIPT" "$@" 2>&1)
  RC=$?
}

# Create origin.git with one commit on main, and a clone in ./work.
setup() {
  local dir="$ROOT/$CURRENT_TEST"
  mkdir -p "$dir"
  cd "$dir" || exit 1
  git init -q --bare origin.git
  git -C origin.git symbolic-ref HEAD refs/heads/main
  git clone -q origin.git seed 2>/dev/null
  (
    cd seed || exit 1
    git checkout -q -b main
    echo "hello" > README.md
    git add README.md
    git commit -qm "Initial commit"
    git push -q origin main
  )
  git clone -q origin.git work
  cd work || exit 1
}

origin_log() {
  git -C "$ROOT/$CURRENT_TEST/origin.git" log --format=%s "${1:-main}" 2>/dev/null
}

origin_head_msg() {
  git -C "$ROOT/$CURRENT_TEST/origin.git" log -1 --format=%s "${1:-main}" 2>/dev/null
}

# Push a commit to origin from another clone, so origin is ahead of ./work.
remote_commit() {
  # $1 = file, $2 = content, $3 = message
  local other="$ROOT/$CURRENT_TEST/other"
  [ -d "$other" ] || git clone -q "$ROOT/$CURRENT_TEST/origin.git" "$other"
  (
    cd "$other" || exit 1
    git pull -q origin main
    echo "$2" > "$1"
    git add "$1"
    git commit -qm "$3"
    git push -q origin main
  )
}

# ---------------------------------------------------------------- tests

test_commit_and_push() {
  setup
  echo "change" > file.txt
  run "Add file"
  assert_rc 0
  assert_eq "$(origin_head_msg)" "Add file" "origin message"
  assert_eq "$(git status --porcelain)" "" "work tree after run"
}

test_nothing_to_do() {
  setup
  run "Nothing"
  assert_rc 0
  assert_contains "Nothing to commit."
  assert_contains "Nothing to push."
  assert_eq "$(origin_log | wc -l | tr -d ' ')" "1" "origin commit count"
}

test_pushes_unpushed_commits() {
  setup
  echo "x" > x.txt
  git add x.txt
  git commit -qm "Local only"
  run
  assert_rc 0
  assert_contains "Nothing to commit."
  assert_eq "$(origin_head_msg)" "Local only" "origin message"
}

test_message_from_words() {
  setup
  echo "x" > x.txt
  run Fix the login page
  assert_rc 0
  assert_eq "$(origin_head_msg)" "Fix the login page" "message"
}

test_message_option() {
  setup
  echo "x" > x.txt
  run -m "-starts with a dash"
  assert_rc 0
  assert_eq "$(origin_head_msg)" "-starts with a dash" "message"
}

test_message_after_double_dash() {
  setup
  echo "x" > x.txt
  run -- --not-an-option message
  assert_rc 0
  assert_eq "$(origin_head_msg)" "--not-an-option message" "message"
}

test_default_message() {
  setup
  echo "x" > x.txt
  run
  assert_rc 0
  assert_eq "$(origin_head_msg)" "Update files" "message"
}

test_new_branch_is_created() {
  setup
  echo "x" > x.txt
  run --branch feature-x "Start feature"
  assert_rc 0
  assert_contains "Creating new branch feature-x"
  assert_eq "$(git symbolic-ref --short HEAD)" "feature-x" "current branch"
  assert_eq "$(origin_head_msg feature-x)" "Start feature" "origin feature-x"
  assert_eq "$(origin_head_msg main)" "Initial commit" "origin main untouched"
}

test_existing_remote_branch_is_tracked() {
  setup
  (
    cd ../seed || exit 1
    git checkout -q -b dev
    echo "dev" > dev.txt
    git add dev.txt
    git commit -qm "Dev work"
    git push -q origin dev
  )
  git fetch -q origin
  echo "more" > more.txt
  run --branch dev "More dev work"
  assert_rc 0
  assert_contains "Creating dev from origin/dev"
  assert_eq "$(origin_log dev | tr '\n' '|')" "More dev work|Dev work|Initial commit|" "origin dev history"
}

test_switches_to_existing_local_branch() {
  setup
  git checkout -q -b other
  git checkout -q main
  echo "x" > x.txt
  run --branch other "On other"
  assert_rc 0
  assert_contains "Switching from main to other"
  assert_eq "$(origin_head_msg other)" "On other" "origin other"
}

test_detached_head_needs_branch() {
  setup
  git checkout -q --detach
  echo "x" > x.txt
  run "Detached"
  assert_rc 1
  assert_contains "detached HEAD"
  run --branch rescue "Detached"
  assert_rc 0
  assert_eq "$(origin_head_msg rescue)" "Detached" "origin rescue"
}

test_new_repository_without_commits() {
  setup
  cd .. || return
  git init -q fresh
  cd fresh || return
  git remote add origin "$ROOT/$CURRENT_TEST/origin.git"
  git checkout -q -b first
  echo "x" > x.txt
  run "First commit"
  assert_rc 0
  assert_eq "$(origin_head_msg first)" "First commit" "origin first"
}

test_new_repository_with_nothing_to_commit() {
  setup
  cd .. || return
  git init -q empty
  cd empty || return
  git remote add origin "$ROOT/$CURRENT_TEST/origin.git"
  run "Nothing"
  assert_rc 0
  assert_contains "no commits to push"
}

test_path_option_commits_only_that_path() {
  setup
  echo "a" > a.txt
  echo "b" > b.txt
  run -p a.txt "Only a"
  assert_rc 0
  assert_eq "$(git -C ../origin.git show --name-only --format= main)" "a.txt" "files in commit"
  assert_eq "$(git status --porcelain)" "?? b.txt" "b.txt left alone"
}

test_path_option_leaves_other_staged_files() {
  setup
  echo "a" > a.txt
  echo "b" > b.txt
  git add b.txt
  run --path a.txt "Only a"
  assert_rc 0
  assert_eq "$(git -C ../origin.git show --name-only --format= main)" "a.txt" "files in commit"
  assert_eq "$(git status --porcelain)" "A  b.txt" "b.txt still staged"
}

test_path_option_with_two_paths() {
  setup
  mkdir -p packs/one packs/two
  echo "1" > packs/one/a.json
  echo "2" > packs/two/b.json
  echo "3" > other.txt
  run -p packs/one -p packs/two "Both packs"
  assert_rc 0
  assert_eq "$(git -C ../origin.git show --name-only --format= main | tr '\n' ' ')" "packs/one/a.json packs/two/b.json " "files in commit"
}

test_dry_run_changes_nothing() {
  setup
  echo "x" > x.txt
  echo "y" > y.txt
  git add y.txt
  local head_before index_before
  head_before=$(git rev-parse HEAD)
  index_before=$(git status --porcelain)
  run --dry-run --branch feature "Would commit"
  assert_rc 0
  assert_contains "Dry run"
  assert_contains "would create it from the current commit"
  assert_contains "x.txt"
  assert_eq "$(git rev-parse HEAD)" "$head_before" "HEAD"
  assert_eq "$(git status --porcelain)" "$index_before" "status"
  assert_eq "$(git symbolic-ref --short HEAD)" "main" "branch"
  assert_eq "$(origin_log | wc -l | tr -d ' ')" "1" "origin commit count"
}

test_dry_run_lists_unpushed_commits() {
  setup
  echo "x" > x.txt
  git add x.txt
  git commit -qm "Not pushed yet"
  run -n
  assert_rc 0
  assert_contains "Not pushed yet"
}

test_large_file_is_blocked_before_commit() {
  setup
  head -c 2097152 /dev/zero > big.bin
  echo "small" > small.txt
  run --max-size 1 "Big file"
  assert_rc 1
  assert_contains "big.bin (2.0 MiB)"
  assert_contains "nothing was committed"
  assert_not_contains "small.txt ("
  assert_eq "$(git rev-list --count HEAD)" "1" "commit count"
  assert_eq "$(git diff --cached --name-only)" "" "nothing staged"
}

test_large_file_found_from_subdirectory() {
  setup
  mkdir sub
  echo "x" > sub/x.txt
  head -c 2097152 /dev/zero > big.bin
  cd .. || return
  run --repo work/sub --max-size 1 "Big file"
  assert_rc 1
  assert_contains "big.bin (2.0 MiB)"
}

test_large_file_in_unpushed_commit_is_blocked() {
  setup
  head -c 2097152 /dev/zero > big.bin
  git add big.bin
  git commit -qm "Big file"
  run --max-size 1
  assert_rc 1
  assert_contains "big.bin (2.0 MiB)"
  assert_contains "nothing was pushed"
  assert_eq "$(origin_head_msg)" "Initial commit" "origin unchanged"
}

test_dry_run_reports_large_file() {
  setup
  head -c 2097152 /dev/zero > big.bin
  run --dry-run --max-size 1
  assert_rc 1
  assert_contains "big.bin (2.0 MiB)"
}

test_max_size_zero_turns_check_off() {
  setup
  head -c 2097152 /dev/zero > big.bin
  run --max-size 0 "Big file allowed"
  assert_rc 0
  assert_eq "$(origin_head_msg)" "Big file allowed" "origin message"
}

test_rejected_push_stops_without_retrying() {
  setup
  remote_commit remote.txt "remote" "Remote change"
  echo "local" > local.txt
  local start elapsed
  start=$(date +%s)
  PUSH_CHANGES_RETRY_DELAY=5 run "Local change"
  elapsed=$(( $(date +%s) - start ))
  assert_rc 1
  assert_contains "--sync"
  assert_not_contains "Retrying"
  [ "$elapsed" -lt 5 ] || fail "took ${elapsed}s; it should not wait before giving up"
  assert_eq "$(origin_head_msg)" "Remote change" "origin unchanged"
}

test_sync_pulls_then_pushes() {
  setup
  remote_commit remote.txt "remote" "Remote change"
  echo "local" > local.txt
  run --sync "Local change"
  assert_rc 0
  assert_eq "$(origin_log | tr '\n' '|')" "Local change|Remote change|Initial commit|" "origin history"
  assert_eq "$(git rev-list --merges --count HEAD)" "0" "merge commits"
}

test_sync_keeps_unstaged_files_with_path_option() {
  setup
  remote_commit remote.txt "remote" "Remote change"
  echo "a" > a.txt
  echo "edit" >> README.md
  run --sync -p a.txt "Only a"
  assert_rc 0
  assert_eq "$(origin_head_msg)" "Only a" "origin message"
  assert_eq "$(git status --porcelain)" " M README.md" "unstaged edit kept"
}

test_sync_conflict_is_rolled_back() {
  setup
  remote_commit README.md "remote version" "Remote edit"
  echo "local version" > README.md
  run --sync "Local edit"
  assert_rc 1
  assert_contains "conflict"
  [ ! -d .git/rebase-merge ] && [ ! -d .git/rebase-apply ] || fail "rebase left in progress"
  assert_eq "$(git log -1 --format=%s)" "Local edit" "local commit kept"
  assert_eq "$(origin_head_msg)" "Remote edit" "origin unchanged"
}

install_failing_pre_push_hook() {
  # Fails the first $1 pushes, like a flaky network.
  cat > .git/hooks/pre-push <<EOF
#!/bin/sh
count_file="$ROOT/$CURRENT_TEST/push-count"
n=\$(cat "\$count_file" 2>/dev/null || echo 0)
n=\$((n + 1))
echo "\$n" > "\$count_file"
if [ "\$n" -le $1 ]; then
  echo "fatal: unable to access remote: Could not resolve host" >&2
  exit 1
fi
exit 0
EOF
  chmod +x .git/hooks/pre-push
}

test_transient_failure_is_retried() {
  setup
  install_failing_pre_push_hook 2
  echo "x" > x.txt
  run "Flaky network"
  assert_rc 0
  assert_contains "attempt 1/4"
  assert_contains "attempt 2/4"
  assert_not_contains "attempt 3/4"
  assert_eq "$(origin_head_msg)" "Flaky network" "origin message"
}

test_gives_up_after_all_tries() {
  setup
  install_failing_pre_push_hook 99
  echo "x" > x.txt
  PUSH_CHANGES_TRIES=3 run "Never works"
  assert_rc 1
  assert_contains "push failed after 3 attempts"
  assert_eq "$(cat "$ROOT/$CURRENT_TEST/push-count")" "3" "push attempts"
}

test_remote_option() {
  setup
  git init -q --bare ../backup.git
  git remote add backup ../backup.git
  echo "x" > x.txt
  run --remote backup "To backup"
  assert_rc 0
  assert_eq "$(git -C ../backup.git log -1 --format=%s main)" "To backup" "backup message"
  assert_eq "$(origin_head_msg)" "Initial commit" "origin unchanged"
}

test_missing_remote() {
  setup
  echo "x" > x.txt
  run --remote nowhere "x"
  assert_rc 1
  assert_contains "no remote named 'nowhere'"
}

test_repo_option() {
  setup
  echo "x" > x.txt
  cd "$ROOT" || return
  run --repo "$ROOT/$CURRENT_TEST/work" "From elsewhere"
  assert_rc 0
  assert_eq "$(origin_head_msg)" "From elsewhere" "origin message"
}

test_not_a_repository() {
  mkdir -p "$ROOT/$CURRENT_TEST/plain"
  run --repo "$ROOT/$CURRENT_TEST/plain" "x"
  assert_rc 1
  assert_contains "is not a git repository"
}

test_missing_directory() {
  run --repo "$ROOT/does-not-exist" "x"
  assert_rc 1
  assert_contains "no such directory"
}

test_merge_in_progress_is_refused() {
  setup
  git checkout -q -b side
  echo "side" > README.md
  git commit -qam "Side"
  git checkout -q main
  echo "main" > README.md
  git commit -qam "Main"
  git merge side >/dev/null 2>&1
  run "During merge"
  assert_rc 1
  assert_contains "in progress"
}

test_bad_options() {
  run --frobnicate
  assert_rc 2
  assert_contains "unknown option"
  run --branch
  assert_rc 2
  assert_contains "needs a value"
  run --max-size lots
  assert_rc 2
}

test_invalid_branch_name() {
  setup
  run --branch "bad..name" "x"
  assert_rc 1
  assert_contains "not a valid branch name"
}

test_help_and_version() {
  run --help
  assert_rc 0
  assert_contains "Usage:"
  run --version
  assert_rc 0
  assert_contains "push-changes.sh 2."
}

# ---------------------------------------------------------------- runner

TESTS=$(grep -E '^test_[a-z_]+\(\)' "$0" | sed 's/().*//')
if [ $# -gt 0 ]; then TESTS="$*"; fi

for t in $TESTS; do
  CURRENT_TEST="$t"
  TEST_FAILED=0
  if ( cd "$ROOT" && "$t" ; exit "$TEST_FAILED" ); then
    PASSED=$((PASSED + 1))
    echo "ok   $t"
  else
    FAILED=$((FAILED + 1))
    FAILED_NAMES="$FAILED_NAMES $t"
    echo "FAIL $t"
  fi
done

echo
echo "$PASSED passed, $FAILED failed"
if [ "$FAILED" -gt 0 ]; then
  echo "Failed:$FAILED_NAMES"
  exit 1
fi
