# 🏛️ Spinning Jenny (`std`) 标准库顶层意图蓝图与分级演进总纲 (`std/CHECKLIST.md`)

> **文档定位**：本文件是 `std/` 标准库根级总纲（**L1 Root Blueprint**）。具体每个模块按 4 阶段（`Stage 1 ~ Stage 4`）拆解的 API 签名清单，采用**分形下沉（Fractal Co-location）**原则分别维护在各子目录的 `std/<domain>/CHECKLIST.md` 中，以保持最小上下文体积并支持多子 Agent 零冲突并行推进。  
> **自动化审计命令**：`node compiler/src/jenny.ts std-check [--domain <domain>] [--stage <1|2|3|4>]`

---

## 1. 意图编程四步反馈闭环 (`Intent -> .jni -> .jn -> Verify` Closed Loop)

在 `std` 标准库的每一层、每一阶段建设中，人类架构师、主 Agent 与子 Agent 必须严格遵循以下**四步渐进式纺纱闭环**：

```mermaid
flowchart LR
    P["1. 领域意图规划 (Plan)\n在 std/<domain>/CHECKLIST.md\n锁定阶段目标与不变量意图"]
    JNI["2. 蓝图契约先行 (.jni)\n先写 .jni 函数签名 + effects\n+ requires/ensures + @example"]
    JN["3. 白盒实现织入 (.jn & .rs)\n在冻结的 .jni 契约约束下\n编写 .jn 实现与 .rs 对标"]
    V["4. 机械化验收与反馈 (Verify)\njenny_flow 沙箱 + Fuzz + TCR\n+ spindle std-check 自动打勾"]

    P ==> JNI ==> JN ==> V
    JNI -. "发现底层能力缺口\n反馈至下层模块" .-> P
    JN -. "发现编译器/原语摩擦\n向上反馈修复工具链" .-> JNI
    V ==>|"100% 达标后勾选 [x]\n进入下一 Stage / 上层子域"| P
```

1. **阶段一：规划先行 (`Plan` — `std/<domain>/CHECKLIST.md`)**
   * 明确该子域的职责边界、依赖的下层子域，以及按 `Stage 1` ~ `Stage 4` 切分的 API 目标列表。
2. **阶段二：蓝图与契约冻结 (`Blueprint First` — `<mod>.jni`)**
   * **严禁跳过 `.jni` 直接写 `.jn`**！子 Agent 必须先在 `<mod>.jni` 中将规划的 API 转化为精确的形式化签名、`effects` 副作用标签、`requires ... else Err` 前置条件、`ensures` 后置保证以及正反双向 `@example` 验收测试。
   * 运行 `spindle std-check --domain <d>` 检验 **`Blueprint Gate (.jni)`** 是否已 100% 覆盖本阶段规划。
3. **阶段三：受契约约束的实现 (`Weave` — `<mod>.jn` & `<mod>.rs`)**
   * 在不篡改 `.jni` 契约的前提下编写 `.jn` 实现代码及等价的 `.rs` 对照实现；若遇到底层原语不足，遵循自底向上层级反馈补充底层模块。
4. **阶段四：零信任验收与闭环勾选 (`Verify & Check-Off`)**
   * 运行 `jenny_flow.py <mod>.jni`（原生 C99 编译 + `@example` + `--fuzz v2` 零泄漏）与 `spindle std-check --domain <d> --stage <N>`；全绿通过后勾选子目录 `CHECKLIST.md` 中的 `[x]`。

---

## 2. 四阶段迭代路线定义 (`4-Stage Iteration Roadmap`)

每个子目录下的每个模块均按以下 **4 个递进阶段** 组织 API 清单：

