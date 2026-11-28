// ============================================================================
// formal_check —— 形式化验证线统一校验与同步入口（T-20261127-formal-a2-pipeline-gates，切片 A2）
//
// 设计依据：docs/design/tools/formal_pipeline_integration_design.md §4.2（X1–X6、TLC 双后端）、§7 Q1–Q7；
//           任务日志 docs/log/tasks/T-20261127-formal-a2-pipeline-gates.md §0.7（判定细节）、§0.9（失败关闭清单 FC1–FC10）。
// 纯 Node 叶子模块：只导入 node:*（preflight / orchestrator 通过子进程调用本命令行，只 import type 报告类型）。
//
// 用法：
//   node tools/formal_check.ts [check] [--mode all|lean|tla|static] [--json <out>] [--root <dir>] [--tlc-timeout <sec>]
//   node tools/formal_check.ts sync [--mode all|lean|tla] [--root <dir>]
//     默认子命令 check，默认模式 all；--root 默认是本文件上一级目录（没有 .git 的导出副本里也能用）。
//
// 六项检查（全部失败关闭）：
//   X1 Lean 静态洁净度（static/lean/all）：剥注释与字符串后扫描 formal/**/*.lean（跳过 .lake/、.tools-cache/、formal/docs/），
//      拦截 sorry（含 admit）、axiom 声明、native_decide（含 decide +native）；注释或字符串未闭合判失败
//   X2 lake build（lean/all）：退出码 0 且输出无 "warning:"；X2 失败时 X3–X5 记 fail（前置 X2 未通过，未执行）
//   X3 lake exe jenny_proto（lean/all）：退出码 0 且含 "PROBES PASSED"
//   X4 定理公理审计（lean/all）：由 Lean 环境本身列举（lake env lean tools/env_audit.lean，返工 1 起不再用正则猜声明）——
//      ① JennyCore.* 中源码声明的全部公开定理（thmInfo、非 private、非内部名、非结构投影、有声明位置）与
//         formal/tools/audit_axioms.lean 一一对应（漏登、重复、登记非定理名都失败），formal/JennyCore 下每个 .lean 都须被导入；
//      ② JennyCore.* 中出现任何公理常量（含 run_cmd / addDecl 注入）即失败；全部常量（含 private、未登记）的公理闭包
//         与 audit_axioms.lean 的 #print axioms 输出都按白名单 {propext, Classical.choice, Quot.sound} 判定
//         （Lean 4.35 下 native_decide 产生 <decl>._native.native_decide.ax_*，黑名单查不到）
//   X5 Lean 派生向量零漂移（lean/all）：LEAN_VECTOR_EXPORTS 逐项导出并与 formal/vectors/<vector> 逐字节比对；
//      formal/vectors 下未登记来源的文件判失败
//   X6 TLA+ 穷举与撤回变异杀伤（tla/all；formal/tla/*.tla 不存在时 SKIP，且不探测后端）：按 formal/tla/mutations.json（v1）
//      在临时副本里跑基准模型（退出码 0 且 "No error has been found"）与每个变异体（必须报 "Invariant <预期名> is violated"），
//      并比对 vectorExports
//
// 环境探测：lake 先查 PATH 再查 ~/.elan/bin；TLC 依次 TLC_BIN → formal/.tools-cache/tlc[.exe] → PATH 的 tlc →
//   java（PATH → $JAVA_HOME/bin/java → ~/.local/share/tla/jre/bin/java）+ jar（TLA2TOOLS_JAR → formal/.tools-cache/tla2tools.jar → ~/.local/share/tla/tla2tools.jar）。
//   显式设置的 TLC_BIN / TLA2TOOLS_JAR 无效时直接失败，不往后找。JVM 堆用 JENNY_TLC_XMX（默认 1g）。
//
// 退出码只有 0 和 1：0 = 全部通过或按规则跳过；1 = 有失败、缺工具或用法错误。没有“缺工具就返回 0”的路径。
// ============================================================================

import { spawn } from "node:child_process";
import { accessSync, constants, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, posix, relative, resolve } from "node:path";

// ---------------------------------------------------------------------------
// 契约类型与常量
// ---------------------------------------------------------------------------

export type FormalMode = "all" | "lean" | "tla" | "static";
export type FormalSyncMode = "all" | "lean" | "tla";
export type FormalCheckId = "X1" | "X2" | "X3" | "X4" | "X5" | "X6";
export type FormalItemStatus = "pass" | "fail" | "skip";

export const MODE_CHECKS: Readonly<Record<FormalMode, readonly FormalCheckId[]>> = {
  static: ["X1"],
  lean: ["X1", "X2", "X3", "X4", "X5"],
  tla: ["X6"],
  all: ["X1", "X2", "X3", "X4", "X5", "X6"],
};

export const ALLOWED_AXIOMS: readonly string[] = ["propext", "Classical.choice", "Quot.sound"];

/** Lean 侧派生向量：formal/vectors/<vector> ← 在 formal/ 下执行 lake <lakeArgs> 的 stdout */
export const LEAN_VECTOR_EXPORTS: readonly { vector: string; lakeArgs: readonly string[] }[] = [
  { vector: "f1_predicates.json", lakeArgs: ["exe", "jenny_proto", "--dump-f1-vectors"] },
];

export const CHECK_NAMES: Readonly<Record<FormalCheckId, string>> = {
  X1: "Lean 静态洁净度（sorry / axiom 声明 / native_decide）",
  X2: "Lean 全量构建（lake build）",
  X3: "Lean 可执行探针（lake exe jenny_proto）",
  X4: "定理公理审计（Lean 环境列举 + formal/tools/audit_axioms.lean）",
  X5: "Lean 派生向量零漂移（formal/vectors）",
  X6: "TLA+ 穷举与撤回变异杀伤（formal/tla）",
};

export interface FormalCheckItem {
  id: FormalCheckId;
  name: string;
  status: FormalItemStatus;
  lines: string[];
  durationMs: number;
}

export type TlcBackend =
  | { kind: "native"; bin: string; source: "TLC_BIN" | "tools-cache" | "PATH" }
  | { kind: "jvm"; java: string; jar: string; source: "TLA2TOOLS_JAR" | "tools-cache" | "user-default" };

export interface FormalCheckReport {
  schemaVersion: 1;
  tool: "formal_check";
  command: "check";
  mode: FormalMode;
  root: string;
  exitCode: 0 | 1;
  ok: boolean;
  envMissing: ("lake" | "tlc")[];
  backends: { lake: string | null; tlc: TlcBackend | null };
  checks: FormalCheckItem[];
  durationMs: number;
}

export interface ProbeEnv {
  env: Readonly<Record<string, string | undefined>>;
  platform: string;
  isFile(p: string): boolean;
  isExecutable(p: string): boolean;
}

/** formal/tla/mutations.json v1（解析后归一：file 缺省为 spec，expectInvariant 统一为数组，auxiliary / vectorExports 缺省为空） */
export interface TlaMutation {
  id: string;
  file: string;
  find: string;
  replace: string;
  expectInvariant: string[];
  note?: string;
}
export interface TlaModel {
  spec: string;
  cfg: string;
  mutations: TlaMutation[];
}
export interface TlaManifest {
  schemaVersion: 1;
  models: TlaModel[];
  auxiliary: { cfg: string; reason: string }[];
  vectorExports: { vector: string; argv: string[] }[];
}

const FORMAL = "formal";
const TLA_REL = "formal/tla";
const VECTORS_REL = "formal/vectors";
const AUDIT_REL = "formal/tools/audit_axioms.lean";
const ENV_AUDIT_REL = "formal/tools/env_audit.lean";
const MANIFEST_REL = "formal/tla/mutations.json";
const LAKE_TIMEOUT_MS = 60 * 60 * 1000;
const EXPORT_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_TLC_TIMEOUT_SEC = 600;
const MAX_LIST = 40;

// ---------------------------------------------------------------------------
// 环境探测（纯函数，依赖注入 ProbeEnv）
// ---------------------------------------------------------------------------

export function realProbeEnv(): ProbeEnv {
  const isFile = (p: string): boolean => {
    try { return statSync(p).isFile(); } catch { return false; }
  };
  return {
    env: process.env,
    platform: process.platform,
    isFile,
    isExecutable: (p: string): boolean => {
      if (!isFile(p)) return false;
      if (process.platform === "win32") return true;
      try { accessSync(p, constants.X_OK); return true; } catch { return false; }
    },
  };
}

function pathDirs(p: ProbeEnv): string[] {
  const raw = p.env["PATH"] ?? "";
  return raw.split(p.platform === "win32" ? ";" : ":").filter((d) => d !== "");
}

function exeNames(p: ProbeEnv, name: string): string[] {
  return p.platform === "win32" ? [name + ".exe", name + ".cmd", name] : [name];
}

