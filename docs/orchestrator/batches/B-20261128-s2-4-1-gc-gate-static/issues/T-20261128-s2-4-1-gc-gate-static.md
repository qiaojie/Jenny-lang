# T-20261128-s2-4-1-gc-gate-static 问题台账详情

> 副本。缺陷与临时措施的状态以 R15 台账为准；这里记录本任务编排过程中暴露的问题（预检失败、返工清单、熔断原因）。

## P1：规范裁定

- 发现于：STEP0_IMPL，2026-11-28 15:40:59 +09:00
- 现象：完成 S2.4-1 第 0 步全链路触点清点、结构设计卡、五维矩阵、失败关闭清单、G-44/G-43 方案与影响面预测并：S2.4-1 需落地 TreeOnly 禁止进入 gc 宿主的静态检查（E0335），但在核对规范与基线实现时发现它直接碰撞既有未决台账 D301：规范在 next/05 §5.3（L447-450）的括号表述侧重构造位（new handl

## P2：流程摩擦

- 发现于：STEP0_REVIEW，2026-11-28 15:53:50 +09:00
- 现象：【流程摩擦·claude-acceptance·第 0 步：核对设计卡】交接单“需要停下来问”写着“impact_scan 门禁一遍出现任何变化”就停单，而本单的目标正是放开 gc 门禁，默认模式下用到 gc 的文件诊断必然改变（交接单 §4 第 6 条本身也要求逐个预测这些变化），两条要求互相矛盾；本轮按更具体的 §4 第 6 条裁断为“出现预测之外的变化才停单”，并写进 step0_notes。建议交接单模板对放开门禁类任务改用这一措辞。

## P3：第 0 步退回

