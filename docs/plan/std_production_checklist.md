# 《Spinning Jenny (`std`) 标准库分形检查清单与意图闭环建设计划》

> **状态**：🟢 已切换至 `std/` 目录分级分形架构（`2026-10-18`）  
> **设计原则**：为防止单文件计划随着 API 增长而过度膨胀，并支持多子 Agent 按子目录零冲突并行推进，标准库的 4 阶段迭代清单采用**就近分形维护（Fractal Co-location）**直接落盘在 `std/` 及其各子目录下。

---

## 1. 分级 Checklist 架构索引

* **L1 顶层总纲（四步意图闭环 + 4 阶段定义 + 全局子域仪表盘）**：
  * 🏛️ **[`std/CHECKLIST.md`](../../std/CHECKLIST.md)**
* **L2 子域与模块 4 阶段 API 清单（供各子 Agent 独立认领与勾选）**：
  1. **Layer 0 底座层**：[`std/rt/CHECKLIST.md`](../../std/rt/CHECKLIST.md) (`intrinsics`) · [`std/ffi/CHECKLIST.md`](../../std/ffi/CHECKLIST.md) (`c_abi`)
  2. **Layer 1 内存层**：[`std/mem/CHECKLIST.md`](../../std/mem/CHECKLIST.md) (`raw_buf`, `arena`)
  3. **Layer 2 容器与文本层**：[`std/collections/CHECKLIST.md`](../../std/collections/CHECKLIST.md) (`vec`, `vec_deque`, `hash_map`, `lru_cache`) · [`std/str/CHECKLIST.md`](../../std/str/CHECKLIST.md) (`str_view`, `string_buf`, `fmt`)
  4. **Layer 3 流与编解码层**：[`std/io/CHECKLIST.md`](../../std/io/CHECKLIST.md) (`cursor`, `buf_io`, `path_buf`) · [`std/codec/CHECKLIST.md`](../../std/codec/CHECKLIST.md) (`varint`)

---

## 2. 意图编程四步闭环 (`Plan -> .jni -> .jn -> Verify`) 与自动审计命令

```powershell
# 审计全标准库 7 大子域 Stage 1~4 进度
python compiler/spindle/spindle.py std-check

# 子 Agent 针对单个子域与指定阶段进行闭环自检（核验 Plan -> .jni -> .jn -> Checklist 四步对齐）
python compiler/spindle/spindle.py std-check --domain collections --stage 2
```
