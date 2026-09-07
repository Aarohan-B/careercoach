import { chatComplete, describeHfError } from "@/lib/hf";

export async function POST(request: Request) {
  const { occupation, mode } = await request.json();

  if (!occupation || typeof occupation !== "string" || !occupation.trim()) {
    return Response.json({ error: "Occupation is required." }, { status: 400 });
  }

  try {
    const prompt = `You are a professional hiring manager conducting a technical job interview for a candidate applying for the position of: '${occupation}'. Ask the very first interview question. Keep it concise.${
      mode === "fast"
        ? " This is a rapid-fire round — keep the question under 20 words so it can be read in a few seconds."
        : ""
    }

Respond with only the question text itself — no preamble, labels, or commentary.`;
    const question = await chatComplete(prompt, 200);
    return Response.json({ question });
  } catch (error) {
    console.error(error, (error as { httpResponse?: { body?: unknown } })?.httpResponse?.body);
    const { status, message } = describeHfError(
      error,
      "Failed to generate the first question."
    );
    return Response.json({ error: message }, { status });
  }
}
