import { randomUUID } from "node:crypto";
import { chmod, lstat, unlink } from "node:fs/promises";
import { createServer } from "node:http";
import { textOf, type LLMProvider } from "@nexus/llm";
import { z } from "zod";

const input = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["system", "developer", "user", "assistant"]),
        content: z.string().max(30_000),
      }),
    )
    .min(1)
    .max(40),
  stream: z.literal(false).optional(),
  max_tokens: z.number().int().positive().optional(),
  response_format: z.object({ type: z.enum(["text", "json_object"]) }).optional(),
});

export async function startLabModelBridge(options: {
  path: string;
  userId: string;
  provider: () => Promise<LLMProvider>;
  paused: () => boolean;
}) {
  const existing = await lstat(options.path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (existing) {
    if (!existing.isSocket()) throw new Error("Lab model socket path is already occupied.");
    await unlink(options.path);
  }

  const server = createServer(async (request, response) => {
    const json = (code: number, value: unknown) => {
      response.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(value));
    };
    if (request.method !== "POST" || request.url !== "/v1/chat/completions") {
      json(404, { error: { message: "Unknown model operation." } });
      return;
    }
    if (options.paused()) {
      json(503, { error: { message: "Nexus is paused." } });
      return;
    }

    try {
      let body = "";
      request.setEncoding("utf8");
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 100_000) {
          json(413, { error: { message: "Model input is too large." } });
          return;
        }
      }

      const parsed = input.safeParse(JSON.parse(body));
      if (!parsed.success) {
        json(400, { error: { message: "Expected a non-streaming text completion." } });
        return;
      }
      const instruction = parsed.data.messages
        .filter(({ role }) => role === "system" || role === "developer")
        .map(({ content }) => content);
      if (parsed.data.response_format?.type === "json_object") {
        instruction.push("Return a valid JSON object without Markdown.");
      }
      const messages = parsed.data.messages.flatMap(({ role, content }) =>
        role === "user" || role === "assistant"
          ? [{ role, content: [{ type: "text" as const, text: content }] }]
          : [],
      );
      if (!messages.length) {
        json(400, { error: { message: "At least one user or assistant message is required." } });
        return;
      }

      const controller = new AbortController();
      response.once("close", () => controller.abort());
      const provider = await options.provider();
      const result = await provider.generate({
        messages,
        system: instruction.join("\n\n"),
        maxTokens: Math.min(parsed.data.max_tokens ?? 600, 4_096),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]),
        routingContext: { userId: options.userId },
      });
      json(200, {
        id: "chatcmpl-" + randomUUID(),
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: result.model,
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: textOf(result.content) },
            finish_reason: "stop",
          },
        ],
      });
    } catch (error) {
      json(error instanceof SyntaxError ? 400 : 502, {
        error: {
          message: error instanceof SyntaxError ? "Invalid JSON." : "Nexus model request failed.",
        },
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.path, () => {
      server.off("error", reject);
      resolve();
    });
  });
  await chmod(options.path, 0o600);
  return server;
}
