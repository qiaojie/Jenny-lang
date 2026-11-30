// ============================================================================
// tools/bound_entry_guard —— P-32 约束展开唯一入口常驻守卫（E40）
//
// 静态扫描 compiler/src/sema/、compiler/src/verify/、compiler/src/backend/ 与
// compiler/src/frontend/blueprint_signature.ts 中所有直接读取
// bounds / unionBounds / boundTargets 的写法（含成员访问、字符串键与解构），
// 除唯一入口 sema/bound_alias.ts 及按“文件 + 函数名”登记的豁免外一律报错，
// 防止新增或遗漏读取点绕过约束别名展开。
// ============================================================================

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const compilerRoot = resolve(here, "..");
const srcRoot = join(compilerRoot, "src");

interface Exemption {
  readonly relPath: string;
  readonly fnName: string;
  readonly reason: string;
}

const EXEMPTIONS: readonly Exemption[] = [
  {
    relPath: "src/sema/bound_alias.ts",
    fnName: "*",
    reason: "P-32 约束分类与展开唯一真值入口",
  },
  {
    relPath: "src/backend/js/gen.ts",
    fnName: "effectiveTypeParams",
    reason: "合并配对 .jni / .jn 的 TypeParam AST 字段，不求约束语义集合",
  },
  {
    relPath: "src/verify/decl_check/bounds.ts",
    fnName: "walkTypes",
    reason: "按 AST 子字段名区分约束位/别名右侧与值类型位，不求约束语义集合",
  },
  {
    relPath: "src/sema/builtin_index.ts",
    fnName: "extractBounds",
    reason: "读取冻结内建蓝图 AST 原始类型形参约束构建 BASE_BUILTIN_INDEX（内建蓝图禁止约束别名）",
  },
  {
    relPath: "src/sema/builtin_index.ts",
    fnName: "remapHost",
    reason: "buildBaseBuiltinIndex 主体（紧随局部 remapHost 箭头后）读取内建 TraitDecl.supertraits 构建 BASE_BUILTIN_INDEX.traitSupertraits，供 sema/bound_alias.ts 消费",
  },
  {
    relPath: "src/sema/builtin_sync.ts",
    fnName: "parseBuiltinRegistry",
    reason: "解构 Markdown 表格单元解析结果 parseTypeParamsCell().bounds，非 AST 约束读取",
  },
  {
    relPath: "src/sema/builtin_sync.ts",
    fnName: "lookupDocRow",
    reason: "builtin-sync 解析内建蓝图（紧随局部 lookupDocRow 箭头后）校验并禁止内建蓝图使用 TypeAliasDecl.boundTargets（P-32）",
  },
  {
    relPath: "src/sema/builtin_sync.ts",
    fnName: "recordMethodFromAst",
    reason: "builtin-sync 生成期读取冻结内建蓝图原始 tp.bounds（内建蓝图禁止约束别名）",
  },
];

function collectTsFiles(dir: string, acc: string[]): void {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) collectTsFiles(p, acc);
    else if (name.endsWith(".ts") && !name.endsWith(".gen.ts")) acc.push(p);
  }
}

function stripCommentsPreserveLines(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, "");
}

const PATTERNS: readonly { readonly label: string; readonly re: RegExp }[] = [
  { label: "成员访问", re: /\.(?:bounds|unionBounds|boundTargets|supertraits)\b/g },
  { label: "字符串键", re: /["'](?:bounds|unionBounds|boundTargets|supertraits)["']/g },
  { label: "解构绑定", re: /(?:const|let|var)\s*\{[^}\n]*\b(?:bounds|unionBounds|boundTargets|supertraits)\b[^}\n]*\}\s*=/g },
  { label: "参数解构", re: /\(\s*\{[^}\n]*\b(?:bounds|unionBounds|boundTargets|supertraits)\b(?!\s*:\s*(?:\[|null|undefined))[^}\n]*\}\s*(?::[^)]*)?\)\s*(?::[^=]+)?=>/g },
];

const JS_KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "else", "return", "try", "do"]);

/** 向上查找最近的封闭函数/方法名（按文件 + 函数名匹配豁免，不依赖行号） */
function enclosingFnName(lines: readonly string[], lineIdx: number): string {
  const fnRe = /(?:(?:export\s+)?(?:async\s+)?function\s+(\w+)|(?:private|public|protected)\s+(?:async\s+)?(\w+)\s*\(|(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(\s*(?:$|\w+\s*:))/;
  for (let i = lineIdx; i >= 0; i--) {
    const m = lines[i]!.match(fnRe);
    if (m) {
      const name = m[1] ?? m[2] ?? m[3] ?? "";
      if (name !== "" && !JS_KEYWORDS.has(name)) return name;
    }
  }
  return "<top>";
}

const targets: string[] = [];
collectTsFiles(join(srcRoot, "sema"), targets);
collectTsFiles(join(srcRoot, "verify"), targets);
collectTsFiles(join(srcRoot, "backend"), targets);
targets.push(join(srcRoot, "frontend", "blueprint_signature.ts"));
targets.sort();

const violations: string[] = [];
let matchedExempt = 0;

for (const file of targets) {
  const rel = relative(compilerRoot, file).replace(/\\/g, "/");
  if (EXEMPTIONS.some((e) => e.relPath === rel && e.fnName === "*")) continue;
  const cleaned = stripCommentsPreserveLines(readFileSync(file, "utf8"));
  const lines = cleaned.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    for (const pat of PATTERNS) {
      pat.re.lastIndex = 0;
      const m = pat.re.exec(line);
      if (!m) continue;
      const fn = enclosingFnName(lines, i);
      const ex = EXEMPTIONS.find((e) => e.relPath === rel && e.fnName === fn);
      if (ex !== undefined) {
        matchedExempt++;
      } else {
        violations.push(`${rel}:${i + 1}（${fn}）[${pat.label}]：${line.trim()}`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`bound_entry_guard：发现 ${violations.length} 处绕过 sema/bound_alias.ts 的直接约束读取：`);
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`bound_entry_guard：扫描 ${targets.length} 个文件，0 处未登记绕过（豁免 ${EXEMPTIONS.length} 项，命中 ${matchedExempt} 行）。`);