/** 在 PATH 里找可执行文件；查过的位置追加到 tried */
function findOnPath(p: ProbeEnv, name: string, tried: string[]): string | null {
  for (const d of pathDirs(p)) {
    for (const n of exeNames(p, name)) {
      const c = join(d, n);
      tried.push(c);
      if (p.isExecutable(c)) return c;
    }
  }
  return null;
}

function homeOf(p: ProbeEnv): string | null {
  const h = p.env["HOME"] ?? (p.platform === "win32" ? p.env["USERPROFILE"] : undefined);
  return h !== undefined && h !== "" ? h : null;
}

export function detectLake(p: ProbeEnv): { lake: string | null; tried: string[] } {
  const tried: string[] = [];
  const onPath = findOnPath(p, "lake", tried);
  if (onPath !== null) return { lake: onPath, tried };
  const home = homeOf(p);
  if (home !== null) {
    for (const n of exeNames(p, "lake")) {
      const c = join(home, ".elan", "bin", n);
      tried.push(c);
      if (p.isExecutable(c)) return { lake: c, tried };
    }
  } else {
    tried.push("~/.elan/bin/lake（HOME 未设置）");
  }
  return { lake: null, tried };
}

export function detectTlcBackend(root: string, p: ProbeEnv): { backend: TlcBackend | null; tried: string[]; error?: string } {
  const tried: string[] = [];
  // ① 原生 tlc：TLC_BIN → formal/.tools-cache/tlc[.exe] → PATH
  const envBin = p.env["TLC_BIN"];
  if (envBin !== undefined && envBin !== "") {
    tried.push("TLC_BIN=" + envBin);
    if (p.isExecutable(envBin)) return { backend: { kind: "native", bin: envBin, source: "TLC_BIN" }, tried };
    return { backend: null, tried, error: "环境变量 TLC_BIN=" + envBin + " 不存在或不可执行（显式配置无效时不回退到其他后端；请修正或 unset TLC_BIN）" };
  }
  const cacheBin = join(root, "formal", ".tools-cache", p.platform === "win32" ? "tlc.exe" : "tlc");
  tried.push(cacheBin);
  if (p.isExecutable(cacheBin)) return { backend: { kind: "native", bin: cacheBin, source: "tools-cache" }, tried };
  const pathBin = findOnPath(p, "tlc", tried);
  if (pathBin !== null) return { backend: { kind: "native", bin: pathBin, source: "PATH" }, tried };
  // ② JVM：java（PATH → $JAVA_HOME/bin/java → ~/.local/share/tla/jre/bin/java）+ jar（TLA2TOOLS_JAR → formal/.tools-cache/tla2tools.jar → ~/.local/share/tla/tla2tools.jar）
  const home = homeOf(p);
  let java = findOnPath(p, "java", tried);
  const jh = p.env["JAVA_HOME"];
  if (java === null && jh !== undefined && jh !== "") {
    for (const n of exeNames(p, "java")) {
      const c = join(jh, "bin", n);
      tried.push(c);
      if (p.isExecutable(c)) { java = c; break; }
    }
  }
  if (java === null && home !== null) {
    const jreDirs = p.platform === "darwin"
      ? [join(home, ".local", "share", "tla", "jre", "bin"), join(home, ".local", "share", "tla", "jre", "Contents", "Home", "bin")]
      : [join(home, ".local", "share", "tla", "jre", "bin")];
    for (const d of jreDirs) {
      for (const n of exeNames(p, "java")) {
        const c = join(d, n);
        tried.push(c);
        if (p.isExecutable(c)) { java = c; break; }
      }
      if (java !== null) break;
    }
  }
  let jar: string | null = null;
  let jarSource: "TLA2TOOLS_JAR" | "tools-cache" | "user-default" = "tools-cache";
  const envJar = p.env["TLA2TOOLS_JAR"];
  if (envJar !== undefined && envJar !== "") {
    tried.push("TLA2TOOLS_JAR=" + envJar);
    if (!p.isFile(envJar)) {
      return { backend: null, tried, error: "环境变量 TLA2TOOLS_JAR=" + envJar + " 指向的文件不存在（显式配置无效时不回退到 formal/.tools-cache/tla2tools.jar 或 ~/.local/share/tla/tla2tools.jar；请修正或 unset TLA2TOOLS_JAR）" };
    }
    jar = envJar;
    jarSource = "TLA2TOOLS_JAR";
  } else {
    const cacheJar = join(root, "formal", ".tools-cache", "tla2tools.jar");
    tried.push(cacheJar);
    if (p.isFile(cacheJar)) {
      jar = cacheJar;
      jarSource = "tools-cache";
    } else if (home !== null) {
      const userJar = join(home, ".local", "share", "tla", "tla2tools.jar");
      tried.push(userJar);
      if (p.isFile(userJar)) {
        jar = userJar;
        jarSource = "user-default";
      }
    }
  }
  if (java !== null && jar !== null) return { backend: { kind: "jvm", java, jar, source: jarSource }, tried };
  return { backend: null, tried };
}

export function tlcInvocation(b: TlcBackend, tlcArgs: readonly string[], xmx = "1g"): { cmd: string; args: string[] } {
  if (b.kind === "native") return { cmd: b.bin, args: [...tlcArgs] };
  return { cmd: b.java, args: ["-Xmx" + xmx, "-XX:+UseParallelGC", "-cp", b.jar, "tlc2.TLC", ...tlcArgs] };
}

export function lakeMissingHelp(tried: readonly string[]): string[] {
  return [
    "未找到 lake（已查 PATH 与 ~/.elan/bin：" + (tried.length > 0 ? tried.join("、") : "无") + "）。",
    "配置：bash tools/setup_lean.sh 一键安装 elan 与 Lean 工具链；已装过的执行 export PATH=$HOME/.elan/bin:$PATH 后重跑。",
  ];
}

export function tlcMissingHelp(tried: readonly string[]): string[] {
  return [
    "未找到可用的 TLC 后端（已查：" + (tried.length > 0 ? tried.join("、") : "无") + "）。任选一条配置：",
    "① 原生 tlc：设置环境变量 TLC_BIN=<tlc 可执行文件>，或放到 formal/.tools-cache/tlc（Windows 为 tlc.exe），或把 tlc 加入 PATH；",
    "② JVM：java（PATH、$JAVA_HOME/bin/java 或 ~/.local/share/tla/jre/bin/java）加 tla2tools.jar（环境变量 TLA2TOOLS_JAR、formal/.tools-cache/tla2tools.jar 或 ~/.local/share/tla/tla2tools.jar）；bash tools/setup_tla.sh 可一键装好 Java 与 jar。",
  ];
}

// ---------------------------------------------------------------------------
// Lean 源码剥注释与静态扫描（X1）
// ---------------------------------------------------------------------------

