# 阶段 1（S1.1–S1.4）规范缺口集中论证与回填计划（S1.4b 门禁切片）

> **状态**：**已全部落地（2026-10-31，`S1.4b-1`～`S1.4b-4` 四个子切片全部完成并验证通过，实施日志见 [`../log/2026-10-31_s1_4b_implementation_log.md`](../../log/2026-10-31_s1_4b_implementation_log.md)）**
> **关联台账**：[`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)（`G-01`–`G-28`）
> **专项设计提案**：[`../design/specs/proposal/package_and_module_system_proposal.md`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md)（**P-13**，对应议题 `T-2` & `T-3`）
> **前置输入**：
> - [`next_full_implementation_plan.md`](../next_full_implementation_plan.md) §7、§8.1–§8.6；
> - 阶段 1 验收报告：[`2026-10-30_s1_1_acceptance.md`](../../tests/2026-10-30_s1_1_acceptance.md)、[`2026-10-30_s1_2_acceptance.md`](../../tests/2026-10-30_s1_2_acceptance.md)、[`2026-10-30_s1_3_static_acceptance.md`](../../tests/2026-10-30_s1_3_static_acceptance.md)、[`2026-10-30_s1_3_jrt_acceptance.md`](../../tests/2026-10-30_s1_3_jrt_acceptance.md)、[`2026-10-30_s1_4_acceptance.md`](../../tests/2026-10-30_s1_4_acceptance.md)。

---

## 1. 背景与目标

在 `next/` 规范全量实现计划（M2b–M6）的阶段 1（`S1.1`–`S1.4`）推进过程中，通过“静态检查器实现 + `jrt` 伴随式运行期验证 + 独立验收对抗探针”，累计暴露并登记了 **26 项规范缺口（`G-01`–`G-26`）** 及若干跨切片边角问题：

1. **已裁定并回填（15 项）**：`G-01`、`G-02`、`G-06`–`G-12`、`G-15`、`G-17`–`G-19`、`G-21`（基础定义）；
2. **已裁定、待在对应切片落地（4 项）**：`G-03`（`block_on` 签名 → `S3.3`）、`G-04`（`E0706` 退役 → `S3.4`）、`G-05`（示例块拆分 → 各卷升格切片）、`G-22`（`E0905` 退役移交 code review → 并入本切片同批清理）；
3. **处于“暂行（实现自拟）”或“待裁定”状态、需深入论证并回填规范的议题（7 项台账 + 4 项验收衍生缺口）**：集中分布于 **五大核心议题（`T-1`～`T-5`）**。

遵循 [`AGENTS.md`](../../../AGENTS.md) §3.2 第 1 条（“隐式可以，规则必须写全”）与 §3.3（“提案 → 拍板 → 同批落地 → 验收”），本计划将上述未决与暂行议题系统整理为五项专题论证单，明确反例推导链、A/B/C 三角取舍、候选方案与受影响规范触点，作为 **`S1.4b` 门禁切片** 的执行依据。

---

## 2. 五大核心论证议题总览

| 议题编号 | 关联台账 / 验收项 | 规范层级 | 核心问题简述 | 触及规范卷 | 阻塞范围 |
| :---: | :--- | :---: | :--- | :--- | :--- |
| **`T-1`** | `G-23`<br>（S1.4 验收 B1 / B1′） | **L0 安全公理** | `BoundsProver`（`core/04 §5.3`）只写了区间事实的建立与沿赋值传播，未写**事实何时失效（Kill）**及**循环单调步进不回绕引理** | [`core/04 §5.3`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) | `S1.5` 阶段 1 复验 |
| **`T-2`** | `G-14`、`G-20`、`G-26`<br>（S1.4 验收 B2 / R3） | **L0 / L1 边界** | 跨包效果并入 vs 依赖边核对、依赖库单独 `jenny check` 时的根包授予死锁（`E0204` vs `E0514`）、标准库模块能力标签来源 | [`surface/02 §4`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)、[`core/04 §5.2`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)、[`surface/03`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md)、[`next/08`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) | `S1.5`（含 `next/01` `E0506` 跨包上限） |
| **`T-3`** | `G-21`、`G-25`、`G-27`、`G-28`、`S1.4 M6` | **L1 模块与包体系** | **包与模块规范（`surface/02`）系统性补全（6 大子项 `3A`–`3F`）**：<br>• `3A`（`G-27`）：三平面架构与编译产物派生元数据（`FlowImpl`、`EffectSummary`、`W0202`）及跨模块打通<br>• `3B`（`G-21`/`G-25`/`M6`）：包根（`Tapestry.toml`/`pkg.jni`）vs 子模块门面（`mod.jni`）、向上查找与无清单退化<br>• `3C`（`G-28`①）：`module a.b` 逻辑路径与物理目录映射、`.jni`/`.jn` 配对一致性<br>• `3D`（`G-28`②）：`Tapestry.toml` 完整 Schema 与传递依赖（`A→B→C`）能力授权<br>• `3E`（`G-28`③④）：高阶回调跨包能力归属、`pub import` 重导出类型时 `impl` 方法伴随可见性<br>• `3F`（`G-28`⑤）：包发布/入库产物结构与四步发布验真闭环 | [`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)、[`core/03 §3.6`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) | `S1.5` 阶段 1 复验 |
| **`T-4`** | `G-24`、`S1.3 B3 / M5` | **L0 借用与擦除** | 已知具体类型上调用未知方法（如 `Vec.clear`）静默放行致漏报 `E0202`（需建最小标准库并报 `E0339`）；`dyn` / `mut dyn` 七类擦除位与独占借用双向拦截规则回填 | [`surface/01 §7`](../../design/specs/surface/01_syntax_and_control_flow.md)、[`surface/03`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md)、[`core/03 §3.1`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)、[`next/01 §2.1 / §4.3`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) | `S1.5`（`next/01` 升格） |
| **`T-5`** | `G-13`（`S1-8`）、`G-16`（`S1-10`）、二元字面量定型 | **L1 类型与文法** | `new arena(a) str { raw }` 与 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE` 冲突；`Self.Item` / `T.Item` 投影归一规则回填 `next/01 §1.1` 正文；同质二元运算与移位运算期望类型向下传播 | [`core/01 §1.1–§1.2`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)、[`next/01 §1.1`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)、[`next/04 §0.1 / §6.5`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md) | `S1.5`（`next/01` 升格）与 `S2.3`（Arena） |

---

## 3. 逐项深度论证与候选方案

### 3.1 议题 `T-1`（`G-23`，L0 安全公理）：`BoundsProver` 事实失效封闭规则与循环单调步进引理

#### 1. 问题暴露与反例推导链

[`core/04 §5.3`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) 规定：`uncheck(seq1, seq2) { ... }` 免检围栏要求编译期静态证明围栏内每一次 `seq[idx]` 满足 $0 \le \text{idx} < \text{seq.len}()$，证明失败报 `E0711_UNPROVEN_BOUNDS_CONTAINMENT` 且**绝不回退为运行期边界检查**。然而，现行条文仅定义了两类事实生成公理（`guard` / 分支前缀支配、紧邻 `for i in 0..seq.len()` 循环范围）与“沿不可变绑定或局部赋值传播”，**完全未规定已建立的上下界事实在何种操作下失效（Kill）**。

在 `S1.4` 首轮与第二轮独立验收中，验收线构造了 `b1`–`b6` 共 6 条反例，在未补齐完整失效规则时全部被静态检查器放行，并在 `jrt` 中真实触发 `UNCHECKED_OOB` 越界访问：

- **`b1`（围栏前重赋值）**：`guard i >= 0 && i < xs.len() else { return }; i = 99; uncheck(xs) { xs[i] }` —— `i` 被覆写后旧上下界未失效；
- **`b2`（分支单侧修改合流）**：`if cond { i = 99 } uncheck(xs) { xs[i] }` —— 分支合流点未杀死分支内被修改变量的旧事实；
- **`b3`（循环条件携带变量导致下界跨迭代复活）**：
  ```jenny
  var i: i64 = 0
  guard i >= 0 else { return }
  while i < xs.len() {
      uncheck(xs) { val _ = xs[i] }
      i = i - 1   // 下一轮 i = -1，仍满足 i < xs.len()，但下界 i >= 0 已破环！
  }
  ```
  第二轮验收暴露：当 `while` 条件 `i < xs.len()` 为 `i` 建立新的上界边时，若按复制策略将进入循环前的 `lo(i) = 0` 一并拷入子作用域且未受回边墓碑约束，会导致 `i = i - 1` 破坏的下界在下一轮迭代复活；
- **`b4`（围栏前序列结构变短）**：`guard i >= 0 && i < xs.len() else { return }; xs.clear(); uncheck(xs) { xs[i] }` —— 序列长度改变后，以 `xs.len()` 为右端的上界边未失效；
- **`b5`（循环回边递增突破上界）**：`guard i >= 0 && i < xs.len() else { return }; while cond { uncheck(xs) { xs[i] }; i = i + 1 }` —— 循环条件未重新约束 `i < xs.len()`，回边 `i = i + 1` 突破上界；
- **`b6`（整绑定覆写更换底层序列）**：`guard i >= 0 && i < xs.len() else { return }; xs = empty_vec; uncheck(xs) { xs[i] }` —— `xs` 被整体重绑定为更短的新容器；
- **`b7`（独立评审 B2：先于 `guard` 构造 `mut` 捕获闭包，在 `guard` 之后调用）**：
  ```jenny
  var i: i64 = 0
  val f = fn[mut i]() -> void { i = 99 }
  guard i >= 0 && i < xs.len() else { return }
  f()   // 调用 f 修改了 i，若仅在闭包构造点 Kill 而不在调用点 Kill，旧事实仍错误存活！
  uncheck(xs) { val _ = xs[i] }
  ```
- **`b8`（独立评审 B2：后于 `guard` 构造 `mut` 捕获闭包并调用）**：`guard i >= 0 && i < xs.len() else { return }; val f = fn[mut i]() -> void { i = 99 }; f(); uncheck(xs) { val _ = xs[i] }`。

#### 2. 拟回填 `core/04 §5.3` 的 L0 封闭规则（5 类失效规则 + 围栏内冻结 + 循环单调引理）

为使 `core/04 §5.3` 成为推理规则自洽封闭的 L0 条文，拟补入以下三部分形式化规则：

1. **规则 A（`uncheck(seq_1, ..., seq_k)` 围栏内序列结构与绑定冻结）**：
   - 在 `uncheck(seq_1, ..., seq_k) { B }` 词法块 `B` 内，所有列出的序列绑定 `seq_m` 处于**结构冻结态**（同 `for` 遍历容器冻结）：禁止对 `seq_m` 执行任何可变借用（`mut` 方法调用如 `push` / `pop` / `clear` / `remove` / `insert`）、`own` 移交、`drop` 或整绑定重赋值 `seq_m = ...`，违者报 `E0202_VIEW_INVALIDATION`。
2. **规则 B（区间事实的五类封闭失效 Kill 规则 `K1`–`K5`）**：
   - **K1（下标或边界变量直接改写）**：对变量 `x` 的任何赋值（`x = e`、`x += e` 等）、对其取 `mut` 借用或 `own` 移交，立即使所有以 `x` 为主语的下界事实（`x >= c`）与上界事实（`x < y.len()`）失效，同时使所有以 `x` 为参照端的其他变量事实失效（除非本次赋值本身符合规则 C 的单调递增或常量传播产生新事实）；
   - **K2（序列容器结构修改与整绑定覆写）**：在 `uncheck` 围栏外，若对序列变量 `seq` 执行整绑定重赋值（`seq = e`）、`own` 移交，或调用任何 `mut self` 方法，立即使所有以 `seq.len()` 为上界参照端的事实（`_* < seq.len()`）失效；
   - **K3（条件分支合流 $\varphi$-Kill）**：`if` / `match` 分支内建立的局部区间事实不出该分支块；若某分支内存在对 `x` 或 `seq` 的 K1/K2 写入（或触发 K5 的调用），则在该控制流合流点之后，`x` 或 `seq.len()` 在进入分支前建立的旧事实一律失效（除非全部分支均重新建立同一事实）；
   - **K4（循环体回边先验失效）**：进入 `while` / `for` 循环体前，必须先对循环体（含嵌套块）做一次语法写入扫描（Write Set Scan）。凡在循环体内任一路径出现 K2 写入的序列 `seq`，其循环前上界事实在循环入口即失效；凡在循环体内出现 K1 写入（或 K5 闭包可变捕获写入）的变量 `x`，除满足规则 C 的单调步进方向外，其循环前上下界事实在循环入口即失效（且循环条件为 `x` 新建单侧边界时，严禁复活已被回边墓碑杀死的另一侧边界）；
   - **K5（跨闭包边界隔离 + 闭包构造点与调用点双失效，修复评审 B2）**：
     1. **不跨界继承**：局部区间事实不跨闭包体或局部函数边界向内继承；
     2. **闭包构造点失效与 `mayWriteCaptures` 登记**：当构造含 `mut v` 或 `own v` 捕获的闭包时，立即按 K1/K2 使 `v` 的当前区间事实失效，并将所有 `mut` 捕获变量记入该闭包绑定的 `mayWriteCaptures(c)` 集合（若闭包赋值给另一变量则传递该集合）；
     3. **可调用值调用点失效**：当直接调用已知闭包 `c(...)` 时，立即使 `mayWriteCaptures(c)` 中全部变量的区间事实与序列长度事实失效；当调用未知来源的可调用值（如函数类型形参、结构体字段中的函数或未追踪来源的间接调用）时，**保守使当前函数内所有曾被任何闭包以 `mut` 捕获过的变量与序列的事实全部失效**。
3. **规则 C（循环单调步进方向性保留与 `i64` 不回绕引理）**：
   - 若循环体内对整数索引变量 `i: i64` 的**全部**写入均形如 `i = i + C` 或 `i += C`（其中 `C` 为编译期已知正整数常量 $C > 0$，且无任何对 `i` 的 `mut` 借用或其他赋值），则回边仅使 `i` 的**上界事实**（`i < seq.len()`）失效，而循环前已建立的**下界事实**（`i >= 0`）在各轮迭代中持续保持有效（从而支持经典的 `var i: i64 = 0; while i < xs.len() { uncheck(xs) { xs[i] }; i += 1 }`）；
   - **L0 健全性引理（防算术溢出回绕）**：为何 $i \ge 0$ 在经过任意次 $i \leftarrow i + C \ (C > 0)$ 后不会因 `i64` 有符号溢出回绕为负数而突破下界？依据 [`core/01 §1.3`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)，Jenny 的整数 `+` / `+=` 在开发与发布构建下均为**确定性溢出故障（`INTEGER_OVERFLOW`）**（回绕运算必须显式调用 `wrapping_add`，而 `wrapping_add` 属于普通方法调用，按 K1 全杀上下界）。因此一旦 $i + C > \text{i64::MAX}$，求值在赋值语句处即刻触发故障终止，绝无可能携带负数回绕值进入下一轮迭代的 `uncheck` 访问。对称地，若全部写入均为 `i = i - C` / `i -= C`（$C > 0$），则只保留上界事实、杀死下界事实。

#### 3. A/B/C 三角取舍与建议
- **取舍**：完全保持 **B（L0 静态 100% 健全）**，同时通过规则 C 保留经典 `while i < xs.len() { ...; i += 1 }` 的 **A（低标注心智负担）**，无需引入 SMT 求解器。
- **建议**：**采纳上述规则 A + B + C**，完整回填至 [`core/04 §5.3`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)，并将 **`b1`–`b8`** 登记入回测清单 §3。

---

### 3.2 议题 `T-2`（`G-14` + `G-20` + `G-26`，模块与包能力模型）：跨包效果传播、依赖库单独检查与标准库原语效果源

#### 1. 问题暴露：三处规则交织引发的结构性矛盾

在 [`surface/02 §4`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) 与 [`core/04 §5.2`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) 的现行实现中，存在三处紧密耦合的缺口：

1. **`G-26`（库包单独检查 vs 被依赖检查的角色死锁）**：
   - 按计划 §7 F7 裁定，“只有根包可以在 `Tapestry.toml` 中写 `[package] allow_effects = [...]`，非根包（位于 `lib/` 等被依赖位置）若写 `[package]` 表则报 `E0514_PKG_TABLE_IN_NON_ROOT_MANIFEST`”；同时，无 `[package] allow_effects` 时缺省授予为空集 `{}`。
   - **矛盾现象**：假设有一个合法的日志库包 `lib/logger`，其内部调用了 `std.io`（产生 `IO` 能力标签）。
     - 若 `lib/logger/Tapestry.toml` **不写** `[package] allow_effects = ["IO"]`：当开发者或 CI 单独检查该库（`jenny check lib/logger/mod.jni`）时，`lib/logger` 成为本次调用的入口包，因其缺省授予为 `{}`，立刻报 `E0204` 失败！
     - 若 `lib/logger/Tapestry.toml` **写了** `[package] allow_effects = ["IO"]`：当主程序 `app` 依赖 `lib/logger` 并运行 `jenny check app/main.jn` 时，`lib/logger` 作为非根包被装载，立刻因含有 `[package]` 表报 `E0514` 失败！
   - 此外，[`next/01 §1.4`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 的 `E0506_IMPL_EFFECT_EXCEEDS_TRAIT` 定义为“跨包 `impl` 的推导能力标签不得超出 **trait 声明所在包** 的 `allow_effects` 上限”——如果非根库包根本不允许写 `[package] allow_effects`，那么定义在库包中的 trait 其声明包 `allow_effects` 从何而来？
2. **`G-14`（跨包效果是“传递并入调用方”还是“在依赖引入边封装截断”）**：
   - 当根包 `app` 在 `[dependencies]` 中写明 `logger = { path = "./lib/logger", allow_effects = ["IO"] }`，且 `app` 调用 `logger.info()` 时，`logger.info` 的 `IO` 标签是否并入 `app` 自身的函数推导集？
   - 若**并入**（当前暂行实现）：`app` 不仅要在 `[dependencies] logger` 写 `allow_effects = ["IO"]`，还必须在 `[package] allow_effects` 中再写一遍 `"IO"`；否则报 `E0204`。
   - 若**不并入**：`app` 的 `[package] allow_effects` 仅代表“`app` 自身源码直接或通过未封装泛型回调触发的能力”，还是代表“整个进程的总能力清单”？
3. **`G-20` 与原生 C 库 / 系统 API 权限来源（FFI 权限黑盒与声明审计问题）**：
   - **现状缺口**：当前编译器在 `effect_inferencer.ts` 中通过硬编码模块名前缀（`std.net` → `Net`、`std.fs` → `FileSystem` 等）生成效果事实；而对 `import c` 外部调用仅产生 `Unsafe`，且一旦包内使用 `mask [Unsafe] { c.xxx() }` 封装，连 `Unsafe` 也被消解为空集 `∅`（如语料 `E0204-P2`）。
   - **核心问题（2026-10-30 用户指出）**：如果某个包通过 `import c` 链接了原生 C 库或系统 API，编译器既无法静态分析 C 二进制内部实际获取了哪些系统权限（如 `Net`、`FileSystem`、`Process`），若试图用编译器/链接器去静态扫描符号表，又会像 `E0905` 反硬编码审计一样规则极其复杂、充满平台差异漏洞与误判。
   - **设计原则（用户拍板方向）**：**编译器不做启发式 C 符号扫描；对原生库实际获取何种权限的审计职责交给 AI 与人工（在包进入公共库或 Code Review 时审计），由包在 `Tapestry.toml` 声明中显式列出所依赖的原生库/系统 API 及其经审计确认的实际权限标签**，编译器只负责按声明做确定性的图传播与门禁校验。

#### 2. 候选方案对比与原生库权限声明模型

针对 `G-14` + `G-26` + **原生库/系统 API 权限声明（含 `G-20`）**，提出以下整合方案：

- **方案 A（拍板采纳：每个包用 `[package] allow_effects` 声明本包能力上限 + `[ffi]` 强制显式登记 `<alias>` 与 `<header>` + 调用方 `[dependencies]` 双重门禁）**：
  1. **废止“非根包禁写 `[package]`”禁令（改义 `E0514`）**：任何包（无论是可执行根包还是 `lib/` 依赖库包）均可在其 `Tapestry.toml` 中编写 `[package] allow_effects = [...]`（缺省为 `[]`），语义统一为**“本包自身源码及传递调用所允许触及的能力上限（Self Capability Ceiling）”**。
     - 当单独运行 `jenny check lib/logger/mod.jni` 时，按 `lib/logger/Tapestry.toml` 的 `[package] allow_effects` 校验，完美支持库包独立检查；
     - 当检查 [`next/01`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 的 `E0506`（跨包 `impl` 不得超出 trait 声明包能力上限）时，直接读取 trait 所属包的 `[package] allow_effects`，概念完全自洽！
  2. **原生 C 库与系统 API 的平台无关权限声明（`[ffi]` 表 + 公共库入库 AI/人工审计，构建配置彻底剥离）**：
     - 凡使用 `import c "<header_name>" as <alias>` 链接原生 C 库或系统 API 的包，源码中仅声明头文件/接口名，而在其 `Tapestry.toml` 的 `[ffi]` 表中**仅声明平台无关的逻辑头文件与经审计确认的实际能力标签（`effects`）**（具体的平台库名映射与静态/动态链接方式属于平台相关的工程构建职责，从 `Tapestry.toml` 剥离并交由独立构建机制承载）：
       ```toml
       [package]
       name = "@acme/http_client"
       version = "0.1.0"
       allow_effects = ["Net"]

       [ffi]
       # 键对应源码中 import c "<header>" as <alias> 的别名，headers 必须精确包含源码中的 "<header>"
       # 包进入公共库 / Code Review 时，由 AI + 人工审计其绑定的 C 库与系统 API，核准实际权限
       zlib = { headers = ["zlib.h"], effects = [] }           # 纯计算库：无外部 OS 权限
       curl = { headers = ["curl/curl.h"], effects = ["Net"] } # 网络库：触及 Net 权限
       ```
     - *(注：反向导出 C ABI——即 `@export_c`、`staticlib`/`cdylib` 产物与 `.h` 自动生成——已同步补入阶段 4 提案 [`c_ffi_and_domain_boundary_completion_proposal.md`](../../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) §5.3 & §6。)*
     - **编译器推导与强制登记规则（简单、确定、零逃逸漏洞，修复评审 `B1` 与 `R2-B1`）**：
       - 在 Jenny 模块中使用 `import c "<header>" as <alias>` 并调用 `alias.fn(...)` 时：
         1. **强制显式核对 `<alias>` 与 `<header>`（激活 `E0505_UNDECLARED_FFI_IMPORT`，关闭 `B1` 与 `R2-B1` 全部绕过通道）**：
            - **有 `Tapestry.toml` 的包**：源码中每条 `import c "<header>" as <alias>`，必须同时满足：① `<alias>` 在 `Tapestry.toml` 的 `[ffi]` 表中已登记；② 字符串 `"<header>"` 精确出现在 `[ffi].<alias>.headers` 列表中（如纯数学库必须显式写 `libm = { headers = ["math.h"], effects = [] }`）。**凡 `<alias>` 未登记或 `"<header>"` 不在 `[ffi].<alias>.headers` 中的，直接报 `E0505_UNDECLARED_FFI_IMPORT`**（将 [`next/08`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 中已有的 `E0505` 由 `预留` 升为 `现行`）；若 `Tapestry.toml` 的 `[ffi]` 表存在重复别名、非法字段或未被本包任何源码 `import c` 使用的冗余 `<alias>` / `<header>`，报 **`E0514_INVALID_PACKAGE_MANIFEST`**；
            - **无 `Tapestry.toml` 的单文件/脚本模式**：源码中一旦出现 `import c "<header>" as <alias>`，因缺少 `Tapestry.toml` `[ffi]` 权限声明表，**直接报静态错误 `E0505_UNDECLARED_FFI_IMPORT`**（任何使用 `import c` 的代码或测试语料如 `E0204-P2` `libm.sqrt` 必须配备 `Tapestry.toml` 并显式登记 `[ffi]`）。
         2. **`Unsafe` 与语义能力标签双轨校验**：
            - `Unsafe` 代表“裸 C 调用点 / 裸指针内存安全义务”，必须由包作者在内部用 `mask [Unsafe] { ... }` 显式圈定消解（未圈定则报 `E0204_EFFECT_GRANT_VIOLATION` 缺 `Unsafe`）；
            - **同时**，编译器直接读取 `Tapestry.toml` `[ffi]` 表中为 `<alias>` 声明的 `effects` 集合（如 `curl` 的 `["Net"]`），将其作为**不可被 `mask [Unsafe]` 抹除的真实语义能力标签**注入当前函数的推导集，并沿调用链向上传播！
  3. **双重门禁（Self Ceiling + Dependency Grant）**：
     - 当包 `P` 依赖包 `D`（在 `P` 的 `Tapestry.toml` 中声明 `[dependencies] D = { ..., allow_effects = G_D }`）时：
       - **门禁 1（依赖边授予核对）**：`P` 调用 `D` 所触及的能力标签集合（含 `D` 经 `[ffi]` 桥接出的能力标签）必须满足 $\subseteq G_D$，否则在 `P` 的引入/调用处报 `E0204_EFFECT_GRANT_VIOLATION`；
       - **门禁 2（传递并入调用方）**：被调用方的能力标签**传递并入** `P` 的调用函数推导集，最终受 `P` 自身的 `[package] allow_effects` 约束，使根包 `[package] allow_effects` 始终成为全程序真实权限的总清单。
  4. **`E0505` 与 `E0514` 的清晰分工（修复评审 `M3` 与 `R2-B1`）**：
     - **`E0505_UNDECLARED_FFI_IMPORT`（由预留转为现行）**：专司源码 `import c "<header>" as <alias>` 缺失 `Tapestry.toml`、缺失 `[ffi].<alias>` 登记、或 `"<header>"` 未出现在 `[ffi].<alias>.headers` 中；
     - **`E0514_INVALID_PACKAGE_MANIFEST`（锁定方案 A1）**：专司 `Tapestry.toml` 清单结构/语法/字段非法、`[modules]` 指向的 `.jni` 文件不存在、或 `[ffi]` 表含重复别名/未使用的悬空条目。

- **方案 B（已否决：维持 `[package]` 仅限根包，通过“无 `[package]` 的库包单独检查时豁免根包核对”绕开 `G-26`）**：
  - 保留旧 `E0514`（非根包禁写 `[package]`）；规定当 `jenny check` 的入口包没有 `[package]` 表、只有 `[dependencies]` 表时，将其视为“纯库包”，只校验其对 `[dependencies]`（如 `std`）的引入点授予，不校验包级总上限。
  - **缺陷**：① 根包若漏写 `[package]` 会被误判为纯库包从而静默跳过根包检查（正是 S1.4 首轮验收 B2 指出过的漏洞！）；② 库包无法表达自身的 `allow_effects` 上限，导致 `next/01` `E0506` 中“trait 声明包的 `allow_effects` 上限”在库包未调用 `std` 时无法声明。

- **针对 `G-20`（标准库能力标签来源）的统一收口（修复评审 `M2` 与 `R2-M3`）**：
  - 标准库 `std` 与上述第三方原生封装包遵循同一逻辑，严格对齐 [`core/04 §5.2`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) 的 **5+1 能力标签模型（`IO`、`FileSystem`、`Net`、`Env`、`Process` + `Unsafe`）**：在 `core/04 §5.2` 与 [`surface/03`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md) 中明文给出**阶段 1 标准库模块固定能力标签映射表**：
    - 宿主能力模块：`std.io` → `{IO}`、`std.fs` → `{FileSystem}`、`std.net` → `{Net}`、`std.env` → `{Env}`、`std.process` → `{Process}`；
    - 纯计算模块：`std.math`（及预导入核心容器/字符串表面）的能力标签集为 `{}`；
    - *(注：后续阶段 2/3 引入的 `std.mem`、`std.sync`、`std.fiber` 能力标签集亦为 `{}`，其中 `std.sync` 锁获取产生的 `Lock` 属于随阶段 3 `next/02` 回归的推导诊断事实，不进入 `allow_effects` 能力授权集。)*

---

### 3.3 议题 `T-3`（`G-21` + `G-25` + `G-27` + `G-28` + `S1.4 M6`）：包与模块系统规范（`surface/02`）深度论证与补全

> **专项设计提案（含 5 个完整场景示例）**：[`../design/specs/proposal/package_and_module_system_proposal.md`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md)（**P-13**）

现行 [`surface/02_modules_and_blueprint.md`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) 从 v2.0 第 09、12 两卷浓缩而来时，§4（包管理与能力授予边界）被压缩到了仅约 20 行摘要，且保留了包与模块脱节的双轨机制（目录启发式扫描 `pkg.jni` / `mod.jni` vs 清单文件 `Tapestry.toml`），导致**编译产物元数据（如 `FlowImpl`）、包根与子模块边界、逻辑与物理路径映射、`Tapestry.toml` 完整 Schema、跨包重导出与发布验真**等六大核心机制缺失或未打通。本节将其拆解为 **`3A`～`3F` 六个子议题**逐一论证，并在提案 [`P-13`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) 中给出完整方案与 5 个端到端场景示例：

---

#### 子议题 `3A`（`G-27`）：三平面架构、编译产物派生元数据（`FlowImpl` / `EffectSummary`）与跨模块打通

1. **问题暴露（规范断层 + 编译器跨模块未打通）**：
   - 在 [`core/03 §3.6`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) 与 [`core/04 §5.1`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) 中规定：函数的精确视图流摘要 `FlowImpl(f)` 与效果推导集 `EffectSummary(f)` **不回写进 `.jni` 蓝图（保持 `.jni` 零机器生成物污染），而是随“模块编译产物”产出**；跨模块直接调用时优先使用被调方的 `FlowImpl`，相邻构建边集扩大时报 `W0202_FLOW_IMPL_WIDENED`；
   - **规范缺口**：作为模块与包规范主卷的 [`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) 全卷只讲了 `.jni` 与 `.jn` 两个源码平面，**完全未定义“第三平面：模块编译产物元数据（Module Artifact Metadata）”**，附录 A 也漏列了 `W0202`；
   - **实现断层**：M2（`C3.5`）在 `ownership_checker.ts` 与 `flow_summary.ts` 中只实现了**单文件内部**的 `FlowImpl` 推导与序列化；`S1.4` 引入多模块装载 `pkg = loadPackage(file)` 后，[`sema/check.ts`](../../../compiler/src/sema/check.ts) 第 52 行调用 `checkOwnership(desugarModule(file))` 时**未传入 `pkg` 中被导入模块的 `.jni` 签名（`FlowContract`）与 `.jn` 推导出的 `FlowImpl`**，导致跨模块调用函数时视图逃逸与借用冻结检查沦为盲区！
