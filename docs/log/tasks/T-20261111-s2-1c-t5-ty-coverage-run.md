# T-20261111-s2-1c-t5-ty-coverage-run：定型覆盖与 `run` 装载：`D62`、`D65`、`D66`

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接文档](../../handoff/T-20261111-s2-1c-t5-ty-coverage-run.md)；[落盘计划](../../plan/archive/s2_1c_retro_landing_plan.md) §3 T5 行；[R15 台账](../../tests/2026-11-06_r15_deferred_issues.md) `D62`、`D65`、`D66`
- **分支和起点：** `S2.1c`，`fcea5e3`（已含 T2 第 2 轮验收通过的改动）

## 修复表

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增用例 | 结论 |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| **D62** 无包 / 依赖未装载时外部成员值作实参，覆盖断言抛 `TyCoverageError` | 外部不透明值的定型只在“兼容判定推不出”和“语句位丢弃”两处写，没有期望类型的值位（实参、字段访问宿主、下标宿主）没人写 | `reportUnprovable`（兼容判定）、`commitDiscardedTy`（语句位）；新增的 `check` 值位入口、`checkRules` 入口（调用 / 下标 / 可选链节点）。标识符、字段访问节点可能是被调者或模块路径前缀，只在 `check` 补 | 外部不透明写入收为 `commitExtOpaque` / `extOpaqueTy` 唯一一处，三个调用点都走它；`fillExtOpaque` 是补写规则，`check` 与 `checkRules` 入口各调一次 | **根本**：写入只有一处定义，同类位置一次覆盖；不新增形状特判，不新增旁注表 | `E0348-P4`（6 个函数，覆盖调用 / 字段 / 下标 / 导入名 / 调用结果的成员，各带一个外部类型形参使驱动合成不出实参） | 关闭（待验收） |
| **D62 的连带** 修好后，无包模式下的变异体能跑到 `jrt`，`rt.extern` 桩返回 `undefined`，在它之上取成员被 `jrt` 判 `illtyped`，`fuzz` / `E23` 出现“类型健全性缺陷” | `jrt` 对外部函数只有返回 void 的桩，无法执行外部成员（`surface/02` §7 第 7 条），差分把它记成类型缺陷 | `gen.ts` 的字段访问、可选链、下标、方法接收者四处 | `gen` 记下 `rt.extern` 桩结果的临时名（`externTmps`，`gplace` 传递），在这四处遇到就发 `Unrunnable`（记 unrunnable，不记 illtyped） | **临时措施**（`TEMP(D78 待验收线登记)`，代码里已标）：按临时名在 gen 单个消费方追踪；根本解法是 `rt.extern` 返回外部不透明哨兵、`jrt` 消费时抛 `Unrunnable`，随阶段 4 外部成员实现一并做 | 撤回变异 M4：`fuzz` 类型缺陷 6 | 关闭（待验收），临时措施待登记 |
| **D65** 蓝图测试围栏的单行断言引用同一 decl 围栏的函数，`check case.jni` / `E23` 抛 `TyCoverageError` | `checkDeclRules` 的顶层声明循环没有 `BlueprintAssert` 分支，断言里的表达式从没走过 `check` | 顶层声明里带表达式的种类：`ConstDecl`、`StaticDecl`、`BlueprintTestBlock`、`SpinFnDecl` 已有；`BlueprintAssert` 是唯一漏的 | 补 `BlueprintAssert` 分支：左侧 `check(expr, null)`，右侧期望值按左侧成功类型（`T ! E` 取 `T`）检查，左侧推不出时不级联；`tools/spec_corpus.ts` 的执行门禁并入同茎 `.jni`（与 `jenny run` 的装载一致） | **根本**（检查器侧：值位走唯一入口 `check`）；`spec_corpus.ts` 是工具装载修正 | `E0348-P3`（`g() => err(Msg)` 作语料单元）；`type_identity_tests` 的 D65 测试（`check` 零诊断，`add(1, 2) => true` 报 `E0345` 且只报一条） | 关闭（待验收） |
| **D66** `jenny run` 里模块限定的关联函数 `a.Box.make(3)` 生成不出 | 解析器给模块限定的**函数 / 常量 / 静态**成员写了身份，类型成员没写；`gen` 的关联函数分支只认标识符拥有者 | 关联函数、变体构造，模块限定与成员导入两种写法；`gen.call` 里同一分支 | `resolver` 对“类型成员之后还有段”的链节点同样 `stampFieldKey`；`gen` 新增 `staticOwnerOf`，标识符和带身份的字段节点统一取拥有者，其后分支不变 | **根本**：身份在唯一的解析处写，生成按身份找声明，不按拼写 | `d66_dep_assoc`（依赖包：`a.twice`、`a.Box.make`、`a.Sh.Circle(4)`）、`d66_pkg_assoc`（同包）两个夹具，`type_identity_tests`（E9）断言返回值（103、12） | 关闭（待验收） |

**台账 `D66` 原文的 ① “依赖包模块在 run 里是未定义的名字”：** 在 `fcea5e3` 上实测不成立——`a.twice(21)`、`a.mk(5).get()` 都能跑通（`reachableModules` 早已装载依赖包）。只有 ② 模块限定的关联调用失败，依赖包和同包两种都一样，根因相同，一并修。

