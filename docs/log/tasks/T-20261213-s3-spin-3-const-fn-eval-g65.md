# 任务日志与第 0 步设计卡：T-20261213-s3-spin-3-const-fn-eval-g65

- **任务 ID**：`T-20261213-s3-spin-3-const-fn-eval-g65`
- **所属批次**：`B-20261213-s3-spin-3`
- **主题**：`P-30` 切片 3（`S3-Spin-3`）——`const fn` / `const { ... }` 统一 `ConstEval` 引擎、标量原语 `const` 资格与双后端差分 + 闭环 `G-65`
- **执行方**：`agy-code`（实施线）
- **独立验收方**：`claude-acceptance`
- **工作分支**：`orch/T-20261213-s3-spin-3-const-fn-eval-g65`（对照基准 `develop`）
- **基线 `HEAD` 短哈希**：`bd339c5a0`
- **当前阶段**：🔎 自检通过，待独立验收（第 0 步设计卡核对通过 `PASS_WITH_NOTES`；编码实施与 `orchestrator.ts verify` 50/50 全绿入账；注：按 `step0_notes` 裁定 `SPIN_EVAL_ERROR` 登记为 **`E0355_SPIN_EVAL_ERROR`**，不占用 `P-23b` 的 `E0354`）
- **交接单**：[`docs/handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md`](../../handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md)
- **权威规范与提案**：[`P-30 v2`](../../design/specs/proposal/spin_metaprogramming_proposal.md)（§3.3、§5–§6、附录 E 拍板 4A/5A/6A、附录 F.4、附录 G.3 #3）、[`R19`](../../design/specs/reference/19_comptime_and_spin.md)、[`R14`](../../design/specs/reference/14_grammar_reference.md)、[`R15`](../../design/specs/reference/15_diagnostics_registry.md)、[`R17`](../../design/specs/reference/17_builtins_registry.md)、[`R05`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`G-65`](../../ledger/spec_gap_ledger.md#g-65)

---

## 1. 现状基线复现（交接单 §3 #1，基线 `bd339c5a0` 实测）

在仓库根执行 `node compiler/src/jenny.ts check <探针>` 实测结果如下：

| 样本 | 基线实测输出 | 原因定位（`文件:行号`） |
| :--- | :--- | :--- |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p08_spin_expr_basic_pos.jn` | `4:18 [E0105_JN_PARSE_ERROR] @spin expr { ... } 语法已退役（R19 §1 / D241）`（1 诊断） | 探针为 v1 旧语法 `@spin expr { ... }`；`S3-Spin-1` 已按拍板 4A 退役并提示改用 `const { ... }` |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p08b_const_fn_and_const_block_pos.jn` | 4 诊断：`4:7 [E0109]`（`ConstFnDecl`）、`15:25 [E0109]`（`ConstBlockExpr`）、`11:24 [E0344]`（`fib(6)` 非常量）、`14:29 [E0345]`（`[BUF_LEN]i32` 长度未折导致与 `[8]i32` 不匹配） | `syntax/core_decl/index.ts:560-565` 与 `syntax/expr_core/index.ts:330-335` 门禁 `E0109`；`verify/decl_check/ctfe.ts:434-438` 不支持函数调用 |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p10_spin_fn_recursion_limit_neg.jn` | 2 诊断：`8:18 [E0105]`（`@spin expr` 已退役）、`3:1 [E0109]`（`@spin fn` 门禁） | 探针为 v1 写法；v2 等价形态 `const fn inf(n: i64) -> i64 { return inf(n + 1) }` + `const { inf(0) }` 将由本单 `MAX_CONST_CALL_DEPTH = 128` 拦截报 `E0354` |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p11_spin_fn_side_effect_neg.jn` | 3 诊断：`5:1 [E0109]`、`10:1 [E0109]`（`@spin fn`）、`15:12 [E0347]`（`impure_io` 未声明） | 探针为 v1 写法；v2 等价形态 `const fn impure_io` / `const fn impure_alloc` 将由本单纯度检查在定义处报 `E0354` |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p12_spin_const_and_array_len_pos.jn` | 2 诊断：`7:24 [E0105]`（`@spin expr`）、`3:1 [E0109]`（`@spin fn`） | 探针为 v1 写法；v2 等价形态 `const fn calc_size` + `const BUF_LEN: usize = const { calc_size(2) }` / `const DIRECT_LEN: usize = calc_size(2)` + `[BUF_LEN]i32` 将由本单零诊断放行并双端跑通 |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p13_spin_in_jni_blueprint_neg.jn` | 9 诊断：`3:1 [E0105] [词法] 无法识别的字符 "\`"` 等 | 历史探针文件后缀为 `.jn` 但内含 Markdown 围栏；实际 `.jni` 蓝图场景（`.jni` 中写带函数体的 `const fn` 或 `const { ... }`）由 `rd_parser.ts:1475` 与 `check_file.ts:256` 统一收口 |
| `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p16_spin_fn_non_const_arg_neg.jn` | 2 诊断：`8:18 [E0105]`（`@spin expr`）、`3:1 [E0109]`（`@spin fn`） | 探针为 v1 写法；v2 等价形态 `const { double_it(rt_arg) }` 捕获外层运行期形参将由本单报 `E0344_NON_CONST_EXPR` |
| 临时探针 `g65_probe.jn`（`--target=i686-pc-windows-msvc` 下 `@spin if spin.target_arch == "x86"`） | `2:27 [E0344_NON_CONST_EXPR] 当前目标架构 i686 不在 spin.target_arch 封闭集合（x86_64 \| aarch64 \| wasm32 \| riscv64）内（R19 §3.1）` | `sema/target_config.ts:11, 24-29, 170-177, 220-222` 未将 `"x86"`/`"arm"`/`"freebsd"` 纳入封闭值集 |

---

## 2. 真值源与内建 `const` 资格单源方案（交接单 §3 #2）

### 2.1 `R14` 文法与门禁放开（`grammar-sync`）

1. **核对现状**：
   - `docs/design/specs/reference/14_grammar_reference.md:159-160`：`ConstFnDecl` 标有 `(* deferred：... *)` 且末尾写死必带 `Block`；
   - `14_grammar_reference.md:336`：`ConstBlockExpr` 标有 `(* deferred：... *)`；
   - `compiler/src/grammar/ebnf_sync.ts:154-155` 将 `ConstFnDecl` 与 `ConstBlockExpr` 归为 `tier: "vnext"`；
   - `compiler/src/syntax/core_decl/index.ts:560-565` 与 `compiler/src/syntax/expr_core/index.ts:330-335` 挂有 `E0109` 门禁；
   - `compiler/tests/grammar/run_tests.ts:56-58` 断言 `vnext` 列表含 `ConstBlockExpr`、`ConstFnDecl`。
2. **变更方案**：
   - `R14:159-160`：`ConstFnDecl` 去掉 `deferred` 注释，并将末尾 `Block` 修订为 **`[ Block ]`**（支持 `.jni` 蓝图与 `library/builtin/*.jni` 声明无体 `pub const fn` 签名，对齐拍板 5A 与交接单 §2.1 #1）；
   - `R14:336`：`ConstBlockExpr` 去掉 `deferred` 注释；
   - 移除 `ebnf_sync.ts:154-155`、`syntax/core_decl/index.ts:560-565`、`syntax/expr_core/index.ts:330-335` 对 `ConstFnDecl`/`ConstBlockExpr` 的门禁条目（**保持** `@spin fn` / `@spin for` / `spin.feature(...)` / `DelegateClause` / `YieldStmt` / `NewHeadRecovery` 门禁不变）；
   - `rd_parser.ts:1475` 位置规则收口：
     - `.jn` 文件：`isConst && body === null` 报 `E0105_JN_PARSE_ERROR`（`.jn` 中 `const fn` 必须有函数体）；
     - `.jni` 文件：`isConst && body !== null` 报 `E0105_JNI_PARSE_ERROR`（`.jni` 蓝图 `const fn` 只能声明无体签名，探针 `p13`）；`isConst && body === null` 合法放行；
     - `.jni` 文件出现 `ConstBlockExpr`：在 `checkBlueprintComptimeDisallowed`（扩展 `spin_prune.ts:110` `checkSpinIfInBlueprint` 并在 `check_file.ts:260` / `sema/check.ts:106` 同入口调用）统一报 `E0105_JNI_PARSE_ERROR`；
   - `syntax/core_decl/index.ts` 位置禁令：
     - `parseTraitDecl` / `parseMemberFn`（`:336, 422`）：识别到 `const fn` 报清晰 `E0105`（"`trait` 中不允许声明 `const fn`（R19 §3.1）"）；
     - `parseImplDecl`（`:474-496`）：当 `forType !== null`（即 `impl Trait for Type`）且成员为 `const fn` 时，报清晰 `E0105`（"`impl Trait` 中不允许声明 `const fn`，仅模块顶层与固有 `impl` 允许（R19 §3.1）"）；同时在 `verify/decl_check/decl_rules.ts` 设失败关闭兜底防线（FC-2）；
   - 运行 `node src/jenny.ts grammar-sync` 同步三件套（`jenny_grammar.spec.ts`、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts`），更新 `tests/grammar/run_tests.ts:56-58` 的 `vnext` 断言为 `["DelegateClause", "NewHeadRecovery", "YieldStmt"]`。

### 2.2 `R15` 新增 `E0354_SPIN_EVAL_ERROR`（`diag-sync`）

1. **空号核对**：经检索 `docs/design/specs/reference/15_diagnostics_registry.md:133-136`，`E03xx` 码族当前最大已分配号为 `E0353`（`E0353_REDUNDANT_GC_WEAK_NULLABLE`），**`E0354` 确认空闲**。
2. **新增登记**：
   - `E0354` | `E0354_SPIN_EVAL_ERROR` | `E` | `现行` | `R19 §3`
   - 覆盖范围（严格落实拍板 6A、附录 F.4 #2 与交接单 §2.1 #2）：
     1. `const fn` / `const { ... }` 编译期纯度违例（外部能力标签、调用非 `const` 运行期函数或非 `const` 内建方法、域分配 `new heap/gc/arena/handle/shared/stack`、读写全局 `static`、`dyn` / `fiber` / `.await` / `mask`、`const { ... }` 内使用 `return`）；
     2. `ConstEval` 单次根求值步数超限（`MAX_CONST_STEPS = 1_000_000`）或调用栈深度超限（`MAX_CONST_CALL_DEPTH = 128`）；
     3. 编译期构造带 `invariant` 的 `struct` 时断言违例；
     4. `const fn` / `const { ... }` 执行期间的算术溢出、整数除零/取模除零/`MIN % -1`、移位越界、数组或切片下标越界；
     5. 编译期求值无 `.jn` 实现体的外部 `const fn` 失败；
     6. `const fn` 返回类型或 `const { ... }` 产出类型不满足可回填值域 `(TrivialCopy ∧ ¬IsView) ∨ literal`（如 `String`、`[]T`、`str`、`heap T`、`gc T`、`arena T`、`handle T`）。
   - **与既有诊断码的精确分工**（见 §11 确认项 #1/#2）：
     - `E0344_NON_CONST_EXPR`：非常量引用、`const { ... }` 捕获外层运行期绑定（`p16`）、非 `const` 类型的顶层/成员 `const` 声明、`spin.*` 封闭集合与未知属性、`T is <Pred>` 非法谓词、以及**不经 `const fn`/`const {}` 的直接标量常量表达式**（如 `const Z: i64 = 10 / 0`、`typeid<Gn<(1 / 0)>>()`、`@spin if (1 / 0 == 0)`，保持 `E0344-N1`/`E0344-N5`/`builtins/run_tests.ts`/`spin_if_tests.ts` 零回归）；
     - `E0342_CYCLIC_TYPE_OR_CONST`：模块内与跨模块 `const` / `const fn` 常量求值环；
     - `E0340_INVALID_TYPE_QUERY_TARGET`：普通泛型或泛型 `const fn` 体内写 `const { sizeof<T>() }` / `[sizeof<T>()]u8`；
     - `E0114_BLUEPRINT_SIGNATURE_MISMATCH`：`.jni` 与 `.jn` 配对声明的 `const` 修饰符不一致（`blueprint_signature.ts:fnDiffs` 新增比对）。
   - 运行 `node src/jenny.ts diag-sync` 生成 `diagnostics/registry.gen.ts`，同步更新 `tests/diagnostics/run_tests.ts`（158 → 159 码，使用名 124 → 125，`landing.E0354 = "现行"`）。

### 2.3 `library/builtin/scalars.jni` 标量原语 `const` 资格单源方案与完整逐项清单（`builtin-sync`）

1. **单一真值源标记语法**：
   - 在 `library/builtin/scalars.jni` 中直接使用现行语言语法 **`pub const fn ...`** 标记每个纯确定性方法（与已有 `pub iter fn ...` 完全同构，零新增 `@builtin` Schema 键）；
   - `builtins_ast.gen.ts` 直接序列化解析后的 `FnDecl`，自动保留 `isConst: true`；
   - `compiler/src/sema/builtin_sync.ts` 改造点：
     - `BuiltinMethodEntry`（`:112`）新增 `readonly isConst?: boolean;`；
     - `recordMethodFromAst`（`:2011, 2018-2036`）：`rawKind` 按 `fn.isIter ? "iter" : fn.isConst === true ? "const" : "—"` 写入 `R17` 表 4 `形态` 列；`methods.push(...)` 携带 `...(fn.isConst === true ? { isConst: true } : {})`；
     - `expandTargetAliasMethodSig`（`builtin_target_alias.ts`）与 `builtin_sync.ts` 目标别名展开路径原样透传 `isConst`，使 `isize` / `usize` 自动继承 `i64`/`i32` 与 `u64`/`u32` 的全部 `const` 资格；
     - `parseMarkdownTable`（`:549`）同步解析 `rawKind === "const"`，使 `builtin-check` 对 `R17` 表 4 的 `const` 标记实施零漂移往返校验；
     - `builtins.gen.ts` 导出带 `isConst?: true` 的 `BUILTIN_METHODS`（及经 `builtin_index.ts` `lookupBuiltinMethod(host, name)?.isConst === true` 唯一查询，`ConstEval` 与纯度检查共用此单源）。
2. **逐项完整清单（经脚本全量扫描 `library/builtin/scalars.jni` 全部 493 条方法声明核实）**：
   - **有符号定宽整数 `i8`、`i16`、`i32`、`i64`（自动透传 `isize`）**：
     - 全四宽共 **37 项**：`wrapping_add`、`wrapping_sub`、`wrapping_mul`、`wrapping_neg`、`wrapping_shl`、`wrapping_shr`、`wrapping_abs`、`saturating_add`、`saturating_sub`、`saturating_mul`、`saturating_abs`、`checked_add`、`checked_sub`、`checked_mul`、`checked_div`、`checked_rem`、`checked_neg`、`checked_shl`、`checked_shr`、`checked_abs`、`overflowing_add`、`overflowing_sub`、`overflowing_mul`、`overflowing_neg`、`overflowing_shl`、`overflowing_shr`、`overflowing_abs`、`count_ones`、`count_zeros`、`leading_zeros`、`trailing_zeros`、`leading_ones`、`trailing_ones`、`rotate_left`、`rotate_right`、`reverse_bits`、`unsigned_abs`；
     - `i16`/`i32`/`i64`（含 `isize`）另加 **5 项**：`to_le_bytes`、`to_be_bytes`、`from_le_bytes`、`from_be_bytes`、`swap_bytes`；
     - **明确不标 `const`**：`to_string`（堆分配 `String`）、`try_as`（返回 `! CastError`）；
     - **说明**：`as<U>` 经语法降级为 `CastExpr`、`@operator(...)` 经语法降级为 `BinaryExpr`/`UnaryExpr`，均由 `ConstEval` 原生支持；**`div_euclid`、`rem_euclid`、`midpoint` 与整数 `abs` 现行 `library/builtin/scalars.jni` 并不存在**（有符号整数已有 `checked_abs`/`wrapping_abs`/`saturating_abs`/`unsigned_abs`/`overflowing_abs`），遵守铁律 1/3 不擅自臆造新内建方法。
   - **无符号定宽整数 `u8`、`u16`、`u32`、`u64`（自动透传 `usize`）**：
     - 全四宽共 **35 项**：`wrapping_add`、`wrapping_sub`、`wrapping_mul`、`wrapping_neg`、`wrapping_shl`、`wrapping_shr`、`saturating_add`、`saturating_sub`、`saturating_mul`、`checked_add`、`checked_sub`、`checked_mul`、`checked_div`、`checked_rem`、`checked_neg`、`checked_shl`、`checked_shr`、`overflowing_add`、`overflowing_sub`、`overflowing_mul`、`overflowing_neg`、`overflowing_shl`、`overflowing_shr`、`count_ones`、`count_zeros`、`leading_zeros`、`trailing_zeros`、`leading_ones`、`trailing_ones`、`rotate_left`、`rotate_right`、`reverse_bits`、`widening_mul`、`carrying_add`、`borrowing_sub`；
     - `u16`/`u32`/`u64`（含 `usize`）另加 **5 项**：`to_le_bytes`、`to_be_bytes`、`from_le_bytes`、`from_be_bytes`、`swap_bytes`；
     - **明确不标 `const`**：`to_string`、`try_as`。
   - **浮点 `f32`、`f64`**：
     - IEEE 754 严格确定性位操作与代数方法每型 **25 项**（共 50 项，NaN 输出统一规范化为静默正 NaN）：`is_nan`、`is_infinite`、`is_finite`、`total_cmp`、`to_bits`、`from_bits`、`to_le_bytes`、`to_be_bytes`、`from_le_bytes`、`from_be_bytes`、`is_sign_positive`、`is_sign_negative`、`abs`、`copysign`、`min`、`max`、`clamp`、`floor`、`ceil`、`trunc`、`round`、`round_ties_even`、`mul_add`、`fract`、`sqrt`；
     - **明确不标 `const`**：`to_string`、`try_as`，以及依赖平台 `libm` 舍入实现、无法保证跨平台比特级一致的超越函数（`cbrt`、`hypot`、`exp`、`exp2`、`ln`、`log2`、`log10`、`powf`、`powi`、`sin`、`cos`、`tan`、`asin`、`acos`、`atan`、`atan2`，见 §11 确认项 #3）。
   - **`char`**：
     - **6 项**：`from_u32`、`len_utf8`、`is_ascii`、`is_ascii_digit`、`is_ascii_alphabetic`、`is_ascii_whitespace`；
     - **明确不标 `const`**：`to_string`、`try_as`、`encode_utf8`（可变字节切片写入，暂不列为纯标量 `const` 原语）。
   - **`bool`**：无新增 `const` 命名方法（`to_string` 堆分配排除；`&`/`|`/`^` 为内建二元算符直接支持）。
   - **`scalars.jni` 同文件内的定长数组 / 切片 / 区间纯只读与局部变换方法**（支撑交接单 §2.3 #2 "`const fn` 内部局部计算允许借用局部定长数组切片与 `for` 区间"）：
     - `Array<T, N>`：`len`、`get_opt`、`as_slice`、`as_mut_slice`、`swap`（排除 `get` `! BoundsError`、`as_ptr`/`as_mut_ptr` `raw`）；
     - `Slice<T>`：`len`、`is_empty`、`slice`、`get_opt`（排除 `get`/`to_string`/`as_ptr`）；
     - `MutSlice<T>`：`len`、`is_empty`、`as_slice`、`slice`、`slice_mut`、`split_at_mut`、`get_opt`、`swap`（排除 `get`/`to_string`/`as_ptr`/`as_mut_ptr`）；
     - `Range<T>` / `RangeInclusive<T>`：`is_empty`、`contains`；
     - 注：`literal`（在 `string.jni` 中）的 `len`/`is_empty`/`byte_at` 如有需要可同步评估（本设计卡默认仅改 `scalars.jni`，若核对线建议一并开放 `literal.len`/`is_empty`/`byte_at` 可在 `step0_notes` 确认）。

---

## 3. 统一 `ConstEval` 架构与 `E43`/`E37` 守恒设计（交接单 §3 #3）

### 3.1 消除平行求值器与严格遵守 `E43`/`E37`

核查现状：
- `compiler/src/sema/const_eval.ts` 已在 `tools/lower_import_guard.ts:74, 81` 纳入 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES`，严格禁止导入 `verify/`、`backend/`、`runtime/`、`sema/check.ts` 与 `sema/type_id.ts`；
- `compiler/src/verify/decl_check/ctfe.ts` 当前维护一套独立的 `evalConstVal` 与私有的 `ConstVal`（`verify/decl_check/context.ts:523`），`sema/spin_prune.ts` 在 `@spin if` 条件求值中也独立做了一套简单求值并在遇到 `const fn`/`const {}` 时报 `E0109`。

