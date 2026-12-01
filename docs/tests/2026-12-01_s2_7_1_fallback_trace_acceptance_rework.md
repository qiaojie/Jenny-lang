# S2.7-1 后备追踪与两遍清扫（`jrt`，落地 `G-48`）返工复核报告

- **任务：** `T-20261201-s2-7-1-fallback-trace`（批次 `B-20261201-s2-7-1-fallback-trace`）
- **验收线：** `claude-acceptance`（2026-12-02，返工复核第 1 轮）
- **验收对象：** `a5c9c220`（相对 merge-base `f965b620`，41 个文件）；返工代码提交 `70913315`、日志 `079327c3`；验收 worktree 起点 `6c08ad8c`
- **基线副本：** `/tmp/jenny_orch_export_D0CQkO`（merge-base，只读）
- **首轮报告：** [`2026-12-01_s2_7_1_fallback_trace_acceptance.md`](./2026-12-01_s2_7_1_fallback_trace_acceptance.md)
- **结论：** **已验收**（返工 3 项全部落实；本单健全性缺陷 0）

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 44/44（42 项复用 PREFLIGHT `f24df9d1`；`E16x` 实跑 2795 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `66 / 27 / 9 / 277 / 125 / 39 / 10`（与首轮相同，增量 0） |
| `impact_scan` | 可比 6865 个，预测外变化 0 |
| 新种子 `fuzz` | 种子 `538787002`，健全性缺陷 0 / 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |
| `E18` / `E20` / `E23` / `E24` | 131（首轮 129，加 2 组返工用例）/ 150 / 干净 544、健全性 0/0、审计 0 / 接受 116、健全性 0/0、审计 0 |

## 2. 返工项逐条核对

| 首轮必改 | 返工做法 | 核对结论 |
| :--- | :--- | :--- |
| 1. 给 `FC-S271-2` 补 `E18` 锁（`gcAlloc` / `gcFn` × 保根 / 故障清理） | `jrt_tests.ts` 新增“返工 1”用例，覆盖 4 条路径；清理用例还断言 `endGcDomain().residual` 为空、`rt.leaks()` 为空 | ✅ 4 条路径都有可区分对错的断言（`DEAD` 位、钩子是否运行、`anchor.rc` 是否归还、环境盒单元 `dead`）；撤回变异 4/4 精准变红（§3） |
| 2. `vec` / `slotbuf` 缓冲区释放恢复基线次序 | `jrt.ts` 两个分支去掉 `finally`，与基线 `dropValue` 逐行同序；新增“返工 2”等价用例 | ✅ `diff` 对照基线 `vec`/`slotbuf` 分支次序一致；探针 `p5.jn` 本单与基线逐项相同（同为 2 条 `LEAK`，事件序列同为 3 × `buf:Vec<Boom>` 加 2 × `inst:Boom`）；撤回变异 2/2 变红 |
| 3. 日志 `FC-S271-2` 描述更正 | 设计卡 §0.7 与 §4 回填表改为实测口径（`jrt` 故障出口不回收 `rt.temps`，基线同样如此，与 `D333` 同片区交 `S2.7-2`） | ✅ 措辞与首轮 p6/p7 实测一致 |

本轮 `jrt.ts` 增量只有上述两个分支（34 行），没有其他实现改动；交接单只在末尾追加，台账在返工轮未改动。

## 3. 撤回变异（`/tmp` 完整副本，每次只动一处，测完已删除）

| 刀 | 撤回内容 | `E18` 结果 |
| :-: | :--- | :--- |
| M1 | `gcAlloc` 收集时去掉 `withTransientCompositeRoot` | 🔴 `FC-S271-2：gcAlloc 在途操作数内的 child 不得被清扫置 DEAD` |
| M2 | `gcAlloc` catch 去掉 `dropValue(v)` | 🔴 `FC-S271-2：gcAlloc 在途操作数的钩子须运行，hooks=boom` |
| M3 | `gcFn` 收集时去掉 `withTransientCompositeRoot` | 🔴 `FC-S271-2：gcFn 在途环境盒内的 child 不得被清扫置 DEAD` |
| M4 | `gcFn` catch 去掉 `dropValue(hfn)` | 🔴 `FC-S271-2：gcFn 在途环境盒的钩子须运行，hooks=boom` |
| M5 | `vec` 分支把缓冲区 `release` 放回 `finally` | 🔴 `基线次序：Vec 元素钩子抛故障时缓冲区不得在 finally 中释放` |
| M6 | `slotbuf` 分支把缓冲区 `release` 放回 `finally` | 🔴 `基线次序：SlotBuf 元素钩子抛故障时缓冲区不得在 finally 中释放` |

