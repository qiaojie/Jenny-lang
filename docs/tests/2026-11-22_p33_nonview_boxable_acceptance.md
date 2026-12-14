# P-33 `NonView` / `Boxable` 定义处检查 + `D231` 独立验收报告

- **任务：** `T-20261122-p33-nonview-boxable`（批次 `B-20261122-s2-wave0`）
- **验收线：** claude-acceptance（`opus-high`）
- **验收对象：** `orch/T-20261122-p33-nonview-boxable` 提交 `96d3312e`（相对 merge-base `910a192f`，改动 84 个文件）
- **验收环境：** `git archive` 导出的只读副本；探针与变异都在 `/tmp` 临时拷贝上执行，测完已删除
- **结论：** **已验收**（附 4 条提示，见 §6；不涉及健全性）

---

## 1. 门禁事实（主控在导出副本上确定性实测，原样引用）

| 项目 | 实测 |
| :--- | :--- |
| `node tools/regress.ts --full` | 通过 40 / 40 |
| `node tools/regress.ts --catalog` | 一致 |
| `patch_census`（合计行） | `S 51 / F 22 / T 6 / R 270（-1）/ W 103 / K 36 / G 9` |
| `impact_scan` | 可比文件 4047 个；预测清单之外的变化 **0** 处（预测来源：任务日志 ` ```json impact-predict ` 代码块） |
| 新种子 fuzz | 种子 `20280007`，退出码 0；健全性缺陷 **0（内存）/ 0（类型）**；R5b 不可达语句变多 0 |

验收线补充实测（导出副本拷贝，未改源码）：

| 项目 | 实测 |
| :--- | :--- |
| `node tools/spec_corpus.ts` 基线 | 共 1807 条：`run 1752/1752` 通过；gap 51 条（误报 0）；known 4 条；覆盖 125 / 125 码具备正反例 |
| `node tests/predicates/run_tests.ts` | 21 个测试全部通过 |
| `p14_box_str_uaf.jn` `run --all` | check 报 `E0515`（`struct Box<T> { v: heap T }` 定义处），拒绝执行 |
| `p14_box_str_uaf.jn` `run --all --unchecked` | 2 项都是 `violation [UAF]`（字符串缓冲分配于 `:3:19`，`main` 在 `:9:10` 触发）——运行时仍能稳定抓到 |

## 2. 实施方数字核对（铁律 7）

| 实施方自报 | 核对 |
| :--- | :--- |
| `regress` 40 / 40 | 与主控 `--full` 实测一致 |
| `--catalog` 309 / 309 一致 | 主控实测“一致” |
| `E16` `run 1752/1752` | 验收线 `spec_corpus.ts` 实测一致 |
| `E25` 谓词 21 / 21 | 验收线实测一致 |
| `patch_census` `R=270(-1)`，其余 0 | 与主控实测一致 |
| 6 刀撤回变异全部变红 | 验收线另行设计的 6 刀全部在门禁层变红（§4） |
| `p14` check 拒绝 + `--unchecked` 报 `[UAF]` | 验收线实测一致 |

没有发现把未跑的项写成实测、或参数传反的情况。

## 3. 五维留出探针（实施前未公开，`h01`～`h74`，共 63 个）

探针目录：[`2026-11-22_p33_nonview_boxable_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/)（`run_probes.mjs` 生成并执行，`results.txt` 是本轮实测原表）。每个子场景单独成文件；正例都走 `jrt` 并用 `assert` 断言具体值。

**汇总：63 个探针，应拒的全部拒绝，应过的全部通过（含 11 个 `jrt` 正例 `run:pass`），0 个健全性缺口。** 有 12 个探针除期望码外还多报了探针写法本身引起的码（无标注局部 `val h = …` 的 `E0311`、`own self.x` 部分移出的 `E0214`、为外包 trait 写 impl 的孤儿规则 `E0513`、形参与内建标记同名的 `E0316`），与 P-33 无关。只有 1 个诊断码与规范不一致（`h28`，仍然拒绝，见 §6 提示 1）。

