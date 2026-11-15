import {
  chatComplete,
  describeLlmError,
  stripWrappingQuotes,
  transcribeAudio,
} from "@/lib/llm";
import {
  AnswerFeedback,
  countFillers,
  parseAnswerFeedback,
} from "@/lib/feedback";
import { parseLooseJson } from "@/lib/json";
import { guardPaidRoute } from "@/lib/api-guard";
import {
  MAX_PROBE_DEPTH,
  parseMode,
  MAX_PINPOINT_TAKES,
  MIN_PINPOINT_TAKES,
  scoresEachAnswer,
  wantsShortQuestions,
} from "@/lib/modes";
import {
  ABSTENTION_RULE,
  CLEAN_FILLER_RATE,
  gradeFromTotal,
  IDEAL_WPM_MAX,
  IDEAL_WPM_MIN,
  MAX_DIMENSION_SCORE,
  parseScores,
  Probe,
  rubricPromptBlock,
  RubricScore,
  scoresJsonShape,
  SCORE_CALIBRATION,
  totalScore,
  weakestProbe,
} from "@/lib/rubric";

/**
 * Pace and filler stated with the thresholds that make them a deduction. A bare
 * WPM number invites the model to invent a target and mark the candidate down
 * against it; the range has to travel with the measurement.
 */
const paceFacts = (wpm: number) =>
  `${wpm} WPM — the comfortable range is ${IDEAL_WPM_MIN}-${IDEAL_WPM_MAX}, and anywhere inside it costs nothing`;

const FILLER_THRESHOLD = `a rate under ${CLEAN_FILLER_RATE}% of words is normal speech and costs nothing`;

