/* eslint-disable no-unused-vars */

/**
 * Tags used in Rancher AI Chat messages.
 */

export const enum Tag {
  // Chat init tags
  ChatMetadataStart = '<chat-metadata>',
  ChatMetadataEnd = '</chat-metadata>',
  AgentMetadataStart = '<agent-metadata>',
  AgentMetadataEnd = '</agent-metadata>',
  // Message content tags
  MessageStart = '<message>',
  MessageEnd = '</message>',
  ThinkingStart = '<think>',
  ThinkingEnd = '</think>',
  StopStart = '<stop-message>',
  StopEnd = '</stop-message>',
  ToolsStart = '<ui-tools>',
  ToolsEnd = '</ui-tools>',
  McpResultStart = '<mcp-response>',
  McpResultEnd = '</mcp-response>',
  ConfirmationStart = '<confirmation-response>',
  ConfirmationEnd = '</confirmation-response>',
  DocLinkStart = '<mcp-doclink>',
  DocLinkEnd = '</mcp-doclink>',
  AuthenticationRequestStart = '<authentication>',
  AuthenticationRequestEnd = '</authentication>',
  TokenRefreshRequestStart = '<token-refresh>',
  TokenRefreshRequestEnd = '</token-refresh>',
  PlanningStart = '<plan>',
  PlanningEnd = '</plan>',
  ChatErrorStart = '<chat-error>',
  ChatErrorEnd = '</chat-error>',
  AuthenticationErrorStart = '<auth-error>',
  AuthenticationErrorEnd = '</auth-error>',
  ErrorStart = '<error>',
  ErrorEnd = '</error>',
  // Processing tags
  ProcessingTools = '<processing-ui-tools/>',
  ProcessingSubagentInitStart = '<processing-subagent-start>',
  ProcessingSubagentInitEnd = '</processing-subagent-start>',
  ProcessingSubagentCompleteStart = '<processing-subagent-end>',
  ProcessingSubagentCompleteEnd = '</processing-subagent-end>',
}

/**
 * Types used in Rancher AI Chat UI.
 */

export interface MessageProcessingState {
  phase: MessagePhase;
  label?: string;
}
export interface ChatError {
  key?:     string;
  message?: string;
  action?:  MessageAction;
  sourceLinks?: SourceLinkItem[];
}

export interface ConnectionError extends ChatError {
  code?: number;
}

export interface MessageError extends ChatError {
  code?: number;
}

export interface ConnectionParams {
  url: string;
  onopen?: (ev: Event) => any;
  onmessage?: (ev: MessageEvent) => any;
  onclose?: (ev: CloseEvent) => any;
  onerror?: (ev: Event) => any;
}

export const enum PanelState {
  Idle = 'idle',
  Loading = 'loading',
  Error = 'error',
  Ready = 'ready',
}

export const enum Role {
  User = 'user',
  Assistant = 'assistant',
  System = 'system',
}

export const enum ContextTag {
  CLUSTER   = 'cluster',
  NAMESPACE = 'namespace',
  SNAPSHOT  = 'snapshot',
  FILE      = 'file',
  CLIPBOARD = 'clipboard',
}

export const enum HookContextTag {
  SortableTableRow = '__sortable-table-row',
  DetailsState = '__details-state',
  StatusBanner = '__details-state-banner',
}

export const enum MessagePhase {
  Idle = 'idle',
  Setup = 'setup',
  Initializing = 'initializing',
  Thinking = 'thinking',
  Working = 'working',
  Processing = 'processing',
  AwaitingConfirmation = 'awaitingConfirmation',
  GeneratingResponse = 'generatingResponse',
  ProcessingSubagent = 'processingSubagent',
  ResumingAgent = 'resumingAgent',
  RefreshingMcpToken = 'refreshingMcpToken',
  ProcessingTools = 'processingTools',
  Confirming = 'confirming',
  Finalizing = 'finalizing',
}

export const enum ConnectionPhase {
  Idle = 'idle',
  Connecting = 'connecting',
  Reconnecting = 'reconnecting',
  Connected = 'connected',
  Disconnected = 'disconnected',
  ConnectionClosed = 'connectionClosed',
}

export const enum AIServiceState {
  NotFound = 'not-found',
  Active = 'active',
  InProgress = 'in-progress',
  Updating = 'updating'
}

export const enum ActionType {
  Link = 'link',
  Button = 'button',
}

export interface ActionResource {
  kind?: string;
  type?: string;
  name?: string;
  namespace?: string;
  cluster?: string;
  detailLocation?: object;
}

export interface ConfirmationOperationPayload {
  original: string;
  patch: PatchPayload[];
  patched: string;
};

export interface PatchPayload {
  op: string; // add, update, remove, etc.
  path: string;
  value?: any;
}

export const enum ConfirmationActionType {
  Patch = 'patch',
  Create = 'create',
  Update = 'update',
  Delete = 'delete',
  External = 'external',
}

export const enum ConfirmationStatus {
  Pending = 'pending',
  Confirmed = 'confirmed',
  Canceled = 'canceled',
}

