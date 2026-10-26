# 🗺️ Spinning Jenny (`Jenny`) 全局版本演进路线图总索引 (`v0.1 -> v1.0`)

> **文档定位**：本文件是 **Spinning Jenny (`Jenny`) 编程语言** 从概念验证原型（**`v0.1`**）迈向自举工业级 AI 原生系统语言（**`v1.0`**）的 **全局版本路线图总索引（Master Version Roadmap Index）**。  
> **版本化管理规范**：各主/次版本的详细里程碑拆解、双轨任务清单与准出验收指标，统一按版本号归档在 **[`docs/roadmap/`](./docs/roadmap/)** 目录下。  
> **双轨协同原则**：每一个版本的演进均由 **“编译器与运行时轨（Compiler & Runtime Track）”** 与 **“大模型实证与训练轨（PL-LLM Track）”** 双轨交织驱动，并严格遵循 [`AGENTS.md`](./AGENTS.md) 规定的 **`plan` (`docs/plan/`) $\rightarrow$ `log` (`docs/log/`) $\rightarrow$ `tests` (`docs/tests/`)** 闭环研发铁律。

---

## 1. 全局版本演进全景图 (`v0.1` $\rightarrow$ `v1.0`)

```mermaid
flowchart LR
    V01["🟢 v0.1 (Jenny-Proto)\n【单文件核心原型 + C99 后端】\n✅ 已完成 (25 微基准 / 3B 自愈原型)"]
    V02["🟢 v0.2 (Jenny-Std)\n【Layer 0~2 核心标准库 + Spindle 白盒包管理\n+ 64KB Immix GC + 容器状态机 Fuzz】\n✅ 已完成 (Wave 1 ~ Wave 3)"]
    V03["🟢 v0.3 (Jenny-Fiber & Host)\n【结构化并发 std::{thread,fiber}\n+ 宿主系统库 std::{time,env,process,fs,net}】\n✅ 已完成 (Wave 4)"]
    V04["🟢 v0.4 -> v1.0 (Jenny-Std 100%)\n【全 21 子域 / 64 模块 / 1,176 API 100% 闭环\n+ 64/64 无损 AST Round-Trip + 1,647 契约】\n✅ 已完成 (Wave 5)"]

    V01 ==> V02 ==> V03 ==> V04
```

---

## 2. 分版本路线图导航与状态总表 (`docs/roadmap/`)

| 版本号 | 版本代号与核心定位 | 编译器与运行时轨核心目标 (`Compiler Track`) | 标准库实战与大模型实证轨核心目标 (`Std & PL-LLM Track`) | 当前状态 | 详细路线图文档 (`docs/roadmap/`) |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **`v0.1`** | **`Jenny-Proto`**<br>AI 原生语言核心与 C99 转译器原型 | • 完成 `Stage 0 (alpha1)` ~ `Stage 4 (v0.1.0)` 五步原型闭环<br>• `.jni`/`.jn` 分离、三态参数、双轨内存 (`*T`/`*in(arena)`/`^T` 池化原型)、三轨闭包、16B `AnyError`、`@spin` 白盒展开、C99 后端与 `--fuzz`/`--mutate` 原型 | • 构建 25 个单文件微基准（`B01`~`B25`）<br>• 实测总体 `TCR = 0.6833`、`TCR_impl = 0.2197`、`ECC_self = 65.31%`<br>• 本地 `qwen2.5-coder:3b` 18 题骨架补全 `Pass@1 = 50%` $\rightarrow$ `Heal@2 = 100%` | 🟢 **已完成**<br>*(2026-10-17)* | 📄 **[`docs/roadmap/roadmap_v0.1.md`](./docs/roadmap/roadmap_v0.1.md)** |
| **`v0.2`** | **`Jenny-Std`**<br>以建设 `std` 标准库为真实战场，全面对标 Rust `std` | • **M0.2.1–M0.2.4 ✅**：白盒包管理 `Spindle`、64KB 块/128B 行 Immix GC、有状态容器 Fuzzing、统一 TypeScript 编译器 `compiler/src/jenny.ts`、19 种标量原语、Liskov 契约子类型检查与 `dyn Trait` 64-bit `type_id` $O(1)$ 向下转型 | • **Wave 1–3 ✅**：完成 Layer 0–2（`prim`, `core`, `rt`, `ffi`, `spin`, `mem`, `math`, `slice`, `hash`, `collections`, `str`, `rand`, `io`, `codec`）Stage 1 & Stage 2（`659 / 1,176` APIs，`56.04%`） | 🟢 **已完成**<br>*(2026-10-19)* | 📄 **[`docs/roadmap/roadmap_v0.2.md`](./docs/roadmap/roadmap_v0.2.md)** |
| **`v0.3`** | **`Jenny-Fiber & Host`**<br>宿主系统库、OS 线程并发与结构化纤程 | • 落地免 `Pin` 异步延续体状态机降级、四道防死锁静态/运行期检查（`E0705`–`E0708`）、`mask [...]` 副作用阻断与 `Jenny-BoundsProver` (`QF_LIA`) 边界完备性证明 (`E0709`–`E0711`) | • **Wave 4 ✅**：完成 `std::{time, env, process, fs, net, thread, fiber}` 全部 21 模块 Stage 1 & Stage 2（全库 64 模块 Stage 1+2 100% 完备，`930 / 1,176` APIs，`79.08%`） | 🟢 **已完成**<br>*(2026-10-19)* | 📄 **[`docs/tests/archive/v0.2_beta4_wave4_layer3_4_report.md`](./docs/tests/archive/v0.2_beta4_wave4_layer3_4_report.md)** |
| **`v1.0`** | **`Jenny-Std Singularity`**<br>全量标准库四阶段 100% 闭环与工业级验证 | • 完备形式化规范 [`JENNY_FORMAL_SPEC_v2.0.md`](./docs/design/archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md)（已归档冻结）<br>• 支持泛型 `<T>`、`iter fn`、`drop(own self)` 与多私有辅助函数保序无损 AST 反编译（64/64 `all_roundtrip_exact: true`） | • **Wave 5 ✅**：全 21 子域、64 模块、四阶段 **`1,176 / 1,176` (`100.00%`)** API 全量贯通（Stage 1 `576/576`、Stage 2 `354/354`、Stage 3 `165/165`、Stage 4 `81/81`），`1,647` 条契约，`TCR = 0.7864x`，全仓 `89/89` 模块与 `48,679` 步 Fuzz 零泄漏通过 | 🟢 **已完成**<br>*(2026-10-19)* | 📄 **[`docs/tests/archive/v1.0_wave5_std_100pct_report.md`](./docs/tests/archive/v1.0_wave5_std_100pct_report.md)** |

