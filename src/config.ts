/**
 * 应用配置：对应原 Python 版 study_agent/config.py。
 * 所有参数通过环境变量注入，行为与原版一致。
 */
import path from "node:path";

export interface AppConfig {
  workspaceRoot: string;
  notesDir: string;
  dbPath: string;
  llmApiKey: string;
  llmBaseUrl: string;
  cheapModel: string;
  strongModel: string;
  tier1MaxTokens: number;
  tier2MaxTokens: number;
  desiredRetention: number;
}

function resolveFrom(root: string, value: string): string {
  return path.isAbsolute(value) ? path.resolve(value) : path.resolve(root, value);
}

export function configFromEnv(workspaceRoot?: string): AppConfig {
  const root = path.resolve(workspaceRoot ?? process.cwd());
  const notesDir = resolveFrom(root, process.env.STUDY_NOTES_DIR ?? path.join(root, "notes"));
  const dbPath = resolveFrom(root, process.env.STUDY_DB_PATH ?? path.join(root, "data", "study.db"));

  return {
    workspaceRoot: root,
    notesDir,
    dbPath,
    llmApiKey: (process.env.LLM_API_KEY ?? "").trim(),
    llmBaseUrl: (process.env.LLM_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, ""),
    cheapModel: process.env.LLM_CHEAP_MODEL ?? "gpt-4o-mini",
    strongModel: process.env.LLM_STRONG_MODEL ?? "gpt-4o",
    tier1MaxTokens: parseInt(process.env.TOKEN_BUDGET_TIER1 ?? "180", 10),
    tier2MaxTokens: parseInt(process.env.TOKEN_BUDGET_TIER2 ?? "380", 10),
    desiredRetention: parseFloat(process.env.FSRS_RETENTION ?? "0.90"),
  };
}
