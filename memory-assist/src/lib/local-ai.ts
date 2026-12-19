import { pipeline } from "@huggingface/transformers";

const loadGenerator = () => pipeline(
  "text-generation",
  "onnx-community/SmolLM2-360M-Instruct-ONNX",
  { dtype: "q4" }
);

let generatorPromise: ReturnType<typeof loadGenerator> | undefined;

export async function generateText(instructions: string, input: string) {
  generatorPromise ??= loadGenerator();

  const generator = await generatorPromise;

  const result = await generator([
    { role: "system", content: instructions },
    { role: "user", content: input }
  ], {
    max_new_tokens: 100,
    do_sample: false
  });

  const output = result as unknown as {
    generated_text: string | { content: string }[]
  }[];

  const text = output[0].generated_text;

  return typeof text === "string"
    ? text.trim()
    : text.at(-1)?.content.trim() ?? "";
}