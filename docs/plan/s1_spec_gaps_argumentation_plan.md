# 阶段 1（S1.1–S1.4）规范缺口集中论证与回填计划（S1.4b 门禁切片）

> **状态**：**已拍板，待独立评审**（2026-10-30 立项并完成 `T-1`～`T-5` 全部议题论证与结论填写；作为 [`next_full_implementation_plan.md`](./next_full_implementation_plan.md) 中紧接 `S1.4` 之后的强制门禁切片 **`S1.4b`**，待用户完成本轮独立评审后执行规范同批回填与编译器实现落地）
> **关联台账**：[`spec_gap_ledger.md`](./spec_gap_ledger.md)（`G-01`–`G-28`）
> **专项设计提案**：[`../design/specs/proposal/package_and_module_system_proposal.md`](../design/specs/proposal/package_and_module_system_proposal.md)（**P-13**，对应议题 `T-2` & `T-3`）
> **前置输入**：
> - [`next_full_implementation_plan.md`](./next_full_implementation_plan.md) §7、§8.1–§8.6；
> - 阶段 1 验收报告：[`2026-10-30_s1_1_acceptance.md`](../tests/2026-10-30_s1_1_acceptance.md)、[`2026-10-30_s1_2_acceptance.md`](../tests/2026-10-30_s1_2_acceptance.md)、[`2026-10-30_s1_3_static_acceptance.md`](../tests/2026-10-30_s1_3_static_acceptance.md)、[`2026-10-30_s1_3_jrt_acceptance.md`](../tests/2026-10-30_s1_3_jrt_acceptance.md)、[`2026-10-30_s1_4_acceptance.md`](../tests/2026-10-30_s1_4_acceptance.md)。

---

## 1. 背景与目标

在 `next/` 规范全量实现计划（M2b–M6）的阶段 1（`S1.1`–`S1.4`）推进过程中，通过“静态检查器实现 + `jrt` 伴随式运行期验证 + 独立验收对抗探针”，累计暴露并登记了 **26 项规范缺口（`G-01`–`G-26`）** 及若干跨切片边角问题：

1. **已裁定并回填（15 项）**：`G-01`、`G-02`、`G-06`–`G-12`、`G-15`、`G-17`–`G-19`、`G-21`（基础定义）；
2. **已裁定、待在对应切片落地（4 项）**：`G-03`（`block_on` 签名 → `S3.3`）、`G-04`（`E0706` 退役 → `S3.4`）、`G-05`（示例块拆分 → 各卷升格切片）、`G-22`（`E0905` 退役移交 code review → 并入本切片同批清理）；
3. **处于“暂行（实现自拟）”或“待裁定”状态、需深入论证并回填规范的议题（7 项台账 + 4 项验收衍生缺口）**：集中分布于 **五大核心议题（`T-1`～`T-5`）**。

遵循 [`AGENTS.md`](../../AGENTS.md) §3.2 第 1 条（“隐式可以，规则必须写全”）与 §3.3（“提案 → 拍板 → 同批落地 → 验收”），本计划将上述未决与暂行议题系统整理为五项专题论证单，明确反例推导链、A/B/C 三角取舍、候选方案与受影响规范触点，作为 **`S1.4b` 门禁切片** 的执行依据。

---

## 2. 五大核心论证议题总览

| 议题编号 | 关联台账 / 验收项 | 规范层级 | 核心问题简述 | 触及规范卷 | 阻塞范围 |
| :---: | :--- | :---: | :--- | :--- | :--- |
| **`T-1`** | `G-23`<br>（S1.4 验收 B1 / B1′） | **L0 安全公理** | `BoundsProver`（`core/04 §5.3`）只写了区间事实的建立与沿赋值传播，未写**事实何时失效（Kill）**及**循环单调步进不回绕引理** | [`core/04 §5.3`](../design/specs/core/04_errors_and_effects.md) | `S1.5` 阶段 1 复验 |
| **`T-2`** | `G-14`、`G-20`、`G-26`<br>（S1.4 验收 B2 / R3） | **L0 / L1 边界** | 跨包效果并入 vs 依赖边核对、依赖库单独 `jenny check` 时的根包授予死锁（`E0204` vs `E0514`）、标准库模块能力标签来源 | [`surface/02 §4`](../design/specs/surface/02_modules_and_blueprint.md)、[`core/04 §5.2`](../design/specs/core/04_errors_and_effects.md)、[`surface/03`](../design/specs/surface/03_stdlib_surface.md)、[`next/08`](../design/specs/next/08_diagnostics_registry.md) | `S1.5`（含 `next/01` `E0506` 跨包上限） |
| **`T-3`** | `G-21`、`G-25`、`G-27`、`G-28`、`S1.4 M6` | **L1 模块与包体系** | **包与模块规范（`surface/02`）系统性补全（6 大子项 `3A`–`3F`）**：<br>• `3A`（`G-27`）：三平面架构与编译产物派生元数据（`FlowImpl`、`EffectSummary`、`W0202`）及跨模块打通<br>• `3B`（`G-21`/`G-25`/`M6`）：包根（`Tapestry.toml`/`pkg.jni`）vs 子模块门面（`mod.jni`）、向上查找与无清单退化<br>• `3C`（`G-28`①）：`module a.b` 逻辑路径与物理目录映射、`.jni`/`.jn` 配对一致性<br>• `3D`（`G-28`②）：`Tapestry.toml` 完整 Schema 与传递依赖（`A→B→C`）能力授权<br>• `3E`（`G-28`③④）：高阶回调跨包能力归属、`pub import` 重导出类型时 `impl` 方法伴随可见性<br>• `3F`（`G-28`⑤）：包发布/入库产物结构与四步发布验真闭环 | [`surface/02`](../design/specs/surface/02_modules_and_blueprint.md)、[`core/03 §3.6`](../design/specs/core/03_views_and_origin.md) | `S1.5` 阶段 1 复验 |
| **`T-4`** | `G-24`、`S1.3 B3 / M5` | **L0 借用与擦除** | 已知具体类型上调用未知方法（如 `Vec.clear`）静默放行致漏报 `E0202`；`dyn` / `mut dyn` 六类擦除位与独占借用双向拦截规则回填 | [`surface/01 §7`](../design/specs/surface/01_syntax_and_control_flow.md)、[`surface/03`](../design/specs/surface/03_stdlib_surface.md)、[`core/03 §3.1`](../design/specs/core/03_views_and_origin.md)、[`next/01 §1.5 / §4.3`](../design/specs/next/01_traits_and_generics.md) | `S1.5`（`next/01` 升格） |
| **`T-5`** | `G-13`（`S1-8`）、`G-16`（`S1-10`）、二元字面量定型 | **L1 类型与文法** | `new arena(a) str { raw }` 与 `E0315`（`str` 不可构造）冲突；`Self.Item` / `T.Item` 投影归一规则回填正文；同质二元运算期望类型向下传播 | [`core/01 §1.1–§1.2`](../design/specs/core/01_types.md)、[`next/01 §1.2`](../design/specs/next/01_traits_and_generics.md)、[`next/04 §4`](../design/specs/next/04_arena.md) | `S1.5`（`next/01` 升格）与 `S2.3`（Arena） |