| 迭代阶段 | 阶段名称 | 核心定位与允许的阶段性简化 | 准出验收红线 (`Exit Gate`) |
| :---: | :--- | :--- | :--- |
| **`Stage 1`** | **最小契约骨架 (`Skeleton`)** | 打通核心内存布局、`invariant` 结构不变式与最基础的 7~14 个 CRUD 原语；允许单态 `i64` 与手工 `drop_xxx(mut self)`。 | `G2-Contract` + `G6-Verify` 100% 通过 *(已完成 `576 / 576` ✅)* |
| **`Stage 2`** | **生产核心方法面 (`Core APIs`)** | **在不改动编译器大特性的前提下，100% 补齐日常生产高频方法**（首尾访问、高效删除、批量扩缩容、搜索排序、切片分割、数值解析、LE/BE 字节序读写等）。 | 本阶段所有 API 在 `.jni` 与 `.jn` 中 **100% 实现并通过双向 `@example`** *(已完成 `354 / 354` ✅)* |
| **`Stage 3`** | **泛型、Trait 与自动 RAII (`Generics & Iter`)** | 消除早期单态与手工释放简化：升级为真泛型 `<T>` / `<K: Hash + Eq, V>`、切换至自动 `fn drop(own self)`、提供零分配 `iter fn` 与 `Clone`/`Eq`/`Formattable` 标准特征。 | `G3-RAII` + `G4-Generic` + `G5-Iter` 门禁全绿 *(已完成 `165 / 165` ✅)* |
| **`Stage 4`** | **工业级性能与系统加固 (`Production v1.0`)** | 零拷贝原生切片 `[]T` 互转、Arena 区域容器绑定、SIMD 向量化加速路径、跨平台 OS 边界完备与百万步长稳 Fuzzing。 | `-O3` 性能达 Rust `std` 的 $0.9\times \sim 1.05\times$，锁定 `1.0` ABI *(已完成 `81 / 81` ✅)* |

---

## 3. 子域分层依赖架构与分级清单索引 (`Sub-Domain Checklist Index`)

标准库按**自底向上（Bottom-Up Layering）**分为 4 个依赖层级。派发子 Agent 时，可按层级推进或同层多子域完全并行：

