# 阶段 1（S1.1–S1.4）规范缺口集中论证与回填计划（S1.4b 门禁切片）

> **状态**：**待论证与裁定**（2026-10-30 立项；作为 [`next_full_implementation_plan.md`](./next_full_implementation_plan.md) 中紧接 `S1.4` 之后的强制门禁切片 **`S1.4b`**，在完成全部议题论证、用户拍板与规范同批回填前，暂停推进 `S1.5` 升格复验及阶段 2 存储域实现）
> **关联台账**：[`spec_gap_ledger.md`](./spec_gap_ledger.md)（`G-01`–`G-26`）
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
| **`T-3`** | `G-21`、`G-25`、`S1.4 M6` | **L1 模块表面** | 从子目录入口向上查找包根、无清单/门面时的单文件退化语义（防递归污染）、`Tapestry.toml` 与 `pkg.jni`/`mod.jni` 优先级 | [`surface/02 §4`](../design/specs/surface/02_modules_and_blueprint.md) | `S1.5` 阶段 1 复验 |
| **`T-4`** | `G-24`、`S1.3 B3 / M5` | **L0 借用与擦除** | 已知具体类型上调用未知方法（如 `Vec.clear`）静默放行致漏报 `E0202`；`dyn` / `mut dyn` 六类擦除位与独占借用双向拦截规则回填 | [`surface/01 §7`](../design/specs/surface/01_syntax_and_control_flow.md)、[`surface/03`](../design/specs/surface/03_stdlib_surface.md)、[`core/03 §3.1`](../design/specs/core/03_view_calculus.md)、[`next/01 §1.5 / §4.3`](../design/specs/next/01_traits_and_generics.md) | `S1.5`（`next/01` 升格） |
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
  2. **原生 C 库与系统 API 的声明、静态/动态链接区分及权限桥接（`[ffi]` 表 + 公共库入库 AI/人工审计）**：
     - 凡使用 `import c "<header_name>" as <alias>` 链接原生 C 库或系统 API 的包，源码中仅声明头文件/接口名（不硬编码 `.so`/`.dll`/`.a` 后缀），而在其 `Tapestry.toml` 的 `[ffi]` 表中统一声明依赖的原生库名、**链接方式（`link = "static" | "dynamic"`，默认优先 `static` 静态链接以保证构建产物自包含且防运行期动态库替换劫持；系统 API/共享库显式标 `dynamic`）**以及**经审计确认的实际能力标签（`effects`）**：
       ```toml
       [package]
       name = "http_client"
       allow_effects = ["Net"]

       [ffi]
       # 键对应源码中 import c "..." as <alias> 的别名
       # 包进入公共库 / Code Review 时，由 AI + 人工审计其绑定的 C 库与系统 API，核准链接方式与实际权限
       zlib = { lib = "z", link = "static", headers = ["zlib.h"], effects = [] }       # 静态链接纯计算库：无外部 OS 权限
       curl = { lib = "curl", link = "dynamic", headers = ["curl/curl.h"], effects = ["Net"] } # 动态链接网络库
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

### 3.3 议题 `T-3`（`G-21` + `G-25` + `S1.4 M6`，包边界与装载模型）：包根向上查找、无清单退化语义与优先级

#### 1. 问题暴露
1. **`S1.4 M6`（子目录入口导致包身份漂移）**：
   - 现行 `loadPackage(entryFile)` 直接以 `dirname(entryFile)` 为起点，未向上查找父目录的 `Tapestry.toml` / `pkg.jni` / `mod.jni`。
   - 结果：对于同一个包含 `Tapestry.toml` 与 `sub/mod.jn` 的包，从根目录执行 `jenny check main.jn` 与从子目录执行 `jenny check sub/mod.jn` 会得出完全不同的包根、不同的 `allow_effects` 授予、不同的同包 `pkg` 可见性（`E0504`）和孤儿规则（`E0513`）判定结论。
2. **`G-25`（无任何清单/门面时的退化边界）**：
   - 当用户在临时目录（如 `/tmp/probe.jn`）或单文件脚本上运行 `jenny check /tmp/probe.jn`，且向上直到文件系统根目录都没有任何 `Tapestry.toml` / `pkg.jni` / `mod.jni` 时，若以 `dirname(entryFile)`（即 `/tmp`）为包根并执行 `treeIndex` 递归扫描整個目录树，会把 `/tmp` 下毫不相干的其他测试子目录全部吸进当前包的模块图，触发虚假的 `E0204` / `E0502` 错误。
3. **`G-21`（`Tapestry.toml` 与 `pkg.jni` / `mod.jni` 的优先级与嵌套子包边界）**：
   - `surface/02 §4` 定义了包是以 `Tapestry.toml` 或 `pkg.jni` / `mod.jni` 为根的目录树，但未明确：① 若子目录有一个模块门面 `sub/mod.jni`（用于组织子模块），它究竟是**父包内的子模块目录**，还是**独立的嵌套子包**？② 向上查找包根时，遇到子目录的 `mod.jni` 是否停止，还是继续向上找 `Tapestry.toml`？

#### 2. 拟回填 `surface/02 §4` 的包边界封闭规则

为彻底消除歧义，拟在 [`surface/02 §4`](../design/specs/surface/02_modules_and_blueprint.md) 明文规定以下三条规则：

1. **规则 1（包根标志与子模块门面的区分）**：
   - **`Tapestry.toml` 与 `pkg.jni` 是“包根标志（Package Root Marker）”**：凡含有 `Tapestry.toml` 或 `pkg.jni` 的目录，定义一个独立的**包（Package）**；子目录若自带 `Tapestry.toml` 或 `pkg.jni`（如 `lib/dep/`），则自成一包，不属于外层包的源码树；
   - **`mod.jni` 是“包内模块门面（Submodule Facade）”**：仅当从入口文件向上直到文件系统根均无 `Tapestry.toml` 或 `pkg.jni` 时，最顶层的 `mod.jni` 才退化充当包根；若外层目录存在 `Tapestry.toml` 或 `pkg.jni`，则内层子目录中的 `mod.jni` 仅作为该包内部的模块门面，**不切分出新包**（同属外层包，共享 `pkg` 可见性与包级 `allow_effects`）。
2. **规则 2（从入口文件向上查找包根算法）**：
   - 给定任意入口文件 `F`，从 `dirname(F)` 开始向父目录逐级上溯（但不越过工作区根目录或文件系统根）：
     - 第一优先级：查找最近的含 `Tapestry.toml` 或 `pkg.jni` 的目录 `D_pkg`，若找到则以 `D_pkg` 为当前包根目录；
     - 第二优先级：若上溯全程未见 `Tapestry.toml` / `pkg.jni`，但途中经过含 `mod.jni` 的目录，则以最外层含 `mod.jni` 的目录为包根目录；
     - 第三优先级（**无标志单文件/显式导入模式，关闭 `G-25`**）：若上溯全程未见任何 `Tapestry.toml`、`pkg.jni`、`mod.jni`，则进入**无清单模式（Manifest-less Mode）**——以 `dirname(F)` 为基础解析路径，但**禁止递归扫描无关目录树（不做全树 `treeIndex`）**，仅装载入口文件 `F` 及其通过 `import` 显式引用的相对模块闭包。

---

### 3.4 议题 `T-4`（`G-24` + `S1.3 B3 / M5`，静态类型与视图擦除完备性）：未知方法解析与 `dyn` 擦除位封闭规则

#### 1. 子议题 4A（`G-24`）：已知具体类型上未知方法的解析与借用安全

- **问题暴露**：
  在 M2 阶段，为兼容 `seed_10` 中尚未在 `surface/03` 最小表面登记的标准库 API，编译器引入了 Q4 宽松策略（未知类型或未知方法不报错）。然而在 `S1.4` 验收中发现：当接收者是**已知具体类型**（如 `var xs: Vec<i64>`）且其视图被借出（或处于 `uncheck(xs)` 围栏内）时，调用不在 `surface/03` 已建模列表中的方法（如 `xs.clear()`），检查器因查不到方法签名而将其静默当作“只读调用”放行，导致 `E0202_MUTATE_WHILE_BORROWED` 漏报！
- **候选方案**：
  - **方案 A（推荐：补齐 `surface/03` 容器基础修改方法表面 + 未知方法在借用检查中对可变接收者按保守规则处理或报错）**：
    1. 在 [`surface/03`](../design/specs/surface/03_stdlib_surface.md) 与检查器内建方法表中补齐 `Vec<T>` / `String` / `Map<K, V>` 的标准修改方法签名（如 `clear(mut self)`、`pop(mut self) -> T?`、`remove(mut self, idx: i64) -> T`、`insert(mut self, idx: i64, own val: T)`、`reserve(mut self, additional: i64)`）；
    2. 明确方法解析规则：对于**已知具体类型**（非泛型未约束形参、非未知外部类型），调用既不在固有 `impl`、也不在可见 `Trait` 或内建表面中的方法，在静态检查阶段应怎样处置？
       - **子选项 A1**：在处于冻结态（`Borrowed` / `FrozenByView` / `uncheck` 围栏内）的变量上调用任何未解析方法时，**保守按 `mut self` 触发 `E0202`**（既不破坏现有未建模只读测试在非冻结态下的运行，又 100% 堵死冻结期未知方法绕过 `E0202` 的健全性漏洞）；
       - **子选项 A2**：对已知具体类型调用未知方法直接报静态诊断码（需核查是否影响现有 `spec_corpus` / `seed_10` 用例）。
    - **建议**：先采用 **补齐 `surface/03` 常用 `mut self` 方法 + 子选项 A1（冻结期未知方法保守按 `mut self` 拦截）**，待阶段 4 标准库表面完整后再开启未知方法硬错误。

#### 2. 子议题 4B（`S1.3 B3 & M5`）：`dyn` / `mut dyn` 擦除位与独占借用规则回填

- **问题暴露**：
  `S1.3` 第二轮 `jrt` 验收发现：
  1. **B3**：规范 [`next/01 §1.5`](../design/specs/next/01_traits_and_generics.md) 与 [`core/03 §3.1`](../design/specs/core/03_view_calculus.md) 阐述了栈 `dyn Trait` 是借用视图（`IsView(dyn Trait) = true`），但未穷尽列出触发“具体值 `T` → 栈 `dyn Trait` 擦除”并产生视图来源令牌（`Origin`）与 `E0512` 检查的全部语法位置。首轮实现只覆盖了 `val`/`var` 绑定、赋值、`return` 与函数调用实参，漏掉了**结构体字段初始化式（`Pair { d: b }`）、枚举变体载荷、元组/数组字面量元素**；
  2. **M5**：`mut dyn Trait` 作为可变擦除借用视图，在存活期间不仅应阻止原宿主的写入与再借出 `mut`（`E0202`），还必须同 `core/02 §4.7` 的可变借用绑定一致，**双向阻止对原宿主位置的直接读取**（报 `E0106_MUT_BORROW_CONFLICT`），且禁止从已处于 `Borrowed` / `FrozenByView` 的位置擦除构造 `mut dyn Trait`（报 `E0202`）。
- **建议**：将上述 **6 类擦除入口位置清单** 与 **`mut dyn Trait` 独占借用双向封锁规则（`E0106` + `E0202`）** 明文回填至 [`next/01 §1.5`](../design/specs/next/01_traits_and_generics.md) 与 [`core/03 §3.1`](../design/specs/core/03_view_calculus.md)。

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

## 5. 裁定汇总表（请用户拍板）

| 议题 | 待拍板问题 | 推荐选项 | 备选选项 |
| :---: | :--- | :--- | :--- |
| **`T-1`** (`G-23`) | `core/04 §5.3` `BoundsProver` 失效规则与循环单调引理 | **采纳 §3.1 规则 A + B + C**（围栏内序列冻结 + 五类封闭 Kill 规则 + `i += C (C > 0)` 保下界及 `i64` 溢出故障不回绕引理） | 仅保留最严格无循环写规则（任何循环内对 `i` 的赋值一律全杀上下界，要求循环体内部重写 `guard i >= 0`） |
| **`T-2`** (`G-14`/`G-20`/`G-26`) | 跨包效果传播、依赖库单独检查与原生 C 库/标准库效果源 | **采纳 §3.2 方案 A + `[ffi]` 声明与入库审计**：① 所有包均可写 `[package] allow_effects` 声明本包能力上限；② 链接 C 库/系统 API 的包在 `Tapestry.toml` `[ffi]` 中声明原生库及权限标签（入公共库时由 AI + 人工审计核准，编译器不做复杂符号扫描，直接按 `[ffi]` 声明注入权限标签且不被 `mask [Unsafe]` 抹除）；③ 调用方经 `[dependencies]` 与根包 `[package]` 双重门禁核对；④ `E0514` 退役或改义；⑤ `core/04 §5.2` 补标准库模块能力映射表 | **方案 B**：维持 `[package]` 仅限根包（保留 `E0514`），无 `[package]` 的包单独检查时豁免根包上限核对 |
| **`T-3`** (`G-21`/`G-25`/`M6`) | 包根向上查找、无标志单文件退化与 `mod.jni` 定位 | **采纳 §3.3 规则 1 + 2**：`Tapestry.toml`/`pkg.jni` 为包根标志，外层有包根时内层 `mod.jni` 仅为子模块门面；入口向上查找最近包根；找不到任何标志时按**单文件 + 显式 `import` 闭包**装载，不做目录树递归扫描 | 找不到标志时仍递归扫描入口所在目录树 |
| **`T-4`** (`G-24`/`B3`/`M5`) | 已知具体类型未知方法处置 + `dyn` 擦除位回填 | **采纳 §3.4 方案 A（子选项 A1）+ 4B**：补齐 `surface/03` 容器修改方法签名，且在冻结态变量上调用未解析方法保守按 `mut self` 报 `E0202`；回填 `dyn` 6 类擦除位与 `mut dyn` 双向封锁规则 | 子选项 A2：对已知具体类型调用未知方法一律报新静态错误码 |
| **`T-5`** (`G-13`/`G-16`/二元定型) | `arena` 字符串构造语法冲突 + 关联类型正文 + 二元运算期望类型传播 | **采纳 §3.5 方案 A（`a.alloc_str(raw)`）+ 5B + 5C**：`BumpArena` 提供 `alloc_str` 方法、保持 `E0315` `str` 不可构造零特例；回填 `next/01 §1.2` 关联类型投影正文；`core/01 §1.1` 同质二元算术/位运算向下传播期望类型 | **方案 B（5A）**：在 `core/01 §1.2` 为 `new arena(a) str { expr }` 开语法与类型检查特例 |

---

## 6. `S1.4b` 门禁切片准出标准

1. **拍板确认**：用户对 §5 汇总表 `T-1`～`T-5` 给出明确裁定，裁定原文贴入 [`next_full_implementation_plan.md`](./next_full_implementation_plan.md) §8.7；
2. **规范同批回填**：受影响的规范卷（[`core/01`](../design/specs/core/01_types.md)、[`core/03`](../design/specs/core/03_view_calculus.md)、[`core/04`](../design/specs/core/04_errors_and_effects.md)、[`surface/02`](../design/specs/surface/02_modules_and_blueprint.md)、[`surface/03`](../design/specs/surface/03_stdlib_surface.md)、[`next/01`](../design/specs/next/01_traits_and_generics.md)、[`next/04`](../design/specs/next/04_arena.md)、[`next/08`](../design/specs/next/08_diagnostics_registry.md)）同批修订完毕，`diag-sync` / `diag-check` / `grammar-check` / `attr-check` 全绿；
3. **台账清零**：[`spec_gap_ledger.md`](./spec_gap_ledger.md) 中阶段 1 相关的全部“暂行 / 待裁定”项（`G-13`、`G-14`、`G-16`、`G-20`、`G-21`、`G-22`、`G-23`、`G-24`、`G-25`、`G-26`）全部转为 **已回填**；
4. **编译器与回测对齐**：编译器实现与修订后规范严格一致，新增正反例登记入 [`regression_catalog.md`](../design/specs/tests/regression_catalog.md)，`regress.ts`、`spec_corpus.ts`、`k0_axiom_examples.ts`、`ref_exec.ts`、`fuzz.ts` 全部通过（健全性缺陷 0/0）；
5. **解锁后续计划**：满足以上 1–4 条后，方可启动 `S1.5`（阶段 1 独立复验与 `next/01` 升格）及阶段 2（M5 同步存储域）。
