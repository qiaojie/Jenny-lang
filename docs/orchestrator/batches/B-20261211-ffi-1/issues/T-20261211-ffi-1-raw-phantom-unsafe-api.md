# T-20261211-ffi-1-raw-phantom-unsafe-api 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：规范裁定

- 发现于：STEP0_REVIEW，2026-12-11 02:34:14 +09:00
- 现象：FFI-1 第 0 步设计卡结构整体合格（D385 根因定位准确，ptr<T>/TypeRef 全触点、16 条失败关闭：FFI-1 第 0 步设计卡（任务日志 docs/log/tasks/T-20261211-ffi-1-raw-phantom-unsafe-api.md）结构合格，但“请验收线确认项”第 5、3 项和交接单对 E0601 的要求，涉及规范

## P2：流程摩擦

- 发现于：ACCEPTING，2026-12-11 04:31:29 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】编排提示词的硬红线规则（regress --full 未全绿时严禁 PASS / PASS_WITH_NOTES）没有区分基线既有失败：本轮 E20 / E49 是 develop 带入的、本单返工也修不了（改那两处断言超出本单范围）。本轮因本单自身有漏网照常退回，但只要 D451 没在 develop 修好，复核轮就算本单全部修好也只能给 NEED_HUMAN。处理方式：登记 D451 并写进告知，提请 develop 侧先修。

## P3：验收返工

- 发现于：ACCEPTING，2026-12-11 04:31:30 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：F1：verify/ffi/unsafe_boundary.ts 的 typeHostOfExpr（及 resolveUnsafeApiTarget 的关联函数路径）先对类型别名做展开，再按名义宿主查 @unsafe_api，覆盖本地 type Al = S、成员导入别名、模块限定别名 type Al2 = m.S。补至少 3 条 E0611 反例语料（三种别名在块外调用 Al.make()），再补块内经别名调用的正例。参考探针 docs/tests/2026-12-10_ffi_1_raw_phantom_unsafe_api_acceptance_probes/H02、H06、H06b。；F2：非可空 raw T / raw(mut) T 与 null 做 == / != 比较时报 E0345（P-02 v3.2 §8.3 微矩阵 3、交接单 §1.2 #2；同形的 heap / gc / i64 已报），可空 raw? / raw(mut)? 的 != null 窄化保持可用。补反例语料（raw == null、raw(mut) != null）和正例（raw? != null 窄化）。参考探针 H22b。；G1：为 raw T → raw(mut) T、raw? T → raw(mut)? T 各补一条 E0345 规范语料。撤回 compat.ts 第 130 行的 isRawMut 方向拦截后，目前 547 条 E0345 语料全绿，只有 tests/ffi T1 一条单测变红。；文档：任务日志「## 请验收线确认项」第 3 条（Phantom 登记 Default）和第 5 条（闭包重置 inUnsafeMask）已被用户决策 Q1(1)(2) 取代，在两条末尾注明「已由 Q1 取代」；交接单文末追加「## 完成情况汇总（返工）」。

## P4：预检失败

- 发现于：PREFLIGHT，2026-12-11 04:49:22 +09:00
- 现象：regress 未全绿（退出码 1）： / | E3 | 属性登记 | ✅ | 0.1s | attr-check：登记表 16 个属性，生成物与规范引用一致。 | / | E4 | C1 门禁 | ✅ | 0.5s | 8 个准出用例全部通过。 | / | E5 | 文法自检 | ✅ | 0.6s | 17 个自检用例全部通过。 | / | E6 | 词法 | ✅ | 0.0s | 29 个自检用例全部通过。 | / | E7 | 命名基线 | ✅ | 0.0s | 7 个自检用例全部通过。 |

## P5：范围变更

- 发现于：IMPLEMENTING，2026-12-11 04:50:08 +09:00
- 现象：FFI-1 返工内容已全部完成且本单范围 48 项门禁全绿，但主控 PREFLIGHT 被基准 develop 既有缺陷：FFI-1 返工清单全部 4 项（F1 别名展开封堵 @unsafe_api 绕过、F2 非可空 raw/raw(mut) 判空报 E0345、G1 补齐 raw→raw(mut) 规范语料、文档对齐 Q1）均已在提交 fcd594f6 /