export const enum ConfirmationResponse {
  Yes = 'yes',
  No = 'no',
}

export const enum MessageTag {
  Ephemeral = 'ephemeral',
  Welcome = 'welcome',
  Confirmation = 'confirmation',
  Stop = 'stop',
}

export interface MessageAction {
  type: ActionType | string;
  label: string;
  tooltip?: string;
  description?: string;
  resource?: ActionResource;
  action?: () => MessageConfirmation;
}

export interface MessageConfirmation {
  actions?: MessageConfirmationAction[] | null;
  status: ConfirmationStatus;
  label?: string;
  icon?: string;
}

export interface MessageConfirmationAction {
  type: ConfirmationActionType | string;
  payload?: ConfirmationOperationPayload;
  resource?: ActionResource;
  // optional for external type
  tool?: {
    name: string;
    args: Record<string, unknown> | string;
  },
  detail?: string;
}

export const enum MessageTemplateComponent {
  Welcome = 'welcome',
  NoPermission = 'no-permission',
  SystemMessage = 'system-message',
  McpAuthenticationRequest = 'mcp-authentication-request',
  Planning = 'planning',
}

export interface MessageTemplate {
  component: MessageTemplateComponent;
  content: {
    message?: string;
    principal?: any;
    [key: string]: unknown;
  };
}

export const enum MessagePlanningStatus {
  Pending = 'pending',
  InProgress = 'in_progress',
  Completed = 'completed',
  Canceling = 'canceling',
  Canceled = 'cancelled',
  Failed = 'failed',
  NotApplicable = 'not_applicable',
}

export interface MessagePlanningTask {
  summary: string;
  additionalInfo?: string;
  status?: MessagePlanningStatus;
  agent?: string;
  tools?: ToolCall[];
}

export interface MessagePlanning {
  messageId: number | string;
  tasks: MessagePlanningTask[];
  status?: MessagePlanningStatus;
  approval?: boolean;
  awaitingInput?: boolean;
  isCollapsed?: boolean;
}

export const enum MessageLabelKey {
  Summary = 'summary',
}

export const enum MessageInternalSource {
  Welcome = 'welcome',
  MessageBox = 'messageBox',
  Error = 'error',
}

export const enum MessageStopType {
  Preempted = 'new-request',
  Manual = 'message-manual-stop',
}

export const enum PlanningStopType {
  Manual = 'planning-manual-stop',
}

export type SourceLinkItem = { key?: string; label?: string; value: string; } | string;

export interface Message {
  id?: number | string;
  role: Role;
  agentMetadata?: AgentMetadata;
  thinkingContent?: string;
  messageContent?: string;
  summaryContent?: string;
  contextContent?: Context[];
  templateContent?: MessageTemplate;
  planningContent?: MessagePlanning;
  stopType?: MessageStopType | PlanningStopType | null;
  thinking?: boolean;
  completed?: boolean;
  showThinking?: boolean;
  showCompleteMessage?: boolean;
  tools?: ToolCall[];
  actions?: MessageAction[];
  relatedResourcesActions?: MessageAction[];
  confirmation?: MessageConfirmation;
  sourceLinks?: SourceLinkItem[];
  timestamp?: Date;
  source?: MessageInternalSource;
  autoConfirm?: boolean;
  agent?: string;
}

export interface FormattedMessage extends Message {
  formattedThinkingContent?: string;
  formattedMessageContent?: string;
}

export interface ChatMetadata {
  chatId: string;
  agents: ChatAgentStatus[];
  storageType: StorageType;
}

export interface ChatAgentStatus {
  name: string;
  status?: 'active' | 'unknown' | 'error';
  description?: string;
}

export const enum AgentState {
  Active = 'active',
  Ready = 'ready',
  Unknown = 'unknown',
  Error = 'error',
}

export const enum StorageType {
  InMemory = 'in-memory',
  Postgres = 'postgres',
}

export const enum AIAgentAPIEvent {
  Error = '__error__',
  Abort = '__abort__',
}

export interface McpAuthenticationRequest {
  agent: string;
  type: string;
  url?: string;
}

export const enum McpAuthenticationResponse {
  Continue = 'authentication_confirmed',
  Cancel = 'authentication_canceled',
}

export const enum McpTokenRefreshResponse {
  Confirm = 'token_refresh_confirmed',
}

export interface SubAgentProcessingMetadata {
  name: string;
  query?: string;
}

export interface AgentMetadata {
  agent: Agent | null;
  selectionMode?: AgentSelectionMode; // user messages will not have this field
  recommended?: string; // user messages will not have this field
}

export const enum AgentSelectionMode {
  Auto = 'auto',
  Manual = 'manual',
}

export interface AIAgentConfigCRD {
  metadata: {
    name: string;
    namespace: string;
  };
  spec: {
    enabled: boolean;
    displayName: string;
    description?: string;
    builtIn?: boolean;
    mcpURL?: string;
    llmModel?: string | null;
    llmModelEnabled?: boolean;
    authenticationType: string;
    authenticationSecret?: string;
    caBundleRef?: {
      name: string;
      key: string;
    };
    humanValidationTools?: string[];
    systemPrompt?: string;
    toolSet?: string;
  }
  status?: {
    conditions: {
      error: boolean;
      message?: string;
    }[];
  }
  state?: string;
  stateDescription?: string;
}

