// 用法：node gen_probes.mjs —— 在本目录生成 C-4 验收留出探针（深链两档 N=300（基线可跑）/ N=900（超基线 CLI 上限 544））
import { writeFileSync, mkdirSync } from "node:fs";
const D = new URL(".", import.meta.url).pathname;
const w = (name, s) => writeFileSync(D + name, s);
const rep = (n, s, sep) => Array(n).fill(s).join(sep);
for (const N of [300, 900]) {
  // 维度 1：本作用域直接声明
  w(`d01_add_str_leaf_${N}.jn`, `// 深链中部混入 str 操作数 → 必须拒绝（错误不得因显式栈丢失）\nfn f(a: i64, s: str) -> i64 { return ${rep(N/2, "a", " + ")} + s + ${rep(N/2, "a", " + ")} }\n`);
  w(`d02_lit_float_in_i32_${N}.jn`, `// 纯字面量深链末位 1.5、期望 i32 → 必须拒绝（去 d > 24 截断后不得静默放行）\nfn f() -> i32 { return ${rep(N, "1", " + ")} + 1.5 }\n`);
  w(`d03_lit_u8_overflow_${N}.jn`, `// 纯字面量深链末位 300、期望 u8 → 必须拒绝 E0313\nfn f() -> u8 { return ${rep(N, "1", " + ")} + 300 }\n`);
  w(`d04_and_narrow_ok_${N}.jn`, `// 深 && 链：首项 p != null 窄化贯穿后续各项 → 接受\nfn f(p: i64?) -> bool { return p != null && ${rep(N, "p > 0", " && ")} }\n`);
  w(`d05_and_narrow_wrong_${N}.jn`, `// 深 && 链：末项 q 未窄化 → 必须拒绝\nfn f(p: i64?, q: i64?) -> bool { return p != null && ${rep(N, "p > 0", " && ")} && q > 0 }\n`);
  w(`d06_or_no_narrow_${N}.jn`, `// 深 || 链：|| 不窄化 → 必须拒绝\nfn f(p: i64?) -> bool { return p != null || ${rep(N, "p > 0", " || ")} }\n`);
  w(`d07_shift_overflow_${N}.jn`, `// 深左移链末位移 64 位 → 必须拒绝 E0313（移位后置校验在显式栈 post 帧）\nfn f(a: i64) -> i64 { return a${" << 1".repeat(N)} << 64 }\n`);
  w(`d08_unary_not_${N}.jn`, `// 深 ! 链操作数为 i64 → 必须拒绝\nfn f(a: i64) -> bool { return ${"!".repeat(N)}a }\n`);
  w(`d09_neg_deref_mix_${N}.jn`, `// 深一元负号链 → 接受\nfn f(a: i64) -> i64 { return ${"-".repeat(1)}(${rep(N, "-a", " + ")}) }\n`);
  // 维度 2：成员导入与重命名
  w(`d10_member_import_ok_${N}.jn`, `import std.math\nimport std.math.{abs_i64}\nfn f(a: i64) -> i64 { return ${rep(N / 2, "abs_i64(a) + math.abs_i64(a)", " + ")} }\n`);
  w(`d11_member_import_bad_${N}.jn`, `// 深链末位重命名导入函数传 str → 必须拒绝\nimport std.math\nimport std.math.{abs_i64}\nfn f(a: i64) -> i64 { return ${rep(N / 2, "abs_i64(a) + math.abs_i64(a)", " + ")} + ab("x") }\n`);
  // 维度 3：模块限定路径
  w(`d12_module_qual_ok_${N}.jn`, `import std.math\nfn f(a: i64) -> i64 { return ${rep(N, "math.abs_i64(a)", " + ")} }\n`);
  w(`d13_module_qual_bad_${N}.jn`, `// 深链首位模块限定未声明成员 → 必须拒绝\nimport std.math\nfn f(a: i64) -> i64 { return math.nope_i64(a) + ${rep(N, "math.abs_i64(a)", " + ")} }\n`);
  // 维度 4：同名异源与局部遮蔽（成对同构）
  w(`d14_shadow_param_${N}.jn`, `// 形参 a 遮蔽同名自由函数 a → 接受（与 d15 改名版结论一致）\nfn a() -> str { return "s" }\nfn f(a: i64) -> i64 { return ${rep(N, "a", " + ")} }\n`);
  w(`d15_renamed_param_${N}.jn`, `fn a() -> str { return "s" }\nfn f(b: i64) -> i64 { return ${rep(N, "b", " + ")} }\n`);
  w(`d16_field_chain_narrowed_${N}.jn`, `// 字段链 + 路径窄化（hasNarrowedPath 快速过滤不得跳过窄化键）→ 接受\nstruct N { next: N?, v: i64 }\nfn f(n: N) -> i64 {\n  if n.next != null { return ${rep(N, "n.next.v", " + ")} }\n  return 0\n}\n`);
  w(`d17_field_chain_unnarrowed_${N}.jn`, `// 同上但未窄化 → 必须拒绝\nstruct N { next: N?, v: i64 }\nfn f(n: N) -> i64 {\n  return ${rep(N, "n.next.v", " + ")}\n}\n`);
  // 维度 5：.jni/.jn 配对（impl 方法链在 .jn 函数体）
  mkdirSync(D + `p_pair_${N}`, { recursive: true });
  w(`p_pair_${N}/pp.jni`, "```jenny_decl\nmodule pp\n\npub struct S {\n  x: i64,\n}\n\nimpl S {\n  pub fn inc(self) -> S\n  pub fn get(self) -> i64\n}\n\npub fn run() -> i64\n```\n");
  w(`p_pair_${N}/pp.jn`, `module pp\n\nimpl S {\n  pub fn inc(self) -> S { return S { x: self.x + 1 } }\n  pub fn get(self) -> i64 { return self.x }\n}\n\npub fn run() -> i64 {\n  val s = S { x: 0 }\n  val r: i64 = s${".inc()".repeat(N)}.get()\n  return r\n}\n`);
  mkdirSync(D + `p_pairbad_${N}`, { recursive: true });
  w(`p_pairbad_${N}/pq.jni`, "```jenny_decl\nmodule pq\n\npub struct S {\n  x: i64,\n}\n\nimpl S {\n  pub fn inc(self) -> S\n}\n\npub fn run() -> i64\n```\n");
  w(`p_pairbad_${N}/pq.jn`, `module pq\n\nimpl S {\n  pub fn inc(self) -> S { return S { x: self.x + 1 } }\n}\n\npub fn run() -> i64 {\n  val s = S { x: 0 }\n  val r: i64 = s${".inc()".repeat(N)}.nope()\n  return r\n}\n`);
}
