import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import dotenv from 'dotenv';

dotenv.config();

// Define generic LLM response model
export interface LLMResponse {
  content: string;
  source: 'local' | 'openai' | 'anthropic';
}

export class MultiLLMDispatcher {
  async dispatch(prompt: string, contextBlocks: string[]): Promise<LLMResponse> {
    try {
      // Step 1: Attempt local LLM
      const localResult = await this.queryLocal(prompt, contextBlocks);
      if (localResult) return { content: localResult, source: 'local' };
    } catch (e) {
      console.warn("Local LLM failed, falling back to OpenAI...");
    }

    try {
      // Step 2: Attempt OpenAI
      const openaiResult = await this.queryOpenAI(prompt, contextBlocks);
      if (openaiResult) return { content: openaiResult, source: 'openai' };
    } catch (e) {
      console.warn("OpenAI failed, falling back to Anthropic...");
    }

    try {
      // Step 3: Attempt Anthropic
      const anthropicResult = await this.queryAnthropic(prompt, contextBlocks);
      if (anthropicResult) return { content: anthropicResult, source: 'anthropic' };
    } catch (e) {
      throw new Error("All LLM providers in the fallback chain have failed.");
    }

    throw new Error("Unable to retrieve response from any LLM provider.");
  }

  private async queryLocal(prompt: string, ctx: string[]): Promise<string | null> {
    const ollamaHost = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
    try {
      const response = await fetch(`$\{ollamaHost}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'llama3.1', // configurable
          prompt: `$\{prompt}\\nContext: $\{ctx.join('\\n')}`,
          stream: false
        })
      });
      if (!response.ok) return null;
      const data = await response.json();
      return (data as any).response || null;
    } catch {
      return null;
    }
  }

  private async queryOpenAI(prompt: string, ctx: string[]): Promise<string | null> {
    if (!process.env.OPENAI_API_KEY) return null;
    try {
      const openai = new OpenAI();
      const completion = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: "You are an agent operating in an isolated workspace." },
          { role: "user", content: `$\{prompt}\\nContext: $\{ctx.join('\\n')}` }
        ],
      });
      return completion.choices[0].message?.content || null;
    } catch {
      return null;
    }
  }

  private async queryAnthropic(prompt: string, ctx: string[]): Promise<string | null> {
    if (!process.env.ANTHROPIC_API_KEY) return null;
    try {
      const anthropic = new Anthropic();
      const msg = await anthropic.messages.create({
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 1024,
        messages: [
          { role: "user", content: `$\{prompt}\\nContext: $\{ctx.join('\\n')}` }
        ],
      });
      
      const content = msg.content[0];
      if (content && content.type === 'text') {
        return content.text;
      }
      return null;
    } catch {
      return null;
    }
  }
}
