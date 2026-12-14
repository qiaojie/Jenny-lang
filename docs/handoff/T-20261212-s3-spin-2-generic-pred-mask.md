# 任务交接：T-20261212-s3-spin-2-generic-pred-mask（`P-30` 切片 2：普通泛型 10 项闭合内建谓词 `@spin if T is <Pred>`、分支所有权精化与 `JnTypeDict.pred_mask`）

- **任务 ID**：`T-20261212-s3-spin-2-generic-pred-mask`
- **所属批次**：`B-20261212-s3-spin-2`
- **任务类型**：编译器语义 + 所有权精化 + 双后端运行时特性实施（`jrt` 字典 `predMask` + `C99` 单态化折叠与 `rt_core.h` `pred_mask`）
- **指派执行方**：`agy-code`（默认 `gemini-4-neon-high`）
- **独立验收方**：`claude-acceptance`（默认 `opus-high`）
- **前置已就绪**：
  - `S3-Spin-1`（`aa765e32e`）已落地现行专章 `R19`、第一类静态/平台 `@spin if`、单源 `TargetConfig` 及 `SpinIfExpr` AST 节点；`P39-1`（`f6675f5b1`）已落地 `InlineBuf<T, const N>`；
  - `P-30 v2` 附录 E（拍板 1A）与附录 F.3 / F.4 / G.2（64 位 `80B` 偏移 `76`、32 位 `56B` 偏移 `52` 零膨胀实测）已定稿拍板；
  - 本单占**车道 C**，与并发批次 `B-20261212-fvm-1`（车道 B：`R14`/`R15`/`R16` + `frontend/` + `E43` 第 9 条 + `D466`）物理隔离：**本单严禁修改 `R14`、`R15`、`R16`、`*-sync` 生成物、`library/builtin/*.jni`、`compiler/src/frontend/{lexer,rd_parser,surface_ast,ast_printer}.ts`、`compiler/src/core/ast.ts`、`compiler/src/fv/`、`compiler/tools/lower_import_guard.ts`、`library/std/` 与 `formal/`**。

---

## 1. 背景与权威依据

1. **已拍板提案与现行专章**：
   - [`docs/design/specs/proposal/spin_metaprogramming_proposal.md`](../design/specs/proposal/spin_metaprogramming_proposal.md)（§3.2.1–§3.2.3、§5–§6 `S3-Spin-2`、附录 E 拍板 1A、附录 F.3 / F.4 及附录 G.2 实测校准）
   - [`docs/design/specs/reference/19_comptime_and_spin.md`](../design/specs/reference/19_comptime_and_spin.md)（`R19`）
   - [`docs/design/specs/reference/03_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md)（`R03 §3.2`/`§3.3`/`§4.1`/`§4.2`）
2. **现行参考探针目录**：
   - `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/`（重点对应 `p03_spin_if_branch_type_mismatch_neg.jn`、`p04`、`p05`、`p06_spin_if_generic_user_trait_neg.jn`）
3. **必读工程规则**：
   - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)
   - [`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)
   - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 2. 本单必须交付的核心内容

### 2.1 第二类普通泛型 `@spin if T is <10 项闭合内建谓词>`（预处理部分求值 + 名字解析 + 双分支定型）

1. **10 项闭合内建谓词与固定 `pred_mask` 位序（严守 `P-30` §3.2.1 / §3.2.3 / 附录 F.3）**：
   - `bit 0`：`TrivialCopy`
   - `bit 1`：`UniqueMove`
   - `bit 2`：`SharedValue`
   - `bit 3`：`NeedsDrop`
   - `bit 4`：`GcTrace`（与 `R03 §4.1` `MayContainStrongGc` 同源）
   - `bit 5`：`Send`
   - `bit 6`：`Sync`
   - `bit 7`：`ArenaStorable`
   - `bit 8`：`TreeOnly`
   - `bit 9`：`DomainBound`
   - *(高 22 位预留供后续扩展，现恒为 `0`。)*
