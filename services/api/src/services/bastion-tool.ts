import type { ToolDefinition } from "@nexus/tools";
import { z } from "zod";

const statusSchema = z.discriminatedUnion("configured", [
  z.object({ configured: z.literal(false), dryRun: z.boolean() }),
  z.object({
    configured: z.literal(true),
    dryRun: z.boolean(),
    chainId: z.number().int().positive(),
    vault: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
    pollIntervalSecs: z.number().int().nonnegative(),
  }),
]);

export async function readBastionStatus(baseUrl: string, signal: AbortSignal) {
  const response = await fetch(new URL("/status", baseUrl), { signal, redirect: "error" });
  if (!response.ok) throw new Error(`Bastion returned HTTP ${response.status}.`);
  return statusSchema.parse(await response.json());
}

export function createBastionStatusTool(
  baseUrl: string,
): ToolDefinition<Record<string, never>, z.infer<typeof statusSchema>> {
  return {
    name: "bastion.status",
    description: "Reads the public Bastion vault address, chain and keeper configuration status.",
    inputSchema: z.object({}).strict(),
    outputSchema: statusSchema,
    riskLevel: "SAFE",
    requiredPermissions: [],
    requiresConfirmation: false,
    idempotent: true,
    timeoutMs: 5_000,
    execute: (_input, context) => readBastionStatus(baseUrl, context.signal),
  };
}
