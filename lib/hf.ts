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
