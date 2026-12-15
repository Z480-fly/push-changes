#!/usr/bin/env bash
# push-changes.sh: commit and push local changes in a git repository.
#
# Usage: bash push-changes.sh [options] ["commit message"]
#
# Works with bash 3.2 (macOS) and newer.
set -euo pipefail

VERSION="2.0.0"
DEFAULT_MSG="Update files"
REPO_DIR="."
BRANCH=""
REMOTE="origin"
MSG=""
DRY_RUN=0
SYNC=0
MAX_SIZE_MB=100
WARN_SIZE_MB=50
PATHS=()

# Retry settings. The environment variables exist mainly for tests.
TRIES="${PUSH_CHANGES_TRIES:-4}"
FIRST_DELAY="${PUSH_CHANGES_RETRY_DELAY:-2}"

usage() {
  cat <<'EOF'
Usage: push-changes.sh [options] ["commit message"]

Stages changes in a git repository, commits them, and pushes the commit
to the remote branch. If nothing changed, it still pushes any commits
that are not on the remote yet.

Options:
  -r, --repo DIR       Repository to use. Default: current directory.
  -b, --branch NAME    Branch to commit and push. Default: current branch.
                       The branch is created if it does not exist.
  -m, --message TEXT   Commit message. Default: "Update files".
  -p, --path PATH      Stage and commit only PATH. Repeat for more paths.
                       Default: everything.
      --remote NAME    Remote to push to. Default: origin.
  -s, --sync           Pull new commits from the remote branch (rebase)
                       before pushing.
  -n, --dry-run        Show what would happen. Change nothing.
      --max-size MB    Stop if a file to commit or push is larger than MB
                       mebibytes. Default: 100, GitHub's limit.
                       0 turns the check off.
  -V, --version        Show the version.
  -h, --help           Show this help.

Exit codes: 0 done or nothing to do, 1 failed, 2 bad option.
EOF
}

die() {
  echo "error: $*" >&2
  exit 1
}

usage_error() {
  echo "error: $*" >&2
  usage >&2
  exit 2
}

need_value() {
  # $1 = option name, $2 = number of arguments left, counting the option
  [ "$2" -ge 2 ] || usage_error "$1 needs a value"
}

add_message_word() {
  if [ -z "$MSG" ]; then MSG="$1"; else MSG="$MSG $1"; fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    -r|--repo)
      need_value "$1" $#; REPO_DIR="$2"; shift 2 ;;
    -b|--branch)
      need_value "$1" $#; BRANCH="$2"; shift 2 ;;
    -m|--message)
      need_value "$1" $#; MSG="$2"; shift 2 ;;
    -p|--path)
      need_value "$1" $#; PATHS+=("$2"); shift 2 ;;
    --remote)
      need_value "$1" $#; REMOTE="$2"; shift 2 ;;
    -s|--sync)
      SYNC=1; shift ;;
    -n|--dry-run)
      DRY_RUN=1; shift ;;
    --max-size)
      need_value "$1" $#; MAX_SIZE_MB="$2"; shift 2 ;;
    -V|--version)
      echo "push-changes.sh $VERSION"; exit 0 ;;
    -h|--help)
      usage; exit 0 ;;
    --)
      shift
      while [ $# -gt 0 ]; do add_message_word "$1"; shift; done ;;
    -*)
      usage_error "unknown option: $1" ;;
    *)
      add_message_word "$1"; shift ;;
  esac
done

case "$MAX_SIZE_MB" in
  ''|*[!0-9]*) usage_error "--max-size needs a whole number of megabytes" ;;
esac
case "$TRIES" in
  ''|*[!0-9]*|0) usage_error "PUSH_CHANGES_TRIES must be a whole number above 0" ;;
esac
case "$FIRST_DELAY" in
  ''|*[!0-9]*) usage_error "PUSH_CHANGES_RETRY_DELAY must be a whole number of seconds" ;;
esac

[ -d "$REPO_DIR" ] || die "no such directory: $REPO_DIR"
cd "$REPO_DIR"

git rev-parse --is-inside-work-tree >/dev/null 2>&1 \
  || die "$REPO_DIR is not a git repository"
TOPLEVEL=$(git rev-parse --show-toplevel)

in_progress() {
  local marker
  for marker in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-merge rebase-apply; do
    [ -e "$(git rev-parse --git-path "$marker")" ] && return 0
  done
  return 1
}

if in_progress; then
  die "a merge, rebase or cherry-pick is in progress; finish or abort it first (git status shows how)"
fi

git remote get-url "$REMOTE" >/dev/null 2>&1 \
  || die "no remote named '$REMOTE'; add one with: git remote add $REMOTE <url>"

# symbolic-ref also works in a new repository with no commits, where
# "git rev-parse --abbrev-ref HEAD" fails.
CURRENT=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || true)
if [ -z "$BRANCH" ]; then
  BRANCH="$CURRENT"
fi
if [ -z "$BRANCH" ]; then
  die "repository is in detached HEAD state; pass --branch NAME"
