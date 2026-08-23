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

export async function transcribeAudio(audio: Blob) {
  const client = getClient();
  const result = await client.automaticSpeechRecognition({
    model: ASR_MODEL,
    data: audio,
  });
  return result.text.trim();
}
