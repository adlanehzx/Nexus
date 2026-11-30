import { FileWorkspaces } from "./file-workspaces.js";
import { resolve } from "node:path";
import type { Redis } from "ioredis";
import { InMemoryAgentRunClaimStore, type AgentRunClaimStore } from "./agent-run-claims.js";
import {
  InMemoryMissionGrantRegistry,
  MissionGrantService,
  type MissionGrantRegistry,
} from "./mission-grants.js";
import {
  InMemoryScheduleGrantRegistry,
  ScheduleGrantService,
  type ScheduleGrantRegistry,
} from "./schedule-grants.js";
import { TokenService, type ScryptParams } from "@nexus/auth";
import type { LLMProvider } from "@nexus/llm";
import {
  DeviceRegistry,
  DeviceSelector,
  DeviceSessionService,
  EventRouter,
  InMemoryCredentialProvider,
  InMemoryPairingTicketStore,
  InMemoryTaskStore,
  PairingService,
  TaskCoordinator,
  WorkerGateway,
  ecdsaP256Verifier,
  ed25519Verifier,
  type DeviceCredentialStore,
  type DeviceStore,
  type PairingTicketStore,
  type SignatureVerifier,
  type TaskPlan,
  type TaskStore,
} from "@nexus/devices";
import {
  ConfirmationService,
  type ConfirmationStore,
  PermissionService,
  ToolRegistry,
} from "@nexus/tools";
import { createConfirmationStore } from "./file-confirmation-store.js";
import {
  AgentOrchestrator,
  InMemoryAgentRunStore,
  type AgentRunStore,
  type AgentState,
  type RunUsageBucket,
} from "@nexus/agent-core";
import type { McpManager } from "@nexus/mcp";
import type { McpOAuthService } from "./mcp-oauth.js";
import {
  createBrowserTools,
  createNativeBrowserTools,
  type BrowserWorkerClient,
  type BrowserSessionManager,
} from "@nexus/browser-client";
import type { MissionControlPort } from "@nexus/mission-control-client";
import type { PrismaClient } from "@nexus/database";
import {
  ContextAssembler,
  InMemoryMemoryProvider,
  MemoryService,
  PostgresMemoryProvider,
  ShortTermContext,
  type EmbeddingProvider,
  type MemoryProvider,
} from "@nexus/memory";
import { AuthService } from "./auth-service.js";
import {
  InMemoryConversationStore,
  InMemoryNotificationStore,
  InMemorySessionStore,
  InMemoryUserStore,
  type ConversationStore,
  type NotificationStore,
  type SessionStore,
  type UserStore,
} from "./stores.js";
import { NotificationService } from "./notification-service.js";
import { ConfirmationBroker } from "./confirmation-broker.js";
import type { NotificationDispatcher } from "@nexus/notifications";
import { TaskSupervisor } from "./task-supervisor.js";
import { LogBuffer, SecurityLog } from "./observability.js";
import { DashboardService } from "./dashboard.js";
import { PauseSwitch } from "./pause.js";
import type { RuntimeConfigurationStore, SecretVault } from "./runtime-configuration.js";
import { ProviderAccountService } from "./provider-accounts.js";
import { AgentRouter } from "./agent-router.js";
import { SharedArtifactStore } from "./shared-artifacts.js";
import { AgentCollaborationService } from "./agent-collaboration.js";
import { NexusTelemetry, ObservableAgentRunStore } from "./domain-telemetry.js";
import { LocalConnectionManager, type ConnectionCatalogService } from "./connection-manager.js";
import { TenantPlatformService, TenantRealtimeHub } from "./tenant-platform.js";
import { TenantSecurityService } from "./tenant-security.js";
import { TailscaleDiscoveryService } from "./tailscale-discovery.js";
import { CareerService } from "./career/career-service.js";
import { InMemoryCareerStore, type CareerStore } from "./career/store.js";
import { RefusingSubmissionAdapter, type SubmissionAdapter } from "./career/submission-adapter.js";
import { PrismaCareerStore } from "./persistence/prisma-career-store.js";
// Lab 1: career autonomy and LinkedIn content management.
import { CareerAutonomyService } from "./career/autonomy-service.js";
import { InMemoryCareerAutonomyStore, type CareerAutonomyStore } from "./career/autonomy-store.js";
import { LinkedInContentService } from "./linkedin-content/content-service.js";
import {
  InMemoryLinkedInContentStore,
  type LinkedInContentStore,
} from "./linkedin-content/store.js";
import {
  LlmContentDrafter,
  UnavailableContentDrafter,
  type ContentDrafter,
} from "./linkedin-content/drafter.js";
import {
  BrowserWorkerEngagementExecutor,
  type EngagementExecutor,
} from "./linkedin-content/engagement-executor.js";
import {
  PrismaCareerAutonomyStore,
  PrismaLinkedInContentStore,
} from "./persistence/prisma-lab1-store.js";
import type { LinkedInClient } from "@nexus/linkedin";
import { AgentRealtimeBridge } from "./agent-realtime.js";
import {
  InMemoryPushTokenStore,
  PrismaPushTokenStore,
  PushNotificationService,
  type PushTokenStore,
} from "./push-notifications.js";
import {
  InMemoryMcpAccessStore,
  PrismaMcpAccessStore,
  type McpAccessStore,
} from "./mcp-gateway.js";
import type { LinkedInIntegrationService } from "./linkedin-integration.js";
import { PrismaOsintStore } from "./persistence/prisma-osint-store.js";
import { OsintMissionService } from "./osint-missions.js";
import { OsintService } from "./osint-service.js";
import { createAgencyTools } from "./agency-tools.js";
import { registerToolDomains } from "./tool-registration.js";
import {
  DomotiqueService,
  type HomeAssistantClientFactory,
} from "./domotique/domotique-service.js";
import {
  InMemoryDomotiqueStore,
  PrismaDomotiqueStore,
  type DomotiqueStore,
} from "./domotique/store.js";
import { SatelliteVoiceGateway } from "./domotique/satellite-voice.js";
import {
  InMemorySatelliteEnrollmentStore,
  PrismaSatelliteEnrollmentStore,
  SatelliteEnrollmentService,
} from "./domotique/satellite-enrollment.js";
import { mdnsBrowse } from "./domotique/mdns.js";
import {
  SupervisorSocketClient,
  type BundledHomeAssistantControl,
} from "./domotique/bundled-home-assistant.js";
import type { HomeAssistantSetupOptions } from "@nexus/devices";
import { HomeVoiceIntentHandler, createAgentFallback } from "./domotique/voice-intent.js";
import type { SpeechToTextPort, TextToSpeechPort } from "@nexus/voice";
import type { FreeLlmRuntimeProvider } from "./freelm-runtime.js";
import type { UnifiedLlmRuntimeProvider } from "./llm-runtime.js";