2. **拟回填 `surface/02` 的“模块三平面契约”与编译器打通方案**：
   - **明确三平面职责**：
     1. **创作与契约平面（`<mod>.jni`）**：含 `jenny_decl`（公开类型、函数签名、`requires`/`ensures`/`invariant`）与 `jenny_test`，供人类与 AI 读写，严禁写入推导产物；
     2. **私有实现平面（`<mod>.jn`）**：含函数体实现与模块私有辅助项；
     3. **编译产物元数据平面（Module Artifact Metadata，编译自动生成）**：随模块构建缓存与发布包产物附带，记录 **4 项编译器派生事实**：
        - `jni_abi_hash`：`jenny_decl` 规范化 AST 的 SHA-256 指纹；
        - `FlowSummary`（`core/03 §3.6`）：每函数的 `FlowImpl(f)` 精确边集（`In(p)/Place(p) -> ret/mut d`）、`K1-I0` 通过标记及签名缓存依赖键 `sigKey`；相邻构建对比边集扩大时报 `W0202_FLOW_IMPL_WIDENED`；
        - `EffectSummary`（`core/04 §5.1`）：每函数推导出的能力标签集、域局部事实集（`AllocGC`/`AllocHandle`/`AccessDomainLocal`）及运行期借用类型集；
        - `GenericCtorFacts`（`next/00 §1.7.1`）：泛型类型形参出现在引用构造器下时的禁止嵌套约束。
   - **跨模块调用时的 `FlowImpl` / `FlowContract` 选用与打通**：
     - 当模块 `A` 调用 `import b.{foo}`（或跨模块方法调用）时：
       - 若被调模块 `b` 的 `.jn` 实现或编译产物在当前装载闭包 `pkg` 中可用，直接使用 `b` 推导出的精确 **`FlowImpl(foo)`**；
       - 若被调模块 `b` 仅有 `.jni` 蓝图（如纯接口蓝图或外部未编译声明），回退使用由 `.jni` 签名决定的保守契约 **`FlowContract(foo)`**。

