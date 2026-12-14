# 任务交接：T-20261211-s3-spin-1-platform-if-d166-d241（P-30 切片 1：静态/平台 `@spin if` 落地 + 闭环 `D166` / `D241`）

- **任务 ID**：`T-20261211-s3-spin-1-platform-if-d166-d241`
- **所属批次**：`B-20261211-s3-spin-1`
- **任务类型**：编译器前端 + 语义预处理特性实施 + 缺陷根治（含规范专章 `R19` 落卷与 `grammar-sync` 同步）
- **指派执行方**：`agy-code`（默认 `gemini-4-neon-high`）
- **独立验收方**：`claude-acceptance`（默认 `opus-high`）
- **前置已就绪**：
  - `P-30 v2` 全部 9 项核心裁定已于 2026-11-18 整案拍板（附录 E），并于 2026-12-11 完成现行净版与双后端基线校订且通过独立复核（附录 F–K，提交 `8237af82`）；
  - 本单与并发批次 `B-20261211-p39-1`（`InlineBuf` + `D394`/`D395`）及 `B-20261211-s0-slice`（`std.slice`）分属独立车道：**本单禁止修改 `library/builtin/*.jni`、`formal/`、`compiler/runtime/jrt.ts`、`runtime/c99/` 与 `library/std/slice/*.jn`**。

---

## 1. 背景与权威依据

1. **总计划**：
   - [`docs/plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)（批次 1 `S3-Spin-1`）
2. **已拍板并校订完成的提案**：
   - [`docs/design/specs/proposal/spin_metaprogramming_proposal.md`](../design/specs/proposal/spin_metaprogramming_proposal.md)（§1–§3.2、§5–§6 `S3-Spin-1`、附录 E 拍板结论、附录 F.1 / F.2 / F.4 / F.5 基线校订及附录 G–K 复核闭环）
3. **关联缺陷台账**：
   - [`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D166` 与 `D241` 卡片
4. **现行参考探针目录**：
   - `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p30_spin_probes/`（重点对应 `p01`、`p02`、`p02b`、`p07`、`p07b`、`p07c`、`p07d`、`p13`、`p14a`、`p15`）
5. **必读工程规则**：
   - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)
   - [`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)
   - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 2. 本单必须交付的核心内容

### 2.1 彻底关闭 `D166` 与 `D241`（门禁补齐 + 语句位 ICE 根治 + 退役 `@spin expr`）

1. **根治 `D241`（`TyCoverageError` ICE）**：
   - 彻底消除语句位 `@spin if` / 旧 `@spin expr` 在类型覆盖检查阶段触发 `TyCoverageError` 内部异常的问题（验证原探针 `p02b` 与 `p15` 零 ICE，且 `p15` 中被选中的 `@spin if true { val a = consume(own p) }` 后续 `return p.v` 准确报 `E0201_USE_AFTER_OWN`）。
2. **补齐 `D166` `E0109` 门禁（仅放开第一类静态/平台 `@spin if`）**：
   - 对本切片**尚未实现**的元编程形态统一在解析/语义门禁处以 `E0109_DEFERRED_FEATURE_NOT_IN_MVP` 明确拒绝（不得静默忽略，也不得触发 ICE 或 `E0347` 假报错）：
     - 第二类泛型类型谓词 `@spin if T is <Pred>`（留待 `S3-Spin-2`）；
     - `const fn` 与 `const { ... }`（留待 `S3-Spin-3`）；
     - `@spin fn` / `@spin fn<T>` 与 `@spin for`（留待 `S3-Spin-4`）；
     - `spin.feature(...)`（按附录 E / F.1 #3 保持 `E0109` 门禁后置）；
     - `@spin dsl`（不在本版范围，维持解析拒 `E0105` 或门禁拒绝）。
   - 修复 `parseAtDecl` 丢弃 `pub` / `pkg` 可见性修饰符的历史缺陷（确保 `pub @spin fn` 在 AST 中保留 `vis`，再由门禁或后续切片统一处理，见探针 `p14a`）。
3. **正式退役 `@spin expr`（按拍板 4A + 附录 F.1 #2）**：
   - 从文法真值源 `R14`、解析器及 `R01 §2.6`（L120–122）、`R01 §7`（L425）、`R03 §2.2`（L416）中清理已退役的 `@spin expr`；
   - 解析期遇到 `@spin expr` 报告清晰的语法错误（`E0105`，可提示改为后续 `const { ... }`）；
   - 运行 `grammar-sync` 同步 `compiler/src/grammar/jenny_grammar.spec.ts`、`compiler/GRAMMAR_CHECKLIST.md`、`compiler/src/syntax/index.gen.ts`（禁止手改生成物）。