/**
 * Assembly of API services.
 *
 * A single location connects everything, making the central property of the
 * architecture verifiable: **the core is the authority**. No client directly
 * reaches an executor; only one path exists, passing through here:
 *
 *     client ─▶ route or WebSocket ─▶ PermissionService ─▶ ConfirmationBroker
 *            ─▶ TaskCoordinator ─▶ DeviceSelector ─▶ WorkerGateway ─▶ worker
 *
 * Nothing is reimplemented: devices, device sessions, tasks, confirmations,
 * permissions, and memory come from existing packages. The API wires them
 * and exposes their surface.
 */

export interface ServiceContainerOptions {
  /** Token signing private key. Generated on deployment, never committed. */
  tokenPrivateKeyPem: string;
  now?: () => Date;
  prisma?: PrismaClient;
  redis?: Redis;

  /** Replaceable: Prisma persistence plugs in here without altering routes. */
  users?: UserStore;
  sessions?: SessionStore;
  conversations?: ConversationStore;
  notifications?: NotificationStore;
  memory?: MemoryProvider;
  credentials?: DeviceCredentialStore;
  taskStore?: TaskStore;
  /**
   * Human-confirmation store. When omitted, `NEXUS_CONFIRMATION_STORE_FILE`
   * selects a file-backed store; otherwise an in-memory store is used and every
   * pending confirmation is LOST on restart (and not shared across replicas).
   */
  confirmationStore?: ConfirmationStore;
  deviceStore?: DeviceStore;
  /**
   * Pairing ticket store.
   *
   * If omitted, an in-memory store is mounted: tickets live five minutes,
   * so a restarted instance loses none that matter. In production, the
   * PostgreSQL store is supplied — otherwise a QR code displayed on the
   * dashboard would not be recognized by the process handling the scan
   * once more than one instance runs.
   */
  pairingTickets?: PairingTicketStore;
  /**
   * Public API address included in the pairing QR code.
   *
   * Optional; its absence has a clear consequence: QR pairing is rejected
   * with a message pointing to `PUBLIC_API_URL`. Producing a QR code with a
   * guessed address would be worse than rejecting — it would silently lead to
   * the wrong endpoint, and the failure would appear on the phone, far from the cause.
   */
  publicApiUrl?: string;
  /** Expected worker version. Advisory: see `@nexus/devices/updates`. */
  expectedWorkerVersion?: string;
  runStore?: QueryableAgentRunStore;
  /** Replaces the network call to the push provider. */
  pushFetch?: typeof fetch;
  onPushError?: (cause: unknown) => void;
  telemetry?: NexusTelemetry;
  embeddings?: EmbeddingProvider;

  /**
   * Agent Core run claim registry.
   *
   * In-memory by default, suitable for tests and single-process deployments.
   * In production this must be backed by PostgreSQL: the database uniqueness
   * constraint enforces the guarantee, not a local in-process data structure.
   */
  agentRunClaims?: AgentRunClaimStore;

  /**
   * Mission assertion registry. In-memory by default; in production it is backed
   * by PostgreSQL, otherwise an API restart would render every assertion
   * unknown — thus rejected — breaking ongoing missions.
   */
  missionGrantRegistry?: MissionGrantRegistry;
  /** Durable schedule delegations, hashed in storage. */
  scheduleGrantRegistry?: ScheduleGrantRegistry;

