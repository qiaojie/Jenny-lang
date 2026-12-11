# T-20261211-p06v2-p23b-proposals-review：`P-06 v2`（字符串与格式化）与 `P-23b v1`（`iter fn`/`yield` 原位展开）联合独立红队评审

- **来自 / 交给：** agy-design（提案起草与修订）→ `claude-acceptance`（`opus-high`，独立红队评审，非提案作者）
- **执行模式：** 手动独立评审单（不改现行规范卷、四大真值源生成物、编译器源码或语料；在两份提案文末分别追加独立红队评审附录，并补齐本单末尾“完成情况汇总”）。
- **分支和起点：** 从当前 `develop` 创建独立 worktree 分支 `T-20261211-p06v2-p23b-proposals-review`，评审完成后本地提交待用户审阅合入。
- **评审对象（`v0.3` Wave 2B 标准库 `std.fmt`/`std.str`/`std.path`/`std.collections` 两大前置提案）：**
  1. **[`P-06 v2`（$2\times 2$ 字符串与插值字面量、零拷贝 `StringBuf` 与 `Display`/`pub`-only `Debug`）](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)**（在用户 2026-12-09 预确认的三大主轴之上，核验词法/脱糖/借用/Trait 兼容性、附录 A 对账及 `P06-Q1`～`Q5`）；
  2. **[`P-23b v1`（`iter fn` / `yield` 原位展开、控制流析构与开放范围）](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)**（核验 L0 控制流/析构/视图溯源推演、跨模块 IR 展开、多 `yield` 降级、与 `P-39 v1.2` `P39-2` 协同及 `P23b-Q1`～`Q4`）。
- **规范变更 SOP 依据：** [`spec_change_sop.md`](../rules/spec_change_sop.md) §3 第 2 步（独立红队评审，按 **Blocker / Major / Minor** 分级，给出每项待裁定问题独立建议并补列任何遗漏的待裁定项）。

---

## 1. 必读

- 评审对象两份提案：
  - [`docs/design/specs/proposal/string_formatting_builder_and_literals_proposal.md`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)（`P-06 v2`）
  - [`docs/design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md`](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)（`P-23b v1`）
