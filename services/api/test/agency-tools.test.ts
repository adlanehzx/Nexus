import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolContext } from "@nexus/tools";
import { createAgencyTools } from "../src/services/agency-tools.js";

const context: ToolContext = {
  runId: "run",
  userId: "owner",
  conversationId: "chat",
  correlationId: "request",
  signal: new AbortController().signal,
  idempotencyKey: "example",
  attempt: 1,
  onProgress: () => undefined,
};

const env = {
  SPECTO_API_URL: "http://127.0.0.1:4000",
  SPECTO_SMOKE_TEST_ID: "approved-smoke",
  SORAVYN_API_URL: "http://127.0.0.1:3200",
  SORAVYN_COMPANY_ID: "company",
  SORAVYN_MARKETING_AGENT_ID: "marketing",
};

function fixture(secrets: Record<string, string> = {}) {
  const vault = {
    get: vi.fn(async (key: string) => secrets[key]),
    set: vi.fn(),
    list: vi.fn(),
    delete: vi.fn(),
  };
  const tools = createAgencyTools(vault, env);
  return { vault, tool: (name: string) => tools.find((candidate) => candidate.name === name)! };
}

afterEach(() => vi.unstubAllGlobals());

describe("external agency tools", () => {
  it("runs only the configured smoke test with the current user's credential", async () => {
    const fetch = vi.fn(async () => Response.json({ run: { id: "smoke-run", status: "success" } }));
    vi.stubGlobal("fetch", fetch);
    const { tool, vault } = fixture({ "vault://nexus/specto-token-owner": "specto-fixture" });
    const run = tool("specto.smoke.run");
    expect(run.requiresConfirmation).toBe(true);
    expect(run.inputSchema.safeParse({ target: "another-test" }).success).toBe(false);
    await expect(run.execute({} as never, context)).resolves.toEqual({
      id: "smoke-run",
      status: "success",
    });
    expect(vault.get).toHaveBeenCalledWith("vault://nexus/specto-token-owner");
    expect(fetch).toHaveBeenCalledWith(
      new URL("http://127.0.0.1:4000/api/smoke-tests/approved-smoke/run"),
      expect.objectContaining({ method: "POST", redirect: "error" }),
    );
  });

  it("requires a user credential and rejects an issue assigned outside the marketing scope", async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        id: "issue",
        companyId: "company",
        identifier: "TASK-1",
        status: "todo",
        assigneeAgentId: "other",
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const anonymous = fixture().tool("soravyn.marketing.status");
    await expect(anonymous.execute({ id: "issue" } as never, context)).rejects.toThrow("Connect");
    expect(fetch).not.toHaveBeenCalled();
    const { tool } = fixture({ "vault://nexus/soravyn-token-owner": "soravyn-fixture" });
    expect(tool("soravyn.marketing.submit").requiresConfirmation).toBe(true);
    await expect(
      tool("soravyn.marketing.status").execute({ id: "issue" } as never, context),
    ).rejects.toThrow("scope");
  });
});