2. **混合条件短路部分求值与门禁放开（`compiler/src/syntax/spin_meta/` + `sema/`）**：
   - 在 `resolveModule` 之前的静态裁剪阶段，当 `@spin if` 条件含 `T is <Pred>` 时：
     - 先对同一条件中所有第一类静态/平台原子代入求值并做布尔短路化简（`false && (T is ...) => false`、`true || (T is ...) => true`、`true && X => X`、`false || X => X`）；
     - 若化简结果为常量 `true` / `false`，直接按 `S3-Spin-1` 规则裁剪死分支（未选中分支不进 `resolver`/`decl_check`）；
     - 若化简后仍含 `T is <Pred>`：解除原先针对 `T is <Pred>` 的 `E0109` 门禁，将化简后的 `SpinIfExpr` 保留进入 `resolver`、`decl_check` 与 `ownership_checker` 执行**定义处双分支全检**；
     - 顶层声明位与 `.jni` 蓝图仍严格禁止 `T is <Pred>`（顶层仅接受第一类静态/平台条件，`.jni` 禁写任何 `@spin if`）。
3. **名字解析与非法谓词拦截（`resolve/resolver.ts` + `verify/decl_check/`）**：
   - 在 `SpinIfExpr` 条件位识别 `T is <Pred>`：左操作数必须解析为当前外围泛型函数 / 泛型 `impl` 作用域内的**类型形参 `T`**（消除探针 `p05`/`p06` 原报的 `E0347: T 是类型，不是值`）；若左操作数为普通值变量或非类型形参，报明确静态错误（如 `E0344_NON_CONST_EXPR`）；
   - 普通运行期泛型函数 `fn<T>`（含固有/Trait `impl<T>` 方法）内，右侧 `<Pred>` **严格限定上述 10 项闭合内建谓词**：若写具体类型（`T is i32`、`T is String`）或用户自定义 Trait（`T is MyTrait`），静态报 **`E0344_NON_CONST_EXPR`** 并提示普通泛型仅支持 10 项闭合内建谓词、具体类型/用户特征分流请改用 Trait 约束或后续 `@spin fn` 模板（闭环探针 `p06`）；
   - 条件支持 `!`、`&&`、`||` 与括号组合，最终定型为 `bool`；
   - **值位置与语句位置定型**：
     - 值位置 `@spin if` 强制要求携带 `else` 分支，两分支类型须合一为 $\tau$（`never` 底类型自动兼容，否则报 `E0345_TYPE_MISMATCH`，闭环探针 `p03`）；
     - 语句位置允许省略 `else`（定型为 `void`）；
     - `sema/ty_coverage.ts` 对保留的 `SpinIfExpr` 条件与双分支 100% 覆盖、零 ICE。

### 2.2 定义处分支所有权精化与 L0 Soundness 保卫（`verify/ownership/` + `verify/borrow_cfg/`）

1. **分支内谓词精化（落实 `R03 §4.1` & `P-30` §3.2.2）**：
   - 在 `T is TrivialCopy` 恒真成立的分支内（含简单否定逻辑与合取，如 `T is TrivialCopy` 的 `then` 分支、`!(T is TrivialCopy)` 的 `else` 分支、`A && T is TrivialCopy` 的 `then` 分支），将类型形参 `T` 的拷贝分类精化为 `TrivialCopy`（从而可多次使用/复制 `x: T` 而**不**触发 `E0201_USE_AFTER_OWN`）；
   - 在 `T is SharedValue` 恒真成立的分支内，将 `T` 精化为 `SharedValue`（允许共享拷贝/不按独占移动消费）；
   - 在反分支（或未覆盖该谓词的析取 `A || T is TrivialCopy`）中，**绝不**应用该精化，维持 `T` 的保守语义（`UniqueMove ∧ NeedsDrop`），对 `x: T` 二次移动必须准确报 `E0201_USE_AFTER_OWN`！