---

## 3. 逐项深度论证与候选方案

### 3.1 议题 `T-1`（`G-23`，L0 安全公理）：`BoundsProver` 事实失效封闭规则与循环单调步进引理

#### 1. 问题暴露与反例推导链

[`core/04 §5.3`](../design/specs/core/04_errors_and_effects.md) 规定：`uncheck(seq1, seq2) { ... }` 免检围栏要求编译期静态证明围栏内每一次 `seq[idx]` 满足 $0 \le \text{idx} < \text{seq.len}()$，证明失败报 `E0711_UNPROVEN_BOUNDS_CHECK` 且**绝不回退为运行期边界检查**。然而，现行条文仅定义了两类事实生成公理（`guard` / 分支前缀支配、紧邻 `for i in 0..seq.len()` 循环范围）与“沿不可变绑定或局部赋值传播”，**完全未规定已建立的上下界事实在何种操作下失效（Kill）**。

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
- **`b6`（整绑定覆写更换底层序列）**：`guard i >= 0 && i < xs.len() else { return }; xs = empty_vec; uncheck(xs) { xs[i] }` —— `xs` 被整体重绑定为更短的新容器。

#### 2. 拟回填 `core/04 §5.3` 的 L0 封闭规则（5 类失效规则 + 围栏内冻结 + 循环单调引理）

为使 `core/04 §5.3` 成为推理规则自洽封闭的 L0 条文，拟补入以下三部分形式化规则：

1. **规则 A（`uncheck(seq_1, ..., seq_k)` 围栏内序列结构与绑定冻结）**：
   - 在 `uncheck(seq_1, ..., seq_k) { B }` 词法块 `B` 内，所有列出的序列绑定 `seq_m` 处于**结构冻结态**（同 `for` 遍历容器冻结）：禁止对 `seq_m` 执行任何可变借用（`mut` 方法调用如 `push` / `pop` / `clear` / `remove` / `insert`）、`own` 移交、`drop` 或整绑定重赋值 `seq_m = ...`，违者报 `E0202_MUTATE_WHILE_BORROWED`。
2. **规则 B（区间事实的五类封闭失效 Kill 规则）**：
   - **K1（下标或边界变量直接改写）**：对变量 `x` 的任何赋值（`x = e`、`x += e` 等）、对其取 `mut` 借用或 `own` 移交，立即使所有以 `x` 为主语的下界事实（`x >= c`）与上界事实（`x < y.len()`）失效，同时使所有以 `x` 为参照端的其他变量事实失效（除非本次赋值本身符合规则 C 的单调递增或常量传播产生新事实）；
   - **K2（序列容器结构修改与整绑定覆写）**：在 `uncheck` 围栏外，若对序列变量 `seq` 执行整绑定重赋值（`seq = e`）、`own` 移交，或调用任何 `mut self` 方法，立即使所有以 `seq.len()` 为上界参照端的事实（`_* < seq.len()`）失效；
   - **K3（条件分支合流 $\varphi$-Kill）**：`if` / `match` 分支内建立的局部区间事实不出该分支块；若某分支内存在对 `x` 或 `seq` 的 K1/K2 写入，则在该控制流合流点之后，`x` 或 `seq.len()` 在进入分支前建立的旧事实一律失效（除非全部分支均重新建立同一事实）；
   - **K4（循环体回边先验失效）**：进入 `while` / `for` 循环体前，必须先对循环体（含嵌套块）做一次语法写入扫描（Write Set Scan）。凡在循环体内任一路径出现 K2 写入的序列 `seq`，其循环前上界事实在循环入口即失效；凡在循环体内出现 K1 写入的变量 `x`，除满足规则 C 的单调步进方向外，其循环前上下界事实在循环入口即失效（且循环条件为 `x` 新建单侧边界时，严禁复活已被回边墓碑杀死的另一侧边界）；
   - **K5（跨闭包与跨函数边界隔离）**：局部区间事实不跨闭包体或局部函数边界继承。
3. **规则 C（循环单调步进方向性保留与 `i64` 不回绕引理）**：
   - 若循环体内对整数索引变量 `i: i64` 的**全部**写入均形如 `i = i + C` 或 `i += C`（其中 `C` 为编译期已知正整数常量 $C > 0$，且无任何对 `i` 的 `mut` 借用或其他赋值），则回边仅使 `i` 的**上界事实**（`i < seq.len()`）失效，而循环前已建立的**下界事实**（`i >= 0`）在各轮迭代中持续保持有效（从而支持经典的 `var i: i64 = 0; while i < xs.len() { uncheck(xs) { xs[i] }; i += 1 }`）；
   - **L0 健全性引理（防算术溢出回绕）**：为何 $i \ge 0$ 在经过任意次 $i \leftarrow i + C \ (C > 0)$ 后不会因 `i64` 有符号溢出回绕为负数而突破下界？依据 [`core/01 §1.3`](../design/specs/core/01_types.md)，Jenny 的整数 `+` / `+=` 在开发与发布构建下均为**确定性溢出故障（`INTEGER_OVERFLOW`）**（回绕运算必须显式调用 `wrapping_add`，而 `wrapping_add` 属于普通方法调用，按 K1 全杀上下界）。因此一旦 $i + C > \text{i64::MAX}$，求值在赋值语句处即刻触发故障终止，绝无可能携带负数回绕值进入下一轮迭代的 `uncheck` 访问。对称地，若全部写入均为 `i = i - C` / `i -= C`（$C > 0$），则只保留上界事实、杀死下界事实。

#### 3. A/B/C 三角取舍与建议
- **取舍**：完全保持 **B（L0 静态 100% 健全）**，同时通过规则 C 保留经典 `while i < xs.len() { ...; i += 1 }` 的 **A（低标注心智负担）**，无需引入 SMT 求解器。
- **建议**：**采纳上述规则 A + B + C**，完整回填至 [`core/04 §5.3`](../design/specs/core/04_errors_and_effects.md)，并将 `b1`–`b6` 登记入回测清单 §3。

