# S3-Spin-4 第 2 轮返工设计卡：独立评审意见（第 1 轮）

> 评审方：`claude-acceptance`（Opus High，严格只读）
> 评审对象：`docs/plan/2026-12-16_s3_spin_4_rework2_structural_design.md`，基准 `3fa52ef84`
> 结论全部来自静态读源码和规范，**没有运行编译器、探针或回归**，也没有改动任何文件。下文的“会误报 / 漏报”是按代码路径推出的，实施前要先写成跑红探针。
> 未写目录的文件：`spin_weaver.ts`、`type_subst.ts`、`bound_alias.ts`、`check.ts` 在 `compiler/src/sema/`，`move.ts`、`call.ts` 在 `verify/ownership/`，其余多在 `verify/decl_check/`。

## 总体结论：`REWORK`

根因判断正确，“单一身份键 + 删除名字兜底”的方向也正确，不需要推翻重写。但身份键本身有漏洞，块 B、C、E 各有前提与源码不符，照卡实施会留下误拒和漏报。请修订设计卡后复审。

## 必须修改项（阻塞）

### 块 A：身份键

**R1. 常量形参没有按位置归一，α-等价不成立。**
- 卡第 52 行只归一 `k === "p"`。`serPat` 还有两处直接写形参名：`impl_pat.ts:210`（`c.bind`）和 `:212`（`arr.bindLen`）。
- 后果：`.jni` 写 `impl<const N: usize> W<[N]u8>`，`.jn` 写 `impl<const M: usize> W<[M]u8>`，两侧不同键，契约丢失，可见性误判。
- 修法：这两处也经 `posMap` 输出；复合常量表达式里的形参名同样归一，做不到就失败关闭。

**R2. 键里不该有约束后缀，卡给的理由与规范相反。**
- 卡第 53 行称要区分 `impl<T: A> S<T>` 与 `impl<T: B> S<T>`。但 R03 §1.5 IT-4 写明“约束不参与判定”，这两个 `impl` 有同名成员就报 `E0317`。R05 第 31 行的配对口径也只有 trait 维度、泛型实参和形参位置。
- 后缀没有区分价值，只会让约束写法不同的 `.jni`/`.jn` 配不上对。
- 修法：删掉 `canonImplBoundsSuffix`。

**R3. 键依赖当前名字表和调用方索引，卡第 58 行“绝不串模”不准确。**
- `nomName` 返回的是唯一名，随 `installNameTable` 的文件集变化（`type_names.ts:39-54,111`）。`instantiatedTemplateKeys` 却跨多个编织遍合并（`check.ts:234,271,440`），再到 `:671-700` 比对，同名异源类型可能误报 `W0309`。
- 别名取自调用方的 `idx.typeAliases`，其中没有依赖 `.jn` 的私有别名。依赖里写 `type SI = S<i64>; impl SI`，会与 `.jni` 的 `impl S<i64>` 不同键。
- 卡第 162 行称与 `blueprint_signature.ts:267` `implKeyOf` “同口径”，**不属实**：后者直接用 `declKey`，归一数组长度形参（`:213-216`），不含约束后缀。
- 修法：按 `implKeyOf` 的口径序列化并加上常量求值；别名和常量按**定义模块**解析。最好两处共用一个实现，否则就是又一份平行实现。

**R4. FC-R2 / FC-R8 有静默漏洞。**
- 两条都以 `fn.body !== null` 为前提，而跨模块调用的 `callee.fn` 来自 `.jni`，`body` 为 `null`。一旦配对失败，`spin_weaver.ts:2347` 静默丢弃站点，`findUnwovenSpinSites`（`:2415-2470`）也不报。
- 修法：改为“`isSpin` 且（未命中模板，或命中的模板无函数体）”即报 `E0355`；确实没有实现体的纯蓝图检查，单独写明放行条件。

### 块 B：`E0521`

**R5. 静态关联成员拿不到 `recvTy`，比现状退步。**
- 卡第 84 行举的 `Box<bool>` 作类型段不是合法文法（R03 IT-5，报 `E0105`），实际只有 `Box.ps()` 或 `SI.ps()`。
- 裸头 `Box` 没有实参，`matchPat` 在 `impl_pat.ts:244` 因个数不等全部落空。现在按头名还能抓到，改后漏报。
- 路径 1 也兜不住：
  - `soloProv` 不写 `implId`（`call_sig.ts:913-918`）。
  - 非泛型路径没有 `inst.call`（`:932`）。
  - `checkSpinTemplateBodyMin` 不会清除已有注解，但会跳过含 `T` 的语句，也不看 `body.tail`（`decl_rules.ts:669-692`）。
  - `implIdOf` 含形参名，改名后对不上。
- 修法：
  - 路径 1 改按 `inst.callee.fn` 的 `FnDecl` **对象身份**查条目。
  - 裸头按名义头取全部候选，别名先展开。
  - 候选可见性有公有也有私有时，定义处判不了，须写明是实例化后补查还是放行。R19 §5.3 要求在定义处报错，所以这条应列入“待用户裁定项”。

