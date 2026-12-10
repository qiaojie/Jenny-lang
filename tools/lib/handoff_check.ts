// ============================================================================
// handoff_check —— 交接单机械自查（T-20261209-v0-2-friction）
//
// 起因：2026-12-02 以后约 20 条流程摩擦出在交接单引用不存在的路径 / 符号 / 诊断名、
// 或沿用 `--base origin/develop` 等过时口径（汇总见 docs/log/tasks/T-20261209-v0-2-friction.md §1）。
// 这里只查能机械判定的三类，其余靠起草自查清单（docs/rules/agent_collaboration.md §4）：
//   path          行内代码里的仓库路径在仓库根与 compiler/ 下都不存在
//   diag          诊断全名（E0348_INVALID_LVALUE 形态）不在 compiler/src/diagnostics/registry.gen.ts
//   retired-diag  诊断全名是退役名
//   base          写了 --base origin/develop（编排只合入本地 develop，应写 --base develop）
// 豁免：围栏代码块里只查 base；同一行写了“新建 / 新增 / 生成 …”的路径不查（要新建的文件本来就不存在）；
// 含占位符（<…>、*、{…}、YYYY 等）的路径不查。
// 纯函数，零顶层副作用；CLI 入口见 tools/handoff_check.ts，编排器 validate 预警复用 checkHandoffText。
// ============================================================================

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type HandoffFindingKind = "path" | "diag" | "retired-diag" | "base";

export interface HandoffFinding {
  /** 1 起算的行号 */
  readonly line: number;
  readonly kind: HandoffFindingKind;
  readonly token: string;
  readonly message: string;
}

export interface DiagNameSets {
  readonly current: ReadonlySet<string>;
  readonly retired: ReadonlySet<string>;
}

export interface HandoffCheckOptions {
  /** 仓库相对路径是否存在（文件或目录） */
  readonly exists: (rel: string) => boolean;
  /** 不给时不查诊断名 */
  readonly diag?: DiagNameSets;
  /** 本单任务 ID：含该 ID 的路径（本单任务日志、探针目录等待建产物）不查 */
  readonly taskId?: string;
}

export const HANDOFF_PATH_ROOTS: readonly string[] = ["compiler/", "tools/", "docs/", "library/", "runtime/", "formal/", "benchmarks/"];
/** 同一行出现这些词时，路径可能是本单要新建的产物，不查存在性 */
export const HANDOFF_CREATE_HINT = /新建|新增|创建|新开|落盘|写到|写入|写进|输出到|生成|产出|拆出|迁至|迁到|移到|移入|改名|重命名|另立|起草|建分支|建立/;
const PLACEHOLDER = /[<>*{}$]|YYYY|MMDD|xxx|XXX|…|\.\.\./;
const DIAG_RE = /(?<![A-Za-z0-9_])([EW]\d{4}_[A-Z][A-Z0-9_]*)(?![A-Za-z0-9_])/g;
const BASE_RE = /--base[ =]origin\/develop\b/;

/** 从 registry.gen.ts 文本读出现行全名（含变体名）与退役名 */
export function parseDiagRegistry(text: string): DiagNameSets {
  const current = new Set<string>();
  const retired = new Set<string>();
  for (const m of text.matchAll(/fullName:\s*"([EW]\d{4}_[A-Z0-9_]+)"/g)) current.add(m[1]!);
  const block = (name: string): string => {
    const i = text.indexOf("export const " + name);
    if (i < 0) return "";
    const j = text.indexOf("};", i);
    return text.slice(i, j < 0 ? undefined : j);
  };
  for (const m of block("VARIANT_NAMES").matchAll(/^\s*([EW]\d{4}_[A-Z0-9_]+)\s*:/gm)) current.add(m[1]!);
  for (const m of block("RETIRED_NAMES").matchAll(/^\s*([EW]\d{4}_[A-Z0-9_]+)\s*:/gm)) retired.add(m[1]!);
  return { current, retired };
}

export function loadDiagRegistry(root: string): DiagNameSets | undefined {
  const p = join(root, "compiler", "src", "diagnostics", "registry.gen.ts");
  if (!existsSync(p)) return undefined;
  return parseDiagRegistry(readFileSync(p, "utf8"));
}

/** 交接单里路径的三种基准：仓库根、compiler/（cd compiler 之后的 tools/regress.ts）、docs/design/specs/（runtime/04 这类卷号简写） */
export const HANDOFF_PATH_BASES: readonly string[] = ["", "compiler/", "docs/design/specs/"];
/** 不带扩展名的模块 / 源文件路径（library/std/cmp/mod、runtime/c99/rt_stack）按这些扩展名补全 */
const MODULE_EXTS: readonly string[] = [".jni", ".jn", ".c", ".h", ".ts", ".md", ".py"];

