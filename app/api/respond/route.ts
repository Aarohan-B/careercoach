import { chatComplete, transcribeAudio } from "@/lib/hf";

type Turn = { question: string; answer: string; wpm: number };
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

    const nextHistory = [
      ...history,
      { question: currentQuestion, answer: transcript, wpm },
    ];

    if (qCount >= 5) {
      const feedbackPrompt = `You are an expert interviewer evaluating a candidate for the role: '${occupation}'.
Review the following 5 interview turns (question, candidate answer, and speaking pace in WPM):

${JSON.stringify(nextHistory, null, 2)}

Evaluate the candidate and respond with ONLY a single valid JSON object — no markdown code fences, no commentary before or after — matching exactly this shape:
{
  "grade": "one of A+, A, A-, B+, B, B-, C+, C, C-, D+, D, D-, F",
  "contentAssessment": "2-3 sentences evaluating accuracy, STAR method usage, and domain depth",
  "deliveryAssessment": "2-3 sentences evaluating average pacing relative to the ideal 130-160 WPM range",
  "strengths": ["strength 1", "strength 2"],
  "improvements": ["area to improve 1", "area to improve 2"]
}`;

      const raw = await chatComplete(feedbackPrompt, 900);
      const report = parseReport(raw);
      return Response.json({
        done: true,
        transcript,
        wpm,
        history: nextHistory,
        report,
      });
    }

    const nextQCount = qCount + 1;
    const nextQPrompt = `You are a hiring manager interviewing a candidate for a '${occupation}' role.

Question asked: "${currentQuestion}"
Candidate answer: "${transcript}"

Generate Question ${nextQCount} of 5. Build naturally upon their previous answer or move to a new relevant topic. Make it a concise, single question.

Respond with only the question text itself — no preamble, labels, restating the candidate's answer, or commentary.`;

    const nextQuestion = await chatComplete(nextQPrompt, 200);

    return Response.json({
      done: false,
      transcript,
      wpm,
      history: nextHistory,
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