  /** Assertion renewal threshold margin. Exposed for clock skew tests. */
  missionGrantRenewWithinMs?: number;

  /**
   * Device signature verifier.
   *
   * By default, the registered secret type decides: Ed25519 for workstations,
   * ECDSA P-256 for Android, whose keystore does not support Ed25519.
   */
  deviceVerifier?: SignatureVerifier;

  /** Risk threshold above which human confirmation is required. */
  confirmationThreshold?: "SAFE" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

  /** Logging for interrupted plan executions. */
  onTaskError?: (error: unknown, taskId: string) => void;

  /** Password hashing parameters. Reduced in test suites only. */
  passwordParams?: ScryptParams;

  /**
   * Memory audit callback.
   *
   * Receives **what occurred, never the content**. Knowing a sensitive
   * memory was rejected is useful; copying it to logs would negate the rejection.
   */
  onMemoryAudit?: ConstructorParameters<typeof MemoryService>[0]["onAudit"];

  /** Tool catalog. Provided by agent service when present. */
  toolRegistry?: ToolRegistry;
  /** MCP manager. Omitted = no server configured, and reported as such. */
  mcp?: McpManager;
  /** MCP OAuth Gateway service for turnkey provider authorizations. */
  mcpOAuth?: McpOAuthService;
  /** Browser worker client. Omitted = unconfigured. */
  browser?: BrowserWorkerClient;
  /** Native browser session manager (browser-harness). */
  browserSessionManager?: BrowserSessionManager;
  /** External notification dispatcher (desktop, mobile push ntfy, webhooks). */
  notificationDispatcher?: NotificationDispatcher;
  /** Runtime configuration store, stored locally without plaintext secrets. */
  runtimeConfiguration?: RuntimeConfigurationStore;
  /** Injectable provider account service. */
  providerAccounts?: ProviderAccountService;
  /** Keyring vault backed by Linux session keyring. */
  vault?: SecretVault;
  /** NEXUS ACP/paper-trading engine client. */
  missionControl?: MissionControlPort;
  /** Version displayed in dashboard. */
  apiVersion?: string;
  /** Private local directory for redacted, bounded logs. */
  observabilityDirectory?: string;
  /** Root directory for ACP mission workspaces. Must be writable. */
  acpWorkspaceRoot?: string;
  /** LLM provider for TaskPlanner. */
  llmProvider?: LLMProvider;
  /** Hot-reloadable free-tier provider exposed to the dashboard. */
  freeLlmProvider?: FreeLlmRuntimeProvider;
  /** Unified paid API and device-hosted model router. */
  llmRuntimeProvider?: UnifiedLlmRuntimeProvider;
  /** Local CLI and ACP adapter discovery. Injectable for API tests. */
  connectionManager?: ConnectionCatalogService;
  /** Read-only Tailscale inventory. Injectable so tests never execute host commands. */
  tailscale?: TailscaleDiscoveryService;
  careerStore?: CareerStore;
  careerService?: CareerService;
  careerAdapter?: SubmissionAdapter;
  /** Lab 1 — injectable for tests; defaults follow `prisma` like `careerStore`. */
  careerAutonomyStore?: CareerAutonomyStore;
  linkedinContentStore?: LinkedInContentStore;
  linkedinContentDrafter?: ContentDrafter;
  linkedinEngagementExecutor?: EngagementExecutor;
  /** Per-user official LinkedIn client. Defaults to the LinkedIn integration's vault-backed one. */
  linkedinClientResolver?: (userId: string) => Promise<LinkedInClient>;
  linkedin?: LinkedInIntegrationService;
  osint?: OsintService;
  /** Lab 4 — domotique persistence. Defaults follow `prisma` like `careerStore`. */
  domotiqueStore?: DomotiqueStore;
  /** Lab 4 — injectable Home Assistant client (tests use a mocked HA). */
  homeAssistantClientFactory?: HomeAssistantClientFactory;
  /** Lab 4 — satellite speech engines (whisper.cpp / Piper). Absent = reported unavailable. */
  satelliteVoicePorts?: { stt?: SpeechToTextPort; tts?: TextToSpeechPort };
  /** Lab 4 — routine scheduler cadence; 0 disables the timer. */
  domotiqueTickMs?: number;
  /** Lab 4 — IANA timezone in which routine cron expressions are evaluated. */
  homeTimezone?: string;
  /** Lab 4 — on/off switch of the bundled Home Assistant (via the home supervisor). */
  bundledHomeAssistant?: BundledHomeAssistantControl;
  /** Lab 4 — HA discovery/setup overrides (tests inject a mocked HA and no mDNS). */
  homeAssistantDiscovery?: {
    browse?: () => Promise<
      readonly {
        host: string | null;
        port: number | null;
        addresses: string[];
        txt: Record<string, string>;
      }[]
    >;
    candidates?: readonly string[];
    setupOptions?: HomeAssistantSetupOptions;
  };
}

export class ServiceContainer {
  readonly tokens: TokenService;
  readonly auth: AuthService;

