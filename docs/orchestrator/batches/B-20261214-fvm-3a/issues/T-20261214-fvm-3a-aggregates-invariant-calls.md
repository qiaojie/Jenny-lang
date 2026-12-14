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

## P6：第 0 步退回

- 发现于：STEP0_REVIEW，2026-12-14 11:22:39 +09:00
- 现象：【R1 真值表第 7 行改判，健全性必改】“trait 默认体 @operator("==") 织入 + 固有同名 eq 遮蔽”在 fv 一侧必须算作“含用户 ==”，失败关闭报 FV_UNSUPPORTED_CONSTRUCT。实测依据：trait AlwaysEq { @operator("==") fn eq(self, other: Self) -> bool { return true } }、impl AlwaysEq for C {}、impl C { fn eq(self, other: C) -> bool { return false } }，q 的 ensures 是 result == false，函数体是 (C{v:1},0) == (C{v:2},0)。jrt run 报 CONTRACT_VIOLATION，C99 顶层 C == C 同样违例；现分支 jenny verify 却给出 verified。如果检查器的 explicitEq（IT-8 自动合成抑制）要保持现有行为，sema/user_eq.ts 就分别导出两样东西：一个是供检查器用、逐位保持现状的集合，另一个是供 fv 用的保守谓词，后者不做 inherentCover 过滤。日志里写清两者的差别和理由。补 Z3 锁：上述程序的顶层、元组、T?、结构体字段四种包裹形态，全部必须是 unsupported、退出码 1。；【R2 提供者枚举真正只有一份】decl_index.ts 的 provs 循环（:621-668）同时喂 idx.explicitEq 和 memberCands / opCands，包括 ① impl 写出的成员、③ 织入的默认体、inherentCover 过滤、opOfProv 与 bpStubFns 的 U1 继承。按 §14 现在的写法，user_eq.ts 会再实现一遍同样的枚举，检查器的算符分派表还留着旧实现，仍是两份。设计卡要写明：这段枚举逻辑（逐实体的提供者列表与提供者算符）整体下沉到 sema，decl_index 用它同时登记 explicitEq 和 opCands / memberCands，fv 复用同一函数。；【R3 匹配器口径】decl_index 的 inherentCover、pickProvider、traitImplMatch 用的都是 verify/decl_check/impl_pat.ts#matchPat；§14 计划在 user_eq.ts 里改用 sema/type_subst.ts#matchImplTargetPattern，而且 explicitEqFor 会改为委托给它。两个匹配器并不相同：matchPat 会拒关联类型投影、按 normHead 归一 isize/usize 等。设计卡二选一：通过回调注入检查器现用的匹配器，保证检查器行为逐位不变；或者逐条论证两者等价，并给出对照探针。fv 一侧建议按类型头判断：类型头上任一实例或经默认体提供了 ==（含 R1 的情形）就失败关闭，避免依赖实例级匹配。；【R4 §14 补 impact-predict 与连带项处置】§14 改动了检查器文件 verify/decl_check/decl_index.ts，必须在 §14 内单独写一个 json impact-predict 块（即使预测为空也要写），并说明 FC-Q1-5 用什么证明零变化。sema/const_eval.ts 的 explicitEqTypes 是同问题的第三份判定：要么按 implementation_sop §4.3 作为连带修复改为复用 user_eq（写清对 CTFE 的影响面和探针），要么登记台账并写进“不改什么”和需留意事项，不能静默不提。；【R5 fv 建索引的文件集合】写明 fv 构建用户 Eq 索引时，传入的文件集合与检查器一致：coreFiles、blueprintFiles，以及 constPrivateExplicitEq 依赖的被导入模块 .jn 实现文件。补一个用例：被导入模块里一个类型的 impl Eq 或 @operator("==") 只写在 .jn 中，把它作为聚合体分量参与 ==，必须失败关闭。；口径答复/补充：【确认项 1 答复】本轮不改 compiler/tools/lower_import_guard.ts：Q1 决策 A 授权的范围只有 sema/**、verify/decl_check 和 fv/**，tools/ 不在其中。user_eq.ts 只导入 core/ 与 sema/{type_names,type_subst}.ts，这两个文件都在 LOWER_ALLOWED_SEMA_FILES 里，已满足规则 8 的口径。需要注意 sema/check.ts 现在就导入了 verify/，所以 sema/** 整体并不受反向隔离保护。建议在需留意事项里登记一条后续项：把 src/sema/user_eq.ts 纳入 NEUTRAL_SEMA_GUARDED_FILES，由用户另行排期。；口径答复/补充：【确认项 2 答复：不予确认】检查器侧的 explicitEq 可以保留 inherentCover 过滤，与 decl_index.ts:640 的现状逐位一致，但 fv 侧不能据此判为结构相等，按 rework_items R1 处理。依据：R03 §1.5 IT-4 规定的提供者次序是 ① impl 写出 → ② 涵盖 τ 的固有方法 → ③ trait 默认体；实测中 jrt 和 C99 都走了默认体（固有 eq 返回 false、默认体返回 true 时，C == C 结果为 true）。运行期确实调用了用户代码，只是调用的对象与规范次序不一致。这个三方矛盾属于既有的规范与编译器分歧，登记台账交用户裁定，不在本单修复。

## P7：主控 fuzz 基线分流

- 发现于：ACCEPTING，2026-12-14 12:20:30 +09:00
- 现象：种子 382505002 的健全性缺陷 内存 0 / 类型 1 经主控在基线副本重放全部复现，判为基线既有：未退回返工、未计返工轮次（第 1 次基线分流），交验收线查台账登记：type_defect_1（E0106/E0106-P32）