**统一架构（零平行引擎、零平行状态表）**：

1. **中立常量值 AST 载荷（`compiler/src/core/const_val.ts` + `core/ast.ts`）**：
   - 在 `core/`（零外部依赖，所有阶段可导入且不触犯 `E43`）定义全量无损 `ConstVal`：
     - `int`: `{ kind: "int"; v: bigint; ty: string | null }`
     - `float`: `{ kind: "float"; v: number; ty: "f32" | "f64" | null; bits: bigint }`（规范化静默正 NaN：`f64` 为 `0x7ff8_0000_0000_0000n`，`f32` 为 `0x7fc0_0000n`）
     - `bool`: `{ kind: "bool"; v: boolean }`
     - `char`: `{ kind: "char"; v: string; codePoint: number }`
     - `str`: `{ kind: "str"; v: string }`（静态 `literal`）
     - `null`: `{ kind: "null" }`；`some`: `{ kind: "some"; value: ConstVal }`（支持 `checked_*` 等返回 `T?`）
     - `arr`: `{ kind: "arr"; items: readonly ConstVal[] }` 与 `arr_fill`: `{ kind: "arr_fill"; fill: ConstVal; len: number }`（防大 `fill` 构造内存膨胀）
     - `tuple`: `{ kind: "tuple"; items: readonly ConstVal[] }`
     - `struct`: `{ kind: "struct"; typeKey: string; typeName: string; typeArgs?: readonly TypeExpr[]; fieldOrder: readonly string[]; fields: Readonly<Record<string, ConstVal>> }`
     - `enum`: `{ kind: "enum"; typeKey: string; typeName: string; typeArgs?: readonly TypeExpr[]; variant: string; payloadKind: "unit" | "tuple" | "record"; tupleItems?: readonly ConstVal[]; fieldOrder?: readonly string[]; recordFields?: Readonly<Record<string, ConstVal>> }`
     - `void`: `{ kind: "void" }`（仅语句/过程内部）与 `abstract`: `{ kind: "abstract"; ty: string | null }`（仅泛型定义处未实例化 `const N` 占位，永不落盘后端）；
   - 在 `core/ast.ts` 中：`ConstBlockExpr` 与 `ConstDecl` 新增可选注解字段 `constVal?: ConstVal`，并将 **`"constVal"` 加入 `NON_CHILD_KEYS`**（`core/ast.ts:106`），防止任何 AST 反射遍历误入常量值对象；删除 `verify/decl_check/context.ts:523` 的旧私有 `ConstVal` 定义，统一 `import type { ConstVal } from "../../core/const_val.ts"`。

2. **统一引擎主体（`compiler/src/sema/const_eval.ts`）**：
   - 保留现有第 1 层整型原语与 `makeEvalConstInt` 对外签名兼容，同时在同一模块内构建统一 `evalConstExpr` / `evalConstBlock` 引擎（可按需拆分 `sema/const_eval_builtins.ts` 纯内建求值子模块并同步登记入 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES`，严守 `E43`）；
   - **零模块级可变状态（`E37` 守恒）**：单次根求值创建独立 `ConstEvalSession` 局部对象：
     - `steps: number`（上限 `MAX_CONST_STEPS = 1_000_000`，每次语句/表达式/循环迭代/调用均递增，超限立停返回 `errKind: "step_limit"`）；
     - `callDepth: number`（上限 `MAX_CONST_CALL_DEPTH = 128`，每次 `const fn` 调用递增、返回递减，超限立停返回 `errKind: "recursion_limit"`）；
     - `visitingConsts: Set<string>`（按 `DeclKey` 防常量初始化环，命中返回 `errKind: "cycle"` → `E0342`）；
     - `constCache: Map<string, ConstVal>`（单次求值会话内局部缓存，不跨文件残留）；
   - **`ConstEvalEnv` 适配器接口（打破所有反向依赖）**：
     - `targetPtrBytes: 4 | 8`；
     - `lookupTopConst` / `lookupAssocConst` / `resolveConstParam` / `resolveHostName` / `resolveTypeAlias` / `resolveTypeName`；
     - `lookupConstFn(declKey, bareName)` → 返回 `{ fn: FnDecl; modKey: string; ownerType?: TypeExpr }`（查到无体声明 `body === null` 返回 `no_body` → 失败关闭报 `E0354`）；
     - `lookupInherentConstMethod(hostKey, methodName, receiverTy)` → 返回固有 `impl` 上的 `const fn` 声明与 `implTypeParams` 绑定；
     - `lookupStructDecl(typeKey)` → 返回结构体定义（含合并配对 `.jni`/`.jn` 后的全部 `InvariantClause`/`InvariantBlock` 表达式）；
     - `lookupEnumDecl(typeKey)` → 返回枚举定义；
     - `evalTypeQuery(e, typeSubst)` → 回调委托 `sema/type_id.ts`（代入泛型 `const fn` 当前调用点具体类型实参 `typeSubst` 后求 `sizeof`/`alignof`/`typeid`）；
   - **支持的语言子集（执行语义与 `jrt`/C99 100% 比特级对齐）**：
     - 表达式：全部字面量（含后缀、`f32`/`f64` IEEE 754 规范化）、`GroupExpr`（透明兼容 Surface AST）、一元（`-`/`~`/`!`）、二元（算术/位运算/移位/比较/逻辑短路 `&&`/`||`）、`CastExpr`（`.as<T>()`；禁止 `.try_as<T>()`）、`ConstructExpr`（标量、`[N]T { ... }`、`[N]T { fill: v }`、结构体记录构造并立即强检全部 `invariant` 子句）、`ArrayLitExpr`、`TupleExpr`、`FieldExpr`（结构体字段、元组 `.pN`、关联常量、模块限定常量、枚举单元变体）、`IndexExpr`（定长数组与局部切片下标读写，越界报 `index_out_of_bounds` → `E0354`）、`CallExpr`（自由 `const fn`、固有 `impl` 关联/实例 `const fn`、泛型 `const fn` 具体代入、枚举元组/记录变体构造、`library/builtin/scalars.jni` 已标记 `isConst: true` 的纯内建原语）、`IfExpr`（含 `if x is Pattern`）、`MatchExpr`（全模式匹配与守卫）、`IsTestExpr`、`CoalesceExpr`（`??`）、`ConstBlockExpr`、`TypeQueryExpr`（具体类型或已代入泛型 `const fn` 的 `T`）、`NullExpr`；
     - 语句与局部帧：局部 `val`（含模式解构）、`var`、赋值 `=` 与复合赋值 `+=`/`-=`/`*=`/`/=`/`%=`/`&=`/`|=`/`^=`/`<<=`/`>>=`（支持标量/结构体字段/数组与可变切片元素原位修改，以及 `mut self` / `mut` 形参按引用别名回写）、`ExprStmt`、`If`/`Match`/`GuardStmt`、`WhileStmt`（含 `while is`）、`ForStmt`（区间 `lo..hi` / `lo..=hi`、定长数组与局部切片迭代）、`BreakStmt`/`ContinueStmt`（含 `:label` 标签）、`ReturnStmt`（仅 `const fn` 内合法，`const { ... }` 内静态报 `E0354`）；
     - **局部切片支持**：`const fn` 体内借用局部 `[N]T` 的 `.as_slice()` / `.as_mut_slice()` / `arr[lo..hi]` 以 `{ kind: "slice_ref"; backing: MutableArrayCell; offset: number; len: number; mutable: boolean }` 仅存于求值帧内（支持读写、`.len()`、`.is_empty()`、`.slice()`、`.swap()` 与 `for` 遍历），在返回/回填出口处被静态 `isLiftableConstType` 与动态 `isLiftableConstVal` 双重拦截，绝不逃逸至常量值域。

3. **三大入口统一接入（零平行求值器）**：
   - **入口 A：`verify/decl_check/ctfe.ts` + `sema/check.ts`**（主语义通道）：
     - `sema/check.ts` 将已装载依赖模块（`depMods`）的 `coreOf(dep.implFile)` 收集为 `constFnImplFiles` 透传给 `checkDeclRulesWithIndex` → `buildIndex`（递归覆盖 `dep` 自身的导入闭包，保证跨多层模块调用 `pub const fn` 均可找到 `.jn` 实现体）；
     - `DeclIndex` 新增只读 `constFnBodies: Map<string, FnDecl>`、`constMethodBodies: Map<string, { fn: FnDecl; impl: ImplDecl }[]>` 与 `mergedStructInvariants: Map<string, readonly Expr[]>`，全部严格按 `DeclKey` / `unameOfKey` 建键，绝不把 `dep.implFile` 的私有声明漏进 `idx.fns` / `idx.structs`；
     - `ctfe.ts` 委托 `sema/const_eval.ts` 执行 `const` 声明、`[N]T` 数组长度、常量泛型实参、`ConstBlockExpr` 求值，并按 §2.2 分工发射精确诊断（`E0354` / `E0344` / `E0342` / `E0340`）；
     - 泛型 `const fn` 具体调用点（如 `ilog2(16u64)`）：读取 `callExpr.inst.call.dictArgs`（以及 `implArgs`）构造 `typeSubst: Map<string, TypeExpr>` 传入 `ConstEval`；若调用点位于泛型函数体内部且依赖未实例化 `T`，在定义处不求值（仅做定义处类型与纯度检查），等到具体调用点代入后再求值（严格符合附录 G.3 #3）。
   - **入口 B：`sema/spin_prune.ts`**（`@spin if` 预解析静态条件）：
     - `PruneCtx.constFns` 从 `Set<string>` 升级为 `Map<string, S.FnDecl>`（并收集本模块局部固有 `impl` `const fn` / `struct` / `enum`），在 `@spin if` 条件中遇到本模块 `const fn` 调用或 `const { ... }` 块时，直接调用统一 `sema/const_eval.ts`（传入本模块 Surface AST 适配器），不再报 `E0109`；
     - 保持 `spin.feature(...)`、`@spin if` 条件内的 `sizeof`/`alignof`/`typeid` 与预解析期尚未装载的跨模块导入常量/函数继续报 `E0109`。
   - **入口 C：`sema/type_id.ts`**（经 `sema/const_eval.ts#makeEvalConstInt`）：
     - `buildConstIntIndex` 同步收录本批文件中的 `const fn`、固有 `impl` `const fn`、`struct`（含 `invariant`）、`enum`，使 `makeEvalConstInt`（服务 `layout.ts`、`type_id.ts`、`mono.ts`、`gen.ts` 计算 `[calc_len()]T` 布局尺寸）直接走同一 `evalConstExpr`，零第二套实现。

