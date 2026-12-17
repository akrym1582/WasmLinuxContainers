# Recover files from Open Browser Workspace

[日本語](browser-recovery.ja.md)

**Keep the original browser profile and site data until you have verified a separate copy.** The desktop command still works as before. Its Debian disk lives in the browser's origin private file system (OPFS). Desktop **Start Linux**, a VS Code folder and **Open Debian Folder** on vscode.dev do not open that disk. There is no built-in project export or automatic transfer.

## Find the original disk

1. If the tab is open, use it. Copy unsaved edits before reloading. Save files and rescue temporary container files and database dumps to persistent storage before stopping anything. A copy inside the same guest still needs an independent backup.
2. Otherwise use the trusted desktop installation's **Wasm Linux Containers: Open Browser Workspace** with the original browser and profile. Verify the exact address `http://127.0.0.1:41724/`. A different port, `localhost` or a private window can show an empty disk. Never serve unrelated code on this origin. If another tab holds the lock, return to it.
3. Uncheck **Enable outbound relay for this boot** before **Start Debian** for offline inspection. In the Debian shell run `ls -la /home/user/workspace` and check other directories you used. The editor list is incomplete. If files look missing, stop making changes and check the profile, origin and original tab. Do not reset storage. Cleared or evicted data may already be lost.

## Decide what to copy

In each trusted repository, inspect locally before connecting to any remote.

```sh
git status -sb --ignored --untracked-files=all
git branch -vv
git log --oneline --branches --not --remotes
git stash list
git tag --list
```

- **Committed history.** Remote-tracking refs can be stale. Verify the destination and review the entire outgoing history for secrets. Only if authorized, use your established trusted Git connection to push selected branches or tags. Verify commit IDs against an independent fresh clone. Check detached commits, submodules and Git LFS objects separately.
- **Local work.** A branch push omits staged and unstaged edits, untracked and ignored files, stashes and files outside the repository. Review `git diff` and `git diff --cached` privately. Commit only intended shareable changes. Never bulk-add credentials, private data or dumps just to move them.
- **Small local files.** Copy visible text to a new protected local file. For a tiny non-sensitive regular file, run `sha256sum -- ./raw.bin` and `base64 -- ./raw.bin` in Debian. Copy only the encoded lines into a new local `raw.b64`. In an empty private directory on a separate Linux system run `base64 -d raw.b64 > recovered.bin` then `sha256sum recovered.bin`. Require an exact match. Base64 provides no secrecy and preserves no file metadata. Avoid online decoders and shared clipboards.
- **Anything you cannot verify.** For large trees, sensitive files, links, permissions or databases, keep the original profile and launcher available. If no approved backup route exists, defer migration until a trusted local export and restore path is available. Record missing file types and sizes without sharing contents. A guest archive alone can disappear with OPFS.

Open the independent copy and check the files, history and any database restore in an isolated destination. Use **Stop Debian** and wait for the saved-files confirmation before closing the browser or the VS Code window that opened it. Keep the original while validating the destination.

## Choose a destination

A verified host checkout can be opened in desktop VS Code. Check **Start Linux** on your system before relying on its `/work` mount. Experimental vscode.dev has separate storage. Local Git and public GitHub snapshots do not provide regular Git transport, preserve imported repository history or replace Azure Repos. Authenticated snapshot updates remain unverified. It has no general guest TCP, LAN database connection, SSH or equivalent outbound relay. Internal Compose networking and browser previews cannot supply these. Keep the [existing workspace and its restricted relay](../web/README.md#optional-outbound-relay-for-local-development) if you depend on those routes. Do not expose the relay publicly.

## Before considering removal

Keep the launcher, origin, disk access and relay until all checks pass.

- Offer a trusted same-origin recovery path and a notice period. Verify independent export and restore of unpushed history, dirty trees, hidden and binary files, metadata and database backups, including interrupted transfers and rollback.
- Verify the installed desktop fallback on Windows and Linux with repeated starts, a visible usable prompt and correct file access. Test the intended web destination separately.
- Verify supported alternatives for required Git providers, relay and LAN database workflows, or retain an accessible compatibility path. Require a separate removal decision. Never clear site data as part of retirement.

**Scope of the check.** In disposable Linux Chromium 156 with the relay off, a new repository, a local bare remote and a sibling binary survived **Stop Debian** and browser relaunch on the same profile and origin. A push and fresh clone contained the local commit. The later edit, untracked file and ignored dotfile remained only in the original tree. A four-byte file decoded outside the browser matched its SHA-256. The bare remote shared the guest disk. This exercised Git semantics only, without external authentication or a full backup.