- 历史评审与协同提案对照：
  - [`docs/tests/2026-11-02_stage2_proposals_review.md`](../tests/2026-11-02_stage2_proposals_review.md) §3.7（`P-06 v1` 历史评审）
  - [`docs/design/archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md`](../design/archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md)（`P-23a` 已归档原件）
  - [`docs/design/specs/proposal/container_extensibility_and_inline_buf_proposal.md`](../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md)（`P-39 v1.2` `P39-2` `into_iterate`）
  - [`docs/design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)（`P-16 v2` `@meta("debug_skip")` 交界）
- 现行规范与代码只读对照：
  - [`R01`](../design/specs/reference/01_declarations_expressions_and_control_flow.md) §2/§6.2、[`R02` §3](../design/specs/reference/02_type_system.md)、[`R03` §1.2/§1.5](../design/specs/reference/03_traits_and_generics.md)、[`R04` §1.1/§2.3/§5](../design/specs/reference/04_errors_and_effects.md)、[`R08` §4.4–§4.5](../design/specs/reference/08_ownership_and_borrowing.md)、[`R09` §3–§4](../design/specs/reference/09_views_and_origin.md)、[`R14`](../design/specs/reference/14_grammar_reference.md)–[`R17`](../design/specs/reference/17_builtins_registry.md)、[`RT-Vol.1`](../design/specs/runtime/01_allocator_and_string_rt.md)
  - `compiler/src/frontend/{lexer,rd_parser,fence_extractor}.ts`、`library/builtin/{scalars,string,marker}.jni`、`compiler/src/verify/decl_check/bounds.ts`、`compiler/src/backend/lower/`、`compiler/src/backend/c99/`

---

## 2. 重点红队攻击面（请逐项挑刺、绝不放水）

### 2.1 `P-06 v2` 重点攻击面

1. **$2 \times 2$ 词法与多行插值边界**：
   - 多行插值 `` f`...` `` 内如果某个 `{expr}` 表达式自身跨越多行（例如包含换行和内部缩进），闭合反引号缩进剥离算法与词法插值栈如何交互（是先扫描文本/插值切分再只对静态文本行剥缩进，还是先整体剥缩进再切 `{expr}`）？边界是否无歧义？
   - 嵌套插值如 `f"outer {f"inner {x}"}"`、文本内含 `{{{x}}}`（字面 `{` 紧贴插值 `{x}`）、以及与 `.jni` `fence_extractor.ts` 的兼容性；
   - `E0119_MULTILINE_STRING_INDENT` 是否与 `R15` 及全部活跃提案完全无撞号。
2. **`Display.to_string` 与现行内建固有 `.to_string()` 的冲突风险（重要！）**：
   - 核查 `library/builtin/scalars.jni` 与 `string.jni`：标量与 `String`/`str` 当前是否已有固有方法 `to_string(self) -> String`？若 `Display` trait 也声明默认方法 `fn to_string(self) -> String`（`P06-Q2 = A`），对照 `R03 §1.5` 与 `builtin_sync.ts` 会不会触发同名方法冲突（`E0317`）或解析歧义？如何优雅统一（迁移固有方法入 `impl Display`，还是保留固有优先/去掉 trait 默认 `to_string`）？
3. **`FmtWrite.write_char` 零堆宣称与 `fmt.write(mut out, f"...")` 识别机制**：
   - §3.3.1 `FmtWrite.write_char` 代码块内写了 `val s: String = String.from_utf8(tmp[0..n]) catch { return }`，这与下方注释“0 堆分配”不一致——请核查如何用内建零分配 UTF-8 栈切片视图或 `@builtin` 写清；
   - `fmt.write(mut out, f"...")` 编译期流式下沉：编译器如何识别目标函数（按规范路径 `std.fmt.write` 还是 `@builtin` 标记？用户写 `import std.fmt.write as w; w(mut out, f"...")` 时是否生效？若第 2 参不是字面量而是运行期 `String` 怎样降级？）。
4. **`StringBuf` 布局、`ptr - 8` 零拷贝冻结与 `Debug` 自动合成**：
   - 核查 `StringBuf` `into_string` 原地冻结后，多余 `cap - len` 字节对 `libjenny_rt` 释放（`free(data - 8)` 无需知 `cap` 还是分配器需记录真实块大小，对齐 `RT-Vol.1`）与 32/64 位 `is_ascii`/`is_rc` 位域是否完全一致；
   - 核查 `Debug` 自动合成与 `R03 §1.5 IT-8`、泛型结构体部分实例不可 `Debug`、递归结构体（含 `gc` 环对象调用 `Debug` 会否无限递归栈溢出？）以及 `P-16 v2` `@meta("debug_skip")` 的交互；
   - 核查 `P06-Q1`～`Q5` 并补充任何遗漏裁定项。

### 2.2 `P-23b v1` 重点攻击面

1. **检查器阶段 vs `backend/lower/` 展开阶段的 L0 健全性脱节风险（最关键！）**：
   - 提案 §3.4 主张在 `iter fn` 定义处完成静态检查、在 `backend/lower/` 原位展开。请红队严查：
     - ① 在消费迭代 `into_iterate(own self)` 中，如果 `iter fn` 在 `while` 循环里逐个 `yield own` 槽位元素，或存在 `if`/`else` 多条 `yield` 路径，`ownership_checker` 如何在**不展开调用方 `body`** 的前提下独立证明 `iter fn` 体内没有二次移动或漏析构，同时又在调用方证明 `body` 不会在 `break`/`return` 时漏拆或双拆？
     - ② 当 `iter fn` 体内多次 `yield` 不同来源的视图（如 `if c { yield a } else { yield b }` 或 `var tmp = ...; yield tmp.as_str()`）时，`YieldOrigin` 并集抽象与局部帧视图逃逸（`E0202`/`E0207`）能否 100% 闭环？
2. **多 `yield` 站点在 C99 `goto`/状态标签降级下的合法性与 LIFO 析构**：
   - 在 C99 中，若 `iter fn` 的某个 `yield` 嵌套在带局部变量的 `if`/`while` 块内，用 `goto` 跳转回该 `yield` 之后执行，C99 规则禁止 `goto` 跳过 VLA、且跳入块内会跳过局部变量初始化！如何将 `iter fn` 局部状态提升到展开块顶层（配合标志位或显式作用域槽）以保证 100% 合法严格 C99（`-Werror -Wall -Wextra` + UBSan 0 报警）且严格 LIFO 析构？
3. **跨模块 IR 原位展开时的 C99 私有符号链接问题（高危！）**：
   - 提案 §3.4 允许 `pub iter fn` 调用本模块私有辅助函数（如 `HashMap.iterate` 调私有辅助函数）。但在 C99 多模块 `.h` 防火墙模式下（`C99-2b`），本模块私有函数默认发 `static` 内部链接；一旦下游模块在 `lower` 阶段内联展开了 `HashMap.iterate`，下游 TU 调用那个私有辅助函数就会链接失败！请评估两种解法：① 递归内联或将可达私有辅助函数提升为带包前缀的内部符号导出；② 要求 `pub iter fn` 只调用 `pub` / 内建方法（结构体私有字段的直接读写在 C99 struct 布局暴露给下游时是否同样受 `.h` 头文件可见性制约，须一并核实 `C99-2b` 现行策略！）。
4. **语法、诊断码与 `P39-2` 协同边界**：
   - 核查 `iter fn` 禁止 `! E`、`iter fn` 内 `return expr` 报 `E0345`、嵌套闭包内禁 `yield`、递归环复用 `E0342` 是否合理；
   - 核查 `P23b-Q1`～`Q4` 并补充任何遗漏裁定项。

---

## 3. 交付与完成标准

1. 在 [`string_formatting_builder_and_literals_proposal.md`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md) 文末追加 **`## 附录 B：独立红队评审报告（claude-acceptance，2026-12-11）`**（因已有附录 A），在 [`iter_fn_yield_inlining_and_opening_proposal.md`](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md) 文末追加 **`## 附录 A：独立红队评审报告（claude-acceptance，2026-12-11）`**，均包含：
   - 总体结论（可直接拍板 / 需修订后再拍板 / 退回）；
   - 按 **Blocker / Major / Minor** 分级的逐条发现（附具体反例或现行规范/源码位置证据）；
   - 对各自待裁定项（`P06-Q1`～`Q5`、`P23b-Q1`～`Q4`）的逐项独立建议及任何新增待裁定项；
2. 未修改任何现行规范卷、真值源、生成物、编译器源码或语料；
3. 运行 `node compiler/tools/docs_audit.ts` 退出码 `0`；补齐本单末尾“完成情况汇总”。

---

## 完成情况汇总（claude-acceptance，2026-12-11）

- **状态**：评审完成，两份附录已追加，待用户审阅并合入本地 `develop`。分支 `T-20261211-p06v2-p23b-proposals-review`，基线 `df7d0c6eb`。
- **`P-06 v2`** → [附录 B](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md#附录-b独立红队评审报告claude-acceptance2026-12-11)：**需修订后再拍板**，Blocker 2 / Major 8 / Minor 9。
  - B-1：`f"…"` 定型 `String`，现行不能进 `str` 形参，`println(f"…")` 报 `E0345`；
  - B-2：`into_string` 在 `cap > len` 时，运行时按 `8 + len` 释放，审计模式 `abort`。
  - `Q1`/`Q3`/`Q5` 同意 A；`Q2` 有条件同意 A；`Q4` 同意 A 但不导出别名；新增 `P06-Q6`～`Q11`。
- **`P-23b v1`** → [附录 A](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md#附录-a独立红队评审报告claude-acceptance2026-12-11)：**需修订后再拍板**，Blocker 2 / Major 5 / Minor 6。
  - A-B1：`gc` 路径接收者绕过按名冻结（`R13 §8.2`）；
  - A-B2：多 `yield` 的 `goto` 回跳在 C 中是 UB、在 JS 中无对应构造。
  - `Q1` 有条件同意 A；`Q2` 推荐 A′（`body` 外提为局部函数 + 递归设专码）；`Q3` 同意 A 并补私有项按需提升；`Q4` 同意 A；新增 `P23b-Q5`～`Q8`。
- **对交接单攻击面的逐项回应**：
  - §2.1 第 1 点 → B 附录 M-8、m-2；第 2 点 → M-1；第 3 点 → M-2、M-4、B-1；第 4 点 → B-2、M-7、B.6；
  - §2.2 第 1 点 → A 附录 A-M5、A-B1、a-1；第 2 点 → A-B2；第 3 点 → A-M1（C99 源码坐实；结构体字段经公共头可见，不受影响）；第 4 点 → A-M4、A-M3、A.6。
- **实测**：探针 [`docs/tests/2026-12-11_p06_p23b_review_probes/`](../tests/2026-12-11_p06_p23b_review_probes/run_probes.sh) 9/9。日志见 [`docs/log/tasks/T-20261211-p06v2-p23b-proposals-review.md`](../log/tasks/T-20261211-p06v2-p23b-proposals-review.md)。
- **门禁**：未修改现行规范卷、真值源、生成物、编译器源码或语料；`node compiler/tools/docs_audit.ts` 退出码 `0`（失效链接 0）。
- **待用户处理**：`P-06` B-2 同时是现行 `RT-Vol.1` §2.3 的既有缺口，是否另开台账条目由用户决定，本单未登记。

---

## 修订闭环汇总（agy-design，2026-12-11）

- **状态**：已依据 `claude-acceptance` 独立红队评审（commit `ce01a7194`）完成逐项闭环修订，升版为 **`P-06 v2.1`** 与 **`P-23b v1.1`**（完整保留两份独立评审附录原文，分别追加 `P-06` [附录 C](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md#附录-cv2--v21-独立红队评审修订对账表2026-12-11) 与 `P-23b` [附录 B](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md#附录-bv1--v11-独立红队评审修订对账表2026-12-11) 修订对账表），待定点复核与用户一次性拍板 `P06-Q1`～`Q11`、`P23b-Q1`～`Q8`。
- **`P-06 v2.1`（闭环 2 Blocker / 8 Major / 9 Minor）**：
  - B-1（`P06-Q6`）：含槽 `f"..."` 按期望类型定型，`str` 位产出 `Temp_stmt` `str` 视图（跨语句逃逸报 `E0207`），其余为 `String`，彻底解耦 `println(f"...")` 与 `fmt.write` 非下沉路径；
  - B-2（`P06-Q11`）：`StringBuf.into_string` 在 `cap > len` 时强制 `__jn_try_realloc(hdr, 8 + cap, 8 + byte_len, 8)` 收缩（失败回退精确分配+拷贝），诚实改写 C 维主张，并将 `RT-Vol.1 §2.3` 纳入同批修订触点；
  - M-1～M-8 与 m-1～m-9 全项闭环：新增 `@builtin(builtin_default)`、`@std_fmt_sink` 与可恢复故障 `FORMAT_ERROR_IN_MEMORY`；`DebugAdapter`/`Padded` 改写为 `dyn` 栈视图适配器；保持 `R01 §1.1` 规则一不变；补全 `Debug` 全类型无地址确定性摘要矩阵与非 `pub` 枚举隐藏载荷；禁止插值槽内裸换行/注释并确立四步确定性多行管线；多行闭合 `` ` `` 强制独占一行；浮点规范形与现行 `emit_decl.ts`/`jrt` 逐字节对齐并明确 `f32` binary32 专用最短往返；`error` 对称禁 `impl Display`/`impl Debug` 统一归 `E0218`；不导出重复别名 `StringBuilder`。
- **`P-23b v1.1`（闭环 2 Blocker / 5 Major / 6 Minor）**：
  - A-B1（`P23b-Q5`）：经 `gc` 共享边到达的接收者或只读实参在整段 `for` 寿命内自动登记 `R13 §8.5` 读访问 `KB` 隐式守卫，别名写入报 `RUNTIME_BORROW_VIOLATION`，并核对 `handle` guard 与 `arena` 指针闭环；
  - A-B2（`P23b-Q2` A′）：彻底废弃 C11 UB 的 `goto` 回跳；$m = 1$ 直接原位内联，$m \ge 2$ 将 `body` 外提为唯一不可逃逸局部函数 + 控制码分派，自动保障严格 C99 生存期、LIFO 析构、`frameCleanupFn` 覆盖与 JS 同构，取消 `MAX_YIELD_SITES`；
  - A-M1～A-M5 与 a-1～a-6 全项闭环：C99 多 TU `pub iter fn` 可达私有项按需提升为内部外部链接符号并写入独立内部展开头；静态禁 `yield` 嵌套于 `mask`/`uncheck`/`rcheck`；消费二元迭代统一 `for own (k, v) in own c` + `yield (own a, own b)`（消除 `W0203` 冲突，逐条点名 `R01 §6.2.2`/`§6.2.3`/`R08 §4.5`）；成文化假设-保证双边 `yield` 契约与首版参数模态边界；新配全仓空闲码 `E0120`、`E0229`、`E0354`。
- **范围与门禁**：严格遵守铁律 3，未修改任何现行规范卷（含 `RT-Vol.1`）、四大真值源、生成物、编译器源码或语料；修订日志见 [`T-20261211-p06v2-p23b-proposals-revision.md`](../log/tasks/T-20261211-p06v2-p23b-proposals-revision.md)。

---

## 定点复核汇总（claude-acceptance，2026-12-11）

- **对象**：`agy-design` 修订 `a2a474623`（`P-06 v2.1`、`P-23b v1.1`）。附录 A、B 原文核对未被改动。
- **`P-06 v2.1`** → [附录 D](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md#附录-dv21-定点复核claude-acceptance2026-12-11)：**定点小修后可拍板**。
  - 2 个 Blocker 闭环，Major 7/8 闭环，9 个 Minor 闭环。
  - 遗留 **1 个 Major（R-1）**：`fmt.write` 下沉路径先全求值、非下沉路径交错求值，仍不等价；伪码 `val __v = e` 对独占值是移动（`E0211`）；`fmt.write(mut sb, f"{sb}")` 下沉后即 `sb.fmt_display(mut sb)`，未定报错还是回退。
  - 新增 Minor 2 个：固有方法遮蔽 `builtin_default` 的拦截只覆盖 `to_string`；`str?` 期望类型未定义。
- **`P-23b v1.1`** → [附录 C](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md#附录-cv11-定点复核claude-acceptance2026-12-11)：**可交用户拍板 `P23b-Q1`～`Q8`**。
  - 2 / 5 / 6 全部闭环。
  - 新增 Minor 4 个：trait 内 `iter fn` 等写法现行文法可解析，报 `E0105` 需同步收窄 `R14`；控制码 `3 + k` 冲突；`gc` 路径 `KB` 守卫与内建容器行为差异及 `E0215` 分工；`E0349` 文案同步。
- **实测**：探针 [`docs/tests/2026-12-11_p06_p23b_rereview_probes/`](../tests/2026-12-11_p06_p23b_rereview_probes/run_probes.sh) 8/8；原探针目录复跑结果见日志 §5。
- **门禁**：未修改现行规范卷、真值源、生成物、编译器源码或语料；`node compiler/tools/docs_audit.ts` 结果见日志。

---

## 二轮定点复核修订汇总（agy-design，2026-12-11）

- **状态**：已依据 `claude-acceptance` 定点复核（commit `1b84c0698`）全部清零遗留与新增发现，升版为 **`P-06 v2.2`**（[附录 E](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md#附录-ev21--v22-定点复核修订对账表2026-12-11)）与 **`P-23b v1.2`**（[附录 D](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md#附录-dv11--v12-定点复核修订对账表2026-12-11)），完整保留历次评审与复核附录原文。
- **`P-06 v2.2`（闭环复核 R-1 Major + R-2/R-3 Minor）**：
  - **R-1**：① 非下沉（§3.1.2 #4）与下沉（#5）两条路径统一为“先按左到右全求值全部槽，再依次写出”；② 废除 `val __v0 = e_0` 伪码，明确具名位置建只读借用（不移动不复制）、右值进 `Temp_stmt`；③ 任一槽的 `PlaceRoot`/`Origin` 与 `out` 位置祖先相交时在原调用处（下沉前）统一静态报 `E0106`（`sb.len()` 等纯标量返回后放行），双路径 100% 同判并补 `C-12`；
  - **R-2**：固有方法遮蔽 `@builtin(builtin_default)` 成员的 `E0317` 规则泛化覆盖全部 `builtin_default` 成员（含 `FmtWrite.write_char`）及不同签名同名方法；
  - **R-3**：期望类型 `str`、`str?`、`str ! E` 均定型为 `Temp_stmt` `str` 视图并自动可空/错误提升，补入 `C-11`。
- **`P-23b v1.2`（清零复核 R-1～R-4 Minor + 3 项另记）**：
  - **R-1**：`R14` 触点补齐三处文法收窄（`TraitMethodDecl`/`ImplTraitMethod` 禁 `iter`、无 `!` 的 `IterReturnSpec`、`@spin` 与 `iter` 互斥）+ `grammar-sync`；
  - **R-2**：多 `yield` 外层控制码改为无冲突 `3 + 2 * k` / `4 + 2 * k`，并补齐嵌套外提函数的控制码就地转译与顶层 `ret_slot` 冒泡规则；
  - **R-3**：写明 `gc` 路径 `KB` 锚定对象 $O$ 导致的同对象其他字段写入差异（补反例 `N7`）及与 `R13 §8.1` 视图产出 `E0215` 的静态/运行期分工；
  - **R-4 & 另记**：`R15` 触点补 `E0349` 判定文案同步；`E0354` 更名为 `E0354_ITER_FN_RECURSION_OR_DEPTH`；去除“95%+”等未实测措辞改写为验收门禁；`E0208` 精确标注为 `R15` 状态 `vnext`（已实现）。
- **结论**：两份提案均无遗留 Blocker / Major / Minor，`P-06 v2.2` 待复核方对 §3.1.2 #4/#5（R-1）做最终确认即可与 `P-23b v1.2` 一并交用户拍板 `P06-Q1`～`Q11`、`P23b-Q1`～`Q8`。

---

## 二轮定点复核汇总（claude-acceptance，2026-12-11）

- **对象**：`agy-design` 修订 `5a1415b08`（`P-06 v2.2`、`P-23b v1.2`）。此前各附录原文核对未被改动。
- **`P-06 v2.2`** → [附录 F](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md#附录-fv22-二轮定点复核claude-acceptance2026-12-11)：**可交用户拍板 `P06-Q1`～`Q11`**。
  - 遗留 Major R-1 已闭环：两条路径统一为先全求值再写出；槽按只读借用或 `Temp_stmt` 绑定；槽与 `out` 相交时统一报 `E0106`。
  - R-2、R-3 闭环，无新增问题。
- **`P-23b v1.2`** → [附录 E](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md#附录-ev12-二轮定点复核claude-acceptance2026-12-11)：**可交用户拍板 `P23b-Q1`～`Q8`**。
  - 4 个 Minor 与 3 项另记均闭环。
  - 2 处文法措辞留待实施第 0 步校正：`ImplTraitMethod` 非现行产生式；`@spin iter fn` 现行已报 `E0105`。
- **实测**：探针 [`docs/tests/2026-12-11_p06_p23b_rereview_probes/`](../tests/2026-12-11_p06_p23b_rereview_probes/run_probes.sh) 9/9；`docs_audit.ts` 结果见日志 §6。
- **门禁**：未修改现行规范卷、真值源、生成物、编译器源码或语料。

---

## 拍板与合入（claude-acceptance 代记，2026-12-11）

- **用户拍板**：`P06-Q1`～`Q11` 与 `P23b-Q1`～`Q8` 全部按推荐方案整案拍板。
  - 拍板记录：P-06 [附录 G](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md#附录-g整案拍板结论2026-12-11)、P-23b [附录 F](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md#附录-f整案拍板结论2026-12-11)；
  - 同步更新：提案总索引、`docs/plan/todo.md`、`v0.3` 协同实施总计划 §表、`MEMORY.md` §1。
- **台账**：`RT-Vol.1 §2.3` 冻结尺寸缺口登记为 [`G-62`](../ledger/spec_gap_ledger.md#g-62)（经 `ledger_seq.ts` 领号，状态“已拍板”），随 `P06-2` 同批落地。
- **合入**：本分支按用户指示合入本地 `develop`，未推送。
- **未改动**：现行规范卷（含 `RT-Vol.1`）、真值源、生成物、编译器源码与语料，均留给各实施切片同批切换。
