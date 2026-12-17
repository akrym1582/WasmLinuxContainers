# Browser C# member lookup distribution inputs

This is a reconstruction record for review. It confers no redistribution approval. The VSIX directory is `extension/out/browser-web/roslyn/`. [The inventory](roslyn-assets.json) identifies each output by name, size, SHA-256, original package member and input SHA-256. Each package has an official download URL, SHA-256 of the complete signed archive, author and repository certificate fingerprints (in that order), license expression and nuspec repository revision. `buildOnly` excludes notice copies. The SDK, guest tools, user assemblies, NuGet archives and analyzers are not VSIX payloads.

## Verified inputs

- Build host Linux x64, [SDK 10.0.405](https://github.com/dotnet/dotnet/tree/13555f31c663b9fca05fc48a172e8be68c334d5c). The SDK's `sdk/10.0.405/.version` agrees with dotnet/dotnet tag v10.0.405. [Official metadata](https://builds.dotnet.microsoft.com/dotnet/release-metadata/10.0/releases.json), release 10.0.16, SDK linux-x64 SHA-512 `04194d97c08e371b9a91fa0617ad23dc6b228d3f7c776201c01af1433d569f95f3f30c88c6617c3bbc70f54eb8b4c4333a8b02bdb3ec80fb684dce54e2a37da5` matched the downloaded tarball. The channel index can change.
- [Runtime and WebAssembly pack 10.0.16](https://github.com/dotnet/dotnet/tree/70751fcf866e05a69b085a8d9e233b5da81aef80). The five NuGet.org downloads matched the build cache. All five passed `dotnet nuget verify --all`. NuGet package content hashes in the lock file and whole archive hashes measure different things. The runtime archive has an additional SHA-512 pin in `scripts/stage-roslyn.mts`.
- [Roslyn 5.0.0](https://github.com/dotnet/roslyn/tree/6c4a46a31302167b425d5e0a31ea83c9a9aa1d09) Common and CSharp each supply one net9.0 library and 13 localized resource assemblies. Both RTFs include the compiler platform MIT grant and copyright. [Analyzers 3.11.0](https://github.com/dotnet/roslyn-analyzers/tree/f2384e61845314d0e8ad74cc0fe67d1bd4e9f102) is a transitive build dependency only.
- 201 Webcil modules reconstruct byte for byte using the signed pack's converter, including 172 framework assemblies, 28 compiler assemblies and one local BrowserMembers.dll. The native WASM, native JS and runtime JS are exact copies. For dotnet.js, removing the bundler marker and substituting the SDK's inline boot JSON reproduces the output. The script checks JSON syntax and pins the resulting bytes, without independently generating the boot JSON. The application DLL is built from the four inputs copied by stage-roslyn. The separate Worker and bridge are repository code.
- Five unmodified upstream notices and eight supplemental texts bring the inventory to 218 files. The runtime and pack notices are umbrella notices. See `runtimeNoticeLines` for an index of named sections, including Mono, W3C, ISO, RFCs, Brotli, native compression, numeric algorithms, LLVM, unwind and JavaScript components. Keep both originals including references, disclaimers, article credits and any sections not captured by the index. A notice alone does not establish that a component is linked.

## Native attribution and remaining scope

Supplemental texts in `web/roslyn/notices` are copied to `notices/` in the payload. Upstream line endings and trailing whitespace were normalized.

- [Runtime dependency manifest](https://github.com/dotnet/dotnet/blob/70751fcf866e05a69b085a8d9e233b5da81aef80/src/runtime/eng/Version.Details.xml) pins [ICU.txt](https://github.com/dotnet/icu/blob/58e2e000169550ff39d0aaae7e105377279e9b75/icu/icu4c/LICENSE) and the [Unicode and TimeZone sections](https://github.com/dotnet/runtime-assets/blob/e313eab87dacb89342dea95fafc13ff50c0c8be9/THIRD-PARTY-NOTICES.TXT) in TimeZone.txt. The application uses invariant globalization and ships no separate ICU .dat file. The package's native symbol map still contains ICU and dlmalloc. The WASM includes icudt68l and an ICU 68.2.0.9 build path. Keep the full ICU text including libtabe, IPADIC/ICOT no-warranty terms, Lao and Burmese dictionaries, tz and double-conversion. No evidence of shipping tz utility source files. [zlib-ng.txt](https://github.com/dotnet/dotnet/blob/70751fcf866e05a69b085a8d9e233b5da81aef80/src/runtime/src/native/external/zlib-ng/LICENSE.md) supplements the runtime's zlib notice. No native modifications.
- [Runtime build versions](https://github.com/dotnet/dotnet/blob/70751fcf866e05a69b085a8d9e233b5da81aef80/src/runtime/eng/Versions.props) and src/emsdk/eng/Versions.props identify Emscripten 3.1.56. [Upstream tag](https://github.com/emscripten-core/emscripten/tree/cf90417346b78455089e64eb909d71d091ecc055) supplies LICENSE (Emscripten.txt including MIT/UIUC and Node portions), system/lib/libc/musl/COPYRIGHT (musl.txt with individual credits) and system/lib/{libcxx,libcxxabi,compiler-rt}/LICENSE.TXT (corresponding .txt files). Preserve Apache 2.0 and LLVM exceptions including the embedded-object provision even where the exception might apply. The upstream system/lib/dlmalloc.c describes the allocator as public domain.
- The reviewed licenses require retaining applicable copyrights, permission terms, warranties/disclaimers, attributions and modification information. No new requirement to ship relinkable objects or corresponding source was identified in those texts for these binary transformations. The signed Mono native WASM lacks a per-object build manifest proving exactly which sysroot patches, static library objects or ICU dictionary subsets survived linking. The Emscripten tag establishes a notice source, not proof of a source rebuild. If object-level evidence is required, obtain the original runtime link map/build provenance before approval. Do not apply this conclusion to the separate Debian, kernel or unkernel payloads. Their existing source obligations and release gates still apply.

## Repeat the reconstruction

Use a clean temporary directory outside the checkout and the pinned SDK on PATH. From the repository root, after npm ci, run the following with the five files downloaded from the inventory URLs into the temporary directory. Use trusted signed inputs only.

```sh
export VERIFY_DIR="$(mktemp -d)"
python3 - <<'PY'
import json, os, pathlib, subprocess
for key, row in json.load(open("docs/audit/roslyn-assets.json"))["packages"].items():
    path = pathlib.Path(os.environ["VERIFY_DIR"]) / (key + ".nupkg")
    subprocess.run(["curl", "-fsSL", "--proto", "=https", "--proto-redir", "=https", "-o", path, row["url"]], check=True)
PY
mkdir "$VERIFY_DIR/build" "$VERIFY_DIR/app"
node --input-type=module -e 'import {stageRoslyn} from "./scripts/stage-roslyn.mts"; const d = process.env.VERIFY_DIR; await stageRoslyn(process.cwd(), d+"/build", d+"/app")'
python3 scripts/audit-roslyn.py "$VERIFY_DIR" "$VERIFY_DIR/app/roslyn" "$VERIFY_DIR/build/.members/bin/Release/net10.0/BrowserMembers.dll" > "$VERIFY_DIR/actual.json"
cmp docs/audit/roslyn-assets.json "$VERIFY_DIR/actual.json"
```

After normal combined packaging, run `python3 scripts/verify-browser-vsix.py wasm-linux-containers-browser.vsix`. An additional file or changed byte in the Roslyn directory fails verification independently of builder provenance. The redistribution gate binds the inventory, audit and verification code. Update evidence only after reviewing the change.

## Notice cross-check for the 0.0.9 candidate

The runtime and WebAssembly pack each include the same THIRD-PARTY-NOTICES.TXT (SHA-256 `3f444ebe8821cd7f1ed6c574ac29fff8c5b13424da97f9b72894812b5c390d46`). Retain the originals, including the four-clause Apple header notice. It requires the following acknowledgment in advertising mentioning features or use of that software.

> This product includes software developed by the University of California, Berkeley and its contributors.

The Marketplace description does not advertise Apple header functionality. The acknowledgment quotes the notice and does not establish inclusion of those headers in the browser binary. Do not imply endorsement. Preserve the NIST attribution, W3C and RFC terms, and original disclaimers as well. The input digest record identifies the reviewed files for the release checks. It makes no representation of upstream certification or legal sign-off.