---

### 3.2 议题 `T-2`（`G-14` + `G-20` + `G-26`，模块与包能力模型）：跨包效果传播、依赖库单独检查与标准库原语效果源

#### 1. 问题暴露：三处规则交织引发的结构性矛盾

在 [`surface/02 §4`](../design/specs/surface/02_modules_and_blueprint.md) 与 [`core/04 §5.2`](../design/specs/core/04_errors_and_effects.md) 的现行实现中，存在三处紧密耦合的缺口：

1. **`G-26`（库包单独检查 vs 被依赖检查的角色死锁）**：
   - 按计划 §7 F7 裁定，“只有根包可以在 `Tapestry.toml` 中写 `[package] allow_effects = [...]`，非根包（位于 `lib/` 等被依赖位置）若写 `[package]` 表则报 `E0514_NON_ROOT_PACKAGE_TABLE`”；同时，无 `[package] allow_effects` 时缺省授予为空集 `{}`。
   - **矛盾现象**：假设有一个合法的日志库包 `lib/logger`，其内部调用了 `std.io`（产生 `IO` 能力标签）。
     - 若 `lib/logger/Tapestry.toml` **不写** `[package] allow_effects = ["IO"]`：当开发者或 CI 单独检查该库（`jenny check lib/logger/pkg.jni`）时，`lib/logger` 成为本次调用的入口包，因其缺省授予为 `{}`，立刻报 `E0204` 失败！
     - 若 `lib/logger/Tapestry.toml` **写了** `[package] allow_effects = ["IO"]`：当主程序 `app` 依赖 `lib/logger` 并运行 `jenny check app/main.jn` 时，`lib/logger` 作为非根包被装载，立刻因含有 `[package]` 表报 `E0514` 失败！
   - 此外，[`next/01 §1.4`](../design/specs/next/01_traits_and_generics.md) 的 `E0506_IMPL_EFFECT_EXCEEDS_TRAIT` 定义为“跨包 `impl` 的推导能力标签不得超出 **trait 声明所在包** 的 `allow_effects` 上限”——如果非根库包根本不允许写 `[package] allow_effects`，那么定义在库包中的 trait 其声明包 `allow_effects` 从何而来？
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

- **方案 A（推荐：每个包用 `[package] allow_effects` 声明本包能力上限 + `[ffi]` 声明原生库及经审计权限 + 调用方 `[dependencies]` 双重门禁）**：
  1. **废止“非根包禁写 `[package]`”禁令（退役或重定 `E0514`）**：任何包（无论是可执行根包还是 `lib/` 依赖库包）均可在其 `Tapestry.toml` 中编写 `[package] allow_effects = [...]`（缺省为 `[]`），语义统一为**“本包自身源码及传递调用所允许触及的能力上限（Self Capability Ceiling）”**。
     - 当单独运行 `jenny check lib/logger/pkg.jni` 时，按 `lib/logger/Tapestry.toml` 的 `[package] allow_effects` 校验，完美支持库包独立检查；
     - 当检查 [`next/01`](../design/specs/next/01_traits_and_generics.md) 的 `E0506`（跨包 `impl` 不得超出 trait 声明包能力上限）时，直接读取 trait 所属包的 `[package] allow_effects`，概念完全自洽！
  2. **原生 C 库与系统 API 的平台无关权限声明（`[ffi]` 表 + 公共库入库 AI/人工审计，构建配置彻底剥离）**：
     - 凡使用 `import c "<header_name>" as <alias>` 链接原生 C 库或系统 API 的包，源码中仅声明头文件/接口名，而在其 `Tapestry.toml` 的 `[ffi]` 表中**仅声明平台无关的逻辑头文件与经审计确认的实际能力标签（`effects`）**（具体的平台库名映射与静态/动态链接方式属于平台相关的工程构建职责，从 `Tapestry.toml` 剥离并交由独立构建机制承载）：
       ```toml
       [package]
       name = "@acme/http_client"
       version = "0.1.0"
       allow_effects = ["Net"]

       [ffi]
       # 键对应源码中 import c "..." as <alias> 的别名
       # 包进入公共库 / Code Review 时，由 AI + 人工审计其绑定的 C 库与系统 API，核准实际权限
       zlib = { headers = ["zlib.h"], effects = [] }           # 纯计算库：无外部 OS 权限
       curl = { headers = ["curl/curl.h"], effects = ["Net"] } # 网络库：触及 Net 权限
       ```
     - *(注：反向导出 C ABI——即 `@export_c`、`staticlib`/`cdylib` 产物与 `.h` 自动生成——已同步补入阶段 4 提案 [`c_ffi_and_domain_boundary_completion_proposal.md`](../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) §5.3 & §6。)*
     - **编译器推导规则（简单、确定、零启发式误判）**：
       - 在 Jenny 函数体内调用 `alias.fn(...)` 时：
         1. `Unsafe` 仍代表“裸 C 调用点 / 裸指针内存安全义务”，必须由包作者在内部用 `mask [Unsafe] { ... }` 显式圈定消解（未圈定则报 `E0204` 缺 `Unsafe`）；
         2. **同时**，编译器直接读取该包 `Tapestry.toml` `[ffi]` 表中为 `<alias>` 声明的 `effects` 集合（如 `curl` 的 `["Net"]`），将其作为**不可被 `mask [Unsafe]` 抹除的真实语义能力标签**注入当前函数的推导集，并沿调用链向上传播！
         3. 若本地单文件或测试中未配置 `[ffi].<alias>` 条目，默认 `effects = []`（保持与现有 `E0204-P2` `libm.sqrt` 语料完全兼容）；而在包发布/入公共库审计流程中，要求所有 `import c` 别名均须在 `[ffi]` 中显式登记并接受 AI/人工权限核准。
  3. **双重门禁（Self Ceiling + Dependency Grant）**：
     - 当包 `P` 依赖包 `D`（在 `P` 的 `Tapestry.toml` 中声明 `[dependencies] D = { ..., allow_effects = G_D }`）时：
       - **门禁 1（依赖边授予核对）**：`P` 调用 `D` 所触及的能力标签集合（含 `D` 经 `[ffi]` 桥接出的能力标签）必须满足 $\subseteq G_D$，否则在 `P` 的引入/调用处报 `E0204`；
       - **门禁 2（传递并入调用方）**：被调用方的能力标签**传递并入** `P` 的调用函数推导集，最终受 `P` 自身的 `[package] allow_effects` 约束，使根包 `[package] allow_effects` 始终成为全程序真实权限的总清单。
  4. **`E0514` 的去向**：
     - 选项 A1：将 `E0514` 改义为“`Tapestry.toml` 清单格式或字段非法”；
     - 选项 A2：直接退役 `E0514`（因其系 S1.4 首轮修复时临时登记的码，尚未对外发布）。

