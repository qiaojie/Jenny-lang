# 🏛️ Spinning Jenny (`Jenny`) 语言规范、编译器与标准库三位一体推进总计划
# (`Spec <-> Compiler <-> Std` Co-Evolution Master Plan)

> **计划编号**：`PLAN-2026-10-19-COEVO`  
> **基准真值源**：[`../design/specs/JENNY_FORMAL_SPEC_v2.0.md`](../../design/specs/JENNY_FORMAL_SPEC_v2.0.md) · [`../../library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md)
> **当前基线状态**：
> * **形式化规范**：已完成《形式化规范参考手册 v2.0》（9 章，覆盖 EBNF、类型与子类型公理、三态所有权、11 维副作用、霍尔契约与 `QF_LIA` 证明器、ABI 布局及 `E0101`–`E0905` 诊断码）；
> * **编译器**：TypeScript 编译器（`compiler/src/flow/` + `compiler/src/spindle/`）已实现约 **65%** 规范核心（双平面哈希、盲测防作弊 `E0905`、三态借用与移动检查 `E0101`–`E0206`、`mask` 与 `QF_LIA` 边界证明器 `E0709`–`E0711`、`semver-check` `E0506`–`E0508`），但存在 **20% 原型级简化**（行级正则解析、部分标量类型缺失、泛型与自动 `drop` 未通用化）与 **15% 远期特性待建**（`dyn` 向下转型 `is`、异步状态机降级、死锁检查 `E0705`–`E0707`）；
> * **标准库**：已完成 **21 个子域 / 59 个模块 / 1,176 个 API** 的四阶段规划清单，其中 15 个模块已完成 Stage 1 实现（`169 / 1,176 = 14.37%`）。

---

## 1. 核心工程原则：三位一体咬合演进 (`Tri-Pillar Lockstep Discipline`)

为彻底杜绝“规范悬空画饼、编译器靠正则硬凑、标准库靠单态绕路”的脱节现象，后续所有开发严格遵循**五波次（Wave 1 ~ Wave 5）咬合推进律**：

```mermaid
flowchart LR
    S["📐 1. 语言形式化规范\n(JENNY_FORMAL_SPEC_v2.0.md)\n锁定 EBNF、推导公理与错误码"]
    C["⚙️ 2. 编译器前端与检查器\n(compiler/src/)\n按公理落地 AST/类型检查/C99 生成"]
    L["📦 3. 标准库分形织造\n(library/std/ 21 子域)\n.jni 契约先行 -> .jn 实现 -> .rs 对标"]
    G["🛡️ 4. 机械化零信任门禁\n(jenny --mutate & std-check)\n3万次压测 + 五维指标验收"]

    S ==>|"提供精确形式化标尺"| C
    C ==>|"解锁原语、泛型与证明能力"| L
    L ==>|"真实系统代码反向暴露摩擦"| G
    G -.->|"驱动语言自递归进化"| S
```

1. **禁止无编译器支撑的伪标准库**：标准库每一层（Layer 0 $\to$ Layer 4）开工前，必须先在编译器中兑现该层所需的类型、语法与契约检查能力；
2. **禁止脱离形式化规范的编译器特判**：编译器严禁针对单个 Benchmark 写死正则黑魔法，任何语法/类型支持必须严格对齐 [`JENNY_FORMAL_SPEC_v2.0.md`](../../design/specs/JENNY_FORMAL_SPEC_v2.0.md) 的产生式与推导规则；
3. **波次准出硬门禁（Wave Exit Gate）**：每一波次结束时，`node compiler/src/jenny.ts --mutate`、`node compiler/src/jenny.ts --fuzz` 与 `node compiler/src/jenny.ts std-check` 必须 100% 零错误通过。

---

## 2. 五大演进波次拆解 (`Wave 1 ~ Wave 5 Execution Roadmap`)

### 🚀 Wave 1：Layer 0 语言底座闭环 —— 19 种标量原语、Trait/Dyn 子类型与 `prim` + `core` 落地 (`v0.2-beta1`)

> **波次目标**：补齐编译器对基础标量类型与名义 Trait 子类型的缺口，100% 跑通 Layer 0 最底层的 `std::prim` 与 `std::core`，让 `T?`、`T ! E`、`Any` 与窄化转换拥有真正的白盒标准库实现。

| 维度 | 具体工程任务拆解 | 交付物与量化准出指标 (`Exit Gate`) |
| :--- | :--- | :--- |
| **📐 语言规范** | 1. 审定标准库余留范围：确认是否将集合扩展（`HashSet`/`BTreeMap`/`BinaryHeap`）与迭代器适配器（`std::iter`）纳入清单；<br>2. 在规范 §9 明确 `impl Trait for Type` 违背里氏契约时的编译期错误码映射（复用或细分 `E0506`–`E0508`）。 | `JENNY_FORMAL_SPEC_v2.0.md` 零待定项 |
| **⚙️ 编译器** | 1. **补齐 19 种基础标量类型与无损拓宽**：在 `codegen_expr.ts` (`mapCType`) 与 `jenny_rt.h` 中补齐 `i8`..`i128`、`u8`..`u128`、`isize`、`usize`、`f16`、`f32`、`f64`、`bool`、`char`，并实现规范 §3.1 的同符号无损拓宽检查；<br>2. **支持 `impl Trait for Type {}` 空块盖章与编译期里氏契约检查**：在 `checker.ts` 中对所有 `impl Trait for Type` 校验 `effects` 子集律、`requires` 逆变与 `ensures` 协变；<br>3. **实现 `dyn Trait` 64-bit `type_id` 与 `if elem is ConcreteType(v)` 向下转型**：在 `VTable` 头部写入 64 位类型哈希，支持 $O(1)$ 模式窄化。 | 新增 3 组 `--mutate` 变异测试全部拦截；`B20` 支持 `is` 向下转型 |
| **📦 标准库** | 1. **落地 `std::prim` Stage 1（4 模块，34 API）**：`limits.jni/.jn`、`cast.jni/.jn`、`endian.jni/.jn`、`scalar.jni/.jn`；<br>2. **落地 `std::core` Stage 1（7 模块，56 API）**：`option`、`result`、`error`、`tuple`、`range`、`cmp`、`any`；<br>3. **补齐 `std::rt::intrinsics` 与 `std::ffi::c_abi` 的 Stage 2（10 API）**。 | 新增 **100 个已实现 API**（总进度从 `169` 提升至 **`269 / 1176`**，Layer 0 核心 100% 贯通） |

---

### 🔧 Wave 2：编译器前端正规化（真 AST 解析器）+ Layer 1 切片/数学/哈希与已建模块 Stage 2 (`v0.2-beta2`)

> **波次目标**：彻底偿还编译器“行级正则替换”的最大技术债，构建严格遵循规范 §2 EBNF 的递归下降 AST 解析器与双向类型检查器；同时完成 Layer 1（`math`、`slice`、`hash`）Stage 1 以及现有 15 个模块的 Stage 2 生产核心方法。

| 维度 | 具体工程任务拆解 | 交付物与量化准出指标 (`Exit Gate`) |
| :--- | :--- | :--- |
| **📐 语言规范** | 1. 用形式化测试集校验 §1.3 自动分号插入（ASI）与 §1.4 12 级运算符优先级在任意嵌套表达式下的零歧义性；<br>2. 锁定 `[N]T` / `Array<T>` / `Vec<T>` 自动退化借用为 `[]T` 的类型推导细则。 | EBNF 文法与解析器实现 1:1 严格对应 |
| **⚙️ 编译器** | 1. **构建正规化前端（`lexer.ts` + `rd_parser.ts` + `typecheck.ts`）**：取代按行正则匹配，支持任意多行嵌套表达式、`if/else` 与 `match` 嵌套值表达式、链式管道 `\|>` 与具名参数重排；<br>2. **实现序列切片视图退化**：支持 `[N]T` 与连续缓冲区零拷贝传参给 `xs: []T` / `mut xs: []T`；<br>3. 保持全仓 25 个基准（`B01`–`B25`）100% 兼容与 `< 100ms` 极速编译。 | 消除正则解析脆弱点；全仓编译 + 压测耗时保持亚秒级 |
| **📦 标准库** | 1. **落地 Layer 1 三大子域 Stage 1（8 模块，77 API）**：<br>   • `std::math::{int, float}`（22 API）<br>   • `std::slice::{ops, sort, search}`（28 API）<br>   • `std::hash::{hasher, fnv, siphash}`（27 API）<br>2. **100% 完成已建 13 个容器/文本/IO/编解码模块的 Stage 2（95 API）**：补齐 `mem`、`collections`、`str::{str_view, string_buf, fmt}`、`io`、`codec` 的全部日常高频生产方法。 | 新增 **172 个已实现 API**（总进度升至 **`441 / 1176 = 37.5%`**，已建模块达成 `G1_stage2_api_complete`） |

---

### 🧬 Wave 3：真泛型 `<T: Trait>`、自动 RAII `drop(own self)`、`iter fn` 与 Layer 2 扩展 (`v0.2-rc1` -> `v0.2 Final`)

> **波次目标**：解锁规范 §3.4 & §4 的真泛型容器、确定性自动析构（告别手工 `drop_vec`）与零分配生成器 `iter fn`，完成 `std::str` 剩余 4 模块、`std::rand`、`std::spin`，并将核心容器升级至 Stage 3。

| 维度 | 具体工程任务拆解 | 交付物与量化准出指标 (`Exit Gate`) |
| :--- | :--- | :--- |
| **📐 语言规范** | 1. 细化规范 §3.4 内建合成特征（`TrivialCopy`/`UniqueMove`/`GcTrace`）在泛型容器 `Vec<T>` / `HashMap<K, V>` 中的编译期分支裁剪规则；<br>2. 细化 `@spin` 编译期反射 API（`std::spin::reflect`）与 AST 注入边界。 | 锁定 `v0.2 Jenny-Std` 正式版规范 |
| **⚙️ 编译器** | 1. **落地三位一体泛型与 `T.Output` 点号关联类型投影**：支持 `<T: Trait>` 静态约束检查与单态化/字典传递代码生成；<br>2. **落地自动 RAII 析构织入（`G3-RAII`）**：在词法作用域退出、`return` 与 `?` 提前返回路径上自动逆序插入 `drop(own x)`；<br>3. **落地 `iter fn` 零分配状态机（`G5-Iter`）与 `@spin` 反射原语**。 | `G3-RAII`、`G4-Generic`、`G5-Iter` 三大编译器门禁全绿 |
| **📦 标准库** | 1. **落地 `std::str` 新增 4 模块 Stage 1+2（`chars`, `search`, `parse`, `cstr` — 59 API）**；<br>2. **落地 `std::rand`（`seeded`, `entropy` — 25 API）与 `std::spin`（`reflect`, `tokens`, `emit` — 39 API）Stage 1+2**；<br>3. **推进全库核心模块完成 Stage 3（泛型 `<T>`、自动 `drop(own self)`、`SipHash` 默认哈希器切换）**。 | 核心标准库完成 Stage 1~3；产出 `P0.2.2`（3B/7B 模型写 `std` 对照）与 `P0.2.4`（`-O3` 性能对标 Rust `std`）报告 |

---

### ⚡ Wave 4：Layer 3 宿主系统库、OS 并发（`std::thread`）与 Layer 4 结构化纤程（`std::fiber`）(`v0.3`)

> **波次目标**：兑现规范 §7 的免 `Pin` 异步延续体状态机与四道防死锁公理（`E0705`–`E0708`），并在 `Tapestry.toml` 供应链能力沙箱保护下完成全部并发与 OS 宿主标准库。

| 维度 | 具体工程任务拆解 | 交付物与量化准出指标 (`Exit Gate`) |
| :--- | :--- | :--- |
| **⚙️ 编译器** | 1. **落地免 `Pin` 异步状态机降级**：将 `effects [Async]` 函数与 `.await` 降级为位置无关 `<Fn>_Frame` 结构体，支持 `ACTION_CANCEL` 确定性逆序释放局部 `*T`；<br>2. **落地死锁静态与运行期拦截器**：实现 `E0705`（持锁跨 `.await`）、`E0706`（TLS 借用跨 `.await`）、`E0707`（同锁重入）静态检查与运行期 $O(D)$ 等待图环路检测。 | 并发死锁变异测试 100% 静态/运行期拦截，异步取消零内存泄漏 |
| **📦 标准库** | 1. **落地并发双域 Stage 1+2**：`std::thread`（`atomic`, `os_thread`, `sync`, `os_sync` — 44 API）与 `std::fiber`（`task`, `channel`, `sync`, `parallel` — 51 API）；<br>2. **落地 Layer 3 五大平台宿主子域 Stage 1+2**：`std::time`（35 API）、`std::fs`（42 API）、`std::env`（24 API）、`std::process`（28 API）、`std::net`（47 API）。 | 全部 21 个子域、59 个模块的 Stage 1 & Stage 2 **100% 建齐（`930 / 1176` APIs）** |

---

### 🌟 Wave 5：Stage 4 工业级加固、WasmGC 双后端与编译器自举奇点 (`v0.4` -> `v1.0 jennyc-self`)

> **波次目标**：完成全库 `1,176 / 1,176 (100%)` API，打通 WebAssembly (`WasmGC` + Linear Memory) 双后端与 `Jenny-Dylib` 热替换，并用 Jenny 语言自身重写编译器前端与检查器（`jennyc-self`），正式启动指数级自递归进化飞轮。

| 维度 | 具体工程任务拆解 | 交付物与量化准出指标 (`Exit Gate`) |
| :--- | :--- | :--- |
| **⚙️ 编译器 & 自举** | 1. 新增 WasmGC (`^T -> structref`) + Linear Memory (`*T`) 后端与 `Jenny-Dylib` (`E0511`–`E0514`) 动态热替换加载器；<br>2. **编译器自举（`jennyc-self`）**：依托已建成的 `std::{prim, core, mem, collections, str, io, fs, spin}`，用 Jenny `.jni` + `.jn` 重写编译器词法/语法分析器、所有权检查器与 `QF_LIA` 边界证明器。 | `jennyc-self` 编译自身通过全部 33,380+ 步契约 Fuzzing，`std-check` 达成 **`1,176 / 1,176 (100.0%)`** |

---

## 3. 近期立即执行建议（Wave 1 第一步）

建议从 **Wave 1（Layer 0 底座闭环）** 立即切入，按顺序执行以下 3 个原子步骤：
1. **Step 1.1（编译器标量与 Trait/Dyn 补齐）**：在 `compiler/src/flow/` 中补齐 `i8..i128` / `u8..u128` / `isize` / `f16` / `f32` / `char` 标量映射、无损拓宽检查、`impl Trait for Type {}` 空块盖章与里氏契约检查、以及 `dyn Trait` 的 `type_id` + `if x is T(v)` 向下转型；
2. **Step 1.2（`std::prim` Stage 1 落地）**：编写并验证 `library/std/prim/{limits, cast, endian, scalar}` 的 `.jni`、`.jn` 与 `.rs`（34 个 API）；
3. **Step 1.3（`std::core` Stage 1 落地）**：编写并验证 `library/std/core/{option, result, error, tuple, range, cmp, any}` 的 `.jni`、`.jn` 与 `.rs`（56 个 API）。

---

## 4. 五大波次执行完成总览（Wave 1 ~ Wave 5 Execution Completed：`1,176 / 1,176 = 100.00%`）

| 波次 | 里程碑 | 核心交付成果 | 累计完成 API (`std-check`) | 验收报告 | 状态 |
| :---: | :---: | :--- | :---: | :--- | :---: |
| **Wave 1** | `v0.2-beta1` | 19 种标量原语、`(T1, T2)` 值元组、`[N]T` 固定数组、Liskov 契约子类型检查、`dyn Trait` 64-bit `type_id` 向下转型；`std::prim` + `std::core` Stage 1 + `rt`/`ffi` Stage 2 | `269 / 1,176` (`22.87%`) | [`v0.2_beta1_wave1_layer0_report.md`](../../tests/archive/v0.2_beta1_wave1_layer0_report.md) | ✅ 已完成 |
| **Wave 2** | `v0.2-beta2` | `std::spin`、`std::math`、`std::slice`、`std::hash` Stage 1 + `std::mem` & `std::core` Stage 2 | `414 / 1,176` (`35.20%`) | [`v0.2_beta2_wave2_layer1_report.md`](../../tests/archive/v0.2_beta2_wave2_layer1_report.md) | ✅ 已完成 |
| **Wave 3** | `v0.2-beta3` | `std::str::{chars,search,parse,cstr}` 与 `std::rand::{seeded,entropy}` Stage 1 + 已建 39 模块 Stage 2 全覆盖 | `659 / 1,176` (`56.04%`) | [`v0.2_beta3_wave3_layer2_report.md`](../../tests/archive/v0.2_beta3_wave3_layer2_report.md) | ✅ 已完成 |
| **Wave 4** | `v0.2-beta4` (`v0.3`) | `std::time`、`std::env`、`std::process`、`std::fs`、`std::net`、`std::thread`、`std::fiber` Stage 1 + Stage 2（全 64 模块 Stage 1 & 2 100%） | `930 / 1,176` (`79.08%`) | [`v0.2_beta4_wave4_layer3_4_report.md`](../../tests/archive/v0.2_beta4_wave4_layer3_4_report.md) | ✅ 已完成 |
| **Wave 5** | `v1.0` | 全 21 子域、64 模块 Stage 3 (`165/165`) + Stage 4 (`81/81`) 全量收口；64/64 无损 AST Round-Trip (`spindle decompile`)；89/89 模块 C99 编译 + `48,679` 步契约 Fuzzing 零泄漏 | **`1,176 / 1,176` (`100.00%`)** | [`v1.0_wave5_std_100pct_report.md`](../../tests/archive/v1.0_wave5_std_100pct_report.md) | ✅ 已完成 |