type Turn = {
  question: string;
  answer: string;
  wpm: number;
  take?: number;
  probe?: { id: string; name: string } | null;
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
  const refused = await guardPaidRoute("respond");
  if (refused) return refused;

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
  const mode = parseMode(formData.get("mode"));
  const totalQuestions = Math.min(
    10,
    Math.max(1, Number(formData.get("totalQuestions")) || 5)
  );
  // Pinpoint Practice: which attempt at the one question this is, and how many
  // attempts the candidate asked for on the setup screen.
  const take = Math.max(1, Number(formData.get("take")) || 1);
  const totalTakes = Math.min(
    MAX_PINPOINT_TAKES,
    Math.max(
      MIN_PINPOINT_TAKES,
      Number(formData.get("totalTakes")) || MIN_PINPOINT_TAKES
    )
  );
  // Pressure: how many follow-ups the current thread has already spent.
  const probeDepth = Math.max(0, Number(formData.get("probeDepth")) || 0);
  const history: Turn[] = JSON.parse(
    (formData.get("history") as string) || "[]"
  );

  if (!typedAnswer && (!(audio instanceof Blob) || audio.size === 0)) {
    return Response.json({ error: "No audio was recorded." }, { status: 400 });
  }
  if (typeof occupation !== "string" || typeof currentQuestion !== "string") {
    return Response.json({ error: "Missing interview context." }, { status: 400 });
  }

  const isPinpoint = mode === "pinpoint";
  const isPressure = mode === "pressure";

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

    // Pinpoint's later takes answer the same question again, with the earlier
    // coaching in hand — say so, or the scorer reads the repeat as a candidate
    // who ignored the question.
    const retryContext =
      isPinpoint && take > 1
        ? `\nThis is take ${take} of ${totalTakes} at the same question: the candidate has already answered it ${take - 1} time${take > 2 ? "s" : ""}, read your coaching each time, and is trying again. Score this attempt on its own, not against the earlier ones.\n`
        : "";

    const feedbackPromise = scoresEachAnswer(mode)
      ? chatComplete(
          `You are an interview coach scoring ONE answer from a candidate for the role: '${occupation}'.

Question: "${currentQuestion}"
Answer transcript: "${transcript}"
Measured delivery: ${wordCount} words over ${Math.round(durationSec)} seconds, ${paceFacts(wpm)}. Filler words: ${fillerSummary} — ${FILLER_THRESHOLD}.
${retryContext}
Score this answer on each rubric dimension from 1 to ${MAX_DIMENSION_SCORE}:
${rubricPromptBlock()}

${SCORE_CALIBRATION}

${ABSTENTION_RULE}

Judge the answer on its own merits — do not expect a specific storytelling format. Base the delivery score on the measured pace and filler data above.

Respond with ONLY a single valid JSON object — no markdown code fences, no commentary before or after — matching exactly this shape, keeping every note under 25 words:
{
${scoresJsonShape("one sentence of evidence from the answer")},
  "tip": "one specific, actionable sentence the candidate could apply to the very next answer"
}`,
          1200
        )
      : null;

    const finished = isPinpoint ? take >= totalTakes : qCount >= totalQuestions;

    if (finished) {
      const turns = [
        ...history,
        { question: currentQuestion, answer: transcript, wpm, take },
      ];
      const avgWpm = Math.round(
        turns.reduce((sum, t) => sum + t.wpm, 0) / turns.length
      );

      // Pinpoint is one question answered twice, so the transcript is labelled
      // by take and the grade belongs to the final attempt. Every other mode is
      // graded across the whole interview.
      const transcriptBlock = isPinpoint
        ? turns
            .map(
              (t, i) =>
                `Take ${t.take ?? i + 1} (${i === 0 ? "first attempt" : "after coaching"}), ${t.wpm} WPM: "${t.answer}"`
            )
            .join("\n\n")
        : JSON.stringify(turns, null, 2);

      const reportPrompt = `You are an expert interviewer scoring a candidate for the role: '${occupation}'.

${
  isPinpoint
    ? `The candidate drilled a single question, answering it ${turns.length} times with coaching in between.

Question: "${currentQuestion}"

${transcriptBlock}

Score the FINAL take — that is the answer they would give in a real interview now. Use the earlier take only to describe what changed.`
    : `Here is the full interview (question, candidate answer, and speaking pace in WPM):

${transcriptBlock}`
}

Measured delivery across the ${isPinpoint ? "takes" : "interview"}: ${paceFacts(avgWpm)} on average.

Score the candidate overall on each rubric dimension from 1 to ${MAX_DIMENSION_SCORE}:
${rubricPromptBlock()}

${SCORE_CALIBRATION}

${ABSTENTION_RULE}

Judge the answers on their own merits — do not expect a specific storytelling format. Every note must cite evidence from the answers above.

Respond with ONLY a single valid JSON object — no markdown code fences, no commentary before or after — matching exactly this shape:
{
${scoresJsonShape("one sentence justifying this score, under 30 words")},
  "summary": "${
    isPinpoint
      ? "2-3 sentences on the final take and what improved between the takes"
      : "2-3 sentences on the overall performance"
  }",
  "strengths": ["strength 1", "strength 2"],
  "improvements": ["area to improve 1", "area to improve 2"]
}

Do not include a letter grade — it is calculated from the dimensions you scored.`;

      const [rawReport, rawFeedback] = await Promise.all([
        chatComplete(reportPrompt, 1600),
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
          { question: currentQuestion, answer: transcript, wpm, take, feedback },
        ],
        report: parseReport(rawReport),
      });
    }

    // Pinpoint hands the same question back for the next take, so there is no
    // question to generate — only the coaching to wait for.
    if (isPinpoint) {
      const rawFeedback = await feedbackPromise;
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
          { question: currentQuestion, answer: transcript, wpm, take, feedback },
        ],
        nextQuestion: currentQuestion,
        nextQCount: qCount,
        nextTake: take + 1,
      });
    }

    const nextQCount = qCount + 1;
    const shortQuestion = wantsShortQuestions(mode)
      ? " This is a rapid-fire round — keep the question under 20 words so it can be read in a few seconds."
      : "";

    const freshQuestionPrompt = (answer: string) =>
      `You are a hiring manager interviewing a candidate for a '${occupation}' role.

Question asked: "${currentQuestion}"
Candidate answer: "${answer}"

Generate Question ${nextQCount} of ${totalQuestions}. Build naturally upon their previous answer or move to a new relevant topic. Make it a concise, single question.${shortQuestion}

Respond with only the question text itself — no preamble, labels, restating the candidate's answer, or commentary.`;

    // Pressure mode aims the follow-up at the weakest area of the answer, so
    // the question has to wait on the scores instead of running beside them.
    if (isPressure) {
      const rawFeedback = await feedbackPromise;
      const feedback = rawFeedback
        ? parseAnswerFeedback(rawFeedback, fillers, fillerRate)
        : undefined;

      const probe: Probe | null =
        feedback && probeDepth < MAX_PROBE_DEPTH
          ? weakestProbe(feedback.scores)
          : null;

      const probePrompt = probe
        ? `You are a hiring manager interviewing a candidate for a '${occupation}' role, and you are not satisfied with the answer you just got.

Question you asked: "${currentQuestion}"
Candidate answer: "${transcript}"

The answer was weakest on ${probe.name}. Ask ONE follow-up question on the same topic that presses them to ${probe.probe}. Refer to something concrete they actually said, so it reads as a real interviewer digging rather than a new question. Stay courteous but do not let the gap slide, and do not tell them which area they scored poorly on.

Respond with only the question text itself — no preamble, labels, or commentary.`
        : freshQuestionPrompt(transcript);

      const nextQuestion = stripWrappingQuotes(
        await chatComplete(probePrompt, 200)
      );

      return Response.json({
        done: false,
        transcript,
        wpm,
        feedback,
        history: [
          ...history,
          {
            question: currentQuestion,
            answer: transcript,
            wpm,
            probe: probe && { id: probe.id, name: probe.name },
            feedback,
          },
        ],
        nextQuestion,
        nextQCount,
        probe: probe && { id: probe.id, name: probe.name },
        nextProbeDepth: probe ? probeDepth + 1 : 0,
      });
    }

    const [rawNextQuestion, rawFeedback] = await Promise.all([
      chatComplete(freshQuestionPrompt(transcript), 200),
      feedbackPromise,
    ]);
    const nextQuestion = stripWrappingQuotes(rawNextQuestion);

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
    console.error(error);
    const { status, message } = describeLlmError(
      error,
      "Failed to process your answer."
    );
    return Response.json({ error: message }, { status });
  }
}