### 3.2 定义处纯度检查与捕获屏障（`verify/decl_check/const_purity.ts` 或 `ctfe.ts` 统一入口）

在 `decl_check` 内建立单一 `checkConstPurity(dc, node, mode: "const_fn" | "const_block")` 函数，在两个位置调用：
1. **`const fn` 定义处**（`decl_rules.ts:visitFn`，无论是否被编译期调用，确保未被调用的 `const fn` 也在定义处捕获全部纯度违例与非可回填返回类型）：
   - 返回类型检查：非泛型具体返回类型（或泛型 `const fn` 的类型集候选展开）必须满足 `isLiftableConstType`（`(TrivialCopy ∧ ¬IsView) ∨ literal`，对泛型形参 `T` 检查其全部类型集候选或约束是否满足，无约束或可能为 `String`/视图时报 `E0354`；注：带 `T: UnsignedInt` 等标量类型集约束的泛型 `const fn` 返 `T` 或 `isize` 均通过）；
   - 体内逐节点纯度检查：
     - 禁止 `NewExpr`（`new heap` / `new gc` / `new arena` / `new handle` / `new shared` / `new stack`）→ `E0354`；
     - 禁止读写模块级 `static`（通过 `IdentExpr.declKey` / `FieldExpr.declKey` 查 `idx.statics`）→ `E0354`；
     - 禁止 `AwaitExpr`、`MaskStmt`（含 `mask [Unsafe]`）→ `E0354`；
     - 禁止构造或擦除 `dyn Trait`（含 `e.coerce` 含 `ToDyn` 或 `e.ty` 含 `TypeDyn`）→ `E0354`；
     - 禁止函数体内的非 `const` 调用：依据 `CallExpr.inst.callee`（单源！`core/ast.ts:75-81`）：
       - `fn` / `fns`：被调 `FnDecl.isConst !== true` → `E0354`；
       - `trait_method`：trait 方法不可为 `const fn` → `E0354`；
       - `indirect`（函数值/闭包间接调用）→ `E0354`；
       - `builtin`：查 `lookupBuiltinMethod(host, name)?.isConst === true`（来自 `library/builtin/scalars.jni` 单源），否则 → `E0354`（同步拦截 `io.println`、容器堆分配、`to_string`、`try_as` 等全部非纯内建）；
       - `ctor`（变体构造）：允许；
     - 禁止用户自定义非 `const` `@operator` 重载调用（`e.inst.opCall` 所指方法 `isConst !== true` → `E0354`）；
     - 禁止 `CastExpr(checked === true)`（`.try_as<T>()`）、`PropagateExpr`（`?`）、`RaiseStmt`（`raise`）、`CatchExpr`（`const fn` 无 `! E` 错误域）→ `E0354`；
     - 禁止闭包字面量 `ClosureExpr` → `E0354`。
2. **`const { ... }` 内联块处**（`decl_check/check.ts`）：
   - 隔离外层运行期绑定：块内仅可见外层 `constParams`、模块级 `const`、`const fn` 与类型；若标识符命中外层运行期 `env`（形参、`self`、局部 `val`/`var`）报 **`E0344_NON_CONST_EXPR`**（闭环 `p16`）；
   - 设置 `dc.state.ctx.inConstBlock = true`：块内对未实例化泛型形参 `T` 调用 `sizeof<T>()`/`alignof<T>()`/`typeid<T>()` 报 **`E0340_INVALID_TYPE_QUERY_TARGET`**；
   - 块内出现 `ReturnStmt` 报 **`E0354_SPIN_EVAL_ERROR`**；
   - 复用同一 `checkConstPurity(..., "const_block")` 检查块体；
   - 校验块结果类型满足 `isLiftableConstType`（否则报 `E0354`）；
   - 调用统一 `evalConstBlock` 折叠求值并单次提交 `e.constVal` 与 `e.ty`。

---

## 4. 回填值域与双后端折叠落点（交接单 §3 #4）

### 4.1 可回填值域判定 `isLiftableConstType`

与 `sema/predicates.ts` 共享同一套分类规则（零第二套谓词逻辑）：
- 允许类型集合：`t` 展开值别名后满足：
  1. `literal`；
  2. 标量基元：`i8`/`i16`/`i32`/`i64`/`isize`/`u8`/`u16`/`u32`/`u64`/`usize`/`f32`/`f64`/`bool`/`char`；
  3. `TypeNullable(inner)`：当 `inner` 递归可回填（覆盖 `checked_*` 返回 `i32?` 等）；
  4. `TypeArray(elem, N)`：当 `elem` 递归可回填；
  5. `TypeTuple(items)`：当每一项递归可回填；
  6. 名义 `struct` / `enum`（不含 `error` 与不透明堆容器如 `String`/`Vec`/`SlotBuf`）：当其满足 `TrivialCopy ∧ ¬IsView` 且全部字段 / 全部变体载荷递归可回填（带 `seen` 防递归类型环）。
- 明确拒绝：`String`、`[]T`、`mut []T`、`str`、`heap T`、`gc T`、`arena T`、`handle T`、`raw T`、`shared T`、`dyn Trait`、`fn(...)`、`T ! E`、`void`、`never`、含 `NeedsDrop` 的任何结构体/枚举。

### 4.2 `CoreExpr` 注解与双后端无损折叠路径

| 阶段 / 模块 | `ConstBlockExpr` 处理 | `ConstDecl` 处理 | 失败关闭策略 |
| :--- | :--- | :--- | :--- |
| **`core/ast.ts` & `core/const_val.ts`** | `ConstBlockExpr.constVal?: ConstVal`（进 `NON_CHILD_KEYS`） | `ConstDecl.constVal?: ConstVal`（进 `NON_CHILD_KEYS`） | `abstract` 绝不写入 `constVal` |
| **`backend/lower/mono.ts`** | 不再递归 `scanBlock(e.body)`（避免把仅编译期使用的 `const fn` 拉进运行期单态表），仅扫描 `e.ty`（及 `constVal` 中的具体 `struct`/`enum` 类型）登记布局 | 同左，若 `cd.constVal` 已折叠仅确保 `cd.type` 布局已登记 | 未折叠泛型 `impl<T>` 关联常量仍按原路径 `scanExpr(cd.value)` |
| **`backend/lower/cleanup.ts`** | 纯折叠值无运行期析构，`:1076` 改为空操作（替换原 `throw LowerUnsupportedError`），`:240` 返回 `false` | 不变 | 折叠后无局部槽 |
| **`backend/lower/gc_roots.ts` & `gc_guards.ts`** | `exprMayHitSafepoint` 返回 `false`；`walkExprRoots` / `walkExprGuards` 对 `ConstBlockExpr` 为空操作（无安全点、无 GC 根、无守卫） | 不变 | 纯值域绝不含 `GcTrace` |
| **`backend/c99/emit_expr.ts`（+ 新纯辅助 `emit_const.ts` 或放 `emit_expr.ts`）** | `case "ConstBlockExpr":` 调 `emitConstVal(ctx, e.constVal, resTy)`，替换 `:329` 原 `C99UnsupportedError` | `emitIdentExpr:411`、`emitFieldExpr:139, 185` 优先检测 `cd.constVal !== undefined`，直接调 `emitConstVal(ctx, cd.constVal, cd.type)` | `e.constVal === undefined` 时直接抛 `C99CodegenError("UNFOLDED_CONST_BLOCK")`（零回退） |
| **`backend/js/gen.ts` & `arena_elide.ts`** | `gen.ts` `case "ConstBlockExpr":` 调 `emitConstValJs(e.constVal, want ?? e.ty, e.span)`；`arena_elide.ts:1233, 2046` 补 `case "ConstBlockExpr":` 视作纯无害常量 | `emitConst:1846` 优先读 `d.constVal`，直接发射折叠常量；`gen.ts` 保留 `emitFn` 对 `const fn` 正常发射运行期 JS 函数以支持双栖调用 | `e.constVal === undefined` 时抛 `Unsupported` 失败关闭 |

**双端比特级一致关键细节**：
- **整数**：C99 按目标位宽（32/64 位 `intptr_t`/`uintptr_t`、`int8_t`..`uint64_t`）发射，`INT64_MIN` 发射为 `(-9223372036854775807LL - 1LL)`，`INT32_MIN` 发射为 `(-2147483647 - 1)` 规避 C99 词法溢出告警；`jrt` 发射 `rt.int(<v>n, "<ty>")`。
- **浮点**：C99 通过位模式辅助 `jn_const_f32_bits(0x...u)` / `jn_const_f64_bits(0x...ULL)`（内部 `memcpy` 零 strict-aliasing UB）按 `ConstVal.bits` 精确还原 `-0.0`、`NaN`（`0x7fc00000` / `0x7ff8000000000000`）、`±Inf` 与次正规数；`jrt` 同样由 `DataView` / `Float32Array` / `Float64Array` 精确还原比特。
- **聚合值**：`struct` 按 `LayoutRegistry` 字段名生成 C99 复合字面量（零尺寸结构体用现有 dummy 字段规则）、`jrt` 用 `rt.struct(typeName, {...})`；`enum` 按 `LayoutRegistry` 变体 `tag` 与 `payload` 生成 C99 标记联合、`jrt` 用 `rt.enumv(...)`；`[N]T` 与 `arr_fill` 生成 C99 定长数组包装结构、`jrt` 用 `rt.arr(...)`；`tuple` 生成 `.p0`/`.p1` 结构、`jrt` 用 `rt.tuple([...])`；`T?` 生成 `.has_value`/`.value`、`jrt` 用 `null`/内层值；`literal` 走 C99 `ctx.internStaticStr(v)`、`jrt` 走 `rt.strLit(v)`。

---

## 5. `G-65` 闭环方案（已于 2026-12-12 拍板选 A）

1. **`compiler/src/sema/target_config.ts`**：
   - `TargetArch`（`:11`）扩充为 `"x86_64" | "x86" | "aarch64" | "arm" | "wasm32" | "riscv64"`；
   - `TargetOs`（`:10`）扩充为 `"linux" | "macos" | "windows" | "wasi" | "freebsd" | "freestanding"`；
   - `SPIN_TARGET_ARCH_SET`（`:24`）加入 `"x86"`、`"arm"`；`SPIN_TARGET_OS_SET`（`:16`）加入 `"freebsd"`；
   - `KNOWN_UNSUPPORTED_OS_SEGMENTS`（`:152`）移除 `"freebsd"`（保留 `"netbsd"`/`"openbsd"`/`"solaris"` 等）；
   - `KNOWN_32BIT_UNSUPPORTED_ARCHS`（`:170`）移除 `i386`/`i486`/`i586`/`i686`/`x86`/`ia32` 与 `arm`/`armv6`/`armv7`/`armv7a`/`armv7l`/`armv7s`/`thumbv6m`/`thumbv7m`/`thumbv7em`（保留 `riscv32`/`mips`/`mipsel`/`powerpc` 等）；
   - `parseTargetTriple`（`:199-265`）：
     - `i386`/`i486`/`i586`/`i686`/`x86`/`ia32` → `{ kind: "ok", value: "x86" }`，`ptrBytes = 4`；
     - `arm`/`armv6`/`armv7`/`armv7a`/`armv7l`/`armv7s`/`thumbv6m`/`thumbv7m`/`thumbv7em` → `{ kind: "ok", value: "arm" }`，`ptrBytes = 4`；
     - `freebsd` 或 `seg.startsWith("freebsd")` → `{ kind: "ok", value: "freebsd" }`；
   - `detectHostTarget`（`:268-314`）：`process.platform === "freebsd"` → `"freebsd"`；`process.arch === "ia32"` → `"x86"`；`process.arch === "arm"` → `"arm"`。
