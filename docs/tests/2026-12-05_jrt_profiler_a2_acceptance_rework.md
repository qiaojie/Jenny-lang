# 复核报告：T-20261205-jrt-profiler-a2（`JrtProfiler` 切片 A2，返工轮 R1）

- **验收线**：`claude-acceptance`（返工复核，编排批次 `B-20261205-jrt-profiler-a2`）
- **复核对象**：`d8ddba43`（相对 merge-base `1182a735` 共改 30 个文件；相对上一轮验收对象 `7fbd102a`，编译器源码与 `library/` 都没改，只改了 `compiler/tests/runtime/profiler_tests.ts`、`regression_catalog.md` 的 `E45` 一行和流程文档）
- **首轮报告**：[`2026-12-05_jrt_profiler_a2_acceptance.md`](./2026-12-05_jrt_profiler_a2_acceptance.md)（退回原因：撤回 `V3`、`V4`、`V6`、`V7` 后 `E45` 仍全绿）
- **留出探针**：沿用首轮目录 [`2026-12-05_jrt_profiler_a2_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-05_jrt_profiler_a2_probes/)，本轮没有新增验证格
- **实测日期**：2026-12-06
- **结论**：**已验收**（修法性质：根本）

---

## 1. 门禁事实（主控实测，照录）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | **46/46 通过**（`E38` 3 个探针都在阈值内，`E45` 25/25） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S78 F28 T9 R264 W128 K47(+2) G11`，与首轮相同（`K +2` 是 `gen.ts` 的实例字段） |
| `impact_scan` | 可比 8132 个文件，预测外变化 0 |
| 新种子 fuzz | 种子 `289949002`，健全性缺陷 0/0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未触发 |

首轮的硬红线 `E38` 这次已经通过。实施方在任务日志 §8.3 也记录了低负载下的单跑（负载 1.43，`meth400` 3.73 s）和全量 46/46（导出副本 `c45ff462`）。用户在 Q2 裁定“`E38` 等任务结束后另行修复”，Q3 裁定“直接进入复核”，本轮照办，没有再复测墙钟时间。

---

## 2. 增量审阅

`git diff 7fbd102a d8ddba43 -- compiler library` 只有 `profiler_tests.ts` 一个文件（+274 / −2）：

| 新用例 / 改动 | 对应首轮返工清单 | 审阅结论 |
| :--- | :--- | :--- |
| `10d` | 第 1 条（锁 `onScopeExiting`） | 函数先声明带用户 `drop` 的局部 `StepDrop`（drop 体里有算术和 3 轮小循环），再在 `while` 里分别用 `return`、`?`、`raise` 三种方式早退。断言被打断循环在 `topLoops` 里的 `steps`、drop 内部循环的 `steps`，以及 whole 和 target 的 `inLoopAbstractSteps` 精确值，覆盖三条早退路径。符合要求，没有再用空转的 `inLoopSemanticAllocs` |
| `10b` 删掉一行断言 | 同上 | 删掉的是首轮指出的空转断言 `inLoopSemanticAllocs === 0`，由 `10d` 接替，并加了注释说明。不算削弱 |
| `11b` | 第 2 条（锁 `curModKey = "<test>"`） | 同一个测试体闭包分两种用法：直接调用时 target 的 `abstractSteps`、`totalCalls`、`closureCalls` 都是 0；作为回调传给目标函数时 target 计 2 次调用、1 次闭包调用。符合要求 |
| `12c` | 第 3 条（锁排序次键） | 构造 `selfSteps` 相同、`inclusiveSteps` 不同的两个函数（让字典序和调用顺序都站在错误一侧），以及 `steps` 都是 13、`trips` 分别为 2 和 4 的两个循环（让 site 升序站在错误一侧），并断言两组“相同”的前提确实成立。符合要求 |
| 任务日志 §8 | 第 4、5 条 | 记录了 4 刀撤回变异变红时的断言原文，以及低负载 `E38` 和全量回归的实测 |

新用例都走 `compileChecked`（内置 `jenny check` 零诊断前置校验），符合 SOP §5 第 5 条。

---

## 3. 撤回变异复跑（`/tmp` 副本，每刀只改一处，测完已删除）

| 刀 | 撤回内容 | 首轮 `E45` | 本轮 `E45`（`d8ddba43`，未变异时 25/25） |
| :-: | :--- | :--- | :--- |
| `V3` | `Runtime.exit()` 删掉入口的 `onScopeExiting` | 22/22 全绿（漏测） | ❌ `10d`：“return 早退: 被打断循环 steps 不得吸收外层 StepDrop.drop 步数（got=20, dropLoop=10, wholeInLoop=20, targetInLoop=20）” |
| `V4` | `gen.ts` 测试发射循环删掉 `this.curModKey = "<test>"` | 22/22 全绿（漏测） | ❌ `11b`：“测试体直接调用闭包不得被归入 targetInclusive.abstractSteps（curModKey 须为 <test>）” |
| `V6` | `topLoops` 排序删掉 `trips` 次键 | 22/22 全绿（漏测） | ❌ `12c`：“topLoops 次级排序键 trips↓ 必须让高 trips 循环排在低 trips 循环前（实际 idxHigh=2, idxLow=1）” |
| `V7` | `topFunctions` 排序删掉 `inclusiveSteps` 次键 | 22/22 全绿（漏测） | ❌ `12c`：“topFunctions 次级排序键 inclusiveSteps↓ 必须让 fn_z_caller 排在 fn_a_leaf 前（实际 idxZ=3, idxA=2）” |

4 刀都精准变红，报错的位置和原因与被撤回的逻辑一致，和实施方日志 §8.2 报的断言原文相同。首轮已经变红的 `V2`、`V5`、`V8` 对应的用例这轮没有改动，无需重放；`V1` 首轮已判为等价变异。

---

## 4. 留出探针与修法性质

- 编译器源码和运行时相对首轮验收对象零改动，所以首轮在同一份实现上测得的 `H01`～`H07` 结论原样有效：
  - 全语料开/关态语义一致：3042/3043，唯一差异是宿主栈溢出深度
  - 帧栈残余单元 0
  - Arena 守恒破缺 0
  - 关态逐字节对拍：6408/6408 一致
  - 五维探针全部符合
- 修法性质维持首轮判定：**根本**。没有新增 `TEMP(Txx)`，`runtime/` 没有模块级可变状态，没有平行表或按语法形状的特判。
- 健全性缺陷：0（主控新种子 fuzz 0/0，`E23`、`E24`、`E27`、`E29` 均为 0）。

## 5. 收尾

- **台账**：交接单写的是“关联台账：无”，没有需要追加“已验收”的条目。实施期登记的 `D384`（基线既有）仍为开放，与本单无关，不动。台账本轮没有改动。
- **提案**：交接单写的是“落地的提案：无”，不用改。
- **待办**：已勾选 `docs/plan/todo.md` §4.4 的“切片 `A2`”一行（交接单完成标准第 6 条点名的“轨 B 切片 A2”）。§1 当前进行中列表里的 `std` 轨 B 那一行，正文里还串着后续“切片 B → Orch-Std-4 Pilot”，勾选会被误读成后续也做完了，所以这次不勾，留给计划维护方在波次出口统一处理。

---

## 需留意事项（告知）

1. **`STACK_OVERFLOW` 的递归深度受宿主影响**（首轮已报，这里重申，供切片 B 参考）：开 `--profile` 后每个 JS 帧多一个局部变量，宿主栈溢出前能递归的深度少约 3%（`E0347-N3` 的 `stepCount` 3788 → 3676，结论相同）。贴着宿主栈上限的深递归程序可能出现加了 `--profile` 才溢出的情况。
2. **`E38` 是按用户 Q2 留待后续修复的已知门禁脆弱点**：本轮主控实测 46/46，但 2 核宿主机在多批次并发时 `meth400` 的余量只有 0.1–0.7 s，后续并行批次仍可能误报。用户已裁定“任务结束后另行修复这个测试”，需要单独排期。
3. **`topFunctions.fnKey` 对同包同名自由函数显示生成器改名后的名字**（如 `work~case`、`work~case·a`）：归属正确，只是展示名不是源码里的写法。切片 B 消费热点榜时需要知道。
4. **`docs/plan/todo.md` §1 进行中列表里的 `std` 轨 B 切片 `A2` 那一行没有勾选**（理由见 §5），留给计划维护方处理。
5. `D384`（基线既有，🟡 Minor）仍开放，与本单无关。

## 流程摩擦

无（首轮已报“`E38` 低负载复测做不到”；实施方已报编排器预检与“无新提交”熔断叠加的问题。本轮不重复上报）。