const IDENT_CHAR_RE = /[\p{L}\p{N}_'!?\u{2080}-\u{209C}]/u;

interface StripResult { text: string; error?: string; errorLine?: number; errorKind?: "comment" | "string" }

function stripImpl(src: string): StripResult {
  const n = src.length;
  const res: string[] = new Array<string>(n);
  let i = 0;
  let err: { msg: string; at: number; kind: "comment" | "string" } | undefined;
  const blank = (k: number): void => { res[k] = src[k] === "\n" ? "\n" : " "; };
  const keep = (k: number): void => { res[k] = src[k]!; };
  const isIdent = (k: number): boolean => k >= 0 && k < n && IDENT_CHAR_RE.test(src[k]!);

  /** 块注释 /- ... -/（可嵌套）；i 指向 "/-" */
  const block = (): boolean => {
    const start = i;
    let depth = 0;
    while (i < n) {
      if (src[i] === "/" && src[i + 1] === "-") { blank(i); blank(i + 1); i += 2; depth++; continue; }
      if (src[i] === "-" && src[i + 1] === "/") { blank(i); blank(i + 1); i += 2; depth--; if (depth === 0) return true; continue; }
      blank(i); i++;
    }
    err = { msg: "块注释未闭合", at: start, kind: "comment" };
    return false;
  };

  /** 普通 / 插值字符串；i 指向开引号 */
  const str = (interp: boolean): boolean => {
    const start = i;
    blank(i); i++;
    while (i < n) {
      const ch = src[i]!;
      if (ch === "\\") { blank(i); if (i + 1 < n) blank(i + 1); i += 2; continue; }
      if (ch === '"') { blank(i); i++; return true; }
      if (interp && ch === "{") {
        blank(i); i++;
        if (!code(true)) { if (err === undefined) err = { msg: "插值字符串未闭合", at: start, kind: "string" }; return false; }
        blank(i); i++; // 闭合的 }
        continue;
      }
      blank(i); i++;
    }
    if (err === undefined) err = { msg: "字符串未闭合", at: start, kind: "string" };
    return false;
  };

  /** 原始字符串 r"..." / r#"..."#；i 指向 r */
  const raw = (): boolean => {
    const start = i;
    let j = i + 1;
    let hashes = 0;
    while (src[j] === "#") { hashes++; j++; }
    if (src[j] !== '"') { keep(i); i++; return true; }
    const close = '"' + "#".repeat(hashes);
    const end = src.indexOf(close, j + 1);
    if (end < 0) {
      for (let k = i; k < n; k++) blank(k);
      i = n;
      err = { msg: "原始字符串未闭合", at: start, kind: "string" };
      return false;
    }
    for (let k = i; k < end + close.length; k++) blank(k);
    i = end + close.length;
    return true;
  };

  const CHAR_LIT_RE = /'(?:\\(?:u\{[0-9a-fA-F]+\}|x[0-9a-fA-F]{2}|.)|[^\\'\n])'/uy;

  /** 代码区；inInterp 时遇到同层 } 返回 true（i 指向该 }） */
  const code = (inInterp: boolean): boolean => {
    let depth = 0;
    while (i < n) {
      const ch = src[i]!;
      const nx = src[i + 1];
      if (ch === "-" && nx === "-") {
        while (i < n && src[i] !== "\n") { blank(i); i++; }
        continue;
      }
      if (ch === "/" && nx === "-") { if (!block()) return false; continue; }
      if (ch === '"') {
        const interp = i >= 2 && src[i - 1] === "!" && isIdent(i - 2);
        if (!str(interp)) return false;
        continue;
      }
      if (ch === "r" && (nx === '"' || nx === "#") && !isIdent(i - 1)) { if (!raw()) return false; continue; }
      if (ch === "'" && !isIdent(i - 1)) {
        CHAR_LIT_RE.lastIndex = i;
        const m = CHAR_LIT_RE.exec(src);
        if (m !== null) { for (let k = i; k < i + m[0].length; k++) blank(k); i += m[0].length; continue; }
      }
      if (inInterp) {
        if (ch === "{") depth++;
        else if (ch === "}") { if (depth === 0) return true; depth--; }
      }
      keep(i); i++;
    }
    return !inInterp;
  };

  code(false);
  for (let k = 0; k < n; k++) if (res[k] === undefined) blank(k);
  const text = res.join("");
  if (err === undefined) return { text };
  const line = src.slice(0, err.at).split("\n").length;
  return { text, error: err.msg + "（第 " + line + " 行起）", errorLine: line, errorKind: err.kind };
}

/** 剥掉 Lean 注释（-- 行注释、可嵌套 /- -/、/-- -/、/-! -/）与字符串 / 字符字面量，保留换行；未闭合时给出 error */
export function stripLeanComments(src: string): { text: string; error?: string } {
  const r = stripImpl(src);
  return r.error === undefined ? { text: r.text } : { text: r.text, error: r.error };
}

const SORRY_RE = /(?<![\p{L}\p{N}_'!?.])(sorryAx|sorry|admit)(?![\p{L}\p{N}_'!?])/u;
const AXIOM_DECL_RE = /^\s*(?:@\[[^\]]*\]\s*)*(?:(?:private|protected|noncomputable|unsafe|partial|public|nonrec)\s+)*axiom(?=\s|$)/u;
const NATIVE_RE = /(?<![\p{L}\p{N}_'!?.])native_decide(?![\p{L}\p{N}_'!?])|(?<![\p{L}\p{N}_'!?.])decide\s*\+\s*native(?![\p{L}\p{N}_'!?])/u;

/** X1：每项 "<rel>:<行>  <sorry|axiom 声明|native_decide|注释未闭合|字符串未闭合>"；空数组 = 干净 */
export function scanLeanStatic(relPath: string, src: string): string[] {
  const s = stripImpl(src);
  const hits: string[] = [];
  const lines = s.text.split("\n");
  for (let k = 0; k < lines.length; k++) {
    const ln = lines[k]!;
    const at = relPath + ":" + (k + 1) + "  ";
    const sm = SORRY_RE.exec(ln);
    if (sm !== null) hits.push(at + (sm[1] === "admit" ? "sorry（admit）" : sm[1] === "sorryAx" ? "sorry（sorryAx）" : "sorry"));
    if (AXIOM_DECL_RE.test(ln)) hits.push(at + "axiom 声明");
    if (NATIVE_RE.test(ln)) hits.push(at + "native_decide");
  }
  if (s.error !== undefined) {
    hits.push(relPath + ":" + (s.errorLine ?? 1) + "  " + (s.errorKind === "string" ? "字符串未闭合" : "注释未闭合") + "（" + s.error + "，无法判定其后内容）");
  }
  return hits;
}

// ---------------------------------------------------------------------------
// 定理登记与公理审计（X4）
// ---------------------------------------------------------------------------

const DECL_MODS = "(?:(?:private|protected|noncomputable|nonrec|unsafe|partial|public)\\s+)*";
const CMD_RE = new RegExp(
  "^[ \\t]*(?:" +
    "(namespace)[ \\t]+(\\S+)" +
    "|(?:noncomputable[ \\t]+)?(section)(?![\\p{L}\\p{N}_'.])[ \\t]*(\\S*)" +
    "|(end)(?![\\p{L}\\p{N}_'.])[ \\t]*(\\S*)" +
    "|(mutual)(?![\\p{L}\\p{N}_'.])" +
    "|(?:set_option\\s+\\S+\\s+\\S+\\s+in\\s+)*((?:@\\[[^\\]]*\\]\\s*)*)(" + DECL_MODS + ")(?:theorem|lemma)\\s+([^\\s(){}\\[\\]:⦃]+)" +
  ")",
  "gmu",
);

/**
 * 源码粗扫：列出非 private theorem 的全名（命名空间栈：namespace / section / mutual / end；支持 @[..]、_root_、带点的名字）。
 * 仅作诊断辅助，X4 门禁不以它为准：正则认不出 `open … in theorem` 等 `<命令> in <声明>` 组合与宏生成的声明
 * （验收 2026-11-28 §3.1）。X4 用 formal/tools/env_audit.lean 由 Lean 环境列举，见 parseEnvAudit / checkEnvAudit。
 */
export function listPublicTheorems(src: string): string[] {
  const text = stripImpl(src).text;
  const stack: { kind: "ns" | "section" | "mutual"; parts: string[] }[] = [];
  const out: string[] = [];
  for (const m of text.matchAll(CMD_RE)) {
    if (m[1] !== undefined) { stack.push({ kind: "ns", parts: m[2]!.split(".").filter((x) => x !== "") }); continue; }
    if (m[3] !== undefined) { stack.push({ kind: "section", parts: [] }); continue; }
    if (m[5] !== undefined) { stack.pop(); continue; }
    if (m[7] !== undefined) { stack.push({ kind: "mutual", parts: [] }); continue; }
    const mods = m[9] ?? "";
    if (/(^|\s)private\s/.test(" " + mods)) continue;
    let name = m[10]!;
    if (name.startsWith("_root_.")) { out.push(name.slice("_root_.".length)); continue; }
    const ns = stack.flatMap((f) => f.parts);
    name = [...ns, name].join(".");
    out.push(name);
  }
  return out;
}

/** 解析 audit_axioms.lean 的 #print axioms 登记表（跳过注释） */
export function parseAuditRegistry(auditSrc: string): { names: string[]; duplicates: string[] } {
  const text = stripImpl(auditSrc).text;
  const names: string[] = [];
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const m of text.matchAll(/^[ \t]*#print[ \t]+axioms[ \t]+(\S+)/gmu)) {
    const nm = m[1]!;
    names.push(nm);
    if (seen.has(nm)) dup.add(nm);
    seen.add(nm);
  }
  return { names, duplicates: [...dup] };
}

/** X4①：公开定理与登记表一一对应；返回错误行，空数组 = 通过 */
export function checkAuditCompleteness(publicTheorems: readonly string[], reg: { names: readonly string[]; duplicates: readonly string[] }): string[] {
  const errs: string[] = [];
  const regSet = new Set(reg.names);
  const thmSet = new Set(publicTheorems);
  for (const t of publicTheorems) if (!regSet.has(t)) errs.push("定理 " + t + " 未登记到 " + AUDIT_REL + "（新增公开定理必须补一行 #print axioms）");
  for (const d of reg.duplicates) errs.push("登记重复：" + d);
  for (const r of regSet) if (!thmSet.has(r)) errs.push("登记项 " + r + " 不是 formal/JennyCore 下的公开定理（拼写错误、已删除、private 或非定理名）");
  return errs;
}

const unquoteName = (s: string): string => s.replace(/[«»]/g, "");