### 2.2 第一类静态与平台 `@spin if`（顶层声明位 + 语句/表达式位，按拍板 3A 与附录 F.2）

1. **文法与位置规则（`R14` + `frontend/`）**：
   - **`.jn` 顶层声明位**：支持 `@spin if <Cond> { TopDecl* } [ else @spin if <Cond> { TopDecl* } ]* [ else { TopDecl* } ]`；
     - 顶层 `@spin if` 仅作条件分组，**不引入新的模块作用域**；被选中分支中的 `import`、`import c`、`struct`、`enum`、`trait`、`impl`、`fn`、`const`、`type` 等声明透明合并到外层模块顶层（支持嵌套 `@spin if`）；
   - **函数体内语句位与表达式位**：支持 `@spin if <Cond> { ... } [ else @spin if ... ]* [ else { ... } ]`；
     - **值位置（表达式位）强制要求 `else` 分支**——即使条件静态恒为 `true`，缺少 `else` 也必须在编译期拒绝（静态错误，不得静默放行）；
     - **语句位置允许省略 `else`**（条件为 `false` 时等价于空语句/被裁剪）；
   - **`.jni` 蓝图禁止写 `@spin if`**：按拍板 3A，`.jni` 蓝图文件内任何位置出现 `@spin if` 均报编译期静态错误（保持蓝图跨平台不变性，见探针 `p13`）；
   - **全分支语法检查**：无论分支是否被选中，所有分支都必须先通过词法与语法解析（未选中分支中的语法错误必须正常报 `E0105`）。
2. **`resolver` 之前静态求值与 AST 裁剪（`compiler/src/sema/`）**：
   - 在 `resolveModule` **之前**执行第一类静态/平台 `@spin if` 求值与 AST 裁剪，确保**未选中分支不进入 `resolver` / `decl_check` / `ownership_checker` / 后端**——从而跨平台代码可以在未选中分支中合法引用另一平台独有的 `import`、FFI 符号或类型（如 Linux 下 `@spin if spin.target_os == "windows" { win.CreateFileW(...) } else { posix.open(...) }` 零 `E0347`）；
   - **支持的条件表达式与布尔短路部分求值**：
     - 布尔字面量 `true` / `false`；
     - 本模块可静态折叠的布尔/整型 `const` 常量（按现行 `const_eval` 可在 `resolver` 前安全识别的常量；若涉及需要 `resolver` 后的模块常量，第 0 步须明确给出处理边界与支持范围）；
     - 平台与配置属性 `spin.*`（见下方封闭值集）；
     - 运算符：`!`、`&&`、`||`、`==`、`!=`、`<`、`<=`、`>`、`>=` 及括号分组；
     - **短路部分求值**：`false && <expr>` 直接折为 `false`、`true || <expr>` 直接折为 `true`（未求值侧允许包含非本平台/未实现属性或后续扩展条件，仍需文法合法）；若条件求值依赖运行期变量或非布尔类型，报 `E0344` / 类型错误（第 0 步对齐精确诊断码）。
   - **封闭 `spin.*` 属性与值集（严格对齐附录 F.2）**：
     - `spin.target_os: literal` ∈ `{"linux", "macos", "windows", "wasi", "freestanding"}`
     - `spin.target_arch: literal` ∈ `{"x86_64", "aarch64", "riscv64", "wasm32"}`
     - `spin.target_pointer_width: usize` ∈ `{32, 64}` —— **必须与 `--target-bits=32|64` 共用单一目标配置真值源**（严禁维护两套独立开关！）
     - `spin.target_endian: literal` ∈ `{"little", "big"}`
     - `spin.profile: literal` ∈ `{"debug", "release", "test"}`
     - `spin.gc_policy: literal` ∈ `{"cyclic", "rc_only", "forbid"}` —— **严格锁死为 `R13 §11` 现行三档**（不得出现已废弃的 `"tracing"`）；与所属封闭候选集之外的字符串字面量比较直接报编译期错误（如 `E0344`）！
     - 访问不存在的 `spin.<unknown>` 属性报明确编译期错误（不得吞掉或恒返 `false`）。
   - **目标配置传递与可测性**：
     - 第 0 步核查 `jenny_cli.ts` 及 `sema/check.ts` 现行 CLI/API 选项（如 `--target-bits`、`--gc-policy`、`--profile` 等），确保在单机回归与 `spec_corpus` 测试中能够确定性切换 `target_os` / `target_arch` / `target_pointer_width` / `profile` / `gc_policy`（如需在 `CheckOptions` 或 CLI 新增/复用的目标覆盖参数，第 0 步写明并在 `docs/design/specs/` 与帮助输出中保持一致）；
     - **严守 `E37` 模块状态复位铁律**：裁剪与目标配置全部挂在单次编译局部上下文上，严禁引入跨编译残留的模块级可变全局状态。
