import { NotFoundError } from "@nexus/shared";
import type { ToolDefinition } from "@nexus/tools";
import { z } from "zod";

const statsSchema = z.object({
  total: z.number().int().nonnegative(),
  honeypots: z.number().int().nonnegative(),
});

export async function readRugRadarStats(baseUrl: string, signal: AbortSignal) {
  const response = await fetch(new URL("/stats", baseUrl), { signal, redirect: "error" });
  if (!response.ok) throw new Error(`RugRadar returned HTTP ${response.status}.`);
  return statsSchema.parse(await response.json());
}

export function createRugRadarStatsTool(
  baseUrl: string,
): ToolDefinition<Record<string, never>, z.infer<typeof statsSchema>> {
  return {
    name: "rugradar.stats",
    description:
      "Reads the number of tokens analyzed by RugRadar and the number flagged as honeypots.",
    inputSchema: z.object({}).strict(),
    outputSchema: statsSchema,
    riskLevel: "SAFE",
    requiredPermissions: [],
    requiresConfirmation: false,
    idempotent: true,
    timeoutMs: 5_000,
    execute: (_input, context) => readRugRadarStats(baseUrl, context.signal),
  };
}

export const rugRadarCheckInputSchema = z.object({
  token: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
});
const assessmentSchema = z.object({
  complete: z.boolean(),
  simulation_complete: z.boolean(),
  unknowns: z.array(z.string()),
  scoring_version: z.number().int(),
  score: z.number().int().min(0).max(100),
  level: z.string(),
  honeypot: z.boolean(),
  findings: z.array(z.string()),
});

export async function checkRugRadarToken(baseUrl: string, token: string, signal: AbortSignal) {
  const response = await fetch(new URL("/check", baseUrl), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
    signal,
    redirect: "error",
  });
  if (response.status === 404)
    throw new NotFoundError({
      message: "PancakeSwap V2 pair not found",
      userMessage: "Paire PancakeSwap V2 contre WBNB introuvable.",
    });
  if (!response.ok) throw new Error(`RugRadar returned HTTP ${response.status}.`);
  return z.object({ assessment: assessmentSchema }).parse(await response.json()).assessment;
}

export function createRugRadarCheckTool(
  baseUrl: string,
): ToolDefinition<z.infer<typeof rugRadarCheckInputSchema>, z.infer<typeof assessmentSchema>> {
  return {
    name: "rugradar.check",
    description:
      "Analyzes the PancakeSwap V2 risk of a BNB Chain token using read-only chain calls.",
    inputSchema: rugRadarCheckInputSchema,
    outputSchema: assessmentSchema,
    riskLevel: "LOW",
    requiredPermissions: [],
    requiresConfirmation: false,
    timeoutMs: 30_000,
    execute: ({ token }, context) => checkRugRadarToken(baseUrl, token, context.signal),
  };
}