/** formal/tools/env_audit.lean 的输出（JENNY_X4 MOD / THM / AXIOM / DEP / END 行），见该文件卷首 */
export interface EnvAudit {
  modules: string[];
  theorems: string[];
  axioms: { name: string; module: string }[];
  deps: { name: string; axioms: string[] }[];
  end: { total: number; thms: number } | null;
  errors: string[];
}

export function parseEnvAudit(out: string): EnvAudit {
  const a: EnvAudit = { modules: [], theorems: [], axioms: [], deps: [], end: null, errors: [] };
  for (const raw of out.split("\n")) {
    const ln = raw.replace(/\r$/, "");
    if (/(^|[\s:])error:/.test(ln)) { a.errors.push(ln.trim()); continue; }
    let m = /^JENNY_X4 MOD (\S+)$/.exec(ln);
    if (m !== null) { a.modules.push(unquoteName(m[1]!)); continue; }
    m = /^JENNY_X4 THM (.+)$/.exec(ln);
    if (m !== null) { a.theorems.push(unquoteName(m[1]!)); continue; }
    m = /^JENNY_X4 AXIOM ([^\t]+)\t(.*)$/.exec(ln);
    if (m !== null) { a.axioms.push({ name: unquoteName(m[1]!), module: unquoteName(m[2]!) }); continue; }
    m = /^JENNY_X4 DEP ([^\t]+)\t(.*)$/.exec(ln);
    if (m !== null) { a.deps.push({ name: unquoteName(m[1]!), axioms: m[2]!.split(",").map((x) => unquoteName(x.trim())).filter((x) => x !== "") }); continue; }
    m = /^JENNY_X4 END total=(\d+) thms=(\d+)$/.exec(ln);
    if (m !== null) a.end = { total: Number(m[1]), thms: Number(m[2]) };
  }
  return a;
}

/** X4③：Lean 环境全量审计——无公理常量、全部常量公理闭包在白名单内、输出完整；返回错误行，空数组 = 通过 */
export function checkEnvAudit(a: EnvAudit): string[] {
  const errs: string[] = [];
  for (const e of a.errors) errs.push("lean 报错（" + ENV_AUDIT_REL + "）：" + e);
  if (a.end === null) errs.push(ENV_AUDIT_REL + " 输出缺 JENNY_X4 END 行（脚本未跑完或输出被截断），不能证明全量审计已完成");
  else {
    if (a.end.total === 0) errs.push("Lean 环境里 JennyCore.* 常量 0 个（导入失败或模块前缀不符）");
    if (a.end.thms !== a.theorems.length) errs.push("JENNY_X4 THM 行数 " + a.theorems.length + " 与 END thms=" + a.end.thms + " 不符（输出不完整）");
  }
  for (const x of a.axioms) {
    errs.push("公理常量 " + x.name + "（模块 " + x.module + "）：JennyCore.* 内严禁任何公理（含 axiom 声明、run_cmd / addDecl 等元编程注入、native_decide 生成的 *._native.native_decide.ax_*）");
  }
  const allowed = new Set(ALLOWED_AXIOMS);
  for (const d of a.deps) {
    for (const ax of d.axioms) {
      if (allowed.has(ax) || ax === d.name) continue;
      errs.push(d.name + " 依赖白名单外公理 " + ax + "（只允许 " + ALLOWED_AXIOMS.join(", ") + "；检查对象是 JennyCore.* 全部常量，含 private 与未登记者）");
    }
  }
  return errs;
}

/** X4①补充：formal/JennyCore.lean 与 formal/JennyCore/**.lean 必须都是已导入的 JennyCore.* 模块（未导入的文件不在构建与审计范围内） */
export function checkModuleCoverage(relLeanFiles: readonly string[], modules: readonly string[]): string[] {
  const have = new Set(modules);
  const errs: string[] = [];
  for (const f of relLeanFiles) {
    const mod = f.replace(/^formal\//, "").replace(/\.lean$/, "").split("/").join(".");
    if (!have.has(mod)) errs.push(f + "：模块 " + mod + " 未被 formal/JennyCore.lean 导入（不在 lake build 与 X4 审计范围内），请在 JennyCore.lean 里 import 或移出 formal/JennyCore/");
  }
  return errs;
}

/** X4②：解析 lake env lean tools/audit_axioms.lean 的输出，按白名单判定；返回错误行，空数组 = 通过 */
export function checkAxiomAudit(leanOutput: string, registered: readonly string[]): string[] {
  const errs: string[] = [];
  const deps = new Map<string, string[]>();
  for (const m of leanOutput.matchAll(/^'(.+?)' depends on axioms: \[([^\]]*)\]/gmu)) {
    deps.set(unquoteName(m[1]!), m[2]!.split(",").map((x) => x.trim()).filter((x) => x !== ""));
  }
  for (const m of leanOutput.matchAll(/^'(.+?)' does not depend on any axioms/gmu)) deps.set(unquoteName(m[1]!), []);
  for (const ln of leanOutput.split("\n")) {
    if (/(^|[\s:])error:/.test(ln)) errs.push("lean 报错：" + ln.trim());
  }
  const allowed = new Set(ALLOWED_AXIOMS);
  for (const nm of registered) {
    const d = deps.get(unquoteName(nm));
    if (d === undefined) { errs.push(nm + "：审计输出缺行（没有对应的 #print axioms 结果）"); continue; }
    for (const ax of d) if (!allowed.has(ax)) errs.push(nm + " 依赖白名单外公理 " + ax + "（只允许 " + ALLOWED_AXIOMS.join(", ") + "）");
  }
  return errs;
}

// ---------------------------------------------------------------------------
// formal/tla/mutations.json v1
// ---------------------------------------------------------------------------

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function safeRel(p: string): boolean {
  if (p === "" || isAbsolute(p) || p.includes("\\") || p.includes("\0")) return false;
  const nrm = posix.normalize(p);
  return nrm === p && !nrm.startsWith("../") && nrm !== ".." && !nrm.startsWith("/");
}

