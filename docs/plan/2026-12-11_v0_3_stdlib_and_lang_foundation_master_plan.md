# `v0.3` 标准库与前置语言底座（含元编程）协同实施总计划

- **状态**：✅ **已拍板生效执行（2026-12-11 用户拍板确认，正式作为 `v0.3` 标准库与前置语言底座统一调度总计划）**
- **制定日期**：2026-12-11
- **起草 Agent**：`agy-design`
- **上位与协同文档**：
  - 全局路线与计划：[`ROADMAP.md`](../../ROADMAP.md)、[`roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md)、[`next_full_implementation_plan.md`](./next_full_implementation_plan.md)（`v3`）、[`todo.md`](./todo.md)
  - 标准库接口与准出红线：[`2026-12-01_std_modules_and_interfaces_plan.md`](./2026-12-01_std_modules_and_interfaces_plan.md)（`v4`）、[`std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`）、[`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md)
  - 下属细粒度子计划：[`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](./2026-12-06_p02_p39_m0_3_1_landing_plan.md)（`FFI-1`～`4` / `P39-1`～`2` 六切片详规）
  - 承接关系：原 [`2026-12-08_std_foundation_remediation_plan.md`](./archive/2026-12-08_std_foundation_remediation_plan.md) 第一阶段前置清障（`Std-Found-1`～`5`）已 6/6 验收合入并归档；**本计划正式接管其第二/三阶段、延后模块门禁及全部 `v0.3` 协同排期**。
  - 关联活跃提案总索引：[`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md)

---

## 1. 背景与三项核心排期裁定（2026-12-11 锁定）

截至 2026-12-11，`v0.2.0` 已发布（`66097ee3`），`v0.3` 前置编译器排雷（`Ref-0`～`Ref-4b`，编译器 `TEMP = 0`、开放 🔴 Major = `0`）与标准库六大清障切片（`Std-Found-1`～`5`，含 `P-42`、`frozen_jni`、`C5`/`C6`、`R-Std-1`～`7`）已 100% 验收合入。

原路线将编译期元编程三件套（`P-30` `@spin`/`const fn`、`P-16` 结构自省与 `@meta`、`P-29b` 用户变参包 `<...T>`）排在 `v1.0`，但实际推演表明：**三者直接影响 `library/std` 的公开 `.jni` 签名与底座形态**——
- `P-30` 切片 1（平台 `@spin if`）直接解除 `P-02` 与 Layer 3 宿主 OS 模块在 `.jn` 侧做跨平台 FFI 绑定的刚需；
- `P-30` 切片 2（普通泛型 `T is <10项内建谓词>`）直接赋能 `std.collections` / `std.slice` 的 `TrivialCopy` / `NeedsDrop` / `GcTrace` 底层分流；
- `P-30` 切片 3（`const fn` / `const { ... }`）直接决定 `std.time.Duration`、`std.math`、`std.hash`、`std.codec`、`std.cmp` 能否一步到位在 `.jni` 导出 `pub const fn` 常量契约；
- `P-30` 切片 4（`@spin fn<T>` + `@spin for $k` + `.spun/`）解锁 `P-16 v2` 与 `P-29b`，从而与 `P-06 v2` 的 `Debug` / `@meta` 跳过字段、`Tuple<...T>` 通用 Trait 归纳及反射驱动的序列化接口一次对齐，彻底避免标准库两代返工。

据此，本总计划锁定 **三项核心排期裁定**：

1. **裁定一（编译器轨推进主轴）**：**先起跑已 100% 就绪的 `FFI-1` + `P39-1`，同时在推进与空窗期并行推进 `P-30` 基线校准、切片 1～3 实施及 `P-16 v2` / `P-29b` / `P-06 v2` / `P-23b` 提案定稿评审**——做到既有拍板任务零空等、元编程底座不滞后。
2. **裁定二（第一批标准库分波策略）**：**零受影响样板先行，其余待 `const fn` 一次冻结**——
   - **批次 S0（立即可启动的流程样板间）**：人工共创冻结全英文 **`std.mem` + `std.slice`**（`ops`/`search`/`sort`/`mod`），跑通“人工冻结 `.jni` → `frozen_jni` 仅盲写 `.jn` → 双后端 64 位 + **本机 Windows 真 32 位 `--c99-bits32 on`** + `C5` `max_allocs = 0` 硬门禁”全闭环；
   - **批次 S1（`const fn` 到位后一步到位）**：涉及 `const fn` 公共契约的 **`std.cmp`、`std.math`（泛型 `int`/`float`/`mod`）、`std.hash`、`std.rand`、`std.time`（纯值 `Duration`）与 `std.codec`（`hex`/`base64`/`varint`）**，统一待 `P-30` 切片 3（`S3-Spin-3`）验收合入后按终态一次性冻结 `.jni`（零返工）。
3. **裁定三（`v0.3` 标准库交付边界与试金石）**：`v0.3` 必达交付为 **既有 L1～L3 全套 16 个正式版模块 + `P-30`/`P-16 v2`/`P-29b` 元编程三件套底座**，并新增极简反射驱动的 **`std.json`** 纳入 Wave 2 末，作为 **`P-16 v2`（`fields_of` / `@meta` / `TypeInfo`）与 `P-06 v2` 的端到端试金石**（共计 **17 个模块**）。

---

## 2. 全局波次与三轨协同拓扑（Wave 0 ～ Wave 4）

整个 `v0.3` 采用 **三条物理隔离车道** 协同推进：**① 提案定稿轨（纯文档）**、**② 编译器底座轨（`compiler/` + `library/builtin/` + `runtime/c99/`）**、**③ 标准库建设轨（`library/std/`，人工冻结 `.jni` + `frozen_jni` 盲写 `.jn`）**。