| 维度 | 探针 | 覆盖内容 | 结果 |
| :--- | :--- | :--- | :--- |
| 1 本地 | `h01`～`h39`（39 个） | 定义处：`struct` / `enum` 载荷 / `impl<T>` 方法体 / trait 默认体 `heap Self`；调用点：`str`、只含视图字段的记录、`i64?`、`heap i64`、`[2]str`、显式实参 `need<V>`；`NonView` 不蕴含 `Boxable`（`h08`、`h10`）；无标注 `new heap own x`；类型集 `<T: i64 \| str>` 拒、`<T: i64 \| u8>` 过；`impl Rep for` 视图记录 / `i64?` / 无约束 `W<T>`（`h37`）以及 `impl<T: NonView>` 正例（`h38`）；`D231`：`TrivialCopy` 拒 `str`（`G-32`）、`Send` 拒视图记录、`UniqueMove` 正例、`<T: Send>` 转发给 `<U: NonView>`、`UniqueMove` 拒无约束 `W<T>`（`h39`）；Q5 `heap dyn Boxable`；嵌套泛型别名 `HB2<U>` / `HB2<str>`；`impl<T> Bag<T>` 头部漏写约束；p14 原路径改成 `Box<T: Boxable>` 后在调用点拒绝（`h31`） | 全部符合预期；`h28` 码不同（见提示 1） |
| 2 成员导入 | `h40`～`h44` | `import pa.{Tag}` 加约束别名改名 `type Rp = Tag` 作 `heap T` 约束（`jrt` 正例）；导入的 `Tag: NonView` 不蕴含 `Boxable`；导入的 `Box<T: Boxable>` 以 `str` 实例化；导入的约束别名 `Key = NonView + Eq`；导入的泛型别名 `HB<U>` | 全部符合 |
| 3 模块限定 | `h50`～`h54` | `impl pa.Tag for str`；`pa.Box<str>` / `pa.Box<U>` 作字段；`pa.save(V{..})`；`<T: pa.Key>` 用 `heap T` | 全部符合 |
| 4 同名异源 / 遮蔽 | `h60`～`h68` | 本地无标记 `trait Tag` 与导入的 `pa.Tag: NonView` 同名，以及改名后的对照（`h60` / `h61` 结论一致）；泛型形参取名 `Boxable` / `NonView` 与改名对照（`h62` / `h63`、`h65`）；用户 `struct NonView` 报 `E0317`；两包同名 trait（`pa.Tag: Boxable`、`pb.Tag` 无标记）：`<T: pb.Tag>` 用 `heap T` 拒，`impl pb.Tag for V{s:str}` 过（`jrt`），`impl pa.Tag for V{s:str}` 拒 | 全部符合，不同包的标记超 trait 没有串用 |
| 5 `.jni` / `.jn` 配对 | `h70`～`h74` | `.jni` 与 `.jn` 都写 `trait Rep: NonView`，跨模块用 `Vec<T>`（`jrt`）；`.jni` 写了 `: NonView`、`.jn` 漏写，报 `E0114` 签名不一致；`.jni` 写 `<T: NonView>`、`.jn` 体内用 `heap T`，报 `E0515`；配对的 `Box<T: Boxable>` 被调用方以 `a.Box<str>` 使用；`.jni` 的 `impl<T>` 签名 `-> heap T` | 全部符合 |

> 观察（不是本单问题）：`jenny check case.jn` 只报入口模块的诊断，依赖模块 `.jn` 里的错误（含已有的 `E0214`）不会经入口报出，要直接 check 该模块文件才会出现。这是 CLI 原有行为，`h72` / `h74` 因此把入口指向模块文件本身。

## 4. 撤回变异（验收线独立设计，每次只改一处，跑完即恢复）

脚本：[`mutate.mjs`](../design/archive/v0.2-acceptance-probes/2026-11-22_p33_nonview_boxable_acceptance_probes/mutate.mjs)。每刀都跑全量 `spec_corpus.ts`、`predicates/run_tests.ts` 和全部 63 个留出探针。

| 刀 | 撤回内容 | 规范语料 | 谓词单测 | 留出探针 | 判定 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| M1 | `predicates.ts` `boxableType` 不再拒可空内层 | `run 1751/1752`：`E0515-N39` 失败（多出 `E0305`） | 退出码 1 | `h06`、`h21` 变红 | 锁住 |
| M2 | `decl_rules.ts` `checkTraitImpl` 不再校验用户 trait 的标记超 trait | `E0515-N42` 失败（缺 `E0515`） | 通过 | `h20`、`h21`、`h37`、`h50`、`h68` 变红 | 锁住 |
| M3 | `bounds.ts` Q5 `dyn <自动标记>` 的 `E0343` 拦截 | `E0343-N8` 失败（缺 `E0343`） | 通过 | `h26` 变红 | 锁住 |
| M4 | `bounds.ts` `buildMarkerPredIx` 不再按类型集逐候选并入自动标记 | `run 1750/1752`：`E0349-P5`、`E0515-P30` 误报 `E0515` | 通过 | `h15` 被误拒 | 锁住 |
| M5 | `predicates.ts` `classifyStorage` 无约束形参从 `param_unknown` 回到旧的 `unique` | **`run 1752/1752` 仍全绿** | **退出码 1** | `h39` 变红 | 锁住（只靠 `E25` 谓词单测，见提示 3） |
| M6 | `bounds.ts` `satisfiesTrait` 的 `Self` 收紧（补充 #3） | `E0515-N41` 失败（缺 `E0515`） | 通过 | `h18` 变红 | 锁住 |

6 刀在 `regress` 门禁层（`E16` 语料或 `E25` 谓词）都会变红，报错位置和原因与撤回的逻辑对得上。

## 5. 修法性质独立判定

