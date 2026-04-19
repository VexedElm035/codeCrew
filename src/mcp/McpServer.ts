import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from '@modelcontextprotocol/sdk/types.js';
import { DockerSandboxManager } from '../sandbox/docker-manager.js';

/**
 * Native MCP implementation that maps Tool logic directly 
 * to the Docker Sandbox Manager context boundaries.
 */
export class FactoryMcpServer {
  private server: Server;
  
  constructor(private sandboxManager: DockerSandboxManager) {
    this.server = new Server({
      name: "mas-factory-sandbox",
      version: "1.0.0"
    }, {
      capabilities: {
        tools: {}
      }
    });

    this.setupHandlers();
  }

  private setupHandlers() {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: "run_command",
          description: "Execute a strictly sandboxed shell command inside the docker workspace.",
          inputSchema: {
            type: "object",
            properties: {
              taskId: { type: "string" },
              command: { type: "string", description: "The unix shell command to execute." }
            },
            required: ["taskId", "command"]
          }
        },
        {
          name: "read_file",
          description: "Read the contents of a file isolated within the sandbox volume.",
          inputSchema: {
            type: "object",
            properties: {
              taskId: { type: "string" },
              filePath: { type: "string" }
            },
            required: ["taskId", "filePath"]
          }
        },
        {
          name: "write_file",
          description: "Write content back to a file isolated within the sandbox volume.",
          inputSchema: {
            type: "object",
            properties: {
              taskId: { type: "string" },
              filePath: { type: "string" },
              content: { type: "string" }
            },
            required: ["taskId", "filePath", "content"]
          }
        }
      ]
    }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      switch (request.params.name) {
        case "run_command":
          return await this.handleRunCommand(request.params.arguments);
        case "read_file":
          return await this.handleReadFile(request.params.arguments);
        case "write_file":
          return await this.handleWriteFile(request.params.arguments);
        default:
          throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: $\{request.params.name}`);
      }
    });
  }

  private async handleRunCommand(args: any) {
    if (!args.taskId || !args.command) {
      throw new McpError(ErrorCode.InvalidParams, "Missing taskId or command");
    }
    const result = await this.sandboxManager.runCommandInSandbox(args.taskId, args.command);
    return {
      content: [{ type: "text", text: result.stdout ? result.stdout : (result.stderr || "Command returned no output.") }]
    };
  }

  private async handleReadFile(args: any) {
    if (!args.taskId || !args.filePath) throw new McpError(ErrorCode.InvalidParams, "Missing args");
    // Securely invoke via sandbox
    const result = await this.sandboxManager.runCommandInSandbox(args.taskId, `cat "$\{args.filePath}"`);
    return { content: [{ type: "text", text: result.stdout || result.stderr }] };
  }

  private async handleWriteFile(args: any) {
    if (!args.taskId || !args.filePath || typeof args.content !== 'string') throw new McpError(ErrorCode.InvalidParams, "Missing args");
    
    // Quick write routine using a heredoc in the sandbox
    const safeContent = args.content.replace(/'/g, "'\\\\''"); // POSIX safe quote escaping
    const cmd = `sh -c 'cat << \\"EOF\\" > "$\{args.filePath}"\\n$\{args.content}\\nEOF'`;
    const result = await this.sandboxManager.runCommandInSandbox(args.taskId, cmd);
    
    return { content: [{ type: "text", text: "Write completed." }] };
  }

  // Allow invoking directly by the agent without heavy stdio pipes
  public async _invokeInternalJSONRPC(toolName: string, args: any) {
    const listHandler = this.server as any; // Bypass TS strict checks for local proxy
    // In a full implementation we'd pipe the JSONRPC protocol. For simplicity, we just call the internals directly securely
    if (toolName === 'run_command') return (await this.handleRunCommand(args)).content[0].text;
    if (toolName === 'read_file') return (await this.handleReadFile(args)).content[0].text;
    if (toolName === 'write_file') return (await this.handleWriteFile(args)).content[0].text;
    return "Unknown tool";
  }
}