- **方案 B（维持 `[package]` 仅限根包，通过“无 `[package]` 的库包单独检查时豁免根包核对”绕开 `G-26`）**：
  - 保留 `E0514`（非根包禁写 `[package]`）；规定当 `jenny check` 的入口包没有 `[package]` 表、只有 `[dependencies]` 表时，将其视为“纯库包”，只校验其对 `[dependencies]`（如 `std`）的引入点授予，不校验包级总上限。
  - **缺陷**：① 根包若漏写 `[package]` 会被误判为纯库包从而静默跳过根包检查（正是 S1.4 首轮验收 B2 指出过的漏洞！）；② 库包无法表达自身的 `allow_effects` 上限，导致 `next/01` `E0506` 中“trait 声明包的 `allow_effects` 上限”在库包未调用 `std` 时无法声明。

- **针对 `G-20`（标准库能力标签来源）的统一收口**：
  - 标准库 `std` 与上述第三方原生封装包遵循同一逻辑：在 [`core/04 §5.2`](../design/specs/core/04_errors_and_effects.md) 与 [`surface/03 §1`](../design/specs/surface/03_stdlib_surface.md) 中明文给出**标准库模块经审计的固定能力标签映射表**（`std.io` → `{IO}`、`std.fs` → `{FileSystem}`、`std.net` → `{Net}`、`std.env` → `{Env}`、`std.process` → `{Process}`、`std.sync` 锁获取 → `{Lock}`，其余纯内存计算模块 `std.math`/`std.fmt`/`std.collections`/`std.mem` → `{}`）。

---

### 3.3 议题 `T-3`（`G-21` + `G-25` + `G-27` + `G-28` + `S1.4 M6`）：包与模块系统规范（`surface/02`）深度论证与补全

> **专项设计提案（含 5 个完整场景示例）**：[`../design/specs/proposal/package_and_module_system_proposal.md`](../design/specs/proposal/package_and_module_system_proposal.md)（**P-13**）

现行 [`surface/02_modules_and_blueprint.md`](../design/specs/surface/02_modules_and_blueprint.md) 从 v2.0 第 09、12 两卷浓缩而来时，§4（包管理与能力授予边界）被压缩到了仅约 20 行摘要，且保留了包与模块脱节的双轨机制（目录启发式扫描 `pkg.jni` / `mod.jni` vs 清单文件 `Tapestry.toml`），导致**编译产物元数据（如 `FlowImpl`）、包根与子模块边界、逻辑与物理路径映射、`Tapestry.toml` 完整 Schema、跨包重导出与发布验真**等六大核心机制缺失或未打通。本节将其拆解为 **`3A`～`3F` 六个子议题**逐一论证，并在提案 [`P-13`](../design/specs/proposal/package_and_module_system_proposal.md) 中给出完整方案与 5 个端到端场景示例：

---

#### 子议题 `3A`（`G-27`）：三平面架构、编译产物派生元数据（`FlowImpl` / `EffectSummary`）与跨模块打通

1. **问题暴露（规范断层 + 编译器跨模块未打通）**：
   - 在 [`core/03 §3.6`](../design/specs/core/03_views_and_origin.md) 与 [`core/04 §5.1`](../design/specs/core/04_errors_and_effects.md) 中规定：函数的精确视图流摘要 `FlowImpl(f)` 与效果推导集 `EffectSummary(f)` **不回写进 `.jni` 蓝图（保持 `.jni` 零机器生成物污染），而是随“模块编译产物”产出**；跨模块直接调用时优先使用被调方的 `FlowImpl`，相邻构建边集扩大时报 `W0202_FLOW_IMPL_WIDENED`；
   - **规范缺口**：作为模块与包规范主卷的 [`surface/02`](../design/specs/surface/02_modules_and_blueprint.md) 全卷只讲了 `.jni` 与 `.jn` 两个源码平面，**完全未定义“第三平面：模块编译产物元数据（Module Artifact Metadata）”**，附录 A 也漏列了 `W0202`；
   - **实现断层**：M2（`C3.5`）在 `ownership_checker.ts` 与 `flow_summary.ts` 中只实现了**单文件内部**的 `FlowImpl` 推导与序列化；`S1.4` 引入多模块装载 `pkg = loadPackage(file)` 后，[`sema/check.ts`](../../compiler/src/sema/check.ts) 第 52 行调用 `checkOwnership(desugarModule(file))` 时**未传入 `pkg` 中被导入模块的 `.jni` 签名（`FlowContract`）与 `.jn` 推导出的 `FlowImpl`**，导致跨模块调用函数时视图逃逸与借用冻结检查沦为盲区！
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
2. **拟回填 `surface/02 §4` 的统一规则（详见 [`P-13`](../design/specs/proposal/package_and_module_system_proposal.md) §2）**：
   - **规则 1（`Tapestry.toml` 是包的唯一物理根边界，裁撤 `pkg.jni`）**：
     - **`Tapestry.toml`** 是定义一个包的**唯一物理边界标志**；从 `dirname(entryFile)` 向上逐级查找最近的含 `Tapestry.toml` 的目录作为 `rootDir`；
     - 彻底**裁撤 `pkg.jni`**：无论是包的根模块还是包内子模块，其默认蓝图与实现文件名**统一约定为 `mod.jni` + `mod.jn`**；子目录中的 `mod.jni` 永远只是模块文件，绝不会触发“包分裂”；
     - 若上溯至工作区/文件系统根均无 `Tapestry.toml`，则进入**无清单单文件/脚本模式（Single-File / Script Mode）**：仅装载入口 `.jn`（及同名 `.jni`），**禁止递归扫描目录树**。
   - **规则 2（`[modules]` 声明式模块索引 + 零样板默认约定）**：
     - 包包含哪些模块、每个模块对应哪个 `.jni`、模块对包外是否可见（`vis = "pub" | "pkg"`），统一由 `Tapestry.toml` 的 **`[modules]`** 表声明（若省略根模块条目且包根目录存在 `mod.jni`，自动隐式注册根模块 `vis = "pub"`）；
     - 编译器装载包时**只按 `Tapestry.toml` 的 `[modules]` 索引精确加载模块**，彻底废除盲目的全目录递归扫描。