- 发现于：STEP0_REVIEW，2026-11-28 15:53:50 +09:00
- 现象：【Q5 实例化点报码】删掉设计卡 §1.2 拟新增的 POST_INST_TYPE_RULES 两行：gc_weak_nullable_redundant（E0353）和 gc_weak_erased_forbidden（E0304）。依据：next/03 §5.1 写明“无约束泛型外层 T? 代入 gc(weak) U 在实例化点报 E0305”，“gc(weak) dyn/fn/T? 泛型实例化点报 E0305”；next/08 的 E0353、E0305 行口径相同；formal/JennyCore/Predicates.lean 的 gcWeakOptDiag 为 .inst → E0305。现有 post_inst.ts 的 outer_nullable 行（isForbiddenOuterNullable 已含 gc(weak)）和 ref_ctor_matrix 行（allowsErasedInner 对 weak 不豁免 dyn/fn）已经覆盖，只需在门禁放开后用语料确认生效。同步改正 §3.1 矩阵第 ② 列：type Opt<T> = T? 实例化 Opt<gc(weak) S> 报 E0305，struct W<T> { w: gc(weak) T } 实例化 dyn 报 E0305；FC-1 补 gc(weak) T?（内层可空）在源码位报 E0304 的格。；【诊断全名】设计卡写的 E0208_GC_OBJECT_CANNOT_MOVE、E0213_DROP_CONTAINS_GC_OR_TREE_ONLY、E0215_GC_OBJECT_CANNOT_BORROW_TO_VIEW、E0353_REDUNDANT_NULLABLE_ON_GC_WEAK 与单一真值源 next/08 不一致，改为登记名 E0208_MOVE_OUT_OF_SHARED_GC、E0213_DROP_HOOK_ON_GC_TYPE、E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN、E0353_REDUNDANT_GC_WEAK_NULLABLE；codes.ts 常量以 diag-sync 结果为准（铁律 2）。；【G-43 回填范围与台账口径】设计卡 §0.1 第 5 项与 §6.1 计划改的是 next/01 §2.1 和 next/03 §9 的交叉引用，漏了交接单 §2.4 的核心动作，按 §2.4 第 1～5 条逐条改写：① next/03 §8.6 第 1 条“适用的借用”删去“擦除为栈 dyn”，并加来源注（G-43 方案 A，用户 2026-11-28）；② next/08 E0215 判定补“经 gc 路径到达的位置（含字段，如 use_dyn(g.btn)）擦除为栈 dyn / mut dyn”，然后跑 diag-sync；③ next/01 §2.1 视需要同步一句；④ next/08 状态列 E0353 改为 vnext，E0208/E0213/E0215/E0335 判定列标“已实现”；⑤ 台账只追加状态，不写“关闭”（铁律 6）：G-43 追加“→ 已回填并实现，待独立验收”，G-44 追加对应状态，D297 卡片状态轨迹末尾追加“→ 已修，待独立验收”，总览行改为“待验收”。；【五维矩阵口径】§3.1 自定义的五维（单态直写 / 泛型 / 嵌套复合 / 跨文件 / 组合交互）不是交接单 §2.6 与 acceptance_sop §3 的五维。按 SOP 重做规则 × 维度矩阵：① 本作用域直接声明；② 成员导入与重命名（use pkg.{Item as Alias}、type 别名）；③ 模块限定路径（pkg.Type、pkg.Tr、限定变体模式）；④ 同名异源与局部遮蔽，写成成对同构探针；⑤ .jni 蓝图与 .jn 配对，以及泛型实例化。一格一个文件（implementation_sop §5 G2 ②），不适用的格写明理由。原有的组合交互格可保留为附加列。；【Q6 前后矛盾】§0.1 第 3 条 Q6 写“gc(weak) T / gc dyn / gc fn 不自动解引用，未知方法报 E0339”，§3.1 矩阵却写“gc dyn Tr 调 trait self 方法通过、调 own self 报 E0211”。按 core/02 §2.5 矩阵和 next/01 §2.1 第 363 行统一：gc T 与 gc dyn 先查内建闭集，未命中再脱壳一层（gc dyn 走 trait 虚表方法），own self 报 E0211，两层都找不到才报 E0339；gc(weak) T 与 gc fn 只查内建闭集。同时补上三项：同名冲突报 E0345/E0346 时附 (*g).m(...) 提示；下标 g[i] / g[i] = v 同 heap 穿透一层；对应语料格。；【E0215 第 ③ 检查点】设计卡没有给出 core/03 §3.7、next/03 §8.1 调用点变体的设计：同步调用的实参路径穿过 gc，且被调摘要有 Place(p) → d 边时报 E0215。补写这一检查点由哪个模块、在哪个触点读被调方摘要（flowImpls / 摘要来源），以及 foo(*g) 摘要流出视图报 E0215 的格；补正例 len(g.items) 零诊断；写明 async 调用改由见证根处理、不在本单报。第 ① 检查点（d.title.as_str()、gc_obj.items.as_slice()）也要在触点表里点名。；【§2.7 第 3 条清单】失败关闭清单只有 FC-10 的 gen.ts 守卫，缺交接单 §2.7 第 3 条要求的清单：放开门禁后、S2.4-3 / S2.5 之前，check 会接受但运行期需要 KA/KB 守卫的写法（按 G-43 删改后的 next/03 §8.6 第 1 条逐项列：方法接收者、默认只读传参与 foo(*g)、mut 传参与 bar(mut *g)、模式借用绑定、经 gc 路径的可空窄化、闭包借用捕获、for 借用遍历、经 gc 路径的字段写与 *g = rhs 写检查点），写明本单靠 gen.ts 守卫挡住执行，KA/KB 随 S2.5。同时写明三点：守卫覆盖 run.ts dependencyInputs 带进来的依赖模块；复用 generateJs 现有的 unsupported 通道，不另起旁路；评估 tools/ty_audit.ts 对 gc 语料的影响。；【E0215 扩到局部绑定的依据】FC-5、FC-6 把 E0215 和 E0208 扩到模式解构局部绑定（if *g is Node { btn: b } 后 use_dyn(b)、own b）和 for 迭代元素（for item in g.items { use_dyn(item) }），需要逐个子格写明条文依据：G-43 方案 A 的“经 gc 路径到达的任何位置”、core/02 §2.3.1 第 4 条、next/03 §8.4。注意交接单明确规定 §8.4 的 for 遍历本身在静态层不报 E0215。对“借用绑定后再写 own”应报哪个码（E0208 还是现有的 E0211 路径），以 core/02 §2.3.1 为准；找不到明文的，转入“## 待用户裁定项”，不得自行扩大报错范围。；口径答复/补充：答复请验收线确认项 1（G-44）：同意把 weak 拆到 impl<T: Boxable> GcRef<T>，gc dyn / gc fn 调 .weak() 报 E0515。依据 next/01 §1.5 IT-2 第 5 条（匹配后再校验 impl 约束，报 E0515）和 next/08 E0515（内建方法实例化点）。拆分后跑 builtin-sync，同步 next/10 和 builtins.gen.ts。；口径答复/补充：答复请验收线确认项 2（formal_diff 清 4 条）：同意。前提是放开后 E42 全绿、不改向量；D126 台账卡片要补记 ② 中 gc(weak) dyn/fn 两格随本单关闭。；口径答复/补充：答复请验收线确认项 3（gc 改为 shared 的占位语料迁移）：同意。shared 仍在 TypeRef / NewHead 门禁内，可以维持原测试不变式；迁移后同步更新语料头注释里“改用仍 deferred 的 gc”的说明（E0301-N3/N4 注释里也有这段历史说明，只改语料不改注释会过时）。；口径答复/补充：答复请验收线确认项 4（连带修复 new handle own p 报 E0515）：同意纳入。四项门槛都满足：core/02 §2.2.1 第 3 条明文点名 new handle own *raw；修法标“根本”。；口径答复/补充：交接单“需要停下来问”中“impact_scan 门禁一遍出现任何变化”与本单放开门禁的目标冲突，按交接单 §4 第 6 条（逐个预测放开后的诊断变化）裁断为“门禁一遍出现预测之外的变化才停单”。；口径答复/补充：Q2 补正例：val g 和默认只读形参上的 bar(mut *g)、*g = rhs、*g op= rhs 零诊断；补反例：f(mut *g, *g) 报 E0106，gc dyn 上 *d = … 报 E0345（core/02 §2.3.1 第 2、3 条）。；口径答复/补充：Q10 的 [copy x] 不满足 TrivialCopy ∨ SharedValue 时，按 fn[copy k] 的通用规则报 E0225（next/00 脚注“与 new heap fn 完全对齐”），不新造码。；口径答复/补充：Q4 补格：gc U 作类型实参时按自身的 Eq + Hash 满足约束，不经 U 脱壳满足（next/01 §1.2 第 3′ 条）；gc T 作 <K: Ord> 实参报 E0515，有序比较报 E0339（next/01 第 100 行）。；口径答复/补充：E0213 补语料：带 heap dyn / heap fn 字段并定义 drop 钩子的类型（MayContainStrongGc 保守为真），以及只含 TreeOnly 字段的类型。实现以 next/03 §11 第 2 条为准（MayContainStrongGc ∨ TreeOnly）；next/08 判定列漏写 TreeOnly，在日志“需留意事项”里记一笔。；口径答复/补充：Q1 的 @tls static 语料属 vnext，按 --allow-vnext 口径标注；Q1 依据补引 core/02 §2.5 矩阵和 §2.3.1 第 3 条。

