// ============================================================================
// export_traces —— GcRcGuard.tla 代表见证与故障回滚轨迹确定性导出器
//
// 依据：
//   - docs/handoff/T-20261127-formal-b1-gc-rc-guard.md（勘误 §2 + 第 0 步核对补充）
//   - docs/design/tools/formal_pipeline_integration_design.md §3.2
//   - formal/README.md §4.3–§4.4（TLC 双后端探测与 vectorExports 契约）
//
// 纯 Node 叶子脚本：仅导入 node:*，零第三方依赖，兼容 strict + erasableSyntaxOnly。
// 输出规范 JSON 至 stdout，严禁包含时间戳、耗时或临时目录路径，保证逐字节可复现。
// ============================================================================

import { spawn } from "node:child_process";
import { accessSync, constants, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

type TlcBackend =
  | { kind: "native"; bin: string }
  | { kind: "jvm"; java: string; jar: string };

interface TraceMeta {
  id: string;
  category:
    | "rc_lifecycle"
    | "rc_overflow"
    | "weak_c15"
    | "guard_ka"
    | "guard_kb"
    | "narrow_w"
    | "overwrite_inplace";
  targetSlice: "S2.4" | "S2.5";
  witnessPredicate: string;
  specClause: string;
  description: string;
}

interface WeakSlotState {
  idx: number;
  gen: number;
  ghostObj: number;
  ghostAlive: boolean;
}

interface WeakEntryState {
  obj: number;
  gen: number;
  retired: boolean;
}

interface GuardState {
  obj: number;
  mode: string;
  hasKa: boolean;
}

interface ParsedState {
  num: number;
  objState: Record<number, string>;
  slots: Record<number, number>;
  child: Record<number, number>;
  optVal: Record<number, number>;
  weakTable: Record<number, WeakEntryState>;
  weakSlots: Record<number, WeakSlotState>;
  guards: GuardState[];
  lastFault: string;
  lastStep: Record<string, string | number>;
}

interface ExportStep {
  step: number;
  action: string;
  args: Record<string, string | number>;
  expectOutcome: string;
  expectReturn: Record<string, string | number | boolean | null>;
  expectObserve: {
    aliveObjs: number[];
    deadObjs: number[];
    weakAlive: Record<string, boolean>;
    weakIsNull: Record<string, boolean>;
    activeGuardCount: number;
  };
}

interface ExportTrace {
  id: string;
  category: TraceMeta["category"];
  targetSlice: TraceMeta["targetSlice"];
  witnessPredicate: string;
  specClause: string;
  description: string;
  steps: ExportStep[];
}

const ALLOWED_PUBLIC_ACTIONS = new Set<string>([
  "Alloc",
  "Retain",
  "MoveOwn",
  "ReleaseSlot",
  "OverwriteChild",
  "OverwriteChildNull",
  "WriteInPlace",
  "WriteThroughMutGuard",
  "WeakCreate",
  "WeakUpgrade",
  "WeakIsAlive",
  "WeakEq",
  "EnterGuardFromSlot",
  "EnterGuardViaChild",
  "ExitGuard",
]);

const S25_ONLY_ACTIONS = new Set<string>([
  "EnterGuardFromSlot",
  "EnterGuardViaChild",
  "ExitGuard",
  "WriteThroughMutGuard",
]);

const FORBIDDEN_INTERNAL_ACTIONS = new Set<string>([
  "FallbackCollectCycles",
  "DrainPendingFree",
]);

const TRACE_CATALOG: readonly TraceMeta[] = [
  { id: "T01", category: "rc_lifecycle", targetSlice: "S2.4", witnessPredicate: "Witness_T01_AllocRelease", specClause: "next/03 §4.1–§4.2", description: "分配托管对象后释放唯一强槽立即归零销毁" },
  { id: "T02", category: "rc_lifecycle", targetSlice: "S2.4", witnessPredicate: "Witness_T02_RetainRelease", specClause: "next/03 §2.2 #1/#2", description: "复制强引用后释放首槽对象保持存活，释放末槽后立即销毁" },
  { id: "T03", category: "rc_lifecycle", targetSlice: "S2.4", witnessPredicate: "Witness_T03_MoveOwnZeroRc", specClause: "next/03 §1.2 / §4.1", description: "own 零计数移交清空源槽并保持对象存活，经新槽释放后销毁" },
  { id: "T04", category: "rc_lifecycle", targetSlice: "S2.4", witnessPredicate: "Witness_T04_CascadeDestroy", specClause: "next/03 §4.2", description: "强子边链在父对象归零时触发级联销毁（父子同步死亡）" },
  { id: "T05", category: "rc_overflow", targetSlice: "S2.5", witnessPredicate: "Witness_T05_RetainOverflow", specClause: "next/03 §2.2 #5 (M-V4-01)", description: "Retain 触顶 RC_MAX 原子回滚报 REFCOUNT_OVERFLOW，目标槽维持空（2 槽小世界借 KA 累加至 RC_MAX=4）" },
  { id: "T06", category: "rc_overflow", targetSlice: "S2.5", witnessPredicate: "Witness_T06_WeakUpgradeOverflow", specClause: "next/03 §2.2 #5 / §5.2", description: "WeakUpgrade 触顶 RC_MAX 原子回滚报 REFCOUNT_OVERFLOW，弱引用仍有效（2 槽小世界借 KA 累加至 RC_MAX=4）" },
  { id: "T07", category: "rc_overflow", targetSlice: "S2.5", witnessPredicate: "Witness_T07_OverwriteChildOverflow", specClause: "core/02 §3.1 #7", description: "OverwriteChild 右值 retain 触顶 RC_MAX 原子回滚报 REFCOUNT_OVERFLOW（2 槽小世界借 KA 累加至 RC_MAX=4）" },
  { id: "T08", category: "weak_c15", targetSlice: "S2.4", witnessPredicate: "Witness_T08_WeakReuseAndUpgrade", specClause: "next/03 §5.2–§5.3", description: "同对象多次派生弱引用满足 1:1 复用且 upgrade 正常返回强引用" },
  { id: "T09", category: "weak_c15", targetSlice: "S2.4", witnessPredicate: "Witness_T09_WeakInvalidateUpgradeNull", specClause: "next/03 §4.2 / §5.2", description: "对象归零销毁后弱项即时失效，upgrade 返回 null 并 C15 规范化" },
  { id: "T10", category: "weak_c15", targetSlice: "S2.4", witnessPredicate: "Witness_T10_WeakIsAliveC15", specClause: "next/03 §5.2", description: "WeakIsAlive 在存活期返回 true，销毁后返回 false 并 C15 规范化" },
  { id: "T11", category: "weak_c15", targetSlice: "S2.4", witnessPredicate: "Witness_T11_WeakEqDeadWithNull", specClause: "next/03 §5.1 (Q4-A2 / Q5)", description: "已失效弱引用与内建 null 经 C15 规范化判等返回 true 并写回 null" },
  { id: "T12", category: "weak_c15", targetSlice: "S2.4", witnessPredicate: "Witness_T12_WeakAbaAndRetire", specClause: "next/03 §5.3 (M-V4-02)", description: "代际推进阻止陈旧弱引用误升级到新对象（防 ABA），触顶 GenMax 永久退役" },
  { id: "T13", category: "guard_ka", targetSlice: "S2.5", witnessPredicate: "Witness_T13_LemmaWKaSurvivesOverwrite", specClause: "next/03 §8.6 #1 (引理 W)", description: "两跳共享路径在末个 gc 对象加 KA+KB，别名断中间边后凭 KA 保活至守卫退出再销毁" },
  { id: "T14", category: "guard_ka", targetSlice: "S2.5", witnessPredicate: "Witness_T14_EnterGuardKaOverflow", specClause: "next/03 §8.6 #1 / §2.2 #5", description: "EnterGuard 首步 KA 触顶 RC_MAX 原子回滚报 REFCOUNT_OVERFLOW 且不登记 KB" },
  { id: "T15", category: "overwrite_inplace", targetSlice: "S2.4", witnessPredicate: "Witness_T15_WriteInPlacePreservesIdentity", specClause: "core/02 §2.3.1 (Q2)", description: "无守卫时 *g = rhs 原位覆写保持托管对象身份与弱引用有效" },
  { id: "T16", category: "guard_kb", targetSlice: "S2.5", witnessPredicate: "Witness_T16_KbReadStackAndOverflow", specClause: "next/03 §8.6 #2", description: "KB 双读叠加共享成功，触顶 KB_READ_MAX 报 BORROW_COUNT_OVERFLOW 并回滚 KA" },
  { id: "T17", category: "guard_kb", targetSlice: "S2.5", witnessPredicate: "Witness_T17_KbConflictRollbackClean", specClause: "next/03 §8.6 #1/#2", description: "读守卫期间请求写守卫报 RUNTIME_BORROW_VIOLATION 并回滚 KA，退出后释放零幽灵计数" },
  { id: "T18", category: "guard_kb", targetSlice: "S2.5", witnessPredicate: "Witness_T18_OverwriteChildKbConflictRollback", specClause: "core/02 §3.1 #7 / next/03 §8.6 #2", description: "读守卫期间别名 OverwriteChild 报 RUNTIME_BORROW_VIOLATION 且右值临时 retain 同步回滚" },
  { id: "T19", category: "guard_kb", targetSlice: "S2.5", witnessPredicate: "Witness_T19_WriteGuardSelfWriteAndExclusion", specClause: "next/03 §8.6 #2", description: "持写守卫自身写入放行、别名读守卫报 RUNTIME_BORROW_VIOLATION，出栈后恢复可写" },
  { id: "T20", category: "narrow_w", targetSlice: "S2.5", witnessPredicate: "Witness_T20_NarrowGuardBlocksAliasAndKaSurvives", specClause: "next/03 §8.6 #1 (M-K3-06 / W2-3)", description: "经子边可空窄化持 KA+KB(Read)：别名写空报 RUNTIME_BORROW_VIOLATION，断中间边仍凭 KA 保活至退出" },
];

// ---------------------------------------------------------------------------
// TLC 双后端探测（与 tools/formal_check.ts:201-247 完全一致，失败关闭）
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
// 极简 TLA+ 值解析器（仅覆盖 TLC 轨迹打印的整数/字符串/布尔/元组/记录）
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
    if (this.s.startsWith("<<", this.i)) return this.parseSeq();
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
    this.i++; // skip opening "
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

  private parseSeq(): TlaVal[] {
    this.i += 2; // <<
    const items: TlaVal[] = [];
    this.skipWs();
    if (this.s.startsWith(">>", this.i)) {
      this.i += 2;
      return items;
    }
    while (true) {
      items.push(this.parseValue());
      this.skipWs();
      if (this.s.startsWith(">>", this.i)) {
        this.i += 2;
        return items;
      }
      if (this.s[this.i] !== ",") throw new Error("TLA 序列缺少逗号或 >>：" + this.s.slice(this.i, this.i + 30));
      this.i++;
    }
  }

  private parseRecord(): Record<string, TlaVal> {
    this.i++; // [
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
    const objState = asSeqMap(get("objState"), (x) => {
      if (typeof x !== "string") throw new Error("objState 元素应为字符串");
      return x;
    }, "objState");
    const slots = asSeqMap(get("slots"), (x) => {
      if (typeof x !== "number") throw new Error("slots 元素应为数字");
      return x;
    }, "slots");
    const child = asSeqMap(get("child"), (x) => {
      if (typeof x !== "number") throw new Error("child 元素应为数字");
      return x;
    }, "child");
    const optVal = asSeqMap(get("optVal"), (x) => {
      if (typeof x !== "number") throw new Error("optVal 元素应为数字");
      return x;
    }, "optVal");
    const weakTable = asSeqMap(get("weakTable"), (x) => {
      if (typeof x !== "object" || x === null || Array.isArray(x)) throw new Error("weakTable 元素应为记录");
      return {
        obj: Number(x["obj"]),
        gen: Number(x["gen"]),
        retired: Boolean(x["retired"]),
      };
    }, "weakTable");
    const weakSlots = asSeqMap(get("weakSlots"), (x) => {
      if (typeof x !== "object" || x === null || Array.isArray(x)) throw new Error("weakSlots 元素应为记录");
      return {
        idx: Number(x["idx"]),
        gen: Number(x["gen"]),
        ghostObj: Number(x["ghostObj"]),
        ghostAlive: Boolean(x["ghostAlive"]),
      };
    }, "weakSlots");
    const rawGuards = get("guards");
    if (!Array.isArray(rawGuards)) throw new Error("guards 应为序列");
    const guards: GuardState[] = rawGuards.map((g) => {
      if (typeof g !== "object" || g === null || Array.isArray(g)) throw new Error("guard 元素应为记录");
      return { obj: Number(g["obj"]), mode: String(g["mode"]), hasKa: Boolean(g["hasKa"]) };
    });
    const lastFault = get("lastFault");
    if (typeof lastFault !== "string") throw new Error("lastFault 应为字符串");
    const rawStep = get("lastStep");
    if (typeof rawStep !== "object" || rawStep === null || Array.isArray(rawStep)) throw new Error("lastStep 应为记录");
    const lastStep: Record<string, string | number> = {};
    for (const k of Object.keys(rawStep).sort()) {
      const val = rawStep[k]!;
      if (typeof val !== "string" && typeof val !== "number") throw new Error("lastStep." + k + " 应为字符串或数字");
      lastStep[k] = val;
    }
    states.push({ num: b.num, objState, slots, child, optVal, weakTable, weakSlots, guards, lastFault, lastStep });
  }
  return states;
}