3. **双后端验证（`E50`）**：
   - 因第一类 `@spin if` 在 `resolveModule` 之前静态裁剪，裁剪后的 AST 直接复用于 `jrt` 与 `C99` 两条后端，零新增运行时节点；
   - 必须提供 `E50` 双后端（`jrt` ↔ `C99` 64 位 & `--target-bits=32`）差分回归测试，覆盖顶层声明位（跨平台函数/常量/结构体切换）、语句位、表达式位、嵌套 `else @spin if`、`spin.target_pointer_width == 32 / 64`、`spin.gc_policy == "forbid" / "rc_only" / "cyclic"` 与所有权联动（`p15`）。

### 2.3 规范专章 `R19` 落卷与受影响规范同步（严格守 `spec_change_sop.md`）

1. **新建 `docs/design/specs/reference/19_comptime_and_spin.md`（`R19`）**：
   - 按拍板 7A 与附录 F.1 #2 创建净版专章 `R19`；
   - 在 `docs/design/specs/README.md` §2 登记 `R19`（并按第 0 步核对结果纳入 `ZERO_DEBT_VOLUMES` 硬门禁，确保 `spec_audit.ts` 与 `docs_audit.ts` 全绿且 `R19` 零债务占位）；
   - 完整写明已落地的第一类静态/平台 `@spin if` 规则、`spin.*` 封闭值集、`.jni` 禁令与短路部分求值；对尚未开放的 `S3-Spin-2`～`4` 能力（`T is`、`const fn`/`const {}`、`@spin fn`/`@spin for`/`.spun`）在章节内以清晰的“当前门禁状态（`E0109`）”标明边界，不引入任何 `TODO`/`待定`。
2. **同批更新现行规范卷与目录**：
   - `R01 §2.6`（L120–122）与 `R01 §7`（L425）：改指 `R19` 并删除 `@spin expr`；
   - `R03 §2.2`（L416）：改指 `R19` 并删除 `@spin expr`；
   - `R05`（`.jni` 蓝图章节）：补充禁止在 `.jni` 蓝图中使用 `@spin if`；
   - `R14`（文法参考）：新增顶层 `TopSpinIf` / 表达式与语句 `SpinIfExpr`（含 `else @spin if`）、删除 `@spin expr` 产生式，并通过 `grammar-sync` 生成三份生成物；
   - `docs/design/specs/tests/regression_catalog.md`：补齐本切片新增正反例映射。
   - **明确不预占 `R15` 新诊断码**：`SPIN_EVAL_ERROR` / `SPIN_USER_ERROR` / `SPIN_TEMPLATE_PRIVATE_REF` 留待 `S3-Spin-3` / `S3-Spin-4` 合入时按实际需要分配，本单不改 `R15` 预占号。

### 2.4 明确不在本单范围（严禁扩 scope）

- ❌ 第二类普通泛型 `@spin if T is <10 谓词>` 与 `JnTypeDict.pred_mask`（留待 `S3-Spin-2`）；
- ❌ `const fn`、`const { ... }` 与 `ConstEval` 升级（留待 `S3-Spin-3`）；
- ❌ `@spin fn<T>`、`@spin for $k`、`@spin error`、`$` 词法与 `.spun/` 两阶段管线（留待 `S3-Spin-4`）；
- ❌ `spin.feature(...)` 与 `Tapestry.toml [features]`（保持 `E0109` 后置）。

---

