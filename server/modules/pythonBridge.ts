import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';

export type QuantTask =
  | 'performance'
  | 'risk'
  | 'benchmark'
  | 'diversification'
  | 'optimize'
  | 'backtest'
  | 'monte_carlo'
  | 'scenario';

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const PYTHON_RESULT_CACHE = new Map<string, CacheEntry>();
const MAX_CACHE_ENTRIES = 120;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function buildCacheKey(task: QuantTask, payload: unknown): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${task}:${JSON.stringify(payload)}`)
    .digest('hex');
  return `${task}:${hash}`;
}

function setCached(key: string, value: unknown): void {
  if (PYTHON_RESULT_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = PYTHON_RESULT_CACHE.keys().next().value;
    if (oldestKey) PYTHON_RESULT_CACHE.delete(oldestKey);
  }
  PYTHON_RESULT_CACHE.set(key, {
    value,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

export function clearQuantCache(): void {
  PYTHON_RESULT_CACHE.clear();
}

export async function runPythonQuantTask<T = any>(
  task: QuantTask,
  payload: Record<string, unknown>,
  options: { useCache?: boolean; timeoutMs?: number } = {}
): Promise<{ result: T; executionMs: number; cached: boolean }> {
  const useCache = options.useCache !== false;
  const timeoutMs = options.timeoutMs ?? 25000;
  const cacheKey = useCache ? buildCacheKey(task, payload) : '';

  if (useCache) {
    const hit = PYTHON_RESULT_CACHE.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return {
        result: hit.value as T,
        executionMs: 0.1,
        cached: true,
      };
    }
  }

  const start = performance.now();
  const stdoutText = await new Promise<string>((resolve, reject) => {
    const proc = spawn('python3', ['-m', 'quant_engine.cli'], {
      cwd: process.cwd(),
      env: { ...process.env, PYTHONPATH: process.cwd() },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`Quantitative engine timed out after ${timeoutMs}ms for task '${task}'`));
    }, timeoutMs);

    let out = '';
    let err = '';

    proc.stdout.on('data', (chunk) => {
      out += chunk.toString('utf8');
    });
    proc.stderr.on('data', (chunk) => {
      err += chunk.toString('utf8');
    });

    proc.on('error', (procErr) => {
      clearTimeout(timer);
      reject(procErr);
    });

    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`Python quant engine exited with code ${code}: ${err || out}`));
        return;
      }
      resolve(out);
    });

    proc.stdin.write(JSON.stringify({ task, payload }));
    proc.stdin.end();
  });

  const executionMs = Number((performance.now() - start).toFixed(2));
  const parsed = JSON.parse(stdoutText) as T;

  if (useCache && !(parsed as any)?.error) {
    setCached(cacheKey, parsed);
  }

  return { result: parsed, executionMs, cached: false };
}