2. **规范、台账与测试**：
   - 更新 `R19 §3`（`docs/design/specs/reference/19_comptime_and_spin.md:157-166`）封闭集合表格与示例（未覆盖示例改为 `mips` / `solaris`）；
   - 更新 `docs/ledger/spec_gap_ledger.md` 中 `G-65` 总览状态与详情卡片（严格只追加新轨迹行：`待验收（已回填落地）`）；
   - 更新 `compiler/tests/sema/spin_if_tests.ts:570-590`（`i686-pc-windows-msvc` 验证 `spin.target_arch == "x86"` 且 `spin.target_pointer_width == 32`；`armv7-unknown-linux-gnueabihf` 验证 `"arm"` + `32`；`x86_64-unknown-freebsd` 验证 `"freebsd"` + `64`；未知三元组如 `mips-unknown-linux-gnu` / `x86_64-unknown-solaris` 仍失败关闭报 `E0344`）及 `compiler/tests/spec_corpus/E0344/E0344-P5.jn`。

---

## 6. 全仓触点扫描矩阵、逐阶段核对与并发防撞核查（SOP §4.2 #2/#3 + 交接单 §3 #5）

### 6.1 实际检索目录与命令（供验收线同口径复核）

1. 全仓 `ConstBlockExpr` 触点：
   `grep -rn --exclude='*.gen.ts' "ConstBlockExpr" compiler/src/`
2. 全仓 `Expr` 消费点总览（以同级无子表达式 `TypeQueryExpr` 锚定）：
   `grep -rn --exclude='*.gen.ts' 'case "TypeQueryExpr"' compiler/src/`
3. 全仓 `FnDecl` / `ConstDecl` / `ConstBlockExpr` 构造与浅拷贝点：
   `grep -rn --exclude='*.gen.ts' 'kind: "FnDecl"\|kind: "ConstDecl"\|kind: "ConstBlockExpr"' compiler/src/`
4. 全仓 `.jn` / `.jni` 存量 `const fn` / `const {` / `const ...: str` / `G-65` 语料与探针扫描：
   `grep -rn "const fn\|const {" --include="*.jn" --include="*.jni" compiler/ benchmarks/ library/ docs/tests/`
   `grep -rn "const [A-Za-z0-9_]*\s*:\s*\(str\|\[\]\)" --include="*.jn" --include="*.jni" . | grep -v "docs/design/archive/"`
   `grep -rn '"x86"\|"arm"\|"freebsd"' --include="*.jn" --include="*.jni" compiler/ benchmarks/ library/ docs/tests/`

### 6.2 逐阶段触点矩阵（所有检索命中文件逐一标明“改 / 不改，因为…”）

