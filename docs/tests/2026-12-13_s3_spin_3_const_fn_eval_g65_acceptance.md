# 验收报告：T-20261213-s3-spin-3-const-fn-eval-g65（`P-30` 切片 3：`const fn` / `const { ... }` 统一 `ConstEval`、标量原语 `const` 资格、双后端差分 + 闭环 `G-65`）

- **验收方**：`claude-acceptance`（独立验收，编排批次 `B-20261213-s3-spin-3`）
- **验收对象**：`1038bca6`（代码终版 `83cd4299`；相对 merge-base `a569bf44` 改动 115 个文件）
- **基线对照副本**：`/tmp/jenny_orch_export_vUPtuc`（merge-base，只读）
- **留出探针**：[`2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/`](./2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/)（一键复跑：`bash docs/tests/2026-12-13_s3_spin_3_const_fn_eval_g65_acceptance_probes/run_probes.sh`）
- **结论**：**退回返工**（1 项编译期折叠值与运行期不一致的本单缺陷 + 3 项本单范围内保守误拒 + 2 处撤回变异漏测；均为根因清晰的局部修复）

---

## 1. 门禁事实（主控在导出副本代跑，直接采用，未重跑）

| 项 | 实测 | 判读 |
| :--- | :--- | :--- |
| `regress --full` | 50/50 通过（复用 PREFLIGHT 在 `83cd4299` 的实测，之后只改回归不读的文档路径；`E16x --full` 本次实跑通过） | ✅ |
| `regress --catalog` | 一致 | ✅ |
| `patch_census` | 合计 `S=102(+1) F=43(+1) T=5 R=214 W=166(+1) K=33 G=13` | 见 §5，增量来自新增 C99 常量发射器的一处按种类分派，成比例 |
| `impact_scan` | 可比 9860 个文件，预测外变化 0 处 | ✅ |
| 新种子 fuzz `821093001` | 退出码 1；健全性缺陷 0（内存）/ 1（类型）；GC 审计 0；R5b 0 | 唯一缺陷经主控 A-gate 双侧重放判为基线既有，即台账 [`D364`](../ledger/compiler.md#d364) 已登记的同一实例（`E0106-P32` 变异“增加实参”成 `util.take(mut x, mut x)`，fuzz 去包上下文后看不到兄弟模块）；不计入本单 |
| 新种子 fuzz `821093002`（`--gc-fault`） | 退出码 0；0 / 0；GC 审计 0；R5b 0 | ✅ |
| `formal_check` | 未触及 `formal/`，复用 PREFLIGHT 判定 | ✅ |

实施方自报数字核对：`E16` 3438/3438、`E2` 159 码、`E26` 59 类 / 688 方法、`E36` 8053 单元 / 0 冲突、`E43` 147 文件 0 违规、`E50` `runtimeDiffPassed=84` / `compileOnlyDriverLimitPassed=4` / `failed=0`、`patch_census` 合计与增量，均与主控事实块一致。实施期种子 `821093000` 的数字（3006 种子 / 2047 变异体 / 0 缺陷）没有复跑；验收线只采信主控的新种子结果。

---

## 2. 五维留出探针

所有执行类正例都断言 `const { f(x) } == f(x)`，或断言能分辨对错的具体值；每条都跑 `jrt`、C99 64 位、C99 `--target-bits=32` 三端（`--fn t`，退出码 0 表示断言通过）。

| 编号 | 维度 | 构造 | 期望 | 实测 |
| :--- | :--- | :--- | :--- | :--- |
| `pos/h01_local_loop` | ① 本地 | `while` / `for` / `match`、局部可变数组、`const` 数组 | 零诊断；值 285925 | ✅ jrt test 通过；C99 64/32 位均输出 `285925` |
| `pos/h02_prim_diff` | ① 本地 | 36 种整型硬件原语（`rotate_*` 移位量 37/63/64、`wrapping_shl`、`reverse_bits`、`swap_bytes`、`saturating_*`、`overflowing_mul`、`checked_add`、`widening_mul`、`carrying_add`、`to_le_bytes` / `from_be_bytes`、`i8` 运算、负数 `/` `%`）× 4 组边界输入，编译期结果与运行期逐个比较 | 三端相等 | ✅ 0/0/0 |
| `pos/h03_float_diff` | ① 本地 | f64 / f32 的 `+ * / mul_add sqrt round round_ties_even floor ceil trunc fract min max copysign from_bits`，覆盖次正规数、±0.0、`2^52+1`、`0.49999999999999994`、FMA 单次舍入敏感值、f64→f32 窄化；另有 NaN 组：编译期 `to_bits` 等于规范值，运行期断言 `is_nan` | 非 NaN 结果逐位一致 | ✅ 0/0/0（NaN 按“浮点差分口径”不比运行期位模式） |
| `pos/h04_shadow_inner_local` ↔ `h04b_renamed_inner_local` | ④ 同名异源 | `const { val a = 6; sq(a) }` 中的 `a` 遮蔽外层形参 `a`，对照组改名为 `k` | 两组结论一致，捕获屏障不按名字误杀 | ✅ 两组都零诊断，三端均通过 |
| `pos/h04c_for_var_shadow` | ④ | `const {}` 内 `for j` 循环变量与局部 `var` | 零诊断 | ✅ 三端通过 |
| `pos/h05_module_const_in_block` | ① | `const { K * 2 }` 引用模块 `const` | 零诊断 | ✅ 三端通过 |
| `pos/h07_depth128` | ① | 递归恰好 127 / 128 层 | 零诊断 | ✅ |
| `pos/h08_generic_runtime_string` | ① 双栖 | 泛型 `const fn id<T>` 在运行期以 `String` 实参调用，编译期以 `literal` / `isize` 调用 | 零诊断（定义处不过早拒） | ✅ 三端通过 |
| `pos/h10_struct_enum_guard_destructure` | ① | 带载荷枚举 `match`、结构体字段、`guard is some`、元组解构、`mk()[1].y` | 值 255155 | ✅ 三端通过 |
| `pos/h11_fold_composite_values` | ① 双后端折叠 | `const {}` 产出带载荷 / 记录枚举、`[3]Struct`、`(i64.MIN, -0.0, true, 'Z')`、`T?` 有值 / 无值、`literal`，在运行期消费 | 值与运行期调用一致 | ✅ 三端通过 |
| `pos/g01_exp1..4` | `G-65` | 分别用 `--target=i686-pc-windows-msvc` / `i586-pc-windows-gnu`、`armv7-unknown-linux-gnueabihf`、`x86_64-unknown-freebsd`、`aarch64-apple-darwin` 编译；只有期望分支不引用未声明名 | 零诊断 | ✅；反证：`i686` 下检查期望分支 4 的文件报 `E0347`（说明裁剪确实走了分支 1）；`mips-*`、`riscv32imac-*`、`*-solaris` 报 `E0344` |
| `neg/n01_indirect_call` | ① 纯度 | `const fn apply(f: fn(i64)->i64, x)` 中写 `f(x)` | `E0355` | ✅ `E0355` |
| `neg/n03_user_operator` / `n04_generic_op_bound` | ① 纯度 | 用户 `@operator("+")`，分非泛型和泛型 `T: Addable` 两种 | `E0355` | ✅ |
| `neg/n05_method_nonconst` | ① | `const fn` 方法里调用非 `const` 方法 `self.get()` | `E0355` | ✅ |
| `neg/n06_nongeneric_eq` | ① | 非泛型 `const fn` 中对带用户 `impl Eq` 的结构体写 `==` | `E0355` | ✅（报“禁止调用非 const 函数 `eq`”） |
| `neg/n07_generic_ord` | ① | 泛型 `T: Ord` 写 `<`，以用户结构体实例化 | 失败关闭 | ✅ `E0355`（不支持的操作数） |
| `neg/n08_composite_eq` | ① | `[2]V == [2]V`，`V` 带用户 `Eq` | 失败关闭 | ✅ `E0355` |
| `neg/n09/n10/n11` | ④ 捕获 | `const {}` 捕获 `if is some(v)` 绑定、闭包形参、`self` | `E0344` | ✅ |
| `neg/n12_generic_slice_escape` | ⑤ 泛型 | `const { id(a.as_slice()) }`：泛型代入后结果为 `[]i32` | `E0355` | ✅（回填出口拦截） |
| `neg/n13_impl_trait_const` | ① | `impl Trait` 中写 `const fn` | `E0105` | ✅ |
| `neg/n14_generic_arr_len_sizeof` | ⑤ | 泛型 `const fn` 中写 `[sizeof<T>()]u8` | `E0340` | ✅（另有一条连带的 `E0345`） |
| `neg/n15_top_const_string` | ① | `const S: String = lit()` | `E0344` | ✅ |
| `neg/n16_spin_if_step_limit` | ① | `@spin if` 条件中调用会死循环的本模块 `const fn` | `E0355` | ✅ |
| `neg/n17_usize_width_32` | ① 目标宽度 | `const fn` 计算 `4e9 + 1e9 : usize` | 64 位零诊断、32 位 `E0355` | ✅ |
| `neg/n18_depth129` | ① | 递归 129 层 | `E0355` | ✅ |
| `cross/x1_member_import` | ② 成员导入 + 别名 | `import lib.{calc, Dur, ilog2}`、`type D = Dur`，用于 `const`、`[calc(1)]i32`、`const { D.from_ms(..) }` 和泛型 `ilog2` | 值 17034 | ✅ 三端通过 |
| `cross/x2_qualified` | ③ 模块限定 | `lib.calc`、`lib.Dur.from_ms`、`const DD: lib.Dur`、`[lib.calc(1)]i32` | 值 1017033 | ✅ 三端通过 |
| `cross/x3_jni_invariant_neg` | ②⑤ | 依赖模块 `.jni` 声明 `invariant`，`.jn` 里的 `const fn` 违反它 | `E0355` | ✅（位置指向 `lib.jn:18`） |
| `cross/x4_spin_if_cross_neg` | ② | `@spin if` 条件中调用成员导入的 `calc` | `E0109` | ✅ |
| `cross/j1_rev_const_mismatch` | ⑤ 配对 | `.jni` 写 `fn`，`.jn` 写 `const fn`（反方向） | `E0114` | ✅ |
| `cross/j2_method_const_mismatch` | ⑤ | 固有 `impl` 方法 `.jni` 写 `const fn`，`.jn` 写 `fn` | `E0114` | ✅ |
| `cross/j3_typeset_generic_pos` | ⑤ | `.jni` 中 `pub const fn bits<T: u32 \| u64>`，结构体 `invariant` 只写在 `.jni` | 值 2801 | ✅ 三端通过 |
| `cross/j4_jni_invariant_local_neg` | ⑤ | 同模块配对：违反 `.jni` 侧的 `invariant` | `E0355` | ✅ |
| `cross/j5_jni_const_block_in_const` | ⑤ | `.jni` 顶层 `pub const K = const { 3 }` | `E0105` | ✅ |
| `cross/j6_jni_struct_field_len` | ⑤ | `.jni` 结构体字段 `[n()]u8`，`n` 是 `.jn` 中的 `const fn` | 零诊断，值 7 | ✅ 三端通过 |
| **`defect/d1_generic_eq_struct_fold`** | ⑤ 泛型 | `const fn same<T: Eq>(a, b) { return a == b }`，用户 `impl Eq for V` 的 `eq` 返回 `self.x != other.x` | `const { same(V{1},V{1}) }` 应等于运行期 `same(...)`，否则应失败关闭 | ❌ **零诊断，编译期折成 `true`，运行期返回 `false`**（jrt 断言失败；C99 两函数分别输出 `true` / `false`） |
| **`defect/d1b_generic_eq_enum_fold`** | ⑤ | 同上，换成带用户 `Eq`（恒 `false`）的枚举 | 同上 | ❌ 零诊断，编译期与运行期结果不同 |
| **`defect/d2_tuple_field_proj`** | ① | `const fn` 中写 `tp.p0`、`d.overflowing_mul(d)` 的 `.p0` | 零诊断，值 14 | ❌ 误报 `E0355`“属性访问 `.p0` 不是编译期关联常量或合法字段” |
| **`defect/d3_generic_impl_ret_T`** | ⑤ 泛型 | `impl<T> Wr<T> { pub const fn get(self) -> T }` | 零诊断，值 42 | ❌ 定义处误报 `E0355`“返回类型 `T` 不在可回填值域内” |
| **`defect/d4_neg_literal_min_const_eval`** | ① | `const { neg(-128) }`（`i8`）、`const { -128 }`、`const fn` 返回 `-9_223_372_036_854_775_808` | 零诊断（`R02 §1.1` 第 3 条） | ❌ 误报 `E0355`“`128` 超出 `i8` 表示范围” |
| `defect/l01_d475_neg_lit_direct_const` | ① 基线既有 | 顶层 `const M: i8 = -128`、`i64` 最小值 | 零诊断 | ❌ `E0344`，**merge-base 基线同样复现**，已登记 [`D475`](../ledger/compiler.md#d475) |

---

## 3. 缺陷详情（本单）

### A. 泛型 `T: Eq` 的 `==` / `!=` 在 `ConstEval` 中按结构比较，编译期折叠值与运行期结果不一致（本单引入，计 1 项）

- **现象**：见 `defect/d1*`。规范要求 `const fn` 既能在编译期求值也能在运行期调用，结果一致（`R19 §3.1` 第 3 条，交接单 §2.3 第 4 条与 §4 第 2 条的“`const { f(x) } == f(x)`”）。这里编译期折叠出的值与运行期调用结果相反，是编译期折叠错值。
- **根因**：
  1. 定义处纯度检查 `verify/decl_check/ctfe.ts` `checkResolvedCallee` 只看 `inst.callee`；泛型 `T: Eq` 上的 `==` 没有 `trait_method` 形态的 callee，所以没被拦。对照：非泛型的 `n06` 报“禁止调用非 const 函数 `eq`”，泛型的 `T: Addable` `+`（`n04`）报“禁止调用 trait 方法”；
  2. 求值时 `sema/const_eval.ts` `evalBinaryRt` 落到 `rtValEquals`，对 `struct` / `enum` 逐字段做结构比较，根本没有用户的 `eq`。
- **修法要求**：凡 `==` / `!=` 会分派到用户 `impl Eq` 的类型（泛型代入后是用户 `struct` / `enum`，或复合值里含这类元素），`ConstEval` 一律失败关闭报 `E0355`，与非泛型 `n06`、泛型 `<` 的 `n07` 口径一致；不得用结构比较代替。顺带核对 `rtValEquals` 的其他调用点（例如 `match` 字面量模式）有没有同样的问题。

### B. `ConstEval` 不支持元组分量访问 `.pN`（本单范围内的误拒）

- `sema/const_eval.ts` 在 `FieldExpr` 分支用 `/^\d+$/` 判断元组下标，而语言的元组分量写法是 `.p0`（数字成员 `.0` 由 `E0116` 禁止），这条分支实际从未生效。结果：交接单 §2.3 第 2 条和 R19 §3.2 列为可回填的元组，在 `const fn` 内取不出分量；`overflowing_*` / `widening_mul` / `carrying_add` 等已标 `const` 的原语，返回值只能整体解构，不能写 `.p0`。
- **修法要求**：按 `.p<idx>` 解析；有元组分量赋值的话一并支持；补正例语料，并在 `E50` 差分里加一条 `.p0` / `.p1` 用例。

### C. 泛型固有 `impl<T>` 中的 `const fn` 返回 `T` 时，定义处误报不可回填（本单范围内的误拒）

- `ctfe.ts` `checkConstPurity` 收集 `fnTpSet` 时只取 `fn.typeParams`，漏了外层 `impl<T>` 的类型形参，违反第 0 步核对补充确认项 #2 的限定（“返回类型含未实例化的类型形参 T 时，不在定义处报错”）和 `R19 §3.3` 第 4 条。
- **修法要求**：把外层 `impl` 的类型形参并入同一集合；确认具体调用点会按 `impl` 实参代入（`const { Wr<i64>{..}.get() }`）；补正例，并跑 `jrt` / C99 差分。

### D. 一元负号直接作用于整数字面量的类型最小值，在 `const fn` / `const {}` 中误报 `E0355`（本单新路径；直接常量路径属基线既有 `D475`）

- `evalExprRt` 的 `UnaryExpr` 分支先按目标类型拟合字面量 `128`，再取负，违反 `R02 §1.1` 第 3 条。基线的直接常量路径 `evalConstIntExpr` 有同样的写法（已登记 `D475`）。
- **修法要求**：至少修好本单新增的 `const fn` 实参和 `const {}` 路径。两条路径共用 `evalConstIntUnary` / `fitConstIntVal`，建议在共用处一并根治并关闭 `D475`；那样会改变 `const M: i8 = -128` 一类既有探针的结论，须写进 `impact-predict`。

### E. 撤回变异漏测（2 刀全绿）

- 见 §4 的 MA / MB：`const_fn_tests.ts` 用例 2 用同一段代码（`val g = fn[](){..}; g()`）同时覆盖闭包禁令和间接调用禁令，断言只写 `includes("E0355")`，任撤其一都不会变红；`E0355` 语料也没有这两条单独的分支。
- **修法要求**：分别补单一成因的语料：(a) 定义闭包但不调用；(b) 通过 `fn` 类型形参间接调用，不涉及闭包。断言要钉住报错文案或只有一个成因。

---

## 4. 撤回变异（`/tmp` 全量副本，每次只改一处，改完即还原）

| 刀 | 撤回内容 | 运行 | 结果 |
| :--- | :--- | :--- | :--- |
| MA | `ctfe.ts` `checkResolvedCallee` 中 `c.kind === "indirect"` 的报错（只留 `return`） | `spec_corpus --only=E0355,E0344,E0105,E0114,E0340,E0342`（216 条）+ `tests/sema/const_fn_tests.ts` | ❌ **仍全绿**（216/216，7/7），漏测，见缺陷 E |
| MB | `ctfe.ts` `walkNode` 中 `ClosureExpr` 的报错 | `spec_corpus --only=E0355` + `const_fn_tests.ts` | ❌ **仍全绿**（17/17，7/7），漏测，见缺陷 E |
| MC | `sema/target_config.ts` 第 198 行去掉 `i586` / `i686` 归一 | `tests/sema/const_fn_tests.ts` | ✅ 变红（用例 7 实得 `{ kind: 'unsupported', raw: 'i686' }`） |
| MD | `syntax/core_decl/index.ts` 无属性分支对 `impl Trait` 中 `const fn` 的 `E0105` 拦截 | `spec_corpus --only=E0105` | ✅ `E0105-N50` 变红（缺 `E0105`，多出 `decl_rules` 兜底的 `E0355`） |

实施方自报的 7 刀（M1a–M6）没有逐刀复跑；验收线另选的 MC、MD 与实施方的 M5 / M6 属同一类防线，结果相互印证。

---

## 5. 修法性质独立判定

| 修复项 | 规则唯一定义处 | 判定 |
| :--- | :--- | :--- |
| 解除 `ConstFnDecl` / `ConstBlockExpr` 门禁，`trait` / `impl Trait` 禁 `const fn` | `R14` → `grammar-sync`；`syntax/core_decl/index.ts`，`decl_rules.ts` 兜底 | 根本 |
| `.jni` 禁带体 `const fn` 和 `const {}`、两侧 `const` 修饰符比对 | `rd_parser.ts`、`spin_prune.ts`、`blueprint_signature.ts` `fnDiffs` | 根本 |
| 标量原语 `const` 资格 | `library/builtin/scalars.jni` → `builtin-sync` → `builtin_index.ts` `isConst`，单一真值源 | 根本（82 个去重方法名都有求值分支；缺一条一一对应守卫，见“需留意事项”第 3 条） |
| 统一 `ConstEval`（步数 / 深度上限、`invariant`、跨模块函数体、泛型代入、回填双检） | `sema/const_eval.ts` 第 3 层解释器，与第 1 层共用整数原语 | 根本，但有缺陷 A–D；第 1 层 `evalConstIntExpr` 与第 3 层 `evalExprRt` 是两套表达式遍历器（第 0 步设计卡已获准的分层），缺陷 D 正是两边重复同一写法造成的，见“需留意事项” |
| 捕获屏障 `E0344` | `check.ts` `findConstBlockOuterCaptures`（按绑定作用域判断，探针 h04 / h04b 证明不按名字误杀） | 根本 |
| C99 / `jrt` 常量折叠 | `backend/c99/emit_const.ts`、`js/gen.ts` `emitConstValJs` | 根本（`patch_census` 的 S / F / W 各 +1 来自发射器按 `ConstVal` 种类分派，属新功能必需） |
| C99 `fmin` / `fmax` 改为 IEEE 版 `__jn_fmin` / `__jn_fmax` | `emit_decl.ts`、`emit_builtin.ts` | 根本（同源顺手修复，告知） |
| `G-65` | `sema/target_config.ts` 三元组归一，`R19 §4` 封闭表 | 根本 |
| `+=` / `-=` 复合赋值纯度误拦（`83cd4299`） | `ctfe.ts` `checkConstPurity` | 根本 |

本单没有新增 `TEMP(Txx)`，也没有新增临时措施。

---

## 6. 台账与文档核对

- `spec_gap_ledger.md` `G-65`：总览行短状态 `已拍板 → 已回填`，详情卡片只做了追加，汇总计数同步改动，符合“只追加”规则。结论为退回，**不追加验收状态**。
- `P-30` 卷首与提案总表：实施方追加了“自检通过、待独立验收”，合规；结论为退回，**不追加验收状态**。
- 新登记 [`D475`](../ledger/compiler.md#d475)（基线既有，经 `ledger_seq.ts` 领号）。
- `docs/plan/todo.md`：结论为退回，不勾选。

---

## 7. 结论与返工清单

**结论：退回返工。** 返工后须在交接单文末追加 `## 完成情况汇总（返工）`。

1. **[A，必修]** 泛型 `T: Eq` 的 `==` / `!=` 遇到分派到用户 `impl Eq` 的类型（`struct` / `enum` / 含这类元素的复合值）时，`ConstEval` 必须失败关闭报 `E0355`，不得做结构比较；`defect/d1_generic_eq_struct_fold.jn`、`d1b_generic_eq_enum_fold.jn` 都须报 `E0355`；补 `E0355` 语料（结构体、枚举各一条）。
2. **[B，必修]** `ConstEval` 支持元组分量 `.pN`（读取，以及有的话还有赋值）；`defect/d2_tuple_field_proj.jn` 须零诊断并三端通过；补正例语料和 `E50` 中 `overflowing_*` / `widening_mul` 的 `.p0` / `.p1` 差分。
3. **[C，必修]** 定义处可回填检查把外层 `impl<T>` 的类型形参算作未实例化形参；`defect/d3_generic_impl_ret_T.jn` 须零诊断并三端通过（值 42）。
4. **[D，必修]** `const fn` 实参和 `const {}` 中的“负号 + 整数字面量”按 `R02 §1.1` 第 3 条先取负再查范围；`defect/d4_neg_literal_min_const_eval.jn` 须零诊断。建议在共用助手处同根修复直接常量路径并关闭 `D475`（受影响探针写进 `impact-predict`）。
5. **[E，必修，漏测]** 为闭包字面量禁令、`fn` 类型形参间接调用禁令各补一条单一成因的 `E0355` 语料，使撤回变异 MA / MB 各自能变红。
6. **[小修]** `jenny_cli.ts` 第 549 / 822 / 1052 / 1222 行用法串的 `--target-os` 取值表补上 `freebsd`；`target_config.ts` 第 115 行注释仍把 `i686` / `armv7` / `freebsd` 举作“超出封闭集合”的例子，要更新；捕获屏障与 `const {}` 回填报错文案引用 `R19 §3.3`，但条文在 `§3.2`，要对齐。
7. 本报告的 `defect/` 探针在返工后结论会变（d1、d1b 转为 `E0355`；d2、d3、d4 转为零诊断；若一并修 `D475`，l01 也转为零诊断），须预先写进 `impact-predict`。

---

## 需留意事项（告知）

1. **新登记台账 [`D475`](../ledger/compiler.md#d475)（基线既有）**：直接常量 `const M: i8 = -128`、`i64` 最小值误报 `E0344`，merge-base `a569bf44` 1:1 复现。与本单缺陷 D 同根，返工时可以一并关闭。
2. **fuzz 种子 `821093001` 的类型缺陷就是既有 [`D364`](../ledger/compiler.md#d364)**（`E0106-P32` 增加实参实例已在 2026-12-13 记入 `D364` 状态轨迹），本单只引用，不重复登记，不计入 `soundness_defects`。
3. **内建 `const` 方法的求值覆盖**：`scalars.jni` 共标 396 项 `const`，去重后是 82 个方法名。验收线逐个检索，82 个在 `const_eval_builtins.ts` 或 `const_eval.ts` 中都有对应分支；另实测了 `as_mut_slice().swap`、`get_opt`，结果正确。但目前没有“每个 `const` 方法至少求值一次”的覆盖测试，未来在 `scalars.jni` 新增 `const` 方法而忘了实现时，只会在求值期失败关闭报 `E0355`，门禁发现不了。建议后续补一条“`isConst` 方法与求值分支一一对应”的守卫。
4. **两套常量表达式遍历器并存**：第 1 层 `evalConstIntExpr`（供 `type_id`、`js/gen`、`fv/vir_lower` 和直接常量使用）与第 3 层 `evalExprRt`（供 `const fn` / `const {}` 使用）共用整数原语，但各自遍历表达式。这是第 0 步设计卡已获准的分层，本次不重议；缺陷 D 说明两边容易重复同一写法，建议后续合并为单一遍历器。
5. **32 位下区间字面量下标**：`for i in 0..4 { a[i] = … }` 在 `--target-bits=32` 下报 `E0345`（区间变量是 `i64`，不能当 `isize` 下标），64 位下通过。这是既有的类型行为，与本单无关，探针里已改写成 `.as<isize>()`；此处仅提醒。
6. **闭包字面量与 `const {}` 内 `return` 的失败关闭边界**：实施方已按第 0 步核对补充写进任务日志的“需留意事项”，验收线确认已落实（`E0355-N15`、`const_fn_tests` 用例 2）；不过闭包禁令缺单独的锁定语料，见返工第 5 条。

## 流程摩擦

1. `jenny run --fn <名>` 在 `jrt` 后端不打印返回值（只输出 pass / fail），C99 后端会打印。做三端差分时只好把每个探针改写成 `--fn t` 内部断言，再另用 C99 打印返回值互证。可以考虑给 `jrt` 的 `--fn` 加一个返回值输出开关。
