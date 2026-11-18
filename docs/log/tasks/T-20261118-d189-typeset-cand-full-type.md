# T-20261118-d189-typeset-cand-full-type：类型集候选的非算符消费方改按完整类型判（D189）——任务日志

- **执行：** `claude-code`。分支 `fix-1118`（三单共用，第二单），起点 `b3804859`（小单最后一个提交）。
- **交接单：** [`T-20261118-d189-typeset-cand-full-type`](../../handoff/T-20261118-d189-typeset-cand-full-type.md)。
- **提交：** `d0bb90e0`（代码、语料、台账）；日志与汇总在其后的提交。
- **状态：** 自检通过，待独立验收。台账 `D189` 已改为“已修，待独立验收”；新登记 `D193`（后端那一半，见 §3）。
- **修法性质：** 根本（检查器这一半）。候选集已在上一单保存完整类型（`CandSet`），本单让剩下的消费方都用完整类型，退役全部 `TEMP(D189)`。

## 1. 清点（改前）

- `grep "TEMP(D189)" compiler/src`：`decl_check.ts` 5 处（satisfiesTrait 类型形参分支、候选 trait 过滤、候选方法存在、字面量逐候选两处）。
- 后端 `gen.ts` 的同类构造：`TypeQueryExpr` 分支里 `emitTypeSetSwitch` 的 `candType`（`path: [cand]`）。
- 候选集消费方比设计卡 §3.6 的表多两类：
  - **生产端**：类型集别名 `type S = W<i64> | i64` 的展开（`resolveTypeSet`）只收无实参的裸名成员，带实参的成员被静默丢掉，`S` 只剩 `{i64}`，正确的 `g(W<i64>{..})` 被误拒；
  - 类型集方法调用的**签名**取法按头名取 `idx.methods`，再用只认裸名的 `substSelfOrName` 换类型形参，带实例实参的候选换不掉，合法程序被误拒。

## 2. 做了什么

全部在 `compiler/src/verify/decl_check.ts`：

| 消费方 | 改法 |
| :--- | :--- |
| trait 满足（`satisfiesTrait` 类型形参分支） | 逐候选按完整类型调 `satisfiesTrait` |
| 候选的 trait 过滤（`computeCandidateSet`） | 按候选完整类型 `t` 判 |
| 实参准入（`satisfiesCandidateSet`，改为收 `CandSet`） | 新增 `candHas`：规范化后按结构键比较完整类型；实参含不可证占位 `<opaque>` 时按头名放行（与 `typeSame` 同口径）；类型形参实参逐候选落在要求的候选集内。`INT_SET` 改成 `CandSet` |
| 方法 / 关联函数存在（`candidateSupportsMethod`、关联函数存在） | 内建类型按头名查内建表；其余按完整候选类型 `pickProvider`（实例各看各的目标模式） |
| 关联常量存在与类型 | 新增 `candConstDecl`：impl 常量按候选实例匹配目标模式，结构体体内常量属类型头 |
| 方法签名（类型集接收者） | 用 `pickProvider` 选候选的提供者，先代入 impl 实参（`implInstOf`），再用新增的 `substCand` 把候选类型（按完整类型比较）与 `Self` 换成类型形参 |
| 字段类型 | 按候选实参代入泛型字段（`W<i64>.v` 得 `i64`，不再是泛型形参名 `T`） |
| 字面量逐候选（两处） | 逐候选按完整类型调 `literalCompatCo`，点名用头名 |
| 类型集别名成员（生产端） | `idx.typeSets` 改存完整类型（后端 `gen.ts` 的 `typeSets` 本来就存 `TypeExpr`），别名展开不再丢带实参的成员；非 `TypeName` 成员也保留 |

**仍按头名查、属正当用法的 5 处 `candHeadsOpt`：** 内建关联函数签名（`BUILTIN_FUNCS`）、字段存在（字段属结构体类型头，对所有实例相同）、字面量的标量范围命名、字段可见性、移位右操作数的整数判定。它们不重建类型。

**防线 7 风格的 `grep`（`d0bb90e0` 工作区，原样输出）：**

```text
$ grep -rn "TEMP(D189)" compiler/src
(无输出)

$ grep -rn -E "path: \[(c|cand|typeHeadName\([a-z]+\))\], segArgs: \[\[\]\]" compiler/src
compiler/src/verify/decl_check.ts:6653:        satisfiesTrait({ kind: "TypeName", path: [c], segArgs: [[]], span: want.span } as TypeExpr, trait, ctx.typeParams));
compiler/src/backend/js/gen.ts:2720:                const candType: TypeExpr = { kind: "TypeName", path: [cand], segArgs: [[]], span: e.span };

$ grep -rn "candHeadsOpt(" compiler/src
compiler/src/verify/decl_check.ts:3756:          const cands = candHeadsOpt(ctx.typeParamSets.get(host));
compiler/src/verify/decl_check.ts:4338:        const cands = candHeadsOpt(ctx.typeParamSets.get(tname));
compiler/src/verify/decl_check.ts:6600:    const cs = ctx.typeParams.has(sn) ? candHeadsOpt(ctx.typeParamSets.get(sn)) : undefined;
compiler/src/verify/decl_check.ts:6820:              const cands = candHeadsOpt(ctx.typeParamSets.get(h));
compiler/src/verify/decl_check.ts:8010:            const tpCands = rtName !== null && ctx.typeParams.has(rtName) ? candHeadsOpt(ctx.typeParamSets.get(rtName)) : undefined;
```

- 第 2 条剩下的两处：
  - `decl_check.ts:6653` 是字面量擦除到 `dyn` 时用固定的标量名列表（`"bool"`、`"char"`、整数、浮点名）构造标量类型，不是候选集；
  - `gen.ts:2720` 是后端那一半，见 §3。
