# Non-dpkg programs in the pinned Debian guest

This evidence is separate from the [Debian-package source inventory](debian-sources.md). These two programs are added to the guest outside dpkg by the [exact unkernel build inputs](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/guest/distro/debian/pins.sh). The audit read the ELF files from the pinned EROFS image using dump.erofs, without running the guest. This is a binary/source identity check; it is not an approval to distribute.

## wlandr

- Installed path: `/usr/lib/kw/wlandr`. Its ELF SHA-256 is `a5c857b3c7816cc4ef51d5c850de8226b71036d2481da6adc3656d5a3ba2a172`.
- The exact [link-only ARM64 release tarball](https://github.com/pithings/wland/releases/download/v0.1.0-261208-e72f4c9/wlandr-link-linux-arm64.tar.gz) matches the pinned SHA-256 `eacd7d46be71dc0631159e0c95a999e6e480c795a42dacad14503b24dccf6916`. Its extracted `wlandr` matches the guest ELF byte-for-byte.
- The tag resolves to `e72f4c9c7577b7549a80096d028f5d255aa86df0`. The downloaded [tag source archive](https://codeload.github.com/pithings/wland/tar.gz/refs/tags/v0.1.0-261208-e72f4c9) had SHA-256 `d8045697a23f8daa6819349cc14520fb39ae12d7c8e78be2bef9bf04c4c7030a`. Its original [license and scope](https://github.com/pithings/wland/blob/e72f4c9c7577b7549a80096d028f5d255aa86df0/LICENSE) identify the Zig code and wlandr as MPL-2.0, with MIT and separate upstream protocol terms elsewhere.
- The [exact release workflow](https://github.com/pithings/wland/blob/e72f4c9c7577b7549a80096d028f5d255aa86df0/.github/workflows/release.yml) uses Zig 0.16.0. `build.zig` includes the `release` target for the static ARM64 link-only `ReleaseSmall` build. Rebuilding the ELF was not part of this audit.

## xwayland-satellite

- Installed path: `/usr/lib/kw/xwayland-satellite`. Its ELF SHA-256 is `6ca4f99e815131caa2c4415e7089390ead7f944a2e60318e895b92215a759c70`.
- The exact [Fedora 43 ARM64 binary RPM](https://kojipkgs.fedoraproject.org/packages/xwayland-satellite/0.8.3/1.fc43/aarch64/xwayland-satellite-0.8.3-1.fc43.aarch64.rpm) matches the pin `0ddf1e8d5071d54d3edc407a5d9f855a784625c46b6ba7a74f8062f8ac7cf0ea`. Its extracted `/usr/bin/xwayland-satellite` matches the guest ELF byte-for-byte.
- The RPM header identifies `xwayland-satellite-0.8.3-1.fc43.src.rpm`. The exact [Koji source RPM](https://kojipkgs.fedoraproject.org/packages/xwayland-satellite/0.8.3/1.fc43/src/xwayland-satellite-0.8.3-1.fc43.src.rpm) was available with SHA-256 `f3c094b87e8d6b802c02a11b62252eb9fd52a85cd05aba8dcc9476d7adf631f3`. Its payload contains the upstream source, the vendored Rust crates archive, the vendor script, the Fedora patch, and the build spec. The vendor archive SHA-256 is `87c3507cf7110e803164e12694a405b61822fbdb8bcd0c643470ccc22322fb54`.
- The main project's source is MPL-2.0, but the binary RPM declares additional bundled dependency licenses. Its original notices and related obligations require a separate review; neither project should be represented as an MIT component of this VSIX.
