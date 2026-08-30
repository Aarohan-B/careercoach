import { chatComplete, transcribeAudio } from "@/lib/hf";
import {
  AnswerFeedback,
  countFillers,
  parseAnswerFeedback,
} from "@/lib/feedback";

type Turn = {
  question: string;
  answer: string;
  wpm: number;
  feedback?: AnswerFeedback;
};
type Report = {
  grade: string;
  contentAssessment: string;
  deliveryAssessment: string;
  strengths: string[];
  improvements: string[];
};

function parseReport(raw: string): Report {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return {
      grade: String(parsed.grade ?? "N/A"),
      contentAssessment: String(parsed.contentAssessment ?? ""),
      deliveryAssessment: String(parsed.deliveryAssessment ?? ""),
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String) : [],
      improvements: Array.isArray(parsed.improvements)
        ? parsed.improvements.map(String)
        : [],
    };
  } catch {
    return {
      grade: "N/A",
      contentAssessment: raw,
      deliveryAssessment: "",
      strengths: [],
      improvements: [],
    };
  }
}

export async function POST(request: Request) {
  const formData = await request.formData();

  const audio = formData.get("audio");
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

  if (!(audio instanceof Blob) || audio.size === 0) {
    return Response.json({ error: "No audio was recorded." }, { status: 400 });
  }
  if (typeof occupation !== "string" || typeof currentQuestion !== "string") {
    return Response.json({ error: "Missing interview context." }, { status: 400 });
  }

  try {
    const transcript = await transcribeAudio(audio);
    const wordCount = transcript.split(/\s+/).filter(Boolean).length;
    const wpm =
      durationSec > 0 ? Math.round((wordCount / durationSec) * 60) : 0;

    const { fillers, fillerRate } = countFillers(transcript, wordCount);

    const feedbackPromise =
      mode === "detailed"
        ? chatComplete(
            `You are an interview coach reviewing one answer from a candidate for the role: '${occupation}'.

Question: "${currentQuestion}"
Answer transcript: "${transcript}"
Answer length: ${wordCount} words spoken over ${Math.round(durationSec)} seconds (${wpm} WPM).
Filler words detected: ${
              fillers.length > 0
                ? fillers.map((f) => `${f.word} x${f.count}`).join(", ")
                : "none"
            }.

Respond with ONLY a single valid JSON object — no markdown code fences, no commentary before or after — matching exactly this shape, keeping every value under 35 words:
{
  "starNote": "1-2 sentences on whether the answer follows the STAR structure (Situation, Task, Action, Result) and which parts are missing or thin",
  "ramblingNote": "1-2 sentences on focus and concision — did the answer stay on the question, or drift and repeat itself?",
  "tip": "one specific, actionable sentence the candidate could apply to the very next answer"
}`,
            600
          )
        : null;

    if (qCount >= totalQuestions) {
      const reportPrompt = `You are an expert interviewer evaluating a candidate for the role: '${occupation}'.
Review the following ${totalQuestions} interview turn${
        totalQuestions === 1 ? "" : "s"
      } (question, candidate answer, and speaking pace in WPM):

${JSON.stringify(
  [...history, { question: currentQuestion, answer: transcript, wpm }],
  null,
  2
)}

Evaluate the candidate and respond with ONLY a single valid JSON object — no markdown code fences, no commentary before or after — matching exactly this shape:
{
  "grade": "one of A+, A, A-, B+, B, B-, C+, C, C-, D+, D, D-, F",
  "contentAssessment": "2-3 sentences evaluating accuracy, STAR method usage, and domain depth",
  "deliveryAssessment": "2-3 sentences evaluating average pacing relative to the ideal 130-160 WPM range",
  "strengths": ["strength 1", "strength 2"],
  "improvements": ["area to improve 1", "area to improve 2"]
}`;

      const [rawReport, rawFeedback] = await Promise.all([
        chatComplete(reportPrompt, 900),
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
    return Response.json(
      { error: "Failed to process your answer." },
      { status: 500 }
    );
  }
}