```mermaid
flowchart LR
    subgraph W0["Wave 0 & Wave 1：起跑主线 + 提案定界 + S0 样板间 (立即可同步启动)"]
        direction TB
        C_FFI1["FFI-1 (+P39-3 Phantom, 关 D385)\n-> P39-1 (InlineBuf, 顺关 D394/D395)"]
        C_SPIN13["P-30 校准 -> S3-Spin-1 (平台 @spin if)\n-> S3-Spin-2 (T is 10谓词 + pred_mask)\n-> S3-Spin-3 (const fn / const {})"]
        C_P18["P-18 v3 (enum : IntType)\n随时单切片插队"]
        PROP["提案评审收口 (纯文档零冲突):\n1. P-06 v2 评审拍板 (+@meta 分工)\n2. P-23b L0 推演与 Q1~Q4 拍板\n3. P-16 v2 重写与评审拍板\n4. P-29b 起草与评审拍板"]
        STD_S0["批次 S0 (流程样板间):\nstd.mem + std.slice\n人工冻结 .jni -> frozen_jni + 真32位验真"]
    end

    subgraph W2A["Wave 2A：第一批纯计算库全量收割 (带完整 const fn)"]
        direction TB
        STD_S1["批次 S1 (const fn 终态冻结):\nstd.cmp · 泛型 std.math\nstd.hash · std.rand · std.time(Duration)\nstd.codec(hex/base64/varint)\n-> 导出首批 Production 洁净金集"]
    end

    subgraph W2B["Wave 2B：迭代/格式化 + .spun 元编程三件套汇合 + 容器/文本/JSON"]
        direction TB
        C_ITER["P-23b + P39-2 (iter fn / into_iterate)\n-> P-06 v2 (2x2 字符串/FmtWrite/StringBuf/Debug)"]
        C_META["P-30 S3-Spin-4 (@spin fn/for/.spun + R19)\n-> P-16 v2 (typeinfo/fields_of/@meta)\n-> P-29b (用户 <...T> + Tuple Trait)"]
        STD_S2A["批次 S2a (容器正式版):\nstd.collections (7容器 + ArrayVec/SmallVec)\n+ 万步随机状态差分 Fuzz & ASan 零泄漏"]
        STD_S2B["批次 S2b (文本/格式化/反射试金石):\nstd.fmt · std.str · std.path\n+ std.json (P-16 v2 端到端试金石)"]
    end

    subgraph W3["Wave 3：C FFI 闭环 + Layer 3 同步宿主系统标准库"]
        direction TB
        C_FFI24["FFI-2 (std.ffi 6原语 E0613 / ForeignShadowArena)\n-> FFI-3 (@repr(C) union/位域 / extern fn)\n-> FFI-4 (OS PAL BG7 / .h / C02->R18)"]
        STD_S3["批次 S3 (拔除全部 Stage 1 假桩):\nstd.io · std.fs · std.net\nstd.env · std.process · std.time(时钟)"]
    end

    subgraph W4["Wave 4 (M0.3.3)：原生静态优化、工具收口与首轮实证评测"]
        direction TB
        OPT["静态消检 (Arena/GC/RC) · P-11 层一 restrict\nP-43 按实测择项 · 动态字典解 D432\n退役 T23/T24 · jenny query/spindle"]
        EVAL["首轮跨语言实证 (Jenny vs Rust vs Go)\nclang -O3 对标 · JrtProfiler 秩相关校准\nv0.3.0 发布准出"]
    end

    C_SPIN13 ==> STD_S1
    C_FFI1 --> C_ITER
    PROP --> C_ITER
    PROP --> C_META
    C_SPIN13 --> C_META
    C_ITER --> STD_S2A
    C_ITER --> STD_S2B
    C_META --> STD_S2B
    C_FFI1 --> C_FFI24
    C_SPIN13 -. 平台 @spin if .-> C_FFI24
    C_FFI24 ==> STD_S3
    STD_S0 --> STD_S1
    STD_S1 --> STD_S2A
    STD_S2A --> OPT
    STD_S2B --> OPT
    STD_S3 --> OPT
    OPT --> EVAL
```

---

## 3. 分波次实施详表

### 3.1 Wave 0 / Wave 1：起跑 `FFI-1`/`P39-1` + `P-30` 切片 1～3 + 提案收口 + 批次 S0 样板间

#### (1) 编译器底座轨（严格按 §4 防撞表调度）

| 切片代号 | 来源提案 | 核心交付内容（`check` + `jrt` + `C99`） | 关键协同说明 |
| :--- | :---: | :--- | :--- |
| **`FFI-1`** | `P-02 v3.2` + `P-39 v1.2` | 合并 `ptr<T>` 为 `RawPtr`/`RawMutPtr`、`Phantom<T>`（`P39-3`）、块级 `mask [Unsafe]` + `@unsafe_api`、`FfiSafe`、关闭 `D385`、同步 `E42`（详规见 [FFI/P39 子计划](./2026-12-06_p02_p39_m0_3_1_landing_plan.md) §3.2） | **立即首个起跑**；收口后按 `REF-Q3 = B` 复评 `Ref-5` 是否立项 |
| **`P39-1`** | `P-39 v1.2` | `InlineBuf<T: NonView, const N: isize>`（恒 `UniqueMove`、`[0, len)` 活前缀 GC 复合根、`jrt` + `C99` 零泄漏）、同步 `E42`；**顺手收口 `D394`（已拍板选 B）与 `D395`** | 紧接 `FFI-1` 串行修改内建真值源 |
| **`S3-Spin-1`** | `P-30 v2` | 补齐 `D166` `E0109` 门禁起点；放开第一类**平台/静态 `@spin if`**（`.jn` 顶层声明位 + 语句/表达式位、`resolver` 前短路裁剪、`.jni` 禁写 `@spin if`、消除语句位 `TyCoverageError` ICE） | **不改 `library/builtin/*.jni`**，可与 `FFI-1` / `P39-1` 错峰推进；直接为后续 `FFI-2`～`4` 跨平台 `.jn` 铺路 |
| **`S3-Spin-2`** | `P-30 v2` | 放开普通泛型 `fn<T>` 内 **10 项闭合内建谓词 `@spin if T is <Pred>`**（定义处双分支全检 + `TrivialCopy`/`SharedValue` 精化）、`JnTypeDict` 槽 10 `pred_mask: u32`（`jrt` + `C99` 双端等价） | 避开 `P39-1` 同改 `jrt.ts` 的窗口 |
| **`S3-Spin-3`** | `P-30 v2` | 放开 **`const fn` 与 `const { ... }`**（退役 `@spin expr`）；升级统一 `ConstEval` 引擎（跨模块读 `.jn`、`struct invariant` 编译期强检、深度 128 / 步数 $10^6$、`SPIN_EVAL_ERROR`）+ `jrt`/`C99` 运行期差分 | **解锁批次 S1 全部 `const fn` 标准库冻结** |
| **`P18-1`** | `P-18 v3` | 无载荷 `enum : IntType` 底层定宽整数、显式判别值 `= ConstExpr`、`.as<Int>()` / `.try_as<Enum>()` | 独立单切片，可在 `P39-1` 后或 `S3-Spin-3` 前后随时插队 |

#### (2) 提案定界与校准轨（纯文档，零代码碰撞，Wave 1 内全部收口）

