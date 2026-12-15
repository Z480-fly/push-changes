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
| `-b`, `--branch NAME` | Branch to commit and push. Default: current branch. The branch is created if it does not exist. |
| `-m`, `--message TEXT` | Commit message. Default: `Update files`. |
| `-p`, `--path PATH` | Stage and commit only this file or folder. Repeat it for more paths. Default: everything. |
| `--remote NAME` | Remote to push to. Default: `origin`. |
| `-s`, `--sync` | Pull new commits from the remote branch (with rebase) before pushing. |
| `-n`, `--dry-run` | Show what would be committed and pushed. Change nothing. |
| `--max-size MB` | Stop if a file to commit or push is larger than this many MiB. Default: `100`, GitHub's limit. `0` turns the check off. |
| `-V`, `--version` | Show the version. |
| `-h`, `--help` | Show the help text. |

Words that are not options become the commit message, so
`bash push-changes.sh Fix login` and `bash push-changes.sh -m "Fix login"` do the same thing.
Everything after `--` is part of the message, even words that start with `-`.

## What it does

1. Stops if a merge, rebase or cherry-pick is in progress, or if the remote does not exist.
2. Switches to the chosen branch if needed. If the branch does not exist, it is created from
   the remote branch of the same name, or from the current commit.
3. Checks the size of every file to commit. A file over 100 MiB stops the run before anything
   is staged, because GitHub would refuse the push.
4. Stages everything (`git add -A`), or only the `--path` paths.
5. Commits with the message. If nothing changed, it skips the commit. With `--path`, the commit
   holds only those paths, even if other files were staged before.
6. With `--sync`, pulls new commits from the remote branch and replays yours on top. If they
   conflict, it undoes the pull, keeps your commit, and stops without pushing.
7. Checks every file in the commits that the remote does not have yet, for the same size limit.
8. Pushes to the remote. If the remote already has every commit, it does nothing.
9. Tries the push up to 4 times, waiting 2, 4 and 8 seconds between tries. It does not retry
   when a retry cannot help: when the remote has commits you do not have, when access is
   denied, or when the remote refuses the push.

## Notes

- It stages everything unless you pass `--path`. Use `--dry-run` first to see what it would commit.
- It works in a new repository that has no commits yet.
- It fails with an error if the repository is in detached HEAD state and no branch is given.
- If the push is rejected because the remote branch has new commits, run it again with `--sync`.
- GitHub warns about files over 50 MiB and blocks files over 100 MiB. To store a bigger file,
  split it into parts (for example `split -b 48m FILE FILE.part`) or use [Git LFS](https://git-lfs.com).
- It works with bash 3.2 (the macOS default) and newer.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Done, or nothing to do. |
| `1` | Failed: a git step failed, a file is too large, or the push still failed after all tries. |
| `2` | Bad option or option value. |

## Examples

```bash
bash push-changes.sh --branch main "Update Orbital Weapons and Hidden Valley packs"

# Commit only one add-on folder, and pull first if the remote changed
bash push-changes.sh --sync -p hidden-valley-v1.0.0 "Update Hidden Valley"

# See what would happen, without changing anything
bash push-changes.sh --dry-run
```

## Tests

```bash
bash tests/test.sh            # all tests
bash tests/test.sh test_sync_pulls_then_pushes   # one test
```

The tests use local bare repositories, so they need no network. GitHub Actions runs them on
Linux and on macOS, including macOS's bash 3.2.

Two environment variables exist for the tests: `PUSH_CHANGES_TRIES` (push attempts, default 4)
and `PUSH_CHANGES_RETRY_DELAY` (first wait in seconds, default 2).
