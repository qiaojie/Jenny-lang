# T-20261128-jrt-slot-family-tags 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：运行异常

- 发现于：PENDING，2026-11-28 03:04:56 +09:00
- 现象：交接单不在 origin/develop 里：任务 T-20261128-jrt-slot-family-tags 的交接单 docs/handoff/T-20261128-jrt-slot-family-tags.md 在 origin/develop 上找不到。V1 要求先由验收线

## P2：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-28 03:43:00 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3 第 1 项第 3 条拿规范里不存在的“整型之间不隐式转换”当收紧依据，与 core/01 §1 / §1.4 明文的同符号无损拓宽冲突；交接单起草时又规定“写好后不能改”，实施方和验收线只能在设计卡与回执里按铁律 1 以规范为准另行说明。

## P3：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-28 03:43:00 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】设计卡“## 待裁定项”写了“无阻塞性待裁定项”，下面却列了两条请验收线确认的口径；验收提示词“待裁定项非空一律 NEED_HUMAN”没有区分“交用户裁定”与“请验收线确认”，本轮按内容判断它们不需要用户裁定，在 step0_notes 里直接答复，并要求改写为“无”。

## P4：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-28 03:43:00 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单 §3 第 7 条要求 H13 s3a～s3g 在 --unchecked 下全部报 TypeConfusion，与同单 §3.1“w === null 字面量越界照旧报”（s3c/s3d 因此得 fault）互相矛盾；本轮按 §3.1 这条具体规定答复。

## P5：第 0 步退回

- 发现于：STEP0_REVIEW，2026-11-28 03:43:00 +09:00
- 现象：补“元组同符号拓宽流入”触点：core/01 §1.4 第 2 条允许元组逐分量拓宽，而设计卡 §0.4.1 第 2 点的 Rec.fieldTys 只在 rt.arr 构造时挂一次，元组型槽位在 normalizeSlotTy 里归 null，不会重挂。请在设计卡写明重挂标签的方案并纳入单一 coerce() 口径：元组型目标位（带注解 decl、assign、形参、return、结构体字段、泛型 T 实例化为元组）入槽时，按目标类型重挂或复制后重挂分量标签；或者改为从宿主槽的声明类型解析分量族。§0.4.2 判定表“非标量名→原样返回”一行要相应修订。；§0.7 / §0.8 补对应探针和 FC 条目，至少覆盖：`val a: (i32, i32) = (1, 2); var t: (i64, i64) = a; t.p0 = 5000000000`（应 pass 且返回精确值）、struct 字段类型为 (i64, i64) 时用 (i32, i32) 值构造后再写分量、返回 (i64, i64) 的函数 return 一个 (i32, i32) 绑定后再写分量、嵌套元组；每格放进 SL/ 段或 exec_tests 的接受格，并在撤回变异里加 1 刀（撤回重挂标签 → 该格转红）。；§0.5.4 归类表补上 if/match 壳合流类型下推给臂尾（为使 H13 s3d 触发）这项 gen.ts 发射改动，标为 (a) 类，写明落点、修法性质和 §4.3 四项门槛判定；不满足门槛时 s3d 只登记为已知告知，不扩大改动面。；“## 待裁定项”改写为“无”，两条口径确认移到 §0.1 / 需留意事项，并注明已由第 0 步核对线按 core/01 §1、§1.4 和交接单 §3.1 确认（见 step0_notes）。；口径答复/补充：口径确认 1（策略 W）：已逐字核对 core/01 §1 转换铁律第 1 条“同符号无损拓宽自动完成（u8→u16→…、i8→…→i64、f32→f64）”、§1.4 第 2 条“转换铁律（§1）的同符号无损拓宽”和 §1.4 第 5 条“检查器接受的程序 jrt 可证其运行时形态”，规范中没有“整型之间不隐式转换”原文；采用策略 W（同符号拓宽放行，窄化与跨符号报 TypeConfusion）符合规范，不需要用户裁定。注意 §1.4 第 2 条“定长数组元素不按拓宽转换”，数组的 elemTy 保持精确类型即可。；口径答复/补充：口径确认 2（H13 s3c/s3d）：两例都是无位宽字面量 300 进 u8，按交接单 §3.1“w === null 字面量仍按目标宽度 fit（越界照旧报）”应得 fault（INTEGER_OVERFLOW）；断言要精确锁定 kind=fault 和 INTEGER_OVERFLOW，不要写成笼统的“非 pass”。；口径答复/补充：D307 精修：forStmt 的 `s.itemType ?? tyOf(left) ?? tyOf(right)` 依赖检查器把 `0..n` 里的字面量端点 0 定型成 n 的类型（core/01 §1.1 约束来源 ⑬）；请加探针确认 `for i in 0..n`、`for i in n..10`、`for i in 0..=u8.MAX`（n: u8）三种写法的端点 e.ty 都是 u8；遇到字面量端点 e.ty 落成 i64 的情况，改用非字面量端点的类型，避免把 D308 类问题带进区间循环。；口径答复/补充：补注不核对清单：jrt.ts compoundAssign 里 @operator(own self) 那条直接写 loc.cell.value 的路径（宿主是自定义名义类型，属 §0.4.3 第 1 类）、normalizeWeakSlot 弱柄写 null、staticStrView 字符串视图回写，都属非标量内部写点，请在 §0.3 B 表或 §0.4.3 显式列出，满足 FC-12“不得隐式放行未列出位置”。