| 序号 | 提案 | 本波必须完成的定界动作 | 准出标准 |
| :-: | :---: | :--- | :--- |
| **1** | **[`P-30 v2`](../design/specs/proposal/spin_metaprogramming_proposal.md)** | 做一次轻量**现行基线校准**（不推翻 2026-11-18 已拍板 9 项）：① 补齐 C99 后端触点（`pred_mask` C 布局 64 位 80B / 32 位 56B 均零膨胀、`.spun` `static` 内部链接）；② 专卷归宿由旧 `next/11` 对齐净版 **`R19`**（排在 `C02→R18` 后，`C01` 顺延 `R20`）；③ `spin.gc_policy` 对齐已落地 `P-04`（`"cyclic"` / `"rc_only"` / `"forbid"`），明确 `spin.feature` 在 `Tapestry.toml` 无 `[features]` 节前保持门禁；④ 核对 10 项内建谓词与现行 `R03`/`P-33`；⑤ 按附录 D.3 #5 从 `SPIN_EVAL_ERROR` 拆出可见性类诊断码 | 形成简短校准附记，解锁 `S3-Spin-1`～`4` 开工 |
| **2** | **[`P-06 v2`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)** | 安排独立评审并拍板 `P06-Q1`～`Q5`；明确自动合成的 `pub`-only `Debug` 与未来 `P-16 v2` `@meta("debug_skip")` 的衔接契约 | ✅ 2026-12-11 `v2.2` 已整案拍板（`P06-Q1`～`Q11`），就绪进 Wave 2B |
| **3** | **[`P-23b`](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)** | 补全 L0 借用/提前 `break`/`return`/`?` 控制流推演并拍板 `P23b-Q1`～`Q4`（含开放范围与与 `P39-2` 合批方式） | ✅ 2026-12-11 `v1.2` 已整案拍板（`P23b-Q1`～`Q8`），就绪进 Wave 2B |
| **4** | **[`P-16 v2`](../design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md)** | 基于 `P-30 v2` 彻底重写为 **`v2`**：① 限定 `fields_of` / `variants_of` 在 `@spin fn<T>` 模板内经 `.spun/` 展开，循环绑定统一用 **`# `v0.3` 标准库与前置语言底座（含元编程）协同实施总计划

- **状态**：✅ **已拍板生效执行（2026-12-11 用户拍板确认，正式作为 `v0.3` 标准库与前置语言底座统一调度总计划）**
- **制定日期**：2026-12-11
- **起草 Agent**：`agy-design`
- **上位与协同文档**：
  - 全局路线与计划：[`ROADMAP.md`](../../ROADMAP.md)、[`roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md)、[`next_full_implementation_plan.md`](./next_full_implementation_plan.md)（`v3`）、[`todo.md`](./todo.md)
  - 标准库接口与准出红线：[`2026-12-01_std_modules_and_interfaces_plan.md`](./2026-12-01_std_modules_and_interfaces_plan.md)（`v4`）、[`std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`）、[`library/std/CHECKLIST.md`](../../library/std/CHECKLIST.md)
  - 下属细粒度子计划：[`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](./2026-12-06_p02_p39_m0_3_1_landing_plan.md)（`FFI-1`～`4` / `P39-1`～`2` 六切片详规）
  - 承接关系：原 [`2026-12-08_std_foundation_remediation_plan.md`](./archive/2026-12-08_std_foundation_remediation_plan.md) 第一阶段前置清障（`Std-Found-1`～`5`）已 6/6 验收合入并归档；**本计划正式接管其第二/三阶段、延后模块门禁及全部 `v0.3` 协同排期**。
  - 关联活跃提案总索引：[`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md)

---

## 1. 背景与三项核心排期裁定（2026-12-11 锁定）

截至 2026-12-11，`v0.2.0` 已发布（`66097ee3`），`v0.3` 前置编译器排雷（`Ref-0`～`Ref-4b`，编译器 `TEMP = 0`、开放 🔴 Major = `0`）与标准库六大清障切片（`Std-Found-1`～`5`，含 `P-42`、`frozen_jni`、`C5`/`C6`、`R-Std-1`～`7`）已 100% 验收合入。

原路线将编译期元编程三件套（`P-30` `@spin`/`const fn`、`P-16` 结构自省与 `@meta`、`P-29b` 用户变参包 `<...T>`）排在 `v1.0`，但实际推演表明：**三者直接影响 `library/std` 的公开 `.jni` 签名与底座形态**——
- `P-30` 切片 1（平台 `@spin if`）直接解除 `P-02` 与 Layer 3 宿主 OS 模块在 `.jn` 侧做跨平台 FFI 绑定的刚需；
- `P-30` 切片 2（普通泛型 `T is <10项内建谓词>`）直接赋能 `std.collections` / `std.slice` 的 `TrivialCopy` / `NeedsDrop` / `GcTrace` 底层分流；
- `P-30` 切片 3（`const fn` / `const { ... }`）直接决定 `std.time.Duration`、`std.math`、`std.hash`、`std.codec`、`std.cmp` 能否一步到位在 `.jni` 导出 `pub const fn` 常量契约；
- `P-30` 切片 4（`@spin fn<T>` + `@spin for $k` + `.spun/`）解锁 `P-16 v2` 与 `P-29b`，从而与 `P-06 v2` 的 `Debug` / `@meta` 跳过字段、`Tuple<...T>` 通用 Trait 归纳及反射驱动的序列化接口一次对齐，彻底避免标准库两代返工。

据此，本总计划锁定 **三项核心排期裁定**：

1. **裁定一（编译器轨推进主轴）**：**先起跑已 100% 就绪的 `FFI-1` + `P39-1`，同时在推进与空窗期并行推进 `P-30` 基线校准、切片 1～3 实施及 `P-16 v2` / `P-29b` / `P-06 v2` / `P-23b` 提案定稿评审**——做到既有拍板任务零空等、元编程底座不滞后。
2. **裁定二（第一批标准库分波策略）**：**零受影响样板先行，其余待 `const fn` 一次冻结**——
   - **批次 S0（立即可启动的流程样板间）**：人工共创冻结全英文 **`std.mem` + `std.slice`**（`ops`/`search`/`sort`/`mod`），跑通“人工冻结 `.jni` → `frozen_jni` 仅盲写 `.jn` → 双后端 64 位 + **本机 Windows 真 32 位 `--c99-bits32 on`** + `C5` `max_allocs = 0` 硬门禁”全闭环；
   - **批次 S1（`const fn` 到位后一步到位）**：涉及 `const fn` 公共契约的 **`std.cmp`、`std.math`（泛型 `int`/`float`/`mod`）、`std.hash`、`std.rand`、`std.time`（纯值 `Duration`）与 `std.codec`（`hex`/`base64`/`varint`）**，统一待 `P-30` 切片 3（`S3-Spin-3`）验收合入后按终态一次性冻结 `.jni`（零返工）。
3. **裁定三（`v0.3` 标准库交付边界与试金石）**：`v0.3` 必达交付为 **既有 L1～L3 全套 16 个正式版模块 + `P-30`/`P-16 v2`/`P-29b` 元编程三件套底座**，并新增极简反射驱动的 **`std.json`** 纳入 Wave 2 末，作为 **`P-16 v2`（`fields_of` / `@meta` / `TypeInfo`）与 `P-06 v2` 的端到端试金石**（共计 **17 个模块**）。

---

## 2. 全局波次与三轨协同拓扑（Wave 0 ～ Wave 4）

整个 `v0.3` 采用 **三条物理隔离车道** 协同推进：**① 提案定稿轨（纯文档）**、**② 编译器底座轨（`compiler/` + `library/builtin/` + `runtime/c99/`）**、**③ 标准库建设轨（`library/std/`，人工冻结 `.jni` + `frozen_jni` 盲写 `.jn`）**。

```mermaid
flowchart LR
    subgraph W0["Wave 0 & Wave 1：起跑主线 + 提案定界 + S0 样板间 (立即可同步启动)"]
        direction TB
        C_FFI1["FFI-1 (+P39-3 Phantom, 关 D385)\n-> P39-1 (InlineBuf, 顺关 D394/D395)"]
        C_SPIN13["P-30 校准 -> S3-Spin-1 (平台 @spin if)\n-> S3-Spin-2 (T is 10谓词 + pred_mask)\n-> S3-Spin-3 (const fn / const {})"]
        C_P18["P-18 v3 (enum : IntType)\n随时单切片插队"]
        PROP["提案评审收口 (纯文档零冲突):\n1. P-06 v2 评审拍板 (+@meta 分工)\n2. P-23b L0 推演与 Q1~Q4 拍板\n3. P-16 v2 重写与评审拍板\n4. P-29b 起草与评审拍板"]
        STD_S0["批次 S0 (流程样板间):\nstd.mem + std.slice\n人工冻结 .jni -> frozen_jni + 真32位验真"]
    end

    subgraph W2A["Wave 2A：第一批纯计算库全量收割 (带完整 const fn)"]
        direction TB
        STD_S1["批次 S1 (const fn 终态冻结):\nstd.cmp · 泛型 std.math\nstd.hash · std.rand · std.time(Duration)\nstd.codec(hex/base64/varint)\n-> 导出首批 Production 洁净金集"]
    end

    subgraph W2B["Wave 2B：迭代/格式化 + .spun 元编程三件套汇合 + 容器/文本/JSON"]
        direction TB
        C_ITER["P-23b + P39-2 (iter fn / into_iterate)\n-> P-06 v2 (2x2 字符串/FmtWrite/StringBuf/Debug)"]
        C_META["P-30 S3-Spin-4 (@spin fn/for/.spun + R19)\n-> P-16 v2 (typeinfo/fields_of/@meta)\n-> P-29b (用户 <...T> + Tuple Trait)"]
        STD_S2A["批次 S2a (容器正式版):\nstd.collections (7容器 + ArrayVec/SmallVec)\n+ 万步随机状态差分 Fuzz & ASan 零泄漏"]
        STD_S2B["批次 S2b (文本/格式化/反射试金石):\nstd.fmt · std.str · std.path\n+ std.json (P-16 v2 端到端试金石)"]
    end

    subgraph W3["Wave 3：C FFI 闭环 + Layer 3 同步宿主系统标准库"]
        direction TB
        C_FFI24["FFI-2 (std.ffi 6原语 E0613 / ForeignShadowArena)\n-> FFI-3 (@repr(C) union/位域 / extern fn)\n-> FFI-4 (OS PAL BG7 / .h / C02->R18)"]
        STD_S3["批次 S3 (拔除全部 Stage 1 假桩):\nstd.io · std.fs · std.net\nstd.env · std.process · std.time(时钟)"]
    end

    subgraph W4["Wave 4 (M0.3.3)：原生静态优化、工具收口与首轮实证评测"]
        direction TB
        OPT["静态消检 (Arena/GC/RC) · P-11 层一 restrict\nP-43 按实测择项 · 动态字典解 D432\n退役 T23/T24 · jenny query/spindle"]
        EVAL["首轮跨语言实证 (Jenny vs Rust vs Go)\nclang -O3 对标 · JrtProfiler 秩相关校准\nv0.3.0 发布准出"]
    end

    C_SPIN13 ==> STD_S1
    C_FFI1 --> C_ITER
    PROP --> C_ITER
    PROP --> C_META
    C_SPIN13 --> C_META
    C_ITER --> STD_S2A
    C_ITER --> STD_S2B
    C_META --> STD_S2B
    C_FFI1 --> C_FFI24
    C_SPIN13 -. 平台 @spin if .-> C_FFI24
    C_FFI24 ==> STD_S3
    STD_S0 --> STD_S1
    STD_S1 --> STD_S2A
    STD_S2A --> OPT
    STD_S2B --> OPT
    STD_S3 --> OPT
    OPT --> EVAL
```

---

## 3. 分波次实施详表

### 3.1 Wave 0 / Wave 1：起跑 `FFI-1`/`P39-1` + `P-30` 切片 1～3 + 提案收口 + 批次 S0 样板间

#### (1) 编译器底座轨（严格按 §4 防撞表调度）

| 切片代号 | 来源提案 | 核心交付内容（`check` + `jrt` + `C99`） | 关键协同说明 |
| :--- | :---: | :--- | :--- |
| **`FFI-1`** | `P-02 v3.2` + `P-39 v1.2` | 合并 `ptr<T>` 为 `RawPtr`/`RawMutPtr`、`Phantom<T>`（`P39-3`）、块级 `mask [Unsafe]` + `@unsafe_api`、`FfiSafe`、关闭 `D385`、同步 `E42`（详规见 [FFI/P39 子计划](./2026-12-06_p02_p39_m0_3_1_landing_plan.md) §3.2） | **立即首个起跑**；收口后按 `REF-Q3 = B` 复评 `Ref-5` 是否立项 |
| **`P39-1`** | `P-39 v1.2` | `InlineBuf<T: NonView, const N: isize>`（恒 `UniqueMove`、`[0, len)` 活前缀 GC 复合根、`jrt` + `C99` 零泄漏）、同步 `E42`；**顺手收口 `D394`（已拍板选 B）与 `D395`** | 紧接 `FFI-1` 串行修改内建真值源 |
| **`S3-Spin-1`** | `P-30 v2` | 补齐 `D166` `E0109` 门禁起点；放开第一类**平台/静态 `@spin if`**（`.jn` 顶层声明位 + 语句/表达式位、`resolver` 前短路裁剪、`.jni` 禁写 `@spin if`、消除语句位 `TyCoverageError` ICE） | **不改 `library/builtin/*.jni`**，可与 `FFI-1` / `P39-1` 错峰推进；直接为后续 `FFI-2`～`4` 跨平台 `.jn` 铺路 |
| **`S3-Spin-2`** | `P-30 v2` | 放开普通泛型 `fn<T>` 内 **10 项闭合内建谓词 `@spin if T is <Pred>`**（定义处双分支全检 + `TrivialCopy`/`SharedValue` 精化）、`JnTypeDict` 槽 10 `pred_mask: u32`（`jrt` + `C99` 双端等价） | 避开 `P39-1` 同改 `jrt.ts` 的窗口 |
| **`S3-Spin-3`** | `P-30 v2` | 放开 **`const fn` 与 `const { ... }`**（退役 `@spin expr`）；升级统一 `ConstEval` 引擎（跨模块读 `.jn`、`struct invariant` 编译期强检、深度 128 / 步数 $10^6$、`SPIN_EVAL_ERROR`）+ `jrt`/`C99` 运行期差分 | **解锁批次 S1 全部 `const fn` 标准库冻结** |
| **`P18-1`** | `P-18 v3` | 无载荷 `enum : IntType` 底层定宽整数、显式判别值 `= ConstExpr`、`.as<Int>()` / `.try_as<Enum>()` | 独立单切片，可在 `P39-1` 后或 `S3-Spin-3` 前后随时插队 |

#### (2) 提案定界与校准轨（纯文档，零代码碰撞，Wave 1 内全部收口）

| 序号 | 提案 | 本波必须完成的定界动作 | 准出标准 |
| :-: | :---: | :--- | :--- |
| **1** | **[`P-30 v2`](../design/specs/proposal/spin_metaprogramming_proposal.md)** | 做一次轻量**现行基线校准**（不推翻 2026-11-18 已拍板 9 项）：① 补齐 C99 后端触点（`pred_mask` C 布局 64 位 80B / 32 位 56B 均零膨胀、`.spun` `static` 内部链接）；② 专卷归宿由旧 `next/11` 对齐净版 **`R19`**（排在 `C02→R18` 后，`C01` 顺延 `R20`）；③ `spin.gc_policy` 对齐已落地 `P-04`（`"cyclic"` / `"rc_only"` / `"forbid"`），明确 `spin.feature` 在 `Tapestry.toml` 无 `[features]` 节前保持门禁；④ 核对 10 项内建谓词与现行 `R03`/`P-33`；⑤ 按附录 D.3 #5 从 `SPIN_EVAL_ERROR` 拆出可见性类诊断码 | 形成简短校准附记，解锁 `S3-Spin-1`～`4` 开工 |
| **2** | **[`P-06 v2`](../design/specs/proposal/string_formatting_builder_and_literals_proposal.md)** | 安排独立评审并拍板 `P06-Q1`～`Q5`；明确自动合成的 `pub`-only `Debug` 与未来 `P-16 v2` `@meta("debug_skip")` 的衔接契约 | ✅ 2026-12-11 `v2.2` 已整案拍板（`P06-Q1`～`Q11`），就绪进 Wave 2B |
| **3** | **[`P-23b`](../design/specs/proposal/iter_fn_yield_inlining_and_opening_proposal.md)** | 补全 L0 借用/提前 `break`/`return`/`?` 控制流推演并拍板 `P23b-Q1`～`Q4`（含开放范围与与 `P39-2` 合批方式） | ✅ 2026-12-11 `v1.2` 已整案拍板（`P23b-Q1`～`Q8`），就绪进 Wave 2B |
 元变量**（如 `@spin for $f in fields_of<T>()` 与 `$f, $val in fields_of(record)`），彻底根除 2026-11-02 退回时的字典传递冲突；② 对齐现行 `R02`/`R03`/`P-26` 可见性（外部模块禁读私有字段）、`isize`/`usize`、`literal`；③ 明确 `TypeKind`/`MetaAttr`/`FieldInfo`/`VariantInfo`/`TypeInfo` 归属 `library/builtin/`、`@meta` 参数形态与 `E0112`；④ 附 **`std.json`** 最小端到端示例作为设计验真用例 | ✅ 2026-12-11 `v2.2` 已整案拍板（`P16-Q1`～`Q9`），就绪进 Wave 2B |
| **5** | **[`P-29b`](../design/specs/proposal/user_variadic_type_params_proposal.md)** | 从 23 行占位草案扩写为完整提案：① 仅向 `@spin fn` 开放 `<...T: Bound>`、三态形参包 `...args: T` 与元组包 `(...T)`；② `pack_len`/`pack`/`pack_types` 与 `@spin for` 的白盒展开联动及形参包转发；③ 明确元组内建协议归纳维持编译器内建（禁止 `impl<...T>`）；④ `E0117` 收窄为“非 `@builtin` 且非 `@spin fn`”并与 `E0105` 现行分工对齐 | ✅ 2026-12-11 `v1.2` 已整案拍板（`P29b-Q1`～`Q6`），就绪进 Wave 2B |

#### (3) 标准库建设轨（批次 S0：流程样板间，立即可启动）

- **模块范围**：**`std.mem`**（`mem/mod.{jni,jn}`）+ **`std.slice`**（`slice/{ops,search,sort,mod}.{jni,jn}`）。
- **为什么选它们做 S0**：二者完全不依赖 `const fn` 公共契约、不依赖 `P-06`/`P-23b`/`P-39`/`P-02`，且 `std.slice` 包含 `vis = "pkg"` 多子文件、扩展 Trait（`SliceExt`/`MutSliceExt`）、原地算法（`dedup_in_place`、`sort_unstable`）与退化输入复杂度门禁，**是最能全面烤验正式版工作流的双模块样板间**。
- **S0 准出目标**：
  1. 人工交互共创冻结全英文 `.jni`（严守 `R-Std-1`～`R-Std-7`），更新 `Tapestry.toml` 与 `CHECKLIST.md` 为 `Frozen-Blueprint`；
  2. 首跑编排器 `frozen_jni` 盲写 `.jn`；
  3. 实跑 `std_test` 双后端（`jrt` + `C99` 64 位 + **本机 Windows 真 32 位 `--c99-bits32 on`** + `C5` `max_allocs = 0` + 排序退化步数防 $O(N^2)$ + `R-Std-7` 零 CJK），完成独立验收并升格首批 **`Production`**！
  *(注：待 `S3-Spin-2` 落地后，`std.slice` 内部实现可按需用 `@spin if T is TrivialCopy` 走 `memcpy` 加速，属纯内部优化，不改已冻结 `.jni`。)*

---

### 3.2 Wave 2A：第一批纯计算库全量收割（批次 S1，带完整 `const fn` 契约）

- **进入门禁**：`S3-Spin-3`（`const fn` + `const { ... }` + 编译期 `struct invariant` 核验）验收合入，并刷新 `jenny-coding` Skill。
- **分三组滚动冻结 `.jni` → `frozen_jni` 生产**（全部 `max_allocs = 0`）：
  1. **S1-1 核心标量与泛型数学组**：
     - **`std.cmp`**（`Reverse<T>`、`min`/`max`/`clamp`/`*_by*`、`pub const fn then_ordering`；正式挂入 `std/mod.jni`）；
     - **`std.math`**（`math/{int,float,mod}` 彻底去 `_i64`/`_isize` C 后缀，覆盖全 10 整数 + `f32`/`f64`；纯标量数学函数按 `const fn` 能力边界一次性标注 `pub const fn`，强制 $O(1)$ `leading_zeros` / `mul_add` FMA）。
  2. **S1-2 哈希、随机与纯值时间组**：
     - **`std.hash`**（对齐 `P-40` 32 位 `Hasher`/`Fnv1a32` + 64 位 `Fnv1a64`/`SipHasher13`，`fnv1a_32`/`fmix32`/`mix32` 标 `const fn`）；
     - **`std.rand`**（`Rng`/`SplitMix64`/`Xoshiro256PlusPlus`/基于 `widening_mul` 的无偏 `gen_range`/`shuffle`）；
     - **`std.time`（纯值 `Duration` 先行）**：`Duration` 带 `invariant self.nanos < 1_000_000_000u32`，`ZERO`/`from_secs`/`from_millis`/`from_micros`/`from_nanos`/`new`/`as_secs`/`checked_*`/`saturating_*` **一步到位标 `pub const fn`**，支持全局 `const TIMEOUT: Duration = Duration.from_secs(5)` 与编译期不变式强检！
  3. **S1-3 二进制与文本编解码组**：
     - **`std.codec.{hex, base64, varint}`**（`encoded_len`/`decoded_len`/`MAX_VARINT_LEN_64` 标 `const fn`；全部 `*_into` 强制 `max_allocs = 0` 且函数体内无条件越界检返错误）。
- **阶段产出**：导出第一份完整 **`Production` 级洁净 SFT / DPO 金集**（废弃旧 Pilot 单态 `math/int` 语料）。

---

### 3.3 Wave 2B：迭代/格式化 + `.spun/` 元编程三件套汇合 + 批次 S2（容器/文本/JSON）

#### (1) 编译器底座轨（两车道错峰汇合）

| 车道 | 切片顺序 | 核心交付范围 | 解锁对象 |
| :--- | :--- | :--- | :--- |
| **车道 1：迭代与格式化** | **`P23b + P39-2`** → **`P06-1`～`3`** | 1. 开放 `iter fn`/`yield` 借用迭代原位展开与 `into_iterate(own self)` 消费遍历（含 `yield own` 与提前 `break`/`return`/`?` 单次析构）；<br>2. 落地 `P-06 v2`：$2\times 2$ 字符串字面量（`"..."`/`` `...` ``/`f"..."`/`` f`...` `` + `{expr}`）、`FmtWrite`、预置 `ptr - 8` RC 头的零拷贝 `StringBuf`、`Display`/`pub`-only `Debug` 自动合成与 `fmt.write` 流式下沉 | 解锁 **`std.collections`**、**`std.fmt`**、**`std.str`**、**`std.path`** |
| **车道 2：元编程收官** | **`S3-Spin-4`** → **`P16-1`/`P16-2`** → **`P29b-1`** | 1. **`S3-Spin-4`**：`@spin fn<T>` 无约束模板、`@spin for $k in lo..hi`、五步 `.spun/` 两阶段管线（`checkOwnership` 前并入保卫 `FlowImpl`）、C99 `static` 内部链接、三段式回指、三重防膨胀上限与附录 F.6 共享底座，正式新建现行规范 **`R19`（`19_comptime_and_spin.md`）**；<br>2. **`P-16 v2.1`**：`library/builtin/reflect.jni` 非视图只读反射描述符（`TypeInfo`/`FieldInfo`/`VariantInfo`/`MetaAttr` + `const fn` 访问器）、`typename<T>()`/`typeinfo<T>()`/`has_hidden_fields<T>()`、`fields_of`/`variants_of`、声明透明顶层 `@spin for` 与 `@meta`（含 `Debug` 与 `@meta("debug_skip")` 联动）；<br>3. **`P-29b v1.1`**：仅向 `@spin fn` 开放 `<...T: Bound>`、三态形参包与元组包 `(...T)`、`pack`/`pack_types`/`pack_len`、转发与 `E0117` 收窄（元组内建协议归纳维持编译器内建） | 解锁 **`std.json`** 试金石与全语言模板元编程能力 |

#### (2) 标准库建设轨（批次 S2，严格按底座到位解禁）

1. **批次 S2a：`std.collections`**（`P-23b` + `P39-1/2` + `S3-Spin-2` 到位后解禁）：
   - 一次性交付 **`BitSet`、`VecDeque<T>`、`BinaryHeap<T>`、`FlatMap<K, V>`、`HashMap<K, V>`、`HashSet<T>`、`LruCache<K, V>`** 以及基于 `InlineBuf<T, const N>` 的 **`ArrayVec<T, const N>` / `SmallVec<T, const N>`**；
   - 全部容器一步到位支持 `iterate(self)` 借用遍历 + `into_iterate(own self)` 消费遍历 + 双轨单元素访问（`get` `V: Clone` + 通用 `with`/`modify` 闭包），内部采用 `@spin if T is TrivialCopy/NeedsDrop/GcTrace` 分流优化；
   - **硬门禁**：每个有状态容器须通过 **2,000～10,000 步确定性随机方法序列差分 Fuzzing**（`jrt` + `C99` ASan/UBSan 零泄漏零违例）。
2. **批次 S2b：`std.fmt`、`std.str`、`std.path`**（`P-06 v2` + `P-23b` 到位后解禁）：
   - **`std.fmt`**：`FmtError`、`FmtWrite`、`Display`/`Debug`、`InlineTextBuf<const N>`、强类型 `TrivialCopy` 格式包装器（`hex`/`hex0`/`hex_upper`/`bin`/`fixed`/`exp`/`pad_left`/`join`/`debug`）及 `fmt.write`；
   - **`std.str`**（`ascii`/`search`/`transform`/`num`/`mod`）：零 `*_to_vec` 妥协，全用 `iter fn` 惰性切分；
   - **`std.path`**：跨平台词法路径操作 + 惰性 `components` 迭代。
3. **批次 S2c：`std.json`（`P-16 v2` 端到端试金石）**（`P-16 v2` + `P-06 v2` + `std.fmt` + `std.str` 到位后解禁）：
   - **定位**：极简、零过程宏、纯白盒 `.spun/` 驱动的 JSON 编解码正式版模块（`json/mod.{jni,jn}` + 内部 `pkg` 词法/解析器）；
   - **必验能力闭环**：
     - 通用 `@spin fn to_json<T>(val: T) -> String` / `write_json<T>(val: T, out: mut dyn FmtWrite) -> void ! FmtError`（使用 `@spin for $f, $v in fields_of(val)` 读取 `@meta("json", "alias")` 与 `@meta("json_skip")`，在编译期完全折叠字段键名与跳过分支）；
     - 通用 `@spin fn from_json<T>(s: str) -> T ! JsonError`（强类型反序列化，覆盖标量、`String`、`Vec<T>`、`T?`、嵌套 `struct` 与无载荷/有载荷 `enum`，支持未知字段/缺必填字段/类型不匹配清晰报错）；
     - 同步提供轻量动态值 `JsonValue`（可选或作为 `enum` 载体），双后端（`jrt` + `C99` 64/32 位 + ASan/UBSan）全绿，**直接用真实工程场景验收 `P-16 v2` 与 `P-30` `.spun/` 诊断体验**！

---

### 3.4 Wave 3：C FFI 闭环（`FFI-2`～`4`）+ 批次 S3（Layer 3 同步宿主系统标准库）

- **编译器轨**：按 [FFI/P39 子计划](./2026-12-06_p02_p39_m0_3_1_landing_plan.md) 推进 **`FFI-2`** → **`FFI-3`** → **`FFI-4`**（`C02 → R18` 升格、`BG7` 跨平台同步宿主 OS PAL 落地）；其中 `.jn` 侧的 Windows/POSIX 平台差异直接依托 Wave 1 已落地的 **`S3-Spin-1` 顶层 `@spin if spin.target_os == "windows"`** 编写，架构大幅简化。
- **标准库轨（批次 S3：彻底拔除 Stage 1 假桩）**：
  - **`std.io`**（`IO`：`Read`/`Write` 含向 `FmtWrite` 适配、`Cursor`、`BufReader`/`BufWriter`、标准流）；
  - **`std.fs`**（`FileSystem`：`File`、便捷读写、目录与 `Metadata`、惰性目录遍历）；
  - **`std.net`**（`Net`：`Ipv4Addr`/`Ipv6Addr`/`IpAddr`/`SocketAddr` 纯解析 + 阻塞 `TcpStream`/`TcpListener`/`UdpSocket`）；
  - **`std.env`**（`Env`：`get_var`/`args`/`current_dir`/`temp_dir`/`home_dir`，禁线程不安全全局 `set_var`）；
  - **`std.process`**（`Process`：`exit`/`run_status`/防注入 `Command` 构建器）；
  - **`std.time`（时钟扩充）**：在既有纯值 `Duration` 上增补单调时钟 `Instant` 与日历墙钟 `SystemTime`（对齐 [`P-09`](../design/specs/proposal/time_clock_and_fiber_timeout_proposal.md) 同步部分）。

---

### 3.5 Wave 4（`M0.3.3`）：原生优化、工具收口与首轮跨语言实证

1. **原生优化与遗留清债**：Arena 静态消检、GC `E-2`/`E-3` 守卫与成对 RC 消除、`P-11 层一` C99 `restrict` 导出、按实测收益择项落地 [`P-43`](../design/specs/proposal/koka_inspired_rc_reuse_and_c99_runtime_optimization_proposal.md)（`.o` 缓存 / `String` 双模态 RC / `jn_gc_hdr_t` 瘦身）、推进 `R03 §3.2` 动态字典传递（解 `D432`）；退役工具侧 `T23`/`T24`（见 [`docs/ledger/compiler.md`](../ledger/compiler.md)）。
2. **工具链与实证评测**：落地 `jenny query` / `spindle` 多包支撑；在已交付的 `library/std v1`（17 模块）上开展首轮同模型跨语言（Jenny vs Rust vs Go）反事实盲测、`clang -O3` vs `rustc -O3` 性能对标与 `JrtProfiler` 秩相关校准（所有未测数值均为目标值，待实测），完成 `v0.3.0` 发布准出。

---

## 4. 热点文件防撞矩阵与多线并行调度纪律

多 Agent 编排并行推进时，严格遵守以下 **四条文件防撞车道**，避免自动生成物或核心大文件合入冲突：

| 防撞车道 | 热点文件集合 | 并行纪律 | 串行排队列 |
| :--- | :--- | :--- | :--- |
| **车道 A：内建真值源 + 形式化** | `library/builtin/*.jni`<br>`builtins*.gen.ts` / `R17`<br>`formal/` (`E42`) | **严禁双单同时修改** | `FFI-1` → `P39-1` → `P-18 v3` / `P39-2` → `P-06 v2` → `P-16 v2` → `P-29b` |
| **车道 B：语法/诊断/属性真值源** | `reference/14_grammar_reference.md`～`16_attributes_registry.md`<br>`syntax/` + `*-sync` 生成物 | **严禁双单同时修改** | `FFI-1` → `S3-Spin-1` → `S3-Spin-3` / `P-18 v3` → `P-23b` → `P-06 v2` → `S3-Spin-4` → `P-16 v2` → `P-29b` |
| **车道 C：`jrt` 与 `C99` 后端热区** | `runtime/jrt.ts`、`backend/js/`、`backend/lower/`、`backend/c99/` | 改 `JnTypeDict`（`S3-Spin-2`）与改 `InlineBuf`/`ForeignShadowArena`（`P39-1`/`FFI-2`）错峰合入；`S3-Spin-1` 与 `FFI-3` 为前端为主，可安全并行 | `FFI-1` → `P39-1` → `S3-Spin-2` → `S3-Spin-3` → `P23b+P39-2` / `P06` → `S3-Spin-4` → `FFI-2`～`4` |
| **车道 D：标准库与 `std_test`** | `library/std/`、`tools/std_test/` | **与车道 A/B/C 物理零冲突**，全程可与编译器切片并行 | `S0`（`mem`/`slice`）→ `S1`（`cmp`/`math`/`hash`/`rand`/`Duration`/`codec`）→ `S2`（`collections`/`fmt`/`str`/`path`/`json`）→ `S3`（`io`/`fs`/`net`/`env`/`process`/`time` 时钟） |

> **Skill 同步刷新节点**：每次向标准库释放新语法或新原语（① `S3-Spin-3` `const fn` 合入后；② `P-23b`/`P-39`/`P-06 v2` 合入后；③ `S3-Spin-4` + `P-16 v2` 合入后；④ `FFI-4` 合入后），必须先增量刷新 [`.agents/skills/jenny-coding/`](../../.agents/skills/jenny-coding/SKILL.md) 再启动对应批次的 `frozen_jni` 模型盲写。

---

## 5. 标准库全量 17 模块建设总表与硬准出门禁

所有模块严格执行 **四步人工交互冻结 `.jni`**（域级全局共创 → 七条红线 `R-Std-1`～`7` 过筛 → `jenny check --gc-policy=forbid` 预检+负责人拍板 → 冻结合入 `develop` 标 `Frozen-Blueprint`）+ **`frozen_jni` 仅盲写 `.jn`（0 字节改 `.jni`）** + **独立验收升 `Production`**。

| 批次 | 模块名 | 物理子文件（相对 `library/std/`） | 硬前置语言底座 | 元编程 / `const fn` 契约亮点 | 核心准出门禁（除全员双后端 64/32 位 + `R-Std-7` 零 CJK 外） |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **S0** | **`std.mem`** | `mem/mod.{jni,jn}` | 无（立即可动） | 无 | `max_allocs = 0`；`__jn_mem_*` 仅 `std` 可见验真；本机真 32 位 `--c99-bits32 on` |
| **S0** | **`std.slice`** | `slice/{ops,search,sort,mod}.{jni,jn}` | 无（立即可动） | 实现期后续可吃 `S3-Spin-2` `TrivialCopy` 分流 | `ops`/`search`/`sort_unstable*` `max_allocs = 0`；退化输入防 $O(N^2)$ 步数门禁；零 `dedup_to_vec` |
| **S1** | **`std.cmp`** | `cmp/mod.{jni,jn}` | `S3-Spin-3` | `pub const fn then_ordering`；挂入顶层 `std/mod.jni` | `max_allocs = 0`；`min_by_key`/`max_by_key` 单次求键契约 |
| **S1** | **`std.math`** | `math/{int,float,mod}.{jni,jn}` | `S3-Spin-3` | 彻底去 C 后缀泛型化 + 标量纯函数 `pub const fn` | `max_allocs = 0`；`ilog2`/`next_power_of_two`/`lerp` 恒 $O(1)$ 硬件原语 |
| **S1** | **`std.hash`** | `hash/mod.{jni,jn}` | `S3-Spin-3` | `fnv1a_32`/`fmix32`/`mix32` `pub const fn`；对齐 `P-40` | `max_allocs = 0`；32/64 位双层哈希标准向量全绿 |
| **S1** | **`std.rand`** | `rand/mod.{jni,jn}` | `S3-Spin-3` *(可顺手归 S1)* | 种子/状态辅助可选 `const fn`；`u64.widening_mul` 无偏采样 | `max_allocs = 0`；统计分布无模偏置验证 |
| **S1** | **`std.time` (纯值)** | `time/{duration,mod}.{jni,jn}` | `S3-Spin-3` | **`Duration` 构造与算术 `pub const fn` + 编译期 `invariant` 强检** | `max_allocs = 0`；`jrt` + `C99` 双端 `invariant` 违例必拦 |
| **S1** | **`std.codec`** | `codec/{hex,base64,varint,mod}.{jni,jn}` | `S3-Spin-3` | `encoded_len`/`decoded_len`/`MAX_VARINT_LEN_64` `const fn` | 全部 `*_into` 与 `varint` `max_allocs = 0`；函数体内无条件越界检 |
| **S2a** | **`std.collections`** | `collections/{bit_set,vec_deque,binary_heap,flat_map,hash_map,hash_set,lru_cache,array_vec,small_vec,mod}.{jni,jn}` | `P-23b` + `P39-1/2` + `S3-Spin-2` | `@spin if T is TrivialCopy/NeedsDrop/GcTrace`；`iterate` + `into_iterate`；`InlineBuf` | **每容器 2,000～10,000 步确定性随机状态差分 Fuzz** + C99 ASan/UBSan 零泄漏 |
| **S2b** | **`std.fmt`** | `fmt/mod.{jni,jn}` | `P-06 v2` + `P39-1` | `FmtWrite` / `Display` / `pub`-only `Debug`（兼容 `@meta("debug_skip")`）+ `InlineTextBuf<N>` | `InlineTextBuf` 与格式包装器 `max_allocs = 0`；`fmt.write` 零中间 `String` |
| **S2b** | **`std.str`** | `str/{ascii,search,transform,num,mod}.{jni,jn}` | `P-06 v2` + `P-23b` | 零拷贝 `StringBuf` + `iter fn` 惰性切分（零 `*_to_vec`） | 严格 UTF-8 边界无条件检查；Eisel-Lemire/数值解析极端边界全绿 |
| **S2b** | **`std.path`** | `path/mod.{jni,jn}` | `P-23b` | `iter fn` 惰性 `components` 迭代 | Windows/POSIX 双路径规则词法测试全绿 |
| **S2c** | **`std.json`** *(试金石)* | `json/{lexer,parser,mod}.{jni,jn}` | **`P-16 v2`** + `P-06 v2` + `S3-Spin-4` | **`@spin fn to_json/write_json/from_json<T>` + `fields_of` + `@meta("json", ...)` / `@meta("json_skip")`** | 编译期折叠零运行期字段名循环；`.spun` 诊断三段回指可读；双后端 ASan 零泄漏 |
| **S3** | **`std.io`** | `io/mod.{jni,jn}` | `FFI-4` + `P-06 v2` | `Write` 适配 `FmtWrite`；`S3-Spin-1` 平台分支 | 拔除假桩；缓冲读写与 `E0204` `IO` 效果门禁全绿 |
| **S3** | **`std.fs`** | `fs/mod.{jni,jn}` | `FFI-4` + `P-23b` | `S3-Spin-1` 跨平台 Win32/POSIX PAL 绑定；惰性目录遍历 | Windows/Linux 双宿主真实文件/目录集成测试 + `FileSystem` 效果门禁 |
| **S3** | **`std.net`** | `net/{addr,mod}.{jni,jn}` | `FFI-4` | `S3-Spin-1` Winsock/POSIX 平台分支 | 本机回环 TCP/UDP 收发测试 + `Net` 效果门禁 |
| **S3** | **`std.env`** / **`std.process`** / **`std.time`(时钟)** | `env/`, `process/`, `time/mod` | `FFI-4` + `P-09` | `S3-Spin-1` 跨平台分支；`Instant`/`SystemTime` 复用 S1 `Duration` | 真实子进程/环境变量/单调时钟验证 + `Env`/`Process` 效果门禁 |

---

## 6. 联动刷新状态与立即启动动作

### 6.1 关联文档联动刷新（已同批同步 ✅）
1. 已归档收官的 [`2026-12-08_std_foundation_remediation_plan.md`](./archive/2026-12-08_std_foundation_remediation_plan.md) 至 `docs/plan/archive/`（通过 `docs_links.ts --move` 零断链重定向）；
2. 已同步刷新 [`docs/design/specs/proposal/README.md`](../design/specs/proposal/README.md)（将 `P-30`、`P-16`、`P-29b` 排期由 `v1.0` 上提至 `v0.3` 并更新依赖图与梯队）；
3. 已同步刷新 [`next_full_implementation_plan.md`](./next_full_implementation_plan.md) §4、[`roadmap_v0.3.md`](../roadmap/roadmap_v0.3.md)、[`2026-12-01_std_modules_and_interfaces_plan.md`](./2026-12-01_std_modules_and_interfaces_plan.md)（升级 `v5` 补标 `const fn` 契约、`S0`–`S3` 分波与 `std.json`）、[`todo.md`](./todo.md) 与 [`MEMORY.md`](../../MEMORY.md) §1。

### 6.2 立即并行启动的三件事（第 1 周焦点）
1. **编译器轨**：起草并派发 **`FFI-1`** 实施单（含 `P39-3` `Phantom<T>` 与关闭 `D385`），打响 `v0.3` 第一枪；
2. **标准库轨（批次 S0 样板间）**：人工交互共创冻结 **`std.mem` + `std.slice`** 全英文 `.jni`，走通首张 `frozen_jni` 盲写与本机 Windows 真 32 位 `--c99-bits32 on` 验真；
3. **提案定界轨**：同步完成 **`P-30 v2` 现行基线校准附记**，并启动 **`P-06 v2` 评审** 与 **`P-16 v2` 重写**。