### 块 C：泛型 `impl`

**R6. `matchPat` 绑定的数组长度，下游不认。**
- `xa_lenOf`（`impl_pat.ts:300-302`）返回 `TypeName["3"]`，而 `bindTps` 的常量形参只认 `TypeConstArg`（`spin_weaver.ts:2030-2036`）。`impl<const N: usize> W<[N]u8>` 仍会误拒。
- 修法：改用中立层的 `matchImplTargetPattern`（`type_subst.ts:619`），它产出 `TypeConstArg`，并检查非线性绑定。

**R7. `substTypeParamsStatic` 对常量形参只代换一部分。**

| 形态 | 默认是否代换 |
| :--- | :--- |
| `A<N>`（内层形参保持 `TypeName`）、`[N]T` | 是 |
| `TypeConstArg`，如 `A<{N + 1}>` | **否**，原样返回（`type_subst.ts:333-334`） |
| 复合长度 `[N + 1]T` | **否**（`:342-374`） |

- 卡第 106 行没有传选项。FC-R5 也查不出残留，因为 `hasUnresolvedTypeParamInType` 对 `TypeConstArg` 恒返回 `false`（`spin_weaver.ts:305-306`）。
- 修法：传 `{ substConstArgs: true }`，FC-R5 增加对残留常量形参的检查。

**R8. 漏了具体特化 `impl` 的静态关联模板。**
- `impl Box<bool> { @spin fn mk() }` 经 `Box.mk()` 调用时，`implArgs = [bool]`（`call_sig.ts:851-855`），而 `ownerImpl.typeParams.length` 为 0。`spin_weaver.ts:2350-2354` 因个数不等判为未具体化，误报 `E0355`。
- 修法：`typeParams.length === 0` 时把 `implTypeArgs` 归一为 `[]`。单个 `impl` 和两个不相交 `impl` 各补一个探针。

### 块 D：多级投影

**R9. 又写了一份逐跳约束解析。**
- `bound_alias.ts:688` 的 `resolveAssocProjBounds` 已是逐跳约束解析的唯一入口，按 SOP §4.1 第 7 条应复用。
- 单跳取类型应改用 `resolveAssocChainResult(idx, cur, [seg], traitKey)`（`decl_index.ts:793`）。卡里的 `resolveAssocBindingResult` 不归约结果，遇到 `type It = X.Item` 这类绑定，下一跳会断。

### 块 E：`W0203` 豁免

**R10. 调用点清单有误，而且局部名豁免不是纯冗余。**
- 实际有 **6** 处，不是 4 处。漏了 `move.ts:137`（壳臂尾、`catch`、`??`）和 `move.ts:222`；后者才是 `return own x`，卡里写的 `move.ts:342` 是 `yield own`。
- `ValStmt` 的字段是 `value`，不是 `init`（`spin_weaver.ts:1857`）。
- `f(own x)` 中 `CallArg.span` 从 `own` 起，`value.span` 从 `x` 起，目前只靠局部名豁免覆盖。MB5 存活是因为**缺用例**，不是死分支。卡里把 `CallArg` 加入豁免的做法正确，但要先有用例再删。
- 修法：更正清单。删除前先补零 `W0203` 用例：`g(own x)`、`g(v: own x)`、`E.V(own x)`、`val own y = x`、`return own x`、`yield own x`、壳臂尾 `own x`、`S { f: own x }`。
- 已核实无缺口：`h24` 的两处都是 `OwnExpr` 节点；`for own`（`flow.ts:724`）和闭包 `own` 捕获（`flow.ts:1256-1270`）不走 `redundantOwn`。

### SOP §4.2 格式

**R11. 四项要素不齐。**
- 缺必写的 `## 待用户裁定项` 节。
- FC-R3“交由既有重叠检查”和 FC-R6“或报歧义”没有写明诊断码或断言。
- §3.2 只检索了 8 个标识符，没覆盖 `isSpin` 和全部 `spunOrigin` 消费点，也没列 `call_sig.ts`、`operators.ts`、`type_subst.ts`、`bound_alias.ts`、`decl_index.ts`。

## 建议加固项（非阻塞）

1. **依赖模块的诊断会被吞**：`check.ts:341-344` 只在 `didWeave` 时合并编织诊断，FC-R2/R4/R5 在依赖里可能不显示，建议无条件合并。`discoverSpinSitesInRoot` 目前只返回站点，还要新增诊断出口。
2. **`Self.It.Item`**：`Self` 从空约束集起步，第 2 跳仍无约束，遇同名关联类型会误拒。建议让解析结果带回命中的 `traitKey`，并补 `Self` 和 3 级投影探针。超 trait 只能是标记 trait，这里没有盲区。
3. **`effVis` 的宿主**：卡第 74 行对 trait `impl` 成员也传 `null`，会与自由函数混同，建议区分三种宿主。
4. **`spin_weaver.ts:558-559`**：`freeByDeclKey` 另登记的唯一名副键建议一并删除。
5. **`W0309` 文案**：应显示完整目标类型，否则分不清 `Box<i64>.m` 与 `Box<bool>.m`。
6. **同根因的既有问题**：`decl_index.ts:449-457` 的 `constMethodBodies` 仍按“头名.方法名”建键，不相交 `impl` 的同名 `const fn` 可能串体。未实测，建议登记台账，不扩本单。

