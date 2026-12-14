# T-20261125-d247-d248-trait-flow-origin 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-25 13:28:00 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】编排模式只读核对要求不写任何文件，而 `jenny check` 只能读文件、不能从标准输入读，所以我没法写探针实测 impl 体内 `-> Self.Item` 是否放行。这一条是对照代码推断的（build.ts:96 coreType 只处理单段 Self，pushFn 不把 Self 放进 typeParams，types.ts isView 对未知名返回 false）；我把它列为返工条目，要求实施线在原型副本上补测确认。

## P2：第 0 步退回

- 发现于：STEP0_REVIEW，2026-11-25 13:28:01 +09:00
- 现象：【D248 关键触点缺失·失败关闭缺口】设计卡 §3.2、§7.1、FC-D248-1 目前只保留投影路径，`isView` 也只在投影根属于 allTypeParams 时判可能是视图。下面两类会照旧判成非视图名，返回或写出视图时漏报：① impl 块体内的 `Self.Name`（build.ts:96 的 coreType 只对单段 `Self` 走 selfAlias；pushFn 的 typeParams 里没有 `Self`）；② 具体宿主投影 `Holder.Item` / `Foo<i64>.Item`。按方案它们会变成名字 `Self.Item` / `Foo.Item`，isView 返回 false，checkRetView 直接返回，FlowImpl.ret 为空，调用方拿到空来源。next/01 §1.1 第 3 条明文允许 impl 内写 `Self.Name`，并规定按 impl 绑定归一。请补设计：coreType（或 borrow_cfg 的签名、字段类型入口）怎样把这两类投影归一成绑定的具体类型。必须和 decl_check 的 resolveAssocBinding / assocCands 共用同一个真值源，不许在 borrow_cfg 另建第二张关联类型绑定表；解析不了的投影要失败关闭（按可能是视图处理，或抛内部断言），不许落成非视图裸名。同步改写 FC-D248-1 的措辞。；【D248 正交矩阵补格】在 §5.2 补以下各格的基线与原型实测，每个被调方形态至少 4 种实参形态：impl 体 `fn get(self) -> Self.Item { return 局部视图 }`（定义处应报 E0207）、impl 体返回 `self.s` 后调用方静态调用并改写源（应报 E0202）、impl 体 `mut dst: Self.Item` 去向、自由函数签名 `-> Holder.Item` / `mut dst: Holder.Item`、结构体字段 `x: Holder.Item`（结构体按字段传染视图）、`Foo<i64>.Item` 实例化为 str 的反例，以及上述写法实例化为 i64 的近邻正例（不得误拒）。另外确认 E0511-P2 这类既有 impl 投影语料结论不变。；【impact-predict 复核】补完上面的设计后，在原型副本上重跑全仓 impact_scan，更新 ```json impact-predict``` 清单。如果出现新增拒绝，逐个判断是规范本该拒还是误拒，出现误拒就按交接单停下问。；口径答复/补充：assocNonView 要写清键的结构（建议用 trait 唯一名加关联类型名），并覆盖 externalDecls 里导入的 trait（五维中的成员导入、模块限定、跨包同名），否则导入的 `type Item: NonView` 会被误拒；多级投影 `T.It.Item` 解析不了时一律按可能是视图处理，并补一格探针。；口径答复/补充：D247-C 在配对 `.jni` / dep.bpFile 上跑 checkDeclRules 和 checkOwnership 时，只取含默认方法体的 TraitDecl 产生的诊断，`.jni` 里其他声明的诊断不得泄漏或重复上报（对照 check_file 已有的配对通道去重）。请补一条“.jni 另有一个无关声明错误”的探针，确认诊断不翻倍。另外在日志里注明：规范没写明默认方法体能否放在 `.jni`，本单按失败关闭检查，不改规范。；口径答复/补充：FC-D247-2 断言 selectMethodSig(Self, m) 恒返回 null，这一点要用探针锁定，不能只靠推断：补一格存在 blanket impl（`impl<T> Other for T`，方法与默认体内调用的方法同名）或固有同名方法的情况，确认默认体内的 `self.m()` 仍走 FlowContract(Tr.m)，或者失败关闭。；口径答复/补充：按 SOP §4.2 第 3 项，在影响面里补一份 grep 触点清单：全仓构造或改写 CoreType `kind: "name"` 的位置，以及按 `name` 字符串查表的位置（model.structs / enums / sigs / typeAliases.get 等）。逐个确认带 `.` 的投影名进入这些表时不会误命中，也不会静默落入 trivial / 非视图分支。；口径答复/补充：storageClass / classify 对抽象投影名判 trivial 的问题，请先用探针核实：`T.Item` 实例化为 String 时，移动后再使用是否漏报。确认后登记新台账条目（先核对当前最大 D 号），本单不修。

