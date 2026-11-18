# T-20261118-user-op-call-impl：用户算符调用统一判定——编码（设计卡 v2 + 附录 C）——任务日志

- **执行：** `claude-code`。分支 `D180-impl`，起点 `5d5f06fe`（`origin/develop`，已含附录 C `599dfa48` 与本单 `457d6d8f`）。
- **交接单：** [`T-20261118-user-op-call-impl`](../../handoff/T-20261118-user-op-call-impl.md)；设计卡 [`user_op_call_unification_design.md`](../../plan/user_op_call_unification_design.md)。
- **进度：** 第 0 步、第 1 段已完成并提交；**第 2 段等验收线对第 0 步定点核对通过后再开工**（交接单要求）；第 3 段在第 2 段之后。

## 1. 第 0 步：补写设计卡（`f57dc8f4`，只改文档）

按附录 C 在正文补写，补写处标“附录 C”出处，附录 A、B、C 原文未改：

- **`C-M1`：**
  - §5 加一行新增拒绝：trait 默认体的 `@operator("==")` 使类型不再自动满足 `Hash`（`q1` 由接受变为 `E0515`，与 `q1b` 同判）；
  - §7.1 加 `q1` / `q1b`；
  - §3.8 加规则 1（next/01 第 83 行）的补句草案，并把第 83 行列进受影响位置表。
- **`C-m1`（取 (a)）：**
  - §3.3 写明 `candOk` 以 `opts.probe` 调 `opCallOf`，约束不满足算“该候选不支持”，由站点报 `E0339`；
  - §3.4 给 `memberCallSig` 加 `report` 参数（只判不报，判定仍是同一个 `implBoundFailures`）；
  - `q2` 的预期（现 `E0345` → 只报 `E0339`）写进 §5、§7.1。
- **`C-m2`：** §3.6 写明三处 `TEMP(D189)` 是给既有缺陷的定位标记，不另登记临时措施编号，由 `D189` 单退役；§8 第 1 段注明 `patch_census` 的 `R` 列可能因此增加。
- **卷首：** 状态改为“v2 + 附录 C 小修，编码中”（`R9` 取 A 已由验收线写入）。
- **探针实测（`5d5f06fe`）：** `q1` 接受（`pass = 1`）；`q1b` `E0515`；`q2` `E0345`（`jrt` `illtyped`）。与附录 C 所述一致。

## 2. 第 1 段：抽取与换表示，行为不变（`f57dc8f4` 之后的提交）

全部改动在 `compiler/src/verify/decl_check.ts`：

| 项 | 做法 | 定义处 |
| :--- | :--- | :--- |
| `pickProvider` | `selectMemberProvider` 与 `selectOpProvider` 合一，算法照搬 `selectMemberProvider`（收集全部命中，取第一个非默认，否则第一个）；8 个调用点改调（含 `explicitEqFor`、`satisfiesTrait` 的 `Eq` 分支、`userOpFor`）；`opCands` 仍按旧口径登记 | 模块级 `pickProvider`、`ProvKey` |
| `memberCallSig` | `sigOf` 成员分支“选中提供者之后”原样搬出；接收者标签由 `recvKeyOf(recv.ty)` 生成（与原 `recvKey` 同一函数，`sigOf` 也改用它）；`argTys` 为闭包，只在有方法级类型形参时求值；`node === null` 不写 `noteCall`；`report === false` 只判不报（第 1 段无调用方） | 闭包内 `recvKeyOf`、`memberCallSig` |
| `boundMemberSig` | 类型形参约束成员的 `Self` 代入；方法侧 bound 路径改用它（返回不包装，包装仍在原处） | 闭包内 `boundMemberSig` |
| `checkArgs` | `CallExpr` 实参循环（含 `nullArgTypeParamHint`）抽出 | 闭包内 `checkArgs` |
| 签名形态谓词 | `validateOperatorMethod` 中白名单、首形参、`validSig` 三项抽成纯函数，返回第一条违例（文案、位置不变）；`validateOperatorMethod` 按它报 `E0112`，`seenOps` 重复判定留在原处 | 闭包内 `operatorShapeError` |
| `CandSet` | 候选集改为 `ReadonlyMap<keyOf, TypeExpr>`；名字视图 `candHeads` / `candHeadsOpt` 与旧集合逐元素相同；25 处取值点包一层 `candHeadsOpt`，语义不变；三处按名重建标 `TEMP(D189)` | 模块级 `CandSet`、`candHeads` |

**与设计卡的出入（不改设计）：**
- 签名形态谓词名为 `operatorShapeError`（单数，返回第一条违例或 `null`）。原因是声明处原本就是“报第一条就返回”，返回数组会让第 1 段多报。设计卡写的是 `operatorShapeErrors`（数组），语义相同。
- 候选集取值点除设计卡 §3.6 表列出的以外，还有 `:6573`、`:6580`、`:6631`、`:6632`、`:6790`（起点行号）五处，是字面量逐候选判定（台账 `D86`）的名字消费方，同样改走 `candHeadsOpt`。
- `checkArgs` 第 1 段的签名带 `CallExpr`（`nullArgTypeParamHint` 需要）。第 2 段供算符站点共用时，再加“无调用节点”的入口，判定仍是同一个循环。

**门禁（提交前在工作区实测）：**
- `tsc -p . --noEmit`：通过。
- `node compiler/tools/regress.ts`：**38 / 38**，总耗时 81.1 秒。
- `node compiler/tools/impact_scan.ts <起点导出副本> <工作区>`：文件 3202 个、可比 3202 个，**相同 3202；新增拒绝 0；新增接受 0；其他诊断变化 0**。
- `python3 docs/tests/patch_census.py`：本次与起点导出副本**逐列相同**。`decl_check.ts` 一行为 S 5、F 3、T 4、R 133、W 33、K 0、G 6；合计 S 51、F 21、T 6、R 260、W 102、K 36、G 9。三处 `TEMP(D189)` 没有计入 `R`；两个选择函数合一也没有使 `F` 减少（`F` 不按这类函数计）。
- 撤回变异：第 1 段行为不变，按设计卡 §8 以 `impact_scan` 零差异代替。

## 3. 待办

- **第 2 段：** 等验收线对第 0 步（`f57dc8f4`）定点核对通过，由用户转达后开工。
- **第 3 段：** 在第 2 段之后。
