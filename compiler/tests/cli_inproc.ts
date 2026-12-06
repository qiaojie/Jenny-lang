// ============================================================================
// cli_inproc —— 测试进程内调用 jenny / spec_audit CLI 的隔离捕获封装
//
// 用于替代单元测试中数百次重复的 spawnSync("node", ["src/jenny.ts", ...])，
// 保持退出码、stdout、stderr 与真实子进程逐字节一致；各测试套件仍保留 1–2 条
// 真实子进程 CLI 冒烟测试以守住入口壳与参数解析路径。
// ============================================================================

import { runJennySync } from "../src/jenny_cli.ts";
import { resetCompilerState } from "../src/state_reset.ts";

export interface InProcOptions {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

export interface InProcResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** 拦截 process.stdout.write / process.stderr.write（含 console.log / console.error）并在 finally 恢复现场 */
export function captureProcessIO<T>(fn: () => T, opts?: InProcOptions): { readonly value: T; readonly stdout: string; readonly stderr: string } {
  const outChunks: string[] = [];
  const errChunks: string[] = [];
  const origStdoutWrite = process.stdout.write.bind(process.stdout);
  const origStderrWrite = process.stderr.write.bind(process.stderr);
  const prevCwd = opts?.cwd !== undefined ? process.cwd() : null;
  const savedEnv: Array<readonly [string, string | undefined]> = [];

  const captureInto = (target: string[]) =>
    ((chunk: string | Uint8Array, encodingOrCb?: BufferEncoding | ((err?: Error | null) => void), cb?: (err?: Error | null) => void): boolean => {
      const enc = typeof encodingOrCb === "string" ? encodingOrCb : "utf8";
      target.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString(enc));
      const done = typeof encodingOrCb === "function" ? encodingOrCb : cb;
      if (done) done(null);
      return true;
    }) as typeof process.stdout.write;

  if (opts?.env !== undefined) {
    for (const [k, v] of Object.entries(opts.env)) {
      savedEnv.push([k, process.env[k]]);
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
  if (opts?.cwd !== undefined) process.chdir(opts.cwd);
  process.stdout.write = captureInto(outChunks);
  process.stderr.write = captureInto(errChunks);
  try {
    const value = fn();
    return { value, stdout: outChunks.join(""), stderr: errChunks.join("") };
  } finally {
    process.stdout.write = origStdoutWrite;
    process.stderr.write = origStderrWrite;
    if (prevCwd !== null) process.chdir(prevCwd);
    for (let i = savedEnv.length - 1; i >= 0; i -= 1) {
      const [k, oldV] = savedEnv[i]!;
      if (oldV === undefined) delete process.env[k];
      else process.env[k] = oldV;
    }
  }
}

/** 进程内同步运行 `jenny` CLI（等价于 `node src/jenny.ts ...args`），前后自动重置编译器状态 */
export function runJennyInProcess(args: readonly string[], opts?: InProcOptions): InProcResult {
  resetCompilerState();
  try {
    const { value, stdout, stderr } = captureProcessIO(() => runJennySync(args), opts);
    return { status: value, stdout, stderr };
  } finally {
    resetCompilerState();
  }
}
