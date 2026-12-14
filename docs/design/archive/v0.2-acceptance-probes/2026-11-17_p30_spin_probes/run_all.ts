// 用法：node docs/tests/2026-11-17_p30_spin_probes/run_all.ts
// 对 docs/tests/2026-11-17_p30_spin_probes/ 下每个 .jn 探针：
// 1. 运行编译器前端 + 检查器（checkerVerdict 及 checkModule 详情），打印 verdict、诊断码、告警及具体诊断消息；
// 2. 对含 `// run: f1 ...` 的探针，分别测试默认（仅 accepted 运行）与强行进入 jrt 后端（load + runOne）的实测表现。
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const cdir = join(repoRoot, "compiler");

const run = await import(pathToFileURL(join(cdir, "src/backend/js/run.ts")).href);
const corpus = await import(pathToFileURL(join(cdir, "src/backend/js/corpus.ts")).href);
const oc = await import(pathToFileURL(join(cdir, "src/sema/check.ts")).href);

function splitVirtualFiles(src: string, defaultName: string): { name: string; text: string }[] {
  const lines = src.split(/\r?\n/);
  const files: { name: string; text: string }[] = [];
  let curName: string | null = null;
  let buf: string[] = [];
  for (const line of lines) {
    const m = line.match(/^\/\/\s*---\s*([^\s-]+)\s*---\s*$/);
    if (m) {
      if (curName !== null) files.push({ name: curName, text: buf.join("\n") });
      curName = m[1];
      buf = [];
    } else {
      buf.push(line);
    }
  }
  if (curName !== null) {
    files.push({ name: curName, text: buf.join("\n") });
    return files;
  }
  return [{ name: defaultName, text: src }];
}

const show = (x: any, d = 0): string => {
  if (x === null) return "null";
  if (typeof x === "bigint" || typeof x === "number" || typeof x === "boolean") return String(x);
  if (typeof x !== "object") return String(x);
  if (d > 4) return "…";
  switch (x.k) {
    case "int": return String(x.v);
    case "res": return (x.ok ? "ok(" : "err(") + show(x.v, d + 1) + ")";
    case "enum": return x.t + "." + x.v + (x.p?.length ? "(" + x.p.map((y: any) => show(y, d + 1)).join(", ") + ")" : "");
    case "rec": return x.t + "{" + Object.entries(x.f).map(([k, v]) => k + ": " + show(v, d + 1)).join(", ") + "}";
    case "vec": return "vec";
    case "str": return "str";
    case "char": return "char";
    default: return String(x.k);
  }
};

const outLines: string[] = [];
const emit = (s: string) => {
  console.log(s);
  outLines.push(s);
};

emit(`# P-30 (@spin 编译期元编程) 现状探针实测结果`);
emit(`# 命令：node docs/tests/2026-11-17_p30_spin_probes/run_all.ts`);
emit(``);

const jnFiles = readdirSync(here).filter((n) => n.endsWith(".jn")).sort();

for (const f of jnFiles) {
  const src = readFileSync(join(here, f), "utf8");
  const vfiles = splitVirtualFiles(src, f);
  let v: any;
  try {
    v = corpus.checkerVerdict({ id: f, corpus: "spec_corpus", files: vfiles, knownGap: false });
  } catch (e) {
    emit(`== ${f}  检查器：内部错误 ${(e as Error).name}：${String((e as Error).message).slice(0, 220)}`);
    continue;
  }
  emit(`== ${f}  检查器：${v.verdict} [${v.codes.join(",")}]${v.warnings?.length ? " 告警 [" + v.warnings.join(",") + "]" : ""}`);
  for (const vf of vfiles) {
    const p = run.parseSource(vf.text, vf.name);
    for (const pe of p.parseErrors) {
      emit(`   parse: ${pe}`);
    }
    for (const inp of p.inputs) {
      const stem = vf.name.replace(/.*[\\/]/, "").replace(/\.(jn|jni)$/, "");
      const diags = oc.checkModule(inp.ast, [], stem, null);
      for (const d of diags) {
        emit(`   sema: [${d.code}] ${vf.name}:${d.span.startLine} ${d.message}`);
      }
    }
  }
  const m = src.match(/^\/\/ run: (.*)$/m);
  if (!m) {
    emit(``);
    continue;
  }
  const fns = m[1].trim().split(/\s+/);
  const { inputs, parseErrors } = run.parseSource(src, f);
  if (parseErrors.length) {
    emit(`   jrt: 解析失败，不运行`);
    emit(``);
    continue;
  }
  let ld: any;
  try {
    ld = run.load(inputs);
  } catch (e) {
    emit(`   jrt load 异常：${String((e as Error).message).slice(0, 200)}`);
    emit(``);
    continue;
  }
  if (ld.unsupported.length) {
    emit(`   jrt codegen UNSUPPORTED: ${JSON.stringify(ld.unsupported)}`);
  }
  for (const fn of fns) {
    if (v.verdict !== "accepted") {
      emit(`   jrt (${fn}): 检查器未放行 (${v.verdict})；强行进入后端结果：${ld.unsupported.length ? "UNSUPPORTED (" + ld.unsupported.join("; ") + ")" : "已生成"}`);
      if (ld.unsupported.length) continue;
    }
    const fnv = ld.fns[fn];
    if (!fnv) {
      emit(`   jrt (${fn}): 未找到导出函数`);
      continue;
    }
    let val = "?";
    const o = run.runOne(ld, fn, () => {
      const r = fnv();
      val = show(r);
      return r;
    });
    emit(`   jrt (${fn}): ${o.kind} = ${val}${o.detail ? " (" + String(o.detail).slice(0, 160) + ")" : ""}`);
  }
  emit(``);
}

writeFileSync(join(here, "results_current.txt"), outLines.join("\n") + "\n", "utf8");