| 层级 | 子域目录 | 子域分级清单路径 (`L2 Checklists`) | 包含模块 (`L3 Modules`) | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (泛型/RAII) | Stage 4 (v1.0 加固) | 总进度 |
| :---: | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **Layer 0**<br>*(标量原语层)* | **`std::prim`** | 📄 **[`./prim/CHECKLIST.md`](./prim/CHECKLIST.md)** | `limits`, `cast`, `endian`, `scalar` | `34 / 34` ✅ | `20 / 20` ✅ | `11 / 11` ✅ | `4 / 4` ✅ | **69 / 69** (`100.0%`) |
| **Layer 0**<br>*(语言原语层)* | **`std::core`** | 📄 **[`./core/CHECKLIST.md`](./core/CHECKLIST.md)** | `option`, `result`, `error`, `tuple`, `range`, `cmp`, `any` | `56 / 56` ✅ | `35 / 35` ✅ | `16 / 16` ✅ | `8 / 8` ✅ | **115 / 115** (`100.0%`) |
| **Layer 0**<br>*(底座原语层)* | **`std::rt`** | 📄 **[`./rt/CHECKLIST.md`](./rt/CHECKLIST.md)** | `intrinsics` | `22 / 22` ✅ | `5 / 5` ✅ | `3 / 3` ✅ | `2 / 2` ✅ | **32 / 32** (`100.0%`) |
| **Layer 0**<br>*(底座 FFI 层)* | **`std::ffi`** | 📄 **[`./ffi/CHECKLIST.md`](./ffi/CHECKLIST.md)** | `c_abi` | `13 / 13` ✅ | `5 / 5` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **21 / 21** (`100.0%`) |
| **Layer 0**<br>*(编译期元编程层)* | **`std::spin`** | 📄 **[`./spin/CHECKLIST.md`](./spin/CHECKLIST.md)** | `reflect`, `tokens`, `emit` | `24 / 24` ✅ | `15 / 15` ✅ | `8 / 8` ✅ | `3 / 3` ✅ | **50 / 50** (`100.0%`) |
| **Layer 1**<br>*(内存层)* | **`std::mem`** | 📄 **[`./mem/CHECKLIST.md`](./mem/CHECKLIST.md)** | `raw_buf`, `arena` | `14 / 14` ✅ | `9 / 9` ✅ | `3 / 3` ✅ | `3 / 3` ✅ | **29 / 29** (`100.0%`) |
| **Layer 1**<br>*(数值层)* | **`std::math`** | 📄 **[`./math/CHECKLIST.md`](./math/CHECKLIST.md)** | `int`, `float` | `22 / 22` ✅ | `14 / 14` ✅ | `7 / 7` ✅ | `3 / 3` ✅ | **46 / 46** (`100.0%`) |
| **Layer 1**<br>*(切片层)* | **`std::slice`** | 📄 **[`./slice/CHECKLIST.md`](./slice/CHECKLIST.md)** | `ops`, `sort`, `search` | `28 / 28` ✅ | `16 / 16` ✅ | `9 / 9` ✅ | `4 / 4` ✅ | **57 / 57** (`100.0%`) |
| **Layer 1**<br>*(哈希层)* | **`std::hash`** | 📄 **[`./hash/CHECKLIST.md`](./hash/CHECKLIST.md)** | `hasher`, `fnv`, `siphash` | `27 / 27` ✅ | `15 / 15` ✅ | `8 / 8` ✅ | `4 / 4` ✅ | **54 / 54** (`100.0%`) |
| **Layer 2**<br>*(容器与文本层)* | **`std::collections`** | 📄 **[`./collections/CHECKLIST.md`](./collections/CHECKLIST.md)** | `vec`, `vec_deque`, `hash_map`, `lru_cache` | `45 / 45` ✅ | `32 / 32` ✅ | `13 / 13` ✅ | `5 / 5` ✅ | **95 / 95** (`100.0%`) |
| **Layer 2**<br>*(容器与文本层)* | **`std::str`** | 📄 **[`./str/CHECKLIST.md`](./str/CHECKLIST.md)** | `str_view`, `string_buf`, `fmt`, `chars`, `search`, `parse`, `cstr` | `80 / 80` ✅ | `48 / 48` ✅ | `21 / 21` ✅ | `12 / 12` ✅ | **161 / 161** (`100.0%`) |
| **Layer 2**<br>*(随机数层)* | **`std::rand`** | 📄 **[`./rand/CHECKLIST.md`](./rand/CHECKLIST.md)** | `seeded`, `entropy` | `15 / 15` ✅ | `10 / 10` ✅ | `5 / 5` ✅ | `2 / 2` ✅ | **32 / 32** (`100.0%`) |
| **Layer 3**<br>*(流与编解码层)* | **`std::io`** | 📄 **[`./io/CHECKLIST.md`](./io/CHECKLIST.md)** | `cursor`, `buf_io`, `path_buf` | `22 / 22` ✅ | `18 / 18` ✅ | `6 / 6` ✅ | `5 / 5` ✅ | **51 / 51** (`100.0%`) |
| **Layer 3**<br>*(流与编解码层)* | **`std::codec`** | 📄 **[`./codec/CHECKLIST.md`](./codec/CHECKLIST.md)** | `varint` *(注：`hex_base64`/`json_scan` 剥离至外部用户包)* | `7 / 7` ✅ | `8 / 8` ✅ | `1 / 1` ✅ | `0 / 0` ✅ | **16 / 16** (`100.0%`) |
| **Layer 3**<br>*(平台时间层)* | **`std::time`** | 📄 **[`./time/CHECKLIST.md`](./time/CHECKLIST.md)** | `duration`, `instant`, `clock` | `22 / 22` ✅ | `13 / 13` ✅ | `7 / 7` ✅ | `3 / 3` ✅ | **45 / 45** (`100.0%`) |
| **Layer 3**<br>*(文件系统层)* | **`std::fs`** | 📄 **[`./fs/CHECKLIST.md`](./fs/CHECKLIST.md)** | `file`, `dir`, `meta` | `26 / 26` ✅ | `16 / 16` ✅ | `8 / 8` ✅ | `4 / 4` ✅ | **54 / 54** (`100.0%`) |
| **Layer 3**<br>*(环境变量层)* | **`std::env`** | 📄 **[`./env/CHECKLIST.md`](./env/CHECKLIST.md)** | `args`, `vars` | `15 / 15` ✅ | `9 / 9` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | **30 / 30** (`100.0%`) |
| **Layer 3**<br>*(子进程层)* | **`std::process`** | 📄 **[`./process/CHECKLIST.md`](./process/CHECKLIST.md)** | `command`, `exit` | `17 / 17` ✅ | `11 / 11` ✅ | `6 / 6` ✅ | `3 / 3` ✅ | **37 / 37** (`100.0%`) |
| **Layer 3**<br>*(网络层)* | **`std::net`** | 📄 **[`./net/CHECKLIST.md`](./net/CHECKLIST.md)** | `addr`, `tcp`, `udp` | `28 / 28` ✅ | `19 / 19` ✅ | `10 / 10` ✅ | `5 / 5` ✅ | **62 / 62** (`100.0%`) |
| **Layer 3**<br>*(OS 线程与同步层)* | **`std::thread`** | 📄 **[`./thread/CHECKLIST.md`](./thread/CHECKLIST.md)** | `atomic`, `os_thread`, `sync`, `os_sync` | `28 / 28` ✅ | `16 / 16` ✅ | `8 / 8` ✅ | `4 / 4` ✅ | **56 / 56** (`100.0%`) |
| **Layer 4**<br>*(并发与并行层)* | **`std::fiber`** | 📄 **[`./fiber/CHECKLIST.md`](./fiber/CHECKLIST.md)** | `task`, `channel`, `sync`, `parallel` | `31 / 31` ✅ | `20 / 20` ✅ | `9 / 9` ✅ | `4 / 4` ✅ | **64 / 64** (`100.0%`) |
| **合计** | **21 大核心子域** | **64 个模块 (64 已建 + 0 待建)** | — | **`576 / 576` (`100.00%`)** | **`354 / 354` (`100.00%`)** | **`165 / 165` (`100.00%`)** | **`81 / 81` (`100.00%`)** | **`1176 / 1176` (`100.00%`)** |

