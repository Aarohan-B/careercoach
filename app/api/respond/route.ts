import { chatComplete, describeHfError, transcribeAudio } from "@/lib/hf";
import {
  AnswerFeedback,
  countFillers,
  parseAnswerFeedback,
} from "@/lib/feedback";
import { parseLooseJson } from "@/lib/json";
import {
  gradeFromTotal,
  MAX_DIMENSION_SCORE,
  MAX_SCORE,
  parseScores,
  rubricPromptBlock,
  RubricScore,
  SCORE_CALIBRATION,
  totalScore,
} from "@/lib/rubric";

type Turn = {
  question: string;
  answer: string;
  wpm: number;
  feedback?: AnswerFeedback;
};
type Report = {
  grade: string;
  total: number;
  scores: RubricScore[];
  summary: string;
  strengths: string[];
  improvements: string[];
};

function parseReport(raw: string): Report {
  const parsed = parseLooseJson(raw);
  const scores = parseScores(parsed?.scores);
  const total = totalScore(scores);

  const asStrings = (value: unknown) =>
    Array.isArray(value) ? value.map(String) : [];

  return {
    grade: gradeFromTotal(total),
    total,
    scores,
    summary: typeof parsed?.summary === "string" ? parsed.summary : "",
    strengths: asStrings(parsed?.strengths),
    improvements: asStrings(parsed?.improvements),
  };
}