---

#### 子议题 `3B`（`G-21` + `G-25` + `S1.4 M6`）：统一由 `Tapestry.toml` 定义包根与模块索引、裁撤 `pkg.jni`、统一 `mod.jni` 约定

1. **问题暴露**：
   - **`G-21`**：`surface/02 §4` 笼统写“以 `Tapestry.toml`（或 `pkg.jni`/`mod.jni` 门面）为根”，实现 `isPkgRoot` 将包内子目录门面 `sub/mod.jni` 也当成独立外部包，导致包内子模块无法访问同包 `pkg` 成员（误报 `E0504`）或触发孤儿规则（误报 `E0513`）；
   - **`S1.4 M6`**：从子目录 `jenny check sub/x.jn` 进入时未向上查找父目录 `Tapestry.toml`，导致包身份随命令行入口路径漂移；
   - **`G-25`**：对无任何清单/门面的临时单文件（如 `/tmp/a.jn`）检查时，递归扫描了整个 `/tmp` 目录树。
2. **拟回填 `surface/02 §4` 的统一规则（详见 [`P-13`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) §2）**：
   - **规则 1（`Tapestry.toml` 是包的唯一物理根边界，裁撤 `pkg.jni`）**：
     - **`Tapestry.toml`** 是定义一个包的**唯一物理边界标志**；从 `dirname(entryFile)` 向上逐级查找最近的含 `Tapestry.toml` 的目录作为 `rootDir`；
     - 彻底**裁撤 `pkg.jni`**：无论是包的根模块还是包内子模块，其默认蓝图与实现文件名**统一约定为 `mod.jni` + `mod.jn`**；子目录中的 `mod.jni` 永远只是模块文件，绝不会触发“包分裂”；
     - 若上溯至工作区/文件系统根均无 `Tapestry.toml`，则进入**无清单单文件/脚本模式（Manifest-less Single-File / Script Mode）**：仅装载入口 `.jn`（及其同名配对 `.jni`），以及入口文件通过标准 `import <mod>` 语法显式引用的同目录配对 `<mod>.jni` + `<mod>.jn` 文件（不引入任何字符串相对路径新语法，不修改 `next/00` 文法，响应评审 §8.4 第 7 项），**严禁递归扫描无关目录树**。
   - **规则 2（`[modules]` 声明式模块索引 + 零样板默认约定）**：
     - 包包含哪些模块、每个模块对应哪个 `.jni`、模块对包外是否可见（`vis = "pub" | "pkg"`），统一由 `Tapestry.toml` 的 **`[modules]`** 表声明（若省略根模块条目且包根目录存在 `mod.jni`，自动隐式注册根模块 `vis = "pub"`；子模块省略 `vis` 时默认 `vis = "pkg"`，遵循最小暴露原则，修复 `R2-M4`）；
     - 编译器装载包时**只按 `Tapestry.toml` 的 `[modules]` 索引精确加载模块**，彻底废除盲目的全目录递归扫描。

---

#### 子议题 `3C`（`G-28` ① & 评审 `M3` / `R2-M4`）：模块级与符号级两级可见性、配对文件与签名一致性诊断码分工

1. **问题暴露（规范空白）**：
   - 现行 `surface/02` 未区分“模块本身对包外是否可见”与“模块内符号的可见性”，也未明确配对的 `mod.jni` 与 `mod.jn` 若声明了不同的 `module` 路径、或签名不一致时各自的诊断码分工（评审 `M3`）。
2. **拟回填规则（详见 [`P-13`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md) §2.2–§2.3）**：
   1. **两级可见性正交模型（遵循最小暴露原则，修复 `R2-M4`）**：
      - **第一级（模块级，在 `Tapestry.toml` `[modules]` 配置）**：
        - **根模块（包根目录 `mod.jni`）**：缺省为 **`vis = "pub"`**（外部包可 `import <pkg>`）；
        - **子模块（`[modules]` 中的 `<pkg>.<submod>` 条目）**：缺省为 **`vis = "pkg"`**（包内私有子模块，仅同包模块可导入；外部包直接 `import <pkg>.<submod>` 报 **`E0504_UNEXPORTED_MODULE`**；若需对包外公开子模块，须在 `[modules]` 中显式写 `vis = "pub"`）；
      - **第二级（符号级，在 `.jni` / `.jn` 声明）**：`pub`（若所在模块 `vis = "pub"` 或经公开模块 `pub import` 重导出，则对包外可见；若所在模块 `vis = "pkg"`，则随模块限制仅包内可见）、`pkg`（即使所在模块 `vis = "pub"`，该成员也仅同包可见，外部导入报 `E0504_UNEXPORTED_MODULE`）、无修饰私有（仅本模块 `.jn` 内可见）。
   2. **模块头与配对文件结构一致性（归属 `E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`）**：
      - 缺少配对的 `.jni` 或 `.jn` 文件、配对的 `.jni` 与 `.jn` 顶部声明的 `module <full_name>` 不一致、文件顶部 `module <full_name>` 与 `Tapestry.toml` `[modules]` 中的逻辑全名 `<pkg_name>[.<submod>]` 不一致、或同包内两个模块声明了相同的逻辑模块名，统一报 **`E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`**；
   3. **`.jni` 与 `.jn` 声明实现签名全等校验（归属 `E0104_MISSING_FUNCTION_IMPLEMENTATION`）**：
      - `.jni` 中声明的 `pub` / `pkg` 函数、方法、结构体与枚举，在 `.jn` 中缺失对应实现，或 `.jn` 实现与 `.jni` 蓝图在可见性、类型参数、形参模式（只读/`mut`/`own`）、形参类型、返回类型、字段/变体定义上不一致时，统一报 **`E0104_MISSING_FUNCTION_IMPLEMENTATION`**（在 `next/08` 中明确其触发条件涵盖“缺失实现或实现签名与 `.jni` 蓝图不一致”）。

---

#### 子议题 `3D`（`G-28` ② & 评审 `R2-B1` / `R2-M4` / `R2-M5`）：`Tapestry.toml` 清单完整 Schema、本地路径包 `pkg_id` 与传递依赖（`A → B → C`）能力授予

1. **问题暴露（规范空白）**：
   - `surface/02 §4` 仅给出了 6 行 TOML 片段，未定义 `Tapestry.toml` 的完整合法表与字段集合；
   - **传递依赖（Transitive Dependency）授权问题**：若根包 `A` 依赖库包 `B`，而 `B` 依赖底层库 `C`（`C` 触及了 `Net`）：
     - `B` 在 `B/Tapestry.toml` 中已声明 `[package] allow_effects = ["Net"]` 且 `[dependencies] C = { path = "...", allow_effects = ["Net"] }`；
     - 那么根包 `A` 在 `A/Tapestry.toml` 中，是否只需要对直接依赖写 `[dependencies] B = { path = "...", allow_effects = ["Net"] }` 并在 `[package] allow_effects = ["Net"]` 中包含 `"Net"`，而**无需**在 `A/Tapestry.toml` 的 `[dependencies]` 中把间接依赖 `C` 再列一遍？
2. **拍板规则**：
   - **1. `Tapestry.toml` 平台无关标准四表结构（构建配置彻底剥离，语法/字段/路径非法报 `E0514_INVALID_PACKAGE_MANIFEST`）**：
     - `[package]`：仅含平台无关的 `name`（`@scope/name` 或本地名）、`version`、`allow_effects`（本包能力上限，缺省 `[]`）；**不含** `targets`、`gc_policy`、`panic` 等编译/构建选项；
     - `[modules]`：本包模块索引与模块级可见性声明（`"<pkg>.<submod>" = "dir_or_file"` 或 `{ path = "...", vis = "pub" | "pkg" }`，指向目录时默认解析为 `<dir>/mod.jni` + `<dir>/mod.jn`；根模块缺省 `vis = "pub"`，子模块缺省 `vis = "pkg"`）；
     - `[dependencies]`：直接依赖项 `local_alias = { package = "@scope/name", path = "...", version = "...", allow_effects = [...] }`（缺省 `allow_effects = []`）。**`pkg_id` 唯一身份派生规则（修复 `R2-M5`）**：公共注册表包按 `hash("registry", "@scope/name", version)` 计算 `pkg_id`；本地路径依赖包按 `hash("path", canonical_pkg_root_path, name, version)` 计算 `pkg_id`（确保两个不同路径下同短名 `json`、同版本 `0.1.0` 的本地包具有不同 `pkg_id`，类型与符号严格隔离）；
     - `[ffi]`：本包直接绑定的逻辑原生接口与权限声明 `alias = { headers = [...], effects = [...] }`（源码中每条 `import c "<header>" as <alias>` 必须满足 `<alias>` 已登记且 `"<header>"` 在 `[ffi].<alias>.headers` 中，否则报 **`E0505_UNDECLARED_FFI_IMPORT`**；若 `[ffi]` 含重复别名、非法字段或未被本包源码使用的悬空 `<alias>`/`<header>`，报 **`E0514_INVALID_PACKAGE_MANIFEST`**；平台特定的库文件名、搜索路径及 `static`/`dynamic` 链接方式全部交由独立构建机制管理）。
   - **2. 传递依赖（`A → B → C`）的逐级边核对 + 根包总表核对模型**：
     - 每个包 `P` 的 `[dependencies]` **只需声明并约束 `P` 的直接依赖 `D`**（即核对 `P` 调用 `D` 的入口边推导集 $\subseteq P.\text{depGrants}[D]$，且 `D` 自身满足 $D.\text{inferred} \subseteq D.\text{packageAllow}$）；
     - `A` 无需在 `A` 的 `[dependencies]` 中重复列出 `B` 的内部间接依赖 `C`；但因为 `C` 的 `Net` 已传递并入 `B` 的被调函数推导集，`A` 在 `[dependencies] B` 的 `allow_effects` 和根包 `A` 的 `[package] allow_effects` 中仍必须显式包含 `"Net"`。这样既保证了**封装性**（`A` 不必感知 `B` 内部拆了几个子包 `C`），又保证了**权限不泄露**（`B` 只要间接用到了 `Net`，`A` 给 `B` 的授权和 `A` 的总权限表就必须批复 `Net`）。

---

#### 子议题 `3E`（`G-28` ③④）：高阶回调跨包时的能力归属、门面 `pub import` 重导出类型的伴随可见性

