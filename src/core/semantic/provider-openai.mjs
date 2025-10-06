import OpenAI from "openai";
import { readSecret } from "../../utils/env.mjs";
const client = new OpenAI({ apiKey: readSecret("OPENAI_API_KEY") });

export async function embedOpenAI(texts, model) {
  const r = await client.embeddings.create({ model, input: texts });
  return r.data.map(d => d.embedding);
}
