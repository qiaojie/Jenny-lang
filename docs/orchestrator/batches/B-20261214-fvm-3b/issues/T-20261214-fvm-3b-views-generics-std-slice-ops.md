# T-20261214-fvm-3b-views-generics-std-slice-ops 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_IMPL，2026-12-14 15:10:37 +09:00
- 现象：【流程摩擦·agy-code·第 0 步：写设计卡】交接单口径冲突：§1 红线严禁触碰 docs/design/specs/**（且 batch.json 将其列入 regress_affecting_paths），而 §4 #3 要求同步 docs/design/specs/proposal 卷首与总表状态行；已在设计卡“请验收线确认项 #4”建议沿用 FVM-2/FVM-3a 惯例由验收收口回填。

## P2：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-14 15:15:06 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §4 #2 要求撤回变异“至少 6 刀”（并逐一列出 ①～⑥），§4 #3 的文档闭环条款却写“如实记录……5 刀撤回变异结果”，同一交接单内刀数口径不一致；按更具体的 §4 #2 列举条文裁定以 6 刀为准，写入 step0_notes。

## P3：验收返工

- 发现于：ACCEPTING，2026-12-14 16:55:44 +09:00
- 现象：验收线退回：在 compiler/tests/fv/z3_soundness_tests.ts 补非零父偏移成对锁（正确落点证毕、错误落点宣称证伪）：子视图的子视图 slice_mut 写（参考探针 H02）、子视图读下标及模块化调用对子视图实参 ensures 的偏移平移（参考 H20）、子视图 swap（参考 H21）、非零偏移子视图上 split_at_mut 的尾视图写（参考 H32）。；补 BitVec 档 slice/slice_mut 的 start + count 数学求和锁：函数含位运算，在 64 位与 --target-bits=32 下以 cnt > ISIZE_MAX - st 强制数学溢出，必须报 slice_index_bounds（参考 H24/H25）。；在导出副本上用 docs/tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_probes/mutate.py 实测 V1/V4/V7/V8/V9 五刀撤回变异，全部须被 node tests/fv/run_tests.ts 击杀；结果记入任务日志，并在交接单文末追加“## 完成情况汇总（返工）”。

