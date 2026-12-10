# 回归与编排门禁提速计划（第 1 批）

> **状态**：返工实施中（2026-12-06，首轮实现 `bcf7db39` 验收退回返工 R1～R6，并按用户 2026-12-06 裁定与交接单勘误并入 E38 去墙钟 CPU 时间改造）
> **来源**：2026-12-05 用户确认先做性价比最高的回归与编排门禁提速项（兼吸收 2026-12-02 已拍板的 E16x 验收降频与同日 `todo.md` 编排器错峰锁）
> **类型**：工具与门禁执行层提速（短计划，不改语言规则、不改编译器检查与运行语义、不改语料与期望码）

---

## 1. 目标与不做

### 目标（5 项核心提速 + 1 项零基线变动去重）

1. **编排器跨批次全局重型门禁互斥锁**（`tools/orchestrator/store.ts`、`state_machine.ts`）：在 `.orchestrator/locks/heavy-gate.lock` 建立跨批次原子排他锁（含僵死 PID 回收与排队心跳日志），允许各批次并行调用 LLM，进入 `PREFLIGHT` / `ACCEPTING` 重型门禁自动错峰串行，消除 2 核宿主机多批满载下的 `E38` 墙钟误报与 swap 抖动。
2. **E16x 验收降频 + CLI 壳层抽检**（`compiler/tools/spec_corpus.ts`、`compiler/tools/regress.ts`、`tools/orchestrator/gates.ts`）：新增 `--cross-check --fast`（进程内顺序 + 1 个固定随机种子 `20261114` + 确定性抽样 ~16 条代表语料跑真实 CLI `--ai-json` 壳层对比）；单次验收默认走 `--fast`，仅当改动触及敏感入口（`jenny.ts` / `check_file.ts` / `state_reset.ts` / `spec_corpus.ts` / `regress.ts` / `state_scan.ts` / `state_guard.ts`）或波次出口显式 `--with-cli` 时才跑全量 3115 条 CLI 子进程。
3. **验收复用 PREFLIGHT 同提交 `impact_scan`**（`tools/orchestrator/types.ts`、`store.ts`、`gates.ts`、`state_machine.ts`）：PREFLIGHT 第 6 项通过且 0 预测外变化时持久化 `lastPreflightImpact`；ACCEPTING 在同提交（仅隔 `docs/orchestrator/` 同步、无合并）且 `mergeBase` 未变时直接复用，不重扫 8112 文件；否则自动退回实跑（失败关闭）。
4. **`regress.ts` 多核并发调度 + `E38` 独占串行收尾**（`compiler/tools/regress.ts`）：新增 `--jobs=N`（默认 `availableParallelism()`，支持 `JENNY_REGRESS_JOBS`，`--jobs=1` 串行），按重项优先（LPT）并发执行除 `E38` 外的全部门禁项，并发池清空后独占单核串行跑 `E38`；表格仍按 `E1`～`E46` 原序输出。
5. **热点脚本内部零语义损耗提速**：
   - **E36 `ty_audit.ts --gate`**：`--gate` 模式结算完 `typeOf` 写入冲突后直接早退（跳过不用的 `generateJs` / `coreOf` / `resolveModule` / 全 AST `walk`）；`tyWriteAudit.cb` 改为惰性序列化（节点仅写 1 次不调用 `keyOf`）。
   - **E16 `spec_corpus.ts`**：正例 `execRun` 复用 `probe()` 已跑完的 `checkFile` 结果，去掉同文件连续两遍 `checkFile`。
   - **E10 `m1_gate.ts` / E13 `regress.ts` `seed()`**：删除 `m1_gate.ts` 中重复的 20 次 `execFileSync("jenny check")` 循环，并由 `E13` `seed()` 同步断言退出码 0 **且 stdout 含“零诊断通过”**，零开销补齐 CLI 全管线零警告覆盖（R2）。
6. **E38 检查耗时守卫去墙钟改造（2026-12-06 用户裁定并入本单）**：将 `compiler/tools/check_perf_guard.ts` 门禁口径由“墙钟时间”改为“检查子进程自身 CPU 时间（`user + sys`）”，卡死兜底改为 `RLIMIT_CPU = 60s`，墙钟时间照常打印但不判红（见 §3）。

### 不做

- 不修改 `compiler/src/` 任何语义检查、降级或运行时逻辑。
- 不修改任何规范文件、语料或诊断期望码。
- 不在本单退役 `E7`/`E12` 或重写 `E9`/`E20` 内部单测（留第 2 批）。

---

## 2. 验收标准

1. **工具类型检查**：`npm --prefix tools run typecheck` 与 `cd compiler && npm run typecheck` 均为 0 错误。
2. **编排器单测**：`node tools/tests/orchestrator_v1_test.ts`、`node tools/tests/orchestrator_v1_1_test.ts` 全绿，并新增单测覆盖：
   - 全局重型门禁锁：活 PID 阻塞排队直至释放、僵死 PID 锁自动清理接管、异常释放；
   - E16x 降频：常规单走 `--fast`，改动触及敏感入口自动升级 `--with-cli`；
   - `impact_scan` 同提交复用 + 基准前进/合并/非 `docs/orchestrator/` 改动自动退回实跑（失败关闭）。
