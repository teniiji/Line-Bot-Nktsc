// Server-Timing for a slow route: how long each stage took, readable in the
// browser's DevTools (Network › the request › Timing) without access to the
// server's logs. Added for GET /api/statement-rounds/[id], which took ~8s on
// the พ.ย. 2569 round with nothing to say where the time went.
//
// Each mark measures the time since the previous one, so stages read as a
// breakdown that adds up to the total rather than a running clock.

export interface ServerTimer {
  mark(name: string): void;
  header(): string;
  totalMs(): number;
  summary(): string;
}

// Server-Timing metric names must be HTTP tokens — no spaces or punctuation
// beyond these. Keeps a careless label from breaking the header.
const toToken = (name: string) => name.replace(/[^A-Za-z0-9_-]/g, "_") || "step";

export function createServerTimer(): ServerTimer {
  const start = performance.now();
  let last = start;
  const marks: { name: string; ms: number }[] = [];

  return {
    mark(name) {
      const now = performance.now();
      marks.push({ name: toToken(name), ms: now - last });
      last = now;
    },
    header() {
      return [
        ...marks.map((m) => `${m.name};dur=${m.ms.toFixed(1)}`),
        `total;dur=${(last - start).toFixed(1)}`,
      ].join(", ");
    },
    totalMs() {
      return last - start;
    },
    summary() {
      return marks.map((m) => `${m.name}=${Math.round(m.ms)}ms`).join(" ");
    },
  };
}