export interface ToolCall {
  toolName: string;
  input: Record<string, any>;
}

export interface ToolsConfig {
  name: string;
  tools?: string[];
}

export interface UIToolsConfigs {
  config: UIToolsConfig;
  tools: UITool[];
}

export interface UIToolsConfig {
  systemPrompt?: string;
  enabled: boolean;
  revision: number;
  maxTools?: number;
  defaultValues?: Record<string, any>;
}

export interface UITool {
  name: string;
  description: string;
  prompt: string;
  category: string;
  revision: number;
  enabled: boolean;
  metadata: Record<string, any>;
  schema: {
    properties: Record<string, any>;
  }
  defaultValues?: Record<string, any>;
}

export interface ToolActionEvent {
  type: ToolActionEventType;
  value: any;
  summary?: string;
  autoConfirm?: boolean;
  agent?: string;
}

export const enum ToolActionEventType {
  Select = 'select',
  Edit = 'edit',
  Confirm = 'confirm',
}

export const enum ToolsDefinitionActionType {
  Create = 'create',
  Update = 'update',
  None = 'none'
}

export interface ToolsDefinitionActionResult {
  action: ToolsDefinitionActionType;
  success: boolean;
  message?: string;
}

export interface HistoryChat {
  id: string;
  name?: string;
  createdAt: Date;
}

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  llmCalls: number;
  unreportedCalls: number;
}

export interface UsageBreakdown extends UsageTotals {
  byAgent: Record<string, UsageTotals>;
  bySource: Record<string, UsageTotals>;
}

export interface ChatUsage extends UsageBreakdown {
  chatId: string;
  unavailable?: boolean;
}

export interface HistoryChatMessage {
  chatId: string;
  role: string | Role;
  agent: string | null;
  message: string;
  context?: string;
  labels?: Record<MessageLabelKey, string>;
  tags?: string[];
  confirmation?: boolean;
  stopped?: MessageStopType | PlanningStopType | null;
  tools?: ToolCall[];
  createdAt: string;
}

export interface AgentSettings {
  storageType: StorageType;
}

export interface LLMConfig {
  id?: string;
  name: string;
  model: string; // model + version
}

export interface Context {
  tag: string;
  value: string | object | null;
  valueLabel?: string;
  hookId?: string;
  description?: string;
  icon?: string;
}

/**
 * An option of the "Add context" menu in the chat console.
 */
export interface AddContextOption {
  id: string;
  label: string;
  icon: string;
  disabled?: boolean;
}

/**
 * Context value of a file uploaded from the "Add context" menu.
 */
export interface FileContextValue {
  name: string;
  type: string;
  size: number;
  content: string;
}

export interface SnapshotLink {
  text: string;
  href: string;
}

export interface SnapshotTable {
  headers: string[];
  rows: string[][];
}

/**
 * Metadata describing a UI area selected by the user (a "snapshot").
 */
export interface SnapshotMetadata {
  page: {
    path: string;
    title: string;
  };
  area: {
    element: string;
    role?: string;
    label?: string;
    testId?: string;
    heading?: string;
  };
  headings?: string[];
  text?: string;
  links?: SnapshotLink[];
  tables?: SnapshotTable[];
  truncated?: boolean;
}

export interface Agent {
  name: string;
  displayName: string;
  description?: string;
  status?: string;
}

export const enum LLMProvider {
  Local = 'ollama',
  OpenAI = 'openai',
  Gemini = 'gemini',
  Bedrock = 'bedrock',
  GenericOpenAI = 'generic-openai',
}

// Storage keys for user preferences
export const enum StorageKey {
  ENABLE_AUTO_SCROLL = 'enable_auto_scroll',
  ENABLE_DESKTOP_NOTIFICATIONS = 'enable_desktop_notifications',
}

// Chat session flags, kept until the page is reloaded
export const enum SessionKey {
  DISMISSED_AGENT_RECOMMENDATION = 'dismissed-agent-recommendation',
  DISMISSED_DESKTOP_NOTIFICATIONS_INFO = 'dismissed-desktop-notifications-info',
}

export interface Preferences {
  [StorageKey.ENABLE_AUTO_SCROLL]?: boolean;
  [StorageKey.ENABLE_DESKTOP_NOTIFICATIONS]?: boolean;
}

export const enum NotificationType {
  MESSAGE = 'message',
  INSTALL = 'install'
}

/**
 * Steps and their statuses in the installation process of the AI agent.
 */
export const enum InstallStep {
  Repository = 'repository',
  Agent = 'agent',
  Configure = 'configure',
  Apply = 'apply',
}

export const enum InstallStepStatus {
  Pending = 'pending',
  Ready = 'ready',
  InProgress = 'inProgress',
  Done = 'done',
  Error = 'error',
}