const INV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function parseTlaManifest(text: string): { manifest: TlaManifest | null; errors: string[] } {
  const errors: string[] = [];
  let j: unknown;
  try { j = JSON.parse(text); } catch (e) { return { manifest: null, errors: ["mutations.json 不是合法 JSON：" + (e as Error).message] }; }
  if (!isObj(j)) return { manifest: null, errors: ["mutations.json 顶层必须是对象"] };
  const unknownKeys = (o: Record<string, unknown>, allowed: string[], where: string): void => {
    for (const k of Object.keys(o)) if (!allowed.includes(k)) errors.push(where + "：未知字段 " + JSON.stringify(k));
  };
  unknownKeys(j, ["schemaVersion", "models", "auxiliary", "vectorExports"], "顶层");
  if (j["schemaVersion"] !== 1) errors.push("schemaVersion 必须为 1（实际 " + JSON.stringify(j["schemaVersion"]) + "）");
  const models: TlaModel[] = [];
  const ids = new Set<string>();
  const cfgs = new Set<string>();
  const rawModels = j["models"];
  if (!Array.isArray(rawModels) || rawModels.length === 0) errors.push("models 必须是非空数组");
  else {
    rawModels.forEach((m, mi) => {
      const w = "models[" + mi + "]";
      if (!isObj(m)) { errors.push(w + " 必须是对象"); return; }
      unknownKeys(m, ["spec", "cfg", "mutations"], w);
      const spec = m["spec"];
      const cfg = m["cfg"];
      if (typeof spec !== "string" || !spec.endsWith(".tla") || !safeRel(spec)) errors.push(w + ".spec 必须是 formal/tla/ 下的相对 .tla 路径");
      if (typeof cfg !== "string" || !cfg.endsWith(".cfg") || !safeRel(cfg)) errors.push(w + ".cfg 必须是 formal/tla/ 下的相对 .cfg 路径");
      else if (cfgs.has(cfg)) errors.push(w + ".cfg 重复：" + cfg);
      else cfgs.add(cfg);
      const muts: TlaMutation[] = [];
      const rawMuts = m["mutations"];
      if (!Array.isArray(rawMuts) || rawMuts.length === 0) errors.push(w + ".mutations 必须是非空数组（每个模型至少 1 个撤回变异体）");
      else {
        rawMuts.forEach((u, ui) => {
          const wu = w + ".mutations[" + ui + "]";
          if (!isObj(u)) { errors.push(wu + " 必须是对象"); return; }
          unknownKeys(u, ["id", "file", "find", "replace", "expectInvariant", "note"], wu);
          const id = u["id"];
          if (typeof id !== "string" || !/^[A-Za-z0-9_.-]+$/.test(id)) errors.push(wu + ".id 必须是非空的 [A-Za-z0-9_.-] 串");
          else if (ids.has(id)) errors.push(wu + ".id 重复：" + id + "（变异 id 在整个文件内唯一）");
          else ids.add(id);
          const file = u["file"] === undefined ? spec : u["file"];
          if (typeof file !== "string" || !safeRel(file)) errors.push(wu + ".file 必须是 formal/tla/ 下的相对路径");
          if (typeof u["find"] !== "string" || u["find"] === "") errors.push(wu + ".find 必须是非空字符串");
          if (typeof u["replace"] !== "string") errors.push(wu + ".replace 必须是字符串");
          const ei = u["expectInvariant"];
          const eiArr = typeof ei === "string" ? [ei] : Array.isArray(ei) ? ei : null;
          if (eiArr === null || eiArr.length === 0 || !eiArr.every((x) => typeof x === "string" && INV_NAME_RE.test(x))) {
            errors.push(wu + ".expectInvariant 必须是不变量名或非空的不变量名数组");
          }
          if (u["note"] !== undefined && typeof u["note"] !== "string") errors.push(wu + ".note 必须是字符串");
          if (typeof id === "string" && typeof file === "string" && typeof u["find"] === "string" && typeof u["replace"] === "string" && eiArr !== null) {
            const mu: TlaMutation = { id, file, find: u["find"], replace: u["replace"], expectInvariant: eiArr as string[] };
            if (typeof u["note"] === "string") mu.note = u["note"];
            muts.push(mu);
          }
        });
      }
      if (typeof spec === "string" && typeof cfg === "string") models.push({ spec, cfg, mutations: muts });
    });
  }
  const auxiliary: { cfg: string; reason: string }[] = [];
  const rawAux = j["auxiliary"];
  if (rawAux !== undefined) {
    if (!Array.isArray(rawAux)) errors.push("auxiliary 必须是数组");
    else rawAux.forEach((a, ai) => {
      const w = "auxiliary[" + ai + "]";
      if (!isObj(a)) { errors.push(w + " 必须是对象"); return; }
      unknownKeys(a, ["cfg", "reason"], w);
      const cfg = a["cfg"];
      const reason = a["reason"];
      if (typeof cfg !== "string" || !cfg.endsWith(".cfg") || !safeRel(cfg)) { errors.push(w + ".cfg 必须是 formal/tla/ 下的相对 .cfg 路径"); return; }
      if (typeof reason !== "string" || reason.trim() === "") { errors.push(w + ".reason 必须写明不作基准运行的理由"); return; }
      if (cfgs.has(cfg)) errors.push(w + ".cfg " + cfg + " 已是模型 cfg，不能同时列为 auxiliary");
      auxiliary.push({ cfg, reason });
    });
  }
  const vectorExports: { vector: string; argv: string[] }[] = [];
  const rawVec = j["vectorExports"];
  if (rawVec !== undefined) {
    const seenVec = new Set(LEAN_VECTOR_EXPORTS.map((x) => x.vector));
    if (!Array.isArray(rawVec)) errors.push("vectorExports 必须是数组");
    else rawVec.forEach((v, vi) => {
      const w = "vectorExports[" + vi + "]";
      if (!isObj(v)) { errors.push(w + " 必须是对象"); return; }
      unknownKeys(v, ["vector", "argv"], w);
      const vec = v["vector"];
      const argv = v["argv"];
      if (typeof vec !== "string" || !/^[A-Za-z0-9_.-]+$/.test(vec)) { errors.push(w + ".vector 必须是 formal/vectors/ 下的文件名"); return; }
      if (seenVec.has(vec)) { errors.push(w + ".vector 重复登记：" + vec); return; }
      seenVec.add(vec);
      if (!Array.isArray(argv) || argv.length === 0 || !argv.every((x) => typeof x === "string")) { errors.push(w + ".argv 必须是非空字符串数组"); return; }
      vectorExports.push({ vector: vec, argv: argv as string[] });
    });
  }
  if (errors.length > 0) return { manifest: null, errors };
  return { manifest: { schemaVersion: 1, models, auxiliary, vectorExports }, errors };
}

// ---------------------------------------------------------------------------
// 子进程
// ---------------------------------------------------------------------------

interface ProcResult { code: number | null; stdout: Buffer; all: string; timedOut: boolean; spawnError?: string; ms: number }

function cleanEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined) out[k] = v;
  return out;
}

function runProc(cmd: string, args: readonly string[], o: { cwd: string; env: Readonly<Record<string, string | undefined>>; timeoutMs: number }): Promise<ProcResult> {
  return new Promise((res) => {
    const t0 = Date.now();
    const outB: Buffer[] = [];
    const allB: Buffer[] = [];
    let timedOut = false;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (code: number | null, spawnError?: string): void => {
      if (done) return;
      done = true;
      if (timer !== undefined) clearTimeout(timer);
      const r: ProcResult = { code, stdout: Buffer.concat(outB), all: Buffer.concat(allB).toString("utf8"), timedOut, ms: Date.now() - t0 };
      if (spawnError !== undefined) r.spawnError = spawnError;
      res(r);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cmd, [...args], { cwd: o.cwd, env: cleanEnv(o.env), stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      finish(null, String(e));
      return;
    }
    timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, Math.max(1, Math.round(o.timeoutMs)));
    child.stdout?.on("data", (b: Buffer) => { outB.push(b); allB.push(b); });
    child.stderr?.on("data", (b: Buffer) => { allB.push(b); });
    child.on("error", (e) => finish(null, String(e)));
    child.on("close", (code) => finish(code));
  });
}

function tail(s: string, k = 12): string[] {
  return s.split("\n").map((x) => x.trimEnd()).filter((x) => x.trim() !== "").slice(-k).map((x) => "  │ " + x);
}

function secs(ms: number): string {
  return (ms / 1000).toFixed(1) + " 秒";
}

function procFail(what: string, r: ProcResult, timeoutMs: number): string[] {
  if (r.spawnError !== undefined) return [what + "：无法启动（" + r.spawnError + "）"];
  if (r.timedOut) return [what + "：超时（超过 " + (timeoutMs / 1000) + " 秒被终止）", ...tail(r.all)];
  return [what + "：退出码 " + r.code + "（" + secs(r.ms) + "）", ...tail(r.all)];
}

const procBad = (r: ProcResult): boolean => r.code !== 0 || r.timedOut || r.spawnError !== undefined;

function capList(xs: readonly string[], max = MAX_LIST): string[] {
  return xs.length <= max ? [...xs] : [...xs.slice(0, max), "……另 " + (xs.length - max) + " 条"];
}

function firstDiff(a: Buffer, b: Buffer): number {
  const n = Math.min(a.length, b.length);
  for (let k = 0; k < n; k++) if (a[k] !== b[k]) return k;
  return n;
}

// ---------------------------------------------------------------------------
// 文件遍历
// ---------------------------------------------------------------------------

function walk(dir: string, accept: (rel: string) => boolean, skipDir: (rel: string, name: string) => boolean, base = dir): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const ents = readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of ents) {
    const abs = join(dir, e.name);
    const rel = relative(base, abs).split("\\").join("/");
    if (e.isDirectory()) {
      if (!skipDir(rel, e.name)) out.push(...walk(abs, accept, skipDir, base));
    } else if (e.isFile() && accept(rel)) out.push(rel);
  }
  return out;
}

const skipDotAndBuild = (_rel: string, name: string): boolean => name.startsWith(".") || name === "node_modules" || name === "states";

function listFormalLean(root: string): string[] {
  return walk(join(root, FORMAL), (r) => r.endsWith(".lean"), (rel, name) => skipDotAndBuild(rel, name) || rel === "docs").map((r) => FORMAL + "/" + r);
}

function readManifest(root: string): { present: boolean; manifest: TlaManifest | null; errors: string[] } {
  const p = join(root, MANIFEST_REL);
  if (!existsSync(p)) return { present: false, manifest: null, errors: [] };
  const r = parseTlaManifest(readFileSync(p, "utf8"));
  return { present: true, ...r };
}

/** formal/vectors 下来源不明（未登记导出来源）的文件 */
function unknownVectors(root: string, manifest: TlaManifest | null): string[] {
  const known = new Set<string>(LEAN_VECTOR_EXPORTS.map((x) => x.vector));
  for (const v of manifest?.vectorExports ?? []) known.add(v.vector);
  return walk(join(root, VECTORS_REL), () => true, () => false)
    .filter((f) => !known.has(f))
    .map((f) => VECTORS_REL + "/" + f + "：来源不明的向量（未在 LEAN_VECTOR_EXPORTS 或 " + MANIFEST_REL + " 的 vectorExports 里登记）");
}

// ---------------------------------------------------------------------------
// X1–X6
// ---------------------------------------------------------------------------