  readonly users: UserStore;
  readonly userSessions: SessionStore;
  readonly conversations: ConversationStore;
  readonly notificationStore: NotificationStore;
  readonly memory: MemoryProvider;
  /** Memory store policy wrapper. Routes call only this. */
  readonly memoryService: MemoryService;
  readonly shortTerm: ShortTermContext;
  readonly context: ContextAssembler;

  readonly deviceRegistry: DeviceRegistry;
  readonly deviceSessions: DeviceSessionService;
  readonly deviceCredentials: DeviceCredentialStore;
  readonly pairing: PairingService;
  readonly publicApiUrl: string | undefined;
  readonly tailscale: TailscaleDiscoveryService;
  readonly expectedWorkerVersion: string | undefined;
  readonly pause: PauseSwitch;
  readonly selector: DeviceSelector;
  readonly router: EventRouter;
  readonly gateway: WorkerGateway;
  readonly taskStore: TaskStore;
  readonly coordinator: TaskCoordinator;

  readonly permissions: PermissionService;
  readonly confirmations: ConfirmationService;
  readonly confirmationBroker: ConfirmationBroker;
  readonly notifications: NotificationService;
  readonly supervisor: TaskSupervisor;
  readonly careerStore: CareerStore;
  readonly career: CareerService;
  readonly careerAutonomy: CareerAutonomyService;
  readonly linkedinContent: LinkedInContentService;

  // ── Observability ─────────────────────────────────────────────────────
  //
  // The tool catalog and run store live here even when the agent loop
  // is not yet wired into the API: `services/agent` populates them, and
  // the dashboard reads the correct objects. An empty store is honest;
  // an invented store would not have been.
  readonly toolRegistry: ToolRegistry;
  readonly runStore: QueryableAgentRunStore;
  readonly mcpAccessStore: McpAccessStore;
  readonly pushTokenStore: PushTokenStore;
  readonly push: PushNotificationService;
  readonly telemetry: NexusTelemetry;
  readonly agentRunClaims: AgentRunClaimStore;
  readonly missionGrants: MissionGrantService;
  readonly scheduleGrants: ScheduleGrantService;
  /** General-purpose agent loop wired to the same tools and safeguards. */
  readonly agentCore: AgentOrchestrator | undefined;
  readonly securityLog: SecurityLog;
  readonly logs: LogBuffer;
  readonly dashboard: DashboardService;

  /** MCP manager, when present. `undefined` = unconfigured. */
  readonly mcp: McpManager | undefined;
  /** MCP OAuth Gateway service. */
  readonly mcpOAuth: McpOAuthService | undefined;
  /** Browser worker client, when present. */
  browser: BrowserWorkerClient | undefined;
  /** Local native browser session manager. */
  browserSessionManager: BrowserSessionManager | undefined;
  /** External notification dispatcher. */
  readonly notificationDispatcher: NotificationDispatcher | undefined;
  readonly runtimeConfiguration: RuntimeConfigurationStore | undefined;
  readonly fileWorkspaces: FileWorkspaces;
  readonly providerAccounts: ProviderAccountService | undefined;
  readonly agentRouter: AgentRouter;
  readonly sharedArtifacts: SharedArtifactStore;
  readonly agentCollaboration: AgentCollaborationService;
  readonly vault: SecretVault | undefined;
  readonly linkedin: LinkedInIntegrationService | undefined;
  readonly osint: OsintService;
  readonly osintMissions: OsintMissionService;
  /** Lab 4 — Home Assistant bridge, unified device registry, scenes and routines. */
  readonly domotique: DomotiqueService;
  /** Lab 4 — ESP32 satellite voice sessions (wake → STT → intent → TTS). */
  readonly satelliteVoice: SatelliteVoiceGateway;
  /** Lab 4 — ESP32 satellites enrolled from the network and approved in the dashboard. */
  readonly satelliteEnrollment: SatelliteEnrollmentService;
  /** Lab 4 — bundled Home Assistant toggle. Reports "unavailable" without a supervisor. */
  readonly bundledHomeAssistant: BundledHomeAssistantControl;
  /** NEXUS ACP/paper-trading engine, when configured. */
  readonly missionControl: MissionControlPort | undefined;
  /** LLM provider for task planning (optional). */
  readonly acpWorkspaceRoot: string | undefined;
  readonly llmProvider: LLMProvider | undefined;
  readonly freeLlm: FreeLlmRuntimeProvider | undefined;
  readonly llmRuntime: UnifiedLlmRuntimeProvider | undefined;
  /** Secret-free local connection catalogue and safe diagnostic probes. */
  readonly connections: ConnectionCatalogService;
  /** Hosted organization services. Undefined keeps personal mode dependency-free. */
  readonly prisma: PrismaClient | undefined;
  readonly tenantPlatform: TenantPlatformService | undefined;
  readonly tenantRealtime: TenantRealtimeHub;
  readonly tenantSecurity: TenantSecurityService | undefined;
  readonly redis: Redis | undefined;

  readonly #now: () => Date;
  readonly #browserToolNames = new Set<string>();

