export interface AgentReponse {
  agent?: string | null;
  mcpTool?: Tool;
}
export interface LlmResponseArgs {
  agentResponses?: AgentReponse[];
  text?: string | string[];
  chunkSize?: number;
  uiTools?: Tool[];
  trackUsage?: boolean;
}

export interface Tool {
  name: string;
  args: object | object[];
}

export interface InstallRancherAIServiceArgs {
  waitForAIServiceReady?: boolean;
}

export interface PlanningTaskResponse {
  summary: string;
  additionalInfo?: string;
  agent: string;
  result?: {
    status: 'completed' | 'error' | 'failed' | 'pending' | 'in_progress' | 'canceled' | 'unknown';
    message: string;
  }
}

declare global {
  namespace Cypress {
    interface Chainable {
      enqueueLLMResponse(args: LlmResponseArgs): void;
      clearLLMResponses(): void;
      cleanChatHistory(): void;
      installRancherAIService(args?: InstallRancherAIServiceArgs): void;
      uninstallRancherAIService(): void;
      redeployRancherAIAgent(args?: InstallRancherAIServiceArgs): void;
      waitForAIAgentRollout(): void;
      deleteRancherAIAgentDeployment(): void;
      restoreRancherAIAgentDeployment(args?: InstallRancherAIServiceArgs): void;
      updateAiAssistantConfigs(data: Record<string, string>): void;
      agentDBPersistencyEnabled(value: boolean): void;
      createAgentConfig(config: object): void;
      updateAgentConfig(config: object): void;
      deleteAgentConfig(config: object): void;
      installUIToolsDefinition(): void;
      updateUIToolsDefinition(): void;
      uninstallUIToolsDefinition(): void;
      enqueuePlanningResponse(tasks: PlanningTaskResponse[]): void;
      // Utils for screenshots and video recording
      setFullScreen(): void;
    }
  }
}

export {};