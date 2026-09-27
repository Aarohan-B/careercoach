import { InferenceClient } from "@huggingface/inference";

const CHAT_MODEL = "meta-llama/Llama-3.1-8B-Instruct";
const ASR_MODEL = "openai/whisper-large-v3-turbo";

function getClient() {
  const token = process.env.HF_TOKEN;
  if (!token) {
    throw new Error(
      "Missing HF_TOKEN environment variable. Set it to a Hugging Face access token."
    );
  }
  return new InferenceClient(token);
}

export async function chatComplete(prompt: string, maxTokens: number) {
  const client = getClient();
  const response = await client.chatCompletion({
    model: CHAT_MODEL,
    messages: [{ role: "system", content: prompt }],
    max_tokens: maxTokens,
  });
  const content = response.choices[0]?.message?.content;
  if (!content) {
    throw new Error("No content returned from the language model.");
  }
  return content.trim();
}

/**
 * Models wrap a one-line answer in quotes even when told not to, and left in
 * they render as part of the question the candidate is asked.
 */
export function stripWrappingQuotes(text: string) {
  const trimmed = text.trim();
  const match = trimmed.match(/^["\u201c']([\s\S]*)["\u201d']$/);
  return match ? match[1].trim() : trimmed;
}

/**
 * The ASR provider allow-lists content types, and browsers disagree on what
 * they put in Blob.type — iOS Safari records "audio/mp4", which the provider
 * rejects outright even though those same bytes transcribe fine as the
 * "audio/m4a" it does accept. Sniff the container instead of trusting the tag.
 */
async function asrContentType(audio: Blob) {
  const header = new Uint8Array(await audio.slice(0, 12).arrayBuffer());
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...header.slice(from, to));

  if (ascii(4, 8) === "ftyp") return "audio/m4a"; // MP4/M4A — iOS Safari
  if (header[0] === 0x1a && header[1] === 0x45) return "audio/webm"; // Matroska
  if (ascii(0, 4) === "RIFF") return "audio/wav";
  if (ascii(0, 4) === "OggS") return "audio/ogg";
  if (ascii(0, 3) === "ID3") return "audio/mpeg";
  if (header[0] === 0xff && (header[1] & 0xe0) === 0xe0) return "audio/mpeg";
  return "audio/webm";
}

export async function transcribeAudio(audio: Blob) {
  const client = getClient();
  const result = await client.automaticSpeechRecognition({
    model: ASR_MODEL,
    data: new Blob([audio], { type: await asrContentType(audio) }),
  });
  return result.text.trim();
}

/**
 * Provider failures all look alike from the client — a 500 and a shrug. Name
 * the ones that are actionable so the cause is visible without reading logs.
 */
export function describeHfError(error: unknown, fallback: string) {
  const err = error as {
    status?: number;
    httpResponse?: { status?: number };
    message?: string;
  };
  const status = err?.status ?? err?.httpResponse?.status;

  if (err?.message?.includes("HF_TOKEN")) {
    return { status: 500, message: "HF_TOKEN is not set on the server." };
  }

  switch (status) {
    case 401:
    case 403:
      return {
        status: 502,
        message: "Hugging Face rejected the access token — check HF_TOKEN.",
      };
    case 402:
      return {
        status: 502,
        message:
          "Your Hugging Face inference credits have run out. Add credits or upgrade to PRO to keep going.",
      };
    case 429:
      return {
        status: 502,
        message: "Hugging Face is rate limiting right now — try again shortly.",
      };
    case 503:
      return {
        status: 502,
        message: "The model is still warming up on Hugging Face — try again in a moment.",
      };
    default:
      return { status: 500, message: fallback };
  }
}