  constructor(options: ServiceContainerOptions) {
    this.redis = options.redis;
    this.acpWorkspaceRoot = options.acpWorkspaceRoot;
    this.llmProvider = options.llmProvider;
    this.freeLlm = options.freeLlmProvider;
    this.llmRuntime = options.llmRuntimeProvider;
    this.connections = options.connectionManager ?? new LocalConnectionManager();
    this.prisma = options.prisma;
    this.tenantPlatform =
      options.prisma === undefined ? undefined : new TenantPlatformService(options.prisma);
    this.tenantRealtime = new TenantRealtimeHub();
    this.tenantSecurity =
      options.prisma === undefined ? undefined : new TenantSecurityService(options.prisma);
    const now = options.now ?? (() => new Date());
    this.#now = now;

    this.tokens = new TokenService({ privateKeyPem: options.tokenPrivateKeyPem, now });

    this.users = options.users ?? new InMemoryUserStore(now);
    this.userSessions = options.sessions ?? new InMemorySessionStore();
    this.conversations = options.conversations ?? new InMemoryConversationStore(now);
    this.notificationStore = options.notifications ?? new InMemoryNotificationStore(now);
    this.memory =
      options.memory ??
      (options.prisma === undefined
        ? new InMemoryMemoryProvider()
        : new PostgresMemoryProvider({
            prisma: options.prisma,
            now,
            ...(options.embeddings === undefined ? {} : { embeddings: options.embeddings }),
          }));
    this.shortTerm = new ShortTermContext({ now });

    this.auth = new AuthService({
      users: this.users,
      sessions: this.userSessions,
      tokens: this.tokens,
      ...(options.passwordParams === undefined ? {} : { passwordParams: options.passwordParams }),
      now,
    });

    // ── Devices ──────────────────────────────────────────────────────────
    this.deviceRegistry = new DeviceRegistry({
      now,
      ...(options.deviceStore ? { store: options.deviceStore } : {}),
    });
    this.deviceCredentials = options.credentials ?? new InMemoryCredentialProvider();
    this.pairing = new PairingService({
      store: options.pairingTickets ?? new InMemoryPairingTicketStore(),
      now,
    });
    this.publicApiUrl = options.publicApiUrl;
    // Tests and embedded callers remain hermetic unless they explicitly provide
    // host discovery. The production assembly injects the real fixed-command
    // implementation from server.ts.
    this.tailscale =
      options.tailscale ??
      new TailscaleDiscoveryService({
        run: async () => Promise.reject(new Error("Host discovery is not configured.")),
      });
    this.expectedWorkerVersion = options.expectedWorkerVersion;
    this.deviceSessions = new DeviceSessionService({
      registry: this.deviceRegistry,
      verifier: options.deviceVerifier ?? multiAlgorithmVerifier,
      now,
    });
    this.pushTokenStore =
      options.prisma === undefined
        ? new InMemoryPushTokenStore()
        : new PrismaPushTokenStore(options.prisma);
    this.push = new PushNotificationService({
      store: this.pushTokenStore,
      ...(options.pushFetch === undefined ? {} : { fetchFn: options.pushFetch }),
      ...(options.onPushError === undefined ? {} : { onError: options.onPushError }),
    });
    this.router = new EventRouter({
      registry: this.deviceRegistry,
      now,
      onPublished: (report) => {
        void this.push.deliver(report);
      },
    });
    this.gateway = new WorkerGateway({
      registry: this.deviceRegistry,
      sessions: this.deviceSessions,
      credentials: this.deviceCredentials,
      router: this.router,
      now,
    });
    this.selector = new DeviceSelector({ registry: this.deviceRegistry });

    // ── Global pause ──────────────────────────────────────────────────────
    //
    // Mounted before permissions: permissions query the pause switch.
    this.pause = new PauseSwitch({
      ...(options.runtimeConfiguration === undefined
        ? {}
        : { store: options.runtimeConfiguration }),
      now,
    });

    // ── Permissions and confirmations ─────────────────────────────────────
    this.permissions = new PermissionService({
      // Closure rather than value: pause takes effect on the next call,
      // without rebuilding the service or its dependents.
      readOnly: () => this.pause.paused,
      grants: {
        // Permissions granted to user are the union of those of their devices.
        // A machine granted `terminal.execute` makes the permission available;
        // selector decides *where* it is exercised.
        listGranted: async (userId) => {
          const devices = await this.deviceRegistry.listDevices(userId);
          return [...new Set(devices.flatMap((device) => device.grantedPermissions))];
        },
      },
    });

    this.confirmations = new ConfirmationService({
      // Not persistent unless NEXUS_CONFIRMATION_STORE_FILE or options.confirmationStore is set.
      store: options.confirmationStore ?? createConfirmationStore(),
      now,
    });

    this.notifications = new NotificationService({
      store: this.notificationStore,
      router: this.router,
      dispatcher: options.notificationDispatcher,
      now,
    });

    this.confirmationBroker = new ConfirmationBroker({
      confirmations: this.confirmations,
      notifications: this.notifications,
      now,
    });

    // ── Tasks ─────────────────────────────────────────────────────────────
    this.taskStore = options.taskStore ?? new InMemoryTaskStore();
    this.coordinator = new TaskCoordinator({
      registry: this.deviceRegistry,
      selector: this.selector,
      router: this.router,
      transport: this.gateway,
      store: this.taskStore,
      confirmations: this.confirmationBroker,
      ...(options.confirmationThreshold === undefined
        ? {}
        : { confirmationThreshold: options.confirmationThreshold }),
      now,
    });

    this.supervisor = new TaskSupervisor({
      coordinator: this.coordinator,
      notifications: this.notifications,
      reportFailure: async (plan) => {
        // The announcement comes first and does not depend on the save: the likeliest
        // cause of this path is a storage failure, which the save would hit again.
        const announced = this.router.emit({
          type: "task.failed",
          userId: plan.userId,
          correlationId: plan.correlationId,
          originClientDeviceId: plan.originClientDeviceId,
          payload: {
            taskId: plan.id,
            code: "TASK_EXECUTION_FAILED",
            message: "The task could not be executed.",
          },
        });
        const saved = this.taskStore.save({
          ...plan,
          status: "failed",
          completedAt: now().toISOString(),
        });
        await Promise.all([announced, saved]);
      },
      ...(options.onTaskError === undefined ? {} : { onError: options.onTaskError }),
    });

    // ── Memory ────────────────────────────────────────────────────────────
    //
    // The service wraps the store; it is this wrapper, and only this wrapper,
    // that routes and agent core call. The raw store would write whatever is passed
    // — that is its role, and why it must not be reachable directly from a route.
    // The security log must exist before the memory service, which logs refusals to it.
    this.securityLog = new SecurityLog({
      now,
      ...(options.observabilityDirectory === undefined
        ? {}
        : { filePath: resolve(options.observabilityDirectory, "security.jsonl") }),
    });
    this.logs = new LogBuffer(
      options.observabilityDirectory === undefined
        ? {}
        : { filePath: resolve(options.observabilityDirectory, "application.jsonl") },
    );

    this.memoryService = new MemoryService({
      provider: this.memory,
      onAudit: (event) => {
        // A memory refusal is a security event: record that a secret almost entered
        // the database. Only categories are reported, never content — the log
        // must not retain what was just rejected.
        if (event.action === "refuse" || event.action === "consent-required") {
          this.securityLog.record({
            kind: event.action === "refuse" ? "memory.refused" : "memory.consent_required",
            userId: event.userId,
            summary:
              event.action === "refuse"
                ? `Memory storage refused (${(event.categories ?? []).join(", ")})`
                : `Consent required to store memory (${(event.categories ?? []).join(", ")})`,
            context: { categories: event.categories ?? [] },
          });
        }

        options.onMemoryAudit?.(event);
      },
    });

    // The assembler links all six layers without conflating them. The four sources
    // it does not own are wired here to their true owners: conversation store,
    // device registry, task store. Duplicating them would create divergent state.
    this.context = new ContextAssembler({
      memory: this.memory,
      shortTerm: this.shortTerm,
      conversation: {
        recentTurns: async (input) => {
          const conversation = await this.conversations.get(input.conversationId);
          if (conversation?.userId !== input.userId) return [];

          const page = await this.conversations.listMessages(input.conversationId, {
            limit: input.limit,
          });
          return page.items.map((message) => ({
            role: message.role,
            content: message.content,
            createdAt: message.createdAt,
          }));
        },
      },
      devices: {
        devicesFor: async (userId) => {
          const devices = await this.deviceRegistry.listDevices(userId);
          return devices.map((device) => ({
            id: device.id,
            name: device.name,
            role: device.role,
            status: device.status,
            capabilities: device.capabilities.filter((c) => c.enabled).map((c) => c.name),
          }));
        },
      },
      tasks: {
        recentTasks: async (input) => {
          const plans = await this.taskStore.listByUser(input.userId, input.limit);
          const devices = await this.deviceRegistry.listDevices(input.userId);
          const names = new Map(devices.map((device) => [device.id, device.name]));

          return plans.map((plan: TaskPlan) => {
            // Machine that executed the last retained step. An identifier teaches
            // nothing to the model; a name does.
            const executed = plan.steps.findLast((step) => step.selectedDeviceId !== null);
            const deviceId = executed?.selectedDeviceId ?? null;

            return {
              id: plan.id,
              title: plan.title,
              status: plan.status,
              completedAt: plan.completedAt === null ? null : new Date(plan.completedAt),
              deviceName: deviceId === null ? null : (names.get(deviceId) ?? null),
            };
          });
        },
      },
    });

    // ── Observability ─────────────────────────────────────────────────────
    this.toolRegistry = options.toolRegistry ?? new ToolRegistry();
    this.telemetry = options.telemetry ?? new NexusTelemetry();
    this.mcpAccessStore =
      options.prisma === undefined
        ? new InMemoryMcpAccessStore()
        : new PrismaMcpAccessStore(options.prisma);

    this.runStore = new ObservableAgentRunStore(
      options.runStore ?? new InMemoryAgentRunStore(),
      this.telemetry,
      this.router,
    );
    this.agentRunClaims = options.agentRunClaims ?? new InMemoryAgentRunClaimStore();
    this.missionGrants = new MissionGrantService({
      signer: this.tokens,
      registry: options.missionGrantRegistry ?? new InMemoryMissionGrantRegistry(),
      ...(options.missionGrantRenewWithinMs === undefined
        ? {}
        : { renewWithinMs: options.missionGrantRenewWithinMs }),
      now,
    });
    this.scheduleGrants = new ScheduleGrantService({
      registry: options.scheduleGrantRegistry ?? new InMemoryScheduleGrantRegistry(),
      missions: this.missionGrants,
      isUserActive: async (userId) => (await this.users.findById(userId))?.status === "ACTIVE",
      now,
    });
    this.agentCore =
      options.llmProvider === undefined
        ? undefined
        : new AgentOrchestrator({
            llm: options.llmProvider,
            registry: this.toolRegistry,
            permissions: this.permissions,
            confirmations: this.confirmations,
            context: this.context,
            store: this.runStore,
            policy: { streamResponses: true },
          });
    if (this.agentCore !== undefined) {
      this.agentCore.on(
        new AgentRealtimeBridge({ router: this.router, store: this.runStore }).handle,
      );
    }
    this.mcp = options.mcp;
    this.mcpOAuth = options.mcpOAuth;
    this.browser = undefined;
    this.browserSessionManager = undefined;
    if (options.browserSessionManager !== undefined) {
      this.setNativeBrowser(options.browserSessionManager);
    } else {
      this.setBrowser(options.browser);
    }
    this.runtimeConfiguration = options.runtimeConfiguration;
    this.fileWorkspaces = new FileWorkspaces(options.runtimeConfiguration);
    this.providerAccounts =
      options.providerAccounts ??
      (options.runtimeConfiguration === undefined
        ? undefined
        : new ProviderAccountService({
            runtimeConfiguration: options.runtimeConfiguration,
            runStore: this.runStore,
            now,
          }));
    this.agentRouter = new AgentRouter({
      runtimeConfiguration: options.runtimeConfiguration,
      providerAccounts: this.providerAccounts,
      now,
    });
    this.sharedArtifacts = new SharedArtifactStore();
    this.agentCollaboration = new AgentCollaborationService();
    this.vault = options.vault;
    this.linkedin = options.linkedin;
    this.osint =
      options.osint ??
      new OsintService({
        ...(options.prisma ? { persistence: new PrismaOsintStore(options.prisma) } : {}),
        ...(options.runtimeConfiguration === undefined
          ? {}
          : { runtime: options.runtimeConfiguration }),
        ...(options.vault === undefined ? {} : { vault: options.vault }),
      });
    this.osintMissions = new OsintMissionService({
      cases: this.osint,
      ...(options.llmProvider ? { llm: options.llmProvider } : {}),
      ...(options.prisma ? { persistence: new PrismaOsintStore(options.prisma) } : {}),
    });
    const homeTimezone = options.homeTimezone;
    this.domotique = new DomotiqueService({
      store:
        options.domotiqueStore ??
        (options.prisma === undefined
          ? new InMemoryDomotiqueStore()
          : new PrismaDomotiqueStore(options.prisma)),
      confirmations: this.confirmations,
      broker: this.confirmationBroker,
      vault: options.vault,
      ...(options.homeAssistantClientFactory === undefined
        ? {}
        : { clientFactory: options.homeAssistantClientFactory }),
      ...(options.domotiqueTickMs === undefined ? {} : { tickMs: options.domotiqueTickMs }),
      ...(homeTimezone === undefined ? {} : { timezoneFor: () => Promise.resolve(homeTimezone) }),
      browseHomeAssistant:
        options.homeAssistantDiscovery?.browse ?? (() => mdnsBrowse("_home-assistant._tcp.local")),
      ...(options.homeAssistantDiscovery?.candidates === undefined
        ? {}
        : { homeAssistantCandidates: options.homeAssistantDiscovery.candidates }),
      ...(options.homeAssistantDiscovery?.setupOptions === undefined
        ? {}
        : { setupOptions: options.homeAssistantDiscovery.setupOptions }),
      now,
    });
    this.domotique.attachWorkers(this.deviceRegistry);
    this.satelliteEnrollment = new SatelliteEnrollmentService({
      store:
        options.prisma === undefined
          ? new InMemorySatelliteEnrollmentStore()
          : new PrismaSatelliteEnrollmentStore(options.prisma),
      now,
    });
    this.domotique.attachEnrollment(this.satelliteEnrollment);
    this.bundledHomeAssistant =
      options.bundledHomeAssistant ??
      new SupervisorSocketClient(
        process.env.NEXUS_HOME_SUPERVISOR_SOCKET ?? "/run/nexus-home/supervisor.sock",
      );
    const agentCore = this.agentCore;
    this.satelliteVoice = new SatelliteVoiceGateway({
      stt: options.satelliteVoicePorts?.stt,
      tts: options.satelliteVoicePorts?.tts,
      intent: new HomeVoiceIntentHandler({
        domotique: this.domotique,
        ownerOf: (satelliteId) => this.domotique.satelliteOwner(satelliteId),
        agent:
          agentCore === undefined
            ? undefined
            : createAgentFallback({
                run: (input) => agentCore.run(input),
                conversations: this.conversations,
              }),
      }),
      now,
    });
    this.domotique.attachVoice(this.satelliteVoice);
    registerToolDomains(this.toolRegistry, {
      agencyTools: createAgencyTools(this.vault, process.env),
      bastionUrl: process.env.BASTION_URL,
      rugRadarUrl: process.env.RUGRADAR_URL,
      osint: this.osint,
      memory: this.memoryService,
      fileWorkspaces: this.fileWorkspaces,
      domotique: this.domotique.toolsHost(),
      devices: { registry: this.deviceRegistry, selector: this.selector, transport: this.gateway },
    });
    this.missionControl = options.missionControl;
    this.notificationDispatcher = options.notificationDispatcher;

    this.careerStore =
      options.careerStore ??
      (options.prisma === undefined
        ? new InMemoryCareerStore()
        : new PrismaCareerStore(options.prisma));

    this.career =
      options.careerService ??
      new CareerService({
        store: this.careerStore,
        adapter:
          options.careerAdapter ??
          new RefusingSubmissionAdapter(
            "unavailable",
            "No external submission adapter is configured.",
          ),
        notifications: this.notifications,
        securityLog: this.securityLog,
        now,
        ...(options.publicApiUrl !== undefined ? { dashboardBaseUrl: options.publicApiUrl } : {}),
      });

    this.careerAutonomy = new CareerAutonomyService({
      career: this.career,
      careerStore: this.careerStore,
      store:
        options.careerAutonomyStore ??
        (options.prisma === undefined
          ? new InMemoryCareerAutonomyStore()
          : new PrismaCareerAutonomyStore(options.prisma)),
      now,
    });
    this.linkedinContent = new LinkedInContentService({
      store:
        options.linkedinContentStore ??
        (options.prisma === undefined
          ? new InMemoryLinkedInContentStore()
          : new PrismaLinkedInContentStore(options.prisma)),
      drafter:
        options.linkedinContentDrafter ??
        (options.llmProvider === undefined
          ? new UnavailableContentDrafter()
          : new LlmContentDrafter(options.llmProvider)),
      executor:
        options.linkedinEngagementExecutor ??
        new BrowserWorkerEngagementExecutor({ client: () => this.browser }),
      resolveClient:
        options.linkedinClientResolver ??
        ((userId) => {
          if (this.linkedin === undefined) {
            return Promise.reject(
              new Error("LinkedIn integration is not configured on this system."),
            );
          }
          return this.linkedin.resolveClientForUser(userId);
        }),
      connection: async (userId: string) => {
        if (this.linkedin === undefined) return { configured: false, connected: false };
        const status = await this.linkedin.status(userId);
        return { configured: status.configured, connected: status.connected };
      },
      now,
    });

    this.dashboard = new DashboardService({
      services: this,
      now,
      ...(options.apiVersion === undefined ? {} : { apiVersion: options.apiVersion }),
    });
  }

