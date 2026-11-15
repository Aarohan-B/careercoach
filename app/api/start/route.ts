import { chatComplete, describeLlmError, stripWrappingQuotes } from "@/lib/llm";
import { parseMode, wantsShortQuestions } from "@/lib/modes";
import { guardPaidRoute } from "@/lib/api-guard";

export async function POST(request: Request) {
  const refused = await guardPaidRoute("start");
  if (refused) return refused;

  const body = await request.json();
  const occupation = body?.occupation;
  const mode = parseMode(body?.mode);

  if (!occupation || typeof occupation !== "string" || !occupation.trim()) {
    return Response.json({ error: "Occupation is required." }, { status: 400 });
  }

  try {
    // Pinpoint Practice drills one question rather than opening an interview,
    // so it asks for a question worth several minutes of answer, not an opener.
    const prompt =
      mode === "pinpoint"
        ? `You are a professional hiring manager. Write ONE interview question worth drilling for a candidate applying for the position of: '${occupation}'. Pick something substantial that rewards a concrete story with a result — the kind of question candidates answer badly on the first attempt.

Respond with only the question text itself — no preamble, labels, or commentary.`
        : `You are a professional hiring manager conducting a technical job interview for a candidate applying for the position of: '${occupation}'. Ask the very first interview question. Keep it concise.${
            wantsShortQuestions(mode)
              ? " This is a rapid-fire round — keep the question under 20 words so it can be read in a few seconds."
              : ""
          }

Respond with only the question text itself — no preamble, labels, or commentary.`;

    const question = stripWrappingQuotes(await chatComplete(prompt, 200));
    return Response.json({ question });
  } catch (error) {
    console.error(error);
    const { status, message } = describeLlmError(
      error,
      "Failed to generate the first question."
    );
    return Response.json({ error: message }, { status });
  }
}
