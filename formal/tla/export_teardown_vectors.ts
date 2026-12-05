// ============================================================================
// export_teardown_vectors —— GcTeardownK7.tla 域结束故障恢复与策略分流确定性导出器
//
// 依据：
//   - docs/handoff/T-20261201-formal-b3-gc-teardown-k7.md（含第 0 步核对补充）
//   - docs/log/tasks/T-20261201-formal-b3-gc-teardown-k7.md §0.7–§0.9
//   - docs/design/tools/formal_pipeline_integration_design.md §3.2
//   - formal/README.md §4.3–§4.4（TLC 双后端探测与 vectorExports 契约）
//
// 纯 Node 叶子脚本：仅导入 node:*，零第三方依赖，兼容 strict + erasableSyntaxOnly。
// 输出规范 JSON 至 stdout，严禁包含时间戳、耗时或本机路径，保证逐字节可复现。
// ============================================================================

import { spawn } from "node:child_process";
import { accessSync, constants, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

type TlcBackend =
  | { kind: "native"; bin: string }
  | { kind: "jvm"; java: string; jar: string };

interface VectorMeta {
  id: string;
  a13r: string[];
  policy: "cyclic" | "rc_only_debug" | "rc_only_release";
  initTopo: "standard" | "deferred_guard" | "retained_cross_live";
  initTopoKind: "legal_normal_end" | "defensive_fault_injected_init";
  witnessPredicate: string;
  specClause: string;
  description: string;
}

interface HandleSlotState {
  state: string;
  borrow: number;
  genBumps: number;
  destroys: number;
  edgeToGc: number;
}

interface GcObjState {
  alive: boolean;
  dead: boolean;
  marked: boolean;
  weakAlive: boolean;
  rc: number;
  e1: number;
  e2: number;
  e1Rel: number;
  e2Rel: number;
  teardowns: number;
}

interface ParsedState {
  num: number;
  phase: string;
  subStep: string;
  handleTableState: string;
  arenaTableMeta: string;
  domainSealed: boolean;
  inFinalizer: boolean;
  faultCount: number;
  fatalCode: string;
  claimedFullCleanup: boolean;
  diags: string[];
  hSlot: Record<number, HandleSlotState>;
  gcObj: Record<number, GcObjState>;
  whiteSet: number[];
  pendingFree: number[];
  freedObjs: number[];
  handleOpLog: string;
  lastStep: Record<string, string | number | boolean>;
}

interface ExportStep {
  step: number;
  action: string;
  args: Record<string, string | number | boolean>;
  expectOutcome: "OK" | "RECOVERABLE_FAULT" | "FAULT_DURING_TEARDOWN" | "HANDLE_ERROR_INVALID";
  expectObserve: {
    phase: string;
    handleTableState: string;
    domainSealed: boolean;
    inFinalizer: boolean;
    faultCount: number;
    fatalCode: string;
    diagnostics: string[];
    handleStates: Record<string, string>;
    gcAlive: number[];
    gcCommitted: number[];
    gcMarked: number[];
    gcLiveRc: Record<string, number>;
    liveEdgeReleaseCounts: Record<string, number>;
    handleOpResult: string;
    sweepCleanDeadObjs?: number[];
  };
}

interface ExportVector {
  id: string;
  a13r: string[];
  policy: VectorMeta["policy"];
  initTopo: VectorMeta["initTopo"];
  initTopoKind: VectorMeta["initTopoKind"];
  witnessPredicate: string;
  specClause: string;
  description: string;
  steps: ExportStep[];
  finalExpect: {
    terminalPhase: "Done" | "Fatal";
    fatalCode: string;
    claimedFullCleanup: boolean;
    diagnostics: string[];
    handleTableMeta: string;
    arenaTableMeta: string;
    handleDestroyCounts: Record<string, number>;
    handleGenBumps: Record<string, number>;
    gcTeardownCounts: Record<string, number>;
    gcCommitted: number[];
    gcDead: number[] | null;
    gcMarked: number[];
    gcLiveRc: Record<string, number>;
    liveEdgeReleaseCounts: Record<string, number>;
    inFinalizer: boolean;
  };
}

const ALLOWED_PUBLIC_ACTIONS = new Set<string>([
  "EnterS2_1",
  "S2_1_StartItem",
  "S2_1_DropField",
  "S2_1_CommitItem",
  "S2_1_HookTempGuardGet",
  "S2_1_GuardRelease",
  "S2_1_CascadeDropHandle",
  "S2_1_FinishToDrained",
  "S2_2_MarkAndFreeze",
  "Sweep_InvalidateWeak",
  "Sweep_DetachEdge",
  "Sweep_TeardownField",
  "Sweep_ResetFlags",
  "S2_3_SealAndDropTls",
  "S3_UnregisterRoots",
  "S4_SealDomain",
  "S5_Dispatch",
  "S6_DrainPendingFree",
  "S7_ReleaseMetadata",
  "ProbeHandleOp",
]);

const VECTOR_CATALOG: readonly VectorMeta[] = [
  { id: "K7-V01", a13r: ["BASELINE", "A13-R11"], policy: "cyclic", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V01_BaselineNoRetained", specClause: "next/03 §12 #2–#7; A13-R11", description: "cyclic 合法无故障全流程基线 + 无防御保留表：2.1→2.2→2.3→3→4→5→6→7 释放表头与 arena 表抵达 Done" },
  { id: "K7-V02", a13r: ["A13-R2"], policy: "cyclic", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V02_S21FieldFaultResume", specClause: "next/03 §12 #2.1; A13-R2", description: "第 2.1 步句柄表 h1 字段 1 钩子首次故障→续点完成 h1 字段 2 并继续 h2/h3→Drained→Done" },
  { id: "K7-V03", a13r: ["A13-R3"], policy: "cyclic", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V03_S22SweepFaultResume", specClause: "next/03 §12 #2.2, §6.4; A13-R3", description: "第 2.2 步封闭前追踪 g1 原生 teardown 首次故障→续点完成 g1 与 g2，复位 MARKED/in_finalizer 后抵达 Done" },
  { id: "K7-V04", a13r: ["A13-R5"], policy: "cyclic", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V04_S5SweepFaultResume", specClause: "next/03 §12 #5, §6.4; A13-R5", description: "第 5 步最终清扫 g3 原生 teardown 字段 1 首次故障→续点完成 g3 字段 2 与 g4，全 W 提交并抵达 Done" },
  { id: "K7-V05", a13r: ["A13-R6"], policy: "cyclic", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V05_CrossPhaseSecondFaultFatal", specClause: "next/03 §12; next/02 §11.3 #4; A13-R6", description: "跨阶段二次故障升格：2.1 步 h1 首次故障续做→2.2 步 g1 再次故障→升格致命 FAULT_DURING_TEARDOWN 且不宣称全量清理" },
  { id: "K7-V06", a13r: ["A13-R6"], policy: "cyclic", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V06_SamePhaseSecondFaultFatal", specClause: "next/03 §12; next/02 §11.3 #4; A13-R6", description: "同阶段连续二次故障升格：第 5 步 g3 字段 1 首次故障→字段 2 再次故障→升格 FAULT_DURING_TEARDOWN 且不宣称全量清理" },
  { id: "K7-V07", a13r: ["A13-R7"], policy: "cyclic", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V07_S21CascadePendingAndFault", specClause: "next/05 §2.2.1 #2/#4; A13-R7", description: "第 2.1 步钩子内级联析构未处理 h3（立即析构移出工作集），再于 h2 析构中注入首次故障：零二次 gen++、零二次析构" },
  { id: "K7-V08", a13r: ["A13-R7"], policy: "cyclic", initTopo: "deferred_guard", initTopoKind: "defensive_fault_injected_init", witnessPredicate: "Witness_K7_V08_DeferredGuardReleaseNoDestroy", specClause: "next/05 §2.2.1 #2/#3; A13-R7", description: "防御注入初态：Deferred 项 h2 经 Destroying 期 GuardRelease 只减计数不析构，由工作集析构且不重复 gen++，h3 故障续做至 Done" },
  { id: "K7-V09", a13r: ["A13-R7"], policy: "cyclic", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V09_CascadeDoneAndDrainedProbe", specClause: "next/05 §2.2.1 #4–#6; A13-R7", description: "对已释放 h1 级联主柄析构静默忽略；S2_1 与 Drained 态句柄查询均安全得 HandleError.Invalid，表头保留至第 7 步干净释放" },
  { id: "K7-V10", a13r: ["A13-R9", "A13-R10"], policy: "cyclic", initTopo: "retained_cross_live", initTopoKind: "defensive_fault_injected_init", witnessPredicate: "Witness_K7_V10_DetachLiveEdgeAndSweepClean", specClause: "next/03 §6.4 #4/#6/#7, §12 #5; A13-R9/R10", description: "第 5 步跨活边拆边与清扫复位：h2 保留作复合根（存活闭包 {1,2}），g3→g1 精确 rc-- 一次（3→2），离开清扫时 MARKED==0、in_finalizer==false、W={3,4} 全 DEAD" },
  { id: "K7-V11", a13r: ["A13-R9", "A13-R5"], policy: "cyclic", initTopo: "retained_cross_live", initTopoKind: "defensive_fault_injected_init", witnessPredicate: "Witness_K7_V11_DetachFaultResumeNoDoubleRelease", specClause: "next/03 §6.4 逐对象提交; K7 §5.1; A13-R5/R9", description: "第 5 步拆边中途（g3→g1）注入首次测试故障后续做：已清存活出边绝不重复 release（g1 rc=2, releaseCount=1）" },
  { id: "K7-V12", a13r: ["A13-R11"], policy: "cyclic", initTopo: "retained_cross_live", initTopoKind: "defensive_fault_injected_init", witnessPredicate: "Witness_K7_V12_RetainedWithArenaAndProbe", specClause: "next/03 §12 #3/#6/#7; A13-R11", description: "第 6/7 步有防御保留表且可达 arena（含 Drained 探针验证表头有效）：2.1 记 HANDLE_DESTROY_WITH_LIVE_GUARD，第 7 步同时保留句柄表头与 arena 表" },
  { id: "K7-V13", a13r: ["A13-R11"], policy: "cyclic", initTopo: "deferred_guard", initTopoKind: "defensive_fault_injected_init", witnessPredicate: "Witness_K7_V13_RetainedWithoutArenaMetadata", specClause: "next/03 §12 #7; A13-R11", description: "第 6/7 步有防御保留表但不可达 arena：保留句柄表头（MetadataRetained），释放 arena 表（Released）" },
  { id: "K7-V14", a13r: ["A13-R7"], policy: "cyclic", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V14_LegalHookTempGuardRelease", specClause: "next/05 §2.2.1 #2/#3/#5; A13-R7", description: "合法正常域结束：h1 钩子内对未处理 h3 取临时 guard 并于 Destroying 期归还（只减计数不析构），随后工作集正常析构 h3" },
  { id: "K7-V15", a13r: ["RC_ONLY_DEBUG"], policy: "rc_only_debug", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V15_RcOnlyDebugLeakAndDetach", specClause: "next/03 §12 #2.2/#5, §13.4", description: "rc_only Debug：跳过第 2.2 步，第 5 步检出残余环报 GC_CYCLE_LEAK_DETECTED（至少 1 次且早于拆边）后拆边清理抵达 Done" },
  { id: "K7-V16", a13r: ["RC_ONLY_RELEASE"], policy: "rc_only_release", initTopo: "standard", initTopoKind: "legal_normal_end", witnessPredicate: "Witness_K7_V16_RcOnlyReleaseNoOp", specClause: "next/03 §12 #2.2/#5, §13.5", description: "rc_only Release：跳过第 2.2 步，第 5 步空操作（零环诊断、零拆边、零 gc teardown），A10 受控例外留存残余环" },
];

// ---------------------------------------------------------------------------
// TLC 双后端探测（与 tools/formal_check.ts:200-265 完全一致，失败关闭）
// ---------------------------------------------------------------------------

function isFile(p: string): boolean {
  try { return statSync(p).isFile(); } catch { return false; }
}

function isExecutable(p: string): boolean {
  if (!isFile(p)) return false;
  if (process.platform === "win32") return true;
  try { accessSync(p, constants.X_OK); return true; } catch { return false; }
}

function findOnPath(name: string): string | null {
  const dirs = (process.env["PATH"] ?? "").split(process.platform === "win32" ? ";" : ":").filter((d) => d !== "");
  const names = process.platform === "win32" ? [name + ".exe", name + ".cmd", name] : [name];
  for (const d of dirs) {
    for (const n of names) {
      const c = join(d, n);
      if (isExecutable(c)) return c;
    }
  }
  return null;
}

function detectTlcBackend(repoRoot: string): TlcBackend {
  const envBin = process.env["TLC_BIN"];
  if (envBin !== undefined && envBin !== "") {
    if (isExecutable(envBin)) return { kind: "native", bin: envBin };
    throw new Error("TLC_BIN=" + envBin + " 不存在或不可执行（显式配置无效时不回退）");
  }
  const cacheBin = join(repoRoot, "formal", ".tools-cache", process.platform === "win32" ? "tlc.exe" : "tlc");
  if (isExecutable(cacheBin)) return { kind: "native", bin: cacheBin };
  const pathBin = findOnPath("tlc");
  if (pathBin !== null) return { kind: "native", bin: pathBin };

  const home = process.env["HOME"] ?? (process.platform === "win32" ? process.env["USERPROFILE"] : undefined);
  const javaNames = process.platform === "win32" ? ["java.exe", "java.cmd", "java"] : ["java"];
  let java = findOnPath("java");
  const jh = process.env["JAVA_HOME"];
  if (java === null && jh !== undefined && jh !== "") {
    for (const n of javaNames) {
      const c = join(jh, "bin", n);
      if (isExecutable(c)) { java = c; break; }
    }
  }
  if (java === null && home !== undefined && home !== "") {
    const jreDirs = process.platform === "darwin"
      ? [join(home, ".local", "share", "tla", "jre", "bin"), join(home, ".local", "share", "tla", "jre", "Contents", "Home", "bin")]
      : [join(home, ".local", "share", "tla", "jre", "bin")];
    for (const d of jreDirs) {
      for (const n of javaNames) {
        const c = join(d, n);
        if (isExecutable(c)) { java = c; break; }
      }
      if (java !== null) break;
    }
  }
  let jar: string | null = null;
  const envJar = process.env["TLA2TOOLS_JAR"];
  if (envJar !== undefined && envJar !== "") {
    if (!isFile(envJar)) throw new Error("TLA2TOOLS_JAR=" + envJar + " 指向的文件不存在（显式配置无效时不回退）");
    jar = envJar;
  } else {
    const cacheJar = join(repoRoot, "formal", ".tools-cache", "tla2tools.jar");
    if (isFile(cacheJar)) jar = cacheJar;
    else if (home !== undefined && home !== "") {
      const userJar = join(home, ".local", "share", "tla", "tla2tools.jar");
      if (isFile(userJar)) jar = userJar;
    }
  }
  if (java !== null && jar !== null) return { kind: "jvm", java, jar };
  throw new Error("未找到可用 TLC 后端（需配置 TLC_BIN / formal/.tools-cache/tlc / PATH tlc，或 java + TLA2TOOLS_JAR / formal/.tools-cache/tla2tools.jar / ~/.local/share/tla/tla2tools.jar）");
}

function runTlc(backend: TlcBackend, cwd: string, metadir: string, cfgName: string, specName: string): Promise<{ code: number | null; out: string }> {
  const xmx = (process.env["JENNY_TLC_XMX"] ?? "").trim() || "1g";
  const tlcArgs = ["-workers", "1", "-noGenerateSpecTE", "-metadir", metadir, "-config", cfgName, specName];
  const cmd = backend.kind === "native" ? backend.bin : backend.java;
  const args = backend.kind === "native" ? tlcArgs : ["-Xmx" + xmx, "-XX:+UseParallelGC", "-cp", backend.jar, "tlc2.TLC", ...tlcArgs];
  return new Promise((res, rej) => {
    const chunks: Buffer[] = [];
    const child = spawn(cmd, args, { cwd, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout?.on("data", (b: Buffer) => chunks.push(b));
    child.stderr?.on("data", (b: Buffer) => chunks.push(b));
    child.on("error", (e) => rej(e));
    child.on("close", (code) => res({ code, out: Buffer.concat(chunks).toString("utf8") }));
  });
}

// ---------------------------------------------------------------------------
// 极简 TLA+ 值解析器（覆盖整数/字符串/布尔/元组/集合/记录）
// ---------------------------------------------------------------------------

type TlaVal = number | string | boolean | TlaVal[] | { [key: string]: TlaVal };

class TlaParser {
  private readonly s: string;
  private i = 0;

  constructor(s: string) {
    this.s = s;
  }

  private skipWs(): void {
    while (this.i < this.s.length && /\s/.test(this.s[this.i]!)) this.i++;
  }

  parseValue(): TlaVal {
    this.skipWs();
    if (this.i >= this.s.length) throw new Error("TLA 值提前结束");
    if (this.s.startsWith("<<", this.i)) return this.parseSeq("<<", ">>");
    if (this.s[this.i] === "{") return this.parseSeq("{", "}");
    if (this.s[this.i] === "[") return this.parseRecord();
    if (this.s[this.i] === '"') return this.parseString();
    if (this.s.startsWith("TRUE", this.i) && !/[A-Za-z0-9_]/.test(this.s[this.i + 4] ?? "")) {
      this.i += 4;
      return true;
    }
    if (this.s.startsWith("FALSE", this.i) && !/[A-Za-z0-9_]/.test(this.s[this.i + 5] ?? "")) {
      this.i += 5;
      return false;
    }
    const num = /^-?\d+/.exec(this.s.slice(this.i));
    if (num !== null) {
      this.i += num[0].length;
      return Number(num[0]);
    }
    throw new Error("无法解析 TLA 值：" + this.s.slice(this.i, this.i + 40));
  }

  private parseString(): string {
    this.i++;
    let out = "";
    while (this.i < this.s.length) {
      const ch = this.s[this.i]!;
      if (ch === "\\") {
        this.i++;
        if (this.i >= this.s.length) throw new Error("TLA 字符串转义未闭合");
        out += this.s[this.i]!;
        this.i++;
        continue;
      }
      if (ch === '"') {
        this.i++;
        return out;
      }
      out += ch;
      this.i++;
    }
    throw new Error("TLA 字符串未闭合");
  }

  private parseSeq(open: string, close: string): TlaVal[] {
    this.i += open.length;
    const items: TlaVal[] = [];
    this.skipWs();
    if (this.s.startsWith(close, this.i)) {
      this.i += close.length;
      return items;
    }
    while (true) {
      items.push(this.parseValue());
      this.skipWs();
      if (this.s.startsWith(close, this.i)) {
        this.i += close.length;
        return items;
      }
      if (this.s[this.i] !== ",") throw new Error("TLA 序列/集合缺少逗号或结束符：" + this.s.slice(this.i, this.i + 30));
      this.i++;
    }
  }

  private parseRecord(): Record<string, TlaVal> {
    this.i++;
    const obj: Record<string, TlaVal> = {};
    this.skipWs();
    if (this.s[this.i] === "]") {
      this.i++;
      return obj;
    }
    while (true) {
      this.skipWs();
      const keyM = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.s.slice(this.i));
      if (keyM === null) throw new Error("TLA 记录缺少字段名：" + this.s.slice(this.i, this.i + 30));
      this.i += keyM[0].length;
      this.skipWs();
      if (!this.s.startsWith("|->", this.i)) throw new Error("TLA 记录缺少 |->：" + this.s.slice(this.i, this.i + 30));
      this.i += 3;
      obj[keyM[0]] = this.parseValue();
      this.skipWs();
      if (this.s[this.i] === "]") {
        this.i++;
        return obj;
      }
      if (this.s[this.i] !== ",") throw new Error("TLA 记录缺少逗号或 ]：" + this.s.slice(this.i, this.i + 30));
      this.i++;
    }
  }

  assertEnd(): void {
    this.skipWs();
    if (this.i !== this.s.length) throw new Error("TLA 值末尾存在多余文本：" + this.s.slice(this.i, this.i + 30));
  }
}

function parseTlaVal(raw: string): TlaVal {
  const p = new TlaParser(raw.trim());
  const v = p.parseValue();
  p.assertEnd();
  return v;
}

function asSeqMap<T>(v: TlaVal, convert: (x: TlaVal) => T, label: string): Record<number, T> {
  if (!Array.isArray(v)) throw new Error(label + " 应为 TLC 元组，实际 " + JSON.stringify(v));
  const out: Record<number, T> = {};
  for (let i = 0; i < v.length; i++) out[i + 1] = convert(v[i]!);
  return out;
}

function asNumArray(v: TlaVal, label: string): number[] {
  if (!Array.isArray(v)) throw new Error(label + " 应为集合/序列");
  return v.map((x) => {
    if (typeof x !== "number") throw new Error(label + " 元素应为数字");
    return x;
  }).sort((a, b) => a - b);
}

function asStrArray(v: TlaVal, label: string): string[] {
  if (!Array.isArray(v)) throw new Error(label + " 应为序列");
  return v.map((x) => {
    if (typeof x !== "string") throw new Error(label + " 元素应为字符串");
    return x;
  });
}

function parseCounterexampleStates(tlcOut: string, traceId: string): ParsedState[] {
  if (!tlcOut.includes("Invariant NotReachedTarget is violated")) {
    throw new Error(traceId + "：TLC 未触发诱捕不变式 NotReachedTarget（输出尾部：" + tlcOut.trim().split("\n").slice(-8).join(" | ") + "）");
  }
  const blocks: { num: number; body: string }[] = [];
  const stateRe = /^State (\d+): <[^>]+>\r?\n([\s\S]*?)(?=^State \d+: <|^Finished |^\d+ states generated)/gm;
  for (const m of tlcOut.matchAll(stateRe)) {
    blocks.push({ num: Number(m[1]), body: m[2]! });
  }
  if (blocks.length < 2) {
    throw new Error(traceId + "：反例状态数不足（仅解析到 " + blocks.length + " 个状态）");
  }
  const states: ParsedState[] = [];
  for (const b of blocks) {
    const vars = new Map<string, string>();
    let curVar: string | null = null;
    for (const rawLine of b.body.split(/\r?\n/)) {
      const m = /^\/\\\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(rawLine);
      if (m !== null) {
        curVar = m[1]!;
        vars.set(curVar, m[2]!);
      } else if (curVar !== null && rawLine.trim() !== "") {
        vars.set(curVar, (vars.get(curVar) ?? "") + " " + rawLine.trim());
      }
    }
    const get = (name: string): TlaVal => {
      const raw = vars.get(name);
      if (raw === undefined) throw new Error(traceId + " State " + b.num + " 缺少变量 " + name);
      return parseTlaVal(raw);
    };
    const hSlot = asSeqMap(get("hSlot"), (x) => {
      if (typeof x !== "object" || x === null || Array.isArray(x)) throw new Error("hSlot 元素应为记录");
      return {
        state: String(x["state"]),
        borrow: Number(x["borrow"]),
        genBumps: Number(x["genBumps"]),
        destroys: Number(x["destroys"]),
        edgeToGc: Number(x["edgeToGc"]),
      };
    }, "hSlot");
    const gcObj = asSeqMap(get("gcObj"), (x) => {
      if (typeof x !== "object" || x === null || Array.isArray(x)) throw new Error("gcObj 元素应为记录");
      return {
        alive: Boolean(x["alive"]),
        dead: Boolean(x["dead"]),
        marked: Boolean(x["marked"]),
        weakAlive: Boolean(x["weakAlive"]),
        rc: Number(x["rc"]),
        e1: Number(x["e1"]),
        e2: Number(x["e2"]),
        e1Rel: Number(x["e1Rel"]),
        e2Rel: Number(x["e2Rel"]),
        teardowns: Number(x["teardowns"]),
      };
    }, "gcObj");
    const rawStep = get("lastStep");
    if (typeof rawStep !== "object" || rawStep === null || Array.isArray(rawStep)) throw new Error("lastStep 应为记录");
    const lastStep: Record<string, string | number | boolean> = {};
    for (const k of Object.keys(rawStep).sort()) {
      const val = rawStep[k]!;
      if (typeof val !== "string" && typeof val !== "number" && typeof val !== "boolean") {
        throw new Error("lastStep." + k + " 类型非法");
      }
      lastStep[k] = val;
    }
    states.push({
      num: b.num,
      phase: String(get("phase")),
      subStep: String(get("subStep")),
      handleTableState: String(get("handleTableState")),
      arenaTableMeta: String(get("arenaTableMeta")),
      domainSealed: Boolean(get("domainSealed")),
      inFinalizer: Boolean(get("inFinalizer")),
      faultCount: Number(get("faultCount")),
      fatalCode: String(get("fatalCode")),
      claimedFullCleanup: Boolean(get("claimedFullCleanup")),
      diags: asStrArray(get("diags"), "diags"),
      hSlot,
      gcObj,
      whiteSet: asNumArray(get("whiteSet"), "whiteSet"),
      pendingFree: asNumArray(get("pendingFree"), "pendingFree"),
      freedObjs: asNumArray(get("freedObjs"), "freedObjs"),
      handleOpLog: String(get("handleOpLog")),
      lastStep,
    });
  }
  return states;
}

function computeLiveRc(st: ParsedState): Record<string, number> {
  const wSet = new Set<number>(st.whiteSet);
  const out: Record<string, number> = {};
  for (const id of Object.keys(st.gcObj).map(Number).sort((a, b) => a - b)) {
    const o = st.gcObj[id]!;
    if (o.alive && !wSet.has(id)) out[String(id)] = o.rc;
  }
  return out;
}

function computeLiveEdgeReleaseCounts(st: ParsedState): Record<string, number> {
  // 小世界固定跨活边拓扑：仅 g3.e2 指向存活目标 g1（其余边均在环内）
  const c1 = st.gcObj[3]!.e2Rel;
  return c1 > 0 ? { "1": c1 } : {};
}

function computeCommitted(st: ParsedState): number[] {
  const s = new Set<number>([...st.pendingFree, ...st.freedObjs]);
  return [...s].sort((a, b) => a - b);
}

function computeOutcome(op: string, prev: ParsedState, cur: ParsedState): ExportStep["expectOutcome"] {
  if (cur.fatalCode === "FAULT_DURING_TEARDOWN" && prev.fatalCode !== "FAULT_DURING_TEARDOWN") {
    return "FAULT_DURING_TEARDOWN";
  }
  if (cur.faultCount > prev.faultCount) {
    return "RECOVERABLE_FAULT";
  }
  if (op === "ProbeHandleOp" && cur.handleOpLog === "Invalid") {
    return "HANDLE_ERROR_INVALID";
  }
  return "OK";
}

function buildExportVector(meta: VectorMeta, states: ParsedState[]): ExportVector {
  const steps: ExportStep[] = [];
  for (let i = 1; i < states.length; i++) {
    const prev = states[i - 1]!;
    const cur = states[i]!;
    const op = String(cur.lastStep["op"] ?? "");
    if (op === "TerminatedStutter") {
      throw new Error(meta.id + "：轨迹不得包含模型终态空转动作 TerminatedStutter");
    }
    if (!ALLOWED_PUBLIC_ACTIONS.has(op)) {
      throw new Error(meta.id + "：遇到未识别动作名 " + JSON.stringify(op));
    }
    const args: Record<string, string | number | boolean> = {};
    for (const k of Object.keys(cur.lastStep).sort()) {
      if (k === "op") continue;
      args[k] = cur.lastStep[k]!;
    }
    const handleStates: Record<string, string> = {};
    for (const hid of Object.keys(cur.hSlot).map(Number).sort((a, b) => a - b)) {
      handleStates[String(hid)] = cur.hSlot[hid]!.state;
    }
    const objIds = Object.keys(cur.gcObj).map(Number).sort((a, b) => a - b);
    const gcAlive = objIds.filter((o) => cur.gcObj[o]!.alive);
    const gcMarked = objIds.filter((o) => cur.gcObj[o]!.marked);
    const gcCommitted = computeCommitted(cur);
    const obs: ExportStep["expectObserve"] = {
      phase: cur.phase,
      handleTableState: cur.handleTableState,
      domainSealed: cur.domainSealed,
      inFinalizer: cur.inFinalizer,
      faultCount: cur.faultCount,
      fatalCode: cur.fatalCode,
      diagnostics: [...cur.diags],
      handleStates,
      gcAlive,
      gcCommitted,
      gcMarked,
      gcLiveRc: computeLiveRc(cur),
      liveEdgeReleaseCounts: computeLiveEdgeReleaseCounts(cur),
      handleOpResult: op === "ProbeHandleOp" ? cur.handleOpLog : "NONE",
    };
    // 仅在非 Fatal 离开清扫的检查点（A13-R10）导出 gcDead，保证 next/03 §6.4 与 runtime/04 §3.2 两种读法严格一致
    if (op === "Sweep_ResetFlags" && cur.phase !== "Fatal") {
      obs.sweepCleanDeadObjs = objIds.filter((o) => cur.gcObj[o]!.dead);
    }
    steps.push({
      step: steps.length + 1,
      action: op,
      args,
      expectOutcome: computeOutcome(op, prev, cur),
      expectObserve: obs,
    });
  }
  if (steps.length === 0) throw new Error(meta.id + "：导出轨迹步骤数为 0");
  const last = states[states.length - 1]!;
  if (last.phase !== "Done" && last.phase !== "Fatal") {
    throw new Error(meta.id + "：轨迹未收敛到 Done 或 Fatal（实际 " + last.phase + "）");
  }
  const objIds = Object.keys(last.gcObj).map(Number).sort((a, b) => a - b);
  const handleDestroyCounts: Record<string, number> = {};
  const handleGenBumps: Record<string, number> = {};
  for (const hid of Object.keys(last.hSlot).map(Number).sort((a, b) => a - b)) {
    handleDestroyCounts[String(hid)] = last.hSlot[hid]!.destroys;
    handleGenBumps[String(hid)] = last.hSlot[hid]!.genBumps;
  }
  const gcTeardownCounts: Record<string, number> = {};
  for (const oid of objIds) gcTeardownCounts[String(oid)] = last.gcObj[oid]!.teardowns;

  return {
    id: meta.id,
    a13r: [...meta.a13r],
    policy: meta.policy,
    initTopo: meta.initTopo,
    initTopoKind: meta.initTopoKind,
    witnessPredicate: meta.witnessPredicate,
    specClause: meta.specClause,
    description: meta.description,
    steps,
    finalExpect: {
      terminalPhase: last.phase,
      fatalCode: last.fatalCode,
      claimedFullCleanup: last.claimedFullCleanup,
      diagnostics: [...last.diags],
      handleTableMeta: last.handleTableState,
      arenaTableMeta: last.arenaTableMeta,
      handleDestroyCounts,
      handleGenBumps,
      gcTeardownCounts,
      gcCommitted: computeCommitted(last),
      // Fatal 终态不断言未提交白对象的内部 DEAD 标志（消除 next/03 §6.4 与 runtime/04 §3.2 读法耦合）
      gcDead: last.phase === "Done" ? objIds.filter((o) => last.gcObj[o]!.dead) : null,
      gcMarked: objIds.filter((o) => last.gcObj[o]!.marked),
      gcLiveRc: computeLiveRc(last),
      liveEdgeReleaseCounts: computeLiveEdgeReleaseCounts(last),
      inFinalizer: last.inFinalizer,
    },
  };
}

function makeTraceCfg(traceId: string): string {
  return [
    "SPECIFICATION TraceSpec",
    "CONSTANTS",
    '    TargetTrace = "' + traceId + '"',
    "INVARIANT NotReachedTarget",
    "CHECK_DEADLOCK FALSE",
    "",
  ].join("\n");
}

async function main(): Promise<void> {
  const repoRoot = resolve(import.meta.dirname, "..", "..");
  const tlaDir = join(repoRoot, "formal", "tla");
  if (!existsSync(join(tlaDir, "GcTeardownK7.tla")) || !existsSync(join(tlaDir, "GcTeardownK7Trace.tla"))) {
    throw new Error("缺少 formal/tla/GcTeardownK7.tla 或 GcTeardownK7Trace.tla");
  }
  const backend = detectTlcBackend(repoRoot);
  const tmp = mkdtempSync(join(tmpdir(), "jenny_gc_teardown_k7_export_"));
  try {
    const workDir = join(tmp, "work");
    cpSync(tlaDir, workDir, {
      recursive: true,
      filter: (src) => !src.slice(tlaDir.length).split(/[\\/]/).some((s) => s.startsWith(".") || s === "states"),
    });

    const results = new Map<string, ExportVector>();
    const concurrency = 4;
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < VECTOR_CATALOG.length) {
        const idx = cursor++;
        const meta = VECTOR_CATALOG[idx]!;
        const cfgName = "Trace_" + meta.id + ".cfg";
        const metaDir = join(tmp, "meta_" + meta.id);
        mkdirSync(metaDir, { recursive: true });
        writeFileSync(join(workDir, cfgName), makeTraceCfg(meta.id), "utf8");
        const r = await runTlc(backend, workDir, metaDir, cfgName, "GcTeardownK7Trace.tla");
        const states = parseCounterexampleStates(r.out, meta.id);
        results.set(meta.id, buildExportVector(meta, states));
      }
    };

    const workers: Promise<void>[] = [];
    for (let k = 0; k < Math.min(concurrency, VECTOR_CATALOG.length); k++) workers.push(worker());
    await Promise.all(workers);

    const vectors: ExportVector[] = VECTOR_CATALOG.map((m) => {
      const v = results.get(m.id);
      if (v === undefined) throw new Error("缺失轨迹 " + m.id);
      return v;
    });

    // 失败关闭去重校验与 M5 8 条覆盖校验
    const seenSig = new Map<string, string>();
    const coveredA13 = new Set<string>();
    for (const v of vectors) {
      const sig = JSON.stringify([v.policy, v.initTopo, v.steps.map((s) => [s.action, s.args])]);
      const prevId = seenSig.get(sig);
      if (prevId !== undefined) throw new Error("轨迹 " + v.id + " 与 " + prevId + " 动作序列完全重复");
      seenSig.set(sig, v.id);
      for (const r of v.a13r) coveredA13.add(r);
    }
    for (const req of ["A13-R2", "A13-R3", "A13-R5", "A13-R6", "A13-R7", "A13-R9", "A13-R10", "A13-R11"]) {
      if (!coveredA13.has(req)) throw new Error("缺失必需的 M5 条目覆盖：" + req);
    }

    const payload = {
      schemaVersion: 1,
      model: "formal/tla/GcTeardownK7.tla",
      specRefs: [
        "docs/design/specs/reference/13_gc_and_managed_heap.md#10",
        "docs/design/specs/reference/13_gc_and_managed_heap.md#6.4",
        "docs/design/specs/reference/13_gc_and_managed_heap.md#11.4",
        "docs/design/specs/reference/12_handle_and_runtime_borrow.md#2.2.1",
        "docs/design/specs/candidate/01_concurrency_and_fiber.md#11.3",
        "docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md#3",
        "docs/design/specs/tests/35_k0_axiom_examples.md#a13-r",
      ],
      smallWorld: {
        policies: ["cyclic", "rc_only_debug", "rc_only_release"],
        topologies: ["standard", "deferred_guard", "retained_cross_live"],
        handles: [1, 2, 3],
        tlsIds: [1, 2],
        gcObjs: [1, 2, 3, 4],
        maxFaultBudget: 2,
      },
      diagnosticSemantics: {
        GC_CYCLE_LEAK_DETECTED: "at_least_once_before_detach (next/03 §13.4 未限定按域或按 SCC 计数，模型内部抽象为每类至多 1 次；jrt 回放断言至少出现 1 次且早于第 5 步拆边)",
        claimedFullCleanup: "true 当且仅当非 Fatal 抵达 Done、无防御保留表项且无残余未析构强环（Fatal、存在 Retained 项或 rc_only Release 留存 A10 环时均为 false）",
        gcAliveScope: "表示尚未逐对象提交（等于 gcObjs − gcCommitted，即尚未完成原生 teardown 并入 pending_free），不对应对象头 DEAD 位；清扫中途与 Fatal 终态勿将 gcAlive 读作 ¬DEAD",
        gcDeadScope: "仅在非 Fatal 离开清扫检查点（sweepCleanDeadObjs）与 Done 终态断言；清扫中途与 Fatal 终态改用 gcCommitted（逐对象提交口径）",
      },
      sentinelStepSemantics: {
        "Sweep_DetachEdge(obj=0, edgeIdx=0)": {
          meaning: "结束本轮拆边遍（所有白对象出边均已遍历，状态机切入 Teardown 遍）",
          jrtPrimitive: "domain.sweepFinishDetachPass()",
        },
        "Sweep_DetachEdge(obj>0, edgeIdx=0)": {
          meaning: "跳过非白集合对象（obj ∉ W，不执行任何拆边动作，游标推进至 obj + 1）",
          jrtPrimitive: "domain.sweepSkipNonWhiteDetach(obj)",
        },
        "Sweep_TeardownField(obj=0, field=0)": {
          meaning: "结束本轮原生 teardown 遍（所有白对象均已提交入 pending_free，状态机切入 Reset 标志复位）",
          jrtPrimitive: "domain.sweepFinishTeardownPass()",
        },
        "Sweep_TeardownField(obj>0, field=0)": {
          meaning: "跳过非白集合对象（obj ∉ W，不执行任何原生 teardown 动作，游标推进至 obj + 1）",
          jrtPrimitive: "domain.sweepSkipNonWhiteTeardown(obj)",
        },
      },
      vectors,
    };

    process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (err) {
  console.error("export_teardown_vectors 失败：" + (err instanceof Error ? err.message : String(err)));
  process.exit(1);
}