- `effect_inferencer.ts` 有自己的一份 `typeSets`（名字表，只用于效果推导里候选集的并集），本单没动。

## 3. 后端（不改，登记 `D193`）

任务单要求“后端那处同类构造，查清是否依赖检查器的注解：能改成读注解就改；需要另行设计的，写进日志交接”。

查清的结论：
- `gen.ts` 的 `getTypeParamCandidates` 返回 `string[]`（类型头名，按排序键去重），`typeSetParams: Map<string, readonly string[]>` 和 `emitTypeSetSwitch(name, cands, (cand) => …)` 的十余处调用点、字典里的候选序（`__ts_<Param>`）都以头名为单位。
- 它**不依赖检查器的注解**，是后端自己的候选表示；改成完整类型要动 `gen.ts` 十余处、`JnTypeDict` 候选序与 `evalLayout` / `evalTypeId` 的入参，是另一份设计，我没有硬改。
- 实测后果：
  - `fn sz<T: W<i64> | W<bool>>() -> usize { return sizeof<T>() }` 检查器接受，`jrt` 报 unrunnable“类型集候选无静态布局”——**失败关闭，不是 wrong-code**；
  - 方法分派不受影响：`g<T: W<i64> | W<bool>>` 里 `a.m()`，`g(W<i64>) * 10 + g(W<bool>)` 得 12（`jrt` 按值选 impl）。
- 登记 `D193`（Minor）。

## 4. 门禁

- **先红（起点 `b3804859` 的导出副本 + 新语料）：** 新增语料 15 条（`E0515-N22`～`N25`、`P6`～`P8`；`E0339-N154`～`N157`、`P39`、`P40`；`E0345-N302`、`P81`）。**起点上红 9 条**（这是任务单里 11 条时的数字，后补的 4 条在改完修复后才补，未单独测起点）：
  - `E0339-N154`、`N155`（误接受）、`P39`、`P40`（合法程序误拒）；
  - `E0345-P81`（误拒）；
  - `E0515-N22`、`N23`（误接受）、`P6`、`P7`（误拒）。
  
  起点就绿的：`E0345-N302`（字面量逐候选守卫）、`E0515-N24`（靠头名误打误撞报对）。后补的 `E0339-N156`、`N157`、`E0515-N25`、`P8` 是在 `probe` 里确认过起点行为（`N156`、`N157` 起点报 `E0348` 而不是 `E0339`，`N25` 起点报 `E0515` 但 `P8` 起点误拒）后写的，没有再单独跑一遍起点的语料表。
- **探针：** `v01`、`v03` 接受，`jrt` `pass = 5`、`pass = 6`；`v02`、`v04` 拒绝（`E0515`、`E0339`）。带 `exec: driver` 的正例，我另外直接执行了它们的 `good()`：`P39` 3、`P40` 7、`P6` 5、`P7` 6、`P8` 1、`P81` 2，与断言一致。
- **`regress`：** 39 / 39，`--catalog` 一致。语料 1563 条：run 1507 / 1507、gap 52、known 4。
- **E23 / E24：** 健全性缺陷 0 / 0。
- **`fuzz --n 1000 --seed 20261120`（新种子）：** 变异体 778，健全性缺陷 0（内存）/ 0（类型）。
- **`impact_scan`（相对起点，全仓）：** 可比 3267 个文件，相同 3263，新增拒绝 2、新增接受 2、其他诊断变化 0，全部是任务单点名的探针：`v02`（`E0515`）、`v04`（`E0339`）新增拒绝，`v01`、`v03` 新增接受。`library/`、`benchmarks/`、既有语料没有变化。
- **`patch_census`（相对起点）：** `W` +1（`decl_check.ts` 33 → 34），是新增的 `substCand` 里的类型遍历；`R` **没有减少**（140 → 140）：任务单预期“因删除 TEMP 注释而减少”，实测工具并不统计 `TEMP(D189)` 这类注释（上一单加三处时 `R` 也没有变），所以删除不会让它下降。S、F、T、K、G 不变。

## 5. 撤回变异（提交态 `d0bb90e0` 的导出副本，每刀改 `decl_check.ts` 一处，跑 `spec_corpus`，每刀后恢复；基线无红格）

| 刀 | 改法 | 变红的语料 |
| :--- | :--- | :--- |
| a | trait 满足改回按名重建 `TypeName` | E0515-P7 |
| b | 候选 trait 过滤改回按名重建 | E0515-P6 |
| c | 实参准入改回按头名 | E0515-N22、E0515-N23、E0515-N25 |
| d | 方法存在改回按头名（`idx.methods`） | E0339-N154、E0339-N155 |
| e | 方法签名不换候选类型 | E0339-P39 |
| f | 字段类型不代入候选实参 | E0339-P40 |
| g | 类型集别名丢带实参成员 | E0515-P8 |

任务单要求至少 2 刀（trait 满足改回按名、实参准入改回按头名）：a、c 都变红。

## 6. 与任务单的出入

1. **多做了生产端：** 类型集别名成员存完整类型。任务单只写消费方，但别名展开丢带实参的成员，是同根问题，不改会让别名形态的实例候选永远是错的。
2. **后端不改：** 见 §3。
3. **`R` 列没有减少：** 见 §4。
4. **字段存在性仍按头名：** 字段属于结构体类型头，所有实例相同，按头名判是对的，不属于“按名重建”。

## 7. 新登记

- **`D193`（Minor）：** 后端类型集候选只存头名，实例候选的 `sizeof` / `alignof` / `typeid` 在 `jrt` 上 unrunnable（失败关闭）。
