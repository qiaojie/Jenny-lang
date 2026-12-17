// ============================================================================
// tests/c99/p06_2_fmt_interp_tests —— P06-2 StringBuf / FmtWrite / Display /
// pub-only Debug / @std_fmt_sink / f"..." & f`...` 插值双后端端到端回归套件
//
// 既可独立运行：`cd compiler && node tests/c99/p06_2_fmt_interp_tests.ts`
// 亦导出 `runP062FmtInterpTests()` 接入 E49（tests/lower/c99_abi_lower_tests.ts T21）。
// 约束：零模块级可变状态（E37 安全）；不引用 docs/tests/ 目录。
// ============================================================================

import assert from "node:assert/strict";
import { defaultC99TestCacheDir } from "./test_cache.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildC99Binary,
  detectC99Toolchain,
  generateC99Program,
  runC99Binary,
} from "../../src/backend/c99/index.ts";
import { load, runOne } from "../../src/backend/js/run.ts";
import { checkFile, prepareCheckedCoreProgram } from "../../src/check_file.ts";
import { pkgModKeyOf, stampModuleIdentity } from "../../src/core/ast.ts";
import { coreOf } from "../../src/core/lower.ts";
import { lex } from "../../src/frontend/lexer.ts";
import { parseTokens } from "../../src/frontend/rd_parser.ts";
import { STD_PKG_ID, type LoadedModule, type LoadedPackage } from "../../src/module/package.ts";
import { checkModule, checkModuleReport } from "../../src/sema/check.ts";

export interface P062TestSummary {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly elapsedMs: number;
}

function formatCheckDiags(prepared: ReturnType<typeof prepareCheckedCoreProgram>): string {
  const lines: string[] = [];
  for (const r of prepared.checks) {
    for (const fd of r.current.fenceDiags) lines.push(`[fence] ${fd.file}:${fd.line} ${fd.message}`);
    for (const seg of r.current.segs) {
      for (const d of seg.diagnostics) lines.push(`${r.file}:${d.span.startLine}:${d.span.startCol} ${d.code ?? ""} ${d.message}`);
    }
    for (const p of r.paired) lines.push(`${p.diag.span.file}:${p.diag.span.startLine} ${p.diag.code ?? ""} ${p.diag.message}`);
  }
  return lines.join("\n");
}

function unwrapJrtInt(v: unknown): bigint {
  if (typeof v === "bigint") return v;
  if (typeof v === "number") return BigInt(Math.trunc(v));
  if (v !== null && typeof v === "object" && "v" in v && typeof (v as { v: unknown }).v === "bigint") {
    return (v as { v: bigint }).v;
  }
  throw new Error(`无法提取 jrt 整数返回值：${String(v)}`);
}

function runDualInt(
  dir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expected: bigint,
): void {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prepared.totalErrors, 0, `前置 check 报错：\n${formatCheckDiags(prepared)}`);

  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);
  const f = ld.fns[fnName];
  assert.ok(f !== undefined, `jrt 未生成自由函数 ${fnName}`);
  let rv: unknown;
  const out = runOne(ld, fnName, () => {
    rv = f();
    return rv as never;
  });
  assert.equal(out.kind, "pass", `jrt ${fnName} 失败：${out.kind} ${out.detail}`);
  const jrtVal = unwrapJrtInt(rv);
  assert.equal(jrtVal, expected, `jrt ${fnName} 返回 ${jrtVal}，期望 ${expected}`);

  const gen = generateC99Program(
    {
      files: prepared.coreFiles,
      blueprintFiles: prepared.blueprintFiles,
      entryBlueprintFiles: prepared.entryBlueprintFiles,
      entryFile,
      targetPtrBytes: 8,
    },
    { entryMode: { kind: "fn", fnName }, auditAlloc: true },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const build = buildC99Binary(gen, {
    outputPath: join(dir, `bin_${fnName}${exeExt}`),
    cacheDir,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc: true });
  assert.equal(run.exitCode, 0, `C99 ${fnName} 退出码 ${run.exitCode}：stdout=${run.stdout} stderr=${run.stderr}`);
  assert.equal(run.auditLiveAllocs, 0, `C99 ${fnName} 活块泄漏：${run.stderr}`);
  assert.equal(run.stdout.trim(), expected.toString(), `C99 ${fnName} 输出 ${run.stdout.trim()}，期望 ${expected}`);
}

function runDualFault(
  dir: string,
  cacheDir: string,
  entryFile: string,
  fnName: string,
  expectedFault: string,
): void {
  const prepared = prepareCheckedCoreProgram(entryFile, { targetPtrBytes: 8 });
  assert.equal(prepared.totalErrors, 0, `前置 check 报错：\n${formatCheckDiags(prepared)}`);

  const inputs = [
    ...prepared.blueprintFiles.map((ast) => ({ file: ast.span.file, kind: "jni" as const, ast })),
    ...prepared.coreFiles.map((ast) => ({ file: ast.span.file, kind: "jn" as const, ast })),
  ];
  const ld = load(inputs, undefined, prepared.pkg);
  const f = ld.fns[fnName];
  assert.ok(f !== undefined, `jrt 未生成自由函数 ${fnName}`);
  const out = runOne(ld, fnName, () => f() as never);
  assert.equal(out.kind, "fault", `jrt ${fnName} 期望 fault(${expectedFault})，实得 ${out.kind}: ${out.detail}`);
  assert.ok(
    out.detail.includes(expectedFault),
    `jrt ${fnName} 故障名应含 ${expectedFault}，实得：${out.detail}`,
  );

  const gen = generateC99Program(
    {
      files: prepared.coreFiles,
      blueprintFiles: prepared.blueprintFiles,
      entryBlueprintFiles: prepared.entryBlueprintFiles,
      entryFile,
      targetPtrBytes: 8,
    },
    { entryMode: { kind: "all_fns" }, auditAlloc: true },
  );
  const exeExt = process.platform === "win32" ? ".exe" : "";
  const build = buildC99Binary(gen, {
    outputPath: join(dir, `bin_fault_${fnName}${exeExt}`),
    cacheDir,
  });
  const run = runC99Binary(build.binaryPath, { auditAlloc: true });
  assert.ok(
    run.stdout.includes(`${fnName} => fault(${expectedFault})`),
    `C99 ${fnName} 期望 fault(${expectedFault})，实得 stdout=${run.stdout} stderr=${run.stderr}`,
  );
  assert.equal(run.auditLiveAllocs, 0, `C99 ${fnName} 故障拆除应零活块泄漏：${run.stderr}`);
}