2. **分支汇合与析构守恒**：
   - 双分支出口按常规条件分支汇合 $\sigma_{\text{out}} = \sigma_{\text{then}} \sqcup \sigma_{\text{else}}$（例如 `then` 消费了某资源或 `else` 消费了某资源，汇合后标记为 `Moved`/条件移动，后续再访问准确报 `E0201`）；
   - 普通泛型 `T is TrivialCopy` 分支内**不**放宽 `T` 的 Trait 方法/字段访问约束（仍遵循定义处严格泛型检查）。

### 2.3 `JnTypeDict` 十一元组（槽 10 `pred_mask: u32`）与双后端等价（`jrt` + `C99`）

1. **统一 10 位 `pred_mask` 计算真值源（`sema/predicates.ts`）**：
   - 提供唯一纯函数 `computePredMask(ty, ctx) -> number`（覆盖上述 `bit 0..9`），同时服务于 `jrt` 字典发射、C99 单态化折叠与 C99 `jn_type_dict_t` 常量初始化——**严禁在前端、jrt、C99 各自手写平行谓词表**；
   - **擦除载体保守值规则（附录 F.3）**：对齐 `R03 §4.2`，`Send` / `Sync` / `DomainBound` / `GcTrace`（`MayContainStrongGc`）在擦除载体（`dyn Trait` / `fn`）上取保守值；`type_id`（槽 0）计算公式保持 **零修改**。
2. **`jrt` 字典模式（`compiler/src/backend/js/gen.ts` + `compiler/runtime/jrt.ts`）**：
   - 字典对象追加 `predMask: number`（槽 10）；
   - `gen.ts` 将保留的泛型 `SpinIfExpr` 翻译为在运行期按 `(__td_T.predMask & MASK) !== 0`（及其 `!`/`&&`/`||` 组合）选择分支执行，确保 `retain`/`release`/`drop` 触发序列与单态化语义 100% 一致（特别注意 `T is TrivialCopy` / `T is SharedValue` 分支内对 `T` 值的拷贝与作用域退出析构）。
3. **C99 运行时与代码生成（`runtime/c99/rt_core.h` + `compiler/src/backend/lower/` + `compiler/src/backend/c99/`）**：
   - `runtime/c99/rt_core.h`：在 `jn_type_dict_t` 末尾紧接 `bool is_direct_gc` 追加 `uint32_t pred_mask;`（槽 10）与 `JN_PRED_MASK_*`（`bit 0..9`）常量定义；
   - **零体积膨胀硬守卫**：保持现有 64 位 `sizeof(jn_type_dict_t) == 80` 与 32 位 `sizeof(jn_type_dict_t) == 56` `_Static_assert` **不变**，新增 `offsetof(jn_type_dict_t, pred_mask) == 76`（64 位）/ `52`（32 位）静态断言，并在 `runtime/c99/tests/test_rt_core.c`（`E48`）补单测；
   - `backend/lower/mono.ts`（及 `backend/c99/`）：
     - 单态化具体类型 `T` 时，直接调用 `computePredMask` 将 `SpinIfExpr` 的 `T is <Pred>` 折叠为编译期布尔常量，**彻底消除死分支**（生成的 C99 代码中不含死分支与运行期判断！）；
     - 发射 `jn_type_dict_t` 静态初始化器时准确填入 `.pred_mask = <u32>U`。
