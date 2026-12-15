# 任务交接单：`T-20261215-p06-2-stringbuf-fmt-interp-literals`（`P06-2`）

- **任务 ID**：`T-20261215-p06-2-stringbuf-fmt-interp-literals`
- **所属批次**：`B-20261215-p06-2`（Wave 2B 第 3 拍编译器与运行时线，`P-06 v2.2` 核心切片 2；与 `B-20261215-fvm-4` 物理 0 文件重叠并行）
- **优先级**：P1（交付零拷贝 `StringBuf`、`FmtWrite`/`Display`/`Debug` 协议与 `f"..."`/`` f`...` `` 插值全栈能力，关闭 `G-62`，直接解锁 `P06-3` / 标准库 S2b `std.fmt`）
- **基线分支**：`develop`（须以 `--base develop` 对照；前置 `P06-1` 反引号字面量与 `core/string_lit.ts` 已合入 `261f7c3e6`）
- **权威上位依据**：
  - [`docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)（`P-06 v2.2`，`P06-Q1`～`Q11` 全部已整案拍板，重点见 §3.1.2、§3.2、§3.3.1～§3.3.3、§4 `C-03`～`C-09`/`C-11`～`C-15`、§5、§6 切片 `P06-2`、§8）
  - [`docs/design/specs/runtime/01_allocator_and_string_rt.md`](../design/specs/runtime/01_allocator_and_string_rt.md) §2.1～§2.3（`RT-Vol.1` `String` 8B 前置头与 `StringBuf -> String` 收缩冻结，关闭 [`G-62`](../ledger/spec_gap_ledger.md#g-62)）
  - [`docs/plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) §3.3 & §4
  - 前序验收报告：[`docs/tests/2026-12-14_p06_1_backtick_raw_multiline_string_acceptance.md`](../tests/2026-12-14_p06_1_backtick_raw_multiline_string_acceptance.md)
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 任务目标与物理边界红线

