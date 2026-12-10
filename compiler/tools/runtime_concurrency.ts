// ============================================================================
// runtime_concurrency —— 运行时环境自适应并发计算（CPU 配额 + 空闲内存 + 嵌套池感知）
//
// 目的：避免测试工具在低内存机器（如 2 核 4G 远程开发机）因硬编码或纯按核数并发触发 OOM，
//       同时在高配多核机（如 20 核 32G 开发机）充分释放空闲算力并防止父子并发池嵌套过载。
//
// 约束：零模块级可变状态（E37 安全）、零编译器源码依赖（仅用 node:fs / node:os）。
// ============================================================================

import { readFileSync } from "node:fs";
import { availableParallelism, freemem, totalmem } from "node:os";

const MIB = 1024 * 1024;
const GIB = 1024 * 1024 * 1024;

export interface RuntimeEnvSnapshot {
  readonly platform: NodeJS.Platform;
  /** 逻辑可用 CPU 数（已通过 os.availableParallelism() 识别 Linux cgroup CPU 配额） */
  readonly cpuCount: number;
  /** 宿主 / 容器有效总内存（字节） */
  readonly totalMemBytes: number;
  /** 当前真实可用空闲内存（字节；Linux 优先取 /proc/meminfo MemAvailable 与 cgroup 余量最小值） */
  readonly availableMemBytes: number;
  /** 空闲内存来源标识（用于日志可观测性） */
  readonly memSource: "proc_meminfo" | "cgroup_v2" | "cgroup_v1" | "os_freemem";
  /** 若由外层并发池（如 regress.ts）拉起，则为外层并发度（默认 1） */
  readonly parentJobs: number;
}

export interface AutoConcurrencyOptions {
  /** 单个重型 worker 预估峰值内存占用（MiB），用于按空闲内存推导安全并发上限 */
  readonly perWorkerMB: number;
  /** 单工具自动并发硬上限（防止高核机无上限膨胀；显式 --jobs 不受本项限制） */
  readonly maxCap?: number;
  /** 系统/同机其他进程保底预留内存（MiB）；缺省按 min(1024 MiB, max(256 MiB, 15% totalMem)) 动态计算 */
  readonly reserveMB?: number;
  /** 嵌套在父并发池（parentJobs > 1）内时允许的最大子并发上限（默认按 floor(cpuCount / parentJobs) 收敛） */
  readonly nestedCap?: number;
}

export interface AutoConcurrencyResult {
  readonly jobs: number;
  readonly cpuLimit: number;
  readonly memLimit: number;
  readonly reserveBytes: number;
  readonly usableMemBytes: number;
  readonly env: RuntimeEnvSnapshot;
  /** 最终限制因素（便于诊断日志一眼看出是被 CPU、空闲内存、嵌套父池还是上限约束） */
  readonly limitedBy: "cpu" | "memory" | "nested" | "cap";
}

