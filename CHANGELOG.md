# Changelog

## [Unreleased]

- Fixed: for a person who may not make a session in the project, git made the branch and the worktree, and ran the
  repository's hooks, before the refusal took them back. Now git makes nothing.
- Fixed: on a disk that takes `Ren` and `ren` for one name, a worktree could be removed under an agent at work there, when
  its folder's name had changed letter case since the agent's session was made.
- Fixed: a worktree with a very long history of its own (some 20,000 entries in git's log of it) could not be removed.
- Fixed: a folder that could not be made, for one because the disk is full, was said to be there already; the branch names
  `HEAD` and `@`, and a worktree on a branch without a commit, got git's own words in place of a plain refusal.

## [0.1.0]

- First version: a new session in a git worktree, its branch in the title bar, and a removal that names first what it
  deletes. It refuses where it can't name what would be lost: in the middle of a rebase or the like, and with another
  repository inside.
