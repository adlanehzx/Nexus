import type { AnyToolDefinition, ToolDefinition } from "@nexus/tools";
import { z } from "zod";
import type { SecretVault } from "./runtime-configuration.js";

const externalId = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const emptyInput = z.object({}).strict();
const runInput = z.object({ id: externalId }).strict();
const marketingBrief = z
  .object({
    title: z.string().trim().min(1).max(150),
    brief: z.string().trim().min(1).max(4_000),
  })
  .strict();
const smokeRun = z.object({
  id: externalId,
  status: z.string(),
  successfulChecks: z.number().int().nonnegative().optional(),
  failedChecks: z.number().int().nonnegative().optional(),
});
const issue = z.object({
  id: externalId,
  identifier: z.string().nullable(),
  companyId: externalId,
  status: z.string(),
});

const issueResult = issue.extend({ draft: z.string().nullable() });
const issueComments = z.array(z.object({ authorAgentId: externalId.nullable(), body: z.string() }));

export function createAgencyTools(
  vault: SecretVault | undefined,
  env: NodeJS.ProcessEnv,
): AnyToolDefinition[] {
  if (!vault) return [];
  const tools: AnyToolDefinition[] = [];
  const specto = env.SPECTO_API_URL;
  const smokeId = externalId.safeParse(env.SPECTO_SMOKE_TEST_ID);
  if (specto && smokeId.success) {
    const path = `/api/smoke-tests/${smokeId.data}`;
    const run: ToolDefinition<z.infer<typeof emptyInput>, z.infer<typeof smokeRun>> = {
      name: "specto.smoke.run",
      idempotent: false,
      description: "Runs the preconfigured Specto QA smoke test after confirmation.",
      inputSchema: emptyInput,
      outputSchema: smokeRun,
      riskLevel: "MEDIUM",
      requiredPermissions: [],
      requiresConfirmation: true,
      timeoutMs: 120_000,
      execute: async (_input, context) => {
        const response = await request(
          vault,
          "specto",
          context.userId,
          specto,
          `${path}/run`,
          context.signal,
          {},
        );
        return z.object({ run: smokeRun }).parse(response).run;
      },
    };
    const read: ToolDefinition<z.infer<typeof runInput>, z.infer<typeof smokeRun>> = {
      name: "specto.smoke.status",
      description: "Reads the status of a run of the preconfigured QA smoke test.",
      inputSchema: runInput,
      outputSchema: smokeRun,
      riskLevel: "SAFE",
      requiredPermissions: [],
      requiresConfirmation: false,
      timeoutMs: 10_000,
      execute: async ({ id }, context) =>
        smokeRun.parse(
          await request(
            vault,
            "specto",
            context.userId,
            specto,
            `${path}/runs/${id}`,
            context.signal,
          ),
        ),
    };
    tools.push(...([run, read] as unknown as AnyToolDefinition[]));
  }

  const soravyn = env.SORAVYN_API_URL;
  const company = externalId.safeParse(env.SORAVYN_COMPANY_ID);
  const agent = externalId.safeParse(env.SORAVYN_MARKETING_AGENT_ID);
  if (soravyn && company.success && agent.success) {
    const submit: ToolDefinition<z.infer<typeof marketingBrief>, z.infer<typeof issue>> = {
      name: "soravyn.marketing.submit",
      idempotent: false,
      description: "Assigns a marketing draft to the configured Soravyn agent after confirmation.",
      inputSchema: marketingBrief,
      outputSchema: issue,
      riskLevel: "MEDIUM",
      requiredPermissions: [],
      requiresConfirmation: true,
      summarize: ({ title, brief }) => `${title} — ${brief}`,
      timeoutMs: 15_000,
      execute: async ({ title, brief }, context) =>
        issue.parse(
          await request(
            vault,
            "soravyn",
            context.userId,
            soravyn,
            `/api/companies/${company.data}/issues`,
            context.signal,
            {
              title,
              description: `Prépare un livrable interne pour relecture. Ne publie rien et ne contacte aucun destinataire.\n\n${brief}`,
              assigneeAgentId: agent.data,
              status: "todo",
            },
          ),
        ),
    };
    const read: ToolDefinition<z.infer<typeof runInput>, z.infer<typeof issueResult>> = {
      name: "soravyn.marketing.status",
      description:
        "Reads the status and draft of a marketing task assigned to the configured Soravyn agent.",
      inputSchema: runInput,
      outputSchema: issueResult,
      riskLevel: "SAFE",
      requiredPermissions: [],
      requiresConfirmation: false,
      timeoutMs: 10_000,
      execute: async ({ id }, context) => {
        const result = issue
          .extend({ assigneeAgentId: externalId })
          .parse(
            await request(
              vault,
              "soravyn",
              context.userId,
              soravyn,
              `/api/issues/${id}`,
              context.signal,
            ),
          );
        if (result.companyId !== company.data || result.assigneeAgentId !== agent.data) {
          throw new Error("Task is outside the configured marketing scope.");
        }
        let draft: string | null = null;
        if (result.status === "in_review" || result.status === "done") {
          const comments = issueComments.parse(
            await request(
              vault,
              "soravyn",
              context.userId,
              soravyn,
              `/api/issues/${id}/comments`,
              context.signal,
            ),
          );
          draft =
            comments
              .find((comment) => comment.authorAgentId === agent.data)
              ?.body.slice(0, 8_000) ?? null;
        }
        return { ...result, draft };
      },
    };
    tools.push(...([submit, read] as unknown as AnyToolDefinition[]));
  }
  return tools;
}

async function request(
  vault: SecretVault,
  service: "specto" | "soravyn",
  userId: string,
  baseUrl: string,
  path: string,
  signal: AbortSignal,
  body?: Record<string, unknown>,
): Promise<unknown> {
  const token = await vault.get(`vault://nexus/${service}-token-${userId}`);
  if (!token) throw new Error(`Connect your ${service} account before using this tool.`);
  const url = new URL(path, baseUrl);
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))
  ) {
    throw new Error(`${service} requires HTTPS or a local HTTP endpoint.`);
  }
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    signal,
    redirect: "error",
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${service} returned HTTP ${response.status}.`);
  return response.json();
}