## 3. 第 0 步（触点扫描与设计卡）必答清单

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261211-s3-spin-1-platform-if-d166-d241.md` 并回答以下具体问题（附源码行号与基线复现命令）：

1. **现状基线复现**：复现 `D166`（无门禁 `SpinDecl`/`SpinExpr`、`parseAtDecl` 丢 `vis`）与 `D241`（`p02b` / `p15` 触发 `TyCoverageError` ICE），贴出精确行号与错误堆栈。
2. **文法与 AST 触点**：列出 `R14`、`compiler/src/syntax/spin_meta/index.ts`、`surface_ast.ts`、`core/ast.ts`、`rd_parser.ts`、`feature_gate.ts` 全部触点，说明顶层 `TopSpinIf` 与语句/表达式 `SpinIfExpr`（含 `else @spin if`）的解析消歧方案，以及退役 `@spin expr` 后对现行语料的零破坏核验。
3. **静态裁剪阶段落点与模块图交互**：说明静态/平台 `@spin if` 裁剪在多文件包加载（含被顶层 `@spin if` 包裹的 `import` / `import c` 声明！）与 `resolveModule` 之间的精确落点——**重点回答**：当未选中顶层分支里含 `import nonexistent_win_mod` 时，模块图/依赖加载器是否也不会尝试解析该未选中分支的 `import`？
4. **单源目标配置与 `spin.*` 诊断表**：核查 `jenny_cli.ts`、`sema/check.ts`、`lower/layout.ts`、`c99/driver.ts` 现有 `--target-bits` / `--gc-policy` 配置传递链路，给出单源 `TargetConfig` 设计与 `spin.*` 非法枚举值/非法属性名/值位置缺 `else`/`.jni` 写 `@spin if` 各自的精确诊断码。
5. **`R19` 落卷与 `spec_audit` 核查**：核查在 `R18`（`P-02` `C02` 升格）尚未创建前新增 `19_comptime_and_spin.md` 对 `docs_audit.ts`、`spec_audit.ts`、`ZERO_DEBT_VOLUMES` 的影响，确保无断号门禁阻断。
6. **防撞核查**：确认修改清单不触碰 `library/builtin/*.jni`、`formal/`、`compiler/runtime/jrt.ts`、`runtime/c99/` 与 `library/std/slice/*.jn`。

---

## 4. 验收标准与门禁要求

1. **全量回归与审计**：
   - `node compiler/tools/regress.ts --full` 全绿（含 `grammar-sync --check`、`E37` 状态复位、`E49` 32/64 位、`E50` 双后端差分、`spec_audit`、`docs_audit`）；
   - 若触及 `E16X_FULL_TRIGGERS` 敏感文件（如 `jenny_cli.ts` / `resolver.ts` / `decl_check`），按 `implementation_sop.md` 执行 `spec_corpus --cross-check` 并如实记录结果；
   - `node compiler/tools/docs_audit.ts` 与 `node compiler/tools/spec_audit.ts` 退出码均为 `0`。
2. **新增回归与探针闭环**：
   - `P-30` 切片 1 相关场景全部转化为正式双后端回归用例：`p01`、`p02`、`p02b`、`p07`、`p07b`、`p07c`、`p07d`、`p13`（`.jni` 禁写）、`p14a`（`pub` 可见性不丢）、`p15`（所有权 `E0201` 无 ICE），外加顶层条件 `import` 裁剪、值位置缺 `else` 拒绝、`spin.gc_policy` 非法值拒绝、`spin.target_pointer_width == 32/64` 双字长 `E50` 差分、短路部分求值、未选中分支语法错误 `E0105`、以及 `T is`/`@spin fn`/`@spin for`/`const fn`/`const {}`/`spin.feature` 全部报 `E0109`；
   - 执行本批次新种子 fuzz（种子区间见 `docs/orchestrator/batches/B-20261211-s3-spin-1/fuzz_seeds.json`：`[1008089000, 1008090000]`）并做撤回变异验证关键修复非空转。
3. **台账与文档闭环**：
   - `docs/ledger/compiler.md` 中 `D166`、`D241` 按规则标闭环；
   - 任务日志 `docs/log/tasks/T-20261211-s3-spin-1-platform-if-d166-d241.md` 逐项标明“根本解决 / 临时补丁”并实测报数；
   - 完成后在本文末追加“完成情况汇总”（实施方只写到“自检通过，待独立验收”）。

---

## 完成情况汇总

- **状态**：🔎 **自检通过，待独立验收**（实施方：`agy-code`，2026-12-12）
- **核心代码提交**：`cc2cc39f2`、`8c90a115b`、`9ee879cc2`、`3ba5773ef`（分支 `orch/T-20261211-s3-spin-1-platform-if-d166-d241`）
- **交付摘要**：
  1. **规范 `R19` 落卷与全套同步**：新建 [`docs/design/specs/reference/19_comptime_and_spin.md`](../design/specs/reference/19_comptime_and_spin.md) 并登记为 `ZERO_DEBT_VOLUMES`；同步 `README.md`、`R01`、`R03`、`R05`、`R14`（144 → 150 产生式）、`R15`（扩充 `E0344`，零预占新码）、`R16`（`@spin` 行）与全部生成物（`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 零漂移）；新增台账 `G-65`（32 位 x86/ARM 与 BSD 封闭集缺口）。
  2. **第一类静态/平台 `@spin if` 与 `D166`/`D241` 闭环**：新增 `compiler/src/sema/target_config.ts`（单源 `TargetConfig` 与全仓唯一 `resolveEffectiveGcPolicyCore`）与 `compiler/src/sema/spin_prune.ts`（`.jni` 禁令 `E0105`、`mergePairedAst`/`scanEdges`/`resolveModule` 前顶层+语句+表达式位裁剪、严格短路、9 类局部绑定遮蔽防穿透、泛型 `NON_CHILD_KEYS` 全 AST 承载位覆盖、`assertNoUnprunedSpinIf` 零残留断言）；修复 `parseAtDecl` 丢 `vis`（`p14a`）、退役 `@spin expr`（`E0105` 提示 `const {}`）、全量门禁未放开形态（`@spin fn`/`@spin for`/`const fn`/`const {}`/`T is`/`spin.feature` → `E0109`）；透传 CLI `--build-profile`/`--target-os`/`--target-arch`/`--target-endian`/`--target`/`--target-bits`（保留 `run --profile`）并同源修复 `backend/js/gen.ts` 32 位 `targetPtrBytes`。
  3. **测试、差分与台账收口**：新增 23 条 `spec_corpus` 单分支语料（实现前 3/23 红 → 实现后 23/23 绿）、21 项 `compiler/tests/sema/spin_if_tests.ts` 专项单测、`c99_diff.ts` `G8` 3 组宿主无关 `jrt ↔ C99`（64/32-bit 与 `gc_policy` 三档）双端差分；更新 `docs/ledger/compiler.md` 中 `D166`/`D241` 为待独立验收，同步 `P-30` 提案与总表状态；严格零触碰禁改区（`library/builtin/*.jni`、`formal/`、`compiler/runtime/jrt.ts`、`runtime/c99/`、`library/std/slice/*.jn`）。
- **实测数字**（提交 `3ba5773ef`，详见[任务日志](../log/tasks/T-20261211-s3-spin-1-platform-if-d166-d241.md)）：
  - `node tools/orchestrator.ts verify`：**通过（已入账）**，`regress 50/50`、`regress --catalog` 一致（314 ID）、`preflight` 全通（`impact_scan` 共 9482 文件、预测外变化 **0** 处；`patch_census` `S=100 F=42 T=5 R=214 W=163 K=33 G=13`；`E15` `spec_audit` D1=0/D2=0；`E16` 3333/3333；`E23` 健全性缺陷 0/0；`E50` clang `80+4` pass + GCC 常驻档通过）；
  - `spec_corpus --cross-check`：3355 条 × 5 遍 + CLI 壳抽检 16 条差异 **0**（220.5s）；
  - 本批次新种子 fuzz（种子 `1008089000`，登记于 `docs/orchestrator/batches/B-20261211-s3-spin-1/fuzz_seeds.json`）：变异体 2036，接受 294（干净 216），健全性缺陷 **0（内存）/ 0（类型）**，审计缺陷 **0**；
  - 导出副本回撤变异（M1 值位缺 `else`、M2 `&&` 短路、M3 裁剪晚于 `scanEdges`、M4 9 类局部绑定遮蔽）：**4 / 4 全部击杀并恢复转绿**。
- **未做 / 交接**：`S3-Spin-2`（`T is <Pred>`）、`S3-Spin-3`（`const fn`/`const {}`）、`S3-Spin-4`（`@spin fn<T>`/`@spin for`/`$`/`.spun/`）、`spin.feature` 维持 `E0109` 交后续切片；`G-65` 交用户裁定。

## 第 0 步核对补充（claude-acceptance，2026-12-12）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【值位置判定细则】inValuePos 只由“块尾 tail”继承外层；任何块（含 IfExpr/MatchArm/CatchExpr/值位 SpinExpr 块）中的非块尾 ExprStmt 一律按语句位处理，可以省略 else。须补正例：值位 if 块内非块尾写 `@spin if c { x = 1 }`（不带 else），应当放行，防止误报 E0345。
- 【穷举遍历 + 零残留断言】spin_prune 必须用通用子节点枚举（对齐 core/ast.ts 的 NON_CHILD_KEYS 口径）遍历全部携带表达式的位置，不能手工列举：契约 requires/ensures/invariant、const/static 初值、impl 与 trait 默认方法、test 块、闭包、[N]T 长度表达式等。裁剪完成、进入 resolveModule 之前加一道断言：残留的 SpinIfDecl / SpinExpr(form=="if") 必须为 0，残留即带位置报内部错误，不得静默流到 synth（D241 的根因就是 synth 对未知节点返回 null）。为契约位、const 初值位、trait 默认方法位各补 1 条回归。
- 【指针位宽真正单源】frontendRun / frontendRunAll（check_file.ts:571）/ prepareCheckedCoreProgram 现有的 targetPtrBytes 参数（c99_diff.ts:1987/2001/2100/2129 以 {targetPtrBytes:4} 调用）必须直接作为 TargetConfig.targetPtrBytes 的输入，不得再新增一个各自取默认值的 targetOverrides.targetPtrBytes。CLI 的 C99 路径（jenny_cli.ts:1104 的 c99Cli.targetPtrBytes）与 spin 求值读取同一个解析结果。c99_diff 里的 jrt 侧 parseSource（L1444/L2076）在 32 位差分时必须拿到与 C99 侧相同的 TargetConfig，否则 `spin.target_pointer_width == 32` 分支在两个后端会选得不一样。
- 【gc_policy 优先级只留一份】不要在 target_config.ts 里重抄一遍 `opts.gcPolicy ?? rootBuild.gcPolicy ?? "cyclic"`：把优先级判定（含 isManifestLess 时不读 rootBuild 的条件）收进 sema/target_config.ts 的唯一函数，让 verify/gc/gc_policy.ts:resolveEffectiveGcPolicy 改为调用它（verify→sema 依赖方向合法，不违反 E43）。
- 【CLI 撞名】jenny run 已有裸 `--profile`，含义是 jrt 操作计数（jenny_cli.ts:87/663/684）。新增的构建档覆盖参数不得复用 --profile 这个名字（建议 --build-profile=<debug|release|test>，或另取不冲突的名字），原有 run --profile 的行为和测试保持不变。同时在设计卡写明 --release、jenny test 默认 "test"、显式覆盖参数三者的优先级，帮助文案与 R19 保持一致。
- 【三元组 / 宿主映射表】设计卡须给出 process.platform / process.arch / 三元组各段映射到 R19 封闭值集的显式表。封闭集之外的取值（如 i686、armv7、ia32、freebsd）不得静默映射成集合内某个值；不含 @spin 的现有 `--target=<triple>` 构建，退出码不得因此改变；只在求值到该属性时失败关闭。同时在 docs/ledger/spec_gap_ledger.md 登记“封闭值集未覆盖 32 位 x86/ARM 等目标”的缺口，交用户裁定。
- 【宿主无关】所有涉及 spin.* 的 regress / E50 / spec_corpus 用例都必须显式写死 target 覆盖参数（os/arch/bits/profile/gc_policy），保证 Windows 回归（50/50）和 aarch64 宿主下结果一致；只有专门验证“宿主默认推导”的用例才允许不写死。
- 【R14 照抄拍板文法】R14 附录 A 按 P-30 §3.8.1 已拍板的产生式誊写：@spin for 的循环变量是 MetaIdent（"$" , Ident），不是普通 Ident；const fn 用独立的 ConstFnDecl（`-> TypeExpr` 必填），不要把 "const" 塞进通用 FnHeader（否则会顺带扩到 trait 方法、可省返回等拍板之外的形态），两者都标为 deferred。解析器可以在识别到 `@spin for` 前缀时直接报 E0109 并跳过整块恢复；含 `$` 时按交接单 §2.4 保持词法 E0105。
- 【规范允许但本切片未实现的条件原子报 E0109】P-30 §3.2.1 把 sizeof / alignof / typeid<Concrete>()、const fn 调用、模块级 const（含从其他模块导入的常量）都列为合法的第一类原子。本切片没有实现的这几类在条件里命中时，必须报 E0109_DEFERRED_FEATURE_NOT_IN_MVP（同样要遵守短路规则），不得报 E0344（那等于宣告它们在规范上不合法）。E0344 只用于：引用运行期局部变量、与封闭值集外的字面量比较、未知的 spin.<名>、常量求值溢出或除零。纯粹未声明的名字建议沿用 E0347_UNDECLARED_NAME，与 resolver 口径一致；若坚持用 E0344，须在 R19 写明理由。
- 【R15 E0344 一行同步】按 P-30 §3.8.2“扩充现行 E0344”，把 R15 E0344 一行的说明与定义处补上 R19 的 @spin if 条件情形，然后跑 diag-sync。这不算预占新码，和交接单 §2.3“不预占 SPIN_* 新码”不冲突。
- 【局部绑定防穿透要穷举】spin_prune 收集局部名时须覆盖全部绑定形态：形参（含 self）、val/var、解构、match 臂、if is、guard、for、catch 绑定、闭包形参。每种形态各补 1 条“局部名遮蔽同名模块 const → 报错”的回归，并纳入撤回变异。
- 【MatchExpr 包装】把语句位和多语句值位包装成 `match true { _ => 块 }` 只是实现手法，不写进 R19 语义（参照附录 F.1 #3 对 @spin for 的同类处理）。合成节点必须保留原始 span，并核实不会触发任何 match 相关的警告或 lint；p02（发散块尾的 E0336）和 p15（E0201）作为必过用例。
- 【impact-predict 对账】设计卡里“变化全部集中在 4 个目录”的说法不准：漏了 docs/tests/2026-12-11_metaprog_rereview_probes/r02_spin_error_stmt_today.jn、docs/tests/2026-12-11_p06_p23b_rereview_probes/t9_spin_iter.jn、benchmarks/stage3_spin/B19_spin_fsm_order/spin_fsm_order.{jn,jni}、p07b/p07d/p13/p17/p19，以及 library/archive/v2.0_std/{pkg.jni,spin/*.jni,str/fmt.jni}。这些文件现在都是解析失败，解析器恢复路径一变诊断就可能移位。实施完成后以实测 impact_scan 为准逐项对账，未预测到的变化逐条说明。
- 【撤回变异至少 3 刀】(a) 去掉值位置的 else 检查 → 缺 else 用例变红；(b) 关掉短路求值 → `false && T is TrivialCopy` 误报 E0109；(c) 把裁剪挪到 scanEdges 之后 → 死分支里的 `import nonexistent_win_mod` 报错。每刀的变红用例名和恢复后转绿都要写进日志。
- 【答复请验收线确认项】#1 .jni 写 @spin if 用 E0105_JNI_PARSE_ERROR：同意，依据是 R15 L216 的变体加 P-30 §4 P13“蓝图语法检查拒绝”，不新增码；#2 值位置缺 else 用 E0345：同意，与现行值位置 if 缺 else 同码（unprovable.ts:329、check.ts:2342）；#3 @spin for 走 E0109、`$` 保持词法 E0105：同意，R14 誊写按上面“R14 照抄拍板文法”一条执行；#4 MatchExpr 包装：同意，附带上面“MatchExpr 包装”一条的约束；#5 细粒度目标参数：同意，附带上面“CLI 撞名”和“三元组 / 宿主映射表”两条；#6 预解析期 const 折叠边界：同意边界划法，但规范允许而本切片未实现的原子改报 E0109（见上面对应一条）；#7 E0514 保持不变：同意，已记入告知项。

## 验收结论

- **结论：** 退回返工
- **验收方**：`claude-acceptance`，2026-12-12；待验提交 `7df34881`；报告 [`2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance.md`](../tests/2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance.md)；留出探针 [`docs/tests/2026-12-12_s3_spin_1_acc_probes/`](../tests/2026-12-12_s3_spin_1_acc_probes/)。
- **合格部分**：主控事实块无红线（regress 50/50、impact_scan 预测外 0、两个新种子 fuzz 健全性缺陷 0/0）；五维留出探针（本地 / 成员导入 / 模块限定 / 同名异源 / 配对 `.jni`/`.jn`）在 jrt 与 C99、64/32 位、debug/release、linux/windows 下全部一致；验收线独立撤回变异 5/5 击杀；D241 原探针零 ICE；修法均为根本解决，临时补丁 0。
- **退回原因（均为本单引入，局部修复）**：
  1. `spin.target_os` 封闭值集把规范的 `"freestanding"` 写成了 `"none"`（`sema/target_config.ts:10/16-22/257-258`、`jenny_cli.ts --target-os`）：`spin.target_os == "freestanding"` 被 `E0344` 误拒，集合外的 `"none"` 反而被放行，与 `R19 §3`、`P-30 §3.2.1`、本交接单 §2.2 不符；
  2. 局部绑定收集漏了 `while … is P(v)` 的绑定和带语句属性的 `val`/`var`（`AnnotatedStmt`），这两种情形报 `E0347` 而不是 `R19 §2.3` 规定的 `E0344`（有 `E0316` 兜底，无健全性影响）。
- **返工清单**：见报告 §6（改回 `"freestanding"` 并补正反例与封闭值集逐值扫描；补齐两种绑定形态及回归、纳入 M4 变异；更新日志并重跑 `regress --full`）。
- 台账 `D166` / `D241`、`P-30` 提案状态与 `docs/plan/todo.md` 本轮不追加验收状态。

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-12 返工第 1 轮，核心修复提交 `63bc9f9a4`）
- **返工交付内容（均为根本解决，临时补丁 0 项）**：
  1. **修正 `spin.target_os` 封闭值 `"freestanding"`**：将 `compiler/src/sema/target_config.ts` 的 `TargetOs`、`SPIN_TARGET_OS_SET` 与 `parseTargetTriple`（`none`/`elf`/`eabi`/`eabihf`/`wasm32-unknown`）以及 `compiler/src/jenny_cli.ts` 的 `--target-os` 校验与帮助文案统一改回规范值 `"freestanding"`（`R19 §3`、`P-30 §3.2.1`）。
  2. **补齐局部绑定收集**：在 `compiler/src/sema/spin_prune.ts` 为 `WhileStmt` 补充 `collectCondIsBindings` 并并入循环体局部集合；新增 `collectStmtBindings` 在 `pruneBlock` 中解包任意层 `AnnotatedStmt` 包裹的 `ValStmt`/`VarStmt`/`GuardStmt`；同步补齐 `BinaryExpr("&&")` 与 `MatchArm.guard` 的 `is` 绑定透传。
  3. **回归用例与变异补强**：新增 4 条单分支 `spec_corpus` 语料（`E0344-N13` `"none"` 反例、`E0344-N14` `while-is` 绑定、`E0344-N15` `@safe val` 绑定、`E0344-P5` 全部 5 项字符串属性 17 个封闭值合法比较扫描；先红 `0/4` → 修复后 `4/4` 绿）与 4 项 `compiler/tests/sema/spin_if_tests.ts` 专项回归（总计 **25 / 25** 通过），覆盖 `--target-os=freestanding`、`--target=riscv64-unknown-none-elf`、`spin.target_os == "none"`、17 个封闭值逐值扫描与两类绑定精确报 `E0344`（无 `E0347`）；留出探针 `a01`–`a05` 全部核验通过。
- **实测数字（提交 `63bc9f9a4`，详见[任务日志](../log/tasks/T-20261211-s3-spin-1-platform-if-d166-d241.md)）**：
  - `node tools/orchestrator.ts verify`：**通过（耗时 1065.1s，已入账）**，`preflight` 全通（`impact_scan` 0 预测外变化；`patch_census` 合计 `S=100 F=42 T=5 R=214 W=163 K=33 G=13`；`formal/` SKIP），`regress 50/50`，`regress --catalog` 一致；
  - `cd compiler && node tools/regress.ts --full`：**50 / 50 通过 + `E16x` 语料交叉校验通过**（耗时 1054.1s；`E9` 含 25/25 `spin_if_tests`、`E16` 3337/3337、`E16x` 3359 条 × 5 遍 + CLI 壳抽检 16 条差异 **0**、`E19` tsc 0 错、`E23`/`E24` 健全性缺陷 **0/0**、`E50` clang `80+4` + GCC 常驻档通过）；
  - 导出副本回撤变异（M4a `WhileStmt` `collectCondIsBindings`、M4b `AnnotatedStmt` 解包、M4c 全量 11 类局部绑定遮蔽、M5 `freestanding → none`）：**4 / 4 全部击杀并恢复转绿**。
- **台账与提案**：`D166`/`D241` 与 `P-30` 维持“自检通过，待独立验收”，未触碰 `docs/plan/todo.md` 及任何禁改区。

## 复核结论

- **结论：** 已验收
- **复核方**：`claude-acceptance`，2026-12-12；待验提交 `1a503774`（返工代码 `63bc9f9a4`）；报告 [`2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance_rework.md`](../tests/2026-12-12_s3_spin_1_platform_if_d166_d241_acceptance_rework.md)。
- **返工项核对**：
  1. `spin.target_os` 封闭值已改回规范的 `"freestanding"`：`"freestanding"` 正常选中分支（含 `--target=riscv64-unknown-none-elf` 推导，jrt 与 C99 一致），`"none"` 报 `E0344`，`--target-os=none` 被 CLI 拒绝；
  2. `while … is` 绑定与 `@safe` 等语句属性包裹的 `val`/`var` 引用现报 `E0344`（原 `E0347`）；
  3. 验收线撤回变异 R1–R3 全部变红、恢复转绿；五维留出探针在两后端、64/32 位、debug/release、linux/windows 下全部一致；主控事实块无红线（regress 50/50、impact_scan 预测外 0、两个新种子 fuzz 健全性缺陷 0/0）。
- **修法性质**：全部为根本解决，临时补丁 0，`patch_census` 不增长。
- **收尾**：`D166`、`D241` 已追加“已验收（根本）”并改总览表状态；`P-30` 卷首状态行与提案总表追加“本单部分已验收”（本单只落地切片 1）；`docs/plan/todo.md` 无本单对应待办行，未改。
- **提醒**：返工顺带补的“`&&` 右侧 / match guard 的 `is` 绑定传递”实现正确（留出探针 `rework/nw.jn` 实测），但仓内没有回归锁住（撤回变异 R4 无用例变红），只影响诊断码，建议后续切片补两条语料。