/** 构造带内存 mock `std.fmt`（STD_PKG_ID）的包图，供 `@std_fmt_sink` 静态与双后端测试复用；pairedBlueprint=true 时属性仅写在配对 `.jni` 蓝图上 */
function buildMockStdFmtPackage(appCode: string, pairedBlueprint = false): {
  readonly pkg: LoadedPackage;
  readonly appMod: LoadedModule;
  readonly stdMod: LoadedModule;
  readonly stdBpFile: ReturnType<typeof parseTokens>["file"] | null;
} {
  const stdFmtJni = `
module std.fmt

@std_fmt_sink("write")
pub fn write(out: mut dyn FmtWrite, s: str) -> void ! FmtError

@std_fmt_sink("writeln")
pub fn writeln(out: mut dyn FmtWrite, s: str) -> void ! FmtError
`;
  const stdFmtJn = pairedBlueprint
    ? `
module std.fmt

pub fn write(out: mut dyn FmtWrite, s: str) -> void ! FmtError {
  return out.write_str(s)
}

pub fn writeln(out: mut dyn FmtWrite, s: str) -> void ! FmtError {
  out.write_str(s)?
  return out.write_str("\\n")
}
`
    : `
module std.fmt

@std_fmt_sink("write")
pub fn write(out: mut dyn FmtWrite, s: str) -> void ! FmtError {
  return out.write_str(s)
}

@std_fmt_sink("writeln")
pub fn writeln(out: mut dyn FmtWrite, s: str) -> void ! FmtError {
  out.write_str(s)?
  return out.write_str("\\n")
}
`;
  const parseFileMem = (src: string, filePath: string, pkgId: string) => {
    const lx = lex(src, filePath);
    assert.deepEqual(lx.diagnostics, [], `lex 失败：${filePath}`);
    const pr = parseTokens(lx.tokens, filePath);
    assert.deepEqual(pr.diagnostics, [], `parse 失败：${filePath}`);
    const modPath = pr.file.module?.path.join(".") ?? "";
    const pkgModKey = pkgModKeyOf(pkgId, modPath);
    stampModuleIdentity(coreOf(pr.file), pkgId, pkgModKey);
    return { file: pr.file, modPath, pkgModKey };
  };
  const parseMem = (src: string, filePath: string, pkgId: string, bpSrc?: string, bpPath?: string): { mod: LoadedModule; bpFile: ReturnType<typeof parseTokens>["file"] | null } => {
    const implParsed = parseFileMem(src, filePath, pkgId);
    const bpParsed = bpSrc !== undefined && bpPath !== undefined ? parseFileMem(bpSrc, bpPath, pkgId) : null;
    const mod: LoadedModule = {
      path: bpParsed !== null ? bpPath! : filePath,
      ...(bpParsed !== null ? { bpPath: bpPath!, implPath: filePath } : {}),
      module: implParsed.modPath,
      file: bpParsed !== null ? bpParsed.file : implParsed.file,
      implFile: implParsed.file,
      isBlueprint: bpParsed !== null,
      pkgDir: pkgId === STD_PKG_ID ? "/fake_std" : "/fake_app",
      pkgId,
      pkgModKey: implParsed.pkgModKey,
      vis: "pub",
    };
    return { mod, bpFile: bpParsed?.file ?? null };
  };
  const { mod: stdMod, bpFile: stdBpFile } = parseMem(
    stdFmtJn,
    "/fake_std/fmt/mod.jn",
    STD_PKG_ID,
    pairedBlueprint ? stdFmtJni : undefined,
    pairedBlueprint ? "/fake_std/fmt/mod.jni" : undefined,
  );
  const { mod: appMod } = parseMem(appCode, "/fake_app/main.jn", "path:/fake_app");
  const mods = [appMod, stdMod];
  const byMod = new Map(mods.map((m) => [m.module, m]));
  const byKey = new Map(mods.map((m) => [m.pkgModKey, m]));
  const edges = new Map(
    mods.map((m) => [
      m,
      m.file.items
        .filter((it): it is Extract<typeof it, { kind: "ImportDecl" }> => it.kind === "ImportDecl")
        .map((imp) => ({
          decl: imp,
          target: byMod.get(imp.path.join(".")) ?? null,
          stdTag: imp.path[0] === "std" ? (imp.path[1] ?? null) : null,
        })),
    ]),
  );
  const catalogs = new Map([
    [
      STD_PKG_ID,
      {
        pkgId: STD_PKG_ID,
        pkgDir: "/fake_std",
        rawPkgName: "std",
        shortName: "std",
        rootModule: null,
        ownByModPath: new Map([["std.fmt", stdMod]]),
        submodules: new Map([["fmt", stdMod]]),
        depAliases: new Map(),
      },
    ],
    [
      "path:/fake_app",
      {
        pkgId: "path:/fake_app",
        pkgDir: "/fake_app",
        rawPkgName: "app",
        shortName: "app",
        rootModule: appMod,
        ownByModPath: new Map([["app", appMod]]),
        submodules: new Map(),
        depAliases: new Map(),
      },
    ],
  ]);
  const pkg: LoadedPackage = {
    rootDir: "/fake_app",
    entry: appMod,
    modules: mods,
    catalogs,
    moduleByKey: byKey,
    edges,
    cAliases: new Set(),
    grants: new Map([
      ["/fake_app", new Set()],
      ["/fake_std", new Set()],
    ]),
    depGrants: new Map(),
    rootPkgName: "app",
    isManifestLess: true,
    manifestDiags: [],
    pkgNames: new Map([
      ["/fake_app", "app"],
      ["/fake_std", "std"],
    ]),
  };
  return { pkg, appMod, stdMod, stdBpFile };
}