fi
git check-ref-format --branch "$BRANCH" >/dev/null 2>&1 \
  || die "not a valid branch name: $BRANCH"

MSG="${MSG:-$DEFAULT_MSG}"

has_paths() { [ "${#PATHS[@]}" -gt 0 ]; }

has_commits() { git rev-parse --verify --quiet "${1:-HEAD}^{commit}" >/dev/null 2>&1; }

# Print each changed file (staged, unstaged or untracked but not ignored)
# once, NUL-separated, relative to the top of the repository, limited to
# PATHS when given.
changed_files() {
  if has_paths; then
    {
      git diff --name-only -z -- "${PATHS[@]}"
      git diff --cached --name-only -z -- "${PATHS[@]}"
      git ls-files -z --others --exclude-standard --full-name -- "${PATHS[@]}"
    } | sort -zu
  else
    {
      git diff --name-only -z
      git diff --cached --name-only -z
      git ls-files -z --others --exclude-standard --full-name
    } | sort -zu
  fi
}

mib() {
  # Bytes to MiB with one decimal, integer math only.
  local tenths=$(( ($1 * 10 + 524288) / 1048576 ))
  echo "$((tenths / 10)).$((tenths % 10))"
}

# Check the working-tree files that are about to be committed.
# Lists each file over the limit. Returns 1 if there is one.
check_new_file_sizes() {
  [ "$MAX_SIZE_MB" -gt 0 ] || return 0
  local limit=$((MAX_SIZE_MB * 1048576)) warn=$((WARN_SIZE_MB * 1048576))
  local over=0 path file size
  while IFS= read -r -d '' path; do
    file="$TOPLEVEL/$path"
    if [ ! -f "$file" ] || [ -L "$file" ]; then continue; fi
    size=$(wc -c < "$file" | tr -d ' ')
    if [ "$size" -gt "$limit" ]; then
      echo "  $path ($(mib "$size") MiB)" >&2
      over=1
    elif [ "$size" -gt "$warn" ] && [ "$warn" -lt "$limit" ]; then
      echo "warning: $path is $(mib "$size") MiB; GitHub warns about files over $WARN_SIZE_MB MiB" >&2
    fi
  done < <(changed_files)
  return "$over"
}

