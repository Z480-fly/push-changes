#!/bin/bash
# push-changes.sh: commit and push local changes in jarvis-glasses
set -euo pipefail
cd /home/user/jarvis-glasses

BRANCH=claude/friendly-franklin-y5xh4h
MSG="${1:-Update Orbital Weapons and Hidden Valley packs}"

git checkout "$BRANCH"
git add -A
if git diff --cached --quiet; then
  echo "Nothing to commit."
  exit 0
fi
git commit -m "$MSG"

for i in 1 2 3 4; do
  git push -u origin "$BRANCH" && break
  echo "Push failed, retrying in $((2**i))s..."
  sleep $((2**i))
done
git log --oneline -1