1. **问题暴露**：
   - **问题 ③（高阶回调/泛型跨包调用的能力归属）**：假设纯算法库包 `algo`（`allow_effects = []`）提供了一个高阶函数 `pub fn for_each(xs: []i64, f: fn(i64) -> void)`。主包 `app`（`allow_effects = ["IO"]`）调用 `algo.for_each(xs, fn(x: i64) -> void { io.println(x) })`。
     - 此时闭包体里的 `IO` 是**调用方 `app` 传入的**，而不是 `algo` 库自身产生的！
     - 在效果推导中，`algo.for_each` 自身的定义体推导集应为 `∅`（满足 `algo` 的 `allow_effects = []`），而在 `app` 的调用点实例化的组合效果为 `IO`（归属给调用方 `app` 核对），绝不能因为 `app` 传了一个带 `IO` 的回调就报错说纯算法库 `algo` 违反了 `algo` 的 `allow_effects = []`！（注：现行 `effect_inferencer.ts` 第 295 行将 `ClosureExpr` 的效果直接并入构造闭包的外围函数——即 `app` 的函数，天然满足这一归属，需将此规则正式写进 `surface/02` 与 `core/04`！）
   - **问题 ④（`pub import` 重导出类型时 `impl` 方法与关联函数的伴随可见性）**：
     - 当包根模块 `mod.jni`（或公开子模块 `mod.jni`）通过 `pub import pkg.sub.{Vec}` 重导出一个结构体/枚举/Trait `Vec` 时，定义在子模块中的固有方法 `impl Vec { pub fn push(...) }` 以及该包对 `Vec` 实现的公开 Trait 方法，**自动随类型 `Vec` 对导入方可见**，无需也不应该在 `pub import` 花括号里逐个列举方法名。
2. **拍板规则**：将上述两条规则（回调闭包效果归属构造点所在包、门面 `pub import` 类型自动伴随导出其 `pub` 方法与 `Trait` 实现）明文写入 [`surface/02 §4`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)。

---

#### 子议题 `3F`（`G-28` ⑤ & 评审 `M1` / `R2-M6` / `R2-M8` / §8.4）：包发布 / 入公共库的产物形态与四步验真闭环（工具链架构规范）

1. **问题暴露**：
   - `core/04 §5.1` 与 `surface/02 §4` 多次提到“模块发布时执行安全性校验”，但从未集中列出**一个包发布或进入公共库（Package Registry）时包含哪些文件、执行哪几步验证**；
   - 评审 `M1`、`R2-M6`、`R2-M8` 与 §8.4 第 5 项指出：需拆分产物摘要一致与 `allow_effects` 包含判定、使用 `next/08` 已登记诊断码 `E0204_EFFECT_GRANT_VIOLATION`、明确 `jni_abi_hash` 来自 `.jni` 而其余三项来自配对 `.jni` + `.jn`，并明确公共库发布流水线属于包管理工具链规范（阶段 1 编译器负责其中第 1–3 步的本地静态与测试校验能力）。
2. **拟写入 `P-13` 与 `surface/02` 的包发布与入库四步验真标准（已吸收 `M1`、`R2-M8` 与 §8.4 第 5 项修正）**：
   - **发布的白盒包结构**：包含 `Tapestry.toml`、全部模块的 `.jni` 蓝图与 `.jn` 源码、以及编译器生成的模块派生元数据摘要（完整包含 `3A` 的四项：**`jni_abi_hash` + `FlowSummary` + `EffectSummary` + `GenericCtorFacts`**）；
   - **入库四步验真闭环**：
     1. **配对与静态检查全绿**：全包运行 `jenny check` 零错误，所有 `.jni` 与 `.jn` 满足 `E0501` / `E0104` 配对一致性且 $\text{FlowImpl}(f) \subseteq \text{FlowContract}(\text{sig})$；
     2. **派生元数据重推一致性与能力上限包含校验（拆分为两项独立判定，修复 `M1`、`R2-M8`、§8.4 #5）**：
        - **产物摘要全等判定**：从 `.jni` 重新计算 `jni_abi_hash`，并从配对的 `.jni` + `.jn` 源码重新推导 `FlowSummary`、`EffectSummary`、`GenericCtorFacts`，必须满足 $\text{rederived}(\text{jni\_abi\_hash}, \text{FlowSummary}, \text{EffectSummary}, \text{GenericCtorFacts}) == \text{artifact}(\dots)$（防止手工篡改或携带过期摘要）；
        - **包能力上限包含判定**：重新推导出的全包能力并集必须满足 $\text{rederivedEffects} \subseteq \text{package.allow\_effects}$；若越界则编译器直接报现行码 **`E0204_EFFECT_GRANT_VIOLATION`** 拒绝通过（不再引用未登记的旧码 `E0401`/`E0405`/`W0403`；若真子集 $\text{rederivedEffects} \subsetneq \text{package.allow\_effects}$，允许通过并在入库审计报告中提示可收紧权限）；
     3. **蓝图 `jenny_test` 验收通过**：运行全包 `.jni` 中的 `jenny_test` 验收测试全部通过；
     4. **`[ffi]` 原生依赖权限审计（仅针对含 `import c` / `[ffi]` 的包）**：由 AI 审计模型粗审 + 大模型/人工复审其绑定的逻辑头文件与 C API 调用，核准 `[ffi].<alias>` 中声明的 `headers` 与 `effects` 权限标签是否真实完整。

---

### 3.4 议题 `T-4`（`G-24` + `S1.3 B3 / M5` + 最小标准库建立）：废除未知方法宽松放水、建立最小标准库与 `dyn` 擦除位封闭规则

#### 1. 子议题 4A（`G-24` & 评审 `M3` / `R2-M2` / `R2-M3`）：建立阶段 1 最小化标准库（Minimal `std`），彻底废除已知类型未知方法宽松策略（直接报 `E0339_UNKNOWN_MEMBER_OR_METHOD`）

- **问题暴露（根因剖析）**：
  1. **编译器对未知方法宽松放水导致漏检**：早期 M2 为迁就缺上下文的残片引入了 Q4 宽松策略（未知方法不报错、默认当作只读调用放行），导致在已知具体类型（如 `var xs: Vec<i64>`）被借用冻结时调用未建模方法（如 `xs.clear()`）静默绕过了 `E0202_VIEW_INVALIDATION`，且日常拼写错误也无法在编译期拦截；
  2. **标准库与测试代码完全脱节**：磁盘上的 `library/std/` 仍停留在 v2.0 时代的旧语法（`::` 路径、签名带 `effects [...]`、`Vec` 无泛型 `<T>`），现行编译器根本无法解析 `library/std/`，导致 `package.ts` 遇到 `import std.*` 直接置为 `target: null` 空壳，仅靠 `sema/builtins.ts` 里的十余行硬编码维持。