| 修复项 | 规则唯一定义处 | 验收线判定 |
| :--- | :--- | :--- |
| `NonView` / `Boxable` 判定 | `predicates.ts` 的 `nonViewType` / `boxableType`，复用 `isView` 的结构递归；“哪些约束排除视图”只在 `boundsExcludeView` 判断（看约束闭包里有没有 `NonView`），`paramAnswer` 和 `ownership_checker.viewParams` 都调用它 | **根本**：没有另写一份递归，也没有手写 6 个标记名的清单 |
| `D231` 七个自动标记 | `bounds.ts` 的 `satisfiesTrait`，由生成集合 `AUTO_MARKER_TRAITS` 统一分派给 `evalAutoMarker`，再调用 `predicates.ts` 的谓词；类型集用 `buildMarkerPredIx` 逐候选求交 | **根本**（M4、M5 两刀都会变红） |
| 定义处检查入口 | 引用构造器内层只走 `checkRefCtorInnerBoxable`（`walkTypes` 的 `TypeRef` 和 `check.ts` 的无标注 `NewExpr` 共用）；容器元素位按 `nomName` 查索引，回落到只读的 `BASE_BUILTIN_INDEX.decls.structs` 读蓝图约束 | **根本**：只有一个入口 |
| Q7-B′ 用户 trait 标记超 trait | 降糖阶段白名单（`core_decl/index.ts`）+ `bound_alias.ts` 唯一闭包（`userTraitSupertraits`）+ `E40` 守卫纳入 `supertraits` + `checkTraitImpl` 校验 + `blueprint_signature.ts` 比对 | **根本**（`h71` 实测 `.jni` / `.jn` 不一致时报 `E0114`） |
| Q2-A 去重、字段 / 载荷具体视图 | `bounds.ts` 泛型实参分支：函数体内交给 `checkViewContainer`，非函数体位置直接报 `E0203` | **根本**；小瑕疵：这里手写了 `Vec` / `SlotBuf` / `SlotPut` 三个名字，没有复用 `context.ts` 已有的 `GENERIC_NOMINAL_BUILTINS`（提示 4，不影响判定） |
| `G-32` 规范回改 | core/03 §3.1 第 131 行（含公式改写）与第 157 行；第 159 行原本就区分 `¬IsView`，口径一致；`E0207-N25` / `N28` 判定不变（语料全绿） | **根本** |
| JS 后端 `coerce()` 不再把 `heap T` 拆成 `T` | `gen.ts` 与 `dictCode` 统一 | **根本**，但这是顺带修的已有运行期缺陷，没有在台账单独登记（提示 2） |

新增 `TEMP(...)` 标记 0 个（`patch_census` `T` 列没有增加）；`E37` 模块级状态登记不变。

## 6. 四项强制核查

1. **实测核对：** 见 §2，全部能复现。
2. **修法性质：** 见 §5，实施方自报“根本解决”，验收线判定一致。
3. **台账只追加：** 用只读方式取基准 `910a192f` 的版本逐行比对——`compiler.md` 只有 `D125`、`D128`、`D231` 三行有变化，都是在原状态文本后追加 ` → **已修，待独立验收**`（`D128` 附带说明“顺带关闭字段 / 载荷具体视图漏报”）；`spec_gap_ledger.md` 只有 `G-32` 的状态列追加 ` → **已回填，待独立验收**`；`D127`、`D232` 没动；没有删除行。**通过。**
4. **健全性：** 主控 fuzz `0 / 0`；63 个留出探针里没有“接受了应拒程序”的情况；`p14` 路径在检查器层面已经关闭。**健全性缺陷 0。**

### 提示（不退回，建议合入闭环时登记）

1. **嵌套泛型别名的诊断码与规范不一致：** `type HB<T> = heap T; type HB2<T> = HB<T>; struct S { b: HB2<str> }` 实测报 `E0203`，而 next/00 §1.7.1 第 3 条和 next/08 `E0305` 写的是“经无约束泛型别名代入视图在实例化点报 `E0305`”。单层 `HB<str>` 正确报 `E0305`（`E0305-N15`）。程序照样被拒，只是码不对，建议登记台账，后续单处理。
2. **`gen.ts` `coerce()` 的顺带修复没有单独登记：** 修复本身是对的（`fn boxed<T: Boxable>(own x: T) -> heap T` 原来在 `jrt` 报 `box 不能定型为 i64`，`E0515-P28` 到 `P31` 现在都在 `jrt` 真执行通过），但只写在任务日志里，建议在 `docs/ledger/compiler.md` 补一条“已修”记录，方便追溯。
3. **`E0515-N44` 一个文件里放了 8 个子场景：** 撤回 `param_unknown`（M5）后语料仍然全绿，因为 `b1`～`b7` 还在报 `E0515`，`b8` 的回退被盖住了，只能靠 `E25` 谓词单测发现。建议后续把 `b8` 拆成独立语料（写法可参考本报告 `h39`）。
4. **Q2-A 分支手写了容器名单：** `bounds.ts` 第 1111 行（以及 `ownership_checker.ts` 第 2555 行原有代码）手写 `Vec` / `SlotBuf` / `SlotPut`，`context.ts:517` 已有同内容的 `GENERIC_NOMINAL_BUILTINS`，建议后续统一引用。

## 7. 结论

- **结论：已验收**（修法性质：根本解决；健全性缺陷 0；预测外影响 0；附 4 条非阻断提示）。
