import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import path from 'path';

const execAsync = promisify(exec);

export interface SandboxConfig {
  taskId: string;
  image?: string;
  mountPaths?: string[]; // Absolute host paths to mount readonly into /workspace context
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
}

/**
 * Ephemeral sandbox manager executing constraints.
 * Spawns dynamic Docker containers and runs commands securely via 'docker exec'.
 */
export class DockerSandboxManager {
  private activeContainers: Map<string, string> = new Map();

  async createSessionSandbox(config: SandboxConfig): Promise<string> {
    const { taskId, image = 'node:20-alpine', mountPaths = [] } = config;
    const containerName = `mas_sandbox_$\{taskId}_$\{Math.random().toString(36).substring(7)}`;
    
    // Construct volume mapping args
    const volumeArgs = mountPaths.map(p => `-v "$\{p}:/workspace/$\{path.basename(p)}:ro"`).join(' ');

    // Spin up container that sleeps forever so we can exec into it
    const command = `docker run -d --name $\{containerName} $\{volumeArgs} -w /workspace $\{image} tail -f /dev/null`;

    console.log(`[Sandbox] Spawning container: $\{containerName}`);
    try {
      await execAsync(command);
    } catch (e: any) {
      throw new Error(`Failed to create sandbox: $\{e.message}`);
    }

    this.activeContainers.set(taskId, containerName);
    return containerName;
  }

  /**
   * Executes a command inside the sandbox and streams output back.
   */
  async runCommandInSandbox(taskId: string, command: string): Promise<CommandResult> {
    const containerId = this.activeContainers.get(taskId);
    if (!containerId) {
      throw new Error("No sandbox container exists for this task.");
    }
    
    console.log(`[Sandbox:$\{containerId}] Executing: $\{command}`);

    return new Promise((resolve) => {
      let stdoutData = '';
      let stderrData = '';

      // We use sh -c to ensure shell compatibility inside the alpine/node container
      const child = spawn('docker', ['exec', containerId, 'sh', '-c', command]);

      child.stdout.on('data', (data) => {
        const chunk = data.toString();
        stdoutData += chunk;
        // Allows Streaming to the Terminal UI later
        // process.stdout.write(`[Sandbox:$\{containerId}] $\{chunk}`);
      });

      child.stderr.on('data', (data) => {
        const chunk = data.toString();
        stderrData += chunk;
        // process.stderr.write(`[Sandbox:$\{containerId}] $\{chunk}`);
      });

      child.on('close', (code) => {
        resolve({
          stdout: stdoutData.trim(),
          stderr: stderrData.trim(),
          exitCode: code
        });
      });
      
      child.on('error', (err) => {
        resolve({
          stdout: stdoutData.trim(),
          stderr: stderrData + `\\nExecution error: $\{err.message}`,
          exitCode: 1
        });
      });
    });
  }

  async destroySessionSandbox(taskId: string): Promise<void> {
    const containerId = this.activeContainers.get(taskId);
    if (containerId) {
      console.log(`[Sandbox] Destroying container $\{containerId}`);
      try {
        await execAsync(`docker rm -f $\{containerId}`);
      } catch (e) {
        console.error(`[Sandbox] Failed to destroy container $\{containerId}: $\{e}`);
      }
      this.activeContainers.delete(taskId);
    }
  }
}
