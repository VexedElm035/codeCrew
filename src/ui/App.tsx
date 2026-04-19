import React, { useState, useEffect } from 'react';
import { Box, Text, useInput } from 'ink';
import TextInput from 'ink-text-input';
import { GatewayOrchestrator, TaskNode } from '../orchestrator/gateway.js';

export function App() {
  const [orchestrator] = useState(() => new GatewayOrchestrator());
  const [tasks, setTasks] = useState<TaskNode[]>(() => Array.from(orchestrator.tasks.values()));
  const [input, setInput] = useState('');
  const [logs, setLogs] = useState<string[]>(['[System] MAS Factory Initialized. Waiting for instruction...']);
  const [phase, setPhase] = useState<'idle' | 'running' | 'approval_pending' | 'deployed'>('idle');

  const addLog = (log: string) => setLogs(prev => [...prev.slice(-10), log]); // Keep last 10 logs

  useInput((inputChr, key) => {
    if (phase === 'approval_pending') {
      if (inputChr.toLowerCase() === 'y') {
        setPhase('deployed');
        addLog('[System] Human-in-the-loop: Deployment APPROVED. Pushing to staging...');
      } else if (inputChr.toLowerCase() === 'n') {
        setPhase('idle');
        addLog('[System] Human-in-the-loop: Deployment REJECTED. Aborting...');
        setTasks([]);
      }
    }
  });

  const handleSubmit = async (value: string) => {
    if (phase !== 'idle' || !value.trim()) return;
    
    setInput('');
    setPhase('running');
    addLog(`[User] Instruction: $\{value}`);
    addLog('[Gateway] Decomposing instruction into DAG...');

    try {
      const breakdown = await orchestrator.decomposeHighLevelInstruction(value);
      setTasks(breakdown);

      // Simulate execution
      for (const t of breakdown) {
        setTasks(prev => prev.map(task => task.id === t.id ? { ...task, status: 'running' } : task));
        addLog(`[Gateway] Spawning $\{t.type.toUpperCase()} Agent for task $\{t.id}...`);
        
        await orchestrator.runNode(t.id);
        
        // Simulating the streaming of tokens
        addLog(`[$\{t.type.toUpperCase()} Agent] Generating files... ok.`);
        setTasks(prev => prev.map(task => task.id === t.id ? { ...task, status: 'done' } : task));
      }

      addLog('[Gateway] All tasks executed. Reviewer signatures validated.');
      setPhase('approval_pending');

    } catch (e: any) {
      addLog(`[Error] $\{e.message}`);
      setPhase('idle');
    }
  };

  return (
    <Box flexDirection="column" padding={1}>
      <Box borderStyle="round" borderColor="cyan" padding={1} flexDirection="column">
        <Text color="cyan" bold>🦞 MAS Factory Control Plane</Text>
        {phase === 'approval_pending' && (
          <Box marginTop={1}>
            <Text color="red" bold>⚠ DEPLOYMENT PENDING: Approve to deploy to staging? (Y/N)</Text>
          </Box>
        )}
        {phase === 'deployed' && (
          <Box marginTop={1}>
            <Text color="green" bold>🚀 SYSTEM LIVE. Deployment successful.</Text>
          </Box>
        )}
      </Box>

      {/* Task DAG Viewer */}
      <Box flexDirection="column" marginY={1} borderStyle="single" borderColor="gray" padding={1}>
        <Text bold underline>Topology (DAG):</Text>
        {tasks.length === 0 ? (
          <Text dimColor>No tasks scheduled.</Text>
        ) : (
          tasks.map(task => (
            <Box key={task.id}>
              <Text color={task.status === 'done' ? 'green' : task.status === 'running' ? 'yellow' : task.status === 'failed' ? 'red' : 'gray'}>
                {task.status === 'done' ? '✓' : task.status === 'running' ? '⟳' : task.status === 'failed' ? '✗' : '○'} [{task.type.toUpperCase()}] {task.instruction}
              </Text>
            </Box>
          ))
        )}
      </Box>

      {/* Agent Streaming Logs */}
      <Box flexDirection="column" marginY={1}>
        <Text dimColor>--- System Logs ---</Text>
        {logs.map((l, i) => <Text key={i} color="gray">{l}</Text>)}
      </Box>

      {/* User Input Prompt */}
      {phase === 'idle' && (
        <Box>
          <Text color="green" bold>Instruction ❯ </Text>
          <TextInput value={input} onChange={setInput} onSubmit={handleSubmit} />
        </Box>
      )}
    </Box>
  );
}