function tryReadText(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** 解析 Linux /proc/meminfo 中的 MemAvailable（单位 kB → 字节）；缺失时返回 null */
export function parseLinuxMemAvailableBytes(meminfoText: string): number | null {
  const m = /^MemAvailable:\s*(\d+)\s*kB$/m.exec(meminfoText);
  if (m === null) return null;
  const kb = Number(m[1]);
  return Number.isFinite(kb) && kb >= 0 ? kb * 1024 : null;
}

/** 读取 Linux cgroup v2 / v1 内存限额与剩余可用空间（非受限容器返回 null） */
export function readCgroupMemoryHeadroomBytes(
  hostTotalBytes: number,
  readText: (path: string) => string | null = tryReadText,
): { readonly availableBytes: number | null; readonly limitBytes: number | null; readonly version: "cgroup_v2" | "cgroup_v1" | null } {
  const v2MaxRaw = readText("/sys/fs/cgroup/memory.max")?.trim() ?? null;
  const v2CurRaw = readText("/sys/fs/cgroup/memory.current")?.trim() ?? null;
  if (v2MaxRaw !== null && v2CurRaw !== null && v2MaxRaw !== "max") {
    const maxB = Number(v2MaxRaw);
    const curB = Number(v2CurRaw);
    if (Number.isFinite(maxB) && maxB > 0 && Number.isFinite(curB) && curB >= 0 && maxB < hostTotalBytes) {
      return { availableBytes: Math.max(0, maxB - curB), limitBytes: maxB, version: "cgroup_v2" };
    }
  }
  const v1MaxRaw = readText("/sys/fs/cgroup/memory/memory.limit_in_bytes")?.trim() ?? null;
  const v1CurRaw = readText("/sys/fs/cgroup/memory/memory.usage_in_bytes")?.trim() ?? null;
  if (v1MaxRaw !== null && v1CurRaw !== null) {
    const maxB = Number(v1MaxRaw);
    const curB = Number(v1CurRaw);
    if (Number.isFinite(maxB) && maxB > 0 && Number.isFinite(curB) && curB >= 0 && maxB < hostTotalBytes) {
      return { availableBytes: Math.max(0, maxB - curB), limitBytes: maxB, version: "cgroup_v1" };
    }
  }
  return { availableBytes: null, limitBytes: null, version: null };
}

function parseParentJobs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env["JENNY_PARENT_JOBS"];
  if (raw === undefined || raw.trim() === "") return 1;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/** 采集当前运行时 CPU / 有效空闲内存 / 父池并发快照（可注入字段供纯函数单测） */
export function probeRuntimeEnv(
  readText: (path: string) => string | null = tryReadText,
  procEnv: NodeJS.ProcessEnv = process.env,
): RuntimeEnvSnapshot {
  const platform = process.platform;
  const cpuCount = Math.max(1, availableParallelism());
  const hostTotal = Math.max(1, totalmem());
  const hostFree = Math.max(0, freemem());
  const parentJobs = parseParentJobs(procEnv);

  if (platform === "linux") {
    const meminfo = readText("/proc/meminfo");
    const procAvail = meminfo !== null ? parseLinuxMemAvailableBytes(meminfo) : null;
    let avail = procAvail ?? hostFree;
    let memSource: RuntimeEnvSnapshot["memSource"] = procAvail !== null ? "proc_meminfo" : "os_freemem";
    let total = hostTotal;

    const cg = readCgroupMemoryHeadroomBytes(hostTotal, readText);
    if (cg.limitBytes !== null) total = Math.min(total, cg.limitBytes);
    if (cg.availableBytes !== null && cg.availableBytes < avail && cg.version !== null) {
      avail = cg.availableBytes;
      memSource = cg.version;
    }
    return { platform, cpuCount, totalMemBytes: total, availableMemBytes: avail, memSource, parentJobs };
  }

  return {
    platform,
    cpuCount,
    totalMemBytes: hostTotal,
    availableMemBytes: hostFree,
    memSource: "os_freemem",
    parentJobs,
  };
}

/** 纯函数：基于环境快照与单 worker 内存预算计算自适应安全并发数 */
export function computeAutoConcurrency(
  env: RuntimeEnvSnapshot,
  opts: AutoConcurrencyOptions,
): AutoConcurrencyResult {
  const cpuCount = Math.max(1, Math.floor(env.cpuCount));
  const perWorkerBytes = Math.max(64, opts.perWorkerMB) * MIB;
  const defaultReserve = Math.min(1024 * MIB, Math.max(256 * MIB, Math.floor(env.totalMemBytes * 0.15)));
  const reserveBytes = opts.reserveMB !== undefined ? Math.max(0, opts.reserveMB) * MIB : defaultReserve;
  const usableMemBytes = Math.max(0, env.availableMemBytes - reserveBytes);
  const memLimit = Math.max(1, Math.floor(usableMemBytes / perWorkerBytes));

  const parentJobs = Math.max(1, Math.floor(env.parentJobs));
  const isNested = parentJobs > 1;
  const cpuShare = isNested ? Math.max(1, Math.floor(cpuCount / parentJobs)) : cpuCount;
  const nestedCap = opts.nestedCap !== undefined ? Math.max(1, opts.nestedCap) : cpuShare;
  const cpuLimit = isNested ? Math.min(cpuShare, nestedCap) : cpuCount;

  const maxCap = opts.maxCap !== undefined ? Math.max(1, opts.maxCap) : Number.MAX_SAFE_INTEGER;
  const rawJobs = Math.max(1, Math.min(cpuLimit, memLimit, maxCap));

  let limitedBy: AutoConcurrencyResult["limitedBy"] = "cpu";
  if (rawJobs === memLimit && memLimit < cpuLimit && memLimit <= maxCap) {
    limitedBy = "memory";
  } else if (isNested && rawJobs === cpuLimit && cpuLimit < cpuCount) {
    limitedBy = "nested";
  } else if (rawJobs === maxCap && maxCap < cpuLimit && maxCap < memLimit) {
    limitedBy = "cap";
  }

  return {
    jobs: rawJobs,
    cpuLimit,
    memLimit,
    reserveBytes,
    usableMemBytes,
    env,
    limitedBy,
  };
}

/** 一步完成运行时探测与自适应并发计算 */
export function detectAutoConcurrency(opts: AutoConcurrencyOptions): AutoConcurrencyResult {
  return computeAutoConcurrency(probeRuntimeEnv(), opts);
}

/** 格式化简洁的运行时环境说明（用于终端汇总输出） */
export function formatAutoConcurrencyNote(r: AutoConcurrencyResult): string {
  const freeGiB = (r.env.availableMemBytes / GIB).toFixed(1);
  const totalGiB = (r.env.totalMemBytes / GIB).toFixed(1);
  const tag =
    r.limitedBy === "memory"
      ? "内存受限"
      : r.limitedBy === "nested"
        ? `父池=${r.env.parentJobs}`
        : r.limitedBy === "cap"
          ? "上限封顶"
          : "核数";
  return `自动：${r.env.cpuCount} 核 / 空闲 ${freeGiB}/${totalGiB} GiB，按${tag}`;
}