---

#### 子议题 `3C`（`G-28` ①）：模块级与符号级两级可见性、逻辑模块名与配对文件一致性

1. **问题暴露（规范空白）**：
   - 现行 `surface/02` 未区分“模块本身对包外是否可见”与“模块内符号的可见性”，也未规定配对的 `mod.jni` 与 `mod.jn` 若声明了不同的 `module` 路径、或签名不一致时如何报错。
2. **拟回填规则（详见 [`P-13`](../design/specs/proposal/package_and_module_system_proposal.md) §2.2–§2.3）**：
   1. **两级可见性正交模型**：
      - **第一级（模块级，在 `Tapestry.toml` `[modules]` 配置）**：`vis = "pub"`（默认，外部包可 `import <pkg>.<mod>`） vs `vis = "pkg"`（包内私有子模块，外部包直接 `import` 报 `E0504_VISIBILITY_VIOLATION`）；
      - **第二级（符号级，在 `.jni` / `.jn` 声明）**：`pub`（包外可见，前提是所在模块 `vis = "pub"` 或经根模块 `pub import` 重导出）、`pkg`（同包任意模块可见）、无修饰私有（仅本模块 `.jn` 内可见）。
   2. **`module` 头声明与 `[modules]` 索引键一致**：
      - 文件顶部的 `module <full_name>` 必须与该模块在 `Tapestry.toml` `[modules]` 中的逻辑全名 `<pkg_name>[.<submod>]` 一致，且配对的 `.jni` 与 `.jn` 必须一致（不一致报 `E0104`）；
   3. **`.jni` 与 `.jn` 配对签名全等校验（`E0104`）**：`.jni` 中声明的 `pub` / `pkg` 函数、方法、结构体与枚举，在 `.jn` 中实现时，其可见性、类型参数、形参模式（只读/`mut`/`own`）、形参类型与返回类型必须严格一致，不一致统一报 `E0104`。

---

#### 子议题 `3D`（`G-28` ②）：`Tapestry.toml` 清单完整 Schema 与传递依赖（`A → B → C`）能力授予

1. **问题暴露（规范空白）**：
   - `surface/02 §4` 仅给出了 6 行 TOML 片段，未定义 `Tapestry.toml` 的完整合法表与字段集合；
   - **传递依赖（Transitive Dependency）授权问题**：若根包 `A` 依赖库包 `B`，而 `B` 依赖底层库 `C`（`C` 触及了 `Net`）：
     - `B` 在 `B/Tapestry.toml` 中已声明 `[package] allow_effects = ["Net"]` 且 `[dependencies] C = { path = "...", allow_effects = ["Net"] }`；
     - 那么根包 `A` 在 `A/Tapestry.toml` 中，是否只需要对直接依赖写 `[dependencies] B = { path = "...", allow_effects = ["Net"] }` 并在 `[package] allow_effects = ["Net"]` 中包含 `"Net"`，而**无需**在 `A/Tapestry.toml` 的 `[dependencies]` 中把间接依赖 `C` 再列一遍？
2. **建议规则（供论证拍板）**：
   - **1. `Tapestry.toml` 平台无关标准四表结构（构建配置彻底剥离）**：
     - `[package]`：仅含平台无关的 `name`（`@scope/name` 或本地名）、`version`、`allow_effects`（本包能力上限，缺省 `[]`）；**不含** `targets`、`gc_policy`、`panic` 等编译/构建选项；
     - `[modules]`：本包模块索引与模块级可见性声明（`<submod> = "dir_or_file"` 或 `{ path = "...", vis = "pub" | "pkg" }`，指向目录时默认解析为 `<dir>/mod.jni` + `<dir>/mod.jn`；省略根模块条目时默认注册根目录 `mod.jni` 为 `vis = "pub"`）；
     - `[dependencies]`：直接依赖项 `local_alias = { package = "@scope/name", path = "...", version = "...", allow_effects = [...] }`（缺省 `allow_effects = []`）；
     - `[ffi]`：本包直接绑定的逻辑原生接口与权限声明 `alias = { headers = [...], effects = [...] }`（平台特定的库文件名、搜索路径及 `static`/`dynamic` 链接方式全部交由独立构建机制管理）。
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
2. **建议规则**：将上述两条规则（回调闭包效果归属构造点所在包、门面 `pub import` 类型自动伴随导出其 `pub` 方法与 `Trait` 实现）明文写入 [`surface/02 §4`](../design/specs/surface/02_modules_and_blueprint.md)。

---

#### 子议题 `3F`（`G-28` ⑤）：包发布 / 入公共库的产物形态与四步验真闭环

1. **问题暴露**：
   - `core/04 §5.1` 與 `surface/02 §4` 多次提到“模块发布时执行安全性校验”，但从未集中列出**一个包发布或进入公共库（Package Registry）时包含哪些文件、执行哪几步验证**。
2. **拟回填 `surface/02` 的包发布与入库四步验真标准**：
   - **发布的白盒包结构**：包含 `Tapestry.toml`、全部模块的 `.jni` 蓝图与 `.jn` 源码、以及编译器生成的模块派生元数据摘要（`FlowSummary` + `EffectSummary` + `jni_abi_hash`）；
   - **入库四步验真闭环**：
     1. **配对与静态检查全绿**：全包运行 `jenny check` 零错误，所有 `.jni` 与 `.jn` 满足 `E0104` 配对一致性且 $\text{FlowImpl}(f) \subseteq \text{FlowContract}(\text{sig})$；
     2. **派生元数据重推一致性校验**：从 `.jn` 源码重新推导 `FlowSummary` 与 `EffectSummary`，必须与包产物携带的元数据摘要以及 `[package] allow_effects` 100% 一致；
     3. **蓝图 `jenny_test` 验收通过**：运行全包 `.jni` 中的 `jenny_test` 验收测试全部通过；
     4. **`[ffi]` 原生依赖权限审计（仅针对含 `import c` / `[ffi]` 的包）**：由 AI 审计模型粗审 + 大模型/人工复审其绑定的 C 库与系统 API，核准 `[ffi]` 中的 `link` 模式与 `effects` 权限标签。

---

### 3.4 议题 `T-4`（`G-24` + `S1.3 B3 / M5` + 最小标准库建立）：废除未知方法宽松放水、建立最小标准库与 `dyn` 擦除位封闭规则

#### 1. 子议题 4A（`G-24`）：建立最小化标准库（Minimal `std`），彻底废除已知类型未知方法宽松策略（直接编译报错）