---

## 3. 当前版本状态摘要 (`v0.1` 已完成 $\rightarrow$ 准备启动 `v0.2`)

### 3.1 `v0.1` (`Jenny-Proto`) 已交付成果清单
* **语言规范**：[`docs/design/哲学与总纲.md`](./docs/design/哲学与总纲.md) 与全套 v2.0 规范（[`docs/design/archive/v2.0/specs/`](./docs/design/archive/v2.0/specs/)，2026-10-21 起归档冻结；现行 MVP 规范撰写中，见 [`docs/design/mvp/specs/`](./docs/design/specs/)）。
* **原型编译器**：[`compiler/archive/python/jenny-nano/jenny_nano.py`](./compiler/archive/python/jenny-nano/jenny_nano.py) 与 [`compiler/archive/python/jenny-flow/jenny_flow.py`](./compiler/archive/python/jenny-flow/jenny_flow.py) + C99 运行时 [`jenny_rt.h`](./compiler/archive/python/jenny-flow/jenny_rt.h)。
* **25 模块微基准集 (`B01`~`B25`)**：[`benchmarks/`](./benchmarks/) 下共 75 个 `.jni` / `.jn` / `.rs` 源码文件，全部通过 `clang -std=c11 -O3` 原生编译、49 个 `@example` 沙箱、26 项故障回归（13 运行时 + 13 静态）与 `2,480` 次 `--fuzz` 调用。
* **技术论文与同行评审档案**：[`docs/paper/spinning_jenny_paper_zh.md`](./docs/paper/spinning_jenny_paper_zh.md)、[`docs/paper/spinning_jenny_paper_en.md`](./docs/paper/spinning_jenny_paper_en.md)、[`docs/paper/spinning_jenny_paper_review.md`](./docs/archive/spinning_jenny_paper_review.md) 与 [`docs/paper/review_v2.md`](./docs/archive/review_v2.md)。
* **完整归档详情**：请查阅 👉 **[`docs/roadmap/roadmap_v0.1.md`](./docs/roadmap/roadmap_v0.1.md)**。

### 3.2 `v0.2` (`Jenny-Std`) 启动聚焦重点（以 `std` 标准库建设作为真实业务演练场）
* 详见 👉 **[`docs/roadmap/roadmap_v0.2.md`](./docs/roadmap/roadmap_v0.2.md)**：
  1. **地基与容器核**：打通跨文件 `import std::*` (`M0.2.1`) + 64KB 块结构 Immix GC (`M0.2.2`) + 有状态容器 10,000 步随机序列 Fuzzing (`M0.2.3`)，率先落地 **`std::mem` (`ByteBuf`, `Arena`)** 与 **`std::collections` (`Vec`, `VecDeque`, `HashMap`, `LruCache`)**；
  2. **扩展标准库**：构建 **`std::str` (`StrView`, `StringBuf`)**、**`std::io` (`Cursor`, `BufReader`, `BufWriter`, `PathBuf`)** 与 **`std::codec`**，在真实多模块依赖链上验证 `.jni` ABI 防火墙与上下文节省率；
  3. **对标 Rust `std` 全面实证**：在全套 `std` 真实组件上开展 **同模型（`3b`/`7b`）写 Jenny `std` vs 写 Rust `std` (`rustc`) 对照实验、快修消融实验、双 Agent 协同生成实验与 `-O3` 原生性能对标**。
