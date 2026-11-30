import { createDocumentTools, DocumentParser, DocumentMemoryBridge } from "@nexus/documents";
import type { MemoryService } from "@nexus/memory";
import type { FileWorkspaces } from "./file-workspaces.js";
import { createOsintTools } from "@nexus/osint";
import {
  createDeviceTools,
  createHomeTools,
  standardDeviceToolSpecs,
  type DeviceToolsOptions,
  type HomeToolsHost,
} from "@nexus/devices";
import type { ToolDefinition, ToolRegistry } from "@nexus/tools";
import { createBastionStatusTool } from "./bastion-tool.js";
import { createRugRadarCheckTool, createRugRadarStatsTool } from "./rugradar-tool.js";
import type { OsintService } from "./osint-service.js";

/**
 * Tool registration, declared per domain instead of inline in the container.
 *
 * Every domain that exposes tools used to reach into `ServiceContainer` and add
 * its own `registerAll` call. With six lots adding or moving tool domains, that
 * made one constructor the single busiest merge point in the repository.
 *
 * A domain now declares itself here: a name, and a function that returns its
 * tools given whatever it needs. The container composes the list and no longer
 * has to know what any individual domain is.
 *
 * Browser tools are deliberately absent. They are re-registered whenever a
 * worker connects or disconnects, so they belong to the container's lifecycle
 * methods rather than to boot-time composition.
 */

/** What a domain may draw on to build its tools. */
export interface ToolDomainContext {
  readonly osint: OsintService;
  readonly agencyTools?: readonly ToolDefinition<never, unknown>[];
  readonly bastionUrl?: string | undefined;
  readonly rugRadarUrl?: string | undefined;
  readonly memory?: MemoryService;
  readonly fileWorkspaces?: FileWorkspaces;
  readonly devices?: Omit<DeviceToolsOptions, "specs">;
  /** Lab 4 — house devices, scenes. Absent = domain contributes nothing. */
  readonly domotique?: HomeToolsHost | undefined;
}

export interface ToolDomain {
  /** Diagnostic name. Appears in registration logs, not in tool names. */
  readonly name: string;
  /** Returns the tools to register, or none when the domain is unavailable. */
  readonly tools: (context: ToolDomainContext) => readonly ToolDefinition<never, unknown>[];
}

/**
 * Domains registered at container construction.
 *
 * Add each domain here so its tools can be registered once at boot.
 */
export const TOOL_DOMAINS: readonly ToolDomain[] = [
  {
    name: "documents",
    tools: (context) =>
      context.fileWorkspaces
        ? createDocumentTools({
            parser: new DocumentParser({ enableOcr: false }),
            ...(context.memory ? { memoryBridge: new DocumentMemoryBridge(context.memory) } : {}),
            authorizePath: (userId, path) => context.fileWorkspaces!.authorize(userId, path),
          })
        : [],
  },
  {
    name: "osint",
    tools: (context) => createOsintTools(context.osint),
  },
  {
    name: "bastion",
    tools: (context) =>
      context.bastionUrl
        ? ([createBastionStatusTool(context.bastionUrl)] as unknown as ToolDefinition<
            never,
            unknown
          >[])
        : [],
  },
  {
    name: "rugradar",
    tools: (context) =>
      context.rugRadarUrl
        ? ([
            createRugRadarStatsTool(context.rugRadarUrl),
            createRugRadarCheckTool(context.rugRadarUrl),
          ] as unknown as ToolDefinition<never, unknown>[])
        : [],
  },
  {
    name: "agencies",
    tools: (context) => context.agencyTools ?? [],
  },
  {
    name: "devices",
    tools: (context) =>
      context.devices
        ? createDeviceTools({ ...context.devices, specs: standardDeviceToolSpecs() })
        : [],
  },
  {
    name: "domotique",
    tools: (context) => (context.domotique === undefined ? [] : createHomeTools(context.domotique)),
  },
];

/** Registers every declared domain. Returns the names registered, for logging. */
export function registerToolDomains(
  registry: ToolRegistry,
  context: ToolDomainContext,
): readonly string[] {
  const registered: string[] = [];
  for (const domain of TOOL_DOMAINS) {
    const tools = domain.tools(context);
    if (tools.length === 0) continue;
    registry.registerAll(tools);
    registered.push(domain.name);
  }
  return registered;
}