4. **规范正文同步（严禁修改 `R14`/`R15`/`R16` 真值源！）**：
   - `R03 §3.2`：将 `JnTypeDict` “十元组（槽位 0–9）”统一更新为“十一元组（槽位 0–10，槽 10 为 `pred_mask: u32`，64 位 80B / 32 位 56B 零膨胀）”，注明 `type_id` 零影响与擦除载体保守值规则；
   - `R03 §3.3` / `§4.1` / `§4.2`：同步普通泛型 10 项闭合内建谓词 `@spin if` 与分支内所有权精化说明；
   - `R19`：将第二类普通泛型 `@spin if T is <10 项闭合内建谓词>` 由“门禁中（`E0109`）”升格为“**现行（已落地）**”，补齐 10 项谓词与 `pred_mask` 位序表、混合条件短路部分求值规则、以及普通泛型禁 `T is Concrete/UserTrait`（`E0344`）规则；
   - 同步 `docs/design/specs/tests/regression_catalog.md`，保持 `spec_audit.ts` `D1=0`/`D2=0`。

### 2.4 明确不在本单范围（严禁扩 scope）

- ❌ `const fn`、`const { ... }` 与 `ConstEval` 升级（留待 `S3-Spin-3`）；
- ❌ `@spin fn<T>`、`@spin for $k`、`@spin error`、`.spun/` 两阶段管线（留待 `S3-Spin-4`）；
- ❌ `spin.feature(...)` 与 `G-65`（32 位 x86/ARM 架构值集待用户裁定，不在本单范围）；
- ❌ 修改 `R14`/`R15`/`R16` 真值源与 `*-sync` 生成物、`library/builtin/*.jni`、`frontend/` 与 `compiler/src/fv/`。

---