## P3：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-25 13:50:25 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单"需要停下来问"一节把"第 0 步查出与 D247/D248 不同根因的漏报（登记后报用户定排期）"列为 NEED_HUMAN 触发项，验收 SOP §6.1 却规定不同根因的既有问题登记后继续流转、不为此停单，两处说法不一致。对新登记的 D256 我按 §6.1 放行，同时写进 unexpected_notes 和 human_note 报给用户定排期。

## P4：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-25 13:50:25 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】实施方任务日志的"## 流程摩擦"写的是"无"，但它其实碰到了上面这条口径冲突（D256 是 Major 漏报，却没有停单）。只读核对阶段不能写文件，这条无法在日志里更正，只记在本回执里。

## P5：流程摩擦

- 发现于：ACCEPTING，2026-11-25 14:44:20 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】验收 SOP §3 和交接单的五维探针要求测“成员导入与重命名（`{Item as Alias}`）”，但现行文法不支持 import 重命名，也不支持用户 trait 写用户超 trait（都报 E0105）；验收线改用具名成员导入加类型别名、带方法级类型形参的默认体代替，并在报告里说明。

## P6：流程摩擦

- 发现于：ACCEPTING，2026-11-25 14:44:20 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】主控事实块里 regress --full 是 40/40，实施方日志写的是 --full --with-cli 41/41，两边口径不同；验收线按“E16x 只在 --with-cli 下跑”判断不矛盾，没有重跑。

## P7：验收返工

- 发现于：ACCEPTING，2026-11-25 14:44:20 +09:00
- 现象：验收线退回：R1：decl_check 调用点投影代换（type_utils.ts substTypeParamsStatic/substSelf/replaceProjHead）要保留投影所属 trait（取自被调方形参约束，作为 traitKey 传给 resolveAssocChain）；decl_index.ts resolveAssocBinding 判歧义前，先合并同模块配对 .jni/.jn 重复登记的同一个 impl 绑定。修完后探针 B01、B24、B26 零诊断，B21、B25 只报期望码；补两个 trait 同名 Item 的正例语料，以及同模块配对 + 泛型投影返回的正例和反例语料。；R2：把 B27（两个 trait 同名 Item，`val v: OwnedBuf = via_gt(ob)`，应报 E0345）和 B28 落成反例语料；仍然解不出的具体投影不能退化成宿主名义类型，要失败关闭。如果超出本单承载量，就留在 D257，并在任务日志里说明。；R3：改正任务日志三处不一致（§11.1 跑红基线提交号、§6.1 与 §11.2 的 state_reset 项数、§6.2(a) 的“type_names.ts:35 天然不相交”说法）；把 decl_index.ts 里错挂在 resolveAssocBinding 上的 inherentProviderFor 文档注释挪回原处。；返工后复跑 docs/design/archive/v0.2-acceptance-probes/2026-11-25_d247_d248_trait_flow_origin_probes/run_probes.mjs，50 格应全部符合期望；impact-predict 清单按新增语料更新。

## P8：流程摩擦

- 发现于：ACCEPTING，2026-11-25 15:32:28 +09:00
- 现象：【流程摩擦·claude-acceptance·独立复核】编排提示只要求给“交接单点名的台账条目”追加已验收，没提验收线首轮自己登记、随本单返工修好的 D257；验收线实测确认关闭后，同口径给 D257 追加了“已验收（根本）”，并在报告里注明。

