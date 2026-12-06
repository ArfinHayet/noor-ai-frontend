import type { ChunkResult, Gap, Segment } from "./types";

export type TranscriptLine = { kind: "segment"; segment: Segment } | { kind: "gap"; gap: Gap };

function appendResult(lines: Map<string, TranscriptLine>, result: ChunkResult, includeSilence: boolean) {
  for (const segment of result.segments) lines.set(segment.id, { kind: "segment", segment });
  for (const gap of result.gaps ?? []) {
    if (includeSilence || gap.reason !== "silence") lines.set(`gap-${gap.firstSequence}`, { kind: "gap", gap });
  }
}

export function applyResult(current: Map<string, TranscriptLine>, result: ChunkResult) {
  const next = new Map(current);
  appendResult(next, result, false);
  return next;
}

export function closeUnresolved(current: Map<string, TranscriptLine>, id?: string) {
  return new Map(Array.from(current, ([key, line]): [string, TranscriptLine] => {
    if (line.kind === "segment" && (key === id || line.segment.status === "provisional")) {
      return [key, { kind: "segment", segment: { ...line.segment, status: "unclear" } }];
    }
    return [key, line];
  }));
}

export function orderedTranscript(results: ChunkResult[], finished: boolean) {
  const lines = new Map<string, TranscriptLine>();
  for (const result of results) appendResult(lines, result, true);
  const start = (line: TranscriptLine) => line.kind === "segment" ? line.segment.startTimeMs : line.gap.startTimeMs;
  return [...(finished ? closeUnresolved(lines) : lines).values()].sort((left, right) => start(left) - start(right));
}

export function formatTime(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
