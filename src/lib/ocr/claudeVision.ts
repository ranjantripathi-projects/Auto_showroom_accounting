import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

let client: Anthropic | null = null;
export function anthropic(): Anthropic {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not configured");
  client ??= new Anthropic();
  return client;
}

export interface VisionImage {
  data: Buffer;
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
}

/**
 * Calls Claude with images and forces a single tool call whose input schema is generated from zod.
 * The tool input is then re-validated with the same zod schema (never trusted blindly).
 * One automatic repair round-trip is attempted if validation fails.
 */
export async function extractStructured<T extends z.ZodTypeAny>(opts: {
  system: string;
  instruction: string;
  images: VisionImage[];
  schema: T;
  toolName: string;
  model?: string;
}): Promise<z.infer<T>> {
  const model = opts.model ?? process.env.OCR_MODEL ?? "claude-sonnet-5-5";
  const inputSchema = z.toJSONSchema(opts.schema, { target: "draft-7" }) as Anthropic.Tool.InputSchema;
  const tool: Anthropic.Tool = { name: opts.toolName, description: "Return the extracted invoice data.", input_schema: inputSchema };

  const content: Anthropic.ContentBlockParam[] = opts.images.map((img, i) =>
    img.mediaType === "application/pdf"
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: img.data.toString("base64") }, title: `page-${i + 1}` } as Anthropic.ContentBlockParam)
      : ({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data.toString("base64") } } as Anthropic.ContentBlockParam),
  );
  content.push({ type: "text", text: opts.instruction });

  const messages: Anthropic.MessageParam[] = [{ role: "user", content }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await anthropic().messages.create({
      model, max_tokens: 8000, temperature: 0, system: opts.system, tools: [tool],
      tool_choice: { type: "tool", name: opts.toolName }, messages,
    });
    const call = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (!call) throw new Error("Vision model returned no structured output");
    const parsed = opts.schema.safeParse(call.input);
    if (parsed.success) return parsed.data;
    messages.push({ role: "assistant", content: res.content });
    messages.push({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: call.id, is_error: true, content: `Schema validation failed: ${z.prettifyError(parsed.error)}. Call the tool again with corrected data.` }],
    });
  }
  throw new Error("Vision output failed schema validation after retry");
}
