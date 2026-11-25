# T-20261125-d247-d248-trait-flow-origin 实施流水

> 副本，由 plan_sync.ts 重写。过程与实测数字以任务日志 docs/log/tasks/T-20261125-d247-d248-trait-flow-origin.md 与验收报告（docs/tests/）为准；提交与分支以 git 为准。

- 批次：B-20261122-s2-wave1
- 工作分支：orch/T-20261125-d247-d248-trait-flow-origin；最新提交：730d83bd
- 当前阶段：READY_TO_MERGE（等待用户合并）；返工 1 次；预检重试 0 次；第 0 步退回 1 次
- 耗时拆解：总 2h45m（Agent 2h15m + 测试 30m30s）；消耗：agy 1.99M · claude 16.01M ($8.73)

## 状态迁移

| 时间 | 从 | 到 | 说明 |
| :-- | :-- | :-- | :-- |
| 2026-11-25 12:55:04 +09:00 | PENDING | PREPARE | 依赖已进入 origin/develop，交接单就位 |
| 2026-11-25 12:55:05 +09:00 | PREPARE | STEP0_IMPL | 建好 orch/T-20261125-d247-d248-trait-flow-origin 与独立 worktree，先做第 0 步 |
| 2026-11-25 13:24:10 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 d55191de 并推送 |
| 2026-11-25 13:28:01 +09:00 | STEP0_REVIEW | STEP0_IMPL | 第 0 步核对 MINOR_FIX，退回重写（第 1 次） |
| 2026-11-25 13:48:32 +09:00 | STEP0_IMPL | STEP0_REVIEW | 第 0 步已提交 cd680938 并推送 |
| 2026-11-25 13:50:25 +09:00 | STEP0_REVIEW | IMPLEMENTING | 第 0 步核对 PASS_WITH_NOTES，补充追加进交接单，直接进编码 |
| 2026-11-25 14:19:25 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 93261e3d |
| 2026-11-25 14:24:33 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261125-d247-d248-trait-flow-origin |
| 2026-11-25 14:44:20 +09:00 | ACCEPTING | IMPLEMENTING | 验收要求返工（第 1 轮）：验收线退回 |
| 2026-11-25 15:11:44 +09:00 | IMPLEMENTING | PREFLIGHT | 实施完成 dc82abf1 |
| 2026-11-25 15:16:55 +09:00 | PREFLIGHT | ACCEPTING | preflight 与全量 regress 全绿，已推送 orch/T-20261125-d247-d248-trait-flow-origin |
| 2026-11-25 15:32:29 +09:00 | ACCEPTING | MERGE_GATE | 独立验收通过（PASS_WITH_NOTES） |
| 2026-11-25 15:41:26 +09:00 | MERGE_GATE | READY_TO_MERGE | 预演合并门禁全绿，终态已推送 orch/T-20261125-d247-d248-trait-flow-origin |

## 主控实测

- preflight：退出码 0；regress 40/40；catalog 一致
- regress --full：40/40
- patch_census：| 合计 | 51 | 21 | 6 | 282 | 104 | 36 | 9 |
- impact_scan：可比 4552 个，预测外 0 处
- fuzz：种子 20280022，健全性缺陷 0/0
- merge_gate：预演合并 regress --full --with-cli 40/40

## 预期外情况

- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】编排模式只读核对要求不写任何文件，而 `jenny check` 只能读文件、不能从标准输入读，所以我没法写探针实测 impl 体内 `-> Self.Item` 是否放行。这一条是对照代码推断的（build.ts:96 coreType 只处理单段 Self，pushFn 不把 Self 放进 typeParams，types.ts isView 对未知名返回 false）；我把它列为返工条目，要求实施线在原型副本上补测确认。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单"需要停下来问"一节把"第 0 步查出与 D247/D248 不同根因的漏报（登记后报用户定排期）"列为 NEED_HUMAN 触发项，验收 SOP §6.1 却规定不同根因的既有问题登记后继续流转、不为此停单，两处说法不一致。对新登记的 D256 我按 §6.1 放行，同时写进 unexpected_notes 和 human_note 报给用户定排期。
- 【流程摩擦·claude-acceptance·第 0 步：核对设计卡】实施方任务日志的"## 流程摩擦"写的是"无"，但它其实碰到了上面这条口径冲突（D256 是 Major 漏报，却没有停单）。只读核对阶段不能写文件，这条无法在日志里更正，只记在本回执里。
- D254（Minor，范围外，已登记台账）：关联类型无 impl 兜底解析退化为具体结构同名类型，留待后续切片处理。
- D255（Minor，范围外，已登记台账）：通用类型别名与多层泛型方法体关联类型展开细节留待后续切片处理。
- D256（Major 健全性缺陷，范围外，已登记台账，待另立切片排期）：未实例化关联类型投影 T.Item 在 borrow_cfg 分类时落入 trivial，String/Vec 等移动语义实参在方法体内多次消费时静态通过但运行期触发 [READ_MOVED]。
- 【流程摩擦·claude-acceptance·独立复核】验收 SOP §3 和交接单的五维探针要求测“成员导入与重命名（`{Item as Alias}`）”，但现行文法不支持 import 重命名，也不支持用户 trait 写用户超 trait（都报 E0105）；验收线改用具名成员导入加类型别名、带方法级类型形参的默认体代替，并在报告里说明。
- 【流程摩擦·claude-acceptance·独立复核】主控事实块里 regress --full 是 40/40，实施方日志写的是 --full --with-cli 41/41，两边口径不同；验收线按“E16x 只在 --with-cli 下跑”判断不矛盾，没有重跑。
- D254（Minor，范围外，已登记台账）：多层关联类型投影值调用关联约束方法误报 E0348，留待后续切片处理。
- D255（Minor，范围外，已登记台账）：predicates.ts 8 个 K-2 谓词对抽象投影截末段撞同名 struct Item 误报 E0203 及 showType 末段展示，留待后续切片处理。
- D256（Major 健全性缺陷，范围外，已登记台账，待另立切片排期）：未实例化关联类型投影 T.Item 在 borrow_cfg 分类时落入 trivial，String/Vec 实参重复 own 移交静态通过但运行期触发 [READ_MOVED]。
- 【流程摩擦·claude-acceptance·独立复核】编排提示只要求给“交接单点名的台账条目”追加已验收，没提验收线首轮自己登记、随本单返工修好的 D257；验收线实测确认关闭后，同口径给 D257 追加了“已验收（根本）”，并在报告里注明。
- 新登记 D258（Major，类型健全，基线既有，与本单根因独立）：配对 .jni 与 .jn 对同一个 impl 写了不同的关联类型绑定（如 str 与 i64）时，蓝图一致性检查不报，跨模块调用 check 全过、run 报 illtyped。
- 首轮登记的 D257（泛型返回 T.Item 时类型混淆）已随本单返工根本修复，留出探针 B27、B28、C08 实测确认后追加“已验收”。
- 范围外既有的 D254、D255、D256（健全性 Major）仍开放，待排期。
