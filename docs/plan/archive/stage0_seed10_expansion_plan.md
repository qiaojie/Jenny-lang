# Stage 0 扩展实施计划：补齐 `Jenny-Seed-10` 全量 10 大黄金基准集 (`B01` ~ `B10`)

> **计划编号**：`PLAN-STAGE0-002`  
> **所属阶段**：Stage 0 (`Jenny-Nano v0.1` 基准横向扩展)  
> **状态**：🟢 已完成 (Completed & Verified)  
> **前置计划**：[`./stage0_jenny_nano_plan.md`](./stage0_jenny_nano_plan.md)  
> **关联规范**：[`../design/演进路线与最小验证集.md`](../../design/演进路线与最小验证集.md)  
> **关联验收标准**：[`../tests/stage0_acceptance_criteria.md`](../../tests/archive/stage0_acceptance_criteria.md)

---

## 1. 阶段目标 (Objective)

在已完成 `B01_ring_buffer`、`B02_http_parser`、`B05_order_pipeline` 首批 3 个基准题并跑通 `jenny-nano` 闭环的基础上，横向补齐 [`演进路线与最小验证集.md`](../../design/演进路线与最小验证集.md) 中定义的其余 **7 个黄金种子基准任务（`B03`, `B04`, `B06` ~ `B10`）**，形成完整的 **`Jenny-Seed-10` 全量基准库**。

全部 10 个基准任务均需包含：
1. **`.jni` 文学化架构蓝图**（原生 Markdown + ```` ```jenny ```` 接口、结构不变量 `invariant`、前置/后置契约 `requires`/`ensures` 与 `@example` 验收测试）；
2. **`.jn` 具体实现源码**（严格遵守 Jenny v2.0 零 `&T`、零 `<'a>`、显式 `return` 规范）；
3. **`.rs` 等价 Rust 对照实现**（包含等价类型、错误处理、不变量断言与单元测试）；
4. **C99 转译与 Clang 沙箱 100% 编译运行通过**（通过 `compiler/jenny-nano/jenny_nano.py`）。

---

## 2. 新增 7 个基准任务设计规格 (`B03`, `B04`, `B06` ~ `B10`)

| 编号与目录名 | 核心领域 | 蓝图与实现特性设计 | 关键契约 (`invariant` / `requires` / `ensures`) |
| :--- | :--- | :--- | :--- |
| **`B03_expr_evaluator`** | 算术表达式求值器 | 支持加减乘除与限幅运算的算术指令节点求值，精确拦截除零与无效操作符 | `requires rhs != 0`（除零保护）、`ensures` 校验求值结果单调性与确定性 |
| **`B04_lru_ttl_cache`** | 带 TTL 与 LRU 统计的缓存槽 | 管理缓存条目命中、TTL 过期判定与 LRU 时间戳推进，`mut self` 原地更新状态 | `invariant { self.hits >= 0; self.misses >= 0 }`、`ensures self.hits == old(self.hits) + 1` |
| **`B06_log_aggregator`** | 流式日志聚合统计器 | 对日志流按级别过滤、统计 Error/Warn 计数与峰值延迟 (`max_latency_ms`) | `requires latency_ms >= 0`、`ensures self.total_logs == old(self.total_logs) + 1` |
| **`B07_audio_normalizer`** | 音频帧峰值检测与增益归一化 | 对定长 PCM 采样帧执行增益放大、限幅（Clipping Protection）与能量校验 | `invariant { self.sample_rate > 0; self.peak_level >= 0 }`、`ensures result <= 32767` |
| **`B08_storage_decorator`** | 存储引擎缓存与埋点装饰器 | 封装底层键值存储，自动统计读命中、写穿透与字节配额消耗 | `invariant { self.used_bytes <= self.quota_bytes }`、`ensures self.write_ops == old(self.write_ops) + 1` |
| **`B09_order_fsm`** | 电商订单全生命周期状态机 | 严格校验 `Created -> Paid -> Shipped -> Delivered / Cancelled` 状态跃迁，拦截非法回退 | `invariant` 状态编码合法性、`ensures self.version == old(self.version) + 1` |
| **`B10_concurrent_aggregator`** | 多源并发竞速与超时聚合器 | 对主备数据源响应延迟与状态执行 `race`（最快有效源）与 `all`（超时熔断聚合）判定 | `requires timeout_ms > 0`、`ensures result.selected_latency_ms <= timeout_ms` |

---

## 3. 执行步骤 (Execution Steps)

1. **Step 1**：依次创建 `B03_expr_evaluator`、`B04_lru_ttl_cache`、`B06_log_aggregator`、`B07_audio_normalizer`、`B08_storage_decorator`、`B09_order_fsm`、`B10_concurrent_aggregator` 共 7 个目录下的 `.jni`、`.jn`、`.rs` 文件（共计 21 个新文件）。
2. **Step 2**：升级 `compiler/jenny-nano/jenny_nano.py`（增强表达式语句与变异测试覆盖），确保全部 10 个模块经 `clang.exe -std=c99 -O1 -Wall` 100% 编译并跑通所有 `@example`。
3. **Step 3**：运行 `benchmarks/eval/measure_tokens.py`，产出 `B01` ~ `B10` 完整 10 题的 **TCR（Token 压缩比）**、**ECC（上下文节省率）** 与 **v2.0 语法合规检查报告**。
4. **Step 4**：更新 `docs/log/2026-10-17_stage0_execution_log.md`、`docs/tests/archive/stage0_acceptance_criteria.md` 与 `MEMORY.md`，提交 Git 归档。
