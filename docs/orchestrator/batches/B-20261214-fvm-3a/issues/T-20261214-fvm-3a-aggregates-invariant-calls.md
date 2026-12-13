# T-20261214-fvm-3a-aggregates-invariant-calls 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：预检失败

- 发现于：PREFLIGHT，2026-12-14 03:39:49 +09:00
- 现象：        | `backend/lower/abi.ts` | 0 | 0 | 0 | 0 | 0 | 0 | 0 | /         | `backend/lower/cleanup.ts` | 6 | 2 | 0 | 0 | 4 | 3 | 0 | /         | `backend/lower/gc_guards.ts` | 7 | 3 | 0 | 0 | 5 | 0 | 1 | /         | `backend/lower/gc_roots.ts` | 6 | 2 | 2 | 0 | 5 | 0 | 0 | /         | `backend/lower/gc_typeinfo.ts` | 0 | 0 | 0 | 0 | 3 | 0 | 0 | /         | `backend/lower/index.ts` | 0 | 0 | 0 | 0 | 1 | 0 | 0 |

## P2：流程摩擦

- 发现于：IMPLEMENTING，2026-12-14 03:40:51 +09:00
- 现象：【流程摩擦·agy-code·编码与自检】tools/preflight.ts 第 2 项三件套闭环核对 / 提示词仅要求在任务日志写“无需更新台账” / 交接单对 D474 仅声明“保留失败关闭防线、不提前放宽”被 extractNamedLedgerIds 误判为需更新台账，且 hasStructuredLedgerExemption 拒绝带自定义加粗前缀 `- **台账与提案更新说明**：无需更新台账（...）` 的行格式 / 改为独立结构化行 `- 台账闭环：无需更新台账：...` 后重跑 preflight 全部通过。

## P3：验收返工

- 发现于：ACCEPTING，2026-12-14 04:06:08 +09:00
- 现象：验收线退回（含健全性缺陷 1 个，自主返工）：【健全性，必改】vir_lower.ts 的 BinaryExpr 分支对聚合体 ==/!= 按操作数类型递归检查全部分量（结构体字段、枚举各变体载荷、元组分量、T? 内层，含泛型实例化后的类型）；任一分量类型有用户 Eq（显式 impl Eq 或 @operator("==")）即报 FV_UNSUPPORTED_CONSTRUCT。“有没有用户 Eq”复用 sema 已有的 trait 实现索引，不另建按类型名查的表（规范依据 R03 §1.2 第 2 条：外层自动合成的 Eq 递归使用分量的 Eq）。；【健全性锁】把验收探针 H01/H01b 的四种外层形态（结构体 Outer{i: Inner}、元组 (Inner, i64)、可空 Inner?、枚举载荷 E.A(Inner)，Inner 有 impl Eq 恒返回 true）写进 z3_soundness_tests.ts，断言退出码 1 且状态不是 verified；同时保留一个所有分量都是自动合成 Eq 的聚合体相等正例仍证毕。；【漏测】补一个只有构造点检验能抓住的负例：@verify("contracts") 的私有函数构造违反不变式的 S（如 S { lo: 10, hi: 0 }），之后只读字段、不从 pub 出口返回、也不传给 pub fn；断言报告里有 kind=struct_invariant 的证伪目标且位置在构造表达式。在 /tmp 副本撤回构造点目标（vir_lower.ts 构造位点 struct_invariant 发射条件）后实测该用例变红，写进日志。；任务日志追加返工记录（逐项标根本 / 临时补丁及实测数字），交接单末尾追加“## 完成情况汇总（返工）”。

## P4：流程摩擦

- 发现于：ACCEPTING，2026-12-14 04:40:35 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】交接单 §1 文件边界禁止改 compiler/src/sema/**，铁律 2 要求单一真值源，E43 第 9 条又只允许 fv 导入 sema/core、不能导入 verify/**；“分量是否有用户 Eq”的权威判定在 verify/decl_check 里，在本单边界内既不能复用也不能下沉，实施方只能自建判定表导致漏判复发；复核轮按铁律 5 交用户裁定。

## P5：健全性红线

- 发现于：ACCEPTING，2026-12-14 04:40:35 +09:00
- 现象：FVM-3a 返工复核：构造点锁已补齐（V4 现被击杀），首轮 H01/H01b 及多种变体已失败关闭；但分量的 == ：FVM-3a 给形式化验证器加上了聚合体的结构相等（交接单 §2.1）。首轮验收发现：外层结构体、元组、可空或枚举自动合成 Eq，而分量类型有用户自定义 Eq 时，fv 把 == 当成逐字段结构相等，能证出运行期必然违例的 ensures。

