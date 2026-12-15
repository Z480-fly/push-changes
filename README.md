# push-changes

Bash script that stages, commits and pushes local changes in a git repository.

## Usage

```bash
bash push-changes.sh "Your commit message"
```

Run it from the repository, or point it to one:

```bash
bash push-changes.sh --repo /path/to/repo "Your commit message"
```

## Options

| Option | Meaning |
| --- | --- |
| `-r`, `--repo DIR` | Repository to use. Default: current directory. |
| `-b`, `--branch NAME` | Branch to commit and push. Default: current branch. |
| `-m`, `--message TEXT` | Commit message. Default: `Update files`. |
| `-h`, `--help` | Show the help text. |

The first word that is not an option is the commit message, so
`bash push-changes.sh "Fix login"` and `bash push-changes.sh -m "Fix login"` do the same thing.

## What it does

1. Switches to the chosen branch if needed.
2. Stages everything (`git add -A`).
3. Commits with the message. If nothing changed, it skips the commit.
4. Pushes to `origin`. If the remote already has every commit, it does nothing.
5. Retries a failed push 4 times, with 2, 4 and 8 seconds between tries.

## Notes

- It stages everything, so run `git status` first if you have files you do not want to commit.
- It fails with an error if the repository is in detached HEAD state and no branch is given.
- It exits with code 1 if the push still fails after all retries.

## Example

```bash
bash push-changes.sh --branch main "Update Orbital Weapons and Hidden Valley packs"
```

## Add-ons kept here

- [`hidden-valley-v1.1.0/`](hidden-valley-v1.1.0/README.md): Hidden Valley, an
  underground world for Bedrock 1.26.60+. The ready-to-import file is
  `hidden-valley-v1.1.0/Hidden_Valley_v1.1.0.mcaddon`.
