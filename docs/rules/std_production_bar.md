# 标准库（`library/std/`）正式版工程准出规范

> **何时读**：设计或评审 `library/std/` 下的 `.jni` 蓝图、编写或验收 `.jn` 实现、维护 [`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md)、开发 `tools/std_test.ts` 标准库门禁时。
> **状态**：✅ 现行（2026-12-09 随 `Std-Found-1` 落盘生效）。
> **关系**：语言与架构总则见 [`P-36`（标准库四层架构与映射总则）](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) 与 [`R05`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)；清障与分波推进排期见 [`2026-12-08_std_foundation_remediation_plan.md`](../plan/archive/2026-12-08_std_foundation_remediation_plan.md)；对外发布语言纪律衔接 [`project_discipline.md`](./project_discipline.md) 第 2、6 条。

---

## 1. 四级成熟度诚实挂牌制度

[`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md) 必须对每一个标准库模块诚实标注以下四级成熟度之一，严禁将效果空桩或单态过渡代码粉饰为正式完成态：

| 等级标签 | 精确判定标准 |
| :--- | :--- |
| **`Stub`** | 仅用于编译期 `E0204` 能力标签传导验证的占位空桩（返回硬编码常量或空操作，未对接真实宿主 OS PAL / 算法）。 |
| **`Prototype`** | 具备基础算法逻辑并能跑通初步测试，但仍含 C 式单态类型后缀（如 `_i64`）、手写慢速移位循环、仅单后端测试、缺少 `--unchecked` 擦除安全复核或残留非英文文档/注释的过渡原型。 |
| **`Frozen-Blueprint`** | 已在**人工主导的交互式设计会话**中完成域级 `.jni` 整体设计，逐条通过下方 **7 条准出红线（`R-Std-1`～`R-Std-7`）** 静态核验（含 100% 纯英文零 CJK 字符），经负责人拍板合入 `develop` 冻结；此后对编排器 `frozen_jni` 模式呈只读锁定。 |
| **`Production`** | 在 `Frozen-Blueprint` 基础上完成 `.jn` 实现，通过 `jrt` + `--backend=c99`（64 位 + 32 位 + 零存活泄漏）、`C5` 分配/步数复杂度硬门禁、独立留出探针双后端全绿及 $\ge 5$ 刀关键语义撤回变异 100% 击杀的正式发布版。 |

---

## 2. 正式版七条准出硬红线（`R-Std-1` ～ `R-Std-7`）

### `R-Std-1`：`--unchecked`（Release）契约擦除安全边界
- `.jni` 中的 `requires`、`ensures`、`invariant` 仅用于声明调用方纯逻辑契约与 Debug/测试期数学后置检验；
- **凡在 `--unchecked` 擦除契约后，可能在 C99 原生后端引发内存读写越界、非法 UTF-8 码点切分、未初始化槽位读取、输出缓冲溢出或有状态容器结构损坏的输入边界，严禁仅依赖 `requires` 防御**；必须在 `.jn` 函数体内编写无条件运行期检查（返回 `T?`、`! DomainError` 或触发内建始终生效的 `INDEX_OUT_OF_BOUNDS` / `BAD_LENGTH`）。

### `R-Std-2`：错误与故障三级正交契约
1. **单原因可预期无结果或算术溢出**：统一返回可空类型 **`T?`**（命中直接返回值 `v`，未命中返回 `null`；禁止在值位置书写非法的 `some(v)`）；
2. **多原因外部输入、解析、编解码或宿主系统失败**：统一返回具名错误结果 **`T ! DomainError`**；非异常的正常双态结果（如 `binary_search` 的命中下标 vs 插入位点）必须使用具名 `enum`（如 `SearchResult`），严禁混用错误通道；
3. **API 编程前置违例**：仅针对调用方明显违反 API 编程约定（如 `clamp` 中 `min_val > max_val`、步长为 `0`）使用 `requires` / 不可恢复 `Fault`。

### `R-Std-3`：硬件内建原语优先与时间/空间复杂度硬预算
- 凡语言内建已提供 $O(1)$ 硬件级标量方法（`leading_zeros`、`trailing_zeros`、`leading_ones`、`trailing_ones`、`count_ones`、`count_zeros`、`rotate_left`、`rotate_right`、`swap_bytes`、`reverse_bits`、`widening_mul`、`carrying_add`、`borrowing_sub`、`mul_add`、`round_ties_even`、`checked_*`、`overflowing_*`、`wrapping_*`、`saturating_*`），**严禁用 $O(\log W)$ 手写逐位移位循环或有精度损失的双次舍入乘加替代**；
- 每个公开函数须在 `.jni` 文档说明最坏时间与额外空间复杂度，并在 `std_test` 绑定硬性资源预算：纯标量、只读查询与原地重排算法（如 `std.cmp`、`std.math`、`std.hash`、`std.rand`、`sort_unstable`、`encode_into`）强制 **`max_allocs = 0`**。