type ItemResult = { status: FormalItemStatus; lines: string[] };

function runX1(root: string): ItemResult {
  const files = listFormalLean(root);
  if (files.length === 0) return { status: "fail", lines: ["formal/ 下没有找到 .lean 文件（--root 是否指向仓库根？）"] };
  const hits: string[] = [];
  for (const f of files) hits.push(...scanLeanStatic(f, readFileSync(join(root, f), "utf8")));
  if (hits.length === 0) return { status: "pass", lines: ["扫描 " + files.length + " 个 .lean 文件（跳过 .lake/、.tools-cache/、formal/docs/）：sorry / axiom 声明 / native_decide 均为 0"] };
  return { status: "fail", lines: ["扫描 " + files.length + " 个 .lean 文件，命中 " + hits.length + " 处：", ...capList(hits)] };
}

interface LakeCtx { lake: string; cwd: string; env: Record<string, string | undefined> }

async function runX2(c: LakeCtx): Promise<ItemResult> {
  const r = await runProc(c.lake, ["build"], { cwd: c.cwd, env: c.env, timeoutMs: LAKE_TIMEOUT_MS });
  if (procBad(r)) return { status: "fail", lines: procFail("lake build", r, LAKE_TIMEOUT_MS) };
  const warns = r.all.split("\n").filter((l) => l.includes("warning:"));
  if (warns.length > 0) return { status: "fail", lines: ["lake build 输出含 warning:（" + warns.length + " 行；形式化线要求零警告）", ...capList(warns.map((w) => "  │ " + w.trim()), 15)] };
  const last = r.all.split("\n").map((x) => x.trim()).filter((x) => x !== "").pop() ?? "";
  return { status: "pass", lines: ["lake build 退出码 0、无 warning:（" + secs(r.ms) + "）" + (last !== "" ? "：" + last : "")] };
}

async function runX3(c: LakeCtx): Promise<ItemResult> {
  const r = await runProc(c.lake, ["exe", "jenny_proto"], { cwd: c.cwd, env: c.env, timeoutMs: LAKE_TIMEOUT_MS });
  if (procBad(r)) return { status: "fail", lines: procFail("lake exe jenny_proto", r, LAKE_TIMEOUT_MS) };
  const hit = r.all.split("\n").find((l) => l.includes("PROBES PASSED"));
  if (hit === undefined) return { status: "fail", lines: ["lake exe jenny_proto 退出码 0，但输出没有 PROBES PASSED", ...tail(r.all)] };
  return { status: "pass", lines: ["lake exe jenny_proto 退出码 0（" + secs(r.ms) + "）：" + hit.trim()] };
}

async function runX4(root: string, c: LakeCtx): Promise<ItemResult> {
  const lines: string[] = [];
  let bad = false;
  const auditAbs = join(root, AUDIT_REL);
  if (!existsSync(auditAbs)) return { status: "fail", lines: [AUDIT_REL + " 不存在"] };
  if (!existsSync(join(root, ENV_AUDIT_REL))) return { status: "fail", lines: [ENV_AUDIT_REL + " 不存在（X4 由它从 Lean 环境列举公开定理与公理常量）"] };
  const reg = parseAuditRegistry(readFileSync(auditAbs, "utf8"));
  // ③ Lean 环境全量列举：定理集合以环境为准（源码正则认不出 `<命令> in theorem` 与宏生成的声明）
  const er = await runProc(c.lake, ["env", "lean", "tools/env_audit.lean"], { cwd: c.cwd, env: c.env, timeoutMs: LAKE_TIMEOUT_MS });
  if (procBad(er)) { bad = true; lines.push(...procFail("lake env lean tools/env_audit.lean", er, LAKE_TIMEOUT_MS)); }
  const ea = parseEnvAudit(er.all);
  const envErrs = checkEnvAudit(ea);
  if (envErrs.length > 0) { bad = true; lines.push("Lean 环境全量审计：" + envErrs.length + " 处问题", ...capList(envErrs)); }
  if (ea.end !== null) {
    const coreFiles = walk(join(root, FORMAL, "JennyCore"), (r) => r.endsWith(".lean"), skipDotAndBuild).map((f) => FORMAL + "/JennyCore/" + f);
    if (existsSync(join(root, FORMAL, "JennyCore.lean"))) coreFiles.unshift(FORMAL + "/JennyCore.lean");
    const cov = checkModuleCoverage(coreFiles, ea.modules);
    const comp = checkAuditCompleteness(ea.theorems, reg);
    if (cov.length + comp.length > 0) { bad = true; lines.push("登记完备性：" + (cov.length + comp.length) + " 处问题", ...capList([...cov, ...comp])); }
  } else {
    lines.push("登记完备性：未核对（" + ENV_AUDIT_REL + " 未完整输出，无法得到公开定理全集）");
  }
  // ④ 登记表逐条 #print axioms 复核
  const r = await runProc(c.lake, ["env", "lean", "tools/audit_axioms.lean"], { cwd: c.cwd, env: c.env, timeoutMs: LAKE_TIMEOUT_MS });
  if (procBad(r)) { bad = true; lines.push(...procFail("lake env lean tools/audit_axioms.lean", r, LAKE_TIMEOUT_MS)); }
  const ax = checkAxiomAudit(r.all, reg.names);
  if (ax.length > 0) { bad = true; lines.push("公理白名单（#print axioms）：" + ax.length + " 处问题", ...capList(ax)); }
  if (!bad) {
    lines.push("Lean 环境列举 JennyCore.*：模块 " + ea.modules.length + " 个、常量 " + (ea.end?.total ?? 0) + " 个，源码公开定理 " + ea.theorems.length + " 条，审计登记 " + reg.names.length + " 条，一一对应；无公理常量，全部常量公理闭包与 #print axioms 复核均在白名单 {" + ALLOWED_AXIOMS.join(", ") + "} 内（" + secs(er.ms + r.ms) + "）");
  }
  return { status: bad ? "fail" : "pass", lines };
}

async function runX5(root: string, c: LakeCtx): Promise<ItemResult> {
  const lines: string[] = [];
  let bad = false;
  for (const ex of LEAN_VECTOR_EXPORTS) {
    const what = "lake " + ex.lakeArgs.join(" ");
    const rel = VECTORS_REL + "/" + ex.vector;
    const r = await runProc(c.lake, ex.lakeArgs, { cwd: c.cwd, env: c.env, timeoutMs: EXPORT_TIMEOUT_MS });
    if (procBad(r)) { bad = true; lines.push(...procFail(what, r, EXPORT_TIMEOUT_MS)); continue; }
    const abs = join(root, rel);
    if (!existsSync(abs)) { bad = true; lines.push(rel + " 不存在；运行 node tools/formal_check.ts sync 生成后与生成源同批提交"); continue; }
    const cur = readFileSync(abs);
    if (!cur.equals(r.stdout)) {
      bad = true;
      lines.push(rel + " 与 " + what + " 的输出不一致（入库 " + cur.length + " 字节，导出 " + r.stdout.length + " 字节，首个差异在字节 " + firstDiff(cur, r.stdout) + "）；改了生成源请运行 node tools/formal_check.ts sync，登记差异豁免请改 compiler/tools/formal_diff.gaps.json，不要手改向量");
    } else lines.push(rel + " 与 " + what + " 逐字节一致（" + cur.length + " 字节）");
  }
  const m = readManifest(root);
  if (m.present && m.manifest === null) lines.push("注意：" + MANIFEST_REL + " 无法解析，其中 vectorExports 登记的向量按来源不明处理");
  const unk = unknownVectors(root, m.manifest);
  if (unk.length > 0) { bad = true; lines.push(...unk); }
  return { status: bad ? "fail" : "pass", lines };
}

function countOccur(hay: string, needle: string): number {
  let k = 0;
  let at = hay.indexOf(needle);
  while (at >= 0) { k++; at = hay.indexOf(needle, at + 1); }
  return k;
}

function wordIn(text: string, w: string): boolean {
  return new RegExp("(^|[^A-Za-z0-9_])" + w + "($|[^A-Za-z0-9_])", "m").test(text);
}

interface X6Result extends ItemResult { backend: TlcBackend | null; missing: boolean }