## 3. 第 0 步（触点扫描与设计卡）必答清单

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md` 并回答以下具体问题（附源码行号与基线复现）：

1. **现状基线复现**：复现探针 `p03`、`p04`、`p05`、`p06` 及混合条件 `@spin if spin.target_os == "windows" && T is TrivialCopy` 的当前报错行为。
2. **预处理部分求值与保留 `SpinIfExpr` 链路**：说明 `syntax/spin_meta/`（或 `sema/` 裁剪器）在 `resolveModule` 之前如何对混合条件做短路化简、如何区分保留的泛型 `SpinIfExpr` 与应报 `E0109` 的未开放特性（如 `spin.feature` / `const fn` / `sizeof<T>()`），以及 `resolver.ts`、`decl_check/`、`ty_coverage.ts` 的全部触点。
3. **分支所有权精化与析构/复制安全**：说明 `borrow_cfg/build.ts` 与 `ownership/`（`check.ts` 等）如何在 `T is TrivialCopy` / `T is SharedValue` 分支内传递精化上下文、在汇合点安全合并 `σ` 状态，并保证 `jrt` 字典路径在 `T is TrivialCopy` 分支内对泛型值的重复读取不会误触发重复 `drop` 或 `release`！
4. **`computePredMask` 单源设计与 C99/jrt 对齐**：核查 `sema/predicates.ts` 现有 10 项谓词实现（特别核对 `GcTrace` ↔ `MayContainStrongGc`、擦除载体 `dyn`/`fn`、`InlineBuf<T, N>`、`Phantom<T>`、`RawPtr<T>`、`arena T`/`handle T`），给出 10 位掩码真值表及 `runtime/c99/rt_core.h`、`backend/lower/`、`backend/c99/`、`backend/js/gen.ts`、`runtime/jrt.ts` 全部触点。
5. **并发防撞核查**：确认修改清单严格不触碰 `R14`、`R15`、`R16`、`*-sync` 生成物、`library/builtin/*.jni`、`frontend/{lexer,rd_parser,surface_ast,ast_printer}.ts`、`core/ast.ts`、`src/fv/`、`lower_import_guard.ts`、`library/std/` 与 `formal/`。

---

## 4. 验收标准与门禁要求

1. **全量回归与审计**：
   - `node compiler/tools/regress.ts --full` 全绿（含 `E36`、`E37`、`E43`、`E48` 64/32 位 C99 运行时单测、`E49` C99 ABI 与降级层、`E50` `jrt` ↔ C99 黄金差分、`spec_audit`、`docs_audit`）；
   - 因触及 `resolver.ts` / `decl_check` / `ownership` / `gen.ts` / `lower/` / `c99/` 等敏感入口，按 `implementation_sop.md` 执行 `spec_corpus --cross-check` 并如实记录结果；
   - `node compiler/tools/docs_audit.ts` 与 `node compiler/tools/spec_audit.ts` 退出码均为 `0`（`D1=0` / `D2=0`）。
2. **双后端差分、所有权精化与变异锁**：
   - 正式回归覆盖：`p03`（值位置双分支类型不匹配 `E0345`）、`p04`/`p05`（泛型 `T is <Pred>` 正例与 `TrivialCopy` 分支内二次使用不报 `E0201`）、`p06`（`T is Concrete`/`T is UserTrait` 报 `E0344`）、反分支/析取不精化仍报 `E0201`、汇合点单分支消费后访问报 `E0201`、混合条件短路裁剪（`false && T is TrivialCopy` 与 `spin.target_os == ... && T is TrivialCopy`）；
   - **`E50` 双后端（`jrt` 字典 `predMask` ↔ `C99` 单态化折叠，64 位 + 32 位）全 10 项谓词矩阵差分**：覆盖典型类型 `i64`、`String`、`heap i64`、`gc Box`、`arena i64`、`handle(own) i64`、`Vec<i64>`、`InlineBuf<i64, 4>`、`RawPtr<i64>`、`Phantom<i64>`、`[]i64`、`dyn Trait`、`fn(i64) -> i64`，并验证 C99 生成源码中死分支已被编译期折叠消除；
   - 执行本批次新种子 fuzz（种子区间 `docs/orchestrator/batches/B-20261212-s3-spin-2/fuzz_seeds.json`：`[418049000, 418050000]`）并做撤回变异验证关键逻辑非空转。
3. **文档闭环**：
   - 任务日志 `docs/log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md` 逐项标明“根本解决 / 临时补丁”并只报实测；
   - 完成后在本文末追加“完成情况汇总”（实施方只写到“自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-13）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复，放行】p03/p04 是第一类 `@spin if true`。按 R19 §2.2（现行）和 P-30 拍板 3A，未选中分支在 resolveModule 之前就裁掉，基线零诊断是正确的，保持不变。交接单 §4.2 把它们写成“值位双分支 E0345 / 泛型正例”属于引用错误，按铁律 1 以 R19 为准裁断。泛型语义的对应反例（值位两分支不合一报 E0345、反分支含未声明名报 E0347、值位缺 else 报 E0345）在 spin_if_tests.ts 和 spec_corpus 里新增，并在日志中写明这一裁断。
- 【确认项 2 答复，放行，附一条要求】同意改写 E0109-N23.jn 和 c99_abi_lower_tests.ts:1029。要求：替换后的 N23 仍须锁住 R19 §2.3 的“被求值侧命中门禁条件原子报 E0109”这条路径，即在未短路的被求值侧放 `sizeof<T>()` 或 `spin.feature(...)` 这类条件原子，不能只换成 `@spin for`。`@spin for` 走的是另一条门禁，可以另外加一份语料。同时 R19 §2.3 E0109 列表和 §4 第 1 条要删掉 `T is <Pred>`，并补上新开放的规则。
- 【确认项 3 答复，放行，附一条要求】ty_coverage 的豁免必须按结构判定：只免“保留的 SpinExpr(form==='if').cond 经 !/&&/||/Group 链直达的 IsTestExpr.target”，不能用一个宽泛的 inSpinCond 标志把条件里其他值表达式也一并免掉。另加一条 G4 撤回变异：把豁免放宽到整个 cond，用 ty 覆盖反例验证它会转红。
- 【确认项 4 答复，放行】① 已核实 gen.ts dictCode 漏了 raw，同意作为 §4.3 连带修复纳入；日志写明 jrt.ts nameStorage 对 raw 原本就回落到 trivial，这次只是显式化。② 本单精化范围按交接单 §2.2 限定为 TrivialCopy/SharedValue（含隐含 NonView），decl_check 不放宽。同步 R03 §4.1/§4.2 时只写“本切片已落地的所有权层精化”，不要写成“其他谓词分支禁止收窄”或改窄 R03 §4.1 第 3 条的措辞。`T is ArenaStorable`/`Send`/`Sync` 分支不精化造成的保守误拒，登记到 docs/ledger 台账，留给后续单。
- 【对齐规范：短路化简范围】R19 §2.3 和 P-30 §3.2.2 只写了左侧常量的四条规则：`false && X => false`、`true || X => true`、`true && X => X`、`false || X => X`。设计卡 B.1 额外加了右侧常量吸收裁剪 `pred && false => false`、`pred || true => true`，规范没有写，不得据此裁掉分支。按规范，“化简后仍含 T is”时两分支都要进入检查，所以保留该 SpinExpr，条件里剩下的布尔字面量由 evalSpinGenericCond 和 jrt 的 spinIfExpr 求值；FC-1 的零残留断言相应放行 LiteralExpr(bool)。`pred && true => pred`、`pred || false => pred` 不改变哪些分支被检查，可以保留。如果确实要右侧吸收裁剪，先登记成待用户裁定项，不要自行实现。
- 【computePredMask 失败关闭】predicates.ts 的各谓词是三值的（yes/no/deferred）。computePredMask 必须写明：在具体类型上下文里，任何谓词答 deferred，或 classifyStorage 返回 deferred/param_unknown，都要失败关闭（返回 null 或抛错，调用方映射为 LowerUnsupportedError、C99CodegenError 或 jrt 的 Unrunnable），绝不能静默落成 0 或 1。已核实擦除载体（dyn/fn/heap dyn 等）在现行 predicates.ts 里直接答 YES/NO，不需要另写一套保守映射。classifyStorage 答 view 时 b0/b1/b2 全为 0（与真值表里 []i64、dyn、fn 一致）。G4 加一刀变异：把 deferred 映射成 0，用递归类型或环类型探针验证它会转红。
- 【降级遍历器不得把条件当值遍历】下面这些遍历器目前都会递归进 SpinExpr.cond，而 IsTestExpr.target 的 `T` 是类型名，没有 ty，也不是局部绑定：mono.ts:2131 scanExpr(e.cond)、gc_roots.ts:1155 walkExprRoots(e.cond)、gc_roots.ts:529 exprMayHitSafepoint 的 IsTestExpr 分支、gc_guards.ts:1746 walkExprGuards(e.cond)、cleanup.ts:238 exprMayFailOrCall 和 L1039 walkExpr。设计卡把 gc_guards 标为“不改”，把 gc_roots L1154 标为“已有”，这样不够。要求在 sema/predicates.ts 提供唯一的判定函数（如 isGenericSpinCond / isRetainedGenericSpinIf），这些遍历器统一据此跳过泛型谓词条件，只遍历两个分支（mono 和 C99 只遍历选中分支）。触点表补列这些行，并用一个含 gc 局部和 gc 类型实参的泛型 `@spin if` 探针，在 jrt 和 C99 两端各跑一次冒烟。
- 【C99 选中分支发射与汇合析构】emitSpinIfExpr 复用 emitIfExpr 的分支骨架（结果槽或 alive 标志、coerceValToExpected、consumeValOwnership、emitScopeExitDrops），只去掉 C 的 if 和死分支。cleanup.ts 的计划按泛型声明生成、两臂都分析，所以必须保证选中臂上 cleanup 计划里的 phi_join_drop 和 drop flag 照常发射，不能漏也不能重复析构。E50 加两组探针：then 臂 `own x`、else 臂不消费，以及反过来。分别用选中 then 和选中 else 的具体 T 实例化（如 i64 对 String、heap i64），jrt 与 C99 比对 retain/release/drop 的次数和顺序，C99 再跑一次 ASan/LSan。
- 【触点表补列与口径补记】① pruneSpinModule 除 sema/check.ts 外还有 check_file.ts:287、module/package.ts、backend/js/run.ts:228 三个入口，补列为“核对不改”，并确认保留的 SpinExpr 能经各入口流到 verify、gen 和 C99；② core/safe_scope.ts:110 禁止 `@safe` 修饰 IfExpr/MatchExpr 语句，保留的 `@spin if` 语句只记录实测行为，不改语义，和 IfExpr 不一致时登记台账；③ rt_core.h L280 注释“十元组（R03 §3.2：槽 0..9）”和 R03 IT-9（L282）“JnTypeDict 十元组不变”一并改为十一元组；④ 交接单 §2.3 第 3 条的“.pred_mask 静态初始化器”在日志里写明：现行 C99 全单态化，没有 jn_type_dict_t 实例发射点，不适用，只落 layout.ts 和 test_rt_core.c 的偏移断言；⑤ 值位缺 else 的 E0345 已由 spin_prune 的 hasFinalElseBlock 报出，exprShellOf 进入 synthShell 后不能对同一节点重复报 E0345，加一条单测锁定只报 1 次。
- 【探针维度补充】除设计卡 §6 外再覆盖：泛型函数内闭包里的 `@spin if T is …`（jrt 继承外层 __td，C99 闭包的 typeEnv）；impl<T> 方法用 impl 层 T、trait 默认方法用方法层 T；`Self is TrivialCopy` 报 E0344；局部值绑定名为 `T` 时遮蔽类型形参的情形；嵌套 `else @spin if` 链上 else 精化的累积和弹出（`!(T is TrivialCopy)` 嵌在内层）；经 dyn 或函数值间接调用泛型函数时字典在匹配点绑定（IT-9）。另外 E50 矩阵里 `handle(own) i64` 这一格如果暴露出 jrt nameStorage 把 `handle(own)` 回落成 trivial 的既有偏差，属于不同根因，登记台账，不要顺手扩大范围。
- 【32 位覆盖口径】本机没有 32 位工具链，日志、交接单汇总和回执都要把“E50 32 位原生差分”写成“未覆盖（环境限制，待 Windows 宿主补测或由用户豁免）”，不能计入已覆盖。32 位档目前实测到的只有 rt_core.h/test_rt_core.c 的 `offsetof(pred_mask)==52` 静态断言、layout.ts 32 位布局单测和 --target-bits=32 前端/jrt 路径，数字只报实测值。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施分支与主要提交**：`orch/T-20261212-s3-spin-2-generic-pred-mask`
  - `46eec2d95` 第 0 步触点扫描、设计卡与 `impact-predict`
  - `63bd7647a` `S3-Spin-2` 完整实现（`predicates`/`spin_prune`/`resolver`/`decl_check`/`ty_coverage`/`bounds_prover`/`effect_inferencer`/`unsafe_boundary`/`borrow_cfg`/`ownership`/`rt_core.h`/`lower/*`/`c99/*`/`js/gen`/`arena_elide`/`jrt`、规范 `R03`/`R19` 与 `P-30` 状态同步、台账 `D468`/`D469`/`D470`、17 条逐分支语料、6 组 `spin_if_tests`、`E50` 2 组 `G8:spin_if` 与批次 fuzz 种子 `418049000`）
  - `38278bfaf` 为 3 条含泛型辅助函数的 `spec_corpus` 正例补标 `// exec: driver`
- **提交态实测摘要**（详见任务日志 [`docs/log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md`](../log/tasks/T-20261212-s3-spin-2-generic-pred-mask.md)）：
  - `node tools/orchestrator.ts verify`（commit `38278bfa`，已入账）：**`preflight` 通过**（`impact_scan` 0 预测外；`patch_census` `S=101(+1) F=42 T=5 R=214 W=165(+2) K=33 G=13`）、**`regress` `50/50`**（`E16` 3354/3354、`E48` 18/18、`E49` 19/19、`E50` Clang `82/4/0/0` + GCC 通过）、**`regress --catalog` 一致**；
  - `spec_corpus --cross-check --fast`：3376 条 × 2 遍 + CLI 壳 16 条，**差异 0**（168.9s）；
  - `E50` `G8:spin_if` 专项：Clang `--sanitize` **5/5 通过**、GCC **5/5 通过**（含 10 谓词 × 13 类型矩阵、C99 死分支零生成校验、双向非对称 `own` 汇合、GC 活根冒烟、闭包/`impl<T>`/trait 默认体/函数值；宿主实测为 Linux `x86_64` 含 `-m32`，`bits32_native=NATIVE_OK`，64/32 位原生双档均实测通过）；
  - 新种子 fuzz（`seed=418049000`，`n=3000`）：变异体 2061，参考执行 103718 步，**健全性缺陷 0（内存）/ 0（类型），审计缺陷 0**；
  - 导出副本 6 项撤回变异（`M1`–`M6`，含 `ty_coverage` 放宽与 `computePredMask` `deferred->0`）全部击杀；`docs_audit` 与 `spec_audit` 退出码均为 `0`（`D1=0`/`D2=0`）；
  - 严格遵守车道 C 隔离红线（零触碰 `R14`/`R15`/`R16`、`*-sync` 生成物、`library/builtin/*.jni`、`frontend/{lexer,rd_parser,surface_ast,ast_printer}.ts`、`core/ast.ts`、`src/fv/`、`lower_import_guard.ts`、`library/std/`、`formal/`）。
- **台账与后续交接**：新登记 `D468`（`decl_check` 分支约束精化下推）、`D469`（`core/safe_scope.ts` 语句级 `@safe @spin if` 对齐）、`D470`（`jrt.ts` `nameStorage` 补齐 `handle(own)`/`borrow`）；全部修法均为根本解决、零临时补丁。

## 验收结论

- **结论：** 已验收
- **验收方 / 日期**：`claude-acceptance`，2026-12-13；验收对象 `3ab947d5`（merge-base `54cb428a`）
- **报告**：[`docs/tests/2026-12-13_s3_spin_2_generic_pred_mask_acceptance.md`](../tests/2026-12-13_s3_spin_2_generic_pred_mask_acceptance.md)；留出探针 [`docs/tests/2026-12-13_s3_spin_2_generic_pred_mask_probes/`](../tests/2026-12-13_s3_spin_2_generic_pred_mask_probes/)
- **门禁（主控实测）**：`regress --full --fast` 50/50、`--catalog` 一致、`impact_scan` 预测外 0、fuzz `418049001` / `418049002`（`--gc-fault`）健全性缺陷 0/0、GC 审计 0；`patch_census` S+1 / W+2 均为新语法节点的正当遍历或构造
- **留出探针**：五维 + 运行期对拍共 50 余例全部符合期望；31 类型谓词分流与具体类型所有权判定逐类一致，jrt / C99（64 位与 32 位）完整掩码逐格相同；C99 ASan/UBSan/LSan 与 `live_allocs=0` 全过
- **撤回变异**：4 刀（`!` 不翻转、假分支授予精化、C99 反转选中分支、去遮蔽判定）全部击杀
- **修法性质**：全部根本解决，无临时措施
- **台账**：本单不关闭既有条目；`D468`/`D469`/`D470` 维持开放；验收线新登基线既有 [`D472`](../ledger/compiler.md#d472)（C99 `Vec<gc T>` 与 `Vec<heap U>` 同程序时辅助函数重名，构建失败关闭，与本单无关）
- **提案**：`P-30` 卷首切片 2 状态行与提案总表追加“本单部分已验收”
