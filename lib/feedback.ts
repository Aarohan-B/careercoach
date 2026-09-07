import { parseLooseJson } from "./json";
import {
  DIMENSIONS,
  NEUTRAL_SCORE,
  parseScores,
  RubricScore,
} from "./rubric";

export type FillerHit = { word: string; count: number };

export type AnswerFeedback = {
  fillers: FillerHit[];
  fillerRate: number;
  scores: RubricScore[];
  tip: string;
};

const FILLER_PATTERNS: { word: string; pattern: RegExp }[] = [
  { word: "um", pattern: /\bu+m+\b/gi },
  { word: "uh", pattern: /\bu+h+\b/gi },
  { word: "er", pattern: /\be+r+m?\b/gi },
  { word: "like", pattern: /\blike\b/gi },
  { word: "you know", pattern: /\byou know\b/gi },
  { word: "I mean", pattern: /\bi mean\b/gi },
  { word: "sort of", pattern: /\bsort of\b/gi },
  { word: "kind of", pattern: /\bkind of\b/gi },
  { word: "basically", pattern: /\bbasically\b/gi },
  { word: "literally", pattern: /\bliterally\b/gi },
  { word: "obviously", pattern: /\bobviously\b/gi },
];

export function countFillers(transcript: string, wordCount: number) {
  const fillers = FILLER_PATTERNS.map(({ word, pattern }) => ({
    word,
    count: transcript.match(pattern)?.length ?? 0,
  }))
    .filter((hit) => hit.count > 0)
    .sort((a, b) => b.count - a.count);

  const total = fillers.reduce((sum, hit) => sum + hit.count, 0);
  const fillerRate =
    wordCount > 0 ? Math.round((total / wordCount) * 1000) / 10 : 0;

  return { fillers, fillerRate };
}

// The model can stop mid-JSON, so fall back to pulling each field out on its own.
function extractField(raw: string, key: string) {
  const match = raw.match(
    new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`)
  );
  return match ? match[1].replace(/\\"/g, '"').replace(/\\n/g, " ").trim() : "";
}

export function parseAnswerFeedback(
  raw: string,
  fillers: FillerHit[],
  fillerRate: number
): AnswerFeedback {
  const parsed = parseLooseJson(raw);

  if (parsed) {
    return {
      fillers,
      fillerRate,
      scores: parseScores(parsed.scores),
      tip: typeof parsed.tip === "string" ? parsed.tip : "",
    };
  }

  // Truncated response: salvage whatever individual fields survived.
  return {
    fillers,
    fillerRate,
    scores: DIMENSIONS.map((d) => ({
      id: d.id,
      score: NEUTRAL_SCORE,
      note: extractField(raw, d.id),
    })),
    tip: extractField(raw, "tip"),
  };
}
