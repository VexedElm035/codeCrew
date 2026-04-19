import fs from 'fs';
import path from 'path';
import { MultiLLMDispatcher } from './llm.js';
import { RAGMemoryManager } from '../memory/RAGMemory.js';
import { FrontendAgent, BackendAgent, ReviewerAgent, BaseAgent } from '../agents/base-agent.js';

export interface TaskNode {
  id: string;
  type: 'frontend' | 'backend' | 'reviewer';
  instruction: string;
  dependencies: string[];
  status: 'pending' | 'running' | 'done' | 'failed';
  contextFiles: string[];
}

export class GatewayOrchestrator {
  private llm = new MultiLLMDispatcher();
  public tasks: Map<string, TaskNode> = new Map();
  public memory: RAGMemoryManager;

  constructor() {
    this.memory = new RAGMemoryManager(process.cwd());
    this.restoreCheckpoint();
  }

  public checkpoint() {
    const dumped = Array.from(this.tasks.values());
    fs.writeFileSync('mas_checkpoint.json', JSON.stringify(dumped, null, 2));
  }

  public restoreCheckpoint() {
    if (fs.existsSync('mas_checkpoint.json')) {
      try {
         const dumped: TaskNode[] = JSON.parse(fs.readFileSync('mas_checkpoint.json', 'utf8'));
         dumped.forEach(t => this.tasks.set(t.id, t));
         console.log("[Gateway] Restored DAG checkpoint.");
      } catch(e) {}
    }
  }

  async decomposeHighLevelInstruction(instruction: string): Promise<TaskNode[]> {
    // Uses the LLM to break down tasks into DAG
    const prompt = `
      Decompose the following instruction into an array of frontend, backend, and reviewer tasks.
      Output ONLY valid JSON in the exact format shown below, nothing else:
      [
        { "id": "t1", "type": "backend", "instruction": "task details", "dependencies": [], "contextFiles": [] },
        { "id": "t2", "type": "frontend", "instruction": "task details", "dependencies": ["t1"], "contextFiles": [] }
      ]

      Instruction: ${instruction}
    `;

    try {
      const resp = await this.llm.dispatch(prompt, []);
      // Quick JSON extraction heuristic
      const match = resp.content.match(/\\[.*?\\]/s);
      if (match) {
        let tasks: TaskNode[] = JSON.parse(match[0]);
        // Default statuses
        tasks = tasks.map(t => ({ ...t, status: 'pending' as const }));
        tasks.forEach(t => this.tasks.set(t.id, t));
        this.checkpoint();
        return tasks;
      }
    } catch (e) {
      console.error("[Gateway] DAG parsing failed:", e);
    }
    
    throw new Error('Failed to parse a valid DAG from the orchestrator model.');
  }

  async runNode(taskId: string, retries = 0, previousFeedback: string = ''): Promise<void> {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error('Task not found');

    task.status = 'running';
    console.log(`[Gateway] Spawning ${task.type} agent for task ${task.id} (Attempt ${retries+1})...`);

    // Instantiate exact agent subclass
    let agent: BaseAgent;
    if (task.type === 'frontend') agent = new FrontendAgent();
    else if (task.type === 'backend') agent = new BackendAgent();
    else agent = new ReviewerAgent();

    let execInstruction = task.instruction;
    if (previousFeedback) {
        execInstruction += `\n\nPREVIOUS ATTEMPT FAILED. FEEDBACK:\n${previousFeedback}\nPlease fix your implementation based on this error.`;
    }

    // Actual Sandboxed execution simulation mapped through MCP
    const response = await agent.execute(execInstruction, task.contextFiles || [], task.id);
    
    // Failure Recovery Logic via LLM Semantic Verification
    let verifiedSuccess = true;
    if (task.type === 'reviewer' && response.includes('VERIFICATION_FAILED')) {
      verifiedSuccess = false;
    }

    if (!verifiedSuccess && retries < 3) {
      console.warn(`[Gateway] ${task.type} agent validation failed. Feedback: ${response}. Retrying...`);
      task.status = 'pending';
      return this.runNode(taskId, retries + 1, response);
    } else if (!verifiedSuccess) {
      task.status = 'failed';
      throw new Error(`Task ${task.id} failed after maximum retries.`);
    }

    task.status = 'done';
    this.checkpoint();
  }
}
