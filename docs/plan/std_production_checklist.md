# 🏛️ Spinning Jenny (`std`) 标准库分形检查清单索引 (`docs/plan/std_production_checklist.md`)

> **架构升级说明**：为了防止单一计划文件膨胀撑爆 AI 上下文，并践行 **“意图规划 $\rightarrow$ `.jni` 蓝图契约 $\rightarrow$ `.jn` 实现织入 $\rightarrow$ `spindle std-check` 机械化验收”** 的四步反馈闭环，标准库的 4 阶段（`Stage 1 ~ Stage 4`）API 检查清单已**分形下沉（Fractal Co-location）**至 `std/` 目录树中：

1. **L1 标准库根级总纲与闭环规程**：👉 **[`../../std/CHECKLIST.md`](../../std/CHECKLIST.md)**
2. **L2 各子域四阶段 (`Stage 1 ~ Stage 4`) 详细 API 清单**：
   * **Layer 0（语言原语层）**：[`../../std/core/CHECKLIST.md`](../../std/core/CHECKLIST.md)（`option`, `result`, `error`, `tuple`, `range`, `cmp`, `any` — `0 / 115`）
   * **Layer 0（底座原语层）**：[`../../std/rt/CHECKLIST.md`](../../std/rt/CHECKLIST.md)（`intrinsics` — `22 / 32`）
   * **Layer 0（底座 FFI 层）**：[`../../std/ffi/CHECKLIST.md`](../../std/ffi/CHECKLIST.md)（`c_abi` — `13 / 21`）
   * **Layer 1（内存层）**：[`../../std/mem/CHECKLIST.md`](../../std/mem/CHECKLIST.md)（`raw_buf`, `arena` — `14 / 29`）
   * **Layer 2（容器层）**：[`../../std/collections/CHECKLIST.md`](../../std/collections/CHECKLIST.md)（`vec`, `vec_deque`, `hash_map`, `lru_cache` — `45 / 95`）
   * **Layer 2（文本与格式化层）**：[`../../std/str/CHECKLIST.md`](../../std/str/CHECKLIST.md)（`str_view`, `string_buf`, `fmt` — `46 / 79`）
   * **Layer 3（I/O 与路径层）**：[`../../std/io/CHECKLIST.md`](../../std/io/CHECKLIST.md)（`cursor`, `buf_io`, `path_buf` — `22 / 51`）
   * **Layer 3（协议编解码层）**：[`../../std/codec/CHECKLIST.md`](../../std/codec/CHECKLIST.md)（`varint` — `7 / 16`）
   * **Layer 3（OS 线程、硬件原子与原生同步层）**：[`../../std/thread/CHECKLIST.md`](../../std/thread/CHECKLIST.md)（`atomic`, `os_thread`, `sync`, `os_sync` — `0 / 56`）
   * **Layer 4（结构化并发与并行层）**：[`../../std/fiber/CHECKLIST.md`](../../std/fiber/CHECKLIST.md)（`task`, `channel`, `sync`, `parallel` — `0 / 64`）

3. **自动化对账命令**：
   ```powershell
   python compiler/spindle/spindle.py std-check
   python compiler/spindle/spindle.py std-check --domain core --stage 1
   python compiler/spindle/spindle.py std-check --domain thread --stage 1
   python compiler/spindle/spindle.py std-check --domain fiber --stage 1
   ```
