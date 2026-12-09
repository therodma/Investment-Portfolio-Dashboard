import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { executeTsQuantTask, QuantTask } from './tsQuantEngine.js';

export type { QuantTask };

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

const QUANT_RESULT_CACHE = new Map<string, CacheEntry>();
const MAX_CACHE_ENTRIES = 120;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

// Detected once so repeated requests never suffer failed spawn overhead
let resolvedPythonBin: string | null | undefined = undefined;

function detectPythonBinary(): string | null {
  if (resolvedPythonBin !== undefined) return resolvedPythonBin;

  const candidates = [
    process.env.PYTHON_BIN,
    '/usr/bin/python3',
    '/usr/local/bin/python3',
    '/opt/homebrew/bin/python3',
    'python3',
    'python',
  ].filter((p): p is string => Boolean(p && p.trim()));

  // Also ensure quant_engine directory exists before trying Python
  const hasQuantModule = fs.existsSync(`${process.cwd()}/quant_engine/cli.py`);
  if (!hasQuantModule) {
    resolvedPythonBin = null;
    return null;
  }

  // Prefer explicit absolute path if present; otherwise try bare 'python3' / 'python'
  for (const bin of candidates) {
    if (bin.startsWith('/')) {
      if (fs.existsSync(bin)) {
        resolvedPythonBin = bin;
        return bin;
      }
    } else {
      resolvedPythonBin = bin;
      return bin;
    }
  }

  resolvedPythonBin = null;
  return null;
}

function buildCacheKey(task: QuantTask, payload: unknown): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${task}:${JSON.stringify(payload)}`)
    .digest('hex');
  return `${task}:${hash}`;
}

function setCached(key: string, value: unknown): void {
  if (QUANT_RESULT_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = QUANT_RESULT_CACHE.keys().next().value;
    if (oldestKey) QUANT_RESULT_CACHE.delete(oldestKey);
  }
  QUANT_RESULT_CACHE.set(key, {
    value,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

export function clearQuantCache(): void {
  QUANT_RESULT_CACHE.clear();
}

function spawnPythonOnce(
  bin: string,
  task: QuantTask,
  payload: Record<string, unknown>,
  timeoutMs: number
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const proc = spawn(bin, ['-m', 'quant_engine.cli'], {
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
    const hit = QUANT_RESULT_CACHE.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return {
        result: hit.value as T,
        executionMs: 0.1,
        cached: true,
      };
    }
  }

  const start = performance.now();
  let parsed: T | null = null;
  const pythonBin = detectPythonBinary();

  if (pythonBin) {
    try {
      const stdoutText = await spawnPythonOnce(pythonBin, task, payload, timeoutMs);
      parsed = JSON.parse(stdoutText) as T;
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isMissingBinary =
        err?.code === 'ENOENT' ||
        msg.includes('ENOENT') ||
        msg.includes('not found') ||
        msg.includes('No such file');
      if (isMissingBinary) {
        console.warn(`[QuantEngine] Python binary '${pythonBin}' unavailable (${msg}); switching to native TypeScript engine.`);
        resolvedPythonBin = null;
      } else {
        console.warn(`[QuantEngine] Python execution failed for '${task}' (${msg}); using native TypeScript engine.`);
      }
    }
  }

  if (parsed === null) {
    parsed = executeTsQuantTask<T>(task, payload);
  }

  const executionMs = Number((performance.now() - start).toFixed(2));

  if (useCache && !(parsed as any)?.error) {
    setCached(cacheKey, parsed);
  }

  return { result: parsed, executionMs, cached: false };
}
