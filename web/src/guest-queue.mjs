// Serialize mutations, preserve each socket's order and allow independent HTTP
// requests to make progress even during a long npm ci or Compose operation.
export class GuestQueue {
  #tails = new Map();
  #tasks = new Map();
  #next = 0;
  #stopping = false;
  cancel(id) {
    this.#tasks.get(id)?.controller.abort();
  }
  enqueue({ id, op, preview, socket, action, last, processId }, run) {
    if (this.#stopping || this.#tasks.has(id)) return;
    const lane =
      op === "tool"
        ? "tool:" + processId
        : op === "dotnet"
          ? action === "stop"
            ? "stop"
            : "dotnet"
          : op === "compose" && action === "load" && !last
            ? "archive"
            : op === "http"
              ? this.#next++ % 6
              : ["open", "send", "close"].includes(op)
                ? preview + ":" + socket
                : "guest";
    const controller = new AbortController();
    this.#tasks.set(id, {
      controller,
      interruptible: lane !== "guest" || ["restore", "compose"].includes(op),
    });
    const job = (this.#tails.get(lane) ?? Promise.resolve())
      .then(() => run(controller.signal))
      .finally(() => {
        this.#tasks.delete(id);
      });
    this.#tails.set(
      lane,
      job.catch(() => {}),
    );
    const tail = this.#tails.get(lane);
    tail.then(() => {
      if (this.#tails.get(lane) === tail) this.#tails.delete(lane);
    });
    return job;
  }
  async stop() {
    this.#stopping = true;
    for (const { controller, interruptible } of this.#tasks.values())
      if (interruptible) controller.abort();
    await Promise.all(this.#tails.values());
  }
}