export function runP062FmtInterpTests(quiet = false): P062TestSummary {
  const t0 = Date.now();
  const tc = detectC99Toolchain();
  assert.ok(tc !== null, "未找到 clang/gcc 工具链");

  const dir = mkdtempSync(join(tmpdir(), "jenny-p06-2-"));
  const cacheDir = defaultC99TestCacheDir();
  mkdirSync(cacheDir, { recursive: true });

  const cases: { readonly name: string; readonly run: () => void }[] = [
    {
      name: "T1 StringBuf 全量 API、into_string 收缩冻结（关 G-62）、truncate 单调 is_ascii 与 8 Trait 双端一致",
      run: () => {
        const f = join(dir, "t1_strbuf.jn");
        writeFileSync(
          f,
          `
fn check_bytes_view(sb: StringBuf) -> bool {
  val bs: []u8 = sb.as_bytes()
  return bs.len() == 12 && bs[0] == 104 && sb.byte_at(0) == 104
}

fn check_strbuf() -> i64 {
  var sb: StringBuf = StringBuf.with_capacity(64)
  if sb.len() != 0 || sb.cap() < 64 || !sb.is_empty() { return -1 }
  sb.push_str("hello")
  sb.push_char(' ')
  sb.push_str("世界")
  if sb.len() != 12 { return -3 }

  // 字节切片、byte_at、is_char_boundary 与视图校验
  if !check_bytes_view(sb) { return -4 }
  if sb.is_char_boundary(7) || !sb.is_char_boundary(6) { return -40 }
  if sb.as_str() != "hello 世界" { return -5 }

  // Hash 与 String / str / literal 同字节全等
  val ref_s: String = String.from_str("hello 世界")
  val ref_v: str = ref_s.as_str()
  val ref_l: literal = "hello 世界"
  if sb.hash() != ref_s.hash() || sb.hash() != ref_v.hash() || sb.hash() != ref_l.hash() { return -6 }

  // Eq / Ord / Clone / Default
  val sb2: StringBuf = sb.clone()
  if sb != sb2 || !(sb.cmp(sb2) is Ordering.Equal) { return -7 }
  val empty_sb: StringBuf = StringBuf.default()
  if !empty_sb.is_empty() || !(empty_sb.cmp(sb) is Ordering.Less) { return -8 }

  // truncate：非 UTF-8 边界返回 StrError.InvalidUtf8Boundary；>=len 无操作；0 清空
  val bad_tr: void ! StrError = sb.truncate(7)
  if !(bad_tr is err(StrError.InvalidUtf8Boundary)) { return -9 }
  val ok_tr1: void ! StrError = sb.truncate(5)
  if !(ok_tr1 is ok(_)) || sb.len() != 5 || sb.as_str() != "hello" { return -10 }
  val ok_noop: void ! StrError = sb.truncate(99)
  if !(ok_noop is ok(_)) || sb.len() != 5 { return -12 }
  val ok_tr0: void ! StrError = sb.truncate(0)
  if !(ok_tr0 is ok(_)) || !sb.is_empty() { return -13 }

  // clear 保留容量；shrink_to_fit 收缩容量
  sb.push_str("abc中")
  val cap_before: isize = sb.cap()
  sb.clear()
  if sb.len() != 0 || sb.cap() != cap_before { return -14 }
  sb.push_str("xy")
  sb.shrink_to_fit()
  if sb.cap() != 2 || sb.len() != 2 { return -140 }

  // reserve + into_string 收缩冻结（cap 100+ 收缩至精确 len=7，C99 auditAlloc 校验精确释放尺寸）
  sb.reserve(100)
  if sb.cap() < 100 { return -15 }
  sb.push_str("final")
  val frozen: String = sb.into_string()
  if frozen != "xyfinal" || frozen.len() != 7 { return -16 }
  return 1
}
`,
        );
        runDualInt(dir, cacheDir, f, "check_strbuf", 1n);
      },
    },
    {
      name: "T2 f32/f64 最短往返十进制渲染（0.1f32==\"0.1\"、1.0==\"1\"、-0.0==\"0\"、Infinity/NaN）双端一致",
      run: () => {
        const f = join(dir, "t2_floats.jn");
        writeFileSync(
          f,
          `
fn check_floats() -> i64 {
  val a: f32 = 0.1
  val b: f32 = 1.0
  val c: f32 = -0.0
  val d: f32 = f32.INFINITY
  val e: f32 = -f32.INFINITY
  val n: f32 = f32.NAN
  if a.to_string() != "0.1" { return -1 }
  if b.to_string() != "1" { return -2 }
  if c.to_string() != "0" { return -3 }
  if d.to_string() != "Infinity" { return -4 }
  if e.to_string() != "-Infinity" { return -5 }
  if n.to_string() != "NaN" { return -6 }
  val fa: String = f"{a}|{b}|{c}"
  if fa != "0.1|1|0" { return -7 }

  val x: f64 = 0.1
  val y: f64 = 1.0
  val z: f64 = -0.0
  if x.to_string() != "0.1" { return -8 }
  if y.to_string() != "1" { return -9 }
  if z.to_string() != "0" { return -10 }
  val fx: String = f"{x}|{y}|{z}"
  if fx != "0.1|1|0" { return -11 }
  return 2
}
`,
        );
        runDualInt(dir, cacheDir, f, "check_floats", 2n);
      },
    },
    {
      name: "T3 Display/FmtWrite builtin_default（to_string/write_char）、error/AnyError Display+Debug 与 FORMAT_ERROR_IN_MEMORY",
      run: () => {
        const f = join(dir, "t3_traits_and_fault.jn");
        writeFileSync(
          f,
          `
struct Point {
  pub x: i32,
  pub y: i32,
}

impl Display for Point {
  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError {
    out.write_char('(')?
    self.x.fmt_display(out)?
    out.write_str(", ")?
    self.y.fmt_display(out)?
    return out.write_char(')')
  }
}

struct BoundedSink {
  pub buf: StringBuf,
  pub limit: isize,
}

impl FmtWrite for BoundedSink {
  pub fn write_str(mut self, s: str) -> void ! FmtError {
    if self.buf.len() + s.len() > self.limit {
      raise FmtError.CapacityExceeded
    }
    self.buf.push_str(s)
    return
  }
}

struct BadDisplay { pub v: i32 }

impl Display for BadDisplay {
  pub fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError {
    out.write_str("partial")?
    raise FmtError.SinkFailed
  }
}

error InnerErr { Down = "db down" }
error OuterErr {
  Wrap { parent: AnyError } = "auth failed",
}

fn dbg_of<T: Debug>(x: T) -> String {
  var sb: StringBuf = StringBuf.new()
  val r: void ! FmtError = x.fmt_debug(sb)
  if !(r is ok(_)) { return String.from_str("ERR") }
  return sb.into_string()
}

fn check_traits() -> i64 {
  val p: Point = Point { x: 3, y: 4 }
  // builtin_default to_string() 与插值
  if p.to_string() != "(3, 4)" { return -1 }
  val ps: String = f"p={p}"
  if ps != "p=(3, 4)" { return -2 }

  // BoundedSink：通过 builtin_default write_char 写入并在超限时返回 FmtError.CapacityExceeded
  var sink: BoundedSink = BoundedSink { buf: StringBuf.new(), limit: 4 }
  val r1: void ! FmtError = sink.write_char('a')
  if !(r1 is ok(_)) { return -3 }
  val r2: void ! FmtError = sink.write_str("bcd")
  if !(r2 is ok(_)) { return -4 }
  val r3: void ! FmtError = sink.write_char('e')
  if !(r3 is err(FmtError.CapacityExceeded)) { return -5 }
  if sink.buf.as_str() != "abcd" { return -6 }

  // error / AnyError 自动 Display 与 Debug
  val ie: InnerErr = InnerErr.Down
  val oe: OuterErr = OuterErr.Wrap { parent: ie.to_any_error() }
  val od: String = f"{oe}"
  if od != "auth failed: db down" { return -7 }
  val odbg: String = dbg_of(oe)
  if odbg != "OuterErr.Wrap(\\"auth failed: db down\\")" { return -8 }
  val ae: AnyError = oe.to_any_error()
  val ad: String = f"{ae}"
  if ad != "auth failed: db down" { return -9 }
  val adbg: String = dbg_of(ae)
  if adbg != "OuterErr.Wrap(\\"auth failed: db down\\")" { return -10 }

  // FmtError Display / Debug
  val fe: FmtError = FmtError.CapacityExceeded
  if f"{fe}" != "format buffer capacity exceeded" { return -11 }
  if dbg_of(fe) != "FmtError.CapacityExceeded(\\"format buffer capacity exceeded\\")" { return -12 }
  return 3
}

fn trigger_fmt_fault_to_string() -> i64 {
  val b: BadDisplay = BadDisplay { v: 1 }
  val s: String = b.to_string()
  return s.len()
}

fn trigger_fmt_fault_interp() -> i64 {
  val b: BadDisplay = BadDisplay { v: 2 }
  val s: String = f"prefix={b}"
  return s.len()
}
`,
        );
        runDualInt(dir, cacheDir, f, "check_traits", 3n);
        runDualFault(dir, cacheDir, f, "trigger_fmt_fault_to_string", "FORMAT_ERROR_IN_MEMORY");
        runDualFault(dir, cacheDir, f, "trigger_fmt_fault_interp", "FORMAT_ERROR_IN_MEMORY");
      },
    },
    {
      name: "T4 pub-only Debug 全矩阵（struct/递归 Node/pub&私有 enum/容器/可空/Result/opaque 域/dyn）双端一致",
      run: () => {
        const f = join(dir, "t4_debug_matrix.jn");
        writeFileSync(
          f,
          `
struct EmptyRec {}
struct SecretToken { raw_secret: String }
struct DbConn {
  pub host: String,
  password: String,
  pub port: i32,
}
struct Node {
  pub v: i32,
  pub next: heap? Node,
}
pub enum PubE {
  Empty,
  Pair(i32, bool),
  Rec { a: i32, b: str },
}
enum PrivE {
  Unit,
  Hidden(String),
}
trait Dummy { fn id(self) -> i32 }
struct DImpl { pub x: i32 }
impl Dummy for DImpl { fn id(self) -> i32 { return self.x } }

fn dbg_of<T: Debug>(x: T) -> String {
  var sb: StringBuf = StringBuf.new()
  val r: void ! FmtError = x.fmt_debug(sb)
  if !(r is ok(_)) { return String.from_str("ERR") }
  return sb.into_string()
}

fn dbg_dyn(d: dyn Debug) -> String {
  var sb: StringBuf = StringBuf.new()
  val r: void ! FmtError = d.fmt_debug(sb)
  if !(r is ok(_)) { return String.from_str("ERR") }
  return sb.into_string()
}

fn check_debug_matrix() -> i64 {
  val u: EmptyRec = EmptyRec {}
  if dbg_of(u) != "EmptyRec {}" { return -1 }

  val sec: SecretToken = SecretToken { raw_secret: String.from_str("top-secret-password") }
  if dbg_of(sec) != "SecretToken { .. }" { return -2 }

  val conn: DbConn = DbConn { host: String.from_str("127.0.0.1"), password: String.from_str("p@ss"), port: 5432 }
  if dbg_of(conn) != "DbConn { host: \\"127.0.0.1\\", port: 5432, .. }" { return -3 }

  val n2: heap Node = new heap Node { v: 2, next: null }
  val n1: Node = Node { v: 1, next: own n2 }
  if dbg_of(n1) != "Node { v: 1, next: some(Node { v: 2, next: null }) }" { return -4 }

  val pe0: PubE = PubE.Empty
  val pe1: PubE = PubE.Pair(7, true)
  val pe2: PubE = PubE.Rec { a: 9, b: "hi" }
  if dbg_of(pe0) != "PubE.Empty" { return -5 }
  if dbg_of(pe1) != "PubE.Pair(7, true)" { return -6 }
  if dbg_of(pe2) != "PubE.Rec { a: 9, b: \\"hi\\" }" { return -7 }

  val pr0: PrivE = PrivE.Unit
  val pr1: PrivE = PrivE.Hidden(String.from_str("secret-payload"))
  if dbg_of(pr0) != "PrivE.Unit" { return -8 }
  if dbg_of(pr1) != "PrivE.Hidden(..)" { return -9 }

  // char & str 转义
  if dbg_of('a') != "'a'" { return -10 }
  if dbg_of('\\n') != "'\\\\n'" { return -11 }
  if dbg_of('\\'') != "'\\\\''" { return -12 }
  val s_esc: str = "a\\"b\\nc\\t\\0"
  if dbg_of(s_esc) != "\\"a\\\\\\"b\\\\nc\\\\t\\\\0\\"" { return -13 }

  // 容器、元组、Range、可空、Result、SlotBuf、SlotPut、Ordering、FaultCode
  var v: Vec<i32> = Vec.new()
  v.push(1); v.push(2)
  if dbg_of(v) != "[1, 2]" { return -14 }
  var ib: InlineBuf<i32, 4> = InlineBuf.new()
  ib.push(3); ib.push(4)
  if dbg_of(ib) != "[3, 4]" { return -15 }
  var sbuf: SlotBuf<i32> = SlotBuf.new(4)
  val sp: SlotPut<i32> = sbuf.put(99)
  if dbg_of(sbuf) != "SlotBuf(len=1, cap=4)" { return -16 }
  if dbg_of(sp) != "SlotPut.Placed(0)" { return -17 }
  val tup: (i32, f32, bool) = (1, 0.1, false)
  if dbg_of(tup) != "(1, 0.1, false)" { return -18 }
  val arr: [2]i32 = [10, 20]
  if dbg_of(arr) != "[10, 20]" { return -19 }
  if dbg_of(1..5) != "1..5" { return -20 }
  if dbg_of(1..=5) != "1..=5" { return -21 }
  val opt1: i32? = 42
  val opt0: i32? = null
  if dbg_of(opt1) != "some(42)" || dbg_of(opt0) != "null" { return -22 }
  if dbg_of(Ordering.Greater) != "Ordering.Greater" { return -23 }
  if dbg_of(FaultCode.FormatErrorInMemory) != "FaultCode.FormatErrorInMemory" { return -24 }

  // opaque 域摘要（零地址、不解引用）
  val g: gc i32 = new gc 10
  val gw: gc(weak) i32 = g.weak()
  val gopt: gc? i32 = null
  if dbg_of(g) != "gc(..)" || dbg_of(gw) != "gc(weak)" || dbg_of(gopt) != "null" { return -25 }
  val five: i32 = 5
  val h: handle(own) i32 = new handle five
  val hw: handle i32 = h.weak()
  val hw0: handle i32 = null
  if dbg_of(h) != "handle(own)" || dbg_of(hw) != "handle(weak)" || dbg_of(hw0) != "handle(null)" { return -26 }
  var ar: BumpArena = BumpArena.new(256)
  val ap: arena str = ar.alloc_str("hi")
  val ap0: arena str = null
  if dbg_of(ap) != "arena(..)" || dbg_of(ap0) != "arena(null)" { return -27 }

  // dyn Debug 动态转发（含 f32、可空、struct）
  val fv: f32 = 0.1
  if dbg_dyn(fv) != "0.1" { return -28 }
  if dbg_dyn(opt1) != "some(42)" { return -29 }
  if dbg_dyn(conn) != "DbConn { host: \\"127.0.0.1\\", port: 5432, .. }" { return -30 }

  return 4
}
`,
        );
        runDualInt(dir, cacheDir, f, "check_debug_matrix", 4n);
      },
    },
    {
      name: "T5 f\"...\" / f`...` 插值双端求值（零槽/多槽/多行缩进/嵌套/控制流壳/UniqueMove 槽/? 传播）",
      run: () => {
        const f = join(dir, "t5_interp.jn");
        writeFileSync(
          f,
          `
error ParseErr { Bad = "bad" }

fn parse_n(ok_flag: bool) -> i32 ! ParseErr {
  if ok_flag { return 42 }
  raise ParseErr.Bad
}

fn format_with_prop(ok_flag: bool) -> String ! ParseErr {
  return f"val={parse_n(ok_flag)?}"
}

fn static_zero_slot() -> str {
  return f"hello {{world}}"
}

fn take_temp(s: str) -> isize {
  return s.len()
}

fn check_interp() -> i64 {
  val z: str = static_zero_slot()
  if z != "hello {world}" { return -1 }

  val x: i32 = 7
  val y: f32 = 0.1
  val s1: String = f"x={x}, y={y}, nest={f"in={x + 1}"}"
  if s1 != "x=7, y=0.1, nest=in=8" { return -2 }

  // 多行反引号插值（缩进剥离 + 反斜杠免转义 + {{ }}）
  val m: String = f\`
    line1: {x}
    path: C:\\dir\\{{raw}}
  \`
  if m != "  line1: 7\\n  path: C:\\\\dir\\\\{raw}" { return -3 }

  // UniqueMove StringBuf 槽不移出 sb
  val sb: StringBuf = StringBuf.from_str("buf")
  val s2: String = f"{sb}+{sb}"
  if s2 != "buf+buf" || sb.len() != 3 { return -4 }

  // Temp_stmt str 实参
  if take_temp(f"abc={x}") != 5 { return -5 }

  // 控制流壳（if / match / ??）
  val cond: bool = true
  val s3: String = if cond { f"yes={x}" } else { f"no" }
  if s3 != "yes=7" { return -6 }
  val s4: String = match x {
    7 -> f"seven"
    _ -> f"other={x}"
  }
  if s4 != "seven" { return -7 }

  // 插值槽内 ? 传播（成功与失败均零泄漏）
  val r_ok: String ! ParseErr = format_with_prop(true)
  val r_err: String ! ParseErr = format_with_prop(false)
  if !(r_ok is ok(_)) { return -8 }
  if !(r_err is err(ParseErr.Bad)) { return -9 }
  val unwrapped: String = r_ok catch _ { String.from_str("") }
  if unwrapped != "val=42" { return -10 }

  return 5
}
`,
        );
        runDualInt(dir, cacheDir, f, "check_interp", 5n);
      },
    },
    {
      name: "T6 @std_fmt_sink 流式降级（STD_PKG_ID mock std.fmt）：正例双端执行 + E0106 自借用拦截 3 分支 + E0515 fmt.debug 建议",
      run: () => {
        // 1) 正例：fmt.write / fmt.writeln + sb.len() 非别名槽 + BoundedSink FmtError 传播（jrt 与 C99 双端实测）
        const okApp = `
module app
import std.fmt

struct BoundedSink {
  pub buf: StringBuf,
  pub limit: isize,
}

impl FmtWrite for BoundedSink {
  fn write_str(mut self, s: str) -> void ! FmtError {
    if self.buf.len() + s.len() > self.limit {
      raise FmtError.CapacityExceeded
    }
    self.buf.push_str(s)
    return
  }
}

pub fn run_sink() -> i64 {
  var sb: StringBuf = StringBuf.new()
  val r1: void ! FmtError = fmt.write(mut sb, f"a={1}, b={0.1.as<f32>()}")
  if !(r1 is ok(_)) { return -1 }
  val r2: void ! FmtError = fmt.writeln(mut sb, f", len={sb.len()}")
  if !(r2 is ok(_)) { return -2 }
  if sb.as_str() != "a=1, b=0.1, len=10\\n" { return -3 }

  var bs: BoundedSink = BoundedSink { buf: StringBuf.new(), limit: 5 }
  val r3: void ! FmtError = fmt.write(mut bs, f"hi={12345}")
  if !(r3 is err(FmtError.CapacityExceeded)) { return -4 }
  if bs.buf.as_str() != "hi=" { return -5 }
  return 6
}
`;
        const { pkg, appMod, stdMod } = buildMockStdFmtPackage(okApp);
        const stdPkg: LoadedPackage = { ...pkg, entry: stdMod, modules: [stdMod] };
        const stdRep = checkModuleReport(stdMod.file, [], null, stdPkg);
        const stdD = stdRep.diagnostics.filter((d) => !d.code.startsWith("W"));
        assert.deepEqual(stdD, [], `mock std.fmt 检查失败：${stdD.map((d) => `${d.code}: ${d.message}`).join("\n")}`);
        const appRep = checkModuleReport(appMod.file, [], null, pkg);
        const errs = appRep.diagnostics.filter((d) => !d.code.startsWith("W"));
        assert.deepEqual(errs, [], `正例 @std_fmt_sink 检查失败：${errs.map((d) => `${d.code}: ${d.message}`).join("\n")}`);

        // jrt 执行
        const stdCore = coreOf(stdMod.file);
        const appCore = coreOf(appMod.file);
        const inputs = [
          { file: stdMod.path, kind: "jn" as const, ast: stdCore },
          { file: appMod.path, kind: "jn" as const, ast: appCore },
        ];
        const ld = load(inputs, undefined, pkg);
        const fn = ld.fns["run_sink"];
        assert.ok(fn !== undefined, "jrt 未生成 run_sink");
        let rv: unknown;
        const jrtOut = runOne(ld, "run_sink", () => {
          rv = fn();
          return rv as never;
        });
        assert.equal(jrtOut.kind, "pass", `jrt run_sink 失败：${jrtOut.detail}`);
        assert.equal(unwrapJrtInt(rv), 6n);

        // C99 生成 + 编译 + auditAlloc 执行
        const gen = generateC99Program(
          {
            files: [stdCore, appCore],
            blueprintFiles: [],
            entryBlueprintFiles: [],
            entryFile: appMod.path,
            targetPtrBytes: 8,
          },
          { entryMode: { kind: "fn", fnName: "run_sink" }, auditAlloc: true },
        );
        const exeExt = process.platform === "win32" ? ".exe" : "";
        const build = buildC99Binary(gen, {
          outputPath: join(dir, `bin_sink${exeExt}`),
          cacheDir,
        });
        const cRun = runC99Binary(build.binaryPath, { auditAlloc: true });
        assert.equal(cRun.exitCode, 0, `C99 run_sink 失败：${cRun.stderr}`);
        assert.equal(cRun.auditLiveAllocs, 0, `C99 run_sink 活块泄漏：${cRun.stderr}`);
        assert.equal(cRun.stdout.trim(), "6");

        // 2) 配对 .jni（仅在蓝图声明 @std_fmt_sink）+ .jn 实现 + 成员导入（import std.fmt.{write}）双后端流式降级验证
        const pairedApp = `
module app
import std.fmt
import std.fmt.{write}

struct FailDisp { pub tag: i32 }
impl Display for FailDisp {
  fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError {
    out.write_str("pre:")?
    raise FmtError.SinkFailed
  }
}

fn count(s: StringBuf) -> isize {
  return s.len()
}

pub fn run_paired_sink() -> i64 {
  var sb: StringBuf = StringBuf.new()
  val r1: void ! FmtError = fmt.write(mut sb, f"x={1}")
  if !(r1 is ok(_)) { return -1 }
  val r2: void ! FmtError = write(mut sb, f",len={sb.len()}")
  if !(r2 is ok(_)) { return -2 }
  val r2b: void ! FmtError = fmt.write(mut sb, f",n={count(sb)}")
  if !(r2b is ok(_)) { return -9 }
  val r3: void ! FmtError = fmt.writeln(mut sb, f",end={sb.len()}")
  if !(r3 is ok(_)) { return -3 }
  if sb.as_str() != "x=1,len=3,n=9,end=13\\n" { return -4 }

  // 若 C99 未从 .jni 读到 @std_fmt_sink，则会走内存插值并触发 FORMAT_ERROR_IN_MEMORY 而非返回 err(SinkFailed)
  var sb2: StringBuf = StringBuf.new()
  val fd: FailDisp = FailDisp { tag: 7 }
  val r4: void ! FmtError = fmt.write(mut sb2, f"A:{fd}:Z")
  if !(r4 is err(FmtError.SinkFailed)) { return -5 }
  if sb2.as_str() != "A:pre:" { return -6 }
  val r5: void ! FmtError = write(mut sb2, f"|{fd}")
  if !(r5 is err(FmtError.SinkFailed)) { return -7 }
  if sb2.as_str() != "A:pre:|pre:" { return -8 }
  return 60
}
`;
        const { pkg: pairedPkg, appMod: pairedAppMod, stdMod: pairedStdMod, stdBpFile } = buildMockStdFmtPackage(pairedApp, true);
        assert.ok(stdBpFile !== null && pairedStdMod.implFile != null, "paired std.fmt 必须含 .jni 与 .jn");
        const pAppRep = checkModuleReport(pairedAppMod.file, [], null, pairedPkg);
        const pErrs = pAppRep.diagnostics.filter((d) => !d.code.startsWith("W"));
        assert.deepEqual(pErrs, [], `配对 .jni/.jn @std_fmt_sink 检查失败：${pErrs.map((d) => `${d.code}: ${d.message}`).join("\n")}`);

        const pStdBpCore = coreOf(stdBpFile);
        const pStdJnCore = coreOf(pairedStdMod.implFile!);
        const pAppCore = coreOf(pairedAppMod.file);
        const pInputs = [
          { file: pairedStdMod.bpPath!, ast: pStdBpCore },
          { file: pairedStdMod.implPath!, ast: pStdJnCore },
          { file: pairedAppMod.path, ast: pAppCore },
        ];
        const pLd = load(pInputs, undefined, pairedPkg);
        const pFn = pLd.fns["run_paired_sink"];
        assert.ok(pFn !== undefined, "jrt 未生成 run_paired_sink");
        let pRv: unknown;
        const pJrtOut = runOne(pLd, "run_paired_sink", () => {
          pRv = pFn();
          return pRv as never;
        });
        assert.equal(pJrtOut.kind, "pass", `jrt run_paired_sink 失败：${pJrtOut.detail}`);
        assert.equal(unwrapJrtInt(pRv), 60n);

        const pGen = generateC99Program(
          {
            files: [pStdJnCore, pAppCore],
            blueprintFiles: [pStdBpCore],
            entryBlueprintFiles: [],
            entryFile: pairedAppMod.path,
            targetPtrBytes: 8,
          },
          { entryMode: { kind: "fn", fnName: "run_paired_sink" }, auditAlloc: true },
        );
        const pBuild = buildC99Binary(pGen, {
          outputPath: join(dir, `bin_paired_sink${exeExt}`),
          cacheDir,
        });
        const pCRun = runC99Binary(pBuild.binaryPath, { auditAlloc: true });
        assert.equal(pCRun.exitCode, 0, `C99 run_paired_sink 失败：${pCRun.stderr}`);
        assert.equal(pCRun.auditLiveAllocs, 0, `C99 run_paired_sink 活块泄漏：${pCRun.stderr}`);
        assert.equal(pCRun.stdout.trim(), "60");

        // 3) 反例：3 种自借用槽 + 槽内 mut 宿主必须报 E0106；槽内 own 宿主报 E0201
        const aliasCases: readonly (readonly [string, string, string])[] = [
          [
            "f\"{sb}\"",
            "E0106",
            `module app\nimport std.fmt\nfn bad() -> void ! FmtError {\n  var sb: StringBuf = StringBuf.from_str("x")\n  return fmt.write(mut sb, f"{sb}")\n}\n`,
          ],
          [
            "f\"{sb.as_str()}\"",
            "E0106",
            `module app\nimport std.fmt\nfn bad() -> void ! FmtError {\n  var sb: StringBuf = StringBuf.from_str("x")\n  return fmt.write(mut sb, f"{sb.as_str()}")\n}\n`,
          ],
          [
            "f\"{dbg_wrap(sb)}\"",
            "E0106",
            `module app\nimport std.fmt\nstruct DbgWrap { pub v: dyn Debug }\nimpl Display for DbgWrap { fn fmt_display(self, out: mut dyn FmtWrite) -> void ! FmtError { return self.v.fmt_debug(out) } }\nfn dbg_wrap(x: dyn Debug) -> DbgWrap { return DbgWrap { v: x } }\nfn bad() -> void ! FmtError {\n  var sb: StringBuf = StringBuf.from_str("x")\n  return fmt.write(mut sb, f"{dbg_wrap(sb)}")\n}\n`,
          ],
          [
            "f\"{bump(mut sb)}\" (槽内 mut 宿主)",
            "E0106",
            `module app\nimport std.fmt\nfn bump(mut sb: StringBuf) -> isize { sb.push_str("abc"); return sb.len() }\nfn bad() -> void ! FmtError {\n  var sb: StringBuf = StringBuf.from_str("x")\n  return fmt.write(mut sb, f"{bump(mut sb)}")\n}\n`,
          ],
          [
            "f\"{eat(own sb)}\" (槽内 own 宿主)",
            "E0201",
            `module app\nimport std.fmt\nfn eat(own sb: StringBuf) -> isize { return sb.len() }\nfn bad() -> void ! FmtError {\n  var sb: StringBuf = StringBuf.from_str("x")\n  return fmt.write(mut sb, f"{eat(own sb)}")\n}\n`,
          ],
          [
            "普通非 sink 函数 h(mut sb, f\"n={count(sb)}\") 须报 E0106 对照",
            "E0106",
            `module app\nfn count(s: StringBuf) -> isize { return s.len() }\nfn h(mut sb: StringBuf, s: str) -> isize { return sb.len() + s.len() }\nfn bad() -> isize {\n  var sb: StringBuf = StringBuf.from_str("x")\n  return h(mut sb, f"n={count(sb)}")\n}\n`,
          ],
        ];
        for (const [label, wantCode, src] of aliasCases) {
          const { pkg: badPkg, appMod: badApp } = buildMockStdFmtPackage(src, true);
          const ds = checkModule(badApp.file, [], null, badPkg);
          assert.ok(
            ds.some((d) => d.code.startsWith(wantCode)),
            `自借用/改写槽 ${label} 应报 ${wantCode}，实得：${ds.map((d) => `${d.code}: ${d.message}`).join(" | ")}`,
          );
        }

        // 3) E0515 fixRecipe：槽位满足 Debug 但不满足 Display 时，修复建议必须提示 fmt.debug
        const dbgHintFile = join(dir, "e0515_hint.jn");
        writeFileSync(dbgHintFile, `struct Plain { pub x: i32 }\nfn f(p: Plain) -> String { return f"{p}" }\n`);
        const chk = checkFile(dbgHintFile, false);
        const e515 = chk.current.segs.flatMap((s) => s.diagnostics).find((d) => (d.code ?? "").startsWith("E0515"));
        assert.ok(e515 !== undefined, "期望 E0515 诊断");
        assert.ok(
          (e515.fixRecipe ?? "").includes("fmt.debug"),
          `E0515 fixRecipe 应提示 fmt.debug，实得：${e515.fixRecipe}`,
        );
      },
    },
  ];

  let passed = 0;
  let failed = 0;
  for (const c of cases) {
    try {
      c.run();
      passed++;
      if (!quiet) console.log(`PASS ${c.name}`);
    } catch (e) {
      failed++;
      console.error(`FAIL ${c.name}:`, e instanceof Error ? e.message : String(e));
    }
  }
  rmSync(dir, { recursive: true, force: true });
  const elapsedMs = Date.now() - t0;
  if (!quiet) console.log(`p06_2_fmt_interp_tests：${passed} / ${cases.length} 通过（${elapsedMs}ms）`);
  return { passed, failed, total: cases.length, elapsedMs };
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const s = runP062FmtInterpTests(false);
  if (s.failed > 0) process.exit(1);
}