| 流水线阶段 | 文件 | 处置 | 理由与具体改动 |
| :--- | :--- | :---: | :--- |
| **真值源与规范** | `docs/design/specs/reference/14_grammar_reference.md` | **改** | 解除 `ConstFnDecl` / `ConstBlockExpr` 的 `deferred`；`ConstFnDecl` 末项 `Block` 改为 `[ Block ]` |
| | `docs/design/specs/reference/15_diagnostics_registry.md` | **改** | 新增 `E0354_SPIN_EVAL_ERROR`（`现行`）；精确 `E0344` 与 `E0354` 分工 |
| | `library/builtin/scalars.jni` | **改** | 为 §2.3 清单中的全部纯标量/数组/切片/区间原语标 `pub const fn` |
| | `docs/design/specs/reference/17_builtins_registry.md` | **改（生成）** | 经 `builtin-sync` 自动回填表 4 `形态` 列 `` `const` `` |
| | `docs/design/specs/reference/19_comptime_and_spin.md` | **改** | 新增/扩充 `const fn` 与 `const { ... }` 权威正文并转正为“现行”；更新 §3 `G-65` 封闭值集与 §4 门禁表 |
| | `docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md` | **改** | 补充 `.jni` 蓝图允许无体 `pub const fn` 声明、双侧 `const` 配对（`E0114`）及 `.jni` 禁写 `const fn` 体与 `const {}` |
| | `docs/design/specs/proposal/spin_metaprogramming_proposal.md` | **改** | 卷首状态记录 `S3-Spin-3` 实施完成（待独立验收） |
| | `docs/design/specs/tests/regression_catalog.md` | **改** | 更新 `E1`/`E2`/`E11`/`E26` 计数基线与新增回归用例登记 |
| | `docs/ledger/spec_gap_ledger.md` | **改** | `G-65` 总览与卡片状态轨迹只追加推进为“待验收（已回填落地）” |
| **1. 前端解析与门禁** | `compiler/src/grammar/ebnf_sync.ts` | **改** | 移除 `ConstFnDecl`/`ConstBlockExpr` 的 `vnext` 标记 |
| | `compiler/src/grammar/jenny_grammar.spec.ts` / `GRAMMAR_CHECKLIST.md` / `syntax/index.gen.ts` | **改（生成）** | 由 `grammar-sync` 自动生成（禁手改） |
| | `compiler/src/grammar/production_probes.ts` | **不改** | 已有 `ConstFnDecl`（`:43`）与 `ConstBlockExpr`（`:170`）探针，无需变更 |
| | `compiler/src/syntax/core_decl/index.ts` | **改** | 去除 `ConstFnDecl` `E0109` 门禁；`parseTraitDecl`/`parseImplDecl` 拦截 `trait` 与 `impl Trait` 中的 `const fn`（`E0105`） |
| | `compiler/src/syntax/expr_core/index.ts` | **改** | 去除 `ConstBlockExpr` `E0109` 门禁 |
| | `compiler/src/frontend/rd_parser.ts` | **改** | `:1475` 区分 `.jni`（允许无体 `const fn`，禁止带体 `const fn` 报 `E0105_JNI`）与 `.jn`（禁止无体 `const fn`） |
| | `compiler/src/frontend/ast_printer.ts` | **不改** | `:423`（`ConstBlockExpr`）与 `:624`（`d.isConst ? "const "`）已正确支持往返打印 |
| | `compiler/src/frontend/surface_ast.ts` | **不改** | `ConstBlockExpr` 与 `FnDecl.isConst` 已存在，无结构字段变更 |
| | `compiler/src/frontend/blueprint_signature.ts` | **改** | `fnDiffs`（`:433`）新增 `(bf.isConst === true) !== (mf.isConst === true)` 比对报 `E0114` |
| | `compiler/src/check_file.ts` | **改** | `.jni` 蓝图禁令调用扩展为同时拦截 `ConstBlockExpr`（`p13`） |
| **2. Core IR 与中立 `sema/`** | `compiler/src/core/const_val.ts`（新） | **改（新增）** | 定义全量无损中立 `ConstVal` 与 IEEE 754 NaN 规范化工具（零外部依赖） |
| | `compiler/src/core/ast.ts` | **改** | `ConstBlockExpr`/`ConstDecl` 增 `constVal?: ConstVal`；`NON_CHILD_KEYS` 加入 `"constVal"` |
| | `compiler/src/sema/const_eval.ts`（+ 可选纯子模块 `const_eval_builtins.ts`） | **改** | 升级为全仓统一 `ConstEval` 引擎（语句/控制流/循环/递归/局部切片/`invariant`/泛型代入/纯标量原语/双上限，零全局状态、过 `E37`/`E43`） |
| | `compiler/src/sema/builtin_sync.ts` & `builtin_target_alias.ts` & `builtin_index.ts` | **改** | 解析/透传/生成 `isConst` 与 `R17` `const` 形态列；同步生成 `builtins.gen.ts`、`builtins_ast.gen.ts` |
| | `compiler/src/sema/target_config.ts` | **改** | `G-65`：扩充 `"x86"`/`"arm"`/`"freebsd"` 封闭值集、三元组归一与宿主映射 |
| | `compiler/src/sema/spin_prune.ts` | **改** | `.jni` 禁令覆盖 `ConstBlockExpr`；`@spin if` 条件中 `const fn`/`const {}` 委托统一 `sema/const_eval.ts` |
| | `compiler/src/sema/type_subst.ts` | **改** | `:221` `substConstExprParams` 补齐 `CallExpr`/`CastExpr`/`FieldExpr`/`ConstructExpr`/`ConstBlockExpr` 递归代入；`:1838` `rebindTraitContractExpr` 已含 `ConstBlockExpr` 无需改 |
| | `compiler/src/sema/check.ts` | **改** | 收集 `depMods` 的 `coreOf(dep.implFile)` 作为只读 `constFnImplFiles` 透传给 `checkDeclRulesWithIndex`；`.jni` 禁令覆盖 `ConstBlockExpr` |
| **3. 名字解析与静态验证** | `compiler/src/resolve/resolver.ts` | **改** | `walkExpr` 显式增加 `case "ConstBlockExpr": walkBlock(stack, e.body); return;`（与默认行为一致但显式化以便防线核查） |
| | `compiler/src/verify/decl_check.ts` & `decl_index.ts` & `context.ts` & `codes.ts` | **改** | 接透传 `constFnImplFiles` 建 `constFnBodies`/`constMethodBodies`/`mergedStructInvariants`；登记 `E0354`；`FnCtx` 增 `inConstBlock`；`context.ts` 复用 `core/const_val.ts` |
| | `compiler/src/verify/decl_check/ctfe.ts` | **改** | 委托统一 `sema/const_eval.ts`；升级 `isValidConstType` → `isLiftableConstType`；新增单一 `checkConstPurity` 与 `evalConstBlockForCheck` |
| | `compiler/src/verify/decl_check/synth.ts` & `check.ts` & `unprovable.ts` & `decl_rules.ts` | **改** | `synthRaw` 支持 `ConstBlockExpr`；`checkRulesAt` 对 `ConstBlockExpr` 实施隔离捕获屏障（`E0344`）、`inConstBlock` 禁未实例化 `T`（`E0340`）、纯度/回填检查与 `constVal` 折叠提交；`unprovable.ts:118` 移除 `ConstBlockExpr` 豁免；`decl_rules.ts` 在 `const fn` 定义处跑纯度/返回类型检查与 `trait`/`impl Trait` 兜底拦截 |
| | `compiler/src/verify/decl_check/patterns.ts` | **不改** | `:770` `isNominal` 对 `ConstBlockExpr` 返回 `false`，强制 `val x: T = const { ... }` 显式类型标注，符合 `R01 §1.1` |
| | `compiler/src/verify/borrow_cfg/ir.ts` & `build.ts` | **改** | `BcExpr` 新增 `const_block` 节点，`:764` 旁补 `case "ConstBlockExpr":`；`:1787` 合成 `FnDecl` 仅用于临时体包装不丢 `isConst` |
| | `compiler/src/verify/ownership/flow.ts` & `origin.ts` | **改** | `checkExpr` 在隔离帧中检 `const_block` 内部所有权（捕获块内 `E0106`/`E0201`/`E0202`），不污染外层流；`origin` 返回空来源 |
| | `compiler/src/verify/effect_inferencer.ts` | **改** | `scanExpr` 显式补 `case "ConstBlockExpr": return;`（折叠后零运行期效果） |
| | `compiler/src/verify/bounds_prover.ts` | **改** | `scanExpr` 显式补 `case "ConstBlockExpr": walkBlock(ctx, x.body, childEnv(e), listed); return;`（不污染外层事实） |
| | `compiler/src/verify/ffi/unsafe_boundary.ts` | **不改** | `:542` 已遍历 `ConstBlockExpr.body`，自动拦截块内非法 `Unsafe` |
| | `compiler/src/verify/spec_purity.ts` | **不改** | `:120, 571, 699` 已完整遍历 `ConstBlockExpr.body` |
| | `compiler/src/verify/ty_coverage.ts` | **不改** | 反射遍历自动断言 `ConstBlockExpr` 及其内部所有值表达式 100% 具 `ty`（`NON_CHILD_KEYS` 跳过 `constVal`） |
| **4. 降级层与双后端** | `compiler/src/backend/lower/mono.ts` | **改** | `:2150` `ConstBlockExpr` 改为仅登记结果与 `constVal` 所需类型布局，不把纯编译期 `const fn` 调用拖入运行期单态表 |
| | `compiler/src/backend/lower/cleanup.ts` | **改** | `:240` 返回 `false`，`:1076` 改为折叠后空操作（移除 `throw LowerUnsupportedError`） |
| | `compiler/src/backend/lower/gc_roots.ts` & `gc_guards.ts` | **改** | `ConstBlockExpr` 无安全点、无 GC 根、无守卫（`exprMayHitSafepoint` 返 `false`，walk 为空操作） |
| | `compiler/src/backend/c99/emit_expr.ts` & `emit_agg.ts` & `context.ts` | **改** | 新增 `emitConstVal` 支持全部可回填类型与 IEEE 754 比特级浮点；`emit_expr.ts:329` 消费 `ConstBlockExpr.constVal`；`emitIdentExpr:411` & `emitFieldExpr:139, 185` 优先消费 `ConstDecl.constVal`；`:1009` 合成 `FnDecl` 仅用于运行时包装不丢 `isConst` |
| | `compiler/src/backend/js/gen.ts` | **改** | 新增 `emitConstValJs` 支持全部可回填类型与比特级浮点；补 `case "ConstBlockExpr":`；`emitConst:1846` 优先消费 `d.constVal`；`:2933` 合成 `FnDecl` 不涉及 `const fn` |
| | `compiler/src/backend/js/arena_elide.ts` | **改** | `:1233, 2046` 补 `case "ConstBlockExpr":` 视作纯无害/非逃逸常量 |
| **5. 守卫与测试** | `compiler/tools/lower_import_guard.ts` | **按需改** | 仅当 `const_eval` 拆出纯子模块 `sema/const_eval_builtins.ts` 时同步登记进 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES` |
| | `compiler/tests/spec_corpus/E0109/E0109-N21.jn` & `E0109-N22.jn` | **改** | `const fn` / `const {}` 已解禁，按 `S3-Spin-2` 改 `E0109-N23` 先例转为测尚未开放的 `S3-Spin-4` 形态（如 `pub @spin fn<T>` 与 `@spin if alignof<i64>()`） |
| | `compiler/tests/spec_corpus/E0354/`（新增） & `E0344/E0344-P5.jn` | **改** | 按“一分支一文件”补齐 `E0354` 全部独立子分支语料与 `G-65` 正反例 |
| | `compiler/tests/sema/spin_if_tests.ts` & `const_fn_tests.ts`（新） | **改** | 更新 `G-65` 三元组单测；新增 `const fn` / `const {}` 全维度单元测试 |
| | `compiler/tests/tools/c99_diff.ts`（`E50`） | **改** | 新增 `const { f(x) } == f(x)` 64/32 位双端比特级差分用例组 |
| | `compiler/tests/grammar/run_tests.ts` & `diagnostics/run_tests.ts` & `builtins/run_tests.ts` | **改** | 更新 `vnext` 产生式集合、诊断码总数（158→159 / 124→125）与内建 `isConst` 校验断言 |
| **6. 严禁触碰区（并发防撞）** | `compiler/src/fv/vir_lower.ts`（`:852, 1305` 命中） | **不改** | **严禁修改 `compiler/src/fv/**`、`compiler/tests/fv/**` 与 `library/std/`**（与车道 E `B-20261213-fvm-2` 物理 0 重叠） |

### 6.3 明确不改什么（严禁扩 scope）

- ❌ 不实现 `@spin fn<T>`、`@spin for $k`、`@spin error`、`$` 词法与 `.spun/` 两阶段管线（留待 `S3-Spin-4`）；
- ❌ 不放开 `spin.feature(...)` 与 `Tapestry.toml [features]`（继续报 `E0109`）；
- ❌ 不允许 `const fn` 接受或返回 `type`（2026-12-12 `G-60` 裁定已锁死）；
- ❌ 不新增 `library/builtin/scalars.jni` 中不存在的标量方法（`div_euclid`/`rem_euclid`/`midpoint`/整数 `abs`）；
- ❌ 不修改 `compiler/src/fv/**`、`compiler/tests/fv/**` 与 `library/std/`；
- ❌ 不修改全局 `docs/tests/fuzz_seeds.json`（编排模式只追加写入本批次表）。

---

## 7. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | 防线维度与 AST 消费点 | 失败关闭行为（精确诊断码 / 内部断言） |
| :--- | :--- | :--- |
| **FC-1** | **`.jni` 蓝图禁令与配对一致**（`rd_parser.ts`、`spin_prune.ts`、`blueprint_signature.ts`） | `.jni` 中带体 `const fn` 或任意位置 `ConstBlockExpr` 报 `E0105_JNI_PARSE_ERROR`；`.jn` 中无体 `const fn` 报 `E0105_JN_PARSE_ERROR`；`.jni`/`.jn` 两侧 `const` 修饰符不一致报 `E0114_BLUEPRINT_SIGNATURE_MISMATCH` |
| **FC-2** | **`trait` 与 `impl Trait` 禁 `const fn`**（`syntax/core_decl/index.ts`、`verify/decl_check/decl_rules.ts`） | 解析期直接报 `E0105`；`decl_rules.ts` 对任何落在 `TraitDecl` 或 `ImplDecl(forType !== null)` 中的 `FnDecl(isConst === true)` 兜底报 `E0354_SPIN_EVAL_ERROR` |
| **FC-3** | **`const { ... }` 外层捕获屏障**（`verify/decl_check/check.ts`、`synth.ts`） | `ConstBlockExpr` 内引用外层运行期形参/`self`/局部 `val`/`var` 报 `E0344_NON_CONST_EXPR`（不静默读取也不报 `E0348`）；引用真正未声明名仍由 `resolver` 报 `E0347` |
| **FC-4** | **泛型内 `const { sizeof<T>() }` 边界**（`verify/decl_check/check.ts`） | `dc.state.ctx.inConstBlock === true` 时，`TypeQueryExpr` 命中未实例化泛型形参 `T` 报 `E0340_INVALID_TYPE_QUERY_TARGET`；泛型 `const fn` 体内非 `const {}` 位置的 `sizeof<T>()` 合法放行并在具体调用点折叠 |
| **FC-5** | **定义处纯度与非可回填返回类型全覆盖**（`verify/decl_check/ctfe.ts`） | `const fn` 定义处与 `const { ... }` 内命中任意 `NewExpr` / `static` / `AwaitExpr` / `MaskStmt` / `ClosureExpr` / `dyn` 擦除 / `PropagateExpr` / `RaiseStmt` / `CatchExpr` / `try_as` / 非 `const` 函数或方法或内建调用 / 非 `const` 算符 / `const {}` 内 `ReturnStmt` / 返回类型非 `(TrivialCopy ∧ ¬IsView) ∨ literal`，一律报 `E0354_SPIN_EVAL_ERROR` |
| **FC-6** | **内建 `const` 资格单一真值源**（`library/builtin/scalars.jni` → `builtin_sync.ts` → `builtin_index.ts`） | `ConstEval` 与 `checkConstPurity` 仅认 `lookupBuiltinMethod(host, name)?.isConst === true`；未标 `isConst` 或 `ConstEval` 未实现的内建方法一律失败关闭报 `E0354`，绝不静默跳过 |
| **FC-7** | **步数与递归深度硬上限**（`sema/const_eval.ts`） | 单次根求值 `steps > 1_000_000` 或 `callDepth > 128` 立即中止返回 `step_limit`/`recursion_limit` → 报 `E0354_SPIN_EVAL_ERROR`；永不卡死或爆 JS 栈 |
| **FC-8** | **编译期 `struct invariant` 强检**（`sema/const_eval.ts`、`decl_index.ts`） | 构造带 `invariant`（含从配对 `.jni` 继承的 `invariant`）的 `struct` 时逐条求值断言；任一为假或求值失败立即报 `E0354_SPIN_EVAL_ERROR`，绝不产非法常量实例 |
| **FC-9** | **编译期算术/移位/下标越界拦截**（`sema/const_eval.ts`） | `const fn` / `const {}` 内整数加减乘除溢出、除零/取模除零、`MIN % -1`、移位量 `< 0` 或 `>= bitWidth`、定长数组或局部切片下标 `< 0` 或 `>= len`、切片范围越界，一律报 `E0354_SPIN_EVAL_ERROR`（直接非调用标量 `const` 表达式保持 `E0344`） |
| **FC-10** | **跨模块无体外部 `const fn` 与常量环**（`sema/check.ts`、`decl_index.ts`、`sema/const_eval.ts`） | 仅见 `.jni` 而无 `.jn` 实现体（`body === null`）的外部 `const fn` 在编译期调用失败关闭报 `E0354_SPIN_EVAL_ERROR`；模块内与跨模块常量初始化环按 `DeclKey` 检测报 `E0342_CYCLIC_TYPE_OR_CONST` |
| **FC-11** | **局部切片不逃逸 & 动态回填门卫**（`sema/const_eval.ts`） | 内部 `slice_ref` 值禁止作为顶层 `const` 或 `const {}` 返回值回填；回填前双重校验 `isLiftableConstVal(val)`，违例失败关闭报 `E0354` |
| **FC-12** | **IEEE 754 浮点跨平台比特确定性**（`core/const_val.ts`、`sema/const_eval.ts`、`c99/emit_expr.ts`、`js/gen.ts`） | 所有 `f32`/`f64` 运算结果若 `Number.isNaN(v)` 统一规范化为正静默 NaN（`0x7fc0_0000n` / `0x7ff8_0000_0000_0000n`）；C99 与 `jrt` 按 `ConstVal.bits` 精确发射，不经十进制文本舍入 |
| **FC-13** | **AST 覆盖与非子字段隔离**（`core/ast.ts`、`verify/ty_coverage.ts`） | `"constVal"` 必须写入 `NON_CHILD_KEYS`；`ConstBlockExpr` 及其块体内全部值位置表达式 100% 写入 `ty` 且无 `OPAQUE`（由 `E36` 守卫） |
| **FC-14** | **下游分析消费者闭环**（`borrow_cfg/build.ts`、`ownership/{flow,origin}.ts`、`effect_inferencer.ts`、`bounds_prover.ts`、`arena_elide.ts`） | `ConstBlockExpr` 在 `borrow_cfg`/`ownership` 中完成块内可变性/借用检查且返回空来源，不污染外层流；在 `effect_inferencer`/`bounds_prover`/`arena_elide` 中有显式分支，绝不落入未知节点静默放行 |
| **FC-15** | **降级层与双后端未折叠失败关闭**（`lower/{mono,cleanup,gc_roots,gc_guards}.ts`、`c99/emit_expr.ts`、`js/gen.ts`） | `ConstBlockExpr` 进入 C99/`jrt` 发射时若 `e.constVal === undefined` 立即抛内部错误（绝不回退成未实现或运行期重算）；`lower/` 全程无安全点/无守卫/无清理泄漏 |
| **FC-16** | **`G-65` 未知目标仍失败关闭 & 架构守卫**（`sema/target_config.ts`、`E37`/`E43`） | `"mips"`/`"riscv32"`/`"solaris"` 等未覆盖三元组保持 `unsupported`，仅在 `@spin if` 实际求值时报 `E0344`；`sema/const_eval.ts` 保持零全局可变状态（`E37`）与零反向依赖（`E43`） |

---

## 8. 探针维度、批次 Fuzz 种子规划与验证计划

1. **逐分支规范语料（`compiler/tests/spec_corpus/E0354/`，一分支一文件防变异逃逸）**：
   - `E0354-N1`：调用非 `const` 运行期函数；
   - `E0354-N2`：调用含 I/O 副作用的非 `const` 内建（`p11` 等价）；
   - `E0354-N3`：域分配 `new heap` / `new gc` / `new stack`（`p11` 等价）；
   - `E0354-N4`：读写全局 `static`；
   - `E0354-N5`：递归深度超过 `MAX_CONST_CALL_DEPTH = 128`（`p10` 等价）；
   - `E0354-N6`：循环步数超过 `MAX_CONST_STEPS = 1_000_000`；
   - `E0354-N7`：编译期 `struct invariant` 违例（`Duration` 样式 `nanos >= 1_000_000_000`）；
   - `E0354-N8`：`const fn` 编译期除零 / 整数溢出 / 移位越界；
   - `E0354-N9`：`const fn` 编译期数组或切片下标越界；
   - `E0354-N10`：无 `.jn` 实现体的外部 `pub const fn` 编译期求值失败；
   - `E0354-N11`：`const fn` 返回非可回填类型 `String`；
   - `E0354-N12`：`const { ... }` 产出视图类型 `[]i32` / `str`；
   - `E0354-N13`：`const { ... }` 内使用 `return` 语句；
   - 配套 `E0344` / `E0340` / `E0342` / `E0105` / `E0114` 语料：`const { rt_arg }` 捕获外层运行期形参（`p16`）、`const { sizeof<T>() }`（`E0340`）、跨模块常量环（`E0342`）、`trait` / `impl Trait` 写 `const fn`（`E0105`）、`.jni` 写带体 `const fn` / `const {}`（`p13`）、`.jni`/`.jn` `const` 修饰符不匹配（`E0114`）、`G-65` `"x86"`/`"arm"`/`"freebsd"` 正例与 `"mips"`/`"solaris"` 反例。
2. **双后端差分（`E50` `c99_diff.ts` 64 位 + 32 位）**：
   - 验证 `const { f(x) } == f(x)` 比特级一致：递归 `fib(10)`、循环累加、局部数组切片读写、纯值 `struct`（含 `Duration`-like `invariant` 与方法）、纯值 `enum`、`T?`（`checked_add`）、`literal`、类型集泛型 `pub const fn ilog2<T: UnsignedInt>`、硬件原语（`leading_zeros`/`wrapping_*`/`saturating_*`/`checked_*`/`overflowing_*`/`rotate_*`/`reverse_bits`/`swap_bytes`/`widening_mul`/`carrying_add`/`borrowing_sub`/`to_le_bytes`/`from_le_bytes`/`to_bits`/`from_bits`/`mul_add`/`total_cmp`）、IEEE 754 NaN/`-0.0`、`[calc_len()]u8`、跨模块 `pub const fn` 与 `@spin if` 调用本地 `const fn`。
3. **批次新种子 Fuzz 规划（不修改全局 `docs/tests/fuzz_seeds.json`）**：
   - 已核对本批次表 [`docs/orchestrator/batches/B-20261213-s3-spin-3/fuzz_seeds.json`](../../orchestrator/batches/B-20261213-s3-spin-3/fuzz_seeds.json) 号段 `[821093000, 821094000]`，已顺序领取 **`821093000`**（`phase: "IMPLEMENTING"`）追加写入本批次表并实跑 `node tools/fuzz.ts --n 3000 --seed 821093000 --show 0`（实测见 §14）。
4. **撤回变异锁（G4 在导出副本上执行 3～4 刀）**：
   - 撤回 `MAX_CONST_CALL_DEPTH`/`MAX_CONST_STEPS` 限制 → `E0354` 门禁必红；
   - 撤回 `struct invariant` 编译期强检 → `Duration invariant` 语料必红；
   - 撤回 `ConstBlockExpr` 外层捕获隔离 → `p16` 语料必红；
   - 撤回 `scalars.jni` `isConst` 透传 → 泛型 `ilog2<T: UnsignedInt>` 测试必红。

---

## 9. 影响面预测（`impact-predict`）

> 说明：`compiler/tests/spec_corpus/E0109/E0109-N21.jn`、`E0109-N22.jn` 与 `library/builtin/scalars.jni` 将在本单修改内容，按 `impact_scan.ts` 口径内容不同文件不列入四类对比；以下为内容保持不变但诊断预期变化的全部存量 `.jn`/`.jni` 文件：

```json impact-predict
{
  "expected_new_reject": [
    "docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/defect/d1_generic_eq_struct_fold.jn",
    "docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/defect/d1b_generic_eq_enum_fold.jn",
    "docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/rework/defect/q12_literal_vs_fill.jn"
  ],
  "expected_new_accept": [
    "docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/p08b_const_fn_and_const_block_pos.jn",
    "docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/defect/d2_tuple_field_proj.jn",
    "docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/defect/d3_generic_impl_ret_T.jn",
    "docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/defect/d4_neg_literal_min_const_eval.jn",
    "docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/defect/l01_d475_neg_lit_direct_const.jn",
    "docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/rework/defect/q9b_own_in_const_fn.jn"
  ],
  "expected_other_change": [
    "compiler/tests/spec_corpus/E0105/E0105-N46.jn",
    "docs/tests/2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/f07_decreases_const_fn_trait.jn",
    "docs/tests/2026-12-12_s3_spin_1_acc_probes/a07_live_const_fn_e0109_neg.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_paired_sig_closeout_acceptance_probes/cases/h40_d264_jn_restates_with_different_type/case.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-26_paired_sig_closeout_acceptance_probes/cases/h40_d264_jn_restates_with_different_type/case.jni"
  ]
}
```

逐条说明：
- `p08b_const_fn_and_const_block_pos.jn`：基线因 `const fn` / `const {}` 门禁报 4 错（`E0109`×2 + `E0344` + `E0345`），本单落地后零诊断通过（新增接受）；
- `E0105-N46.jn`、`f07_decreases_const_fn_trait.jn`、`a07_live_const_fn_e0109_neg.jn`：基线除原有 `E0105`/`E0501` 外还叠报了 `const fn` 的 `E0109`，解禁后 `E0109` 消失但保留原有 `E0105`/`E0501`（其他诊断变化）；
- `h40_d264_jn_restates_with_different_type/{case.jn,case.jni}`：配对文件 `case.jn` 含 `const K: str = "x"`（基线已报 `E0317`），本单将顶层 `const` 可回填类型严格收口至 `(TrivialCopy ∧ ¬IsView) ∨ literal`（移除 `str` 视图）后叠加报 `E0344`（以 `case.jn` 或配对入口 `case.jni` 检查均产生同一 `E0344`，属同源其他诊断变化）；
- `rework/defect/q12_literal_vs_fill.jn`（返工轮 2）：原探针第 29 行写 `const BUF: [fil()]u8 = [4]u8 { fill: 1 }` 复现修复前 `[fil()]u8` 错算为 `[4]u8` 的健全性缺陷；修复 F 后 `[fil()]u8` 正确定型为 `[9]u8`，第 29 行由 0 诊断转为 `E0345_TYPE_MISMATCH`（`[4]u8` 不可赋给 `[9]u8`），临时将第 29 行改为 `[9]u8` 时 `--fn t` 在 jrt / C99-64 / C99-32 全部通过（并已等价固化进 `E0355-P4.jn`）；
- `rework/defect/q9b_own_in_const_fn.jn`（返工轮 2）：修复 G 支持 `OwnExpr` 后，由 `E0355` 转为 0 诊断并在 jrt / C99-64 / C99-32 均返回 `40`；
- `rework/defect/q10_tuple_edges.jn`、`q11_place_writes.jn`（返工轮 2，静态前后均 0 诊断不入静态变更集）：修复 F 后运行期 `--fn t` 在 jrt / C99-64 / C99-32 均由失败转为通过。

---

## 10. 待用户裁定项

无

---

## 11. 请验收线确认项

以下 4 项均在现行规范与交接单中有明确依据，请核对线在 `step0_notes` 中确认工程口径：

1. **算术溢出/除零/移位越界在 `E0344` 与 `E0354` 之间的精确边界**：
   - **依据**：现行 `R15` `E0344_NON_CONST_EXPR` 及既有语料/单测（`E0344-N1.jn` `const BAD_DIV = 10 / 0`、`E0344-N5.jn` `typeid<Gn<(1 / 0)>>()`、`builtins/run_tests.ts:396-398`、`spin_if_tests.ts:525`）已锁定直接标量常量表达式的除零/溢出/移位越界报 `E0344`；交接单 §2.1 #2 与 §2.3 #4 要求编译期求值故障报 `E0354_SPIN_EVAL_ERROR`。
   - **拟采用口径**：不经 `const fn`/`const {}` 的直接标量常量表达式故障继续报 `E0344`（零破坏既有语料与单测）；进入 `const fn` 调用或 `const { ... }` 块后的全部算术溢出/除零/取模除零/移位越界/下标越界一律报 `E0354_SPIN_EVAL_ERROR`。
2. **非可回填值域的诊断码分工（交接单 §2.3 #2 明确要求第 0 步对齐）**：
   - **依据**：交接单 §2.3 #2（"报 `SPIN_EVAL_ERROR` 或 `E0344`，第 0 步对齐精确诊断码"）与现行 `ctfe.ts:444-450` / `p05_const_slice_struct.jn`。
   - **拟采用口径**：`const fn` 声明返回类型或 `const { ... }` 结果类型违反 `(TrivialCopy ∧ ¬IsView) ∨ literal`（如 `String`/`[]T`/`str`/`heap T`）报 `E0354_SPIN_EVAL_ERROR`；顶层/成员 `const X: T = ...` 声明本身类型 `T` 不满足可回填值域继续报 `E0344_NON_CONST_EXPR`。
3. **标量内建原语 `const` 清单边界（`f32`/`f64` 超越函数与 `scalars.jni` 现存方法核实）**：
   - **依据**：`P-30 §3.3.2`（跨平台比特级确定性）与附录 G.3 #3、交接单 §2.2。
   - **拟采用口径**：① `library/builtin/scalars.jni` 采用原生 `pub const fn` 单源标注（`R17` 表 4 `形态` 列记 `` `const` ``），覆盖全部定宽整数/浮点的确定性位/硬件算术/IEEE 754 代数原语（含 `isize`/`usize` 自动透传）以及 `char`/`Array`/`Slice`/`MutSlice`/`Range`/`RangeInclusive` 纯方法；② 排除平台 `libm` 舍入差异的超越函数（`sin`/`cos`/`exp`/`ln`/`powf` 等）与 `char.encode_utf8`；③ 确认 `div_euclid`/`rem_euclid`/`midpoint`/整数 `abs` 现行 `scalars.jni` 并不存在，本单不臆造新内建方法。
4. **`.jni` 蓝图对 `const { ... }` 的禁止范围**：
   - **依据**：交接单 §2.1 #1（"禁止在 `.jni` 写函数体或 `const { ... }` 块（探针 `p13`）"）与 `R19 §2.1`（`checkSpinIfInBlueprint` 覆盖全部 `.jni` 围栏）。
   - **拟采用口径**：`.jni` 蓝图任意围栏中出现 `ConstBlockExpr` 或带体 `const fn` 一律报 `E0105_JNI_PARSE_ERROR`（`jenny_test` 中可直接按运行期调用 `pub const fn` 断言，无需 `const {}`）。

---

## 12. 需留意事项（告知）

1. **交接单 §2.2 示例方法名与现行 `library/builtin/scalars.jni` 核对差异**：经脚本扫描 `scalars.jni` 全量 493 条声明，交接单 §2.2 举例提到的 `div_euclid`、`rem_euclid`、`midpoint` 与整数 `abs` 并不在现行内建蓝图（`scalars.jni` / `R17`）中（有符号整数已有 `checked_abs`/`wrapping_abs`/`saturating_abs`/`unsigned_abs`/`overflowing_abs`，`f32`/`f64` 有 `abs`），且 `i8`/`u8`/`isize`/`usize` 不含 `to_le_bytes`/`from_le_bytes`；遵守规范铁律不擅自新增未拍板内建方法，现行 396 项纯标量/数组/切片/区间原语均已标注 `pub const fn` 并同步至 `R17` 与 `builtins.gen.ts`。
2. **码号裁定（`E0354` → `E0355_SPIN_EVAL_ERROR`）**：按第 0 步核对补充，已拍板 `P-23b` 占用 `E0354`，本单改登记 `E0355_SPIN_EVAL_ERROR`（状态 `现行`），未在 `R15` 登记或预留 `E0354`。
3. **同源根治 C99 32 位 `-O0` 下 `fmax(-0.0, +0.0)` 返回 `-0.0` 问题（根本解决）**：在 `E50` 32 位差分实测中发现 Linux 32 位 glibc `-O0` 的标准库 `fmax(-0.0, +0.0)` 返回 `-0.0`（ISO C99 对带符号零顺序未作硬规定），与 64 位/`-O2`/`jrt`/`ConstEval` 的 IEEE 754 `-0.0 < +0.0` 不一致；已在 `compiler/src/backend/c99/emit_decl.ts` 与 `emit_builtin.ts` 根治为内联 `__jn_fmin`/`__jn_fmax`/`__jn_fminf`/`__jn_fmaxf`（严格按 IEEE 754 处理 NaN 与 `-0.0 < +0.0`），确保 `const { f(x) } == f(x)` 在 64/32 位双端比特级一致。
4. **M1a 撤回变异捕获并根治 `const fn` 复合赋值（`+=`/`-=`）误拦截（根本解决）**：初版 `checkConstPurity` 将 `AssignStmt` 伪装为 `CallExpr` 传入 `checkResolvedCallee`，导致内建标量 `+=`/`-=` 被误拦为非 `const` 内建方法（同时掩盖了 `E0355-N6` 步数超限分支）；已于 `83cd4299a` 根本修复（直接传入 `as`，仅拦截用户非 `const` `@operator`，放行内建标量复合赋值），`E0355-N1`～`N15` 逐条复核全部命中精确预期文案，并在 `const_fn_tests.ts` 补 `compound_sum` 正例锁定。
5. **本版失败关闭边界（按 `step0_notes` 明确告知）**：`ClosureExpr` 闭包字面量与 `const { ... }` 内的 `return` 语句在 `R19` 中尚无独立直文条款，本单按失败关闭边界报 `E0355_SPIN_EVAL_ERROR`；未在设计卡 FC-5 之外新增其他禁令。
6. **`--target-arch=x86/arm` 独立开关口径与 `type_utils.ts` 触点**：单独传入 `--target-arch=x86` 或 `--target-arch=arm` 且未配 `--target-bits=32` 时，沿用现有单源指针宽默认策略（不新增报错），`--target=i686-...` / `armv7-...` 三元组自动推导 `ptrBytes = 4`；`compiler/src/verify/decl_check/type_utils.ts:83` 的 `EXPR_KINDS` 已含 `ConstBlockExpr`，无需修改。
7. **历史探针 `p08`/`p10`/`p11`/`p12`/`p13`/`p16` 与跨模块 `@spin if` 边界**：`docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/` 中仅 `p08b` 为 v2 语法，其余 6 份保留 v1 旧语法不改动，全部等价正反例已落入正式 `spec_corpus` 与 `const_fn_tests.ts`；预解析期 `@spin if` 仅放开本模块 `const fn`/`const {}`，跨模块导入常量/函数仍报 `E0109`（语义阶段 `const`/`[N]T`/`const {}` 完整支持跨模块 `pub const fn`）。

---

## 13. 流程摩擦

1. `node tools/orchestrator.ts verify`（`tools/orchestrator/`）在 `preflight` 退出码为 `2`（`impact_scan` 发现预测外诊断变化）时，终端输出仅保留 `preflight` 尾部约 60 行，被紧随其后的第 8 项 `patch_census` 长表占满，截断了第 6 项 `impact_scan` 的预测外文件明细；实施方不得不另跑一次 `node tools/preflight.ts --skip-census` 读取已缓存结果才定位到具体 2 处文件。

---

## 14. 实施阶段记录（`IMPLEMENTING`）

### 14.1 做了什么（全部为根本解决，0 项临时补丁）

| 类别 | 主要文件与核心实现 | 性质 |
| :--- | :--- | :---: |
| **规范与四大真值源同步** | `R01`（顶层 `const` 可回填值域）、`R05`（`.jni` `pub const fn` 无体声明与双侧 `const` 配对）、`R14`（`ConstFnDecl` 末项改 `[ Block ]` 并与 `ConstBlockExpr` 同步移除 `deferred`）、`R15`（新增 `E0355_SPIN_EVAL_ERROR` 现行，不预占 `E0354`）、`R17`（`builtin-sync` 自动回填表 4 396 项 `` `const` `` 形态列）、`R19`（新增 §3 `const fn`/`const {}` 权威正文并补 `G-65` 封闭目标表）；同步 `library/builtin/scalars.jni`（396 项纯标量/数组/切片/区间原语标 `pub const fn`）、`ebnf_sync.ts`、`builtin_sync.ts`、`builtin_index.ts` 及全部 `*.gen.ts` 生成物；推进 `G-65` 与 `P-30` 状态 | **根本解决** |
| **前端放开与蓝图配对** | `syntax/core_decl/index.ts` & `expr_core/index.ts`（解除 `ConstFnDecl`/`ConstBlockExpr` 的 `E0109` 门禁，解析期拦截 `trait`/`impl Trait` 中 `const fn` 报 `E0105`）、`frontend/rd_parser.ts`（`.jn` 禁无体 `const fn`、`.jni` 禁带体 `const fn` 报 `E0105`）、`frontend/blueprint_signature.ts`（`fnDiffs` 比对双侧 `const` 修饰符不一致报 `E0114`）、`sema/spin_prune.ts`（`.jni` 任意围栏禁 `ConstBlockExpr` 报 `E0105`；`@spin if` 支持本模块 `const fn`/`const {}`，跨模块仍 `E0109`） | **根本解决** |
| **统一 `ConstEval` 引擎** | 新增 `core/const_val.ts`（无损 `ConstVal` 与 IEEE 754 规范化静默正 NaN）、`sema/const_eval_builtins.ts`（78 个去重纯内建方法单源实现，含真单次舍入 `ieeeFma` 与 `round_ties_even`/`copysign`/`min`/`max`/`clamp`/`total_cmp`，登记入 `lower_import_guard.ts`）；升级 `sema/const_eval.ts` 为三层统一引擎（`MAX_CONST_STEPS = 1_000_000`、`MAX_CONST_CALL_DEPTH = 128`、局部可变数组与 `slice_ref`、`mut` 参数与 `mut self`、控制流、`struct invariant` 强检、泛型 `typeSubst`、循环检测、零全局可变状态）；更新 `core/ast.ts`（`constVal` 进 `NON_CHILD_KEYS`）、`sema/type_subst.ts`、`sema/check.ts`（透传依赖 `.jn` 实现体闭包 `constFnImplFiles`） | **根本解决** |
| **语义校验与下游消费者** | `resolve/resolver.ts`、`verify/decl_check/{codes,decl_index,context,ctfe,synth,check,unprovable,decl_rules}.ts` & `decl_check.ts`（`isLiftableConstType`、单一 `checkConstPurity`、`ConstBlockExpr` 外层捕获屏障 `E0344` 与 `inConstBlock` `sizeof<T>()` `E0340`、跨模块 `constFnBodies`/`mergedStructInvariants` 隔离不泄入 `idx.fns`、修复直接 `const` `unresolved_query` 不抢报 `E0344` 与 `AssignStmt` 复合赋值纯度放行）；显式闭环 `borrow_cfg/{ir,build}.ts`、`ownership/{flow,origin}.ts`、`effect_inferencer.ts`、`bounds_prover.ts`、`js/arena_elide.ts` | **根本解决** |
| **降级层、双后端折叠与 `G-65`** | `lower/{mono,cleanup,gc_roots,gc_guards}.ts`（折叠后无安全点/守卫/析构，未折叠失败关闭）；`backend/js/gen.ts`（`emitConstValJs`）；新增 `backend/c99/emit_const.ts` 并接入 `emit_decl.ts`/`emit_expr.ts`/`emit_agg.ts`（按 `declIndex` 对齐元组/枚举载荷、`INT64_MIN`/`INT32_MIN` 安全、`__jn_const_f32_bits`/`__jn_const_f64_bits` 按比特发射）；同源根治 `emit_decl.ts`/`emit_builtin.ts` 32 位 `-O0` `fmax(-0.0, +0.0)` 改用 IEEE 754 `__jn_fmin`/`__jn_fmax`；`sema/target_config.ts` & `jenny_cli.ts` 闭环 `G-65`（`x86`/`arm`/`freebsd`） | **根本解决** |
| **正反例、双后端差分与 Fuzz** | 新增 27 份单分支规范语料（`E0355` 17 项 + `E0105`/`E0114`/`E0340`/`E0342`/`E0344` 10 项）、更新 `E0109-N21`/`N22` 与 `E0344-P5`；新增 `tests/sema/const_fn_tests.ts`（7 组）、扩充 `spin_if_tests.ts`（32/32）与 `builtins/run_tests.ts`（34/34）；对齐 `c1_gate`/`typed_core_tests`/`grammar`/`diagnostics` 计数与快照；`c99_diff.ts` 新增 `G8:const_fn` 2 组双后端 64/32 位比特级差分；批次表登记并实跑 fuzz 种子 `821093000` | **根本解决** |

### 14.2 实施期提交记录（`orch/T-20261213-s3-spin-3-const-fn-eval-g65`）

1. `5ffe63040`：`[agy-code] feat(spec+compiler): P-30 S3-Spin-3 const fn/const {} 统一 ConstEval 引擎、标量原语 const 资格与闭环 G-65`（规范、真值源生成物、统一 `ConstEval`、双后端折叠、`G-65`、全量语料/单测/差分、台账与提案状态、批次 fuzz 登记）
2. `0c9dac5f2`：`[agy-code] fix(decl_check): 避免直接 const 中 unresolved_query 抢报 E0344 遮盖 E0340，并补齐配对 case.jni 预测`（修复 `impact_scan` 捕获的 `generic_impl_const_sizeof.jn` `E0340→E0344` 回归并补齐 `case.jni` 预测）
3. `e2cc21666`：`[agy-code] test(c1+core+sema): 对齐 E4 门禁放开、E31 NON_CHILD_KEYS 快照与 E19 tsc 类型收窄`
4. `83cd4299a`：`[agy-code] fix(decl_check): 修复 checkConstPurity 误将内建复合赋值 (+=/-=) 当作非 const 内建方法拦截（M1a 撤回变异发现）`（最终代码提交，已通过 `orchestrator.ts verify` 入账）
5. 本轮后续文档提交：仅更新中性文档 `docs/log/tasks/T-20261213-s3-spin-3-const-fn-eval-g65.md` 与 `docs/handoff/T-20261213-s3-spin-3-const-fn-eval-g65.md`（保留 `verify` 缓存供 `PREFLIGHT` 复用）。

### 14.3 失败关闭防线逐条落点复核（FC-1～FC-16）

- **FC-1**：`frontend/rd_parser.ts`（`.jn` 禁无体、`.jni` 禁带体 `E0105`）、`sema/spin_prune.ts:136`（`.jni` 禁 `ConstBlockExpr` `E0105`）、`frontend/blueprint_signature.ts:442`（`const` 修饰符不一致 `E0114`）。
- **FC-2**：`syntax/core_decl/index.ts`（`trait`/`impl Trait` 禁 `const fn` 报 `E0105`）、`verify/decl_check/decl_rules.ts`（`E0355` 兜底）。
- **FC-3**：`verify/decl_check/check.ts:2617, 2717`（`findConstBlockOuterCaptures` 拦截外层运行期绑定报 `E0344`）。
- **FC-4**：`verify/decl_check/check.ts:1509`（`dc.state.ctx.inConstBlock === true` 拦截 `const { sizeof<T>() }` 报 `E0340`）。
- **FC-5**：`verify/decl_check/ctfe.ts:420-650`（单一 `checkConstPurity` 全覆盖 `const fn` 与 `const {}` 纯度与返回类型检查报 `E0355`）。
- **FC-6**：`library/builtin/scalars.jni` → `sema/builtin_sync.ts` → `sema/builtin_index.ts` → `sema/const_eval_builtins.ts`（`lookupBuiltinMethod(host, name)?.isConst === true` 单源门控）。
- **FC-7**：`sema/const_eval.ts:66-67, 957, 1733`（`MAX_CONST_STEPS = 1_000_000`、`MAX_CONST_CALL_DEPTH = 128` 超限报 `E0355`）。
- **FC-8**：`sema/const_eval.ts:2801` & `verify/decl_check/decl_index.ts`（合并 `.jni`/`.jn` `mergedStructInvariants` 并在编译期构造时强检报 `E0355`）。
- **FC-9**：`sema/const_eval.ts` + `verify/decl_check/ctfe.ts:185`（`const fn`/`const {}` 内溢出/除零/取模/移位/下标越界报 `E0355`，直接标量常量保持 `E0344`）。
- **FC-10**：`sema/check.ts` + `verify/decl_check/decl_index.ts` + `sema/const_eval.ts`（无体外部 `const fn` 报 `E0355`，跨模块常量环报 `E0342`）。
- **FC-11**：`core/const_val.ts` (`isConcreteConstVal`) + `sema/const_eval.ts` + `ctfe.ts` (`isLiftableConstType`)（局部 `slice_ref` 绝不逃逸出口）。
- **FC-12**：`core/const_val.ts`（规范化静默正 NaN `0x7fc0_0000n`/`0x7ff8_0000_0000_0000n`）、`c99/emit_const.ts`（`__jn_const_f32_bits`/`__jn_const_f64_bits`）、`js/gen.ts`（`emitConstValJs`）、`c99/emit_decl.ts` & `emit_builtin.ts`（`__jn_fmin`/`__jn_fmax` IEEE 754 `-0.0 < +0.0`）。
- **FC-13**：`core/ast.ts`（`"constVal"` 进 `NON_CHILD_KEYS`）、`tests/core/typed_core_tests.ts:61`（快照锁定）、`E36 ty_audit` 0 缺 `ty` / 0 冲突。
- **FC-14**：`borrow_cfg/{ir,build}.ts`、`ownership/{flow,origin}.ts`、`effect_inferencer.ts`、`bounds_prover.ts`、`js/arena_elide.ts` 全显式分支闭环。
- **FC-15**：`lower/{mono,cleanup,gc_roots,gc_guards}.ts`、`c99/emit_expr.ts`、`js/gen.ts`（未折叠 `constVal === undefined` 失败关闭抛内部错）。
- **FC-16**：`sema/target_config.ts` & `jenny_cli.ts`（`x86`/`arm`/`freebsd` 闭环，未知 `mips`/`solaris` 仍失败关闭报 `E0344`）；`E37` 9/9 + 0/0、`E43` 147 文件 0 违规。

### 14.4 提交态实测验证汇总（全部为实跑数字）

1. **G2 写用例先跑红基线**：新增 24 条正式语料前跑 `spec_corpus.ts` 为 `3414/3438`（24 条新增用例干净跑红）。
2. **主控统一自检 `node tools/orchestrator.ts verify`（提交 `83cd4299a`，耗时 `1309.0s`，退出码 `0`，已入账）**：
   - `preflight`：通过（跳过第 2 项三件套留待 `PREFLIGHT`；第 1、3、4、5、6、7、8 项全绿，第 9 项未触及 `formal/` 跳过）；
   - `impact_scan`（第 6 项）：**0 处预测外变化**（6 处预测内变化全部匹配）；
   - `patch_census`（第 8 项，当前树 vs 基准树合计）：**`S=102(+1) F=43(+1) T=5 R=214 W=166(+1) K=33 G=13`**（`T`/`R`/`K`/`G` 增幅全为 `0`）；
   - `regress`：**50 / 50 全部通过**（关键项实测：`E1 grammar-check` 零漂移、`E2 diag-check` 159 码 / 29 别名 / 28 故障名、`E4 c1_gate` 8/8、`E5 grammar` 17/17、`E9 sema` 全绿含 `const_fn_tests` 7/7 与 `spin_if_tests` 32/32、`E11 diagnostics` 24/24、`E15 spec_audit` D1=0 / D2=0、`E16 spec_corpus` 3460 条 run 3438/3438 / gap 18 / known 4、`E19 tsc` 0 错误、`E26 builtin-check` 59 类 / 3 错误 / 50 常量 / 688 方法零漂移含 `R17` 396 项 `const`、`E31 typed_core` 21/21、`E36 ty_audit` 8053 单元 / 532094 求值 / 0 冲突、`E37 state_guard` 9/9 + 0/0、`E42 formal_diff` 149/149 + 258/258、`E43 lower_import_guard` 147 文件 0 违规 / 47/47、`E48 libjenny_rt` 18/18、`E49 c99_abi_lower` 19/19、`E50 c99_diff` clang `runtimeDiffPassed=84` + `compileOnlyDriverLimitPassed=4` + `failed=0` & GCC 常驻档通过，含 `G8:const_fn` 64 位 + 32 位比特级差分）；
   - `regress --catalog`：**314 / 314 一致**。
3. **批次新种子 Fuzz（`docs/orchestrator/batches/B-20261213-s3-spin-3/fuzz_seeds.json`，种子 `821093000`，`phase: "IMPLEMENTING"`）**：
   - 命令：`cd compiler && node tools/fuzz.ts --n 3000 --seed 821093000 --show 0`（耗时 52s，退出码 0）；
   - 实测：语料种子 `3006`、变异体 `2047`（跳过 `953`）、参考执行累计 `382035` 步、不可达语句增多 `0`、接受 `290`（干净 `215`，未验证 `75`）、拒绝 `1757`、**健全性缺陷 `0`（内存）/ `0`（类型）**、审计缺陷 `0`。
4. **导出副本 7 刀撤回变异验证（在 `git archive HEAD` 临时目录执行，未改动主工作区，完毕清理）**：
   - **M1a**（撤回 `sema/const_eval.ts:957` `MAX_CONST_STEPS` 检查）：`E0355-N6` 变红（`rc=1`，期望 `E0355`，实际 `-`）；此前首次跑 M1a 时直接揪出 `AssignStmt` 复合赋值误拦 bug 并已于 `83cd4299a` 根治；
   - **M1b**（撤回 `sema/const_eval.ts:1733` `MAX_CONST_CALL_DEPTH` 检查）：`const_fn_tests.ts` 变红（`rc=1`）；
   - **M2**（撤回 `sema/const_eval.ts:2801` `struct invariant` 强检）：`E0355-N7` 变红（`rc=1`，缺 `E0355`）；
   - **M3**（撤回 `verify/decl_check/check.ts:2717` `findConstBlockOuterCaptures`）：`E0344-N23` 变红（`rc=1`，缺 `E0344`、多 `E0348`）；
   - **M4**（撤回 `library/builtin/scalars.jni` `leading_zeros` `const` 标记并 `builtin-sync`）：`E0355-P1` 变红（`rc=1`，多 `E0355`）且 `builtins/run_tests.ts` 变红（`rc=1`）；
   - **M5**（撤回 `frontend/blueprint_signature.ts:442` `const` 修饰符比对）：`E0114-N51` 变红（`rc=1`，缺 `E0114`）；
   - **M6**（撤回 `sema/spin_prune.ts:136` `.jni` `ConstBlockExpr` 禁令）：`E0105-N52` 变红（`rc=1`，缺 `E0105`、多 `E0115`）。

### 14.5 没做 / 交接

- 按范围边界未实现 `@spin fn<T>`、`@spin for $k`、`@spin error`、`$` 词法、`.spun/` 两阶段管线与 `spin.feature(...)`（保持 `E0109` 门禁，留待 `S3-Spin-4`）；
- 未触碰 `compiler/src/fv/**`、`compiler/tests/fv/**`、`library/std/` 与全局 `docs/tests/fuzz_seeds.json`；
- `docs/ledger/spec_gap_ledger.md` 中 `G-65` 已按只追加规则标为 `已回填`（待独立验收通过后按归档 SOP 迁入 `spec_gap_ledger_archive.md`）；`P-30` 卷首与提案总表均已推进至 `S3-Spin-3` 自检通过、待独立验收。

---

## 15. 验收返工轮记录（2026-12-13）

### 15.1 返工清单逐项处理（全部为根本解决，0 项临时补丁）

| 返工条目 | 修复落点与核心实现 | 性质 |
| :--- | :--- | :---: |
| **[A] 泛型 `T: Eq` 自定义 `impl Eq` 失败关闭** | `decl_index.ts` 新增 `constPrivateExplicitEq`（补齐依赖 `.jn` 私有 `impl Eq` / `@operator("==")`）；`ctfe.ts` 在 `makeDeclConstEvalEnv` 透传 `hasExplicitEq`；`const_eval.ts` 新增 `rtValContainsExplicitEq`（未提供 `hasExplicitEq` 时对非 `Ordering` 的 `struct`/`enum` 保守失败关闭）并在 `evalBinaryValues` `==`/`!=` 分支中于直接 `null` 判空后拦截任何含自定义 `impl Eq` / `@operator("==")` 的值及复合值报 `E0355`（核对确认 `rtValEquals` 仅有此一处顶层调用点，`matchPattern` 不经 `rtValEquals`）；新增单分支语料 `E0355-N16.jn`（`struct`）与 `E0355-N17.jn`（`enum`） | **根本解决** |
| **[B] 元组分量 `.pN` 读写** | `const_eval.ts` 新增 `parseTupleFieldIndex`（`/^p(0\|[1-9]\d*)$/`）替换原无效的 `/^\d+$/`（覆盖 `FieldExpr` 读取与 `AssignStmt` 中间路径/末段赋值 3 处）；新增正例语料 `E0355-P3.jn` 与 `c99_diff.ts` `G8:const_fn` 中 `overflowing_mul`/`overflowing_add`/`widening_mul`/`carrying_add` 的 `.p0`/`.p1` 64/32 位双端差分 | **根本解决** |
| **[C] 泛型固有 `impl<T>` `const fn` 返回 `T` 与调用点代入** | `decl_rules.ts:757` 向 `checkConstPurity` 传入外层 `d.typeParams`，`ctfe.ts` 将外层非 const 类型形参及 `Self` 并入 `fnTpSet`；`decl_index.ts` 新增 `constMethodImpls` 并经 `ctfe.ts` / `buildConstIntIndex` 透传 `implTypeParams`；`const_eval.ts` `invokeConstFn` / `inferCallTypeSubst` 从 `callExpr.inst.call.implArgs` / `recvTy` / `targetExpr.ty` 代入 `impl<T>` 实参与 `Self`；补 `E0355-P3.jn` 与 `E50` `Wr<T>.get` / `elem_bytes` 三端差分 | **根本解决** |
| **[D + D475] 负号直作整数字面量最小值** | `const_eval.ts` 新增共用助手 `evalNegIntLiteral`（严格遵守 `R02 §1.1` 第 3 条与 `R01 §2.7`：仅对未加括号的 `-<IntLit>` 先取负再按目标范围拟合，加括号 `-(128)` 仍按常规取负），同时接入第 1 层 `evalConstIntExpr`（直接常量路径，修复并推进 [`D475`](../../ledger/compiler.md#d475) 为 `已修，待独立验收`）与第 3 层 `evalExprRt`（`const fn`/`const {}` 路径）；`E0355-P3.jn` 覆盖 `i8`/`i16`/`i32`/`i64`/`isize` 最小值并在 `E50` 双端验证 | **根本解决** |
| **[E] MA / MB 单因语料与文案锁** | 新增单因语料 `E0355-N18.jn`（仅定义闭包不调用、不触发编译期求值，锁定 MB）与 `E0355-N19.jn`（仅经 `fn` 类型形参间接调用、不含闭包，锁定 MA）；拆分 `const_fn_tests.ts` 用例 2 分别钉住 `"禁止定义闭包表达式"` 与 `"禁止间接函数值或闭包调用"` 文案 | **根本解决** |
| **[小修 + impact-predict]** | `jenny_cli.ts` 第 549/822/1052/1222 行 `--target-os` 用法串补齐 `freebsd`；`target_config.ts` 第 115 行注释示例由 `i686`/`armv7`/`freebsd` 更新为 `mips`/`riscv32`/`solaris`（节号 `R19 §4`）；捕获屏障、`const {}` 可回填与 `return` 报错文案节号对齐 `R19 §3.2`（`spin_prune.ts` `.jni` `const {}` 对齐 `R05 §1 / R19 §3.1`）；更新 §9 `impact-predict` 纳入 `defect/d1`、`d1b`（`expected_new_reject`）与 `d2`、`d3`、`d4`、`l01`（`expected_new_accept`） | **根本解决** |

### 15.2 返工提交与提交态实测结果（代码终版 `137ddccd4`）

1. **返工代码提交**：`137ddccd4`（`[agy-code] fix(const_eval+decl_check): S3-Spin-3 验收返工——泛型 Eq 失败关闭、元组 .pN、泛型 impl<T>、负字面量最小值闭环 D475 与 MA/MB 单因语料`），后续仅提交中性文档 `docs/log/tasks/` 与 `docs/handoff/` 保留 `verify` 缓存供 `PREFLIGHT` 复用。
2. **主控统一自检 `node tools/orchestrator.ts verify`（提交 `137ddccd4`，耗时 `1416.9s`，退出码 `0`，已入账）**：
   - `preflight`：通过（`impact_scan` **0 处预测外变化**；`patch_census` 合计 **`S=102(+1) F=43(+1) T=5 R=214 W=166(+1) K=33 G=13`**，返工轮全部 7 列 0 新增；第 9 项未触及 `formal/` 跳过）；
   - `regress`：**50 / 50 全部通过**；
   - `regress --catalog`：**一致**。
3. **专项与留出探针实测（提交 `137ddccd4`）**：
   - `spec_corpus --only E0355`：**22 / 22 通过**（含新增 `N16`/`N17`/`N18`/`N19`/`P3`）；
   - `tests/sema/const_fn_tests.ts`：**7 / 7 通过**；
   - `tools/c99_diff.ts --filter G8:const_fn`：**2 / 2 通过**（`bits32_native=NATIVE_OK`，64 位 + 32 位双端比特级一致）；
   - `tsc --noEmit`：**0 错误**；`lower_import_guard`：**147 文件 0 违规 / 47/47**；`state_guard`：**27/27 + 9/9**；
   - 独立验收全部 48 条留出探针（`bash docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/run_probes.sh`）：**48 / 48 全部符合期望**——`defect/d1`、`d1b` 报 `E0355`；`defect/d2` 零诊断且三端（`jrt` / C99 64 / C99 32）均为 `14`；`defect/d3` 零诊断且三端均为 `42`；`defect/d4`、`defect/l01` 零诊断；`neg/n08` 数组与可空 `V?` 两处均报 `E0355`。
4. **导出副本返工撤回变异（`git archive HEAD` 临时副本，完毕清理）**：
   - **MA**（撤回 `ctfe.ts` `c.kind === "indirect"` 报错）：`E0355-N19` 变红（`rc=1`，0/1 缺 `E0355`）且 `const_fn_tests.ts` 变红（`rc=1`）；
   - **MB**（撤回 `ctfe.ts` `ClosureExpr` 报错）：`E0355-N18` 变红（`rc=1`，0/1 缺 `E0355`）且 `const_fn_tests.ts` 变红（`rc=1`）；
   - **M_eq**（撤回 `const_eval.ts` `rtValContainsExplicitEq` 守卫）：`E0355-N16` 与 `E0355-N17` 均变红（`rc=1`，0/2 缺 `E0355`）。
5. **本轮告知项与流程摩擦**：
   - 告知项：顺手经共用 `evalNegIntLiteral` 根治基线既有缺陷 [`D475`](../../ledger/compiler.md#d475) 并推进其台账状态为 `已修，待独立验收`；修复 `[A]` 同时补齐了 `neg/n08_composite_eq.jn` 中此前漏拦的 `V? == V?` 分支（该探针现稳定报 2 处 `E0355`）。
   - 流程摩擦：本返工轮无新增流程摩擦（前序轮已上报的 `verify` 截断摩擦不重复上报）。

---

## 16. 验收返工轮 2 记录（Q1 = A，2026-12-14）

### 16.1 返工清单逐项处理（全部为根本解决，0 项临时补丁）

| 返工条目 | 修复落点与核心实现 | 性质 |
| :--- | :--- | :---: |
| **[F] 任意深度 `arr_fill` 槽位写回与同源排查** | 重构 `compiler/src/sema/const_eval.ts`：`materializeArr(sess, cell, span, inside)` 统一带步数上限检查并通过带父槽位 getter/setter 的 `Cell`（`cell.val = arr`）立即回写父槽位；新增 `stepSlotField`（结构体字段 + 元组 `.pN`）与 `stepSlotIndex`（`arr` / 惰性 `arr_fill` / 可变 `slice_ref`）；升级 `evalLValueCell` 递归穿透 `IdentExpr` / `SelfExpr` / `FieldExpr` / `IndexExpr`，使 `s.arr.as_mut_slice().swap(...)`、`s.arr.swap(...)`、`a[1].bump(5)`（`mut self`）与 `mut` 传参全路径共享实时父槽位写回；`AssignStmt` 合并中段与末段逻辑为单循环统一经 `stepSlotField`/`stepSlotIndex` 写入；同步排查 `evalSliceOrArrMethod` 内 `ensureBacking` 统一走 `materializeArr`，确认无其他未写回物化点 | **根本解决** |
| **[F 配套] 系统性 `const { f(...) } == f(...)` 双后端差分守卫** | 新增正例语料 `compiler/tests/spec_corpus/E0355/E0355-P4.jn`（覆盖元组/结构体/嵌套结构体/结构体数组/元组数组中的 `arr_fill` 写入、复合赋值、`.pN` 写入、嵌套 `as_mut_slice().swap`、`mut self` 方法、`[st_arr()]u8` 类型定型与 `OwnExpr`）；`compiler/tests/sema/const_fn_tests.ts` 导出 `collectSystematicConstParityPrograms()`，自动解析全部单文件 `E0355-P*` 与 `const_fn_tests`（`CONST_FN_TEST1_SRC` / `CONST_FN_FLOAT_SRC`）中的非泛型 0 参 `const fn`、顶层非常量字面量 `const` 声明以及带类型标注的 `val x: T = const { ... }`（跳过 NaN 比特位函数），生成 `__const_parity_entry()` 对全部 **5 个程序 / 25+ 条 `const { E } == E`** 在 64/32 位 `jrt` 断言一致（用例 8）；`compiler/tools/c99_diff.ts` 新增 `G8:const_fn:const_fn_systematic_parity`，对全部收集程序在 `jrt`、C99-64、C99-32 三端自动对拍 | **根本解决** |
| **[G] `ConstEval` 支持 `OwnExpr`** | `compiler/src/sema/const_eval.ts` 在第 1 层 `evalConstIntExpr` 与第 3 层 `evalExprRt` 均补充 `case "OwnExpr":`，对可提升值按值语义直接求值 `expr.inner`（遵循 `R19 §3.2`） | **根本解决** |
| **[impact-predict]** | 更新 §9 `impact-predict`：`rework/defect/q12_literal_vs_fill.jn` 计入 `expected_new_reject`（见下方说明），`rework/defect/q9b_own_in_const_fn.jn` 计入 `expected_new_accept`，并补充说明 `q10`/`q11` 运行期转通过 | **根本解决** |

### 16.2 返工轮 2 提交与提交态实测结果（代码终版 `5cd0d1f59`）

1. **返工轮 2 代码提交**：`5cd0d1f59`（`[agy-code] fix(sema): 统一 ConstEval 任意深度 arr_fill 槽位写回、支持 OwnExpr 与系统性双后端差分（返工轮 2）`），后续仅提交纯文档 `docs/log/tasks/` 与 `docs/handoff/` 保留 `verify` 缓存供 `PREFLIGHT` 秒级复用。
2. **主控统一自检 `node tools/orchestrator.ts verify`（提交 `5cd0d1f5`，耗时 `1354.1s`，退出码 `0`，已入账）**：
   - `preflight`：通过（`impact_scan` **0 处预测外变化**；`patch_census` 合计 **`S=102(+1) F=43(+1) T=5 R=214 W=166(+1) K=33 G=13`**，返工轮 2 全部 7 列 0 新增；第 9 项未触及 `formal/` 跳过）；
   - `regress`：**50 / 50 全部通过**；
   - `regress --catalog`：**一致**。
3. **专项与 `rework/` 探针实测（提交 `5cd0d1f59`）**：
   - `spec_corpus --only E0355`：**23 / 23 通过**（含新增 `E0355-P4.jn`）；
   - `tests/sema/const_fn_tests.ts`：**8 / 8 通过**（含用例 8 系统性差分 64/32 位 `jrt`）；
   - `tools/c99_diff.ts --filter G8:const_fn`：**3 / 3 通过**（`bits32_native=NATIVE_OK`，含 `G8:const_fn:const_fn_systematic_parity` 在 `jrt` / C99-64 / C99-32 对拍全部 5 个程序）；
   - `tsc --noEmit`：**0 错误**；`lower_import_guard`：**147 文件 0 违规 / 47/47**；`state_guard`：**27/27 + 9/9**；
   - `rework/defect/` 4 条探针：
     - `q10_tuple_edges.jn`：0 诊断，`--fn t` 在 `jrt`、C99-64、C99-32 全部 `pass`；
     - `q11_place_writes.jn`：0 诊断，`--fn t` 在 `jrt`、C99-64、C99-32 全部 `pass`；
     - `q12_literal_vs_fill.jn`：原文件 L29 为 `const BUF: [fil()]u8 = [4]u8 { fill: 1 }`，修复后 `[fil()]u8` 正确定型为 `[9]u8`，故静态严格报 `E0345_TYPE_MISMATCH`（`[4]u8` 不能进入 `[9]u8` 位置）；在临时副本中将 L29 `[4]u8` 修正为 `[9]u8` 后，`--fn t` 在 `jrt`、C99-64、C99-32 全部 `pass`（且等价场景已固化进 `E0355-P4.jn`）；
     - `q9b_own_in_const_fn.jn`：0 诊断，`--fn r` 在 `jrt`、C99-64、C99-32 均返回 `40`；
   - `rework/pos/`（3 条）全部 0 诊断，`rework/neg/`（6 条）全部命中预期诊断码。
4. **导出副本返工轮 2 撤回变异（`git archive HEAD` 临时副本，完毕清理）**：
   - **M_fill**（注释 `const_eval.ts` `materializeArr` 中 `cell.val = arr;` 写回）：`spec_corpus --only E0355` 变红、`const_fn_tests.ts` 变红、`c99_diff --filter const_fn_systematic_parity` 变红；
   - **M_own**（撤回 `const_eval.ts` `evalExprRt` 中 `case "OwnExpr"`）：`spec_corpus --only E0355` 变红、`const_fn_tests.ts` 变红、`c99_diff --filter const_fn_systematic_parity` 变红。

## 需留意事项（告知）

- `rework/defect/q12_literal_vs_fill.jn` 原文件第 29 行故意写了 `const BUF: [fil()]u8 = [4]u8 { fill: 1 }` 用于复现修复前 `[fil()]u8` 被误算为 `[4]u8` 的缺陷；修复 F 后 `[fil()]u8` 正确定型为 `[9]u8`，因此原文件静态报 `E0345_TYPE_MISMATCH`（`[4]u8` 不能进入 `[9]u8` 位置），已记入 §9 `impact-predict` 的 `expected_new_reject`，并已实测临时将第 29 行改为 `[9]u8` 时 `--fn t` 在 `jrt` / C99-64 / C99-32 三端全通（等价正例已固化至 `E0355-P4.jn`）。
- 本轮同步统一了 `evalLValueCell` 与 `ensureBacking` 的父槽位写回机制，连带覆盖嵌套 `arr_fill` 上的 `s.arr.as_mut_slice().swap(...)`、`s.arr.swap(...)` 与 `a[1].bump(...)`（`mut self`）写回，全部纳入 `E0355-P4.jn` 与系统性差分守卫。

## 流程摩擦

无（前序轮已上报项不重复上报）。