3. **编译器回归等价性**：
   - `ty_audit.ts --gate` 改前/改后输出的单元数、求值数、冲突数、flip 数逐字一致；
   - `spec_corpus.ts --strict` 改前/改后输出逐字一致；`--cross-check --fast` 差异 0；
   - `regress.ts`（默认并发）与 `--jobs=1` 全量 46/46 全绿，摘要一致，`--catalog` 一致；
   - 导出副本（提交态）自检与耗时对照回填任务日志。

---

## 3. E38 去墙钟改造设计（2026-12-06 勘误版）

> 对应交接单 [`T-20261205-regress-efficiency-batch1.md`](../../handoff/T-20261205-regress-efficiency-batch1.md) 《交接单勘误（2026-12-06）》与任务日志 [`T-20261205-regress-efficiency-batch1.md`](../../log/tasks/T-20261205-regress-efficiency-batch1.md)。

### 3.1 测量机制与选型理由

- **做法（纯 Node `--import` preload + POSIX `RLIMIT_CPU`）**：
  1. 仍为每个探针（`opt16` / `add500` / `meth400`）独立启动一个 `node --import <preload.mjs> src/jenny.ts check <file>` 进程，覆盖与真实 `jenny check` 完全一致的路径（含 Node 启动、TS 剥离、内建装载与前端检查），且**零修改 `compiler/src/jenny.ts`**。
  2. `preload.mjs` 仅注册 `process.on("exit", ...)`，在子进程退出前读取 `process.resourceUsage()`（Linux 内核 `getrusage(RUSAGE_SELF)`）的 `userCPUTime + systemCPUTime`（微秒），同步写入独立临时文件 `E38_RUSAGE_FILE`，**不污染 `jenny check` 的 stdout/stderr**。
  3. 实测对账：同一进程下 `process.resourceUsage()` 与外部 `/usr/bin/time`（`wait4`）误差 < 0.02s（< 0.3%）；在 2 核高负载下墙钟膨胀至 12.21s 时，进程自身 CPU 时间仍稳定在 6.84s（无缓存）。
- **GC 与辅助线程 CPU 的计入与影响**：
  - Linux `getrusage(RUSAGE_SELF)` 统计**整个进程全部线程**（主线程 + V8 并行 GC / 后台编译 / libuv 线程池）累积的 `user + sys` CPU 时间。
  - 空闲多核并行时，辅助线程的并行 CPU 会使 `user + sys` 略高于单核墙钟（实测约 1.1×～1.2×，如 `add500` 墙钟 0.83s、CPU 1.00s；`meth400` 墙钟 3.15s、CPU 3.52s）；在宿主机满载抢占 CPU 时，其他进程只拉长墙钟等待时间、不会记入本进程 `RUSAGE_SELF`，仅因缓存冷热和上下文切换带来约 5%～15% 的轻微波动。阈值标定时已将辅助线程 CPU 与该波动全部纳入余量。
- **卡死兜底（纯 CPU 上限，不设墙钟超时）**：
  - POSIX 环境下通过 `sh -c 'ulimit -c 0; ulimit -S -t 60; ulimit -H -t 62; exec "$@"'` 为子进程设置 `RLIMIT_CPU` 软上限 60 秒（硬上限 62 秒，并关闭 core dump）。
  - 退化死循环或指数爆炸消耗完 60 秒 CPU 后内核发出 `SIGXCPU`（退出码 `152` 或信号 `SIGXCPU`；硬上限触发 `SIGKILL` / `137`），父进程识别后立刻判红并报“疑似卡死（CPU 超 60 秒上限）”。
- **墙钟保留打印、不判红**：
  - 仍保留 `opt16` / `add500` / `meth400` 三个探针名，输出行同时打印 CPU 耗时（判红依据）与墙钟耗时（仅供切片 C-4 等对比参考，不参与门禁判定）。
  - 保留 `regress.ts` 中 E38 独占收尾（`SERIAL_TAIL_IDS`），以便 `regress` 输出的 E38 墙钟参考值也尽量干净，并由专项单测锁死调度逻辑（锁住 M5）。

### 3.2 阈值标定（兼顾无编译缓存直跑与 `regress` 带缓存两路径）

| 探针 | 当前实现 CPU（带缓存 / 无缓存冷启） | CPU 门禁阈值 | 余量 | 超阈值策略 |
| :--- | :---: | :---: | :---: | :--- |
| `opt16` | ~0.4s / 1.35–1.66s | **5.0s** | 3.0×～11.9× | 超阈值重跑 1 次取较小 CPU 值 |
| `add500` | ~1.0s / 2.21–2.56s | **6.0s** | 2.3×～6.0× | 同上 |
| `meth400` | ~3.5s / 6.09–7.06s | **12.0s** | 1.7×～3.4× | 同上 |

（三刀超线性退化变异的精确 CPU 实测与抗负载 3 连跑数据回填至任务日志与回测清单 E38 行。）