async function runX6(root: string, probe: ProbeEnv, tlcTimeoutSec: number): Promise<X6Result> {
  const tlaDir = join(root, TLA_REL);
  const tlaFiles = existsSync(tlaDir) ? readdirSync(tlaDir).filter((f) => f.endsWith(".tla")) : [];
  if (tlaFiles.length === 0) return { status: "skip", lines: [TLA_REL + "/*.tla 不存在：跳过（未探测 TLC 后端）"], backend: null, missing: false };
  const det = detectTlcBackend(root, probe);
  if (det.backend === null) {
    return { status: "fail", lines: det.error !== undefined ? [det.error, ...tlcMissingHelp(det.tried).slice(1)] : tlcMissingHelp(det.tried), backend: null, missing: true };
  }
  const backend = det.backend;
  const xmxEnv = probe.env["JENNY_TLC_XMX"];
  const xmx = xmxEnv !== undefined && xmxEnv !== "" ? xmxEnv : "1g";
  const lines: string[] = [backend.kind === "native" ? "后端：原生 tlc " + backend.bin + "（" + backend.source + "）" : "后端：JVM " + backend.java + " + " + backend.jar + "（" + backend.source + "，-Xmx" + xmx + "）"];
  const fail = (more: string[]): X6Result => ({ status: "fail", lines: [...lines, ...more], backend, missing: false });

  // 清单与静态校验（任何一条不过都不跑 TLC）
  const m = readManifest(root);
  if (!m.present) return fail([MANIFEST_REL + " 不存在：有 .tla 模型就必须登记基准模型与撤回变异清单（格式见 tools/README.md 与 formal/README.md）"]);
  if (m.manifest === null) return fail([MANIFEST_REL + " 不合法：", ...capList(m.errors)]);
  const man = m.manifest;
  const errs: string[] = [];
  const read = (rel: string): string | null => { const p = join(tlaDir, rel); return existsSync(p) ? readFileSync(p, "utf8") : null; };
  const registeredCfg = new Set<string>([...man.models.map((x) => x.cfg), ...man.auxiliary.map((x) => x.cfg)]);
  for (const cfg of walk(tlaDir, (r) => r.endsWith(".cfg"), skipDotAndBuild)) {
    if (!registeredCfg.has(cfg)) errs.push(TLA_REL + "/" + cfg + " 未登记：既不是任何模型的 cfg，也不在 auxiliary 里");
  }
  for (const a of man.auxiliary) if (read(a.cfg) === null) errs.push("auxiliary 登记的 " + TLA_REL + "/" + a.cfg + " 不存在");
  for (const md of man.models) {
    const specTxt = read(md.spec);
    const cfgTxt = read(md.cfg);
    if (specTxt === null) errs.push("模型 " + md.spec + " 不存在");
    if (cfgTxt === null) errs.push("模型 cfg " + md.cfg + " 不存在");
    for (const mu of md.mutations) {
      const ft = read(mu.file);
      if (ft === null) { errs.push("变异 " + mu.id + "：目标文件 " + mu.file + " 不存在"); continue; }
      const k = countOccur(ft, mu.find);
      if (k !== 1) errs.push("变异 " + mu.id + "：替换锚点在 " + mu.file + " 中出现 " + k + " 次（必须恰好 1 次）：" + JSON.stringify(mu.find));
      if (cfgTxt !== null) for (const inv of mu.expectInvariant) if (!wordIn(cfgTxt, inv)) errs.push("变异 " + mu.id + "：预期不变量 " + inv + " 没有出现在模型 cfg " + md.cfg + " 里");
    }
  }
  if (errs.length > 0) return fail(["清单校验未通过（未运行 TLC）：", ...capList(errs), ...unknownVectors(root, man)]);
  const unk = unknownVectors(root, man);

  const timeoutMs = tlcTimeoutSec * 1000;
  const tmp = mkdtempSync(join(tmpdir(), "jenny_formal_x6_"));
  let bad = false;
  try {
    const copy = (name: string): string => {
      const d = join(tmp, name);
      cpSync(tlaDir, d, { recursive: true, filter: (src) => !src.slice(tlaDir.length).split(/[\\/]/).some((s) => s.startsWith(".") || s === "states") });
      return d;
    };
    let runNo = 0;
    const tlc = async (cwd: string, md: TlaModel): Promise<ProcResult> => {
      runNo++;
      const inv = tlcInvocation(backend, ["-workers", "1", "-metadir", join(tmp, "meta_" + runNo), "-config", md.cfg, md.spec], xmx);
      return runProc(inv.cmd, inv.args, { cwd, env: probe.env, timeoutMs });
    };
    const base = copy("base");
    for (const md of man.models) {
      const r = await tlc(base, md);
      const label = "基准 " + md.spec + " / " + md.cfg;
      if (r.timedOut || r.spawnError !== undefined) { bad = true; lines.push(...procFail(label + " TLC", r, timeoutMs)); continue; }
      if (r.code === 0 && r.all.includes("No error has been found")) lines.push(label + "：0 违例（" + secs(r.ms) + "）");
      else { bad = true; lines.push(label + "：未通过（TLC 退出码 " + r.code + "；基准模型必须退出码 0 且输出 No error has been found）", ...tail(r.all, 10)); }
    }
    for (const md of man.models) {
      for (const mu of md.mutations) {
        const d = copy("mut_" + mu.id);
        const fp = join(d, mu.file);
        const src = readFileSync(fp, "utf8");
        const at = src.indexOf(mu.find);
        writeFileSync(fp, src.slice(0, at) + mu.replace + src.slice(at + mu.find.length));
        const r = await tlc(d, md);
        const label = "变异 " + mu.id + "（" + mu.file + "）";
        if (r.timedOut || r.spawnError !== undefined) { bad = true; lines.push(...procFail(label + " TLC", r, timeoutMs)); continue; }
        const violated = [...r.all.matchAll(/Invariant (\S+) is violated/g)].map((x) => x[1]!);
        const hit = violated.find((v) => mu.expectInvariant.includes(v));
        if (hit !== undefined) lines.push(label + "：被杀（Invariant " + hit + " is violated，" + secs(r.ms) + "）");
        else {
          bad = true;
          lines.push(label + "：存活——未触发预期不变量 " + mu.expectInvariant.join(" / ") + " 的违例" +
            (violated.length > 0 ? "（实际报的是 " + violated.join("、") + "）" : "（TLC 退出码 " + r.code + "）") + "；不变量有空洞或变异无效", ...tail(r.all, 6));
        }
      }
    }
    for (const ve of man.vectorExports) {
      const argv = ve.argv[0] === "node" ? [process.execPath, ...ve.argv.slice(1)] : [...ve.argv];
      const rel = VECTORS_REL + "/" + ve.vector;
      const r = await runProc(argv[0]!, argv.slice(1), { cwd: root, env: probe.env, timeoutMs: EXPORT_TIMEOUT_MS });
      if (procBad(r)) { bad = true; lines.push(...procFail("向量导出 " + ve.argv.join(" "), r, EXPORT_TIMEOUT_MS)); continue; }
      const abs = join(root, rel);
      if (!existsSync(abs)) { bad = true; lines.push(rel + " 不存在；运行 node tools/formal_check.ts sync 生成"); continue; }
      const cur = readFileSync(abs);
      if (!cur.equals(r.stdout)) { bad = true; lines.push(rel + " 与 " + ve.argv.join(" ") + " 的输出不一致（首个差异在字节 " + firstDiff(cur, r.stdout) + "）；改了生成源请运行 node tools/formal_check.ts sync，不要手改向量"); }
      else lines.push(rel + " 与 " + ve.argv.join(" ") + " 逐字节一致");
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (unk.length > 0) { bad = true; lines.push(...unk); }
  return { status: bad ? "fail" : "pass", lines, backend, missing: false };
}

// ---------------------------------------------------------------------------
// check / sync
// ---------------------------------------------------------------------------

function lakeCtx(root: string, lake: string, probe: ProbeEnv): LakeCtx {
  const sepc = probe.platform === "win32" ? ";" : ":";
  const env: Record<string, string | undefined> = { ...probe.env };
  const old = probe.env["PATH"];
  env["PATH"] = dirname(lake) + (old !== undefined && old !== "" ? sepc + old : "");
  return { lake, cwd: join(root, FORMAL), env };
}

export async function runFormalCheck(o: { root: string; mode: FormalMode; probe?: ProbeEnv; tlcTimeoutSec?: number; log?: (s: string) => void }): Promise<FormalCheckReport> {
  const t0 = Date.now();
  if (!Object.prototype.hasOwnProperty.call(MODE_CHECKS, o.mode)) throw new Error("formal_check：未知模式 " + String(o.mode));
  const ids = MODE_CHECKS[o.mode];
  const probe = o.probe ?? realProbeEnv();
  const root = resolve(o.root);
  const log = o.log ?? ((): void => {});
  const tlcTimeoutSec = o.tlcTimeoutSec ?? DEFAULT_TLC_TIMEOUT_SEC;
  const checks: FormalCheckItem[] = [];
  const envMissing: ("lake" | "tlc")[] = [];
  let lakePath: string | null = null;
  let tlcBackend: TlcBackend | null = null;

  const emit = (id: FormalCheckId, r: ItemResult, ms: number): void => {
    const it: FormalCheckItem = { id, name: CHECK_NAMES[id], status: r.status, lines: r.lines, durationMs: ms };
    checks.push(it);
    log("[" + it.status.toUpperCase() + "] " + id + " " + it.name);
    for (const l of it.lines) log("      " + l);
  };
  const timed = async (id: FormalCheckId, f: () => ItemResult | Promise<ItemResult>): Promise<ItemResult> => {
    const s = Date.now();
    const r = await f();
    emit(id, r, Date.now() - s);
    return r;
  };

  if (ids.includes("X1")) await timed("X1", () => runX1(root));
  const leanIds = (["X2", "X3", "X4", "X5"] as const).filter((x) => ids.includes(x));
  if (leanIds.length > 0) {
    const det = detectLake(probe);
    if (det.lake === null) {
      envMissing.push("lake");
      for (const id of leanIds) emit(id, { status: "fail", lines: id === "X2" ? lakeMissingHelp(det.tried) : ["未找到 lake，未执行（配置说明见 X2）"] }, 0);
    } else {
      lakePath = det.lake;
      const c = lakeCtx(root, det.lake, probe);
      const x2 = await timed("X2", () => runX2(c));
      if (x2.status !== "pass") {
        for (const id of leanIds.filter((x) => x !== "X2")) emit(id, { status: "fail", lines: ["前置 X2 未通过，未执行"] }, 0);
      } else {
        if (ids.includes("X3")) await timed("X3", () => runX3(c));
        if (ids.includes("X4")) await timed("X4", () => runX4(root, c));
        if (ids.includes("X5")) await timed("X5", () => runX5(root, c));
      }
    }
  }
  if (ids.includes("X6")) {
    const s = Date.now();
    const r = await runX6(root, probe, tlcTimeoutSec);
    if (r.missing) envMissing.push("tlc");
    tlcBackend = r.backend;
    emit("X6", r, Date.now() - s);
  }

  const ok = checks.every((c) => c.status !== "fail");
  const failed = checks.filter((c) => c.status === "fail").map((c) => c.id);
  log(ok ? "formal_check 结果：全部通过" :
    "formal_check 结果：退出码 1：" + failed.join("、") + " 未通过" + (envMissing.length > 0 ? "；缺工具 " + envMissing.join("、") : ""));
  return {
    schemaVersion: 1,
    tool: "formal_check",
    command: "check",
    mode: o.mode,
    root,
    exitCode: ok ? 0 : 1,
    ok,
    envMissing,
    backends: { lake: lakePath, tlc: tlcBackend },
    checks,
    durationMs: Date.now() - t0,
  };
}

/** 重新生成派生向量（默认 all = Lean + TLA；--mode lean 仅导出 Lean 向量；--mode tla 仅导出 mutations.json 的 vectorExports）；导出命令退出码 0 才写文件。返回 0 / 1 */
export async function runFormalSync(o: { root: string; mode?: FormalSyncMode; probe?: ProbeEnv; log?: (s: string) => void }): Promise<number> {
  const mode: FormalSyncMode = o.mode ?? "all";
  if (mode !== "all" && mode !== "lean" && mode !== "tla") throw new Error("formal_check sync：未知模式 " + String(mode));
  const probe = o.probe ?? realProbeEnv();
  const root = resolve(o.root);
  const log = o.log ?? ((): void => {});
  let rc = 0;
  const write = (rel: string, data: Buffer): void => {
    const abs = join(root, rel);
    const same = existsSync(abs) && readFileSync(abs).equals(data);
    if (!same) { mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, data); }
    log("[sync] " + rel + "：" + (same ? "无变化" : "已更新（" + data.length + " 字节）"));
  };
  if (mode === "all" || mode === "lean") {
    const det = detectLake(probe);
    if (det.lake === null) {
      rc = 1;
      for (const l of lakeMissingHelp(det.tried)) log("[sync] " + l);
    } else {
      const c = lakeCtx(root, det.lake, probe);
      const b = await runProc(c.lake, ["build"], { cwd: c.cwd, env: c.env, timeoutMs: LAKE_TIMEOUT_MS });
      if (procBad(b)) {
        rc = 1;
        for (const l of procFail("lake build", b, LAKE_TIMEOUT_MS)) log("[sync] " + l);
      } else {
        for (const ex of LEAN_VECTOR_EXPORTS) {
          const r = await runProc(c.lake, ex.lakeArgs, { cwd: c.cwd, env: c.env, timeoutMs: EXPORT_TIMEOUT_MS });
          if (procBad(r)) { rc = 1; for (const l of procFail("lake " + ex.lakeArgs.join(" "), r, EXPORT_TIMEOUT_MS)) log("[sync] " + l); continue; }
          write(VECTORS_REL + "/" + ex.vector, r.stdout);
        }
      }
    }
  }
  if (mode === "all" || mode === "tla") {
    const m = readManifest(root);
    if (m.present && m.manifest === null) {
      rc = 1;
      log("[sync] " + MANIFEST_REL + " 不合法，跳过 TLA 侧向量：");
      for (const e of m.errors) log("[sync]   " + e);
    }
    for (const ve of m.manifest?.vectorExports ?? []) {
      const argv = ve.argv[0] === "node" ? [process.execPath, ...ve.argv.slice(1)] : [...ve.argv];
      const r = await runProc(argv[0]!, argv.slice(1), { cwd: root, env: probe.env, timeoutMs: EXPORT_TIMEOUT_MS });
      if (procBad(r)) { rc = 1; for (const l of procFail("向量导出 " + ve.argv.join(" "), r, EXPORT_TIMEOUT_MS)) log("[sync] " + l); continue; }
      write(VECTORS_REL + "/" + ve.vector, r.stdout);
    }
  }
  log(rc === 0 ? "formal_check sync 结果：全部完成" : "formal_check sync 结果：退出码 1");
  return rc;
}

// ---------------------------------------------------------------------------
// 命令行
// ---------------------------------------------------------------------------

const USAGE = [
  "用法：node tools/formal_check.ts [check] [--mode all|lean|tla|static] [--json <out>] [--root <dir>] [--tlc-timeout <sec>]",
  "      node tools/formal_check.ts sync [--mode all|lean|tla] [--root <dir>]",
].join("\n");

async function main(argv: string[]): Promise<number> {
  const bad = (msg: string): number => { console.error("formal_check：" + msg + "\n" + USAGE); return 1; };
  let sub = "check";
  let i = 0;
  if (argv[0] !== undefined && !argv[0].startsWith("-")) { sub = argv[0]; i = 1; }
  if (sub !== "check" && sub !== "sync") return bad("未知子命令 " + sub);
  let mode: FormalMode = "all";
  let syncMode: FormalSyncMode = "all";
  let json: string | null = null;
  let root = resolve(import.meta.dirname, "..");
  let tlcTimeoutSec = DEFAULT_TLC_TIMEOUT_SEC;
  for (; i < argv.length; i++) {
    const a = argv[i]!;
    const val = (): string | null => { const v = argv[i + 1]; if (v === undefined) return null; i++; return v; };
    if (a === "-h" || a === "--help") { console.log(USAGE); return 0; }
    if (a === "--root") { const v = val(); if (v === null) return bad("--root 需要参数"); root = resolve(v); continue; }
    if (sub === "sync") {
      if (a === "--mode") {
        const v = val();
        if (v !== "all" && v !== "lean" && v !== "tla") return bad("sync --mode 只能是 all|lean|tla（实际 " + String(v) + "）");
        syncMode = v;
        continue;
      }
      return bad("sync 不认识参数 " + a);
    }
    if (a === "--mode") {
      const v = val();
      if (v === null || !Object.prototype.hasOwnProperty.call(MODE_CHECKS, v)) return bad("--mode 只能是 all|lean|tla|static（实际 " + String(v) + "）");
      mode = v as FormalMode;
    } else if (a === "--json") {
      const v = val();
      if (v === null) return bad("--json 需要参数");
      json = resolve(v);
    } else if (a === "--tlc-timeout") {
      const v = val();
      const n = v === null ? NaN : Number(v);
      if (!Number.isFinite(n) || n <= 0) return bad("--tlc-timeout 需要正数秒数");
      tlcTimeoutSec = n;
    } else return bad("未知参数 " + a);
  }
  if (sub === "sync") return runFormalSync({ root, mode: syncMode, log: (s) => console.log(s) });
  const rep = await runFormalCheck({ root, mode, tlcTimeoutSec, log: (s) => console.log(s) });
  if (json !== null) {
    try {
      mkdirSync(dirname(json), { recursive: true });
      writeFileSync(json, JSON.stringify(rep, null, 2) + "\n");
    } catch (e) {
      console.error("formal_check：写 --json 报告失败：" + String(e));
      return 1;
    }
  }
  return rep.exitCode;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