在 `P06-1`（反引号单/多行免转义字面量 `` `...` ``、`E0119` 与 `core/string_lit.ts` 统一编解码）已验收合入的基础上，按 `P-06 v2.2` §6 切片 `P06-2` 全栈落地：
1. **`StringBuf` 零拷贝可变 UTF-8 构建器**（含 `RT-Vol.1 §2.3` `cap > len` 时强制 `__jn_try_realloc` 收缩至 `8 + byte_len`，关闭规范缺口 [`G-62`](../ledger/spec_gap_ledger.md#g-62)）；
2. **格式化协议族与内部属性**：`FmtError`、`FmtWrite`（含 `@builtin(builtin_default)` `write_char`）、`Display`（含 `@builtin(builtin_default)` `to_string` 与 `FORMAT_ERROR_IN_MEMORY` 可恢复故障）、余归纳 `pub`-only `Debug` 自动合成、`dyn FmtWrite` 视图接收者适配器合成，以及仅限 `std` 包的 `@std_fmt_sink` 语义等价流式下沉；
3. **双形态编译期类型安全插值字面量 `f"..."` 与 `` f`...` ``**：按期望类型定型 `Temp_stmt` `str`（`str`/`str?`/`str ! E`）或 `String`，支持左到右预求值（`eval_ro_or_temp`）与 `@std_fmt_sink` 流式直写（含降级前 `E0106` 别名拦截），`jrt` 与 C99（64/32 位）双后端逐字节等价。

### 严格文件边界红线（与并行批 `B-20261215-fvm-4` 物理 0 重叠）
- **本单范围（只做 `P06-2`，不做 `P06-3`）**：
  - **不创建或修改 `library/std/**`**（`library/std/fmt/mod.jni` 人工冻结、`std.fmt` `.jn` 盲写、`fmt.debug/hex/bin/pad_*` 包装器以及 `.agents/skills/jenny-coding/` 刷新按 `P-06 v2.2` §6 留待切片 `P06-3` / 标准库批次 S2b；本单对 `@std_fmt_sink("write" | "writeln")` 的正反例测试一律使用单测或 `spec_corpus` 内的最小 `std` 模拟包夹具验证）。
- **严禁触碰（专归同拍并行批 `B-20261215-fvm-4`）**：
  - `compiler/src/fv/**` 与 `compiler/tests/fv/**`；
  - `compiler/tools/regress.ts`、`compiler/tools/regress_schedule.ts` 与 `docs/design/specs/tests/regression_catalog.md`；
  - `.agents/skills/jenny-coding/**`；
  - `docs/ledger/compiler.md`（本单关闭的是 `docs/ledger/spec_gap_ledger.md` 中的 `G-62`；除非实测新发现无关基线编译器缺陷需按纪律 `node tools/ledger_seq.ts alloc` 领新号，否则不改 `compiler.md`）；
  - `docs/design/archive/`（只读铁律）。
- **严禁手改生成物**：`R14` / `R15` / `R16` / `R17` 对应生成物必须由 `grammar-sync`、`diag-sync`、`attr-sync`、`builtin-sync` 生成。
- **严守架构门禁**：`E37`（零模块级可变状态）、`E43`（导入方向守卫，含 `backend/c99/` 0 值循环）、`E42`（`formal_check.ts` 零 `formal_lags` 违规）、`E19`（TypeScript `strict` + `erasableSyntaxOnly`）。

---

## 2. 本单必须交付的核心内容

### 2.1 规范正文、运行期专卷与四大真值源同步（`R01`–`R05`、`R14`–`R17`、`RT-Vol.1`、`G-62`）

1. **语言参考卷与运行期专卷更新（保持 `E15` `ZERO_DEBT_VOLUMES` 五维全 `0`）**：
   - **`R01`（`01_lexical_and_expressions.md` §1.1, §2）**：写入 $2 \times 2$ 矩阵的 `f"..."` 与 `` f`...` `` 插值字面量规则——0 槽退化为静态 `literal`；$\ge 1$ 槽按期望类型定型（期望 `str` / `str?` / `str ! E` 时定型为 `Temp_stmt` 临时借用 `str`，跨语句逃逸报 `E0207`；其余上下文定型为 `String`，无类型标注 `val s = f"..."` 按 `P06-Q9 = A` 照报 `E0311`），左到右单次预求值（`eval_ro_or_temp`）与 `@std_fmt_sink` 流式直写等价条件；
   - **`R02`（`02_type_system.md` §3）** 与 **`RT-Vol.1`（`runtime/01_allocator_and_string_rt.md` §2.3）**：正式写入 `StringBuf` 物理契约（`3P` 值类型 `{ ptr: raw(mut) u8, len: isize, cap: isize }`、`UniqueMove ∧ NeedsDrop ∧ ¬IsView ∧ Send ∧ Sync ∧ ¬ArenaStorable ∧ ¬FfiSafe`、底层 `8 + cap` 分配、`cap` 最高位 `is_ascii` 追踪）以及 **`into_string(own self) -> String` 收缩冻结契约**：`len == 0` 释放底层缓冲（若 `cap > 0`）并返回静态空串；`len > 0` 且 `cap > len` 时**强制执行 `__jn_try_realloc(raw_block, 8 + cap, 8 + len, 8)` 收缩至精确 `8 + byte_len` 字节**（收缩失败回退使用原块不触发 `OUT_OF_MEMORY`；收缩成功写头返回 `String`），确保 `RT-Vol.1 §2.2` `__jn_str_release` 的 `__jn_free(hdr, 8u + byte_len, 8u)` 尺寸在 `JENNY_RT_AUDIT_ALLOC=1` 与 C23 `free_sized` 下 100% 精确闭合！将 [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 中 **`G-62`** 状态标为 `待验收`；
   - **`R03`（`03_traits_and_generics.md` §1.2, §1.5）** 与 **`R05`（`05_aggregates_and_visibility.md` §7.3）**：写入 `FmtWrite`、`Display`、`Debug` 协议、`@builtin(builtin_default)` 语义、`[]T`/`mut []T`/`Vec<T>` 固有 `to_string` 兼容保留（`P06-Q2 = A`）、用户 `struct`/`enum` 的余归纳 `pub`-only `Debug` 自动合成（短类型名 `<DeclName>`；有隐藏字段时末尾追加 `, ..`；`pub enum` 打印载荷，非 `pub` `enum` 隐藏载荷输出 `<Enum>.<Variant>(..)`；自引用/互递归环余归纳不动点放行；用户显式 `impl Debug` 优先接管）、六域指针/守卫/函数/擦除类型的**零内存地址确定性不透明摘要**（`P06-Q10 = A`：`"<gc>"`、`"<gc(weak)>"`、`"<handle>"`、`"<handle(own)>"`、`"<arena>"`、`"<arena(mut)>"`、`"<borrow>"`、`"<borrow(mut)>"`、`"<raw>"`、`"<raw(mut)>"`、`"<shared>"`、`"<shared(weak)>"`、`"<fn>"`、`"<dyn>"`；`heap T` 透明穿透打印 `heap(<inner_debug>)`）；
   - **`R04`（`04_errors_and_effects.md` §1.1, §2.3）**：写入 `FmtError`、`error` 类型自动实现不可覆写 `Display`（输出 `self.message()`）与 `Debug`（输出 `self.format()`，用户手动 `impl Display`/`impl Debug` 报 `E0218`），以及内存缓冲格式化遇到被调方自定义返回 `err(FmtError.Failed)` 时触发可恢复运行期故障 `FORMAT_ERROR_IN_MEMORY`。
2. **`R14`（`14_grammar_reference.md`）与 `grammar-sync`**：
   - 更新 `R14 §1.6` 与 `附录 A`：在 `PrimaryExpr` 下登记 `InterpStringExpr` 产生式（覆盖 `f"..."` 与 `` f`...` ``；**严禁挂入 `Literal`**，从而在语法层天然封禁 `Pattern`、`ImportDecl`、`AttrArg`、`ErrorVariant`、`BlueprintTest` 及 `ConstArgExpr` / `const` 初值中出现插值串，违例报 `E0105`）；
   - 运行 `cd compiler && node src/jenny.ts grammar-sync` 更新 `jenny_grammar.spec.ts`、`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts`，同步更新 `production_probes.ts`、`coverage_table.ts` 与相关产生式计数测试。
3. **`R15`（`15_diagnostics_registry.md`）与 `diag-sync`（0 新增 `Exxxx` 编译码，新增 1 个运行期故障名）**：
   - `R15 §2`：扩充 `E0218`（`ERROR_CANNOT_IMPL_FORMAT`）判定说明涵盖禁止为 `error` 类型手写 `impl Display` 或 `impl Debug`；扩充 `E0317`（`DUPLICATE_SYMBOL`）判定说明涵盖类型显式 `impl` 含 `@builtin(builtin_default)` 成员的 Trait 时与自身同名固有方法重名冲突；
   - `R15 §4`：新增可恢复级运行期故障名 **`FORMAT_ERROR_IN_MEMORY`**（级别 `可恢复`，状态 `现行`，定义处 `R04 §2.3, R03 §1.2`：`Display.to_string` 或内存 `f"..."` 求值期间自定义 `Display.fmt`/`Debug.fmt_debug` 主动返回 `err(FmtError.Failed)`）；
   - 运行 `cd compiler && node src/jenny.ts diag-sync` 并同步 `tests/diagnostics/run_tests.ts` 故障名快照。
4. **`R16`（`16_attributes_registry.md`）与 `attr-sync`**：
   - `R16 §2` 扩充内部属性 `@builtin` 参数说明纳入 `.jni` Trait 方法位 `@builtin(builtin_default)`（仅限 `library/builtin/*.jni`，用户代码使用照报 `E0112`）；
   - `R16 §2` 新增内部属性 **`@std_fmt_sink`**（状态 `现行`，附着 `FnDecl`，参数 `"write"` 或 `"writeln"`，严格校验 `ownerPkg === "std"`，非 `std` 包或非法参数一律报 `E0112`）；
   - 运行 `cd compiler && node src/jenny.ts attr-sync`。
5. **`library/builtin/*.jni`、`builtin-sync` → `R17` 与 `E42` 形式化触点对齐**：
   - 更新 `library/builtin/{marker,string,scalars,vec,slots,domains,arena}.jni`：
     - `marker.jni`：`pub error FmtError { Failed }`、`pub trait FmtWrite`（`write_str` + `@builtin(builtin_default) write_char`）、`pub trait Display`（`fmt` + `@builtin(builtin_default) to_string`）、`pub trait Debug`（`fmt_debug`）；
     - `string.jni`：`pub struct StringBuf` 全套签名（`new`、`with_capacity`、`len`、`cap`、`is_empty`、`is_ascii`、`reserve`、`push_str`、`push_char`、`push_ascii_byte`、`clear`、`truncate`、`as_str` [`ret_view = "selfPlace"`]、`as_bytes` [`ret_view = "selfPlace"`]、`into_string(own self)`）及 `StringBuf` 的 `FmtWrite`/`Display`/`Debug`、`str`/`String`/`literal` 的 `Display`/`Debug`（注意遵循 `C-15`/`G-37`：`with_capacity(cap)` 与 `reserve(additional)` **不挂 `requires`**，保持负长度在 Release 亦恒抛可恢复 `BAD_LENGTH`；`push_ascii_byte` 挂 `requires b < 128u8`；`truncate` 返回 `void ! StrError` 失败抛 `StrError.InvalidUtf8Boundary`）；
     - `scalars.jni` / `vec.jni` / `slots.jni` / `domains.jni` / `arena.jni`：按 `P-06 v2.2` §3.3.1 与 §5.2 补齐标量、`Ordering`、`Vec<T>`、`[]T`/`mut []T`、`[N]T`、元组、可空 `T?`、`Range`/`RangeInclusive`、`InlineBuf`、`SlotBuf`、`RawPtr`/`RawMutPtr`、`Phantom<T>` 及各域宿主的 `Display` / `Debug` 声明，同时保留标量与 `[]T`/`mut []T`/`Vec<T>` 既有固有 `to_string(self) -> String`（`P06-Q2 = A`）；
     - **严禁删除既有已登记内建方法**（确保 `FVM-3b` 的 373 键内建子集完全兼容）；
   - 运行 `cd compiler && node src/jenny.ts builtin-sync` 刷新 `R17` 与 `sema/builtins.gen.ts`；
   - 按 `spec_change_sop.md` §3 第 5 步检查 `node tools/formal_check.ts`（`E42`）：同步更新 `formal/` 对应模型/映射（或按纪律登记 `FMxx`），保证 `E42` 零未登记滞后。

### 2.2 前端词法/解析、语义检查、所有权与 `@std_fmt_sink` 降级

1. **词法嵌套插值栈与 AST（`lexer.ts`、`core/string_lit.ts`、`rd_parser.ts`、`ast_printer.ts`）**：
   - 识别紧贴无空白前缀 `f"` 与 `` f` ``（`f "..."` 中间有空白仍为普通标识符 `f`）：
     - `{{` 与 `}}` 解码为字面 `{` 与 `}`；单 `{` 压入插值子词法帧统计花括号深度 `braceDepth = 1`，允许槽内任意嵌套表达式（含内层普通串 `"..."` / `` `...` `` 或内层插值串 `f"..."` / `` f`...` ``），**严禁槽内 `{ ... }` 跨物理换行或混入 `//` / `/* */` 注释**（一经遇到立即报词法错 `E0105`）；
     - `` f`...` `` 严格执行 `P-06 v2.2` §3.1.2 四步流水线：换行归一化 → 多行首末行与闭合 `` ` `` 精确字节前缀 $P_{\text{base}}$ 校验剥离（违例报 `E0119`） → 仅在静态文本段解码 ```` `` ```` $\to$ `` ` `` 与 `{{`/`}}` → 拼接静态片段与槽表达式；
     - 空槽 `f"{}"`、未闭合 `{`、孤立单 `}` 均报 `E0105`；
   - `ast_printer.ts` 精确往返打印 `InterpStringExpr`（对静态文本段中的 `{` / `}` 还原为 `{{` / `}}`），满足 `E8` AST 往返恒等；
   - `const_eval.ts` / `@spin if` / 模式位 / 属性位遇到 `InterpStringExpr` 严格拒绝（语法层 `PrimaryExpr` 隔离 + `const` 初值非编译期常量拒绝）。
2. **上下文感知定型、Trait 合成与所有权/效果接入（`verify/`、`sema/`）**：
   - **0 槽退化与 $\ge 1$ 槽双态定型**：
     - 0 槽 `f"abc"` / `` f`abc` `` 静态定型为 `literal`（0 堆分配，兼容 `literal` / `str` / `String`）；
     - $\ge 1$ 槽 `InterpStringExpr`：当期望类型为 `str`、`str?` 或成功载荷为 `str` 的 `str ! E` 时，定型为语句级临时视图 `str`（来源记为匿名临时根 `Temp_stmt`，语句末尾释放底层缓冲；凡赋给局部变量 `val s: str = f"..."`、作为函数返回值 `return f"..."`、装入结构体/容器或跨语句存活，均由现有视图逃逸检查精准报 **`E0207`**）；其余有期望类型上下文（`String`、`String?`、`String ! E`、泛型 `T: Display` 等）定型为 `String`；无期望类型的 `val s = f"x={x}"` 按 `P06-Q9 = A` 报 **`E0311`**；
   - **逐槽 `T: Display` 校验与 `effect_inferencer.ts` 接入**：
     - 每个插值槽表达式类型 `T` 必须满足 `T: Display`；不满足时发射 `E0515`，且当 `T: Debug` 成立时在 `fixRecipe` 中提示改写为 `{fmt.debug(expr)}`（或 `{expr.fmt_debug(...)}` 语义等价说明，严格按 `P-06 v2.2` §3.1.2 #3 文案）；
     - 将各槽解析到的具体或泛型 `Display.fmt` 调用记入 `sema/effect_inferencer.ts`（含泛型约束 `boundCalls`，对齐 `R04 §7.4`）；
   - **`@builtin(builtin_default)`、`error` 禁覆写与余归纳 `pub`-only `Debug` 自动合成**：
     - 实现 `@builtin(builtin_default)` 方法解析、调用分发与 `E0317` 固有同名冲突检查（同时确保 `[]T`/`mut []T`/`Vec<T>` 未 `impl Display` 时保留既有固有 `to_string`，不误触发 `E0317`）；
     - 拦截用户对 `error` 类型手写 `impl Display` 或 `impl Debug` 报 `E0218`；为所有 `error` 自动提供 `Display`（`self.message()`）与 `Debug`（`self.format()`）；
     - 实现余归纳不动点（Coinductive `visiting` 集）`Debug` 约束求解与合成：用户显式 `impl Debug for S` 优先；否则对所有 `pub` 字段满足 `Debug` 的 `struct`（无论是否存在非 `pub` 字段，非 `pub` 字段完全跳过 `Debug` 检查并在运行时若有隐藏字段追加 `, ..`）以及满足可见性条件的 `enum`（`pub enum` 要求全部变体载荷满足 `Debug`；私有/`pkg` `enum` 无论载荷是否满足 `Debug` 均合成 `<Enum>.<Variant>` 或带载荷 `<Enum>.<Variant>(..)`）自动满足 `Debug`；支持自引用链表/树（如 `struct Node { pub val: i64, pub next: heap Node? }`）；
   - **`dyn FmtWrite` / `mut dyn FmtWrite` 视图接收者适配器合成（`P06-Q7 = A`）**：
     - 支持 `mut out: dyn FmtWrite` 擦除借用调用 `out.write_str(...)` / `out.write_char(...)`，并为自定义实现 `FmtWrite` 的类型（含 `IsView` 视图接收者）自动生成栈上适配器包装，零手工样板；
   - **左到右预求值与 `@std_fmt_sink` 流式下沉 + `E0106` 别名同判**：
     - 严格按 `P-06 v2.2` §3.1.2 #2 先左到右对每个槽求值 `__v_i = eval_ro_or_temp(e_i)`（具名变量原地只读借用，**严禁对具名 `UniqueMove` 变量触发隐式 move**；临时表达式物化到当前语句末逆序 LIFO 析构的临时槽）；
     - 仅当调用目标按声明身份匹配带 `@std_fmt_sink("write" | "writeln")` 的 `std` 函数且末实参为直接书写的 `InterpStringExpr`（非 `?` 解包等外包表达式）时：
       1. **降级前别名检查**：校验每个槽的只读借用集 $\text{PlaceRoot}(e_i) \cup \text{Origin}(e_i)$ 与首实参 `mut out` 的写入根不相交；一旦相交（如 `fmt.write(mut buf, f"{buf.as_str()}")`），**与未优化函数调用一致报 `E0106`**；
       2. **流式块展开**：展开为产出 **`void ! FmtError`** 值（绝不隐式吞错或偷发 `?`，确保 `fmt.write(mut b, f"{x}")?`、`val r = fmt.write(...)`、`match` 等全表达式上下文类型 100% 闭合，`C-12`！）的流式 `write_str` / `Display.fmt` 序列（`"writeln"` 末尾追加 `"\n"`），0 中间 `StringBuf`/`String` 堆分配。

### 2.3 `jrt` 与 C99（64/32 位）双后端实现

1. **`StringBuf` 原语与 `RT-Vol.1 §2.3` 收缩冻结（`jrt` + `runtime/c99/` + `backend/c99/`）**：
   - `runtime/c99/` 实现 `StringBuf` 底层 `8 + cap` 对齐分配、几何扩容、负容量/溢出可恢复 `BAD_LENGTH`、`push_ascii_byte` `>= 128` 违约 `CONTRACT_VIOLATION`（或对应前置故障）、`truncate` UTF-8 码点边界校验（非边界返 `err(StrError.InvalidUtf8Boundary)`，截断后保守更新 `is_ascii`：原本全 ASCII 截断仍全 ASCII，原本非全 ASCII 截断后重新扫描或精确更新以维护 `is_ascii` 单调精确/合法契约）、`drop` 释放 `8 + cap` 块；
   - `into_string(own self)` 严格在 `cap > len > 0` 时调用 `__jn_try_realloc(raw_block, 8 + cap, 8 + len, 8)` 收缩至 `8 + len` 后写 `{ rc = 1, hash_cache = 0 }` 返回 `String`，在 `JENNY_RT_AUDIT_ALLOC=1` 下验证 `with_capacity(1024)` 写入短串后 `into_string()` 再释放 **0 分配尺寸不匹配、0 活块泄漏**！
   - `jrt` 同步实现完全等价的 `StringBuf` 值表示、视图借用冻结（`as_str`/`as_bytes` 存活期间冻结 `Place(buf)` 拦截 `mut buf` / `own buf`）与所有方法语义。
2. **标量最短往返浮点格式化与 `Display`/`Debug`/`FORMAT_ERROR_IN_MEMORY` 双后端对齐**：
   - **`f32` 与 `f64` 独立位宽最短往返十进制**：`f32` **必须按 IEEE-754 binary32 独立做最短往返格式化**（例如 `0.1f32` 输出 `"0.1"`，严禁先拓宽为 `f64` 打出 `"0.10000000149011612"`！`C-07`），`f64` 按 binary64 最短往返格式化；整数值浮点保留 `.0`（`1.0 -> "1.0"`），负零保留符号（`-0.0 -> "-0.0"`），特殊值统一小写 `"inf"` / `"-inf"` / `"NaN"`，`jrt` 与 C99 逐字节一致；
   - **`char` `Debug` 转义与不透明域摘要**：`char` 的 `Display` 直接输出 UTF-8 字符，`Debug` 输出单引号包裹且控制字符转义（如 `'\n'`、`'\t'`、`'\0'`、`'\''`、`\\`）；`str`/`String`/`literal` 的 `Debug` 输出双引号包裹转义串；各存储域/函数/擦除类型严格输出 §2.1 规定的零地址确定性摘要；
   - **`FORMAT_ERROR_IN_MEMORY`**：在 `Display.to_string` 与内存态 `f"..."` 遇到被调 `Display.fmt` 返回 `err(FmtError.Failed)` 时，双后端一致触发可恢复运行期故障 `FORMAT_ERROR_IN_MEMORY`（支持 `catch` 恢复与清理帧完整析构）。

---

## 3. 第 0 步触点扫描与设计卡要求（强制）

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md` 并回答以下具体问题：
1. **词法插值栈与多行 `` f`...` `` 四步流水线设计**：给出 `lexer.ts` 处理嵌套 `{ ... }`（含槽内嵌套 `f"..."` / `` f`...` `` / 普通串 / 结构体字面量 `{ a: 1 }` 花括号配对、槽内换行与注释拦截报 `E0105`、`` f`...` `` 先按完整原始跨行切片剥缩进校验 `E0119` 再切分静态段与槽 Token）的状态机设计，以及 `ast_printer.ts` 往返还原方案；
2. **`InterpStringExpr` 双向求解器定型、临时视图生命周期与 `@std_fmt_sink` 降级设计**：核查 `verify/decl_check/solver.ts`、`verify/ownership/`、`sema/effect_inferencer.ts`、`backend/lower/`，说明：① 期望类型 `str` / `str?` / `str ! E` vs `String` vs 无期望 `E0311` 如何接入现有 `solver.ts`；② `Temp_stmt` 临时 `str` 如何接入视图逃逸检查（精准拦 `val s: str = f"..."` 与 `return f"..."` 报 `E0207`，放行函数实参 `takes_str(f"...")` 与同语句比较 `f"a{x}" == "a1"`）；③ `@std_fmt_sink` 如何在检查过 `E0106` 别名后做产出 `void ! FmtError` 的流式展开；
3. **`@builtin(builtin_default)`、`dyn FmtWrite` 适配器与余归纳 `pub`-only `Debug` 合成落点**：列出 `builtin_index.ts`/`builtin_sync.ts`、Trait 一致性与固有重名检查（`E0317` vs `Vec`/`[]T` 固有 `to_string` 豁免）、余归纳 `Debug` 环检测（防自引用 `struct Node` 死递归）、以及 `jrt` 与 C99（遵循 `Ref-3` `backend/c99/` 0 值循环铁律！）中 `dyn FmtWrite` 虚表/适配器与自动合成 `fmt_debug` 函数的代码生成架构；
4. **`StringBuf` 32/64 位物理布局、`__jn_try_realloc` 收缩回退与 IEEE-754 `f32` binary32 最短往返 C99 实现选型**：说明 `StringBuf` 在 64 位（24B）与 32 位（12B）下 `cap` 最高位 `is_ascii` 掩码编码、`__jn_try_realloc` 收缩失败时如何保证后续 `__jn_str_release` 尺寸审计不崩（注：思考若极罕见收缩失败时是记实际容量还是直接按 `RT-Vol.1` `__jn_realloc` / 复制小块——给出与 `JENNY_RT_AUDIT_ALLOC=1` 100% 自洽的无漏洞方案！），以及 C99 端零外部第三方大库依赖的 IEEE-754 binary32 / binary64 最短往返格式化实现方案与 `E42` `formal_check.ts` 影响面核查。

---

## 4. 验收标准与门禁要求

1. **常规实施期回归与守卫（按实施 SOP §5 默认不跑 `--full`，`--full` 留给验收线）**：
   - `node compiler/tools/regress.ts` 全绿（覆盖四 `*-check`、`E5`/`E6`/`E8` 往返、`E9`、`E11`、`E15` `spec_audit`、`E16` `spec_corpus`、`E19` tsc、`E37`、`E42` `formal_check`、`E43` 含 C99 0 值循环、`E48` C 运行时单测、`E49` C99 ABI/代码生成单测、`E50` 双后端差分）；
   - `node compiler/tools/regress.ts --catalog` 一致；
   - `node compiler/tools/docs_audit.ts` 退出码 `0`。
2. **正反例矩阵、双后端 64/32 位对齐与撤回变异全覆盖（逐项对齐 `P-06 v2.2` §4 `C-03`～`C-09`、`C-11`～`C-15`）**：
   - **词法/解析/打印往返（`C-03`）**：`f"..."` 与 `` f`...` `` 嵌套花括号、结构体字面量、嵌套插值串、`{{`/`}}` 转义、`` f`...` `` 多行缩进剥离与 `E0119`、槽内物理换行/注释报 `E0105`、空槽 `f"{}"` 报 `E0105`、模式/属性/`const` 位写 `f"..."` 报 `E0105`、`ast_printer` 往返恒等；
   - **语义定型、所有权与 `spec_corpus` 语料（`C-04`、`C-05`、`C-06`、`C-12`）**（严格按“一个分支一个文件”放入对应诊断码目录）：
     - 0 槽 `f"plain"` 退化 `literal`；
     - `Temp_stmt` `str` 正反例：`takes_str(f"x={x}")` / `val o: str? = some(...)`（语句内消费）零诊断通过，`val s: str = f"x={x}"` 与 `return f"x={x}"` 精准报 `E0207`；无标注 `val s = f"x={x}"` 报 `E0311`；`val s: String = f"x={x}"` 通过；
     - 具名 `UniqueMove` 变量 `u` 在 `f"{u}"` 后仍处于 `Alive` 可继续使用（零隐式 move）；
     - 槽类型未实现 `Display` 报 `E0515`（当实现 `Debug` 时校验 `fixRecipe` 含 `fmt.debug` 引导）；
     - `error` 手写 `impl Display` / `impl Debug` 报 `E0218`；`impl Display` 类型含同名固有 `fn to_string(self)` 报 `E0317`；
     - `@std_fmt_sink` 非 `std` 包使用报 `E0112`；在模拟 `std` 包夹具中验证 `write(mut buf, f"...")` 产出 `void ! FmtError`（支持 `?`、`val r = ...`）且 `write(mut buf, f"{buf.as_str()}")` 报 `E0106`；
   - **余归纳 `pub`-only `Debug` 与不透明域摘要（`C-08`、`C-09`）**：
     - 覆盖含私有不可打印字段（如 `raw u8` / `fn()`）的 `struct` 自动合成 `Debug` 并带 `, ..`；全 `pub` 字段不带 `, ..`；自引用递归 `struct Node` 正常合成不死循环；`pub enum` vs 私有 `enum` 载荷可见性差异；用户显式 `impl Debug` 覆写优先；`gc`/`handle`/`arena`/`borrow`/`raw`/`fn`/`dyn` 输出零地址固定摘要；
   - **`StringBuf`、`f32` binary32 最短往返、`FORMAT_ERROR_IN_MEMORY` 与双后端差分（`C-07`、`C-11`、`C-13`、`C-14`、`C-15`、`E48`/`E49`/`E50`）**：
     - 验证 `StringBuf.with_capacity(1024)` 写短串后 `into_string()` 释放，在 C99 `JENNY_RT_AUDIT_ALLOC=1`（及 ASan/UBSan 宿主）下 **0 尺寸失配、0 泄漏**；`len == 0` `into_string()` 释放缓冲返静态空串；`with_capacity(-1)` / `reserve(-1)` 抛可恢复 `BAD_LENGTH`；`truncate` 非 UTF-8 边界返 `err(StrError.InvalidUtf8Boundary)`；`as_str()`/`as_bytes()` 存活期间修改 `buf` 报 `E0202`；
     - 验证 `0.1f32.to_string() == "0.1"`、`1.0.to_string() == "1.0"`、`(-0.0).to_string() == "-0.0"`、`NaN`/`inf`/`-inf` 在 `jrt` 与 C99（64/32 位）逐字节一致；
     - 验证自定义 `Display.fmt` 返回 `err(FmtError.Failed)` 时，流式 `StringBuf`/`dyn FmtWrite` 正常传播 `err(FmtError.Failed)`，而 `to_string()` 与内存 `f"{bad}"` 触发可恢复故障 `FORMAT_ERROR_IN_MEMORY` 且 `catch` 恢复零泄漏；
   - **撤回变异自证**：至少执行 5 刀撤回变异（① 撤回 `StringBuf.into_string` 的 `cap > len` 收缩使 `JENNY_RT_AUDIT_ALLOC=1` 变红、② 撤回 `@std_fmt_sink` 降级前 `E0106` 别名检查、③ 撤回 `Temp_stmt` `str` 的 `E0207` 逃逸跟踪、④ 撤回余归纳 `Debug` 的隐藏字段 `, ..` 或私有 `enum` 载荷遮蔽、⑤ 撤回 `f32` binary32 独立最短往返使其退化为 `f64` 拓宽），均须被新增测试立刻击杀；
   - 本批独立 fuzz 种子区间见 `docs/orchestrator/batches/B-20261215-p06-2/fuzz_seeds.json`：`[783879000, 783880000]`。
3. **文档闭环**：
   - 任务日志 `docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md` 逐项标明“根本解决 / 临时补丁”，如实填写提交态实测数字；
   - 将 [`docs/ledger/spec_gap_ledger.md`](../ledger/spec_gap_ledger.md) 中 `G-62` 标为 `待验收`（写明落点提交/单号）；
   - 同步 `docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md` 卷首状态行与 `docs/design/specs/proposal/README.md` `P-06` 行（标注 `P06-2` 自检通过、待独立验收，`P06-3` 待后续切片）；
   - 完成后在本文末追加“## 完成情况汇总”（实施方只写到“🔎 自检通过，待独立验收”）。

---

## 人工决策记录（Q1：完成 P06-2 第 0 步全链路触点扫描与设计卡（提交 4de5ad0c4），检出 compiler/src/fv/*）

- **选择：** A（（推荐）以已拍板 P-06 v2.2 为全部 8 处唯一口径，并放行 fv/ 6 行最小失败关闭补齐后直接开跑实现）；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-15 14:11:08 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261215-p06-2/decisions/T-20261215-p06-2-stringbuf-fmt-interp-literals_Q1.md`

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施方与分支**：`agy-code`；分支 `orch/T-20261215-p06-2-stringbuf-fmt-interp-literals`（基线 `develop`）
- **核心提交**：
  - `3dc250d92`：P06-2 规范、四真值源、前端/语义/所有权、`jrt` 与 C99 运行时/双后端、23 条 `spec_corpus` 与 T21 双后端套件全量落地
  - `6841b6d18`：修复 `checkErasureLeaf` 裸泛型形参 `E0512` 漏报并补全 3 份历史探针 `impact-predict`
  - `901c9ef32`：修复回归门禁 E16/E18/E23/E34/E49 的 5 处问题（主控自检入账提交）
- **实测验证结果（提交 `901c9ef32`，`node tools/orchestrator.ts verify` 主控入账）**：
  - `preflight`：通过（`impact_scan` 0 处预测外变化；`patch_census` `S=108 F=45 T=7 R=214 W=173(+2) K=39 G=13`，0 裸 `R<N>` 注释）；
  - `regress`：**50 / 50 全部通过**（含四 `*-check`、`E16` `spec_corpus` 3519/3519、`E18` `jrt_tests` 149/149、`E19` `tsc` 0 错、`E23` 差分 0 健全性缺陷、`E34` 能力缺口 0 新发现、`E42` `formal_diff` 149/149 + 258/258、`E48` `c99_rt` 13/13 含 `JENNY_RT_AUDIT_ALLOC=1` & ASan/UBSan、`E49` `c99_abi_lower_tests` 21/21 含新增 T21 `p06_2_fmt_interp_tests` 6/6 双端 `auditLiveAllocs === 0`、`E50` 双后端黄金差分 `runtimeDiffPassed=86, failed=0` + GCC 常驻档通过）；
  - `regress --catalog`：**一致**；
  - `docs_audit.ts`：**0 断链**；
  - 独立模糊种子 `783879000`（已登记 `docs/orchestrator/batches/B-20261215-p06-2/fuzz_seeds.json`）：`--n 3000` 跑出 2015 变异体，**0 健全性缺陷 / 0 审计缺陷**；
  - 导出副本 5 刀撤回变异（M1 `StringBuf.into_string` 收缩 / M2 `@std_fmt_sink` `E0106` 别名 / M3 `Temp_stmt` `E0207` / M4 `pub`-only `Debug` 私有遮蔽 / M5 `f32` binary32 最短往返）：**5 / 5 全部击杀**。
- **台账与提案同步**：
  - `docs/ledger/spec_gap_ledger.md`：`G-62` 已标为 `待验收` 并追加状态轨迹；
  - `docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md` 与 `docs/design/specs/proposal/README.md` 已同步标注 `P06-2` 自检通过、待独立验收。
- **详细任务日志**：[`docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md`](../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md)（含 FC-1～FC-16 逐项落点与根治分类）。

---

## 验收结论

- **结论：** 退回返工
- **验收线与日期**：`claude-acceptance`，2026-12-15；验收对象 `4585f3c7`（实施末次提交 `901c9ef32`）
- **报告**：[`docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md`](../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance.md)；留出探针 [`2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/`](../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_probes/)
- **门禁**：主控实测 `regress --full --fast` 52/52、`--catalog` 一致、`impact_scan` 0 处预测外、新种子 fuzz `783879001` / `783879002` 0 缺陷；验收线 4 刀撤回变异全部变红。
- **退回原因（本单引入的健全性缺陷 1 处）**：`verify/ownership/flow.ts` `case "interp"` 在检查插值槽时用 `withoutTopCallReserve` 整体移除了外层调用的借用预约（对所有调用生效，不限 `@std_fmt_sink`），只检查槽的结果是否与预约相交，没检查槽内部的 `mut` / `own` / 写操作。于是 `g(v.as_mut_slice(), f"{grow(mut v)}")`、`h(mut sb, f"{eat(own sb)}")`、`gv(v.as_slice(), f"{clr(mut v)}")` 零诊断放行，`jrt` 报 `EXCLUSIVE_VIOLATION` / `STALE_REF`，C99 ASan 报 heap-use-after-free；同形无插值写法报 `E0106`。
- **返工清单**（详见报告 §5）：
  - **R1（健全性，必修）**：槽内 `mut` 借用、`own` 移交和写操作仍须与外层调用预约做冲突检查并报 `E0106`，只对瞬时只读、结果非视图的借用保留两阶段例外；探针 `sound/s01`、`s02` 须被拒，`s03` 的 `t_bump` 与 `base_bump` 同判；`spec_corpus` `E0106` 目录按一个分支一个文件补反例，`@std_fmt_sink` 模拟夹具补槽内 `mut` 宿主一例；`impact-predict` 列入上述 3 个探针。
  - **R2（规范一致）**：`const` 初值写插值串现报 `E0344`，按 `P-06 v2.2 §3.1.2` 与本单写入的 `R01 §2.3` / `R14 §1.6` 改报 `E0105`（或先走规范修订请用户裁定）；`impact-predict` 列入探针 `neg/lex_n9.jn`。
  - **R3（双后端单一真值源）**：`@std_fmt_sink` 识别收敛为 `core/ast.ts` 单一辅助函数供 `jrt` 与 C99 共用，同时判 `pkgId` 并读取配对 `.jni` 蓝图属性；补 `.jni` 属性 + `.jn` 实现的模拟夹具双后端单测。
- 返工方须在本文末追加 `## 完成情况汇总（返工）`。本轮结论为退回，验收线未追加 `G-62` 台账与 `P-06` 提案的验收状态。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **实施方与分支**：`agy-code`（返工轮）；分支 `orch/T-20261215-p06-2-stringbuf-fmt-interp-literals`（基线 `develop`）
- **返工代码提交**：`4be704c20`（`[agy-code] fix(ownership+parser+backend): 根治 P06-2 验收返工三项（插值槽预约健全性 / const 初值 E0105 / @std_fmt_sink 单源）`）
- **返工清单闭环情况（3/3 全部根本解决，0 项临时补丁）**：
  - **R1（健全性）**：删除 `freeze.ts#withoutTopCallReserve`，`flow.ts` `case "interp"` 完整保持外层调用预约栈、`bind.ts#checkAssign` 同步校验外层 `callReserve`；仅对经 `core/ast.ts#stdFmtSinkKindOf` 识别并透传至 `FnSig.stdFmtSink` 的 `@std_fmt_sink` 调用，按既有两阶段语义将第 0 实参预订为 `"reservedMut"`，放行 `sb.len()` 等瞬时只读非视图借用。实测验收探针 `sound/s01` 报 `E0106`、`sound/s02`（`t_own` 报 `E0201`、`t_roview` 报 `E0106`）、`sound/s03` 6/6 全报 `E0106` 与无插值写法完全同判；`E0106/` 新增 3 条单分支反例（`E0106-N108/N109/N110`）、`E0201/` 新增 `E0201-N89`，`T6` 补齐 `@std_fmt_sink` 槽内 `mut`（`E0106`）与 `own`（`E0201`）反例；现有正例（`T6`、`E0311-P4`、`E0207-P41/P42`、`E0515-P51`）全部通过。
  - **R2（规范一致）**：`syntax/core_decl/index.ts#parseConstDecl` 递归拦截 `const` 初值中的插值串并统一报 `E0105`（对齐 `P-06 v2.2 §3.1.2`、`R01 §2.3`、`R14 §1.6`）；实测 `neg/lex_n9.jn` 报 1 条 `E0105`（零级联 `E0344`）；新增 `E0105-N60.jn` 与 `E0105-N61.jn`。
  - **R3（双后端单一真值源）**：收敛为 `core/ast.ts#stdFmtSinkKindOf(fn, blueprint?, pkgId?)` 唯一入口（同判 `pkgId === STD_PKG_ID` 且兼读配对 `.jni` 蓝图），`js/gen.ts` 删除私有实现改调单源、`c99/context.ts` 收录带 `@std_fmt_sink` 的 `.jni` 自由函数、`c99/emit_call.ts` 透传配对蓝图；`T6` 新增 `.jni` 声明属性 + `.jn` 实现 + 成员导入（`import std.fmt.{write}`）模拟 `std.fmt` 双后端流式降级单测（含 `FailDisp` 双端一致返回 `err(FmtError.SinkFailed)`、C99 `auditLiveAllocs === 0`）。
- **提交态实测结果（提交 `4be704c20`，`node tools/orchestrator.ts verify` 主控入账）**：
  - `preflight`：通过（`impact_scan` 0 处预测外变化；`patch_census` `S=108 F=45 T=7 R=214 W=173(+2) K=39 G=13`，0 裸 `R<N>` 注释）；
  - `regress`：**52 / 52 全部通过**；
  - `regress --catalog`：**一致**；
  - `docs_audit.ts`：**0 断链**。
- **详细返工日志**：[`docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md`](../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) §11。

---

## 复核结论

- **结论：** 退回返工
- **验收线与日期**：`claude-acceptance`，2026-12-15。验收对象 `49590246`，返工代码提交 `4be704c20`。
- **报告**：[`docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework.md`](../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework.md)。留出探针在同名 `_probes/` 目录，本轮新增 `rework/`、`sink_mock/`、`sound/s04`。
- **门禁**：
  - 主控实测 `regress --full --fast` 52 / 52，`--catalog` 一致。
  - `impact_scan` 预测外变化 0。
  - 新种子 fuzz `783879003` / `783879004` 均 0 缺陷。
- **首轮三项已根本解决，本单健全性缺陷为 0**：
  - R1：`sound/s01`～`s03` 全部翻转为拒绝，与无插值写法同判。另写了 10 个槽内变体和 10 个 `@std_fmt_sink` 模拟用例，全部符合期望。
  - R2：`const` 初值中的插值串统一报 `E0105`。
  - R3：`core/ast.ts#stdFmtSinkKindOf` 成为单一入口，双后端配对 `.jni` 已实测通过。
- **退回原因：漏测。** 4 刀撤回变异中有 2 刀存活，全部门禁仍绿：
  - V2：`@std_fmt_sink` 第 0 实参改回普通 `mut` 预约（关掉 `isStdFmtSinkInterp`）。
  - V4：去掉 `bind.ts#checkAssign` 新增的外层调用预约检查。这项检查顺手修好了一个基线既有的 UAF，本轮新登记为台账 `D480`，状态“开放”。
- **返工清单**（详见报告 §6）：
  - **RW-1**：在 T6 或 `spec_corpus` 补正例 `fmt.write(mut sb, f"n={count(sb)}")`（零诊断，最好双后端执行），并补普通函数对照 `h(mut sb, f"n={count(sb)}")`（报 `E0106`）。撤回两阶段放行后，这组用例必须变红。
  - **RW-2**：在 `spec_corpus/E0106` 按“一个分支一个文件”补普通调用实参块内赋值反例：变量、字段、整体重绑、`match` 臂各一，外加插值槽单行块赋值一例（形态见探针 `sound/s04`、`rework/r03`）。撤回 `checkAssign` 预约检查后，这些用例必须变红。
  - **RW-3**：在日志 `impact-predict` 补列本轮新探针。
    - `expected_new_reject`：`sound/s04_block_assign_in_arg.jn`。
    - `expected_other_change`：`rework/r01`、`r02`、`r03`、`r04_const_c3`、`r04_const_c5`。
    - 以 `impact_scan` 实跑为准。
  - **RW-4**：日志写明顺手修复 `D480` 的修法性质和锁死用例；在 `D480` 状态轨迹追加 `→ **已修，待独立验收**`。
- 本轮结论为退回，验收线没有追加 `G-62` 台账、`P-06` 提案的验收状态，也没有勾选 `todo.md`。返工方完成后，在本文末追加 `## 完成情况汇总（返工 2）`。

---

## 完成情况汇总（返工 2）

- **当前状态**：🔎 自检通过，待独立验收
- **实施方与分支**：`agy-code`（返工 2 轮）；分支 `orch/T-20261215-p06-2-stringbuf-fmt-interp-literals`（基线 `develop`）
- **返工 2 提交**：`204e27d59`（`[agy-code] test(ownership+c99): 补齐 @std_fmt_sink 两阶段放行与 D480 块内赋值 7 条锁死用例并更新 impact-predict`）
- **返工清单闭环情况（RW-1～RW-4 全部闭环）**：
  - **RW-1**：`compiler/tests/c99/p06_2_fmt_interp_tests.ts` T6 `run_paired_sink` 新增 `fmt.write(mut sb, f",n={count(sb)}")` 双后端（`jrt` + C99 `auditLiveAllocs === 0`）零诊断正例，并补普通函数对照反例 `h(mut sb, f"n={count(sb)}")`（T6 与 `E0106-N111.jn` 均报 `E0106`）；导出副本撤回变异 V2（关掉 `call.ts#isStdFmtSinkInterp`）实测退出码 `1` 立即击杀。
  - **RW-2**：`compiler/tests/spec_corpus/E0106/` 按一个分支一个文件新增 5 条反例锁死 `D480`（`E0106-N112.jn` 变量赋值、`E0106-N113.jn` 字段赋值、`E0106-N114.jn` 整体重绑、`E0106-N115.jn` `match` 臂块内赋值、`E0106-N116.jn` 插值槽内单行块赋值）；导出副本撤回变异 V4（撤回 `bind.ts#checkAssign` 外层 `callReserve` 检查）实测退出码 `1` 立即击杀。
  - **RW-3**：任务日志 `impact-predict` 已补列 `sound/s04_block_assign_in_arg.jn`（`expected_new_reject`）与 `rework/r01_slot_variants.jn`、`rework/r02_field_sibling_pair.jn`、`rework/r03_slot_block_assign.jn`、`rework/r04_const_c3.jn`、`rework/r04_const_c5.jn`（`expected_other_change`），`impact_scan` 实跑 0 处预测外变化。
  - **RW-4**：任务日志 §12 已写明 `bind.ts#checkAssign` 顺手**根本解决** `D480` 及全部锁死用例；[`docs/ledger/compiler.md`](../ledger/compiler.md#d480) `D480` 总览状态已更新为 `待验收` 并在状态轨迹追加 `→ **已修，待独立验收**`。
- **提交态实测结果（提交 `204e27d59`，`node tools/orchestrator.ts verify` 主控入账）**：
  - `preflight`：通过（`impact_scan` 0 处预测外变化；`patch_census` `S=108 F=45 T=7 R=214 W=173(+2) K=39 G=13`）；
  - `regress`：**52 / 52 全部通过**；
  - `regress --catalog`：**一致**；
  - `docs_audit.ts`：**0 断链**。
- **详细返工 2 日志**：[`docs/log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md`](../log/tasks/T-20261215-p06-2-stringbuf-fmt-interp-literals.md) §12。

---

## 复核结论

- **结论：** 已验收
- **验收线与日期**：`claude-acceptance`，2026-12-15，第 2 轮返工复核；验收对象 `dad9c9d8`，返工 2 提交 `204e27d59`。
- **报告**：[`docs/tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md`](../tests/2026-12-15_p06_2_stringbuf_fmt_interp_literals_acceptance_rework2.md)。留出探针在同名 `_probes/` 目录，本轮新增 `rework/r05`。
- **门禁**（主控实测）：
  - `regress --full --fast` 52 / 52，`--catalog` 一致。
  - `impact_scan` 预测外变化 0。
  - 新种子 fuzz `783879005` / `783879006` 均为 0 缺陷。
- **返工 2 闭环**：
  - RW-1～RW-4 全部完成。
  - 上轮存活的两刀撤回变异，本轮由验收线独立复做，均被精准击杀：
    - V2（关掉 `@std_fmt_sink` 两阶段放行）：T6 新增的 `count(sb)` 正例变红。
    - V4（关掉 `checkAssign` 外层预约检查）：`E0106-N112`～`N116` 共 5 条变红。
  - 新探针 `r05` 覆盖复合赋值与下标赋值两种变体，均报 `E0106`，基线同样漏检。
- **本单健全性缺陷**：0。
- **台账与提案收尾**：
  - `G-62` 与 `D480` 的状态轨迹追加“已验收（根本）”，总览状态改为“已验收”。
  - `P-06` 提案状态行与提案总表追加“本单部分已验收”（`P06-3` 待后续切片）。
  - `todo.md` 无本单专属待办，未改动。
- **告知**：
  - `D480` 为基线既有缺陷，由本单顺手根本修复并关闭。
  - fuzz 不覆盖插值串与实参块内赋值形态。
  - 32 位 C99 未实测。
  - 字段不敏感与数组长度位 `E0344` 属既有保守口径。