- **问题暴露（根因剖析）**：
  1. **编译器对未知方法宽松放水导致漏检**：早期 M2 为迁就缺上下文的残片引入了 Q4 宽松策略（未知方法不报错、默认当作只读调用放行），导致在已知具体类型（如 `var xs: Vec<i64>`）被借用冻结时调用未建模方法（如 `xs.clear()`）静默绕过了 `E0202_VIEW_INVALIDATION`，且日常拼写错误也无法在编译期拦截；
  2. **标准库与测试代码完全脱节**：磁盘上的 `library/std/` 仍停留在 v2.0 时代的旧语法（`::` 路径、签名带 `effects [...]`、`Vec` 无泛型 `<T>`），现行编译器根本无法解析 `library/std/`，导致 `package.ts` 遇到 `import std.*` 直接置为 `target: null` 空壳，仅靠 `sema/builtins.ts` 里的十余行硬编码维持。
- **拍板方案（严格按规范实现，绝不因兼容遗留问题而放宽）**：
  1. **建立与现行规范及编译器真正打通的“最小化标准库（Minimal `std`）”**：
     - 将旧版 v2.0 `library/std/` 归档，按 `P-13` 新包规范（`library/std/Tapestry.toml` + 各模块 `mod.jni` / `mod.jn`）建立符合现行文法与类型系统的最小化标准库（涵盖预导入核心表面 `Vec<T>`、`String`/`str`/`literal`、`SlotBuf<T>`、`[]T`、标量方法，以及 `std.io`、`std.fs`、`std.net`、`std.env`、`std.process`、`std.sync`、`std.math`、`std.mem`、`std.fiber` 等核心模块蓝图）；
     - 同步补齐 [`surface/03`](../design/specs/surface/03_stdlib_surface.md) 中 `Vec<T>` / `String` 的完整常用方法表面（如 `clear(mut self)`、`reserve(mut self, additional: i64)`、`truncate(mut self, len: i64)`、`remove(mut self, idx: i64) -> T`、`insert(mut self, idx: i64, own item: T)`、`is_empty(self) -> bool` 等）；
     - 打通 `package.ts` 与 `decl_check.ts` 对 `library/std/` 的真实加载与签名解析。
  2. **严格编译报错（废除已知类型上的未知方法放水）**：
     - 对任何已知类型（本包或导入包定义的 `struct`/`enum`、`dyn Trait`、内建标量、切片 `[]T`、`Vec<T>`、`String`/`str`/`literal`、`SlotBuf<T>`、泛型有界形参），调用不存在的方法或访问不存在的字段**一律直接报编译期静态错误**；
     - 同步清理/补全现有测试语料（`spec_corpus` 与 `seed_10`）中缺失的方法声明或标准库 `import`，确保全部测试代码在严格模式下顺利编译通过。

#### 2. 子议题 4B（`S1.3 B3 & M5`）：`dyn` / `mut dyn` 擦除位与独占借用规则回填

- **问题暴露**：
  `S1.3` 第二轮 `jrt` 验收发现：
  1. **B3**：规范 [`next/01 §2.1`](../design/specs/next/01_traits_and_generics.md) 与 [`core/03 §3.1`](../design/specs/core/03_views_and_origin.md) 阐述了栈 `dyn Trait` 是借用视图（`IsView(dyn Trait) = true`），但未穷尽列出触发“具体值 `T` → 栈 `dyn Trait` 擦除”并产生视图来源令牌（`Origin`）与 `E0512` 检查的全部语法位置。首轮实现只覆盖了 `val`/`var` 绑定、赋值、`return` 与函数调用实参，漏掉了**结构体字段初始化式（`Pair { d: b }`）、枚举变体载荷、元组/数组字面量元素**；
  2. **M5**：`mut dyn Trait` 作为可变擦除借用视图，在存活期间不仅应阻止原宿主的写入与再借出 `mut`（`E0202`），还必须同 `core/02 §4.7` 的可变借用绑定一致，**双向阻止对原宿主位置的直接读取**（报 `E0106_READONLY_PARAM_MUTATION` / `E0202`），且禁止从已处于 `Borrowed` / `FrozenByView` 的位置擦除构造 `mut dyn Trait`（报 `E0202`）。
- **建议**：将上述 **6 类擦除入口位置清单** 与 **`mut dyn Trait` 独占借用双向封锁规则（`E0106` + `E0202`）** 明文回填至 [`next/01 §2.1`](../design/specs/next/01_traits_and_generics.md) 与 [`core/03 §3.1`](../design/specs/core/03_views_and_origin.md)。

---

### 3.5 议题 `T-5`（`G-13` + `G-16` + 二元字面量定型）：跨卷冲突消解与类型规则回填

#### 1. 子议题 5A（`G-13` / `S1-8`）：`new arena(a) str { raw }` 与 `E0315` 的跨卷冲突

- **问题暴露**：
  - [`core/01 §1.2`](../design/specs/core/01_types.md) 与 [`next/08`](../design/specs/next/08_diagnostics_registry.md) `E0315_UNKNOWN_STRUCT_FIELD` 明确规定：`str` 是只读切片视图，不是结构体，**不可出现在 `new` 构造头位置**（`new str { ... }` 报 `E0315`）；
  - 然而 [`next/04 §4.3`](../design/specs/next/04_arena.md)（L569 等多处）写有 `new arena(a) str { raw }` 用于将外部字符串复制到 Arena 文本缓冲中，导致 `spec_audit` D3 在该示例上恒报 `E0315`。该问题在 `S2.3`（Arena 实现）开工前必须拍板。
- **候选方案**：
  - **方案 A（推荐：方法化 `a.alloc_str(raw)`，保持 `new` 构造语法零特例）**：
    - 在 `BumpArena<'a>` 上提供内建方法 `pub fn alloc_str(self, s: str) -> arena('a) str ! OutOfMemory`（非带品牌 `BumpArena` 返回 `arena str ! OutOfMemory`）；
    - `next/04` 中所有 `new arena(a) str { raw }` 统一改为 `a.alloc_str(raw)?`；
    - **优点**：完全遵守 `core/01 §1.2`“`new` 只用于结构体与固定数组初始化，`str` 不可构造”的公理，消除 `{ raw }` 这种无字段名的伪结构体块语法特例（同时与 [`proposal/07_stdlib_containers_and_mem_proposal.md`](../design/specs/proposal/07_stdlib_containers_and_mem_proposal.md) §2.6 的方向一致）。
  - **方案 B（在 `core/01 §1.2` 与 `E0315` 中为 `new arena(a) str { expr }` 开语法特例）**：
    - 允许 `new arena(a) str { expr }` 作为唯一合法的 `str` 构造形式。
    - **缺点**：`{ expr }` 既不是结构体字段初始化列表 `{ field: val }`，又与块表达式混同，需要在解析器与 `decl_check.ts` 中专门为 `arena` + `str` 打补丁。

