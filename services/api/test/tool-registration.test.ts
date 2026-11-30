import { describe, expect, it } from "vitest";
import { ToolRegistry } from "@nexus/tools";
import { TOOL_DOMAINS, registerToolDomains } from "../src/services/tool-registration.js";
import { OsintService } from "../src/services/osint-service.js";
import { FileWorkspaces } from "../src/services/file-workspaces.js";
import { DeviceRegistry, DeviceSelector, type HomeToolsHost } from "@nexus/devices";

/** Lab 4 — a host with no devices is enough to register the home tools. */
const emptyHome: HomeToolsHost = {
  listDevices: () => Promise.resolve([]),
  listRooms: () => Promise.resolve([]),
  cachedDevices: () => [],
  executeAction: () => Promise.resolve({ status: "failed", message: "no device" }),
  listScenes: () => Promise.resolve([]),
  cachedScenes: () => [],
  runScene: () => Promise.resolve({ status: "failed", message: "no scene" }),
};

/**
 * The registry exists to keep the container out of merge conflicts, so what it
 * must guarantee is that composing domains registers exactly what registering
 * them inline used to.
 */

describe("tool domain registration", () => {
  it("registers every declared domain into the registry", () => {
    const registry = new ToolRegistry();
    const devices = new DeviceRegistry();
    const registered = registerToolDomains(registry, {
      bastionUrl: "http://127.0.0.1:8092",
      rugRadarUrl: "http://127.0.0.1:8091",
      devices: {
        registry: devices,
        selector: new DeviceSelector({ registry: devices }),
        transport: {
          dispatch: () => Promise.reject(new Error("unexpected dispatch")),
          cancel: () => Promise.reject(new Error("unexpected cancel")),
        },
      },
      osint: new OsintService({}),
      domotique: emptyHome,
      fileWorkspaces: new FileWorkspaces(),
    });

    expect(registered).toEqual(
      TOOL_DOMAINS.filter((domain) => domain.name !== "agencies").map((domain) => domain.name),
    );
    expect(registry.list().map((tool) => tool.name)).toContain("device.terminal.execute");
  });

  it("exposes the OSINT tools the container used to register inline", () => {
    const registry = new ToolRegistry();
    registerToolDomains(registry, { osint: new OsintService({}) });

    expect(registry.list().some((tool) => tool.name.startsWith("osint."))).toBe(true);
  });

  it("skips a domain that offers no tools rather than failing", () => {
    // A domain is allowed to be unavailable — an absent credential, a service
    // not configured — and must then simply contribute nothing.
    const registry = new ToolRegistry();
    const registered = registerToolDomains(registry, { osint: new OsintService({}) });

    expect(registered).not.toContain("devices");
    expect(registered).not.toContain("rugradar");
    expect(registered).not.toContain("bastion");
  });
});
