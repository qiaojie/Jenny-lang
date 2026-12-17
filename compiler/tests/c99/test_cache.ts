// ============================================================================
// tests/c99/test_cache —— E49 / E50 共用持久化 C99 编译缓存目录解析
//
// 让 E49 全部子套件与 E50（c99_diff）共享同一份 `compiler/.jenny-cache/c99_shared`
// 下的 `rt/`（libjenny_rt.a）、`bin/`（内容寻址可执行文件）与 `chk/`（compile-only），
// 避免每套测试在 `/tmp` 重建并销毁缓存导致重复编译数百次 C11 单元。
// 任何 C 源 / runtime/c99 / 编译参数 1 字节变化都会换哈希重编，保证 100% 声音。
// ============================================================================

import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const COMPILER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export function defaultC99TestCacheDir(): string {
  const override = process.env["JENNY_C99_CACHE_DIR"];
  if (override !== undefined && override.trim() !== "") {
    const dir = resolve(override);
    mkdirSync(dir, { recursive: true });
    return dir;
  }
  const resolvedTmp = resolve(tmpdir());
  const inTmpTree = COMPILER_DIR.startsWith(resolvedTmp + sep) || COMPILER_DIR.startsWith("/tmp/");
  const dir = inTmpTree
    ? join(tmpdir(), "jenny_c99_shared_cache")
    : join(COMPILER_DIR, ".jenny-cache", "c99_shared");
  mkdirSync(dir, { recursive: true });
  return dir;
}