# Check every file in commits that the remote does not have yet.
# $1 = the commit to push. Lists each file over the limit.
check_unpushed_blob_sizes() {
  [ "$MAX_SIZE_MB" -gt 0 ] || return 0
  local ref="${1:-HEAD}" found
  has_commits "$ref" || return 0
  found=$(git rev-list --objects "$ref" --not --remotes="$REMOTE" \
    | git cat-file --batch-check='%(objecttype) %(objectsize) %(rest)' \
    | awk -v limit=$((MAX_SIZE_MB * 1048576)) '
        $1 == "blob" && $2 > limit {
          path = $0
          sub(/^[^ ]+ [^ ]+ /, "", path)
          printf "  %s (%.1f MiB)\n", path, $2 / 1048576
        }')
  if [ -n "$found" ]; then
    echo "$found" >&2
    return 1
  fi
  return 0
}

large_file_help() {
  cat >&2 <<'EOF'
GitHub blocks files larger than 100 MiB. You can:
  - split the file into parts, for example: split -b 48m FILE FILE.part
  - store it with Git LFS: https://git-lfs.com
  - add it to .gitignore
  - pass --max-size 0 to skip this check (GitHub will still refuse the push)
EOF
}

# The commit that will be pushed: HEAD, or the branch we will switch to.
target_ref() {
  if [ "$CURRENT" != "$BRANCH" ] && git show-ref --verify --quiet "refs/heads/$BRANCH"; then
    echo "refs/heads/$BRANCH"
  else
    echo "HEAD"
  fi
}

if [ "$DRY_RUN" -eq 1 ]; then
  echo "Dry run: nothing will be changed."
  echo "Repository: $(git rev-parse --show-toplevel)"
  echo "Remote:     $REMOTE ($(git remote get-url "$REMOTE"))"
  if [ "$CURRENT" = "$BRANCH" ]; then
    echo "Branch:     $BRANCH"
  elif git show-ref --verify --quiet "refs/heads/$BRANCH"; then
    echo "Branch:     $BRANCH (would switch from ${CURRENT:-detached HEAD})"
  elif git show-ref --verify --quiet "refs/remotes/$REMOTE/$BRANCH"; then
    echo "Branch:     $BRANCH (would create it from $REMOTE/$BRANCH)"
  else
    echo "Branch:     $BRANCH (would create it from the current commit)"
  fi
  echo "Message:    $MSG"
  echo
  echo "Files that would be committed:"
  if has_paths; then
    status=$(git status --short --untracked-files=all -- "${PATHS[@]}")
  else
    status=$(git status --short --untracked-files=all)
  fi
  if [ -n "$status" ]; then echo "$status"; else echo "  (none)"; fi
  echo
  ref=$(target_ref)
  echo "Commits not on $REMOTE yet:"
  commits=""
  if has_commits "$ref"; then
    commits=$(git log --oneline "$ref" --not --remotes="$REMOTE" --)
  fi
  if [ -n "$commits" ]; then echo "$commits"; else echo "  (none)"; fi
  rc=0
  if ! check_new_file_sizes; then
    echo "error: the files above are larger than $MAX_SIZE_MB MiB" >&2
    rc=1
  fi
  if ! check_unpushed_blob_sizes "$ref"; then
    echo "error: commits not pushed yet contain the files above, larger than $MAX_SIZE_MB MiB" >&2
    rc=1
  fi
  [ "$rc" -eq 0 ] || large_file_help
  exit "$rc"
fi

SWITCH_HINT="commit or stash the changes that conflict, then try again"
if [ "$CURRENT" != "$BRANCH" ]; then
  if git show-ref --verify --quiet "refs/heads/$BRANCH"; then
    echo "Switching from ${CURRENT:-detached HEAD} to $BRANCH"
    git checkout "$BRANCH" || die "could not switch to $BRANCH; $SWITCH_HINT"
  elif git show-ref --verify --quiet "refs/remotes/$REMOTE/$BRANCH"; then
    echo "Creating $BRANCH from $REMOTE/$BRANCH"
    git checkout -b "$BRANCH" --track "$REMOTE/$BRANCH" \
      || die "could not switch to $BRANCH; $SWITCH_HINT"
  else
    echo "Creating new branch $BRANCH"
    git checkout -b "$BRANCH" || die "could not create branch $BRANCH"
  fi
fi

if ! check_new_file_sizes; then
  echo "error: the files above are larger than $MAX_SIZE_MB MiB; nothing was committed" >&2
  large_file_help
  exit 1
fi

if has_paths; then
  git add -A -- "${PATHS[@]}" || die "could not stage ${PATHS[*]}"
  if git diff --cached --quiet -- "${PATHS[@]}"; then
    echo "Nothing to commit."
  else
    # Commit only these paths, even if other files are staged.
    git commit -m "$MSG" -- "${PATHS[@]}" || die "commit failed (see the message above)"
  fi
else
  git add -A || die "could not stage the changes"
  if git diff --cached --quiet; then
    echo "Nothing to commit."
  else
    git commit -m "$MSG" || die "commit failed (see the message above)"
  fi
fi

if ! has_commits; then
  echo "Nothing to commit and no commits to push."
  exit 0
fi

if [ "$SYNC" -eq 1 ] && git ls-remote --exit-code --heads "$REMOTE" "$BRANCH" >/dev/null 2>&1; then
  echo "Pulling new commits from $REMOTE/$BRANCH"
  if ! git pull --rebase --autostash "$REMOTE" "$BRANCH"; then
    if in_progress; then
      git rebase --abort >/dev/null 2>&1 || true
      die "your commits conflict with $REMOTE/$BRANCH; nothing was pushed. Run 'git pull --rebase $REMOTE $BRANCH', fix the conflicts, then run this script again"
    fi
    die "could not pull from $REMOTE/$BRANCH (see the message above); nothing was pushed"
  fi
fi

# Skip the push when the remote already has every local commit.
if UPSTREAM=$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null); then
  AHEAD=$(git rev-list --count "$UPSTREAM..HEAD")
  if [ "$AHEAD" -eq 0 ]; then
    echo "Already up to date with $UPSTREAM. Nothing to push."
    git log --oneline -1
    exit 0
  fi
fi

if ! check_unpushed_blob_sizes HEAD; then
  echo "error: commits not pushed yet contain the files above, larger than $MAX_SIZE_MB MiB; nothing was pushed" >&2
  large_file_help
  exit 1
fi

# Errors that a retry cannot fix.
REJECTED_PATTERN='\[rejected\]|non-fast-forward|fetch first'
FATAL_PATTERN='Authentication failed|could not read (Username|Password)|Permission denied|denied to|Repository not found|does not appear to be a git repository|returned error: (401|403|404)|protected branch|GH001|GH006|GH007|GH013|pre-receive hook declined|remote rejected'

DELAY="$FIRST_DELAY"
for ((i = 1; i <= TRIES; i++)); do
  if output=$(git push -u "$REMOTE" "$BRANCH" 2>&1); then
    [ -z "$output" ] || echo "$output"
    git log --oneline -1
    exit 0
  fi
  echo "$output" >&2
  if grep -Eq "$REJECTED_PATTERN" <<<"$output"; then
    die "$REMOTE/$BRANCH has commits that you do not have; nothing was pushed. Run again with --sync to pull them first"
  fi
  if grep -Eq "$FATAL_PATTERN" <<<"$output"; then
    die "$REMOTE refused the push; retrying will not help (see the message above)"
  fi
  if [ "$i" -lt "$TRIES" ]; then
    echo "Push failed (attempt $i/$TRIES). Retrying in ${DELAY}s..." >&2
    sleep "$DELAY"
    DELAY=$((DELAY * 2))
  fi
done

die "push failed after $TRIES attempts"
