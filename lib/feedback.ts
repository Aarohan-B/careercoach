import { parseLooseJson } from "./json";
import {
  DIMENSIONS,
  FALLBACK_SCORE,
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

/**
 * Only sounds that are filler wherever they appear. The hedges this list used
 * to carry — "like", "kind of", "sort of", "literally", "obviously" — matched
 * ordinary speech far more often than filler ("I'd like to", "what kind of
 * role", "it looked like"), so they charged Delivery for words the candidate
 * used correctly. Worth knowing too: the ASR model already drops most real
 * disfluencies, so a low count here is partly the transcriber's doing.
 */
const FILLER_PATTERNS: { word: string; pattern: RegExp }[] = [
  { word: "um", pattern: /\bu+m+\b/gi },
  { word: "uh", pattern: /\bu+h+\b/gi },
  // Anchored rather than `e+r+m?`, which counted "err" as a filler.
  { word: "er", pattern: /\b(?:erm+|er)\b/gi },
  { word: "you know", pattern: /\byou know\b/gi },
  { word: "I mean", pattern: /\bi mean\b/gi },
  { word: "basically", pattern: /\bbasically\b/gi },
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
      score: FALLBACK_SCORE,
      note: extractField(raw, d.id),
    })),
    tip: extractField(raw, "tip"),
  };
}
