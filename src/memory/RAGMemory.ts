import fs from 'fs';
import path from 'path';
import OpenAI from 'openai';
import dotenv from 'dotenv';
dotenv.config();

export interface MemoryChunk {
  id: string;
  filename: string;
  content: string;
  embedding?: number[];
}

/**
 * Super lightweight RAG (Retrieve-And-Generate) implementation.
 * Stores text chunk semantic vectors in a local .json file simulating an embedded DB (like Chroma).
 */
export class RAGMemoryManager {
  private chunks: MemoryChunk[] = [];
  private dbPath: string;
  private openai: OpenAI | null = null;

  constructor(workspaceDir: string) {
    this.dbPath = path.join(workspaceDir, '.mas_vector_db.json');
    if (process.env.OPENAI_API_KEY) {
      this.openai = new OpenAI();
    }
    this.restore();
  }

  private restore() {
    if (fs.existsSync(this.dbPath)) {
      try {
        const data = fs.readFileSync(this.dbPath, 'utf8');
        this.chunks = JSON.parse(data);
      } catch (e) {
        console.warn("[RAG] Failed to restore localized vector db.", e);
      }
    }
  }

  private save() {
    fs.writeFileSync(this.dbPath, JSON.stringify(this.chunks, null, 2));
  }

  /**
   * Generates embeddings and saves the code snippet into the vector store.
   */
  async ingestCodeSnippet(filename: string, content: string): Promise<void> {
    const chunk: MemoryChunk = { id: Math.random().toString(36).substring(7), filename, content };

    if (this.openai) {
      try {
        const response = await this.openai.embeddings.create({
          model: "text-embedding-3-small",
          input: content
        });
        chunk.embedding = response.data[0].embedding;
      } catch (e) {
        console.warn("[RAG] Semantic embedding failed; falling back to raw-text indexing.", e);
      }
    }

    this.chunks.push(chunk);
    this.save();
  }

  /**
   * Calculates cosine similarity between two vectors.
   */
  private cosineSimilarity(vecA: number[], vecB: number[]): number {
    let dotProduct = 0, normA = 0, normB = 0;
    for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] ** 2;
        normB += vecB[i] ** 2;
    }
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  /**
   * Searches the entire project namespace sequentially using semantic vector distance computation.
   * Prevents agents from blindly dumping 200,000 tokens of file data into the prompt.
   */
  async semanticSearch(query: string, topK: number = 3): Promise<MemoryChunk[]> {
    if (!this.openai) {
       // Naive keyword fallback
       const tokens = query.toLowerCase().split(' ');
       return this.chunks
          .map(c => ({
            chunk: c, 
            score: tokens.filter(t => c.content.toLowerCase().includes(t)).length
          }))
          .sort((a,b) => b.score - a.score)
          .slice(0, topK)
          .map(x => x.chunk);
    }

    // Authentic RAG distance check
    try {
      const response = await this.openai.embeddings.create({
        model: "text-embedding-3-small",
        input: query
      });
      const queryVec = response.data[0].embedding;

      return this.chunks
        .filter(c => !!c.embedding)
        .map(c => ({
          chunk: c, 
          score: this.cosineSimilarity(queryVec, c.embedding!)
        }))
        .sort((a,b) => b.score - a.score)
        .slice(0, topK)
        .map(x => x.chunk);
    } catch {
      return [];
    }
  }
}