## 做了什么

- `verify/decl_check.ts`：`extOpaqueTy`、`commitExtOpaque`、`fillExtOpaque`；`checkRules` 拆为入口加 `checkRulesAt`；`check` 的覆盖补写改走 `fillExtOpaque`；`BlueprintAssert` 分支。
- `resolve/resolver.ts`：类型成员节点写身份。
- `backend/js/gen.ts`：`staticOwnerOf`；`externTmps` / `externResult` / `extValueUse`（临时措施）。
- `tools/spec_corpus.ts`：执行门禁并入配对 `.jni`。
- 用例：语料 `E0348-P3`、`E0348-P4`；`tests/sema/fixtures/d66_dep_assoc`、`d66_pkg_assoc`；`type_identity_tests.ts` 3 个测试；回测清单 E16 基线。
- 与 T3b 的衔接（交接文档补充）：`D66` 的两个探针已做成入库夹具（`d66_dep_assoc`、`d66_pkg_assoc`），T3b 沿用。

## 提交

- `b4df2f3` `feat(compiler)`：上述实现与用例。
- `0453ef2` `feat(compiler)`：只改 gen.ts 里 `TEMP` 注释的台账编号（原写 `D73`，与验收线新登记的 `D73`～`D77` 冲突，改为 `D78`），代码不变。
- 本日志、交接汇总：与 T4 一次 `docs(tasks)` 提交。查询：`git log --grep='^Task: T-20261111-s2-1c-t5-ty-coverage-run'`。

## 验证

**G0 基线（`fcea5e3` 导出副本）：** `regress --full` 36/36（含 `spec_corpus --cross-check`），248.6 秒；E16 662 条 run 598/598；E34 746 单元、接受 244；`fuzz.ts --n 3000 --seed 20261230`：无包模式覆盖断言内部错误 **8 个**（台账记 7，实测 8）。

**G2 先红（`fcea5e3` 导出副本 + 新用例）：**

| 门禁 | 结果 |
| :-- | :-- |
| E16 | 664 条，run 598/600：`E0348-P3`（`g:unrunnable 未定义的名字 Msg`）、`E0348-P4`（覆盖断言内部错误，9 个值位无类型）红 |
| E9（`type_identity_tests`） | 3 个新测试红：D66 依赖包、D66 同包、D65 检查器 |
| E23 | 抛 `TyCoverageError`（`CallExpr@case.jni:9:1`），整个工具崩 |
| E24（`fuzz`） | 新语料种子抛出，工具崩 |

说明：D62 的实现先于语料写出（先用探针复现，再改，再入库），红格是在“基线 + 新用例”的导出副本上补测的，红格覆盖全部发现项。

**G4 提交态（`b4df2f3` 导出副本）：** `regress --full` 36/36（含 `cross-check`：664 条 × 3 方式差异 0），230.5 秒；`--catalog` 309 = 309。

**fuzz：** 种子 `20261230`（台账指定）：无包模式覆盖断言错误 8 → 0，类型 / 内存缺陷 0 / 0；新种子 `20261111`：接受 594（干净 428、未验证 166），缺陷 0 / 0。

**撤回变异（导出副本，每刀单独做）：**

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| M1 | `fillExtOpaque` 空转（撤回 D62） | E16 红 16 条（含 `E0348-P3` / `P4`），E9 红 2，E23 崩 |
| M2 | `BlueprintAssert` 分支关闭（撤回 D65） | E9 红 1（D65），E23 崩 |
| M3 | `resolver` 不给类型成员写身份（撤回 D66） | E9 红 2（D66 两个） |
| M4 | `externResult` 不记临时名（撤回 jrt 桩结果记 unrunnable） | `fuzz` 类型缺陷 6（E24 红），E23 不红 |

**补丁指标**（`patch_census.py`，对 `fcea5e3`）：S 47、F 21、T 6、R 263、W 99、K 34、G 9，**七项全部不变**（`externTmps` 是一个 `Set` 成员，指标没计入 K）。

## 没做 / 交接

- **请验收线登记台账 `D78`（临时措施）：** `gen` 按临时名追踪 `rt.extern` 桩结果，代码里标了 `TEMP(D78 待验收线登记)`，退役条件见上表。
- `D62` 只补 `CallExpr`、`IndexExpr`、`OptChainExpr` 的入口补写和 `check` 值位入口；标识符 / 字段访问作宿主或被调者的位置不补（可能是模块路径前缀，覆盖断言本来就豁免）。实测 `b.CONST`、`b.mk().w`、`b.mk()[0]`、成员导入名 `k` 作实参都接受。
- `D65` 的右侧期望值走 `check`：`add(1, 2) => true` 这类类型不符现在报 `E0345`（此前蓝图断言完全不查）。`=> err(Msg)` 的类型名由 `jrt` 比较运行期标签，检查器没有另查。
- 下一步交 `claude-acceptance` 验收；T3b 以本任务已验收为前置条件。
