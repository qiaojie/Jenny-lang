# 开发日志：vNext 成熟化 · 阶段 1——1D 所有权细则、1C 文法缺口落地（2026-10-25）

> 提案：[所有权细则](../plan/archive/ownership_details_proposal.md)（`2e6c065`）、[文法缺口](../plan/archive/grammar_gaps_proposal.md)（`b3d0ef9`）；新卷：[next/09 属性登记表](../design/archive/v0.2-working-specs/specs/next/09_attributes_registry.md)；台账：[`defect_ledger.md`](../design/specs/tests/defect_ledger.md) §A.1、§A.8、§B、§C.2。

## 1. 1D 所有权细则（`2e6c065`）

- core/02 涉及四项：
  - §1 特征表：带 `drop` 钩子的类型归 `UniqueMove`；
  - §4.5：`for` 两处 `own` 必须同时出现或同时省略（`E0211` 绑定变体）；
  - §3.3：`E0214` 与 `E0208` 按宿主是否共享划分；
  - §4.6：右值捕获初始化器适用语句级临时封锁（`E0207`）。
- next/00 涉及两项：§2.1 `val` 只接受不可反驳模式（`E0320`）；§5.1 模式形状规则（`E0319`）。core/04 的 `parent` 解包示例随之改为字段模式。
- next/03 §9 的 `E0208` 条文按宿主划分改写。
- 注册表新登记 `E0319`、`E0320`，并更新 `E0208` / `E0211` / `E0214` 的判定列（80 码）。
- 编译器：`closures` 门禁只拦 `own` 捕获，`copy` 捕获作为 MVP 放行（规范一直如此）。

## 2. 1C 文法缺口（`b3d0ef9`）

| 项 | 规范 | 编译器 |
| :--- | :--- | :--- |
| G1 `async fn` | `FnHeader` 加 `async`（上下文关键字） | `async_syntax` 的 declParser，成员函数同样支持；门禁报 `E0109` |
| G2 接口类型参数模式 | `FnTypeParam = [ParamMode] TypeExpr`；§6.3 | `TypeFn.paramModes`；`mut dyn` 不误当模式 |
| G3 `static` | `StaticDecl`，类型与初始化式必写；§2.4 | `core_decl` 新增 `StaticDecl` 节点；MVP 放行常量形态 |
| G4 属性 | 附录 A `AttributeList` / `Attribute` / `AttrArg`；**新立 next/09**（10 条：6 个 vnext、1 个预留、1 个退役、2 个保留名） | `attributes/registry_sync.ts` + `attr-sync` / `attr-check`；解析期按登记表报 `E0112`，vnext 属性走 `E0109` 门禁 |
| G5 表达式位置类型实参 | 不支持；§2.2；surface/03 签名与 next/04 示例改写 | — |
| G6 `T ! E` 类型实参 | `TypeArg` 可带 `! ErrorSpec`；类型形参写 `<T, E: Error>` | 新 `TypeResult` 节点（printer / terms / resolver / 良构 / desugar 同步） |
| G7 闭包参数省略类型 | `ClosureParam`；§6.1 写明唯一可省略的情形 | `parseParamList({ untyped })`，能否省略留给语义层 |
| G8 后缀 `!` | 不提供；surface/02 §5 测试改为 `?` | — |
| G9 分隔符 | 结构体成员、变体、变体记录载荷统一为逗号或换行分隔、允许尾逗号 | `core_decl` |
| 机械项 | 删 surface/01 第二份 EBNF 与 next/00 §5.1 重抄的 `Pattern`；删 `CallExpr`；`catch` 位置注；`Arg` 注；deferred 关键字说明 | `ebnf_sync` 规则⑤（引用闭合）；`fence_extractor` 识别 `jenny fragment`；`spec_audit` 单列 D3f |

文法真值源产生式从 124 条增至 130 条（新增 7 条、删除 1 条），注册表增至 81 码（新增 `E0112`），AGENTS.md §1 增加“属性单一真值源”。

## 3. 摩擦点

1. **`@safe` 的附着位置按假设写错**：起草时把 `@safe("…")` 当成语句级属性，给 `ValStmt` / `VarStmt` 加了 `AttributeList`。落地核对 next/05 §5.2 后确认它标注在函数声明上，于是撤回语句级附着，并在提案中记录这项修正。教训：登记表的每一格都要能在规范中找到出处，不凭提案草稿推断。
2. **新检查器首跑全绿后都用篡改样本反证**：
   - `attr-check`：未登记名字、非法附着位置、非法状态都能检出，字符串、注释和围栏外的 `@` 均被忽略；
   - `ebnf_sync` 规则⑤：注入未定义的非终结符后能检出。

   规则⑤第一版把字符串字面量里的 `"Self"` / `"String"` 当成非终结符，已修正为先剥掉引号再匹配。
3. **围栏开启行原先只接受单个信息词**：```` ```jenny fragment ```` 会被当作非围栏，导致后续代码块错位。扩展正则后，第二个词为 `fragment` 时记为片段；`jenny_decl` / `jenny_test` 围栏同样可以标记。
4. **D3 从 37 降到 4**：
   - 8 段因新产生式恢复可解析；
   - 24 段标为 `jenny fragment`（顶层语句片段或含 `...` 占位）；
   - next/01 两处把保留字 `val` 用作形参名，改为 `value`；
   - 剩余 4 段都有登记：`catch err` 与保留字冲突（台账 1C-1）、next/01 旧语法反例（有意失败）、next/05 `rcheck` 围栏（A-11 待定）、next/05 空 `@safe` 反例（台账 1C-2）。
5. **结构差分改用“只许解析得更多”的不变式**：pre_1c 与 post_1c 两份冻结快照之间，每段诊断数不增、基线零诊断段五流不变，变化段 15 个，全部是原先解析失败、现在解析得更多的段。测试固化在 `tests/surface`。
6. **落地中补了一条规则**：删除后缀 `!` 后，有状态蓝图测试需要一种中止方式。于是规定 `test` 块体按 `-> void!` 处理、`?` 传播的错误即测试失败。这条需用户确认（台账 1C-3）。

## 4. 验收

8 套件全绿（parser 27、surface 23、diagnostics 13）；`grammar-check` / `diag-check` / `attr-check` 通过；seed_10 20/20；类型检查零新增；审计 D1 8 / D2 0 / D3 4 / D3f 24 / D4 72 / D5 179。

## 5. 待确认

台账 §A.8 三项：1C-1 `catch err`、1C-2 空 `@safe`、1C-3 `test` 块按 `-> void!` 处理。

## 6. 下一步

规范目录重组（V2，拆除 `mvp/` 目录、MVP 只留范围索引）。阶段 1 余项：审计 🟠-2 已于 1D 关闭；`DslRule` 归语法专项。
