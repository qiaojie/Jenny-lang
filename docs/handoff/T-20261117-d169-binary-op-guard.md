# T-20261117-d169-binary-op-guard：二元算术算符对内建名义类型与非数值标量不判（D169）

- **来自 / 交给：** claude-acceptance → claude-code（用户 2026-11-17 指定）
- **分支和起点：** 从 `S2.2` 的最新提交拉新分支 `D169`，起点写进日志。若用户另行指定，按用户的来。
- **依据：**
  - 台账 [`D169`](../tests/2026-11-06_r15_deferred_issues.md)；
  - P-31 [附录 C](../design/archive/v0.2-working-specs/proposals/builtin_traits_operators_and_preparsed_ast_proposal.md) 裁定 #8A：独立先修，不等 P-31（P-31 在分支 `P31-v2-ruling` 上）；
  - next/01 §1.2 第 60 行（算术、位运算、移位算符的分类；`String + String` 是内建拼接）；
  - core/01 §1.3、§1.4；
  - [实施 SOP](../rules/implementation_sop.md)。
- **修复性质：** 临时补丁。P-31 `P31-2` 让 `decl_check` 改为统一查询内建声明后，本补丁退役。请在日志里登记退役计划（`AGENTS.md` 铁律 5）。

## 现象

用具名绑定写下面 4 种运算，检查器零诊断，`jrt` 报 `illtyped`：

| 探针 | 写法 | `jrt` 报错 |
| :-: | :--- | :--- |
| `t11` | `Vec<i64> + Vec<i64>` | “不支持的运算 vec + vec” |
| `t12` | `String - String` | 同类 |
| `t19` | `char + char` | 同类 |
| `t20` | `bool + bool` | 同类 |

探针在 `docs/design/archive/v0.2-acceptance-probes/2026-11-17_p31_builtin_probes/cases/`。根因在 `decl_check.ts` 第 7693 行附近：二元算符的拦截只查 `idx.structs`、`idx.enums` 和类型形参，`checkBinaryCompat` 只拦字面量操作数。

## 要做什么

1. **先写用例跑红**（`plan → log → tests`）：
   - 在 `compiler/tests/spec_corpus/E0339/` 增加反例：上面 4 种写法，以及同类的其他组合。至少覆盖：
     - `Vec` 的 `-` / `*`；
     - `String` 的 `*`；
     - `char` 的 `-` / `*` / `&`；
     - `bool` 的 `-`；
     - `str` / `literal` 的 `+`、`-`。

     `literal + literal` 怎么判，先按现行规范确认；规范没写的，登记后问用户，不要自己定。
   - 增加正例：
     - 整数、浮点的算术与位运算；
     - `bool` 的 `&` / `|` / `^`；
     - `String + String`；
     - 移位；
     - 用户 `@operator` 重载；
     - 带 `T: Int` 等类型集约束的泛型。
2. **最小修复：** 二元算术、位运算、移位算符的左操作数是以下类型时报 `E0339`：
   - 内建名义类型（`Vec`、`SlotBuf`、`SlotPut`、`Ordering`、`FaultCode`、`Range` 等）；
   - `char`，或 `bool`（`&` / `|` / `^` 除外）；
   - 字符串族（`String + String` 除外）。

   以下行为不要改动：
   - 用户 `@operator`；
   - 标量拓宽；
   - 类型集候选检查（`candidateSupportsBinaryOp`）的现行结果。
3. **跟着检查一元算符：** 看一元算符和复合赋值（`+=` 等）有没有同类漏洞。有就一起修，并写进日志。
4. **影响范围：** 跑 `impact_scan`，确认语料、`library/`、`benchmarks/` 中没有被新拒绝的合法程序。

## 完成标准

- 新用例全部通过；
- 再跑 P-31 探针：`t11`、`t12`、`t19`、`t20` 改报 `E0339`，其余探针结果不变；
- `node compiler/tools/regress.ts` 全绿，E38 耗时守卫在阈值内。

## 完成后

1. 写任务日志 `docs/log/tasks/T-20261117-d169-binary-op-guard.md`，在本文末写“完成情况汇总”；台账 `D169` 改为“已修（临时补丁），待独立验收”。提交带 `Agent:`、`Task:` 标记，不推送。
2. 状态只写到“自检通过，待独立验收”。下一步由 `claude-acceptance` 验收。

---

## 完成情况汇总（`claude-code`，2026-11-17）

- **状态：自检通过，待独立验收。** 任务日志 [`T-20261117-d169-binary-op-guard`](../log/tasks/T-20261117-d169-binary-op-guard.md)；分支 `D169`，起点 `6095d95f`，实现提交 `094665e6`，未推送。
- **做了什么：** 二元算术 / 位 / 移位算符与复合赋值 `+= -= *= /= %=` 的左操作数是内建名义类型、`char`、`str` / `literal`、`bool`（`& | ^` 除外）、`String`（`+` 除外）时报 `E0339`；判定只在 `builtinLacksBinaryOp` 一处，两个站点共用。一元算符核查后无漏洞，没改。
- **用例：** `E0339-N71`～`N102`（32 反例）、`P20`～`P25`（6 正例）；改代码前 30 红（`N90`、`N91` 与 6 条正例本来就绿，作守卫）。
- **完成标准：** 新用例全过；P-31 探针 `t11`、`t12`、`t19`、`t20` 改报 `E0339`，其余 18 个不变；导出副本 `regress` 38 / 38、`--catalog` 一致、E38 在阈值内；`impact_scan` 全仓新增拒绝只有这 4 个探针；`fuzz` 新种子差分缺陷 0 / 0；5 刀撤回变异全部变红。
- **修法性质：** 临时措施 1 项（登记台账 `T11`，代码标 `TEMP(D169)`，随 P-31 `P31-2` 退役）；补丁指标增减全 0。
- **待裁定：** 字面量表达式相加（`"a" + "b"`）现行 `E0345`，规范没写，没改（日志 §2）。
- **顺带：** `GRAMMAR_CHECKLIST.md` 的 `BitOrExpr` 证据列因 `P21` 变 ✅，已同步生成物。
