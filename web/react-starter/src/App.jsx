import React, { useState } from "react";

export default function App() {
  const [count, setCount] = useState(0);
  return (
    <main>
      <h1>React runs inside browser Debian</h1>
      <p>Edit src/App.jsx or src/style.css, then save and rebuild.</p>
      <button onClick={() => setCount(count + 1)}>Count: {count}</button>
    </main>
  );
}
