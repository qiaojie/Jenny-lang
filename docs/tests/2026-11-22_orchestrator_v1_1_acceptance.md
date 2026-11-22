# T-20261122-orchestrator-v1-1 独立验收报告

- **验收线：** claude-acceptance，2026-11-22
- **验收对象：** 提交 `7f0670b6`（相对 merge-base `81876c1a`，改动 18 个文件）的 `git archive` 无 `.git` 导出副本
- **交接单：** [`docs/handoff/T-20261122-orchestrator-v1-1.md`](../handoff/T-20261122-orchestrator-v1-1.md)
- **任务日志：** [`docs/log/tasks/T-20261122-orchestrator-v1-1.md`](../log/tasks/T-20261122-orchestrator-v1-1.md)
- **结论：** **退回返工**（1 轮自动小返工；无健全性缺陷，问题均为机械疏漏 / 漏测，根因清晰）

---

## 1. 门禁实测（主控在导出副本上的确定性数字，验收线未改写）

| 项 | 结果 | 来源 |
| :-- | :-- | :-- |
| `regress --full` | 40/40 通过 | 主控实测 |
| `regress --catalog` | 一致 | 主控实测 |
| `patch_census` | 未跑（改动未触及 `compiler/`） | 主控 |
| `impact_scan` | 未跑（未触及受影响目录，也没有预测清单） | 主控 |
| 新种子 `fuzz` | 未跑（未触及 `compiler/src`、`compiler/runtime`、`library`） | 主控 |
| 本任务单测 `orchestrator_v1_1_test.ts` 基线 | 退出码 0，**44 条通过、0 失败** | 验收线在导出副本临时拷贝上实测（变异脚本基线） |

实施日志里的 `orchestrator_v1_test.ts` 143/143、`preflight_hooks_tickets_test.ts` 104/104、两处 `npm run typecheck` 0 错误、`docs_links.ts` 0 断链，**验收线本轮没有重跑**，仍是实施方自报，不作为验收实测数字引用（本单没有触及 `compiler/`，不影响上表任何一格）。

## 2. 撤回变异（导出副本的临时拷贝，每刀只动一处，跑完即删）

脚本：[`2026-11-22_orchestrator_v1_1_mutation.mjs`](./2026-11-22_orchestrator_v1_1_mutation.mjs)。被测单测：`node tools/tests/orchestrator_v1_1_test.ts`。

| 刀 | 撤回内容 | 实测 | 判定 |
| :-- | :-- | :-- | :-- |
| M1 | `SYNC_BACK_IGNORE_DIRS` 去掉 `.jenny-cache` | 退出码 1，变红「0 越界」与「`compiler/src/foo.ts` 仍拦截」两条 | 精准 |
| M2 | `agy` 同会话差分去重改为直接取当前累计值 | 退出码 1，变红「agy 续接去重（100k→180k）」 | 精准 |
| M3 | `watch` 告警去重 `alreadySent` 恒为 false | 退出码 1，变红「dead_pid 去重」「crashed 去重」 | 精准 |
| M4 | `claude` 的 `total_cost_usd` 同会话差分改为直接取当前值 | 退出码 1，变红「claude 混合口径去重」 | 精准 |
| M5 | `claude` 分支不再透传 `--effort` | 退出码 1，变红「claude 透传 --model 与 --effort」 | 精准 |
| **M6** | **开工卡去掉 `!reused` 守卫（断点续跑复用也重发）** | **退出码 0，44/44 仍全绿** | **漏测** |
| M7 | `sanitizeLarkMd` 原样返回 | 退出码 1，变红 4 条（泛型保护、双句号、完成卡） | 精准 |
| M8 | `watch` 不再检测 `dead_pid` | 退出码 1，变红「dead_pid」 | 精准 |
| M9 | 附 2 `human_log` 不再渲染步骤账单 | 退出码 1，变红「附 2 包含人话记录、模型、Token」 | 精准 |
| M10 | 开工卡发送整体撤回（`if (false)`） | 退出码 1，变红「PREPARE 首次就绪发送 1 张开工卡」 | 精准 |

**M6 漏测：** 交接单「要做什么 §6.2」明写开工卡“断点续跑复用不重复发”，单测只锁了“首次发 1 张”，没有锁“复用不重发”。按验收 SOP §4 第 3 条，撤回后仍全绿 = 漏测，退回补断言。

## 3. 留出探针（工具类任务的“环境与边界”五维映射）

脚本：[`2026-11-22_orchestrator_v1_1_probes.ts`](./2026-11-22_orchestrator_v1_1_probes.ts)，在导出副本上实测：**共 67 条断言，57 通过，10 失败**，归并成 4 个缺陷（见 §5）。