  get now(): Date {
    return this.#now();
  }

  setBrowser(browser: BrowserWorkerClient | undefined): void {
    for (const name of this.#browserToolNames) this.toolRegistry.unregister(name);
    this.#browserToolNames.clear();
    this.browser = browser;
    this.browserSessionManager = undefined;
    if (browser === undefined) return;
    for (const tool of createBrowserTools({ client: browser })) {
      this.toolRegistry.register(tool, { replace: true });
      this.#browserToolNames.add(tool.name);
    }
  }

  setNativeBrowser(sessionManager: BrowserSessionManager | undefined): void {
    for (const name of this.#browserToolNames) this.toolRegistry.unregister(name);
    this.#browserToolNames.clear();
    this.browser = undefined;
    this.browserSessionManager = sessionManager;
    if (sessionManager === undefined) return;
    for (const tool of createNativeBrowserTools({ sessionManager })) {
      this.toolRegistry.register(tool, { replace: true });
      this.#browserToolNames.add(tool.name);
    }
  }

  /**
   * Effective permissions of a user.
   *
   * Queried before any task execution. This is where "the core is the authority"
   * stops being an intention: a step whose capability is not granted never leaves the server.
   */
  async permissionsFor(userId: string): Promise<string[]> {
    return [...(await this.permissions.listGranted(userId))];
  }
}

export interface QueryableAgentRunStore extends AgentRunStore {
  listAll(): Promise<AgentState[]>;
  listForUser(userId: string, since: Date, offset: number, limit: number): Promise<AgentState[]>;
  summarizeForUser(userId: string, since: Date): Promise<RunUsageBucket[]>;
}

/**
 * Multi-algorithm verifier.
 *
 * A PEM public key does not state on its own which algorithm produced it from
 * the caller's perspective, but `crypto.verify` knows. We attempt Ed25519 then
 * ECDSA P-256: both coexist because Android cannot store Ed25519 keys in its hardware keystore.
 *
 * This is not a weakening: each attempt checks a genuine signature against a genuine key.
 * An invalid signature fails both.
 */
const multiAlgorithmVerifier: SignatureVerifier = (material, nonce, signature) =>
  ed25519Verifier(material, nonce, signature) || ecdsaP256Verifier(material, nonce, signature);
