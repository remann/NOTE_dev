import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.NEXT_PUBLIC_GEMINI_API_KEY! });

export async function chatWithSources(message: string, sources: { title: string, content: string }[], history: { role: 'user' | 'model', text: string }[]) {
  const model = ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: [
      ...history.map(h => ({ role: h.role === 'user' ? 'user' : 'model', parts: [{ text: h.text }] })),
      { role: 'user', parts: [{ text: message }] }
    ],
    config: {
      systemInstruction: `You are a helpful research assistant. You have access to the following sources provided by the user. 
      Use these sources to answer the user's questions accurately. 
      If the answer is not in the sources, say you don't know based on the provided documents.
      Always cite your sources by title.
      
      SOURCES:
      ${sources.map(s => `--- SOURCE: ${s.title} ---\n${s.content}\n`).join('\n')}`,
    }
  });

  const response = await model;
  return response.text;
}