- **拍板方案（严格按规范实现，修复评审 `R2-M2`、`R2-M3`）**：
  1. **先整体归档旧版标准库，再基于 `S1.4b-2` 新装载器干净重建“阶段 1 最小化标准库（Minimal `std`）”**：
     - **第一步（整体封存归档）**：将现有 v2.0 `library/std/`（约 180 个文件、7.2 万行）整体原封不动移至 **`library/archive/v2.0_std/`** 作为只读历史资产（保留各子域 `CHECKLIST.md` 供阶段 2–5 扩充时参考）；
     - **第二步（严格收敛阶段 1 模块范围与内建实现底座，修复 `R2-M3`）**：
       - **In-Scope 模块范围（仅限阶段 1 真正使用的模块，不提前纳入阶段 2/3 的 `std.mem`/`std.sync`/`std.fiber`）**：
         1. **根模块预导入表面（`library/std/mod.jni` + `mod.jn`）**：`Vec<T>`、`String`/`str`/`literal`、`[]T`、`SlotBuf<T>` 及标量方法；
         2. **5 个宿主能力子模块 + 1 个纯计算子模块**：`std.io`（`{IO}`）、`std.fs`（`{FileSystem}`）、`std.net`（`{Net}`）、`std.env`（`{Env}`）、`std.process`（`{Process}`）、`std.math`（`{}`）。
       - **白盒蓝图与编译器内建实现底座边界**：每个模块的 `mod.jni` 编写完整的公开函数/方法签名契约与 `jenny_test` 验收用例；由于阶段 4 的 `raw T` 与完整 C99 后端尚未落地，配对 `mod.jn` 中的方法体通过调用编译器/运行时宿主内建钩子（`jrt` 内建分发与 `sema/builtins.ts` 对齐）完成可执行闭环，使 `library/std/` 同时通过 `jenny check` 与 `jenny run --all`，并同步更新 `library/std/CHECKLIST.md`；
     - **第三步（直接回填 [`surface/03`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md) 的 `Vec<T>` / `String` 基础修改方法签名，修复 `R2-M2`）**：
       直接在 `surface/03 §3`（`Vec<T>`）与 `§4`（`String`）中补齐以下基础方法的精确签名、形参模式与故障语义（不声称来自 `P-03`）：
       - `Vec<T>` 新增/明确方法：
         - `pub fn is_empty(self) -> bool`（只读借用，等价于 `self.len() == 0`）；
         - `pub fn clear(mut self) -> void`（可变借用，清空全部元素并析构需 `drop` 的元素，`len` 归 0，保持 `capacity`）；
         - `pub fn reserve(mut self, additional: i64) -> void`（可变借用，`additional < 0` 或溢出触发 `CAPACITY_OVERFLOW` / `OUT_OF_MEMORY` 故障）；
         - `pub fn truncate(mut self, new_len: i64) -> void`（可变借用，`new_len < 0` 触发 `INDEX_OUT_OF_BOUNDS` 故障；若 `new_len < self.len()` 则析构尾部多余元素并缩短 `len`）；
         - `pub fn insert(mut self, idx: i64, own item: T) -> void`（可变借用，`idx < 0 || idx > self.len()` 触发 `INDEX_OUT_OF_BOUNDS` 故障）；
         - `pub fn remove(mut self, idx: i64) -> T`（可变借用，`idx < 0 || idx >= self.len()` 触发 `INDEX_OUT_OF_BOUNDS` 故障，移出并返回被删元素）。
       - `String` 新增/明确方法：
         - `pub fn is_empty(self) -> bool`（只读借用，等价于 `self.len() == 0`）；
         - `pub fn clear(mut self) -> void`（可变借用，将字符串置为空串 `""`）。
  2. **严格编译报错（新增诊断码 `E0339_UNKNOWN_MEMBER_OR_METHOD`，废除 Q4 宽松策略）**：
     - 在 [`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 登记 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**（已知类型上访问不存在的字段、调用不存在的实例方法或关联函数）；
     - 对任何已知类型（本包或导入包定义的 `struct`/`enum`、`dyn Trait`、内建标量、切片 `[]T`、`Vec<T>`、`String`/`str`/`literal`、`SlotBuf<T>`、泛型有界形参），调用不存在的方法或访问不存在的字段**一律直接报 `E0339_UNKNOWN_MEMBER_OR_METHOD`**（注：`new Struct { unknown_field: v }` 结构体构造字面量中的未知字段仍报专属码 `E0314_CONSTRUCT_INIT_MISMATCH`）；
     - 同步清理/补全现有测试语料（`spec_corpus` 与 `seed_10`）中缺失的方法声明或标准库 `import`，确保全部测试代码在严格模式下顺利编译通过。

#### 2. 子议题 4B（`S1.3 B3 & M5` & 评审 §7.4 第 5 项）：`dyn` / `mut dyn` 7 类擦除入口位置清单与独占借用规则回填

- **问题暴露**：
  `S1.3` 第二轮 `jrt` 验收与 §7.4 评审指出：
  1. **B3（7 类擦除位置逐一编号列全）**：规范 [`next/01 §2.1`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 与 [`core/03 §3.1`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md) 阐述了栈 `dyn Trait` 是借用视图（`IsView(dyn Trait) = true`），但需穷尽编号列出触发“具体值 `T` → 栈 `dyn Trait` / `mut dyn Trait` 擦除”并产生视图来源令牌（`Origin`）与 `E0512` 检查的全部 **7 类语法位置**：
     1. **局部变量 `val` / `var` 绑定初始化式**（`val d: dyn Reader = b`）；
     2. **赋值语句右值**（`d = b`）；
     3. **函数 / 方法 / 闭包调用位置实参**（`consume(b)`，形参类型为 `dyn Trait` 或含 `dyn Trait` 的复合类型）；
     4. **`return` 返回表达式**（受 `core/03` 视图禁逃逸约束，仅允许擦除自输入只读视图/借用形参）；
     5. **结构体构造字面量字段初始化式**（`new Pair { d: b }`）；
     6. **枚举变体构造载荷**（`Wrapper.Item(b)`）；
     7. **固定数组与元组字面量元素**（`[b1, b2]` 或 `(b, 1)`）。
  2. **M5（`mut dyn Trait` 独占借用双向封锁）**：`mut dyn Trait` 作为可变擦除借用视图，在存活期间不仅阻止原宿主的写入与再借出 `mut`（`E0202`），还必须同 `core/02 §4.7` 的可变借用绑定一致，**双向阻止对原宿主位置的直接读取**（报 `E0106_READONLY_PARAM_MUTATION` / `E0202`），且禁止从已处于 `Borrowed` / `FrozenByView` 的位置擦除构造 `mut dyn Trait`（报 `E0202`）。
- **拍板规则**：将上述编号 **1..7 的擦除入口位置清单** 与 **`mut dyn Trait` 独占借用双向封锁规则（`E0106` + `E0202`）** 明文回填至 [`next/01 §2.1`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 与 [`core/03 §3.1`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)。

---

### 3.5 议题 `T-5`（`G-13` + `G-16` + 二元字面量定型）：跨卷冲突消解与类型规则回填

#### 1. 子议题 5A（`G-13` / `S1-8` & 评审 `M5` / `R2-M1` / §8.4 #1–#3）：`new arena(a) str { raw }` 与 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE` 的跨卷冲突及 `alloc_str` 签名

- **问题暴露**：
  - [`core/01 §1.2`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 与 [`next/08`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE` 明确规定：`str` 是只读切片视图，不是结构体，**不可出现在 `new` 构造头位置**（`new str { ... }` 报 `E0315`）；
  - 然而 [`next/04 §6.5`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)（L570、L579）写有 `new arena(a) str { raw }` 用于将外部字符串复制到 Arena 文本缓冲中，导致 `spec_audit` D3 在该示例上恒报 `E0315`；
  - **评审 `M5` 与 `R2-M1` 核查**：① `next/04 §6.5` 中默认 Arena 分配在容量耗尽时触发致命故障 `OUT_OF_MEMORY`（无 `! OutOfMemory` 错误通道）；② `next/04 §6.5` 第 586 行与附录 B 第 22 项明确规定 `arena []T` 切片仅登记为候选、“本轮不落地”。因此 `S1.4b-1` **只处理已落地的 `arena('a) str` / `arena str`（`alloc_str`），不越界引入 `arena []T`（`alloc_slice` / `alloc_slice_fill` 留待阶段 2 `S2.3` 随 `P-07 §3.2` 与附录 B #22 一起论证落地）**。
- **拍板方案（采纳方案 A，严格限定于 `alloc_str`，修复 `M5` 与 `R2-M1`）**：
  1. **方法签名（无错误通道，耗尽触发 `OUT_OF_MEMORY` 故障，与 `new arena(a) T` 一致）**：
     - 在带品牌 `BumpArena<'a>` 上提供内建方法：`pub fn alloc_str(self, s: str) -> arena('a) str`；
     - 在非带品牌 `BumpArena` 上对应提供：`pub fn alloc_str(self, s: str) -> arena str`；
  2. **`next/04 §0.1 第 43 条` 与 `§6.5` 完整改写示例（可直接通过类型检查）**：
     ```jenny
     fn intern_ident(a: BumpArena<'a>, raw: str) -> arena('a) str {
         val s: arena('a) str = a.alloc_str(raw)   // 字节复制进 arena 一次
         return s[0..raw.len()]                    // 子串：同域、零拷贝、O(1)
     }
     ```
  3. **优点**：既 100% 遵守 `core/01 §1.2`“`str` 不可出现在 `new` 构造头（`E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`）”的公理，又不越界触碰 `next/04` 附录 B #22 的候选 `arena []T`，使 `next/04 §6.5` 示例无需更改外层函数签名即可通过类型检查。

#### 2. 子议题 5B（`G-16` / `S1-10` & 评审 §7.4 第 4 项）：关联类型投影 `Self.Item` / `T.Item` 归一规则回填 `next/01 §1.1` 正文

- **问题暴露**：
  `S1.3` 已根据 §8.5 裁定在 [`next/00`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 附录 A `ImplDecl` 中增加了 `AssocTypeBinding ::= "type" , Ident , "=" , TypeExpr`，并在编译器中实现了 `Self.Item` 与具体类型/泛型约束 `T.Item` 的签名投影归一，但 [`next/01 §1.1`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)（Trait 声明与实现）正文尚未写入关联类型绑定与点号投影归一的完整语义条文。
- **拍板规则**：在 [`next/01 §1.1`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 补齐关联类型声明、实现绑定（缺绑定报 `E0511`）以及 `Self.<Assoc>` / `T.<Assoc>` 在方法签名与函数体内的类型归一规则。

#### 3. 子议题 5C（`S1.4` R3 观察项 & 评审 `M4`）：同质二元运算与移位运算中的字面量期望类型向下传播

- **问题暴露**：
  1. [`core/01 §1.1`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 规定整数字面量与浮点字面量不设默认宽度，由上下文唯一确定目标类型，否则报 `E0312_UNTYPED_LITERAL`。在 `S1.4` 第三轮验收中观察到：写 `val a: i64 = -1`（一元负号）可通过，但写 `val a: i64 = 0 - 1` 或 `val a: i64 = 1 + 2` 时，检查器未将左值绑定的期望类型 `i64` 穿过二元运算符向下传播，导致 `0 - 1` 误报 `E0312`；
  2. **评审 `M4` 指出**：若移位运算 `a << b` / `a >> b` 只把期望类型传给左操作数 `a`，则 `val x: i64 = 1 << 2` 右侧的移位量字面量 `2` 仍无期望类型来源，仍会报 `E0312`。
- **拍板规则（回填 [`core/01 §1.1`](../../design/archive/v0.2-working-specs/specs/core/01_types.md) 规则 2 及 `decl_check.ts`，修复 `M4`）**：
  1. **同质二元算术与位运算（`+`、`-`、`*`、`/`、`%`、`&`、`|`、`^`）**：处于已知期望数值类型 $T$ 的上下文中时，期望类型 $T$ 同时向下传播至其**左操作数与右操作数**；若一侧操作数已具具体类型 $T$ 而另一侧为未定型字面量，则以 $T$ 定型另一侧字面量；
  2. **移位运算（`<<`、`>>`）的左右操作数定型与静态位宽校验**：
     - 当 `a << b` 或 `a >> b` 处于已知期望整数类型 $T \in \{\text{i8}, \text{i16}, \text{i32}, \text{i64}, \text{u8}, \text{u16}, \text{u32}, \text{u64}\}$ 的上下文中时，左操作数 `a` 按期望类型 $T$ 定型；
     - 右操作数 `b`（移位位数）允许为任意显式已定型整数类型，但若 `b` 包含未定型整数字面量，则将左操作数的整数类型 $T$（或外层期望整数类型 $T$）向下传播作为 `b` 的期望类型；且当 `b` 为编译期整数字面量常量时，静态校验 $0 \le b < \text{bitwidth}(T)$（越界如 `val x: i64 = 1 << 64` 或 `1 << -1` 直接报 `E0313_INTEGER_LITERAL_OUT_OF_RANGE`）。

---

## 4. 附带收口项：`G-22`（`E0905` 退役）与 `S1.3`/`S1.4` 验收遗留同批落地清单

除上述五大议题外，用户在 `S1.4` 第三轮验收中已明确裁定 **`E0905_TEST_LITERAL_OVERFITTING` 退役**（反硬编码审计移交 code review），且 `S1.4` 第三轮验收指出 `M6`（包根向上查找，已纳入 `T-3`）。同批完成 `G-22` 的规范、代码与对外文档清理（含评审 §7.4 第 6 项补充）：

1. [`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)：将 `E0905` 状态改为 `已退役`（注明移交 code review 流程），运行 `diag-sync` & `diag-check`；
2. [`surface/02_modules_and_blueprint.md`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md) §6：删除编译期 `E0905` 字面量静态拦截规则，保留零信任盲测剥离与验收执行机制；
3. 编译器与语料：删除 `compiler/src/verify/test_literal_audit.ts` 及 `jenny.ts` 中的调用门控，移除 `compiler/tests/spec_corpus/E0905/` 五条语料，更新 [`regression_catalog.md`](../../design/specs/tests/regression_catalog.md) 基线与 [`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) `G-22` 状态为 `已回填`；
4. 对外技术文章与项目记忆同步（响应评审 §7.4 第 6 项）：同步清理 `docs/articles/`、`public/docs/` 中引用 `E0905` 作为现行编译器门禁的表述，并更新 [`MEMORY.md`](../../../MEMORY.md)。

---

## 5. 拍板结论汇总表（2026-10-31 经两轮独立评审修订终稿）

| 议题 | 关联台账 | 拍板状态 | 最终拍板结论（2026-10-31 吸收 §7、§8 两轮评审修订） |
| :---: | :--- | :---: | :--- |
| **`T-1`** | `G-23` | **✅ 已拍板** | **采纳 §3.1 规则 A + B + C（`BoundsProver` 封闭失效规则与单调引理，已修复 `B2`、`R2-M7`）**：<br>1. **规则 A**：`uncheck(seq1, ...)` 围栏内序列进入只读借用冻结态（调 `mut self` 报 `E0202`）；<br>2. **规则 B（`K1`–`K5` 五类封闭失效规则）**：索引重赋值/借出（`K1`）、序列修改（`K2`）、非支配分支合流（`K3`）、非单调循环携带（`K4`）、**闭包构造点与调用点双重失效（`K5`：登记闭包 `mayWriteCaptures(c)`，在构造点及每次直接/间接调用点立即杀灭相关变量与序列上界事实；未知目标可调用值保守杀灭所有曾被任何闭包可变捕获的变量事实，覆盖 `b1`–`b8`）**；<br>3. **规则 C**：循环内对索引 `i` 仅执行 `i = i + C` / `i += C`（$C > 0$ 编译期正常量）且无其他写操作（亦未被可能调用的闭包捕获修改）时，杀灭上界但保留入口下界 `i >= 0`。 |
| **`T-2`** | `G-14`<br>`G-20`<br>`G-26` | **✅ 已拍板** | **采纳 §3.2 方案 A + `[ffi]` 别名与头文件强制核对（`E0505`）+ 跨包双门禁（已修复 `B1`、`M2`、`M3`、`R2-B1`）**：<br>1. **所有包均写 `[package] allow_effects`** 声明自身及传递调用的能力上限（库包可独立执行 `jenny check`，`next/01` `E0506` 直接读取 Trait 定义包的 `allow_effects`）；<br>2. **跨包双重门禁**：调用依赖包 `D` 的函数时，触及的能力标签既须满足调用方 `[dependencies].D.allow_effects` 授权（门禁 1，违者报 `E0204`），又传递并入调用方推导集受调用方 `[package] allow_effects` 约束（门禁 2，违者报 `E0204`）；<br>3. **`[ffi]` 别名与头文件强制显式登记（修复 `B1` & `R2-B1`）**：有清单时源码中每条 `import c "<header>" as <alias>` 必须满足 `<alias>` 在 `[ffi]` 已登记且 `"<header>"` 在 `[ffi].<alias>.headers` 中，**缺别名或头文件不匹配一律报 `E0505_UNDECLARED_FFI_IMPORT`**；无清单单文件模式下出现 `import c` **直接报 `E0505_UNDECLARED_FFI_IMPORT`**；`[ffi].<alias>.effects` 注入调用函数推导集且不被 `mask [Unsafe]` 消解；<br>4. **阶段 1 标准库 5+1 能力标签表（修复 `M2` & `R2-M3`）**：`std.io`→`{IO}`、`std.fs`→`{FileSystem}`、`std.net`→`{Net}`、`std.env`→`{Env}`、`std.process`→`{Process}`、`std.math`→`{}`；<br>5. **`E0505` 与 `E0514` 分工**：`E0505` 升为现行（承载未声明或头文件不匹配的 `import c`）；`E0514` 更名为 `E0514_INVALID_PACKAGE_MANIFEST`（承载清单结构/字段非法、`[modules]` 路径缺失、`[ffi]` 重复或悬空未使用条目）。 |
| **`T-3`** | `G-21`<br>`G-25`<br>`G-27`<br>`G-28`<br>`M6` | **✅ 已拍板** | **采纳 §3.3（`3A`–`3F`）及专项提案 [`P-13`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md)（已修复 `M1`、`M3`、`M6`、`R2-M4`～`R2-M8`）**：<br>1. **包根、模块与默认可见性（`3B`/`3C`，修复 `R2-M4`）**：`Tapestry.toml` 为包的唯一物理根边界（无清单时仅加载入口 `.jn`/`.jni` 及标准 `import <mod>` 引用的同目录配对模块，不扫目录）；裁撤 `pkg.jni`，统一 `mod.jni` + `mod.jn`；**根模块默认 `vis = "pub"`，子模块省略 `vis` 时默认 `vis = "pkg"`**（外部导入 `vis = "pkg"` 模块报 `E0504_UNEXPORTED_MODULE`）；模块配对缺失或 `module` 头不一致报 **`E0501`**，`.jn` 缺失实现或与 `.jni` 签名不一致报 **`E0104`**；<br>2. **三平面架构与跨模块 `FlowImpl`（`3A`）**：第三平面包含 `jni_abi_hash`（来自 `.jni`）及 `FlowSummary`、`EffectSummary`、`GenericCtorFacts`（来自配对 `.jni`+`.jn`）；打通跨模块 `FlowImpl`/`FlowContract`；<br>3. **本地路径包与注册表包 `pkg_id` 隔离（修复 `R2-M5`）**：本地路径包 `pkg_id = hash("path", canonical_root, name, version)`，注册表包 `pkg_id = hash("registry", "@scope/name", version)`；SemVer 兼容约束交集非空时取**最高可用版本**（§2.6 锁文件、`3F` 入库验真与 §2.7 CMake/`jndylib` ABI 作为工具链架构规范归档，不在阶段 1 空口合入，修复 `R2-M6`）。 |
| **`T-4`** | `G-24`<br>`S1.3 B3`<br>`S1.3 M5` | **✅ 已拍板** | **严格报 `E0339` + 封存旧库并建立阶段 1 最小标准库 + 回填 7 类 `dyn` 擦除位（`4A` + `4B`，已修复 `R2-B2`、`R2-M2`、`R2-M3`）**：<br>1. **先归档旧库再建立阶段 1 最小标准库**：在 `S1.4b-2` 包装载器就绪后，于 `S1.4b-3` 将旧 `library/std/` 封存至 `library/archive/v2.0_std/`，从零建立阶段 1 最小 `library/std/`（仅含预导入核心表面 + `std.io`/`fs`/`net`/`env`/`process`/`math`，不含阶段 2/3 模块），直接回填 `surface/03` 的 `Vec<T>`/`String` 修改方法签名，同步更新 `library/std/CHECKLIST.md` 并通过 `jenny check` 与 `jenny run --all`；<br>2. **未知成员/方法报 `E0339_UNKNOWN_MEMBER_OR_METHOD`**：已知类型上访问未知字段或调用未知方法直接报 `E0339`；<br>3. **`dyn` 7 类擦除位与独占借用回填（`4B`）**：在 `next/01 §2.1` 与 `core/03 §3.1` 补齐编号 **1..7** 的擦除入口位置清单及 `mut dyn Trait` 双向封锁规则（`E0106`/`E0202`）。 |
| **`T-5`** | `G-13`<br>`G-16`<br>二元定型 | **✅ 已拍板** | **采纳 §3.5 全部三项方案（`5A` + `5B` + `5C`，已修复 `M4`、`M5`、`R2-M1`）**：<br>1. **`5A`（`G-13` / `S1-8`，修复 `R2-M1`）**：保持 `core/01 §1.2`“`str` 不可出现在 `new` 构造头（`E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`）”零特例；在 `next/04 §0.1 第 43 条` 与 `§6.5` 中将 `new arena(a) str { raw }` 替换为 `a.alloc_str(raw) -> arena('a) str`（**不越界引入候选 `arena []T` / `alloc_slice`**，后者留待阶段 2 `S2.3`）；<br>2. **`5B`（`G-16` / `S1-10`）**：将关联类型 `type Item = T` 绑定与 `Self.Item` / `T.Item` 投影归一规则正式回填至 **`next/01 §1.1`** 正文；<br>3. **`5C`（二元算术、位运算与移位运算期望类型传播，修复 `M4`）**：同质二元算术与位运算将期望类型 $T$ 传播至左右操作数；移位运算 `a << b` / `a >> b` 将期望整数类型 $T$ 传播至 `a` 并作为右操作数未定型字面量 `b` 的期望类型，且当 `b` 为字面量常量时校验 $0 \le b < \text{bitwidth}(T)$（越界报 `E0313`）。 |
| **附带** | `G-22` | **✅ 已拍板** | **`E0905_TEST_LITERAL_OVERFITTING` 正式退役**：反硬编码审计职责移交 Code Review，同批清理 `next/08`、`surface/02 §6`、`test_literal_audit.ts`、`E0905` 语料、对外文章及 `MEMORY.md`。 |

---

## 6. `S1.4b` 分步独立验收子切片、提案合入范围与规范修订清单（修复 `R2-B2` 依赖顺序与 `R2-M6` 验收矩阵）

按评审 `R2-B2` 修正子切片依赖顺序（**先在 `S1.4b-2` 落地包与模块装载器，再在 `S1.4b-3` 基于新装载器建立最小标准库**），共 4 个可独立验收、独立提交的子切片：

| 子切片 | 覆盖议题与台账 | 核心交付物（规范 + 编译器 + 语料） | 子切片独立准出标准（逐项可验证） |
| :---: | :--- | :--- | :--- |
| **`S1.4b-1`** | **`T-1`（`G-23`）**<br>**`T-5`（`G-13`, `G-16`, `5C`）**<br>**附带 `G-22`（`E0905` 退役）** | 1. 回填 `core/01 §1.1`（二元与移位字面量定型）、`core/04 §5.3`（`BoundsProver` 规则 A/B/C 及 `K1`–`K5`）、`next/01 §1.1`（关联类型正文）、`next/04 §0.1 #43 & §6.5`（`a.alloc_str`）、`next/08` & `surface/02 §6`（退役 `E0905`）；<br>2. 实现 `bounds_prover.ts`（含 `b1`–`b8` 正反例）、`decl_check.ts` 二元/移位定型，移除 `test_literal_audit.ts` 及 `E0905` 语料，同步对外文章与 `MEMORY.md`。 | `diag-check`、`regress.ts`、`spec_corpus.ts`、`k0_axiom_examples.ts` 全绿；`b1`–`b8` 及移位越界 `E0313` 语料全部通过；`G-13`、`G-16`、`G-22`、`G-23` 转为已回填。 |
| **`S1.4b-2`**<br>*(原 `S1.4b-3` 前移，修复 `R2-B2`)* | **`T-3`（`G-21`, `G-25`, `G-27`, `G-28`, `M6`）**<br>包与模块装载器核心及跨模块 `FlowImpl` | 1. 回填 `surface/02 §1–§4` 与 `core/03 §3.6–§3.7`（`Tapestry.toml` 唯一包根与向上查找、无清单模式、裁撤 `pkg.jni`、`[modules]` 两级可见性且子模块默认 `vis = "pkg"`、`pub import` 伴随导出 `impl` 方法、三平面四项元数据、本地路径包 `pkg_id` 哈希隔离、`E0501`/`E0104`/`E0504`/`E0514` 分工）；<br>2. 重构 `package.ts` 并打通 `sema/check.ts` 跨模块 `FlowImpl`/`FlowContract` 检查。 | 独立验收用例全过：① 多模块包与子目录入口（`M6`）；② 无清单单文件模式不扫子目录（`G-25`）；③ 子模块默认 `vis = "pkg"` 拦截外部导入（`E0504`）；④ `pub import` 类型自动伴随导出其 `pub` 方法；⑤ 两个同短名 `json`、同版本、不同路径依赖的 `pkg_id` 隔离（`R2-M5`）；⑥ `E0501`/`E0104`/`E0514` 正反例；⑦ 跨模块 `FlowImpl` 与 `FlowContract` 正反例（`G-27`）。`G-21`、`G-25`、`G-27`、`G-28` 转为已回填。 |
| **`S1.4b-3`**<br>*(原 `S1.4b-2` 后移，消费 `S1.4b-2` 装载器)* | **`T-4`（`G-24`, `S1.3 B3/M5`）**<br>建立阶段 1 最小标准库 & `E0339` & `dyn` 7 擦除位 | 1. 将旧 `library/std/` 整体封存至 `library/archive/v2.0_std/`，按 `S1.4b-2` 新装载器建立阶段 1 最小标准库 `library/std/`（预导入核心表面 + `std.io`/`fs`/`net`/`env`/`process`/`math`），同步更新 `library/std/CHECKLIST.md` 并直接回填 `surface/03` 的 `Vec<T>`/`String` 修改方法签名；<br>2. 在 `next/08` 登记 `E0339_UNKNOWN_MEMBER_OR_METHOD`，废除未知方法 Q4 宽松策略；<br>3. 回填 `next/01 §2.1` 与 `core/03 §3.1` 的 7 类 `dyn` 擦除位与 `mut dyn` 双向封锁，补齐 7 类位置正反例。 | `library/std/` 全量通过 `jenny check` 与 `jenny run --all`（含 `CHECKLIST.md` 闭环）；未知方法/字段严格报 `E0339`（且借用冻结期调 `Vec.clear()` 报 `E0202`）；`dyn` 编号 `1..7` 擦除位与 `mut dyn` 双向封锁正反例全绿；`G-24` 转为已回填。 |
| **`S1.4b-4`** | **`T-2`（`G-14`, `G-20`, `G-26`）**<br>全包 `allow_effects`、跨包双门禁与 `[ffi]` 强制核对（`E0505`） | 1. 回填 `core/04 §5`、`surface/02 §4.2`、`surface/03`、`next/01 §1.4`（所有包写 `[package] allow_effects`、跨包双门禁、`A→B→C` 传递授权、高阶回调闭包效果归属构造点、`import c` 强制核对 `[ffi].<alias>.headers` 否则报 `E0505_UNDECLARED_FFI_IMPORT`、`[ffi]` 权限不可被 `mask [Unsafe]` 消解、`std` 5+1 能力表）；<br>2. 在 `next/08` 将 `E0505` 由 `预留` 升为 `现行`；实现 `effect_inferencer.ts` 与 `package.ts` 的 `[ffi]` 核对及跨包双门禁，为现有 `import c` 语料补齐 `[ffi]` 登记。 | 独立验收用例全过：① 无清单 `import c`、缺 `[ffi].<alias>` 或 `<header>` 不匹配均报 `E0505`（`R2-B1`）；② `mask [Unsafe]` 不消解 `[ffi].<alias>.effects`（`B1`）；③ 依赖库包单独执行 `jenny check` 与被依赖检查均通过（`G-26`）；④ `A→B→C` 传递依赖授权与高阶回调跨包效果归属正反例；⑤ 跨包 `impl Trait` 读取 Trait 定义包 `allow_effects`（`E0506`）。`G-14`、`G-20`、`G-26` 转为已回填，阶段 1 暂行项 100% 清零，解锁 `S1.5`。 |

### 6.1 `S1.4b` 提案合入范围评估（修复 `R2-M1`、`R2-M2`、`R2-M6` 及 §8.4 #1）

1. **`P-13`（[`package_and_module_system_proposal.md`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md)）分两层处置（修复 `R2-M6`）**：
   - **在 `S1.4b-2` / `S1.4b-4` 合入正式规范并 100% 实测的编译器核心（§2.1–§2.5 本地路径包与三平面）**：`Tapestry.toml` 四表结构、包根向上查找、无清单模式、裁撤 `pkg.jni`、`[modules]` 两级可见性（根模块默认 `pub`、子模块默认 `pkg`）、`pub import` 伴随导出 `impl` 方法、三平面四项元数据与跨模块 `FlowImpl`、本地路径依赖别名与 `pkg_id` 隔离、全包 `allow_effects`、跨包双门禁、`A→B→C` 传递授权、高阶回调效果归属、`[ffi]` 别名与头文件强制核对（`E0505`）；
   - **保留在 `P-13` 随阶段 4 工具链落地的章节（§2.5 公共注册表 `@scope/name`、§2.6 SemVer 交集解析与 `Tapestry.lock`、`3F` Registry 入库验真流水线、§2.7 CMake 构建与远期 `jndylib` ABI）**：作为已拍板的工具链与构建架构规范保留在提案中，不在阶段 1 无对应工具链测试时提前标为已实现。
2. **在 `S1.4b` 局部抽取已拍板子项合入的提案（2 份）**：
   - **[`P-07`：`@spin` 与语法遗留收口提案](../../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md)**：**仅抽取 §3.2（`S1-8` / `G-13`）中的 `a.alloc_str(raw) -> arena('a) str`** 在 `S1.4b-1` 合入 `next/04 §0.1 #43 & §6.5`；`arena []T`（`alloc_slice` / `alloc_slice_fill`）及 `@spin if`/`@spin fn`/`try` 均留待阶段 2（修复 `R2-M1` 与 §8.4 #1）；
   - **[`P-02`：C FFI 与 `next/06` 闭环提案](../../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md)**：**仅抽取 §5.3（`G-14` / `G-20` / `B1` / `R2-B1`）** `Tapestry.toml` `[ffi].<alias>` 别名与 `headers` 强制核对（`E0505`）及 `effects` 注入规则在 `S1.4b-4` 合入 `surface/02 §4` 与 `core/04 §5`；其余 `raw T`/`FfiSafe`/`@export_c` 留待阶段 4。
3. **不进入 `S1.4b`、保持原阶段推进的提案（10 份，修复 `R2-M2`）**：`P-01`、`P-03`（注：`Vec`/`String` 的 `clear`/`reserve`/`truncate`/`remove`/`insert`/`is_empty` 系针对 `G-24` 直接回填 `surface/03`，不来自 `P-03`；`P-03` 全文留待阶段 1 末/阶段 2）、`P-04`、`P-05`、`P-06`（阶段 2），`P-08`、`P-09`、`P-10`（阶段 3），`P-11`、`P-12`（阶段 4–5）。

### 6.2 `S1.4b` 需修订的 8 卷正式规范精确清单

| 规范卷 | 修订章节 | 落地子切片 | 修订内容摘要 |
| :--- | :--- | :---: | :--- |
| **[`core/01_types.md`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)** | §1.1 | `S1.4b-1` | 同质二元算术/位运算与移位运算（`<<`/`>>`）期望类型向下传播及字面量移位量 $0 \le b < \text{bitwidth}(T)$ 校验（`5C` + `M4`） |
| **[`core/03_views_and_origin.md`](../../design/archive/v0.2-working-specs/specs/core/03_views_and_origin.md)** | §3.1, §3.6–§3.7 | `S1.4b-2`, `S1.4b-3` | `S1.4b-2`：§3.6–§3.7 对齐模块第三平面 `FlowSummary` 与跨模块 `FlowImpl` 传递（`3A`）；`S1.4b-3`：§3.1 补齐编号 `1..7` 的 `dyn` 擦除位与 `mut dyn` 双向封锁（`4B`） |
| **[`core/04_errors_and_effects.md`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)** | §5.1–§5.2, §5.3 | `S1.4b-1`, `S1.4b-4` | `S1.4b-1`：§5.3 写入 `BoundsProver` 规则 A/B/C（`K1`–`K5` 含闭包构造+调用点双重失效 `b1`–`b8`）；`S1.4b-4`：§5.1–§5.2 写入全包 `allow_effects`、跨包双门禁、`[ffi]` 别名与头文件核对（`E0505`）及阶段 1 `std` 5+1 能力映射表 |
| **[`surface/02_modules_and_blueprint.md`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)** | §1–§4, §6 | `S1.4b-1`, `S1.4b-2`, `S1.4b-4` | `S1.4b-1`：§6 移除 `E0905`（`G-22`）；`S1.4b-2`：§1–§4 合入 `P-13` 编译器核心（包根、`[modules]` 两级可见性、三平面四项元数据、本地路径包 `pkg_id`、`E0501`/`E0104`/`E0504`/`E0514`）；`S1.4b-4`：§4.2 补齐跨包能力双门禁与 `[ffi]` `E0505` 规则 |
| **[`surface/03_stdlib_surface.md`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md)** | §2–§4 | `S1.4b-3`, `S1.4b-4` | `S1.4b-3`：直接补齐 `Vec<T>`/`String` 修改方法签名（`clear`/`reserve`/`truncate`/`remove`/`insert`/`is_empty`）（`4A`）；`S1.4b-4`：标注阶段 1 `std` 各模块能力归属（`G-20`） |
| **[`next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)** | §1.1, §1.4, §2.1 | `S1.4b-1`, `S1.4b-3`, `S1.4b-4` | `S1.4b-1`：§1.1 补关联类型声明与投影归一（`5B`）；`S1.4b-3`：§2.1 补编号 `1..7` 的 `dyn` 擦除位与 `mut dyn` 双向封锁（`4B`）；`S1.4b-4`：§1.4 明确 `E0506` 读取 Trait 定义包 `allow_effects`（`G-26`） |
| **[`next/04_arena.md`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)** | §0.1 第 43 条, §6.5 | `S1.4b-1` | 补 `BumpArena<'a>.alloc_str(self, s: str) -> arena('a) str`（OOM 故障语义），将 `§6.5` 的 `new arena(a) str { raw }` 替换为 `a.alloc_str(raw)`（不触碰附录 B #22 的候选 `arena []T`）（`5A` + `R2-M1`） |
| **[`next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)** | 注册表 | `S1.4b-1`..`S1.4b-4` | `S1.4b-1`：退役 `E0905`；`S1.4b-2`：更新 `E0501`、`E0104` 触发条件并将 `E0514` 更名为 `E0514_INVALID_PACKAGE_MANIFEST`；`S1.4b-3`：新增 `E0339_UNKNOWN_MEMBER_OR_METHOD`；`S1.4b-4`：将 `E0505_UNDECLARED_FFI_IMPORT` 由 `预留` 升为 `现行` |

---

## 7. 独立评审记录（评审意见，不是拍板结论）

> 本节记录对 §1–§6 的独立评审结果，供后续修订与裁定使用；不改动 §3 候选方案、§5 拍板结论及 §6 准出标准，也不代表评审意见已被采纳。

### 7.1 总体结论

**暂不建议按当前文本直接进入 `S1.4b` 全量落地。** 五个议题的方向基本合理，但存在 **2 个 Blocker、6 个 Major**：FFI 缺省权限会重新打开能力逃逸通道，`BoundsProver` 的闭包失效规则仍不健全。建议先修订这些问题，再分别落地，避免把包系统、效果系统和 L0 证明规则绑成一次不可独立验收的大迁移。

### 7.2 Blocker

#### B1. FFI 未登记时默认 `effects=[]`，把“未知”错误地当成“无权限”

位置：§3.2 方案 A 第 2 项“编译器推导规则”第 3 条。

现行文本规定，本地单文件或测试没有 `[ffi].<alias>` 时默认空权限。这意味着任意包都可以不登记 FFI 别名，调 C 后用 `mask [Unsafe]` 消解 `Unsafe`，最终函数仍被推导为纯函数，根包总权限表也不会包含实际能力。这正是本议题要修复的漏洞，只是从“默认实现”变成了“配置缺省时发生”；入库审计也覆盖不了本地包、私有包和未发布依赖。

**建议**：缺登记必须报 `E0505_UNDECLARED_FFI_IMPORT`，或按保守的未知权限处理；只有显式登记 `effects=[]` 才能表示经确认的纯计算接口。现有 `libm.sqrt` 语料应补显式登记，不能作为静默空权限的兼容理由。

#### B2. `BoundsProver` 没有封闭“闭包在守卫之后被调用”的失效路径

位置：§3.1 规则 B 的 K5、§5 `T-1` 汇总。

§3.1 K5 只说“事实不跨闭包体继承”，没有规定闭包调用如何使外围事实失效；§5 汇总又改成“闭包捕获可变绑定使事实失效”，两处口径不一致。而且仅在闭包构造点 Kill 仍不够：

1. 先构造会写 `i` 的闭包 `f`；
2. 再执行 `guard i >= 0 && i < xs.len()`；
3. 调用 `f()`，把 `i` 改成越界值；
4. 进入 `uncheck(xs) { xs[i] }`。

闭包构造时还没有守卫事实可杀，调用时候选规则又没有 Kill，旧事实仍会错误存活。

**建议**：为可调用值登记 may-write 捕获集，在每次直接或间接调用点使相关变量及序列长度事实失效；不能仅依赖构造点处理。至少增加“闭包先于 `guard` 构造”和“闭包后于 `guard` 构造”两条反例。

### 7.3 Major

#### M1. 发布验真混淆了“元数据一致”与“能力上限包含”

位置：§3.3 子议题 `3F` 四步验真第 2 步。

现行文本要求重推结果与元数据、`allow_effects` “100% 一致”，但 `allow_effects` 是上限，不是精确推导集；过度授予本来只产生审计警告。应拆成两个独立判定：

- `rederived(Flow/Effect) == artifact(Flow/Effect)`；
- `rederivedEffects ⊆ package.allow_effects`。

不能要求 `rederivedEffects == allow_effects`，否则与 `core/04 §5.1` 和本计划 `T-2` 冲突。

#### M2. `Lock` 被重新写成能力标签，与现行六标签模型冲突

位置：§3.2“针对 `G-20` 的统一收口”。

计划把 `std.sync` 锁获取映射为 `{Lock}`，但 `core/04 §5.2` 当前只有五个能力标签加 `Unsafe`；`Lock` 是随并发回归的**推导诊断事实**，不进 grant。应删除这里的 `Lock` 能力映射，保留并发回归时的诊断事实口径；若要改变标签体系，必须另列完整的标签集、授权和诊断码迁移方案。

#### M3. 诊断码方案尚未闭合，当前无法按规范同批落地

- §3.3 子议题 `3C` 用 `E0104` 同时承载模块路径不一致、签名不一致；注册表中的 `E0104_MISSING_FUNCTION_IMPLEMENTATION` 目前只表示缺少实现；
- §3.2 的 `E0514` 仍有 A1 改义、A2 退役两个选项，§5 没有作出最终选择；
- §3.4 规定未知方法或字段必须报错，却没有指定诊断码。

这些不是实现细节，而是规范验收接口。应在落地前明确每类错误的码位、名称和优先级，再运行 `diag-sync` / `diag-check`。

#### M4. 移位运算的右操作数仍然没有定型来源

位置：§3.5 子议题 `5C`。

规则只把期望类型传给 `<<` / `>>` 的左操作数。因此 `val x: i64 = 1 << 2` 右侧的 `2` 仍无任何约束，仍会报 `E0312`，与本次修复同类字面量表达式的目标不一致。需要单独规定移位量的定型规则；可以不与结果类型相同，但不能留成无约束字面量。

#### M5. Arena 示例按建议直接替换后无法通过类型检查

位置：§3.5 子议题 `5A`。

候选签名让 `alloc_str` 返回 `arena('a) str ! OutOfMemory`，并建议统一写成 `a.alloc_str(raw)?`。但现有 `intern_ident` 的返回类型没有错误通道，直接使用 `?` 不合法。修订时需要同步给出完整改写示例：要么给函数增加兼容的错误返回类型，要么显式 `catch`。§5 新增的 `alloc_slice` 也应补同样的签名和错误传播规则。

#### M6. “同主版本归一”不符合 SemVer 的 `0.x` 兼容规则

位置：§5 `T-3` 汇总第 3 项。

SemVer 中 `0.x` 不能一概按同主版本兼容归一，例如 `^0.2.0` 不包含 `0.3.0`。建议改成：对同一全局包，在所有版本约束交集内解析单一兼容版本；不存在交集时保留不同 `pkg_id` 或报依赖解析错误。以“主版本相同”作为归一条件会把不兼容的 `0.x` 版本错误合并。

### 7.4 一致性与文字问题

1. §3.3 子议题 `3F` 仍要求审计 `[ffi].link`，但子议题 `3D` 已明确 `[ffi]` 不含 `link`，应删除该审计项；
2. 子议题 `3F` 发布产物遗漏 `GenericCtorFacts`，与子议题 `3A` 的四项元数据不一致；
3. 子议题 `3B` 的无清单模式只装载入口文件，P-13 则允许显式加载同目录导入模块，两者需统一；
4. §3.5 子议题 `5B` 的关联类型应回填 `next/01 §1.1`，不是讲自动合成能力的 `§1.2`；
5. §3.4 子议题 `4B` 所列擦除位置按现有分组实际是七类，不是六类，建议编号列全，避免测试漏项；
6. `E0905` 清理清单还应补上验收报告要求的对外文章和 `MEMORY.md` 同步。

### 7.5 建议处置顺序

1. **先修 B1、B2，再做一次针对性复验**；这两项分别关系能力安全和内存安全；
2. `T-2` / `T-3` 补齐效果与发布规则后，可以独立推进；包版本和 CMake 构建路线不必成为 `S1.4b` 的前置条件；
3. `T-4` / `T-5` 的方向可保留，但先补诊断码、移位定型和 Arena 完整示例；
4. 将 §6 的单一“大准出”拆成各议题可独立验收的门禁，避免一个未决项迫使全部修改跨切片堆积。

---

### 7.6 独立评审意见逐项修订记录（2026-10-31）

| 评审项 | 级别 | 修订落点与处置结论 |
| :---: | :---: | :--- |
| **`B1`** | 🔴 Blocker | **已修订（§3.2 方案 A、§5 `T-2`、`P-13` §2.4、`P-02` §5.3）**：彻底删除“未登记 `[ffi].<alias>` 默认 `effects = []`”的规则；规定任何 `import c "<header>" as <alias>` **必须在 `Tapestry.toml` 的 `[ffi].<alias>` 中显式登记**（纯计算 C 库显式写 `effects = []`），**缺失登记直接报 `E0514_INVALID_PACKAGE_MANIFEST`**；现有 `libm.sqrt` 等语料同步补齐显式 `[ffi]` 登记。 |
| **`B2`** | 🔴 Blocker | **已修订（§3.1 `K5`、§5 `T-1`）**：为每个闭包 `c` 登记 `mayWriteCaptures(c)`，在**闭包构造点**与**每次直接/间接调用点**均立即杀灭 `mayWriteCaptures(c)` 中变量的一切上下界及序列上界事实；调用未知目标的函数形参或字段回调时，保守杀灭当前函数内**所有曾被任何闭包以 `mut`/`own` 捕获的变量**之边界事实；新增反例 `b7`（闭包先于 `guard` 构造、在 `guard` 后调用）与 `b8`（闭包后于 `guard` 构造）。 |
| **`M1`** | 🟠 Major | **已修订（§3.3 `3F`、§5 `T-3`、`P-13` §2.4）**：将发布验真第 2 步拆分为两项独立判定：① `rederived(jni_abi_hash, FlowSummary, EffectSummary, GenericCtorFacts) == artifact(...)`；② `rederivedEffects ⊆ package.allow_effects`（真子集仅报 `W0403` 警告，不要求 `==`）。 |
| **`M2`** | 🟠 Major | **已修订（§3.2 `G-20`、§5 `T-2`）**：删除 `std.sync` 映射为能力授予标签 `{Lock}` 的表述，严格对齐 `core/04 §5.2` 的 5+1 能力标签模型（`IO`/`FileSystem`/`Net`/`Env`/`Process` + `Unsafe`）；`Lock` 保持为随并发回归的推导诊断事实。 |
| **`M3`** | 🟠 Major | **已修订（§3.2、§3.3 `3C`、§3.4 `4A`、§5）**：闭合全部诊断码分工：① 模块配对文件缺失或 `module` 头不一致归属 `E0501_WILDCARD_IMPORT_OR_UNPAIRED_MODULE`；② `.jn` 缺失实现或与 `.jni` 签名不一致归属 `E0104_MISSING_FUNCTION_IMPLEMENTATION`；③ `E0514` 锁定为方案 A1 `E0514_INVALID_PACKAGE_MANIFEST`（承载清单语法/字段非法、`[modules]` 路径缺失、以及 `import c` 缺失 `[ffi].<alias>` 登记）；④ 已知类型上未知字段/方法新增专属码 `E0339_UNKNOWN_MEMBER_OR_METHOD`。 |
| **`M4`** | 🟠 Major | **已修订（§3.5 `5C`、§5 `T-5`）**：移位运算 `a << b` / `a >> b` 将外层期望整数类型 $T$ 向下传播给左操作数 `a`，且当右操作数 `b` 含未定型整数字面量时将 $T$ 作为 `b` 的期望类型向下传播，并在 `b` 为编译期字面量常量时静态校验 $0 \le b < \text{bitwidth}(T)$（越界如 `1 << 64` 报 `E0313`）。 |
| **`M5`** | 🟠 Major | **已修订（§3.5 `5A`、§5 `T-5`）**：对齐 `next/04 §6.5` 默认 Arena 分配耗尽触发致命故障 `OUT_OF_MEMORY`（无 `! OutOfMemory` 可恢复错误通道）的既有规则，`BumpArena<'a>` 提供 `alloc_str(self, s: str) -> arena('a) str` 与 `alloc_slice<T>(self, s: []T) -> arena('a) []T`（无 `?`），`next/04 §4.3` 的 `intern_ident` 直接写 `return a.alloc_str(raw)` 即可通过类型检查。 |
| **`M6`** | 🟠 Major | **已修订（§5 `T-3`、`P-13` §2.6）**：将“同主版本归一”修正为“同一全局包在**所有 SemVer 兼容版本约束交集非空**时解析为单一兼容版本（如 `^0.2.0` 与 `^0.3.0` 交集为空，绝不合并）”。 |
| **§7.4 (1–6)** | 🟡 Minor | **已全部修订**：① `3F` 删除 `[ffi].link` 审计；② `3F` 补齐 `GenericCtorFacts` 四项元数据；③ `3B` 统一无清单模式可显式相对路径 `import` 同目录模块；④ `5B` 关联类型回填节号修正为 `next/01 §1.1`；⑤ `4B` 将 7 类 `dyn` 擦除位置逐一编号列全（`1..7`）；⑥ §4 `G-22` 补齐对外文章与 `MEMORY.md` 同步清理。 |
| **§7.5** | 🟡 流程 | **已采纳（§6）**：将 `S1.4b` 拆分为 4 个可独立验收、独立提交的子切片 `S1.4b-1`（`T-1`+`T-5`+`G-22`）、`S1.4b-2`（`T-4` 最小标准库+`E0339`+`dyn` 7 擦除位）、`S1.4b-3`（`T-3` 包与模块核心闭环）、`S1.4b-4`（`T-2` 跨包双门禁与 `[ffi]` 强制登记）。 |

---

## 8. 第二轮独立评审记录（评审意见，不是拍板结论）

> 本节评审修订后的专项计划、总计划 §8.7、P-13，以及局部抽取的 P-02 / P-03 / P-07。结论仅作为后续修订与裁定输入，不改变 §5 拍板状态，也不表示 §7.6 所述问题已经全部闭环。

### 8.1 总体结论

**本轮不通过，建议修订后复审。** 上一轮多数 Major 已有效修复，但 FFI 逃逸通道仍未完全关闭，新增的提案合入矩阵暴露了切片依赖倒置和范围扩大问题。当前不宜把状态标为“全部闭环、进入分片落地”。

### 8.2 Blocker

#### R2-B1. FFI 强制登记仍有两个可绕过或未定义的通道

位置：§3.2 方案 A 第 2 项；P-13 §2.4 第 3 项；P-02 §5.3 第 3 项。

1. **登记只核对别名，没有核对头文件**：源码写 `import c "curl/curl.h" as curl`，清单却写 `curl = { headers = ["math.h"], effects = [] }`，按现行文字仍可登记通过，实际 curl 调用被注入空权限。必须要求源码中的每个 `<header>` 都出现在该别名的 `headers` 中，并定义多余声明、重复别名和头文件不匹配的诊断；
2. **无清单脚本模式没有确定语义**：计划只说未登记的 `import c`“禁止通过 `mask [Unsafe]` 完全静默为纯函数”，没有规定究竟报什么错、注入什么标签，无法形成验收用例，也不能证明首轮 B1 已关闭。

建议统一为：有清单时缺少别名或头文件不匹配即报错；无清单时直接报 `E0505_UNDECLARED_FFI_IMPORT`，或者保守注入全部五种能力标签，使其不能通过默认空授权。`E0514` 只负责清单结构非法，源码缺少 FFI 声明优先使用已有的 `E0505`，避免一码承担过多来源。

#### R2-B2. `S1.4b-2` 与 `S1.4b-3` 的依赖顺序倒置

位置：§3.4 子议题 `4A`、§6 子切片表。

`S1.4b-2` 要求按 P-13 新包结构重建 `library/std/`，并打通 `package.ts` 对标准库的真实装载；但 P-13 的 `[modules]` 装载器和 `package.ts` 重构却排在后续 `S1.4b-3`。因此 `S1.4b-2` 不可能按当前顺序独立完成并验收。

建议二选一：先完成 `S1.4b-3` 的包根、`[modules]` 和配对装载核心，再建设最小标准库；或拆出独立的“最小包装载器”前置切片，标准库切片只消费该接口。不能继续保持当前的线性顺序。

### 8.3 Major

#### R2-M1. `alloc_slice` 越过了 next/04 明确保留的候选边界

位置：§3.5 子议题 `5A`、§5 `T-5`、§6.1 P-07 抽取项；next/04 §6.5 与附录 B 第 22 项。

现行 next/04 明确写着：`arena []T` 仅登记为候选，**“本轮不落地”**。计划却在处理 `str` 构造冲突时，一并拍板 `alloc_slice` 和 `arena('a) []T`，但没有关闭附录 B 第 22 项，也没有补齐布局、读取、子切片、品牌转换和生命期规则。

建议将 `alloc_slice` 移出 `S1.4b-1`，单独论证；若确要现在采纳，必须同步修订 §6.5、附录 B 第 22 项及相关公理触点。`alloc_slice_fill` 是否纳入也应明确，不能一边说抽取 P-07 对应章节，一边无说明地漏掉其中第三个 API。

#### R2-M2. P-03 中不存在计划声称要抽取的 Vec/String 方法表面

位置：§6.1 P-03 局部抽取项。

P-03 当前只有 `HashMap` / `HashSet` / `VecDeque`、`Eq` / `Hash`、`std.mem`、`try_reserve` / `try_push` 等可恢复分配 API；没有 `Vec.clear`、`reserve`、`truncate`、`remove`、`insert`，也没有计划所称的 `String` 基础修改方法。因此当前“从 P-03 局部抽取”的交付物没有来源。

应先把拟合入的方法签名、所有权和故障语义补进 P-03，或者明确这些是直接回填 `surface/03` 的新规则，不再声称来自 P-03。

#### R2-M3. 最小标准库的范围、实现底座和验收纪律均未闭合

位置：§3.4 子议题 `4A`、§6 `S1.4b-2`、§6.1 P-03 抽取项。

- `S1.4b-2` 包含 `std.mem`，但 §6.1 又说 `std.mem` 留待后续；
- 包含 `std.sync`、`std.fiber`，其语义属于后续并发阶段；
- 没有说明在 `raw T`、完整 FFI 和原生后端尚未落地时，`Vec`、`String`、IO、FS、Net 等 `.jn` 实现依靠什么内建原语完成；
- 准出只有 `jenny check`，遗漏了项目要求的标准库 Checklist 闭环和 `std-check`。

建议把本切片限定为当前编译器真正能执行的预导入核心表面，明确“白盒实现 / 编译器内建”的边界；后续阶段模块只保留规划，不提前纳入“全量通过”的验收分母。

#### R2-M4. 子模块默认可见性在计划与 P-13 中相反

位置：§3.3 子议题 `3C`；P-13 §2.2 可见性表。

计划写 `vis="pub"` 为默认；P-13 表格则写 `vis="pkg"` 为“子模块默认”。这会直接改变省略 `vis` 时 API 是否对外暴露。建议明确区分根模块与子模块的缺省规则，并让所有示例和 Schema 保持一致。从最小暴露原则看，子模块默认 `pkg` 更稳妥，但需正式裁定。

#### R2-M5. 本地路径包可能发生 `pkg_id` 碰撞

位置：P-13 §2.5。

`pkg_id` 仅由 `(@scope/name, version)` 派生，但 Schema 同时允许本地短名和路径依赖。两个不同路径包可以都叫 `json`、版本都为 `0.1.0`，即使本地导入别名不同，仍会获得相同 `pkg_id`，破坏类型身份和符号隔离。

建议注册包使用全局名和版本，路径包额外纳入规范化包来源标识或内容哈希；增加“两个同短名、同版本、不同路径依赖”的反例。

#### R2-M6. “全量合入 P-13”与验收覆盖不匹配

位置：§6 `S1.4b-3` / `S1.4b-4`、§6.1 P-13 合入范围。

P-13 还包含包名与 `pkg_id`、SemVer 解析和 `Tapestry.lock`、发布验真、CMake 构建解耦，但两个子切片的准出没有这些项目的测试或交付物；也缺少 `pub import`、高阶回调、A→B→C 传递授权、库包独立检查等关键场景。

应收窄为“仅合入包根、模块、三平面和能力门禁”，将版本、注册表和 CMake 留到对应阶段；否则必须补齐每项的验收矩阵，不能以文档合入代替闭环。

#### R2-M7. 最终裁定出现未定义的 K6

位置：§5 `T-1` 汇总。

§5 突然写成“规则 B（K1–K6）”，新增“函数内只读形参定界不可证（K6）”，但 §3.1 只有 K1–K5，§6 的实现和验收也只覆盖 K5。该规则没有定义、反例或实现依据。应删除 K6，或在 §3.1 补齐其形式化规则、健全性论证及对应测试。L0 汇总表不能包含正文未论证的规则。

#### R2-M8. 发布验真使用了未登记诊断码

位置：§3.3 子议题 `3F` 第 2 步、§6.2 诊断码修订清单。

`E0401`、`E0405`、`W0403_UNUSED_EFFECT_GRANT` 未出现在当前诊断码注册表，也未列入 §6.2 的注册表修订清单。需要先登记并说明为什么能力越界不沿用 `E0204`；同时明确这些是编译器诊断、发布工具诊断还是 Registry 服务错误，避免把外部服务状态混入语言诊断码。

### 8.4 Minor

1. P-07 的 Arena 方案实际位于 **§3.2**，不是计划所写的“仅抽取 §4”；
2. next/04 的主要触点是 §0.1 第 43 条、§6.5 和附录 B 第 22 项，不只是计划列出的 §2.4 / §4.3；
3. `E0315_UNKNOWN_STRUCT_FIELD`、`E0711_UNPROVEN_BOUNDS_CHECK` 等名称与当前注册表不一致，应按真值源统一；
4. §3.1 的回测登记仍只写 `b1`–`b6`，应包含 `b7` / `b8`；
5. 四项元数据不是都只从 `.jn` 重推；`jni_abi_hash` 来自 `.jni`，应写成从配对源码重推；
6. P-13 还需规定版本交集内选择哪个版本，例如“选择最高可用版本”，否则首次解析结果可能随仓库状态变化；
7. 无清单模式的“相对路径 `import`”若引入新语法，需把 next/00 加入修订清单；若只是模块解析规则，应避免使用容易误解的“相对路径”表述。

### 8.5 建议处置顺序

1. 先关闭 R2-B1 的 FFI 规则缺口，并修正 R2-B2 的切片依赖顺序；
2. 将 `alloc_slice`、SemVer / Registry / CMake 从当前门禁中剥离，或分别补足论证和验收；
3. 收窄最小标准库范围，明确内建实现底座和 `std-check` 准出；
4. 统一 P-13 的默认可见性与 `pkg_id` 规则；
5. 清理 K6、诊断码和章节引用后，再进行一次针对性复审。

本轮仅做文档与规范评审，未修改实现，也未运行编译器测试。

---

### 8.6 第二轮独立评审意见逐项修订记录（2026-10-31）

| 评审项 | 级别 | 修订落点与处置结论 |
| :---: | :---: | :--- |
| **`R2-B1`** | 🔴 Blocker | **已修订（§3.2 方案 A、§5 `T-2`、§6.2、`P-13` §2.4、`P-02` §5.3）**：① 启用 `next/08` 既有码 **`E0505_UNDECLARED_FFI_IMPORT`**：源码 `import c "<header>" as <alias>` 同时核对 `<alias>` 已在 `Tapestry.toml` `[ffi].<alias>` 登记 **且** `"<header>"` 精确出现在 `[ffi].<alias>.headers` 中；缺失 `Tapestry.toml`（无清单模式）、缺失 `[ffi].<alias>` 登记或 `<header>` 不在 `[ffi].<alias>.headers` 中，均直接报 **`E0505_UNDECLARED_FFI_IMPORT`**；② **`E0514_INVALID_PACKAGE_MANIFEST`** 专责清单 Schema/字段非法、`[modules]` 路径缺失、以及 `[ffi]` 中声明了重複别名/空 `headers`/源码未使用的冗余 `[ffi]` 条目/冗余 `headers` 项。 |
| **`R2-B2`** | 🔴 Blocker | **已修订（§3.4 `4A`、§6 子切片表、总计划 §4.2 / §8.7）**：对调 `S1.4b-2` 与 `S1.4b-3` 的实施顺序——**`S1.4b-2` 先落地 `T-3` 包与模块系统核心闭环**（`Tapestry.toml` 包根向上查找、`[modules]` 索引、`package.ts` 重构与跨模块 `FlowImpl`），**`S1.4b-3` 再基于新 `package.ts` 装载器落地 `T-4` 最小化标准库 `library/std/`、`E0339` 与 `dyn` 7 类擦除位置**，彻底消除切片间依赖倒置。 |
| **`R2-M1`** | 🟠 Major | **已修订（§3.5 `5A`、§5 `T-5`、§6 `S1.4b-1`、§6.1 `P-07`）**：严守 `next/04 §6.5` 与附录 B 第 22 项“候选，本轮不落地”的边界，将 `alloc_slice` / `alloc_slice_fill` 及 `arena('a) []T` 移出 `S1.4b-1`（留待阶段 2 `S2.3` 随附录 B 第 22 项专项论证）；`S1.4b-1` 仅从 `P-07 §3.2` 抽取 `BumpArena<'a>.alloc_str(self, s: str) -> arena('a) str` 回填 `next/04 §0.1 #43`、`§2.4`、`§4.3`、`§6.5`。 |
| **`R2-M2`** | 🟠 Major | **已修订（§3.4 `4A`、§5 `T-4`、§6.1）**：将 `P-03` 从 `S1.4b` 抽取表中移出（归入阶段 2 后扩展列表）；在 §3.4 `4A` 中直接列明回填 `surface/03` 的 `Vec<T>`（`clear`/`reserve`/`truncate`/`remove`/`insert`/`is_empty`）与 `String`（`clear`/`reserve`/`truncate`/`is_empty`）完整方法签名、所有权要求与越界故障语义（`INDEX_OUT_OF_BOUNDS`）。 |
| **`R2-M3`** | 🟠 Major | **已修订（§3.2 `G-20`、§3.4 `4A`、§5 `T-4`、§6 `S1.4b-3`）**：① 收窄阶段 1 最小标准库范围为当前可验证的预导入核心（`Option`/`Result`/`Vec`/`String`/`Clone`）与 5+1 能力门面模块（`std.io`/`fs`/`net`/`env`/`process`）+ `std.math`（不含 `std.mem`/`sync`/`fiber`）；② 明确实现底座：在阶段 4 `raw T` 与原生后端落地前，最小 `std` 的 `.jn` 实现体调用编译器/运行时白名单内建原语（`__jn_std_*`），由 `jrt` 提供确定性语义模型；③ 将 `library/std/CHECKLIST.md` 四阶闭环与 `jenny check` + `jenny run --all` 纳入 `S1.4b-3` 准出门禁。 |
| **`R2-M4`** | 🟠 Major | **已修订（§3.3 `3B` & `3C`、§5 `T-3`、`P-13` §2.2）**：统一两级可见性缺省规则——**包根模块**默认 `vis = "pub"`；`[modules]` 表中声明的**子模块**省略 `vis` 时默认 **`vis = "pkg"`**（包内私有，遵循最小暴露原则），对外公开子模块须显式写 `vis = "pub"`。 |
| **`R2-M5`** | 🟠 Major | **已修订（§5 `T-3`、`P-13` §2.5）**：区分包来源派生 `pkg_id`——公共仓库包由 `hash("registry", "@scope/name", version)` 派生；本地路径依赖包由 **`hash("path", canonical_pkg_root_path, name, version)`** 派生，并在 `S1.4b-2` 验收矩阵中增加“两个同短名 `json`、同版本 `0.1.0`、不同本地路径依赖并存”的正反例测试。 |
| **`R2-M6`** | 🟠 Major | **已修订（§6 `S1.4b-2` / `S1.4b-4`、§6.1 `P-13`、`P-13` 导言）**：明确划分 `P-13` 的**阶段 1 编译器核心范围**（包根向上查找、无清单模式、`[modules]` 与 `vis`、三平面四项元数据、跨模块 `FlowImpl`/`FlowContract`、`pkg_id` 隔离、全包 `allow_effects`、跨包双门禁、`[ffi]` 强制登记 `E0505`/`E0514`）与**阶段 4 工具链规范范围**（公共 Registry 发布流、SemVer 多版本解析与 `Tapestry.lock` 生成器、CMake 构建驱动与远期 `jndylib` ABI）；同时在 `S1.4b-2` / `S1.4b-4` 准出标准中补齐 `pub import` 重导出、高阶回调不污染纯库、`A -> B -> C` 传递授权、库包独立 `jenny check` 及无清单/头文件不匹配 `E0505` 的完整验收用例矩阵。 |
| **`R2-M7`** | 🟠 Major | **已修订（§5 `T-1`）**：删除 §5 `T-1` 汇总表中未定义的 `K6`，严格与 §3.1 正文及 `S1.4b-1` 实现范围保持 `K1`–`K5` 一致。 |
| **`R2-M8`** | 🟠 Major | **已修订（§3.3 `3F`）**：移除未登记的 `E0401`/`E0405`/`W0403`；源码与产物元数据不一致属构建工具链篡改拒绝（非语言诊断码），重推导效果越过 `[package].allow_effects` 直接复用既有现行码 **`E0204_EFFECT_GRANT_VIOLATION`**，真子集保持静默合法。 |
| **§8.4 (1–7)** | 🟡 Minor | **已全部修订**：① `P-07` 引用章节修正为 **§3.2**；② `next/04` 修订触点补齐 **§0.1 #43、§2.4、§4.3、§6.5**；③ 诊断码符号名严格对齐 `next/08` 真值源（`E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE`、`E0711_UNPROVEN_BOUNDS_CONTAINMENT`、`E0505_UNDECLARED_FFI_IMPORT`）；④ §3.1 回测范围更新为 `b1`–`b8`；⑤ `3F` 明确 `jni_abi_hash` 从 `.jni` 重推、其余三项从配对 `.jni + .jn` 重推；⑥ `P-13` §2.6 明确兼容交集非空时确定性选择满足交集的**最高可用版本**；⑦ `3B` 去除“相对路径 `import`”歧义措辞，明确源码仍使用 `next/00` 标准 `import <mod>` 语法，仅模块解析器在无清单时定位于入口文件同目录。 |