export async function POST(request: Request) {
  const formData = await request.formData();

  const audio = formData.get("audio");
  // DEV ONLY (?dev=1 in the UI): a typed answer stands in for the recording so
  // the flow can be tested without speaking. Delete with the dev panel.
  const typed = formData.get("transcript");
  const typedAnswer = typeof typed === "string" ? typed.trim() : "";

  const occupation = formData.get("occupation");
  const qCount = Number(formData.get("qCount"));
  const currentQuestion = formData.get("currentQuestion");
  const durationSec = Number(formData.get("durationSec"));
  const mode = String(formData.get("mode") || "basic");
  const totalQuestions = Math.min(
    10,
    Math.max(1, Number(formData.get("totalQuestions")) || 5)
  );
  const history: Turn[] = JSON.parse(
    (formData.get("history") as string) || "[]"
  );

  if (!typedAnswer && (!(audio instanceof Blob) || audio.size === 0)) {
    return Response.json({ error: "No audio was recorded." }, { status: 400 });
  }
  if (typeof occupation !== "string" || typeof currentQuestion !== "string") {
    return Response.json({ error: "Missing interview context." }, { status: 400 });
  }

  try {
    const transcript = typedAnswer || (await transcribeAudio(audio as Blob));
    const wordCount = transcript.split(/\s+/).filter(Boolean).length;
    const wpm =
      durationSec > 0 ? Math.round((wordCount / durationSec) * 60) : 0;

    const { fillers, fillerRate } = countFillers(transcript, wordCount);
    const fillerSummary =
      fillers.length > 0
        ? `${fillers.map((f) => `${f.word} x${f.count}`).join(", ")} (${fillerRate}% of words)`
        : "none";

    const feedbackPromise =
      mode === "detailed"
        ? chatComplete(
            `You are an interview coach scoring ONE answer from a candidate for the role: '${occupation}'.

Question: "${currentQuestion}"
Answer transcript: "${transcript}"
Measured delivery: ${wordCount} words over ${Math.round(durationSec)} seconds (${wpm} WPM; the ideal range is 130-160). Filler words: ${fillerSummary}.

Score this answer on each rubric dimension from 1 to ${MAX_DIMENSION_SCORE}:
${rubricPromptBlock()}

${SCORE_CALIBRATION} Judge the answer on its own merits — do not expect a specific storytelling format. Base the delivery score on the measured pace and filler data above.

Respond with ONLY a single valid JSON object — no markdown code fences, no commentary before or after — matching exactly this shape, keeping every note under 25 words:
{
  "scores": {
    "relevance": { "score": 12, "note": "one sentence of evidence from the answer" },
    "structure": { "score": 12, "note": "..." },
    "specificity": { "score": 12, "note": "..." },
    "depth": { "score": 12, "note": "..." },
    "delivery": { "score": 12, "note": "..." }
  },
  "tip": "one specific, actionable sentence the candidate could apply to the very next answer"
}`,
            800
          )
        : null;

    if (qCount >= totalQuestions) {
      const turns = [
        ...history,
        { question: currentQuestion, answer: transcript, wpm },
      ];
      const avgWpm = Math.round(
        turns.reduce((sum, t) => sum + t.wpm, 0) / turns.length
      );

      const reportPrompt = `You are an expert interviewer scoring a candidate for the role: '${occupation}'.

Here is the full interview (question, candidate answer, and speaking pace in WPM):

${JSON.stringify(turns, null, 2)}

Measured delivery across the interview: ${avgWpm} WPM average (the ideal range is 130-160).

Score the candidate overall on each rubric dimension from 1 to ${MAX_DIMENSION_SCORE}:
${rubricPromptBlock()}

${SCORE_CALIBRATION} Judge the answers on their own merits — do not expect a specific storytelling format. Every note must cite evidence from the answers above.

Respond with ONLY a single valid JSON object — no markdown code fences, no commentary before or after — matching exactly this shape:
{
  "scores": {
    "relevance": { "score": 12, "note": "one sentence justifying this score, under 30 words" },
    "structure": { "score": 12, "note": "..." },
    "specificity": { "score": 12, "note": "..." },
    "depth": { "score": 12, "note": "..." },
    "delivery": { "score": 12, "note": "..." }
  },
  "summary": "2-3 sentences on the overall performance",
  "strengths": ["strength 1", "strength 2"],
  "improvements": ["area to improve 1", "area to improve 2"]
}

Do not include a letter grade — it is calculated from your scores out of ${MAX_SCORE}.`;

      const [rawReport, rawFeedback] = await Promise.all([
        chatComplete(reportPrompt, 1100),
        feedbackPromise,
      ]);

      const feedback = rawFeedback
        ? parseAnswerFeedback(rawFeedback, fillers, fillerRate)
        : undefined;

      return Response.json({
        done: true,
        transcript,
        wpm,
        feedback,
        history: [
          ...history,
          { question: currentQuestion, answer: transcript, wpm, feedback },
        ],
        report: parseReport(rawReport),
      });
    }

    const nextQCount = qCount + 1;
    const nextQPrompt = `You are a hiring manager interviewing a candidate for a '${occupation}' role.

Question asked: "${currentQuestion}"
Candidate answer: "${transcript}"

Generate Question ${nextQCount} of ${totalQuestions}. Build naturally upon their previous answer or move to a new relevant topic. Make it a concise, single question.${
      mode === "fast"
        ? " This is a rapid-fire round — keep the question under 20 words so it can be read in a few seconds."
        : ""
    }

Respond with only the question text itself — no preamble, labels, restating the candidate's answer, or commentary.`;

    const [nextQuestion, rawFeedback] = await Promise.all([
      chatComplete(nextQPrompt, 200),
      feedbackPromise,
    ]);

    const feedback = rawFeedback
      ? parseAnswerFeedback(rawFeedback, fillers, fillerRate)
      : undefined;

    return Response.json({
      done: false,
      transcript,
      wpm,
      feedback,
      history: [
        ...history,
        { question: currentQuestion, answer: transcript, wpm, feedback },
      ],
      nextQuestion,
      nextQCount,
    });
  } catch (error) {
    console.error(error, (error as { httpResponse?: { body?: unknown } })?.httpResponse?.body);
    const { status, message } = describeHfError(
      error,
      "Failed to process your answer."
    );
    return Response.json({ error: message }, { status });
  }
}
