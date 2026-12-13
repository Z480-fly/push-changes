#!/bin/bash
# push-changes.sh: commit and push local changes in a git repository.
#
# Usage: bash push-changes.sh [options] ["commit message"]
set -euo pipefail

DEFAULT_MSG="Update files"
REPO_DIR="."
BRANCH=""
MSG=""
TRIES=4

usage() {
  cat <<'EOF'
Usage: push-changes.sh [options] ["commit message"]

Stages all changes in a git repository, commits them, and pushes the
commit to the remote branch. If nothing changed, it still pushes any
commits that are not on the remote yet.

Options:
  -r, --repo DIR      Repository to use. Default: current directory.
  -b, --branch NAME   Branch to commit and push. Default: current branch.
  -m, --message TEXT  Commit message. Default: "Update files".
  -h, --help          Show this help.
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    -r|--repo)
      [ $# -ge 2 ] || { echo "error: $1 needs a value" >&2; exit 2; }
      REPO_DIR="$2"; shift 2 ;;
    -b|--branch)
      [ $# -ge 2 ] || { echo "error: $1 needs a value" >&2; exit 2; }
      BRANCH="$2"; shift 2 ;;
    -m|--message)
      [ $# -ge 2 ] || { echo "error: $1 needs a value" >&2; exit 2; }
      MSG="$2"; shift 2 ;;
    -h|--help)
      usage; exit 0 ;;
    --)
      shift; break ;;
    -*)
      echo "error: unknown option: $1" >&2
      usage >&2
      exit 2 ;;
    *)
      if [ -z "$MSG" ]; then MSG="$1"; else MSG="$MSG $1"; fi
      shift ;;
  esac
done

[ -d "$REPO_DIR" ] || { echo "error: no such directory: $REPO_DIR" >&2; exit 1; }
cd "$REPO_DIR"

git rev-parse --is-inside-work-tree >/dev/null 2>&1 \
  || { echo "error: $REPO_DIR is not a git repository" >&2; exit 1; }

if [ -z "$BRANCH" ]; then
  BRANCH=$(git rev-parse --abbrev-ref HEAD)
fi
if [ -z "$BRANCH" ] || [ "$BRANCH" = "HEAD" ]; then
  echo "error: repository is in detached HEAD state; pass --branch NAME" >&2
  exit 1
fi

CURRENT=$(git rev-parse --abbrev-ref HEAD)
if [ "$CURRENT" != "$BRANCH" ]; then
  echo "Switching from $CURRENT to $BRANCH"
  git checkout "$BRANCH"
fi

MSG="${MSG:-$DEFAULT_MSG}"

git add -A
if git diff --cached --quiet; then
  echo "Nothing to commit."
else
  git commit -m "$MSG"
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

DELAY=2
for ((i = 1; i <= TRIES; i++)); do
  if git push -u origin "$BRANCH"; then
    git log --oneline -1
    exit 0
  fi
  if [ "$i" -lt "$TRIES" ]; then
    echo "Push failed (attempt $i/$TRIES). Retrying in ${DELAY}s..." >&2
    sleep "$DELAY"
    DELAY=$((DELAY * 2))
  fi
done

echo "error: push failed after $TRIES attempts" >&2
exit 1
