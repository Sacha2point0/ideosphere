import {
  whisperModel,
  localModels,
  tasks,
  type Provider,
  type Route,
  type Task,
  type PrimaryProvider,
} from "./index";

// Editable starting points. Availability is specific to the provider account.
const choices: Partial<Record<Provider, Partial<Record<"chat" | "embedding" | "audio", string[]>>>> = {
  whisper: { audio: [whisperModel] },
  ollama: { chat: [localModels.chat], embedding: [localModels.embedding] },
  anthropic: { chat: ["claude-sonnet-4-6", "claude-haiku-4-5-20251001"] },
  openai: {
    chat: ["gpt-5-mini"],
    embedding: ["text-embedding-3-small", "text-embedding-3-large"],
    audio: ["gpt-transcribe"],
  },
  gemini: {
    chat: ["gemini-3.5-flash", "gemini-3.1-flash-lite"],
    embedding: ["gemini-embedding-2"],
    audio: ["gemini-3.1-flash-lite", "gemini-3.5-flash"],
  },
};
export const suggestedProvider: Record<Task, PrimaryProvider> = {
  transcribe: "openai",
  extract_pops: "openai",
  suggest_keyword: "gemini",
  embed_pops: "openai",
  choose_illustration: "openai",
  summarize_group: "openai",
  edit_content: "anthropic",
  fill_form: "gemini",
};
export function modelOptions(task: Task, provider: Provider) {
  if (provider === "openai" && ["extract_pops", "summarize_group", "choose_illustration"].includes(task))
    return ["gpt-6.2-sol", "gpt-5-mini"];
  return choices[provider]?.[tasks[task].kind] ?? [];
}
export function suggestion(task: Task, provider: Provider = suggestedProvider[task]): Route {
  return { provider, model: modelOptions(task, provider)[0] ?? "" };
}
