# 返工复核报告（第 2 轮）：`T-20261214-p23b-p39-2-iter-fn-into-iterate`（`P-23b v1.2` + `P39-2`）

- **验收线**：`claude-acceptance`（编排模式 `ACCEPTING`，复核返工轮 2，2026-12-14）
- **验收对象**：`9a9e2eac`（merge-base `8cf01e03`，共改 204 个文件）。返工代码提交是 `bbd232c49`。验收 worktree 起点 `bca1b65c` 只比待验提交多了主控登记 fuzz 种子的那一笔
- **前序报告**：[首轮](./2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance.md)、[复核轮 1](./2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md)
- **基线对照**：只读副本 `/tmp/jenny_orch_export_unaWYV`（merge-base，本轮没有写入）。另从 `673c5b5a` 导出了首轮待验树作对照，已删除
- **结论**：**待用户裁定**。F4 已根本修复，撤回变异能击杀。但复核轮 2 的新探针又发现 F5：jrt 遇到“展开上下文里的闭包”时会崩溃或静默算错。F5 与首轮 F1 是同一类根因，都是 jrt 的展开上下文栈没有在函数边界正确划界。按铁律 5（同类问题连续复发要停下），并且本单已经用掉 2 轮返工，交用户决定怎么处置。

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | ✅ 50/50（复用 PREFLIGHT `bbd232c4` 的分项；`E16x --full` 本次实跑：5 遍加 CLI 16 条，差异 0） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | `S=108(+6) F=45(+2) T=7(+2) R=214 W=171(+5) K=37(+4) G=13`，与前两轮相同 |
| `impact_scan` | 可比文件 9992 个，预测外变化 0 处 |
| 新种子 fuzz `372486006` / `--gc-fault` `372486007` | 退出码 0；健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`）；`E42` 通过 |

实施方在返工汇总里报的数字（56/56 探针、`c99_diff --full` failed=0、T20 11/11、`verify` 50/50）与主控事实、本次复测都对得上。

## 2. F4 复核

- **修法**：`ActiveFnState` 新增只读字段 `outputUnitKey`，表示物理输出 TU，与名字解析用的 `modKey` 分开。外提的 env typedef、前向声明，以及 `finalizeFunctionDef` 写出的清理帧和函数定义，统一写进 `outputUnitKey`。普通单态化函数、蓝图测试入口、闭包体都同步补上了这个字段。闭包体的 `modKey` 改为取当前活动函数的 `modKey`，`outputUnitKey` 取当前活动单元。
- **性质**：**根本**。一个概念对应一个字段，没有按语法形状特判。我用 grep 排查了 `backend/c99/` 下所有调用 `getUnitBuf(` 的地方，只剩 `emit_decl.ts` 用单态化实例自己的 `fn.modKey` 写前向声明，这是正确用法，没有遗漏。
- **实测**：`m08` 转绿（双端都是 30）。撤回变异 MI 把 `finalizeFunctionDef` 改回 `getUnitBuf(fnState.modKey)`，被 `T20_11` 击杀（C_COMPILE_FAILED）。复核轮 2 新增两个探针：`m10`（跨模块消费 `into_iterate`、多 yield 外提、`Vec<heap Box>` 加 heap 字段，配合 return / break）双端都是 1070，零活块；`m09` 的 C99 侧也算对了（576，ASan 干净）。

## 3. 留出探针（与前两轮同目录）

本轮新增 `h22`、`h23`、`h24`、`m09`、`m10`，合计 **61 个，通过 58 个**。前两轮的 56 个全部通过。

| 探针 | 内容 | 结果 |
| :--- | :--- | :--- |
| `h22` | iter fn 体内定义并调用一个带 `return` 的闭包（单 yield） | ❌ jrt 生成的 JS 里有非法的 `break L_iter_12`，`jenny run` 进程直接以 Node `SyntaxError` 崩溃；C99 正确（6） |
| `h23` | 多 yield 外提的调用方循环体里定义一个带 `return` 的 f64 闭包 | ❌ **jrt 静默算错**：`jenny run` 报 pass，但返回 4；C99 返回正确值 25 |
| `h24` | m=1 直联的调用方循环体里的同类闭包（对照组） | ✅ 双端都是 10 |
| `m09` | 三模块链 main → `b.tripled`（多 yield，体内闭包调用 b 的私有 fn）→ `a.pair` → a 的私有单 yield iter fn，配合带标签跳转 | ❌ jrt 同 `h22` 崩溃；C99 正确（576） |
| `m10` | 见 §2 | ✅ |

另外，把 `h23` 的返回类型换成 i64（复核过程中的 `c5` 变体），jrt 报 `illtyped（number 不能定型为 i64）`。原因是闭包返回了外提控制码 `2`。只有 f64 这类能容纳 JS number 的类型才会被静默接受。

## 4. 新发现的问题

### F5 jrt：闭包函数边界没有隔离 iter 展开上下文与外提上下文

- **根因**：`compiler/src/backend/js/gen.ts` 的 `closure()`（约 2771 行）进入闭包体时，只保存并清空了 `scopes`、`loops`、`fn`，没有隔离 `iterExpandStack` 和 `hoistedYBodyStack`。于是闭包体内的 `return`：
  - 位于 iter fn 体内时，`emitReturn`（约 2880 行）把它当成 iter fn 的“提前结束序列”，发射 `break <exitLabel>`，这个标签在闭包函数里不存在，生成的 JS 非法；
  - 位于多 yield 外提的 `$ybody` 内时，`emitReturnCode`（约 2904 行）把返回值存进外层的 `$yret`，再执行 `rt.unwindTo(外提入口深度)` 并 `return 2`，于是闭包把控制码 2 当作返回值，还会按外层深度拆栈。

  `RaiseStmt`（约 3270 行）与 break / continue（约 3309 行）里同样读取 `hoistedYBodyStack` 栈顶，闭包里的 `raise` / `?` 也会受影响（推定，同一机制）。
- **首轮是否已存在**：在 `673c5b5a` 的导出树上复测，`h22` 报同样的 SyntaxError，`h23` 同样返回 4。所以这是首轮就有的问题，不是返工引入。基线不支持 iter fn，F5 属于本单引入、在本单范围内。
- **性质**：
  - 不是“检查器放过违例程序”那类健全性缺陷：程序本身合法，C99 结果也对，不计入 `soundness_defects`。
  - 但参考执行器出现了**静默错误结果**（`h23`）和**进程崩溃**（`h22`）。jrt 是 E23 / E24 / fuzz 差分的判定器，也是 `jenny run` / `jenny test` 的默认后端，严重程度高于前几轮的失败关闭问题。
- **与前几轮的关系（铁律 5）**：首轮 F1 是同一个文件、同一组展开上下文栈（`iterExpandStack`），在“调用方循环体发射”这个边界没有正确划界；F5 是同一组栈（外加 `hoistedYBodyStack`），在“闭包函数”这个边界没有划界。复核轮 1 的 F4 也是 C99 侧同类的上下文记账问题。三轮都暴露出同一种模式：展开代码里有好几套各自临时切换的上下文变量，每遇到一种新的嵌套边界就要补一处。我判定 F5 与 F1 **同根因**。

## 5. 处置建议（交用户裁定）

- **A（推荐）退回实施线做第 3 轮返工，也是总上限内的最后一轮**。要求不再只修单点，改为“边界收拢”：
  1. 在 jrt `gen.ts` 里把 `iterExpandStack`、`hoistedYBodyStack` 并入函数级上下文，与 scopes、loops、fn 一起在所有函数边界（闭包体、外提 `$ybody`、直联切回调用方）统一保存与清空；
  2. 补一张边界矩阵测试：{闭包、嵌套 iter、外提体、直联体} × {`return`、`raise` / `?`、`break`、`continue`} × {jrt、C99}，双端对拍，并配撤回变异；
  3. 修完后 61 个留出探针全绿，`c99_diff --full` 0 失败。
- **B 先出结构方案（STEP0_IMPL）**：要求实施方写一份展开上下文帧的统一设计，覆盖 jrt 和 C99 两侧，评审通过后再编码。最稳妥，但周期更长。
- **C 登记台账，本单直接收尾**：不推荐。这会让参考执行器带着静默算错的缺陷合入，而且会影响 `S2a` / `S2b` 标准库批次（容器 `iter fn` 里用闭包很常见）。

## 6. 台账与提案

本轮结论是待用户裁定，不追加“已验收”。D476 仍是“已修，待独立验收”。如果用户选 C，需要为 F5 领号登记新台账（本轮没有领号）。

## 需留意事项（告知）

1. F4 已根本修复，撤回变异能击杀。
2. F5 是首轮遗留的问题，不是返工引入。它会让 jrt 静默算错（`h23`：jrt 得 4，C99 得 25）或进程崩溃（`h22`、`m09`），而 C99 结果都正确。
3. 三轮返工暴露的问题都出在“展开上下文在嵌套边界上的记账”：F1 jrt 嵌套 iter、F4 C99 跨模块 TU、F5 jrt 闭包。这是结构性的风险点。
4. 首轮报告“需留意事项”第 2～6 条仍然有效。

## 流程摩擦

无。