## P4：预测外影响

- 发现于：IMPLEMENTING，2026-11-28 17:06:09 +09:00
- 现象：已完成 S2.4-1 全部代码、真值源同步（G-43/G-44/E0353）、verify/gc/ 独立模块、§2.7 ：S2.4-1（T-20261128-s2-4-1-gc-gate-static）全部代码实现、真值源同步、语料矩阵、9/9 撤回变异、批次 fuzz（seed=420293000，缺陷 0/0）与全量回归 regress.ts（42/42，

## P5：流程摩擦

- 发现于：ACCEPTING，2026-11-28 17:18:13 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】主控提示要求解冲突后“运行相关 *-check”，但没给入口：compiler/package.json 只有 typecheck 脚本，根目录也没有 package.json；最后从 spec_change_sop.md 查到要用 node src/jenny.ts <name>-check 在 compiler/ 下运行，才跑成 grammar/diag/attr/builtin 四项检查。

## P6：验收返工

- 发现于：ACCEPTING，2026-11-28 17:42:42 +09:00
- 现象：验收线退回：R1（D315）：按实施 SOP §4.3 在任务日志设计卡和修法性质表补登 ownership_checker.ts 返回值检查里对 deref 的分流改动（core/02 §2.3.1 第 4 条明文，标根本）；补 heap 语料：只读 heap i64 / heap String 形参上 return *p 零诊断，own p: heap U（UniqueMove）上 return *p 报 E0211（可直接用验收探针 H51 / H52）；在 D315 状态轨迹追加“已修，待独立验收”并改总览。；R2（D316）：二选一并写进日志。(a) 声明为连带修复，补语料锁死：Vec<handle(own) N> 与 Vec<handle N> 双向互进都报 E0345，arena(mut) / arena 嵌套位置至少一格；在 D316 追加“已修，待独立验收”。(b) 撤回 compat.ts typeSame 中 handle / borrow / arena 两行，只保留 gc(weak) 区分，D316 留后续单。；R3：补 new arena(a) own p（p: heap T）报 E0515 的语料（可用验收探针 H48），在日志 Q11 / 连带修复处写明 arena 头同样由本单修正（基线放行）。；R4：同步任务日志修法性质表、impact-predict 说明与回测清单，返工后重跑 regress 与 --catalog。

## P7：返工上限

- 发现于：ACCEPTING，2026-11-28 18:03:06 +09:00
- 现象：第 2 轮验收仍要求返工，未满足自动续返工条件：已返工 1 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 2 轮验收仍要求返工：主控实测事实不达标。未自动续返工的原因：验收线回执没有给出可否自动续返工的判断（rework_assessment）。

## P8：流程摩擦

- 发现于：ACCEPTING，2026-11-28 18:30:00 +09:00
- 现象：【流程摩擦·claude-acceptance·独立验收与对齐基准】impact_scan 的预测对照规则有缺口：实施方的 impact-predict 是在合并基准之前写的，主控却在合并最新基准之后才跑 impact_scan。基准里并行单新增的探针 l10_generic_alias_inst.jn 受本单改动影响，实施方事先不可能列进预测；现行规则也没有“合并后对基准新增文件重新预测”的口径，只能整轮退回，再走一次用户决策（Q3）补登。

