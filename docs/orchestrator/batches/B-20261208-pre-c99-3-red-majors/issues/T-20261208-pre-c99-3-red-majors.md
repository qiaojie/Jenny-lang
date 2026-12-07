# T-20261208-pre-c99-3-red-majors 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-12-08 03:09:02 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】任务日志 §2.1 给的检索口径（grep '"ImplDecl"'，排除生成物后 23 个文件）与 §2.2 触点矩阵对不上：矩阵只覆盖约 15 个文件，其余文件缺少“不改，因为…”的逐条结论；验收线只能按同一口径自己重扫逐个比对，才发现漏掉 5 个按宿主名建键的消费点。

## P2：第 0 步退回

- 发现于：STEP0_REVIEW，2026-12-08 03:09:02 +09:00
- 现象：R1（缺触点，D396）：在 §2.2 触点矩阵和 §3.1 项 4 补入以下 ImplDecl 消费点，逐条写明“改”或“不改及理由”：① resolve/resolver.ts:214-225（固有 impl 的关联常量按 d.target.declKey，也就是别名键，登记到 addAssocConst，type A = S; impl A { const K } 后 S.K 的解析会出错；设计卡已声称支持关联常量，必须收敛）；② verify/decl_check/ctfe.ts:818-823（关联常量校验键为 `${别名}.${K}`，须与 decl_index.ts 展开后的 constDecls 键一致）；③ backend/js/arena_elide.ts:226-260（dropHookKeys、dropHookBares、mutSelfMethods 和 analyzeFn 的 selfTy 都按别名名登记；经别名写的 drop 钩子或 mut self 方法会被当作“没有未知用户调用”，可能错误地消除 Arena 检查，属于健全性相关触点）；④ verify/gc/gc_cycle_graph.ts:1045-1052（selfTy 直接取 impl.target，整个文件没有别名展开）；⑤ check_file.ts:923-933（collectFnSignatures 按别名名记录 `${owner}.${m}` 签名摘要）。；R2（唯一入口落点与导入边界）：backend/js/arena_elide.ts 文件头约定只能导入 core/、frontend/span.ts 和 ./arena_emit.ts。设计卡把 resolveImplTargetType 放在 sema/type_subst.ts，又在 FC-14 承诺“没有第二份别名展开逻辑”，两者冲突。请明确：要么把唯一入口（或它依赖的纯展开函数）下沉到 arena_elide 可以导入的层，并核对 E43 分层方向；要么写明 arena_elide 怎样复用已有的 aliasesByKey 走同一套展开语义，并相应修正 FC-14 的措辞。；R3（补失败关闭条目）：为 R1 新增的触点补 FC 编号。至少要求 arena_elide 遇到无法展开到真实名义类型的 impl 宿主时按“存在未知用户调用”处理，不做消除（失败关闭）；resolver、ctfe 与 decl_index 的关联常量键必须同源。同时在 §5.1 的 D396 正例里补一条：经别名写关联常量和 drop 钩子，用 S.K 访问并在 jrt 默认档触发 drop 的端到端用例，再补一条经别名写 mut self 方法、与 Arena 检查消除交互的 jrt 用例。；口径答复/补充：答复“请验收线确认项”第 1 项（D405 算符口径）：确认。以 R03 §1.2 第 3 条和 type_utils.ts 的 ALLOWED_OPERATORS 为准，共 14 个算符串：+ - * / % & | ^ << >> ~ == [] []=；其中 - 有一元和二元两种形态，合计 15 种。交接单 §3.3 括号里的列表只是简写，按“铁律 1 > 更具体条文”以规范全集为准。!= 按 !(a == b) 脱糖；< <= > >= 经 impl Ord.cmp；op= 只对只读 self 的二元算符脱糖（own self 的 op= 由检查器报 E0211，C99 不用为它另开路径）。；口径答复/补充：答复“请验收线确认项”第 2 项（三处连带加固）：确认可按 implementation_sop §4.3 纳入。impl BuiltinTrait for Alias 和跨包别名孤儿检查，都可以从 R03 §1.5 IT-1(f)“类型别名先展开”与 §1.1 包级孤儿规则第 1、2 条直接推出，验收线复扫全仓同文件及配对蓝图的别名作 impl 目标写法，只命中 r3_04（约束别名，维持 E0343）。注意基线实测 impl Eq for V（V 是 Vec<i64> 的别名）目前报 E0511，展开后应报 E0513；要在语料和日志里写清最终报码集合，避免叠报。；口径答复/补充：D404 补充：consumeValOwnership 新增的失活分支只对真正拥有所有权的局部生效（loc.aliveFlagExpr 非空且不是 isBorrowBinding；const_ptr / mut_ptr 借用绑定的 aliveFlagExpr 本来就是 null）。请在 G4 自检里加一条只读形参和只读 self 流经消费点的回归，证明不会误清标记或漏释放（live_allocs == 0）。；口径答复/补充：D406 补充：typeMayHaveUserEqOrOrd 对所有用户 struct/enum 都返回 true 是安全的保守口径，但会让无字段的自动合成 Eq 枚举比较也登记安全点和 KA/KB 守卫。建议收窄为“Eq/Ord 解析可能到达用户代码”：手写 impl Eq/Ord、@operator("==")、字段递归含上述情形、泛型形参或 Self。无论是否收窄，都在 E44 补一条“无字段枚举 == 不新增临时根”或“新增临时根数为 N”的计划锁；若 E44/E48/E49 的既有快照或计数断言因此变化，提交前逐条写进任务日志作为预测内变化。；口径答复/补充：规范补写限制：R03 §1.1 第 2 条和 R15 E0513 只补 A1 的展开口径。设计卡把本包 error 声明也列为放行，可以写成“本包用户名义类型（struct / enum / error），按直接写法的现行规则判”，不得借此新增语义；R15 E0516 条目中“固有 impl 在语法层先报 E0105”的说法，要与“别名展开为引用构造器时在语义层报 E0516”同步改述，保持两卷一致。

## P3：额度上限

- 发现于：ACCEPTING，2026-12-08 04:29:12 +09:00
- 现象：claude 撞上额度上限（You've hit your 5-hour limit · resets 5am (Asia/Tokyo)），自动等待至 2026-12-08 05:05:00 +09:00（第 1 次）

