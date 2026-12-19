import { performance } from "node:perf_hooks";

const base = "http://127.0.0.1:" + (process.env.TEST_PORT || "3000");
const concurrency = 5;
const samples = [];
let errors = 0;
const start = performance.now();
await Promise.all(Array.from({ length: concurrency }, async () => {
  for (let i = 0; i < 20; i++) {
    const before = performance.now();
    try {
      const path = i % 2 ? "health" : "account";
      const response = await fetch(base + "/api/" + path, { signal: AbortSignal.timeout(5000) });
      const data = await response.json();
      if (!response.ok || (path === "health" ? data.database !== "connected" : data.account !== null)) errors++;
    } catch { errors++; }
    samples.push(performance.now() - before);
  }
}));
samples.sort((a,b) => a-b);
const p95 = Math.ceil(samples[Math.ceil(samples.length * 0.95) - 1]);
console.log(JSON.stringify({ requests: samples.length, concurrency, errors, p95_ms: p95,
  requests_per_second: Math.round(samples.length * 1000 / (performance.now()-start)) }));
if (errors || p95 > 2000) process.exitCode = 1;