## P6：流程摩擦

- 发现于：ACCEPTING，2026-11-28 05:08:58 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】本轮提示词说用户决策 Q1 详见 docs/orchestrator/batches/B-20261128-jrt-slot-family/decisions/T-20261128-jrt-slot-family-tags_Q1.md，但验收 worktree 里没有 decisions/ 目录，读不到决策原文，按提示词摘要“选 A：继续”执行。

## P7：验收返工

- 发现于：ACCEPTING，2026-11-28 05:08:59 +09:00
- 现象：验收线退回（含健全性缺陷 3 个，自主返工）：F1：gen.ts slotTyCode() 与 structFieldTypeSpec() 改用已有的 resolveTypeFull() 展开泛型别名（含模块限定 units.G<i64>），让 W<i64>、G<i64>、[N]W<i64> 元素等位置拿到槽位标签；验收线在 /tmp 副本已验证这一处改动可让 h02/h03/h04 共 19 格、mod qualified_generic_alias、pair 7/7 全部转 pass。；F2：normalizeSlotTy / dictSlotTy 要认运行时真实产出的元组字典名 tup<…>（含嵌套 tup<i64,tup<u8,i32>>），或改由 TypeDict.instanceDicts 递归生成 "(T0, T1)" 标签；jrt_tests 的拼写锁改为对 rt.dictOfInst("tup", …) 的真实产出断言；补 Vec<(i64, i64)> / SlotBuf / Bx<(i64, i64)> 拓宽推入后写分量正例，以及 Vec<(u8, u8)> 推入 (i64, i64) 的 --unchecked 反例（探针 unchk/u23 当前放行）。；F3：无标签槽不得按现值推断位宽——coerceAgainstExisting 只核对族（整数 / 浮点 / bool / char / 非标量），不核对位宽与符号；元组整体写进无标签位置（如 struct Deep<T> { pair: (T, i64) } 的 d.pair = sm2）时，不得沿用源 fieldTys 当作目标声明继续核对（清空，或按实例字典代换出目标标签）；设计卡 §0.4.3“不核对”清单写明不核对即不核对。；N1：resolveRecKey 改为复用 core/ast.ts parseTupleFieldIndex（或在 gen.ts 发射规范键名），并把它修掉的基线元组分量写键名缺陷写进日志、领号登记台账。；N2：删除已无消费者的 NON_SCALAR_KINDS，或在日志写明保留理由。；把验收探针 h02～h07、mod/case.jn:qualified_generic_alias、pair 中的假报写法固化进 exec_tests.ts 或 E28 SL/ 段（精确值断言），返工日志给出 bash docs/tests/2026-11-27_jrt_slot_family_tags_acceptance_probes/run.sh <compiler> 实测（期望 67/67）。

