import OpenAI, { toFile } from "openai";

const CHAT_MODEL = process.env.OPENAI_CHAT_MODEL || "gpt-5.1";
const ASR_MODEL = process.env.OPENAI_ASR_MODEL || "whisper-1";

/**
 * Scoring is the job this app lives on, and gpt-4o-mini was bad at it in a
 * specific way: asked for a number on a scale it parks near the middle and
 * stays there, whatever the rubric says. A stronger model moves the scores more
 * than any rubric wording does.
 *
 * The cost is that GPT-5 and the o-series think before they answer, which
 * changes two things about every call below. Hidden reasoning is billed against
 * the same `max_completion_tokens` budget as the reply, so a budget sized for
 * the reply alone comes back empty; and `reasoning_effort` is the only lever on
 * that spend, while older chat models reject the parameter outright.
 */
const REASONS = /^(?:gpt-5|o\d)/.test(CHAT_MODEL);

type Effort = "minimal" | "low" | "medium" | "high";
const EFFORTS: Effort[] = ["minimal", "low", "medium", "high"];
const envEffort = process.env.OPENAI_REASONING_EFFORT as Effort | undefined;

/**
 * Low, not off: enough thinking to hold a calibration in mind while scoring,
 * not enough to keep a candidate waiting between questions.
 */
const REASONING_EFFORT: Effort =
  envEffort && EFFORTS.includes(envEffort) ? envEffort : "low";

/** Budget for the thinking, on top of whatever the reply itself needs. */
const REASONING_HEADROOM = 2000;

function getClient() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Missing OPENAI_API_KEY environment variable. Set it to an OpenAI API key."
    );
  }
  return new OpenAI({ apiKey });
}

export async function chatComplete(prompt: string, maxTokens: number) {
  const client = getClient();
  const response = await client.chat.completions.create({
    model: CHAT_MODEL,
    messages: [{ role: "system", content: prompt }],
    max_completion_tokens: REASONS ? maxTokens + REASONING_HEADROOM : maxTokens,
    ...(REASONS ? { reasoning_effort: REASONING_EFFORT } : {}),
  });

  const choice = response.choices[0];
  const content = choice?.message?.content;
  if (!content) {
    // A reasoning model that spends its whole budget thinking returns a
    // well-formed response with an empty message, which is otherwise
    // indistinguishable from the provider simply failing.
    throw new Error(
      choice?.finish_reason === "length"
        ? `${CHAT_MODEL} used its whole token budget before writing a reply — raise REASONING_HEADROOM or lower OPENAI_REASONING_EFFORT.`
        : "No content returned from the language model."
    );
  }
  return content.trim();
}

/**
 * Models wrap a one-line answer in quotes even when told not to, and left in
 * they render as part of the question the candidate is asked.
 */
export function stripWrappingQuotes(text: string) {
  const trimmed = text.trim();
  const match = trimmed.match(/^["“']([\s\S]*)["”']$/);
  return match ? match[1].trim() : trimmed;
}

/**
 * The ASR endpoint picks the decoder off the upload's file extension, and
 * browsers disagree on what they put in Blob.type — iOS Safari records
 * "audio/mp4" for bytes that are an .m4a as far as the decoder is concerned.
 * Sniff the container instead of trusting the tag.
 */
async function asrFileName(audio: Blob) {
  const header = new Uint8Array(await audio.slice(0, 12).arrayBuffer());
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...header.slice(from, to));

  if (ascii(4, 8) === "ftyp") return "answer.m4a"; // MP4/M4A — iOS Safari
  if (header[0] === 0x1a && header[1] === 0x45) return "answer.webm"; // Matroska
  if (ascii(0, 4) === "RIFF") return "answer.wav";
  if (ascii(0, 4) === "OggS") return "answer.ogg";
  if (ascii(0, 3) === "ID3") return "answer.mp3";
  if (header[0] === 0xff && (header[1] & 0xe0) === 0xe0) return "answer.mp3";
  return "answer.webm";
}

export async function transcribeAudio(audio: Blob) {
  const client = getClient();
  const result = await client.audio.transcriptions.create({
    model: ASR_MODEL,
    file: await toFile(audio, await asrFileName(audio)),
  });
  return result.text.trim();
}

/**
 * Provider failures all look alike from the client — a 500 and a shrug. Name
 * the ones that are actionable so the cause is visible without reading logs.
 */
export function describeLlmError(error: unknown, fallback: string) {
  const err = error as {
    status?: number;
    code?: string;
    type?: string;
    message?: string;
  };

  if (err?.message?.includes("OPENAI_API_KEY")) {
    return { status: 500, message: "OPENAI_API_KEY is not set on the server." };
  }

  switch (err?.status) {
    case 400:
      // Almost always a model override that does not accept a parameter sent
      // above — `reasoning_effort` on an older chat model, say. The provider's
      // own message names the parameter, which is the whole diagnosis.
      return {
        status: 502,
        message:
          err.message ||
          `OpenAI rejected the request for model '${CHAT_MODEL}'.`,
      };
    case 401:
      return {
        status: 502,
        message: "OpenAI rejected the API key — check OPENAI_API_KEY.",
      };
    case 403:
      return {
        status: 502,
        message:
          "OpenAI refused the request — the key may lack access to this model.",
      };
    case 429:
      // Quota exhaustion and plain rate limiting share a status code, and the
      // fix for each is the opposite of the other's: one says wait, the other
      // says waiting will never help. The distinction is carried by `type` —
      // `code` varies ("credit_balance_exhausted", and others per plan).
      return {
        status: 502,
        message:
          err.type === "insufficient_quota"
            ? "Your OpenAI account is out of credit. Add credits at platform.openai.com to keep going."
            : "OpenAI is rate limiting right now — try again shortly.",
      };
    case 404:
      return {
        status: 502,
        message: `OpenAI does not recognise the model '${CHAT_MODEL}' for this key.`,
      };
    case 500:
    case 503:
      return {
        status: 502,
        message: "OpenAI is having trouble right now — try again in a moment.",
      };
    default:
      return { status: 500, message: fallback };
  }
}