#### 2. 子议题 5B（`G-16` / `S1-10`）：关联类型投影 `Self.Item` / `T.Item` 归一规则回填正文

- **问题暴露**：
  `S1.3` 已根据 §8.5 裁定在 [`next/00`](../design/specs/next/00_syntax_and_control_flow.md) 附录 A `ImplDecl` 中增加了 `AssocTypeBinding ::= "type" , Ident , "=" , TypeExpr`，并在编译器中实现了 `Self.Item` 与具体类型/泛型约束 `T.Item` 的签名投影归一，但 [`next/01 §1.2`](../design/specs/next/01_traits_and_generics.md) 正文尚未写入关联类型绑定与点号投影归一的完整语义条文。
- **建议**：在 [`next/01 §1.2`](../design/specs/next/01_traits_and_generics.md) 补齐关联类型声明、实现绑定（缺绑定报 `E0511`）以及 `Self.<Assoc>` / `T.<Assoc>` 在方法签名与函数体内的类型归一规则。

#### 3. 子议题 5C（`S1.4` R3 观察项）：同质二元运算中的字面量期望类型向下传播

- **问题暴露**：
  [`core/01 §1.1`](../design/specs/core/01_types.md) 规定整数字面量与浮点字面量不设默认宽度，由上下文唯一确定目标类型，否则报 `E0312_UNTYPED_LITERAL`。在 `S1.4` 第三轮验收中观察到：写 `val a: i64 = -1`（一元负号）可通过，但写 `val a: i64 = 0 - 1` 或 `val a: i64 = 1 + 2` 时，检查器未将左值绑定的期望类型 `i64` 穿过同质二元算术运算符（`+`、`-`、`*`、`/`、`%`、位运算）向下传播给左右操作数，导致 `0 - 1` 误报 `E0312`。
- **建议**：在 [`core/01 §1.1`](../design/specs/core/01_types.md) 规则 2（直接定型上下文）中明确：**同质二元算术与位运算（`+`、`-`、`*`、`/`、`%`、`&`、`|`、`^`）处于已知期望数值类型 $T$ 的上下文中时，期望类型 $T$ 向下传播至其左右操作数；移位运算（`<<`、`>>`）处于期望整数类型 $T$ 的上下文中时，$T$ 向下传播至左操作数**。同步在 `decl_check.ts` 落地。

---

## 4. 附带收口项：`G-22`（`E0905` 退役）与 `S1.3`/`S1.4` 验收遗留同批落地清单

除上述五大议题外，用户在 `S1.4` 第三轮验收中已明确裁定 **`E0905_TEST_LITERAL_OVERFITTING` 退役**（反硬编码审计移交 code review），且 `S1.4` 第三轮验收指出 `M6`（包根向上查找，已纳入 `T-3`）。本切片同批完成 `G-22` 的规范与代码清理：

1. [`next/08_diagnostics_registry.md`](../design/specs/next/08_diagnostics_registry.md)：将 `E0905` 状态改为 `已退役`（注明移交 code review 流程），运行 `diag-sync` & `diag-check`；
2. [`surface/02_modules_and_blueprint.md`](../design/specs/surface/02_modules_and_blueprint.md) §6：删除编译期 `E0905` 字面量静态拦截规则，保留零信任盲测剥离与验收执行机制；
3. 编译器与语料：删除 `compiler/src/verify/test_literal_audit.ts` 及 `jenny.ts` 中的调用门控，移除 `compiler/tests/spec_corpus/E0905/` 五条语料，更新 [`regression_catalog.md`](../design/specs/tests/regression_catalog.md) 基线与 [`spec_gap_ledger.md`](./spec_gap_ledger.md) `G-22` 状态为 `已回填`。

---

## 5. 拍板结论汇总表（2026-10-30 已拍板，待独立评审）