| 探针 | 映射的五维 | 内容 | 结果 |
| :-- | :-- | :-- | :-- |
| H01 | 直接 / 嵌套 / 模块限定 / 配对 | `sanitizeLarkMd`：`W<T>`、`HashMap<K, V>`、`impl<U: A \| B>`、`W<a.A>`、`Result<(), E>`、`fn f<T: A \| B>(x: W<T>)`、加粗内泛型、比较运算符、幂等、`<at>` 保留、双句号 | 直接、多参、限定、元组、配对、幂等等通过；**嵌套 `Vec<Option<T>>`、`W<W<T>>`、`A<B<C<D>>>` 失败**（输出 ``W<`W<T>`>``，外层 `<` `>` 仍裸露） |
| H02 | 完成卡集成 | 预期外含嵌套泛型 / 同义去重 / 超长截断 / 无预期外省略 | 去重、截断、省略通过；**嵌套泛型同 H01 失败** |
| H04 | 异常 / 超时恢复 | `watch`：阈值恰好 900s 不报、901s 报、重复巡检去重、通知失败不落 `alert_key` 且下轮补发、同 PID 先 stale 后 dead 各报一次、`stopped` 不报、`crashed` 报一次、卡片为 red 且含恢复命令 | 全部通过；**`heartbeat_at` 非法时间串被判“全部健康”（退出 0）失败** |
| H05 | 无 `.git` 外环境 / 真实子进程 | 真实 CLI 默认后台：`< 3s` 返回 0、输出 PID 与 `daemon.log` 与 `status` 命令、运行态 PID 与终端一致、`daemon.log` 非空、最终离开 `running`；同批存活 PID 拒绝双开且不改写既有运行态 | 通过；**不存在的批次也“成功”拉起（退出 0）并留下 `stopped` 运行态记录**（观察项，见 §5 缺陷 4） |
| H06 / H06b | 遥测 | `agy` 100k→180k→180k 增量 100k/80k/0、新会话求和、回落取当前值；`claude` usage 累加 + usd 同会话差分；无 sessionId；异常 usage 夹零；两种真实信封解析 | 全部通过 |
| H07 | 导出副本环境 | `syncBackAcceptance`：缓存 / `node_modules` / `__pycache__` / `.DS_Store` 0 越界；近似名目录 `.jenny-cache-x`、`tools/new.ts`、改动 `compiler/src/a.ts`、别单交接单仍拦；允许回写 `docs/tests/*` 与本单交接单 | 全部通过 |
| H08 / H08b | 异常内容 / 重复同步 | `plan.md`：缺省骨架、附 1 人写内容保留、竖线 / 换行人话、锚点串注入、多轮同步幂等 | 骨架、附 1、普通人话幂等通过；**回执人话含 `<!-- ORCH:END:human_log -->` 时 plan.md 每轮同步增长（1726→1797→1868→1939），含 `BEGIN:human_summary` 时长度抖动（1604→1815→1729→1604）** |
| H09 | 配置 | `agy` / `claude` 的 `--model` / `--effort` / 会话参数；未设置不拼；`validateBatchSpec` 拒非法 / 空串 / 非字符串 effort 与 model | 全部通过 |
| H10 | 环境 | 全局 `status`：无批次目录、损坏 `batch.json`、损坏 state、孤儿运行态、损坏运行态 JSON、死 PID | 全部不抛错，死 PID 显示 🔴，损坏 state 回退 PENDING |

## 4. 修法性质独立判定（对照 `implementation_sop.md` §4.1）

| 项 | 实施方自报 | 验收线独立判定 | 说明 |
| :-- | :-- | :-- | :-- |
| 1 默认后台 + 心跳 + 看门狗（`daemon.ts`） | 根本 | **根本**，带 2 处缺口 | 规则唯一定义在 `daemon.ts`；缺口：非法 `heartbeat_at` 失败打开（缺陷 3），不存在批次不拦（缺陷 4） |
| 2 无参 `status` | 根本 | **根本** | `formatGlobalStatus` / `formatRuntimeSummary` 单点；探针 H10 全绿 |
| 3 模型与推理强度透传 | 根本 | **根本** | `buildAgentInvocation` + `validateBatchSpec` 单点；M5 精准变红 |
| 4 耗时与 Token / USD 去重 | 根本 | **根本** | `applyTelemetryDelta` 单点，会话快照即真值源；M2、M4 精准变红，H06 全绿 |
| 5 两段式 `plan.md` + `human_note` | 根本 | **根本**，带 1 处缺口 | `plan_sync.ts` 单点；缺口：Agent 自由文本直写锚点区块未转义（缺陷 1） |
| 6 飞书卡片 + `sanitizeLarkMd` | 根本 | **落点根本、覆盖不全** | 清洗唯一落在 `sanitizeLarkMd` 且所有卡片经 `md()`，落点正确；但正则只匹配“无内层尖括号”的单层泛型，嵌套泛型未覆盖（缺陷 2）。不是补丁式堆叠，也没有平行旁注表 |
| 7 `.jenny-cache` 误报 | 根本 | **根本** | `walk()` 唯一遍历入口，按目录名在任意深度忽略；M1 精准变红，H07 全绿 |
| 8 协作规范 §6 | 根本 | **符合交接单原文** | 红线与人话摘要两条均已写入；同时确认 `prompts.ts` 要求 `human_note` 必填 |