## 对是否继续任务（第 2 轮返工）的独立判断

**应继续，不放弃，也不另开小修补轮。** S5/S6 是会静默执行错误函数体的健全性缺陷，根因已经找准，上述问题都能在现有框架内修正。

建议顺序：
1. 按 R1～R11 修订设计卡，交验收线复审。
2. 由你拍板，包括 R5 的可见性边界。**拍板前不编码。**
3. 把 R1、R3～R8、R10 的新形态写成探针，先在 `3fa52ef84` 上记录现状。R10 的用例在现状下应为绿，用来防止删除后退步。
4. 再实施。准出口径由“67/67”改为“原 67 格加新增探针全过”。

---

# S3-Spin-4 v2 结构设计卡第 2 轮复审

> 评审方：`claude-acceptance`（Opus High，严格只读）
> 核验范围：基于 `HEAD = 3fa52ef84` 静态审读，没有运行编译器、探针、回归或守卫，也没有改动文件。

## 总体结论：`REWORK`（定点修订，不推翻方案）

R1～R11 关闭 10 项（R1～R4、R6～R11），R5 未关闭；6 条加固项均已合理吸收。新增 2 个阻塞项（N1、N2）与 10 条实施期注意项，修订后只需定点复核 N1、N2，不必全卷重审：

- **N1（FC-R3 跨副本误报 `E0317`）**：`collectTemplates` 会收到同一源码的多个 AST 副本（配对依赖合并文件 + 原始 `.jn`、包模式 `entryImpl !== core`），FC-R3 须收窄为仅在**同一 `ModuleFile` 对象内**出现两个不同 `ImplDecl` 且均含函数体时报错 `E0317`，跨文件副本仍绑到同一模板；补配对依赖、包模式入口各 1 正例探针。
- **N2（阶段 2 漏掉嵌套私有 `@spin fn`）**：`SpunFnOrigin.templateVis` 改为必填 `"pub" | "pkg" | "private"`；阶段 2 遇到 `callee.fn.spunOrigin` 且 `defModKey` 相同者，用被调方的 `templateVis` 比较并报 `E0521`；补同模块、跨模块各 1 反例探针。
- **10 条实施期注意项**：见 v3 设计卡 §2.6 逐条落实（含关联常量分支、`type_subst.ts` 禁导入 `const_eval.ts`、别名表 `keyFn`、返回契约、`assocIdx` 投影归一、`impl A<K>` 裸名常量实参、双向合一隔离同名 `T`、避免与 `E0344` 叠报 `E0355`、`traitKey` 取首跳且以 FC-R6 为准、`E0521` 去重与 `effVis` 共源、依赖内部实例现行口径）。

---

# S3-Spin-4 结构设计卡 v3 定点复核（第 3 轮）

> 评审方：`claude-acceptance`（Opus High，严格只读）
> 核验范围：静态审读 v3 设计卡与 `3fa52ef84` 源码。

## 结论：`PASS_WITH_NOTES`，准予立即按 v3 启动 `B-20261215-s3-spin-4` 第 2 轮返工

- **N1**：已关闭（FC-R3 仅在同一 `ModuleFile` 内不同 `ImplDecl` 均有函数体时触发，跨文件副本仍绑到同一模板；已要求配对依赖、包模式入口正例探针）。
- **N2**：已关闭（`templateVis` 改为必填三态 `"pub" | "pkg" | "private"`，情形 2b 覆盖嵌套私有 `@spin fn`；已要求同头公私并存的同模块/跨模块反例探针）。
- **6 条随单订正（已全部回写入设计卡 v3，无需再复审）**：
  1. FC-R3 诊断码订正为 `E0317_DUPLICATE_NAME`（`registry.gen.ts:79`）且避免与 `decl_rules.ts:1032-1046` 重复叠报；
  2. 删去 §0 中残留的阶段 2 关联常量复查半句，与 §2.2 统一；
  3. 明确块 B/C 先按定义模块别名表经 `expandAliasWithMap`/`resolveImplTargetType` 展开再进 `matchImplTargetPattern`；
  4. 明确块 B/C 调用 `matchImplTargetPattern` 前先将裸名常量实参 `K` 经 `evalConstKey` 归一为 `TypeConstArg`；
  5. §5 补列 N1（现状绿防退步）与 N2（现状红）探针清单；
  6. 触点矩阵补列 `R19 §5.3` 与 `R15` `E0521` 同批修订并跑 `diag-sync`。
- **附注采纳**：阶段 2 扫描扩至所有带 `inst.callee.fn` 的节点（覆盖私有 `@operator` 方法）；裁定 1（用户已定 R5 = A）经 Q4 决策单 `--note` 正式落入交接单与决策单记录。