/** 路径存在：任一基准下是文件或目录；不带扩展名时按常见扩展名或“<名字>_”前缀（卷号简写）补全 */
export function repoPathExists(root: string): (rel: string) => boolean {
  return (rel: string) => {
    for (const b of HANDOFF_PATH_BASES) {
      const abs = join(root, b + rel);
      if (existsSync(abs)) return true;
      const last = rel.slice(rel.lastIndexOf("/") + 1);
      if (last !== "" && !last.includes(".")) {
        if (MODULE_EXTS.some((e) => existsSync(abs + e))) return true;
        const dir = join(root, b + rel.slice(0, rel.lastIndexOf("/") + 1));
        try {
          if (existsSync(dir) && readdirSync(dir).some((n) => n.startsWith(last + "_"))) return true;
        } catch { /* 读不了目录按不存在处理 */ }
      }
    }
    return false;
  };
}

/** 把行内代码里的一个词规整成路径候选；不是仓库路径返回 null */
export function normalizePathToken(raw: string): string | null {
  let t = raw.trim().replace(/^["'(（\[]+/, "").replace(/["'）)\]},，。；;：:、]+$/, "");
  const link = t.indexOf("](");
  if (link >= 0) t = t.slice(0, link);
  if (!HANDOFF_PATH_ROOTS.some((r) => t.startsWith(r))) return null;
  if (PLACEHOLDER.test(t)) return null;
  // 本地构建 / 缓存目录（formal/.lake、.orchestrator/）不入库，不查
  if (t.split("/").some((seg) => seg.startsWith("."))) return null;
  t = t.replace(/#.*$/, "").replace(/:L?\d+(?:[-–~]\d+)?(?:[,，]L?\d+(?:[-–~]\d+)?)*$/, "");
  return t === "" ? null : t;
}

export function checkHandoffText(text: string, opts: HandoffCheckOptions): HandoffFinding[] {
  const out: HandoffFinding[] = [];
  const seen = new Set<string>();
  const push = (f: HandoffFinding): void => {
    const k = f.line + "|" + f.kind + "|" + f.token;
    if (!seen.has(k)) { seen.add(k); out.push(f); }
  };
  const lines = text.split("\n");
  // 围栏按 CommonMark 记完整开围栏（字符与长度）：闭合行须同字符、长度 >= 开围栏且其后只有空白；
  // 反引号开围栏的信息串不得含反引号（否则是行内代码，不是围栏）。四反引号围栏里的三反引号行是内容，不闭合。
  let fence: { readonly ch: string; readonly len: number } | null = null;
  lines.forEach((line, idx) => {
    const ln = idx + 1;
    if (fence === null) {
      const om = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
      if (om !== null && !(om[1]![0] === "`" && om[2]!.includes("`"))) {
        fence = { ch: om[1]![0]!, len: om[1]!.length };
        return;
      }
    } else {
      const cm = /^\s*(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (cm !== null && cm[1]![0] === fence.ch && cm[1]!.length >= fence.len) {
        fence = null;
        return;
      }
    }
    if (BASE_RE.test(line)) push({ line: ln, kind: "base", token: "--base origin/develop", message: "写了 --base origin/develop：编排只合入本地 develop、不推送，应写 --base develop" });
    if (fence !== null) return;
    const creates = HANDOFF_CREATE_HINT.test(line);
    for (const m of line.matchAll(/`([^`\n]+)`/g)) {
      const span = m[1]!;
      if (!creates) {
        for (const word of span.split(/\s+/)) {
          const p = normalizePathToken(word);
          if (p !== null && !(opts.taskId !== undefined && p.includes(opts.taskId)) && !opts.exists(p)) push({ line: ln, kind: "path", token: p, message: "路径不存在（仓库根、compiler/、docs/design/specs/ 下都没有）：" + p });
        }
      }
    }
    if (opts.diag !== undefined) {
      for (const m of line.matchAll(DIAG_RE)) {
        const name = m[1]!;
        if (opts.diag.current.has(name)) continue;
        if (opts.diag.retired.has(name)) push({ line: ln, kind: "retired-diag", token: name, message: "诊断名已退役：" + name + "（现名见 compiler/src/diagnostics/registry.gen.ts）" });
        else push({ line: ln, kind: "diag", token: name, message: "诊断全名不在注册表：" + name });
      }
    }
  });
  return out;
}

/** 从交接单文件名取任务 ID（docs/handoff/T-20261209-xxx.md → T-20261209-xxx） */
export function taskIdOfHandoff(rel: string): string | undefined {
  return /(T-\d{8}-[a-z0-9-]+)\.md$/.exec(rel)?.[1];
}

/** 读文件并检查（root 为仓库根） */
export function checkHandoffFile(root: string, rel: string): HandoffFinding[] {
  const diag = loadDiagRegistry(root);
  const taskId = taskIdOfHandoff(rel);
  return checkHandoffText(readFileSync(join(root, rel), "utf8"), {
    exists: repoPathExists(root),
    ...(diag === undefined ? {} : { diag }),
    ...(taskId === undefined ? {} : { taskId }),
  });
}
