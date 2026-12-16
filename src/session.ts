import type { Terminal } from "vscode";
export class Session {
  starting = false;
  terminal?: Terminal;
  begin() {
    if (this.starting || this.terminal) return false;
    this.starting = true;
    return true;
  }
}
export function allowed(
  trusted: boolean,
  remote: string | undefined,
  schemes: string[],
) {
  return trusted && !remote && schemes.length === 1 && schemes[0] === "file";
}
