export async function explain(types: string[], model: string) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("Set OPENAI_API_KEY for optional AI explanations");
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      store: false,
      max_output_tokens: 900,
      instructions:
        "Explain the Git finding types. Recommend safe read-only checks and new recovery branches. Never propose deleting or overwriting files or refs. Keep it brief.",
      input: JSON.stringify(types),
    }),
  });
  if (!response.ok) throw new Error("AI service returned " + response.status);
  const data = (await response.json()) as {
    output?: { content?: { text?: string }[] }[];
  };
  const advice = data.output
    ?.flatMap((item) => item.content?.map((p) => p.text) || [])
    .filter(Boolean)
    .join("\n");
  if (!advice) throw new Error("No explanation returned");
  return {
    advice,
    warning:
      "AI suggestions require independent review. No commands were executed.",
  };
}
