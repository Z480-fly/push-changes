# push-changes

Simple bash script that adds, commits, and pushes any local changes in a git repository to the working branch.

## Usage

```bash
bash push-changes.sh "Your commit message"
```

If no message is provided, it defaults to:

```
Update Orbital Weapons and Hidden Valley packs
```

## Notes

- The script is currently hardcoded for the `jarvis-glasses` repo and branch `claude/friendly-franklin-y5xh4h`.
- It stages everything (`git add -A`), so run `git status` first if you have files you don't want committed.
- Includes automatic retries on push failure.