### `R-Std-4`：零 C 式单态后缀、全 `isize` 尺寸与双轨调用正交
- 同族标量运算必须基于内建类型集（`<T: SignedInt>` / `<T: UnsignedInt>` / `<T: Int>` / `<T: Float>`）或泛型 Trait 一次覆盖全族类型，**禁止在正式版新增或保留 `_i64` / `_isize` / `_u64` 单态后缀函数**；
- 全库长度、容量、下标、位计数与字节偏移统一使用有符号 **`isize`** / **`isize?`**（`usize` 仅限 `sizeof`/`alignof` 及 `isize.unsigned_abs`）；
- 高频操作域同步提供扩展 Trait（点调用体验）与模块自由函数（支撑成员导入后的管道 `|> fn(_)` 与高阶传参）。

### `R-Std-5`：两级扁平门面、子模块 `pkg` 封装与 `__jn_*` 内部原语硬隔离
- 对外统一两级扁平导入 `import std.<domain>`（仅 `std.codec.{hex, base64, varint}` 为三级特例）；
- 域内物理拆分子模块在 `library/std/Tapestry.toml` 中一律配置为 **`vis = "pkg"`**，由 `<domain>/mod.jni` 以显式花括号 `pub import std.<domain>.<sub>.{...}` 精确重导出，严禁暴露内部物理拆分子路径；
- 编译器支撑的白盒内部原语（如 `__jn_mem_swap` / `__jn_mem_replace` / `__jn_mem_take` 及后续宿主 PAL `__jn_sys_*`）**严格限制为仅官方 `STD_PKG_ID === "std"` 包内部可见**，任何外部用户包或单文件直接裸调一律静态报 `E0347` 拒绝。

### `R-Std-6`：双后端双字长、零泄漏审计与撤回变异必杀
- 升格 `Production` 前必须同时通过：
  1. `jrt` 参考后端（`--strict-handles` + `C5` `JrtProfiler` 硬预算）；
  2. `--backend=c99` 原生后端 **64 位** 与 **`--target-bits=32` 32 位**（开启 `--strict-handles` 与 `--rt-audit=alloc` 零存活分配，Linux 环境开启 ASan/UBSan/LSan 零告警）；
  3. 独立验收线编写的外部 `--holdout` 留出探针（覆盖 `UniqueMove` 所有权/零泄漏、极值网格、32 位边界与别名冻结）双后端全绿，且导出副本上 $\ge 5$ 刀关键语义撤回变异 100% 被击杀。

### `R-Std-7`：对外发布全英文文档与注释红线（零 CJK 硬门禁）
- 为保障主仓 `library/std/` 可零翻译损耗、零语义漂移地直接同步至对外开源仓库 `public/library/std/`（对齐 [`project_discipline.md`](./project_discipline.md) 第 6 条）：
  - **`library/std/` 目录下的全部文件——包括 `CHECKLIST.md`、子目录说明文档、`Tapestry.toml` 注释、所有 `.jni` 蓝图的 Markdown 标题/正文/契约表格、`jenny_decl` 与 `jenny_test` 代码段内的 `//` `/* */` 注释及 `test "..."` 用例标题、以及所有 `.jn` 实现文件内的全部注释——必须 100% 使用地道、准确、简洁的英文（English）编写**；
  - **机械门禁判据**：一切处于 `Frozen-Blueprint` 或 `Production` 状态的 `library/std/` 文件（以及 `library/std/CHECKLIST.md`），扫描中日韩汉字与全角标点正则 `[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]` 的命中数必须严格等于 **`0`**（存量 `Stub` / `Prototype` 旧文件在按波次重构冻结时一并切换为全英文）。

---

## 3. 工作流硬边界：人工共创冻结 `.jni` → `frozen_jni` 盲写 `.jn`

1. **禁止编排流水线自动生成或修改标准库 `.jni`**：所有 `.jni` 蓝图必须在人工交互会话中按模块域成组打磨、满足 `R-Std-1`～`R-Std-7` 并经负责人拍板后先行提交 `develop`（标记为 `Frozen-Blueprint`）；
2. **盲写与零篡改锁**：编排器以 `blueprint_mode: "frozen"` 剥离 `jenny_test` 后调度模型仅盲写配对 `.jn`（尾随单个 LF `\n`、UTF-8 无 BOM），全流程校验 `.jni`、`Tapestry.toml` 与其他模块 0 字节改动；若发现已冻结 `.jni` 存在疏漏，必须挂起 `SPEC_RULING` 交人工修订，严禁自动退回修改 `.jni`。