function isWeakAliveInState(st: ParsedState, wSlot: number): boolean {
  const w = st.weakSlots[wSlot]!;
  if (w.idx === 0) return false;
  const entry = st.weakTable[w.idx];
  return entry !== undefined && entry.obj !== 0 && entry.gen === w.gen;
}

function computeReturn(action: string, args: Record<string, string | number>, prev: ParsedState, cur: ParsedState): Record<string, string | number | boolean | null> {
  if (cur.lastFault !== "NONE") return {};
  if (action === "Alloc") {
    const s = Number(args["slot"]);
    return { obj: cur.slots[s]! };
  }
  if (action === "WeakUpgrade") {
    const dst = Number(args["dstSlot"]);
    const obj = cur.slots[dst]!;
    return { obj: obj === 0 ? null : obj };
  }
  if (action === "WeakIsAlive") {
    const ws = Number(args["wSlot"]);
    return { alive: isWeakAliveInState(cur, ws) };
  }
  if (action === "WeakEq") {
    const w1 = cur.weakSlots[Number(args["wSlot1"])]!;
    const w2 = cur.weakSlots[Number(args["wSlot2"])]!;
    return { equal: w1.idx === w2.idx && w1.gen === w2.gen };
  }
  if (action === "EnterGuardFromSlot" || action === "EnterGuardViaChild") {
    return { guardDepth: cur.guards.length };
  }
  if (action === "ExitGuard") {
    return { guardDepth: cur.guards.length };
  }
  if (action === "WriteInPlace" || action === "WriteThroughMutGuard") {
    return { newVal: Number(args["newVal"]) };
  }
  // Retain, MoveOwn, ReleaseSlot, OverwriteChild, OverwriteChildNull, WeakCreate
  void prev;
  return {};
}

