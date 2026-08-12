import { GoogleGenerativeAI } from "@google/generative-ai";

// Google's Gemini API has a genuine, permanent free tier (no credit card
// required) — unlike Anthropic/OpenAI, which require paid credits even for
// light testing. Using Flash-Lite here specifically because it has the most
// generous free-tier request quota of the available models.
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const MODEL = "gemini-flash-lite-latest";

const INSTRUCTION_PROMPTS = {
  improve: "Rewrite the following text to be clearer and more polished, keeping the same meaning and length roughly the same. Return ONLY the rewritten text, no preamble or explanation.",
  shorten: "Rewrite the following text to be significantly shorter while keeping the core meaning. Return ONLY the rewritten text, no preamble or explanation.",
  fix_grammar: "Fix any grammar, spelling, and punctuation errors in the following text. Do not change the meaning, tone, or style otherwise. Return ONLY the corrected text, no preamble or explanation.",
  change_tone_formal: "Rewrite the following text in a more formal, professional tone. Return ONLY the rewritten text, no preamble or explanation.",
  change_tone_casual: "Rewrite the following text in a more casual, conversational tone. Return ONLY the rewritten text, no preamble or explanation.",
};

// Streams a rewrite back via an async generator of text chunks, so the caller
// (the Express route) can pipe tokens to the client as they arrive — same
// interface as before, so routes/ai.js didn't need to change at all.
export async function* streamRewrite(text, instruction) {
  const systemPrompt = INSTRUCTION_PROMPTS[instruction];
  if (!systemPrompt) throw new Error("Unknown instruction");

  const model = genAI.getGenerativeModel({ model: MODEL, systemInstruction: systemPrompt });
  const result = await model.generateContentStream(text);

  for await (const chunk of result.stream) {
    const chunkText = chunk.text();
    if (chunkText) yield chunkText;
  }
}
