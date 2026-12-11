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
   - `docs/tests/2026-11-17_p30_spin_probes/`（重点对应 `p01`、`p02`、`p02b`、`p07`、`p07b`、`p07c`、`p07d`、`p13`、`p14a`、`p15`）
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

*（待实施方与独立验收方按流程填写。）*