台账：实施日志写“无需更新 R15 台账”；本单没有触及 `compiler/` 与 `library/`（主控未触发 `patch_census` / `impact_scan` / fuzz），也没有新增 `// TEMP(Txx)`，验收线未发现与之冲突的迹象（无 `.git` 副本，无法逐行比对台账 diff，此点不作为“已验证”表述）。

## 5. 缺陷清单（本轮均无健全性缺陷；`soundness_defects = 0`）

1. **【必改】plan.md 锚点区块未转义 Agent 自由文本，回执 `human_note` 含锚点串会让 plan.md 反复增长或抖动。** 位置：`plan_sync.ts` 的 `renderStepEntry`（直接拼接 `entry.humanNote`）与 `renderHumanSummary`（拼接 `ts.unexpected`），配合 `upsertAnchor` 用 `indexOf` 找第一个结束锚点。`human_note` 与 `unexpected_notes` 是 V1.1 起必填的 Agent 自由文本，描述 plan.md 机制的任务（比如本单自己）很可能原样写出 `<!-- ORCH:END:human_log -->`。实测：同一批步骤日志连续同步 4 次，长度 1726→1797→1868→1939（END 串）与 1604→1815→1729→1604（BEGIN 串）。修法建议：渲染进锚点区块前统一中和 `<!--` / `-->`（或在 `upsertAnchor` 里改为按“最后一个合法结束锚点”或逐行匹配锚点整行），并补一条“人话里含锚点串，多轮同步长度稳定”的单测。
2. **【必改】`sanitizeLarkMd` 不覆盖嵌套泛型。** `W<W<T>>` → ``W<`W<T>`>``，`Vec<Option<T>>` → ``Vec<`Option<T>`>``，`A<B<C<D>>>` → ``A<B<`C<D>>`>>``：外层尖括号仍在代码跨度之外，飞书很可能继续把它当标签吞掉，交接单目标“确保飞书客户端原样显示泛型”对嵌套写法不成立。Jenny 泛型类型嵌套是常见写法。修法建议：对不在反引号内的 `<` 与其配对的 `>` 按深度扫描，整段（含嵌套）作为一个行内代码跨度包裹，并补嵌套用例（`W<W<T>>`、`Vec<Option<T>>`）。
3. **【必改】`runWatchdog` 对非法 `heartbeat_at` 失败打开。** `Date.parse` 得 `NaN` 时，`ageMs > staleSec * 1000` 恒为假，损坏记录被判“全部健康（退出 0）”，看门狗正好在最需要报警的地方沉默。修法建议：`Number.isNaN` 时归入 `stale_heartbeat`（或单独的 `bad_record`）并报警，补单测。
4. **【建议改，非阻塞】默认后台拉起前不校验批次是否存在。** `run B-不存在` 返回 0 并打印 PID，错误只在 `daemon.log` 里，同时留下一条 `stopped` 的运行态记录。`decide` 选了不存在的选项同理，终端只显示“已在后台启动”。建议在拉起前做轻量校验（`loadBatch` 通过，`decide` 先校验任务确在 `BLOCKED_HUMAN`、选项存在），失败直接 `1` 返回。
5. **【必改（漏测）】单测未锁死“开工卡断点续跑复用不重复发”。** 见 §2 M6。补一条断言：断点续跑（`prepareWorkspace` 返回 `reused: true`）时开工卡发送数为 0。

另外几处观察，不要求本轮改：

- 前台 `run --fg` 不检查同批次存活 PID，只有后台拉起路径查了；交接单只要求“启动后台前检查”，因此不算偏离，但人工连敲两次 `--fg` 仍可能双开（排他锁在任务级仍兜底）。
- 后台拉起与子进程写出运行态之间存在极短竞态窗口，两次几乎同时的 `run` 都可能通过检查。
- `crashed` / `dead_pid` 记录会一直留着，`watch` 因此持续返回 2（只是已告警去重），直到该批次再次运行覆盖记录。符合“未解决异常返回 2”，但 crontab 使用者需要知道这一点。
- 后台 `daemon.log` 里 Node 自己打印的未捕获异常堆栈不经过 `redact`。

## 6. 结论

- **结论：退回返工。** 8 项功能的主路径与交接单要求逐条对得上：10 刀撤回变异里 9 刀精准变红，67 条探针里 57 条通过，没有健全性缺陷、没有越界改动、没有新增第三方依赖。
- **必改（1 轮自动小返工）：** 缺陷 1、2、3、5；缺陷 4 建议同轮顺手改。
- 返工后复核时，验收线会重跑本报告的探针脚本与变异脚本，期望 H01 / H02 / H04 / H08 / H08b 全绿，且 M6 变红。
