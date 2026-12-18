import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { windowsDiagnostic, windowsIoDetail } from "./windows-diagnostic";
import * as v from "vscode";

// Windows Code.exe can run Node successfully with pipes but have no usable
// console handles when started directly as a ConPTY shell.
export class WindowsTerminal implements v.Pseudoterminal {
  private readonly write = new v.EventEmitter<string>();
  private readonly end = new v.EventEmitter<number>();
  readonly onDidWrite = this.write.event;
  readonly onDidClose = this.end.event;
  private child?: ChildProcessWithoutNullStreams;
  private closed = false;
  cleanExit = false;

  constructor(
    private readonly executable: string,
    private readonly args: string[],
    private readonly cwd: string,
    private readonly env: NodeJS.ProcessEnv,
    private readonly docker: boolean,
    private readonly log: v.OutputChannel,
    private readonly connected?: () => void,
  ) {}

  open(size: v.TerminalDimensions | undefined) {
    if (this.closed || this.child) return;
    const env = { ...process.env, ...this.env };
    delete env.NODE_OPTIONS;
    const args = [...this.args];
    if (!this.docker && size)
      args.push("--size", `${size.columns}x${size.rows}`);
    this.write.fire("Debian を起動中…\r\n");
    try {
      const child = spawn(this.executable, args, {
        cwd: this.cwd,
        env,
        windowsHide: true,
      });
      this.child = child;
      child.once("spawn", () => {
        this.connected?.();
        this.log.appendLine("Windows: Debian PID " + child.pid);
      });
      child.once("error", (error) => this.fail(error));
      child.stdin.on("error", (error) => {
        if (!this.closed)
          this.log.appendLine(
            "Windows: 標準入力への書き込み失敗" + windowsIoDetail(error),
          );
      });
      let stderr = "";
      for (const stream of [child.stdout, child.stderr]) {
        stream.setEncoding("utf8");
        stream.on("data", (data: string) => {
          if (stream === child.stderr && !this.docker)
            stderr = (stderr + data).slice(-8192);
          this.write.fire(data);
        });
        stream.on("error", (error) => this.fail(error));
      }
      child.once("close", (code, signal) => {
        if (this.closed) return;
        this.cleanExit = code === 0 && !signal;
        if (!this.cleanExit) {
          if (!this.docker)
            this.log.appendLine("Windows: " + windowsDiagnostic(stderr));
          this.log.appendLine("Windows: Debian 異常終了 " + (signal ?? code));
        }
        this.child = undefined;
        this.end.fire(code ?? 1);
        this.close();
      });
    } catch (error) {
      this.fail(error);
    }
  }

  private fail(error: unknown) {
    if (this.closed) return;
    this.log.appendLine(
      "Windows: Debian の起動または入出力に失敗しました" +
        windowsIoDetail(error),
    );
    this.end.fire(1);
    this.close();
  }

  handleInput(data: string) {
    if (this.child?.stdin.writable) this.child.stdin.write(data);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.child?.kill();
    this.write.dispose();
    this.end.dispose();
  }
}