*(注：本轮（2026-10-19）补建 `prim`、`spin`、`math`、`slice`、`hash`、`rand`、`time`、`fs`、`env`、`process`、`net` 11 个子域清单，并为 `str` 新增 `chars`、`search`、`parse`、`cstr` 4 个模块。**本轮仍未纳入清单的已知缺口**：`HashSet` / `BTreeMap` / `BTreeSet` / `BinaryHeap`、`iter` 适配器、`Clone` / `Default` / `From` / `Into` 基础 trait、`Box` / `Rc` / `Arc` / `Cell`，待范围确认后另起计划。)*

---

## 4. 子 Agent 并行派发与闭环验收规程 (`Subagent Parallel Dispatch SOP`)

当主 Agent 调度子 Agent 按阶段推进标准库建设时：
1. **按子目录精准派发**：每个子 Agent 绑定一个独立子目录（如 `core`、`collections`、`str`、`mem`、`io`），仅加载该子目录下的 `CHECKLIST.md` 与对应 `.jni`/`.jn`/`.rs` 文件；
2. **严格执行 `规划 -> .jni -> .jn -> 验收` 闭环**：
   * 先更新 `<mod>.jni` 增补目标 Stage 的函数签名、霍尔契约（`requires` / `ensures`）与 `@example`；
   * 再在 `<mod>.jn` 与 `<mod>.rs` 中实现具体逻辑；
   * 执行 `python compiler/jenny-flow/jenny_flow.py std/<domain>/<mod>.jni` 验证编译与沙箱测试；
   * 更新 `std/<domain>/CHECKLIST.md` 将已完成 API 从 `[ ]` 改为 `[x]`，并运行 `python compiler/spindle/spindle.py std-check --domain <domain>` 验证 `100%` 对齐。
