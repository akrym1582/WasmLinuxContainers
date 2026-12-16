# Combined browser VSIX release verification

The project has only one public distribution candidate: the combined browser-workspace VSIX. The old terminal-only release path cannot authorize it. There are three distinct workflows:

- **Verify browser VSIX candidate** builds the normal candidate and prints the normalized VSIX SHA-256. It does not claim the bundled software is cleared for redistribution.
- **Verify reviewed browser release payload** runs only on `main`, requires a committed browser-specific redistribution record, and reconstructs and verifies the exact candidate and source payloads. It never uploads, tags, drafts, or publishes anything.
- **Publish reviewed browser VSIX to GitHub Releases** is the separate, explicit write path. It requires the maintainers to enter the exact reviewed version tag. The read-only preflight rejects a missing record, a mismatched tag, or a missing reviewer rule before GitHub can schedule a protected job. The protected read-only build job is the **one environment approval**, before anything is transferred. It rechecks and transfers only the three fully verified files. The dependent write-scoped job cannot start without that approved job succeeding; it independently revalidates the reviewer rule, current main, exact tag, source instructions, and payload before making the release public. It never runs the package build or downloads source inputs. Marketplace is not involved.

## Review inputs

The release record is not checked in until the review is completed. Do not generate an approval just by hashing files or use the old standard-VSIX record. The separate record should name the immutable main-branch source commit reviewed for release; it is not embedded in the VSIX, so adding it does not change the candidate.

| Input                                 | Contents                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `release/browser-redistribution.json` | Format `wlc-browser-redistribution-v1`, `sourceCommit` (40 lowercase hex characters), release `version`, `evidence` map of file paths to SHA-256, and `assets` map of the three filenames below to `size` in bytes and `sha256`. The gate checks the closed sets of keys.                                                                                                                |
| `release/CORRESPONDING-SOURCE.md`     | Reviewed, user-facing component licenses and corresponding-source instructions, including how to obtain and rebuild the exact distributed software. The same file must be inside the finished VSIX and is used as the GitHub release notes. It must link in Markdown to both exact HTTPS source asset URLs for this repository, tag, and archive names (not a latest or temporary link). |
| `release/browser-source-inputs.json`  | Reviewed non-Debian source manifest, format `wlc-other-source-inputs-v1`, with one or more `files` per required component. Each entry has `component`, `filename`, `url` (approved HTTPS upstream), `size`, and `sha256`. The gate validates shape, component coverage, and exact downloaded bytes. This is not an automated legal conclusion.                                           |
| Other hashed evidence                 | `LICENSE`, `THIRD-PARTY-NOTICES.md`, the Debian audit inventory, root and Web npm locks, React-starter lock, and browser Docker package pins.                                                                                                                                                                                                                                            |

The Git package lock (`web/git-debs.lock`) is also hashed. The Redox source host is restricted to the two audited, commit-pinned Seahash archive URLs.

The prepare process uses the verified checkout's own package version, the same Linux build inputs as Browser CI, normalized ZIP metadata, and normalized TAR metadata for the corresponding-source artifacts. These are the only acceptable payload names for version `X.Y.Z`:

- `wasm-linux-containers-browser-X.Y.Z.vsix`
- `wasm-linux-containers-debian-sources-X.Y.Z.tar.gz`
- `wasm-linux-containers-other-sources-X.Y.Z.tar.gz`

The verification tool rejects missing, extra, changed, or ambiguously named payloads. Local repeated builds at PR #19 produced identical nested archives and identical normalized VSIX bytes in one Linux environment. Do not assume byte-for-byte identity across hosted runners or future toolchain updates; the exact release digest check is mandatory.

## Before dispatching the publisher

1. Complete the notices and source review of every bundled component. For dependencies declared through a toolchain or outer package, account for the portions actually included in the distributed binary. Missing notices or corresponding sources must stop the release.
2. Verify the exact candidate and source bundles. Associate the public source delivery location and instructions with that same version. Keep third-party source bundles separate from the VSIX.
3. Preconfigure GitHub's `browser-release` environment with an appropriate nonempty **Required reviewers** rule and restrict deployments to `main`. Disable administrator bypass where available. The workflow checks the reviewer rule through the GitHub API; an unknown, missing, or empty rule does not count as protected. After the reviewed record is on `main`, explicitly enter the corresponding tag in the publishing action. Do not use a public workflow artifact upload to obtain pre-approval review copies.
4. The publisher never moves an existing tag or replaces assets. A retry may finish a matching draft or verify the same already-published release. Any different asset, unrelated draft, missing reviewed inputs, or changed main stops the action. It then checks anonymous range downloads and declared sizes for the VSIX and both exact source links; a post-publication verification failure is reported instead of deleting or silently modifying the release.
5. Treat Marketplace as a separate target. Check the current upload-size limits, terms, and publisher setup for the actual combined VSIX before enabling it.
