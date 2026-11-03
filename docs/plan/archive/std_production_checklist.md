# 🏛️ Spinning Jenny (`std`) 标准库分形检查清单索引 (`docs/plan/std_production_checklist.md`)

> **架构升级说明**：为了防止单一计划文件膨胀撑爆 AI 上下文，并践行 **“意图规划 $\rightarrow$ `.jni` 蓝图契约 $\rightarrow$ `.jn` 实现织入 $\rightarrow$ `spindle std-check` 机械化验收”** 的四步反馈闭环，标准库的 4 阶段（`Stage 1 ~ Stage 4`）API 检查清单已**分形下沉（Fractal Co-location）**至 `std/` 目录树中：

1. **L1 标准库根级总纲与闭环规程**：👉 **[`../../library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md)**
2. **L2 各子域四阶段 (`Stage 1 ~ Stage 4`) 详细 API 清单**：
   * **Layer 0（语言原语层）**：[`../../library/std/core/CHECKLIST.md`](../../../library/archive/v2.0_std/core/CHECKLIST.md)（`option`, `result`, `error`, `tuple`, `range`, `cmp`, `any` — `0 / 115`）
   * **Layer 0（底座原语层）**：[`../../library/std/rt/CHECKLIST.md`](../../../library/archive/v2.0_std/rt/CHECKLIST.md)（`intrinsics` — `22 / 32`）
   * **Layer 0（底座 FFI 层）**：[`../../library/std/ffi/CHECKLIST.md`](../../../library/archive/v2.0_std/ffi/CHECKLIST.md)（`c_abi` — `13 / 21`）
   * **Layer 1（内存层）**：[`../../library/std/mem/CHECKLIST.md`](../../../library/archive/v2.0_std/mem/CHECKLIST.md)（`raw_buf`, `arena` — `14 / 29`）
   * **Layer 2（容器层）**：[`../../library/std/collections/CHECKLIST.md`](../../../library/archive/v2.0_std/collections/CHECKLIST.md)（`vec`, `vec_deque`, `hash_map`, `lru_cache` — `45 / 95`）
   * **Layer 2（文本与格式化层）**：[`../../library/std/str/CHECKLIST.md`](../../../library/archive/v2.0_std/str/CHECKLIST.md)（`str_view`, `string_buf`, `fmt` — `46 / 79`）
   * **Layer 3（I/O 与路径层）**：[`../../library/std/io/CHECKLIST.md`](../../../library/archive/v2.0_std/io/CHECKLIST.md)（`cursor`, `buf_io`, `path_buf` — `22 / 51`）
   * **Layer 3（协议编解码层）**：[`../../library/std/codec/CHECKLIST.md`](../../../library/archive/v2.0_std/codec/CHECKLIST.md)（`varint` — `7 / 16`）
   * **Layer 3（OS 线程、硬件原子与原生同步层）**：[`../../library/std/thread/CHECKLIST.md`](../../../library/archive/v2.0_std/thread/CHECKLIST.md)（`atomic`, `os_thread`, `sync`, `os_sync` — `0 / 56`）
   * **Layer 4（结构化并发与并行层）**：[`../../library/std/fiber/CHECKLIST.md`](../../../library/archive/v2.0_std/fiber/CHECKLIST.md)（`task`, `channel`, `sync`, `parallel` — `0 / 64`）

3. **自动化对账命令**：
   ```powershell
   python compiler/spindle/spindle.py std-check
   python compiler/spindle/spindle.py std-check --domain core --stage 1
   python compiler/spindle/spindle.py std-check --domain thread --stage 1
   python compiler/spindle/spindle.py std-check --domain fiber --stage 1
   ```