function buildExportTrace(meta: TraceMeta, states: ParsedState[]): ExportTrace {
  const steps: ExportStep[] = [];
  for (let i = 1; i < states.length; i++) {
    const prev = states[i - 1]!;
    const cur = states[i]!;
    const op = String(cur.lastStep["op"] ?? "");
    if (op === "ClearFault") {
      // 模型内部故障捕获复位步，协议状态严格 UNCHANGED，不作为公开原语步输出
      continue;
    }
    if (FORBIDDEN_INTERNAL_ACTIONS.has(op)) {
      throw new Error(meta.id + "：见证轨迹包含禁止导出的模型内部动作 " + op);
    }
    if (!ALLOWED_PUBLIC_ACTIONS.has(op)) {
      throw new Error(meta.id + "：遇到未识别动作名 " + JSON.stringify(op));
    }
    if (meta.targetSlice === "S2.4" && S25_ONLY_ACTIONS.has(op)) {
      throw new Error(meta.id + "（targetSlice=S2.4）不得包含 S2.5 守卫动作 " + op);
    }
    const args: Record<string, string | number> = {};
    for (const k of Object.keys(cur.lastStep).sort()) {
      if (k === "op") continue;
      args[k] = cur.lastStep[k]!;
    }
    const objKeys = Object.keys(cur.objState).map(Number).sort((a, b) => a - b);
    const aliveObjs = objKeys.filter((o) => cur.objState[o] === "Alive");
    const deadObjs = objKeys.filter((o) => cur.objState[o] === "Dead");
    const weakKeys = Object.keys(cur.weakSlots).map(Number).sort((a, b) => a - b);
    const weakAlive: Record<string, boolean> = {};
    const weakIsNull: Record<string, boolean> = {};
    for (const ws of weakKeys) {
      const alive = isWeakAliveInState(cur, ws);
      weakAlive[String(ws)] = alive;
      // C15 观测等价：内建 null 或已失效弱引用经 == null 均观测为 true
      weakIsNull[String(ws)] = !alive;
    }
    steps.push({
      step: steps.length + 1,
      action: op,
      args,
      expectOutcome: cur.lastFault === "NONE" ? "OK" : cur.lastFault,
      expectReturn: computeReturn(op, args, prev, cur),
      expectObserve: {
        aliveObjs,
        deadObjs,
        weakAlive,
        weakIsNull,
        activeGuardCount: cur.guards.length,
      },
    });
  }
  if (steps.length === 0) throw new Error(meta.id + "：导出轨迹步骤数为 0");
  return {
    id: meta.id,
    category: meta.category,
    targetSlice: meta.targetSlice,
    witnessPredicate: meta.witnessPredicate,
    specClause: meta.specClause,
    description: meta.description,
    steps,
  };
}

