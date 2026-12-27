# Worktrees

Two sessions in one folder change each other's files. With this plugin a session gets a git worktree: a branch and a
folder of its own.

## Use

**Start.** In the coding app's rail, open the menu of a project and choose "New session in a worktree". Give the new
branch a name and say where it starts: a branch, a tag or a commit. The plugin makes the branch and its worktree, and a
session that works there. Changes you haven't committed stay in the project's folder.

The project's folder must be in a git repository. Worktrees are beside it, never inside: branch `fix/login` of
`~/work/shop` is in `~/work/shop.worktrees/fix-login`.

**Remove.** While you look at a session that works in such a worktree, the title bar shows its branch. Press it to
remove the worktree. A sheet names first:

- files that are not committed, and files git ignores, such as `.env`: they are deleted;
- files git was told to pass over (`git update-index --skip-worktree` or `--assume-unchanged`), changed or not: they are
  deleted;
- commits that no branch has: they are lost;
- commits that are not pushed: they stay, but only on this machine;
- how many other sessions work in the folder.

Nothing is removed before you confirm. Deleted files don't go to the Trash and can't be brought back, so stop programs
that run in the folder first. The branch and its commits always stay. The session stays too, but it can't work
in that folder any more.

## When it refuses

- To remove, when a listed file, a commit or a session came or went after the sheet opened. Look again.
- To remove while an agent works in the folder, or in one of which the machine can't tell where it is.
- To remove a folder that is no worktree made here: the repository itself, or a worktree you made elsewhere.
- To remove a worktree while git is in the middle of a rebase, merge, cherry-pick, revert, am or bisect there. A stopped
  rebase, for one, can hold edits (its autostash) that no list shows.
- To remove a worktree whose branch has no commit yet (`git checkout --orphan`): git can't read there which commits would
  be lost.
- To remove a worktree that holds another repository: a submodule, also one not checked out now, or a clone in any of its
  folders, ignored ones too. Its commits would go with it.
- To remove what git itself won't: a locked worktree. The plugin uses `--force` only when git's one objection is the
  files the sheet named.
- To make a branch or a folder that exists. When making fails halfway, it takes back what it made,
  unless a session may work there already.

Only people with Use on the machine can do any of this. Agents can't.

## Good to know

- A new worktree has only what git tracks: no `.env`, no installed packages.
- Git names a folder that is new or ignored as a whole (`node_modules/`), not each file in it. So a file that comes into
  such a folder, or a new edit of a file already listed, doesn't count as a change after the sheet opened.
- Git reports a file as unchanged when only what a clean filter strips was edited, such as the output of a notebook. The
  sheet doesn't name such an edit, and it is deleted.
- A commit that only `ORIG_HEAD` or `FETCH_HEAD` of the worktree has isn't named either.
- A process an agent left running in the folder, or a program outside Pi, isn't noticed.
- Some sessions aren't noticed either, so the sheet doesn't count them and the folder can be removed while their agent
  works in it:
  - one whose folder was moved or renamed since, such as with `git worktree move` (a change of letter case alone is
    noticed);
  - one whose folder is stored under a second path that the system keeps apart, such as
    `/System/Volumes/Data/Users/...` for `/Users/...` on a Mac;
  - one whose folders Pi can't read, as it then reports none.
- "Not pushed" is what git knew at the last fetch or push. The plugin contacts no remote.
- Any worktree right inside `<repository>.worktrees` counts as made here, also one you made there by hand.
- Git may run hooks of the repository, such as `post-checkout`, when a worktree is made.

## Develop

```sh
npm install --ignore-scripts
npm run link
npm run check
npm test
```

The page test needs Chrome or Chromium; `CHROMIUM_BIN` names one it does not find by itself. `PI_ROAM_SHOTS` names the
folder its screenshots go to.
