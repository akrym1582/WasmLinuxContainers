export const nodeVersion = "24.24.0";

export type RuntimeAsset = {
  target: string;
  archive: string;
  archiveSha256: string;
  binarySha256: string;
  executable: string;
  member?: string;
};

export function assetFor(platform: string, arch: string): RuntimeAsset {
  // Archive checksums: https://nodejs.org/dist/v24.24.0/SHASUMS256.txt.
  // The Linux binary checksum is from bin/node in that verified archive.
  if (arch === "x64" && platform === "win32") {
    const sha =
      "48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e";
    return {
      target: "win-x64",
      archive: "win-x64/node.exe",
      archiveSha256: sha,
      binarySha256: sha,
      executable: "node.exe",
    };
  }
  if (arch === "x64" && platform === "linux")
    return {
      target: "linux-x64",
      archive: `node-v${nodeVersion}-linux-x64.tar.gz`,
      archiveSha256:
        "dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937",
      binarySha256:
        "33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f",
      executable: "node",
      member: `node-v${nodeVersion}-linux-x64/bin/node`,
    };
  throw Error("オフライン版は Windows x64 / Linux x64 に対応しています。");
}