function makeTraceCfg(traceId: string): string {
  return [
    "SPECIFICATION TraceSpec",
    "CONSTANTS",
    "    ObjIds = {1, 2}",
    "    Slots = {1, 2}",
    "    WeakEntries = {1}",
    "    WeakSlots = {1, 2}",
    "    GenMax = 2",
    "    MaxGuards = 2",
    "    RC_MAX = 4",
    "    KB_READ_MAX = 2",
    '    TargetTrace = "' + traceId + '"',
    "INVARIANT NotReachedTarget",
    "CHECK_DEADLOCK FALSE",
    "",
  ].join("\n");
}

async function main(): Promise<void> {
  const repoRoot = resolve(import.meta.dirname, "..", "..");
  const tlaDir = join(repoRoot, "formal", "tla");
  if (!existsSync(join(tlaDir, "GcRcGuard.tla")) || !existsSync(join(tlaDir, "GcRcGuardTrace.tla"))) {
    throw new Error("缺少 formal/tla/GcRcGuard.tla 或 GcRcGuardTrace.tla");
  }
  const backend = detectTlcBackend(repoRoot);
  const tmp = mkdtempSync(join(tmpdir(), "jenny_gc_rc_guard_export_"));
  try {
    const workDir = join(tmp, "work");
    cpSync(tlaDir, workDir, {
      recursive: true,
      filter: (src) => !src.slice(tlaDir.length).split(/[\\/]/).some((s) => s.startsWith(".") || s === "states"),
    });

    const results = new Map<string, ExportTrace>();
    const concurrency = 4;
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < TRACE_CATALOG.length) {
        const idx = cursor++;
        const meta = TRACE_CATALOG[idx]!;
        const cfgName = "Trace_" + meta.id + ".cfg";
        const metaDir = join(tmp, "meta_" + meta.id);
        mkdirSync(metaDir, { recursive: true });
        writeFileSync(join(workDir, cfgName), makeTraceCfg(meta.id), "utf8");
        const r = await runTlc(backend, workDir, metaDir, cfgName, "GcRcGuardTrace.tla");
        const states = parseCounterexampleStates(r.out, meta.id);
        results.set(meta.id, buildExportTrace(meta, states));
      }
    };

    const workers: Promise<void>[] = [];
    for (let k = 0; k < Math.min(concurrency, TRACE_CATALOG.length); k++) workers.push(worker());
    await Promise.all(workers);

    const traces: ExportTrace[] = TRACE_CATALOG.map((m) => {
      const t = results.get(m.id);
      if (t === undefined) throw new Error("缺失轨迹 " + m.id);
      return t;
    });

    const payload = {
      schemaVersion: 1,
      model: "formal/tla/GcRcGuard.tla",
      specRefs: [
        "docs/design/specs/reference/13_gc_and_managed_heap.md",
        "docs/design/specs/reference/08_ownership_and_borrowing.md#2.3.1",
        "docs/design/specs/reference/07_storage_classes.md#7",
        "docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md",
      ],
      smallWorld: {
        objIds: [1, 2],
        slots: [1, 2],
        weakEntries: [1],
        weakSlots: [1, 2],
        genMax: 2,
        maxGuards: 2,
        rcMax: 4,
        kbReadMax: 2,
      },
      traces,
    };

    process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (err) {
  console.error("export_traces 失败：" + (err instanceof Error ? err.message : String(err)));
  process.exit(1);
}
