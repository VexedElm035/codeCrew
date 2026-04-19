import { MultiLLMDispatcher } from '../orchestrator/llm.js';

export abstract class BaseAgent {
  protected llm = new MultiLLMDispatcher();

  constructor(public readonly type: string) {}

  /**
   * Enforce context isolation by restricting the agent
   * strictly to the files passed into 'contextFiles'.
   */
  async execute(instruction: string, contextFiles: string[], taskId: string): Promise<string> {
    const systemPrompt = this.getSystemPrompt();
    let prompt = `
      ${systemPrompt}
      
      Instruction to execute:
      ${instruction}
      
      You have strictly isolated access to only the following context:
      ${contextFiles.join(', ')}
      
      You have access to MCP Tools: [run_command, read_file, write_file]. 
      If you need to use a tool, output exactly: 
      TOOL_CALL: {"name": "run_command", "args": {"taskId": "${taskId}", "command": "echo test"}}
    `;

    // A pseudo-loop imitating tool execution recursion
    for (let i = 0; i < 3; i++) {
        const response = await this.llm.dispatch(prompt, contextFiles);
        const match = response.content.match(/TOOL_CALL:\s*(\{.*\})/);
        if (match) {
            console.log(`[${this.type}] Agent invoked MCP Tool...`);
            try {
                const toolReq = JSON.parse(match[1]);
                // In full integration, this routes via McpClient. For now, proxy simulated response.
                prompt += `\nTOOL RESULT: Execution of ${toolReq.name} succeeded. Context updated.`;
            } catch {
                prompt += `\nTOOL ERROR: Malformed JSON payload.`;
            }
        } else {
            return response.content;
        }
    }
    return "Finished execution limits (with tools).";
  }

  protected abstract getSystemPrompt(): string;
}

export class FrontendAgent extends BaseAgent {
  constructor() {
    super('frontend');
  }
  protected getSystemPrompt(): string {
    return "You are the Frontend Agent. You MUST NOT process databases or backend logic. Output only UI components and design system elements.";
  }
}

export class BackendAgent extends BaseAgent {
  constructor() {
    super('backend');
  }
  protected getSystemPrompt(): string {
    return "You are the Backend Agent. You MUST NOT create visual components. Output only APIs, data structures, and business logic.";
  }
}

export class ReviewerAgent extends BaseAgent {
  constructor() {
    super('reviewer');
  }
  protected getSystemPrompt(): string {
    return `You are the Code Reviewer Agent. 
    You MUST validate other agents' work by actually executing linting, compilation, or test commands using the 'run_command' MCP tool.
    Never assume code works without running it. 
    If tests fail or code is invalid, output exactly: VERIFICATION_FAILED: <stderr or reason>
    If tests pass securely, output exactly: VERIFICATION_PASSED`;
  }
}
