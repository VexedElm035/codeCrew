# MAS Factory

Welcome to **MAS Factory**, a scalable, modular Multi-Agent System (MAS) for automated software development. Built with React (Ink), TypeScript, and the Anthropic SDK.

## Features

- **Central Orchestrator**: Manages task decomposition and delegation.
- **Specialized Agents**: Focused problem-solving agents with strict context isolation.
- **Sandboxed Execution**: Secure Docker-based environment for agent workflows.
- **Human-in-the-Loop TUI**: Interactive terminal UI for visualizing and validating tasks.

## Setup & Installation

1. Ensure you have Node.js installed (v16.14+ recommended).
2. Install the necessary dependencies:

   ```bash
   npm install
   ```

3. Configure environment variables. Copy the example `.env` file and fill in the missing values:

   ```bash
   cp .env.example .env
   ```

## Usage

To start MAS Factory in development mode using `tsx`, run:

```bash
npm run dev
```

## Available Scripts

- \`npm run dev\`: Runs the CLI tool via \`tsx\` in your console.