M1～M4 的报错行与实施日志 M-FC2-1～4 一致。M6 第一次的写法有误（释放放在 i = 0 的迭代里，故障在此之前就抛出了，变异等于没生效，结果仍是 131 passed），改成 `try/finally` 包住整个循环后变红；上表记的是改正后的那次。

## 4. 留出探针复跑（`docs/tests/2026-12-01_s2_7_1_fallback_trace_probes/`）

| 编号 | 内容 | 本轮结果 |
| :-: | :--- | :--- |
| H01～H03 | `p2`/`p3`/`p4`/`p8`，每次分配都收集，`normal` 与 `stress` 两档 | 14 组 × 2 档全部 pass，返回值与首轮及不收集档逐一相同 |
| H04 | `mod/`：模块限定、类型别名、本地同名、遮蔽 / 改名成对 | CLI 8/8 pass |
| H05 | `pair/case.jni` 配对蓝图 | 两档 2/2 pass |
| H06～H09 | Runtime API 逐拍驱动（拆边中途 `DEAD` 位、存活对象 `rc`、首次与二次故障） | 4/4 pass |
| H10 / H11 | 在途操作数保根、故障清理 | pass（现在回归里也有对应锁） |
| p5 | `Vec` 元素钩子故障路径 | 本单与基线逐项相同（返工前不同） |

## 5. 修法性质独立判定（终判）

| 修复 | 判定 |
| :--- | :--- |
| `gcCollectCycles` 两遍清扫状态机与 9 个原语 | **根本** |
| `G-48` 规范对齐（`runtime/04 §2.1`、§3.2，`runtime/README.md`，`next/03 §6.4`） | **根本** |
| `buildValueTeardownSteps` 单一步骤生成器 | **根本**（首轮的越界瑕疵已消除，各分支与基线同序） |
| `JN_GC_FATAL_FAULT_CODES` | **镜像常量 + 漂移守卫**（非临时补丁；`E43` 约束所致，`E18` 守卫与 `PANIC_LEVELS` 相等） |
| `jenny.ts` 有效策略透传 | **根本**（§4.3 连带修复） |
| 新增 `TEMP(` | 0 |

## 6. 台账与提案收尾

- `spec_gap_ledger.md` `G-48` 状态列末尾追加“→ **已验收（根本，报告 2026-12-01_s2_7_1_fallback_trace_acceptance_rework.md）**”（只追加）。
- 交接单没有点名提案，本单无提案状态需要收尾。
- `D332`（待裁定）、`D333`、`D334`（开放）不是本单的关闭对象，状态不变。

## 需留意事项（告知）

1. 本轮没有新登记台账。实施期登记的 `D332`（`gcRelease` 与清扫二次故障处理不一致，待裁定）、`D333`（栈展开二次故障升格缺口）、`D334`（fuzz 已拒变异体的复合根审计误报，基线既有）仍开放。
2. `jrt` 故障出口不回收 `rt.temps`（首轮 p6/p7，基线同样如此），已写进任务日志并点名与 `D333` 一起交 `S2.7-2` 第 0 步评估。
3. 门禁覆盖面提醒：`impact_scan` 只比诊断，`E23`/`E24`/`fuzz` 不生成故障路径上的容器析构；这类变化目前靠 `E18`“返工 2”等价用例和定点探针守住。
4. `P-12` 提案草案 `runtime_library_architecture_proposal.md:83, :128` 的旧清扫次序措辞仍在（第 0 步已裁断本单不改，留待评审 `P-12` 时同步）。

## 流程摩擦

无（首轮报告已报的 Bash 超时转后台、用量中断后按决策 Q1 恢复两条不重复上报）。