| 议题 | 关联台账 | 拍板状态 | 最终拍板结论（2026-10-30） |
| :---: | :--- | :---: | :--- |
| **`T-1`** | `G-23` | **✅ 已拍板** | **采纳 §3.1 规则 A + B + C（`BoundsProver` 封闭失效规则与单调引理）**：<br>1. **规则 A**：`uncheck(seq1, ...)` 围栏内序列进入只读借用冻结态（调 `mut self` 报 `E0202`）；<br>2. **规则 B**：五类操作（`i` 重赋值/可变借出、序列 `s` 重赋值/可变修改、分支非支配路径合流、闭包捕获可变绑定、非单调循环携带）立即使相关区间事实失效（Kill）；<br>3. **规则 C**：循环内对索引 `i` 仅执行 `i = i + C` / `i += C`（$C > 0$ 编译期正常量）且无其他写操作时，杀灭上界但保留入口下界 `i >= 0`（由 `i64` 有符号算术溢出触发运行期故障而非静默回绕为负保证健全）。 |
| **`T-2`** | `G-14`<br>`G-20`<br>`G-26` | **✅ 已拍板** | **采纳 §3.2 方案 A + `[ffi]` 平台无关权限声明与入库审计**：<br>1. **所有包均写 `[package] allow_effects`** 声明自身及传递调用的能力上限（废止非根包禁写 `[package]` 的限制，库包可独立执行 `jenny check`，`next/01` `E0506` 直接读取 Trait 定义包的 `allow_effects`）；<br>2. **跨包双重门禁**：调用依赖包 `D` 的函数时，触及的能力标签既须满足调用方 `[dependencies].D.allow_effects` 授权（门禁 1），又传递并入调用方推导集受调用方 `[package] allow_effects` 约束（门禁 2）；<br>3. **C 库与系统 API 权限（`[ffi]` + AI/人工入库审计）**：编译器不对 C 二进制做启发式符号扫描；包在 `Tapestry.toml` `[ffi]` 中声明逻辑头文件与实际权限 `effects = [...]`，入公共库时由 AI + 人工审计核准；编译期将 `[ffi].<alias>.effects` 确定性注入调用函数推导集，且不被 `mask [Unsafe]` 消解；<br>4. **标准库能力表**：在 `core/04 §5.2` 与 `surface/03` 明文登记 `std` 各模块固定能力标签表。 |
| **`T-3`** | `G-21`<br>`G-25`<br>`G-27`<br>`G-28`<br>`M6` | **✅ 已拍板** | **采纳 §3.3（`3A`–`3F`）及专项提案 [`P-13`](../design/specs/proposal/package_and_module_system_proposal.md)**：<br>1. **包根与模块统一（`3B`/`3C`）**：`Tapestry.toml` 为包的唯一物理根边界（从入口向上查找；无 `Tapestry.toml` 时进入单文件模式不扫目录）；裁撤 `pkg.jni`，统一 `mod.jni` + `mod.jn` 约定；由 `Tapestry.toml` `[modules]` 声明式索引模块并配置模块级可见性 `vis = "pub" \| "pkg"`（与代码内 `pub`/`pkg`/无修饰构成正交两级可见性）；<br>2. **三平面架构与跨模块 `FlowImpl`（`3A`）**：在 `surface/02` 明确定义第三平面（编译产物派生元数据：`jni_abi_hash`、`FlowSummary`/`FlowImpl`、`EffectSummary`、`GenericCtorFacts` 及 `W0202`），并在 `sema/check.ts` 打通跨模块 `FlowImpl` / `FlowContract` 检查；<br>3. **包名冲突与版本管理（`3D`/`3F`）**：公共库采用 `@scope/name` 全局标识 + `[dependencies]` 左侧键名本地别名 + `pkg_id` 符号重整隔离；版本管理以 SemVer 同主版本归一 + 跨大版本 `pkg_id` 隔离 + `Tapestry.lock` 为工程基线，将基于三平面元数据的 `semver-check` 与 AI 跨版本迁移向导定为演进目标；<br>4. **包定义与平台构建彻底剥离（`2.7`）**：`Tapestry.toml` 保持 100% 平台无关与构建无关；目标文件构建第一阶段复用 **CMake 工具链**（产出 C99 + `CMakeLists.txt`），远期支持原生 `jndylib` 时制定《标准 Jenny ABI》。 |
| **`T-4`** | `G-24`<br>`S1.3 B3`<br>`S1.3 M5` | **✅ 已拍板** | **严格按规范报错 + 建立最小化标准库 + 回填 `dyn` 擦除位（`4A` + `4B`）**：<br>1. **建立最小化标准库（Minimal `std`）**：归档旧 v2.0 `library/std/`，按现行规范与 `P-13` 建立最小化标准库 `library/std/` 并补齐 `surface/03` 容器修改方法签名（`clear`/`reserve`/`truncate`/`remove`/`insert`/`is_empty` 等），打通编译器对 `std` 包的真实装载与签名解析；<br>2. **严格按规范报错（废除 Q4 宽松策略）**：严禁为兼容遗留问题放宽检查，在已知类型上调用不存在的方法或访问不存在的字段直接报编译期静态错误，同步补齐测试语料使标准库与测试代码闭环；<br>3. **`dyn` 擦除位与独占借用回填（`4B`）**：在 `next/01 §2.1` 与 `core/03 §3.1` 补齐 6 类擦除入口位置清单（含结构体字段、枚举载荷、数组/元组元素）及 `mut dyn Trait` 双向封锁规则（同时禁止读写原宿主，报 `E0106`/`E0202`）。 |
| **`T-5`** | `G-13`<br>`G-16`<br>二元定型 | **✅ 已拍板** | **采纳 §3.5 全部三项方案（`5A` + `5B` + `5C`）**：<br>1. **`5A`（`G-13` / `S1-8`）**：保持 `core/01 §1.2`“`str` 不可出现在 `new` 构造头（`E0315`）”零特例，将 `next/04` 中的 Arena 字符串/切片分配统一为方法 `a.alloc_str(raw)` / `a.alloc_slice(s)`；<br>2. **`5B`（`G-16` / `S1-10`）**：将关联类型 `type Item = T` 绑定与 `Self.Item` / `T.Item` 投影归一规则正式回填至 `next/01 §1.2` 正文；<br>3. **`5C`（同质二元运算期望类型传播）**：生成表面 AST 时不提前折叠未定型常量表达式（防掩盖中间溢出故障），在 `core/01 §1.1` 与 `decl_check.ts` 中规定同质二元算术与位运算（`+`/`-`/`*`/`/`/`%`/`&`/`\|`/`^`）将外层期望数值类型 $T$ 向下传播至左右操作数（移位运算 `<<`/`>>` 传播至左操作数）。 |
| **附带** | `G-22` | **✅ 已拍板** | **`E0905_TEST_LITERAL_OVERFITTING` 正式退役**：反硬编码审计职责移交 Code Review（AI 粗审 + 大模型/人工复审），同批清理 `next/08`、`surface/02 §6`、`test_literal_audit.ts` 及 `E0905` 语料。 |

---

## 6. `S1.4b` 门禁切片准出标准

1. **拍板确认**：用户对 §5 汇总表 `T-1`～`T-5` 给出明确裁定，裁定原文贴入 [`next_full_implementation_plan.md`](./next_full_implementation_plan.md) §8.7；
2. **规范同批回填**：受影响的规范卷（[`core/01`](../design/specs/core/01_types.md)、[`core/03`](../design/specs/core/03_views_and_origin.md)、[`core/04`](../design/specs/core/04_errors_and_effects.md)、[`surface/02`](../design/specs/surface/02_modules_and_blueprint.md)、[`surface/03`](../design/specs/surface/03_stdlib_surface.md)、[`next/01`](../design/specs/next/01_traits_and_generics.md)、[`next/04`](../design/specs/next/04_arena.md)、[`next/08`](../design/specs/next/08_diagnostics_registry.md)）同批修订完毕，`diag-sync` / `diag-check` / `grammar-check` / `attr-check` 全绿；
3. **台账清零**：[`spec_gap_ledger.md`](./spec_gap_ledger.md) 中阶段 1 相关的全部“暂行 / 待裁定”项（`G-13`、`G-14`、`G-16`、`G-20`～`G-28`）全部转为 **已回填**；
4. **编译器与回测对齐**：编译器实现与修订后规范严格一致，新增正反例登记入 [`regression_catalog.md`](../design/specs/tests/regression_catalog.md)，`regress.ts`、`spec_corpus.ts`、`k0_axiom_examples.ts`、`ref_exec.ts`、`fuzz.ts` 全部通过（健全性缺陷 0/0）；
5. **解锁后续计划**：满足以上 1–4 条后，方可启动 `S1.5`（阶段 1 独立复验与 `next/01` 升格）及阶段 2（M5 同步存储域）。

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
