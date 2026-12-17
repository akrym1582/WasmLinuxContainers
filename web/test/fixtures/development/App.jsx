import React from "react";
export default function App() {
  const [n, set] = React.useState(0);
  const [stored, show] = React.useState("");
  async function save() {
    const value = crypto.randomUUID();
    const write = await fetch("/api", { method: "POST", body: value });
    if (!write.ok) throw Error("Write failed");
    const read = await (await fetch("/api")).text();
    show(read.includes(value) ? value : "Read failed");
  }
  return (
    <>
      <button onClick={() => set(n + 1)}>Test {n}</button>
      <button onClick={save}>Save</button>
      <output>{stored}</output>
    </>
  );
}
