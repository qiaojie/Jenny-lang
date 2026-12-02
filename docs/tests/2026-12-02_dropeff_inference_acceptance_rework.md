# `T-20261112-dropeff-inference` 独立复验报告（第 2 轮 G5）

- **任务 ID**：`T-20261112-dropeff-inference`（台账 `D133`：析构钩子效果 `DropEff` 计入效果推导）
- **分支 / 工作树**：`DropEff`（`/home/ubuntu/workspace/.worktrees/jenny/DropEff`）
- **对照基准 → 首轮退回 → 本轮验收提交**：`cfec213f` → `e669870e` → `f4e2daa8`
- **验收方**：`agy-acceptance`（`Gemini 4 Carbon (High)`）
- **日期**：2026-12-02
- **验收结论**：**已验收（根本）**

---

## 1. 确定性门禁与全量回归实测（导出副本 `/tmp` 隔离执行）

全部门禁、探针与撤回变异均在 `git archive` 导出的临时只读副本（基准 `cfec213f`、待验 `f4e2daa8`）上独立执行，复验完成后已清理全部 `/tmp` 临时目录。

| 门禁项 | 命令 | 实测结果 | 判定 |
| :--- | :--- | :--- | :-: |
| 预检门禁 | `node tools/preflight.ts --task T-20261112-dropeff-inference --base cfec213f` | `[PASS] 1`～`8` 全绿（`[SKIP] 9` 未触及 `formal/`），总耗时 52.2s | ✅ |
| 补丁指标普查 | `python3 docs/tests/patch_census.py <cur> <base>` | `S=67(+1) F=27(+0) T=9(+0) R=277(+0) W=125(+0) K=39(+0) G=10(+0)`；返工零新增补丁指标 | ✅ |
| 回测清单对账 | `node tools/regress.ts --catalog` | 出处 309 个 ID ↔ 清单 309 个 ID，一致 | ✅ |
| 全量回归 + CLI 双模 | `node tools/regress.ts --full --with-cli` | **44 / 44 项通过**（`E16` 2875 条：`run 2853/2853`、`gap 18`、`known 4`；`E16x` 2875 条 × 6 遍含 `--with-cli` 逐条起进程 **差异 0**，耗时 269.5s；总耗时 452.7s） | ✅ |
| 影响面扫描（默认） | `node tools/impact_scan.ts <base> <cur>` | 可比 6878 个文件：**相同 6878，新增拒绝 0，新增接受 0，其他变化 0**；仅当前有 272 个（本单 80 条新语料目录与基线探针） | ✅ |
| 影响面扫描（`--allow-vnext`） | `node tools/impact_scan.ts --allow-vnext <base> <cur>` | 可比 6878 个文件：**相同 6878，新增拒绝 0，新增接受 0，其他变化 0** | ✅ |
| 静默跳过对账 | `node tools/skip_gate.ts --census`（基准 vs 当前） | 单元 `2879 → 2959`（接受 `769 → 838`）；**被接受单元四类计数零新增**（`reported 6 / gated 0 / external 79 / capability 0`，`E34` 通过）；全部单元 `capability 125 → 126` 出现在被拒负例 `E0204-N56` 的既有 `typeSame/unbound` 路径 | ✅ |
| 新种子差分模糊 | `node tools/fuzz.ts --n 3000 --seed 20280033 --show 0` | 语料种子 2488，变异体 2034（跳过 966），参考执行 108625 步；`R5b = 0`；接受 331（干净 249，未验证 82），**健全性缺陷 0（内存）/ 0（类型），审计缺陷 0** | ✅ |

---

## 2. 首轮退回 `B1`～`B5` 逐项复核与修法性质独立判定

| 编号 | 实施修法与规则唯一定义处 | 修法性质独立判定 | 结论 |
| :-: | :--- | :---: | :-: |
| **主干** | `ownership_checker.ts` 沿控制流边与 `mayLive` 三点格唯一产出 `DropFact`（σ），`effect_inferencer.ts` `dropEffOf` 按 `declKey` 唯一分解类型钩子与 `dropCalls` 并汇入既有调用图不动点 | **根本**（无平行状态表，无 `TEMP` 标记） | ✅ |
| **`B1`** | `ownership_checker.ts:1188-1219`：`noteTemp` 将非 `drop`/非带 `keep` 的 `own <位置>` 与普通右值统一登记为语句级临时值，`claimTemp` 沿 `own` 链统一认领，未认领项由 `settleTemps` / 提前出口边统一计析构点 | **根本**（闭合“移出即须有去向”单点不变量，未按语法节点打特判，`F/W=+0`） | ✅ |
| **`B2`** | ① `decl_check/operators.ts:401-404` 在唯一入口 `opCallOf` 写 `Inst.opCall`（与后端消费的 `inst.call` 解耦），`sema/check.ts:295` 同步采集，`recordOpOrMethodOnRecv` 统一调 `recordGenericCall`；② 值位 `mod.fn` 与 `mod.Type.f` 对齐 `needsInst` 登记；③ `modTypeAssocIn` 按 `declKey` 并沿 `pub import` 重导出边解析，兜底分支补传 `x.inst?.call` | **根本**（维 2 与维 3 收敛至同一条 `recordGenericCall` + `instTyMapping` 管道） | ✅ |
| **`B3`** | `effect_inferencer.ts:1579`、`828-832`、`1920-1975`、`2137-2166`：`Trait` 默认方法体的 `Self` / `Self.Assoc` 记入参数化 `dropCalls`（不再污染上游 Trait 包），调用点与 `boundCalls` 经 `inst.recvTy` / `linkTraitDefault` 代入，未覆写默认方法的 `impl` 在 `impl` 声明处代入 `Self = forType` 核对 `E0506` | **根本**（与 `boundCalls` 参数化摘要同构，跨包权责边界严密） | ✅ |
| **`B4`** | `effect_inferencer.ts:1628-1634`、`1747-1773`、`2080-2098`：`DropCx.via` 记录从被析构外层类型展开到钩子沿途经过的声明包，Gate 1b 经 `dropEdgeGrant` 对持有方的每条直接依赖边（含 `std` 回退）逐一核对配额 | **根本**（精确兑现 `core/04` §5.4“持有方到提供该类型的直接依赖边，私有成员钩子也算”） | ✅ |
| **`B5`** | 删去因 `D96` 改写而恒不可达的两处 `optional && TypeResult` 死分支（由 `unwrap` 统一承接并补 `E0204-N61`/`P30` 见证），补齐 `E0204-N44`～`N63`、`P26`～`P34`、`E0506-N2`/`P2` 及单测 `D133-8`～`10`，并修正首轮告知项（日志行号与 `fuzz_seeds.json` 领号） | **根本**（死代码清零，证人齐全） | ✅ |

---

## 3. 第 2 轮五维留出探针实测（28 / 28 全部通过）

在 `/tmp` 独立复跑首轮全部 16 个失败探针，并新增 **12 个二阶组合对抗探针**（覆盖分支臂尾 `own` 认领 vs 丢弃、非入口模块 `!=` 与复合赋值 `+=` 正反例、门面重导出泛型函数值、`Trait` 默认体析构关联投影 `Self.Item` 的 `E0506`、`<T: Sink>` 泛型约束转发默认体 `Self` 析构正反例、`Vec<lib.Res>` 私有字段与跨三包泛型 `util.hold(mid.mk_outer())` 的 Gate 1b 核对）：

| 类别 | 探针编号与场景 | 期望 | 实测诊断 | 结果 |
| :---: | :--- | :---: | :--- | :-: |
| **首轮复核（`B1`）** | `R1_H10a` `if (own p) is Pair.Two(a, _)` / `R1_H10d` `own r` / `R1_H10e` `(own r).fd` / `R1_M1` `val _: Res = own r` / `R1_M3` `val (x, _) = own t` / `R1_M5` `val Box1 { v: _ } = own b` / `R1_M6` `match own p` | 全部 `E0204` | 全部 `[E0204]`（文案指明“语句级临时值，钩子 Res.drop”） | ✅ |
| **首轮复核（`B2`）** | `R1_H07b`～`H07f`（`==` / `+` / `-` / `[]` / `[]=` 泛型算符 `T = Res`）、`R1_H08b` 值位 `lib.hold`、`R1_H09c` 非入口子模块纯调用 `lib.Holder.eat(123)` | 6 负 `E0204` / 1 正 `[]` | 6 负全报 `[E0204]`，`R1_H09c` 零诊断 `[]` | ✅ |
| **首轮复核（`B3` / `B4`）** | `R1_H16b` 纯包 `tr` 默认体 `consume(own self)` + 下游 `impl Sink for WrapRes {}`；`R1_H11` `mid.OuterWrap { inner: lib.Res }` Gate 1b | `E0506` / `E0204` | `R1_H16b` 精准在 `impl` 报 `[E0506]`（`tr` 零误报）；`R1_H11` 报 `[E0204]`（指明“经包 mid 提供的类型”） | ✅ |
| **二阶新探针（维 1，`B1`）** | `R2_H17a` `val x: Res = if flag { own r } else { own r }; return own x`（臂尾 `own` 经分支别名被 `val x` 认领） vs `R2_H17b` 丢弃态 `if flag { own r } else { own r }` | `[]` / `E0204` | `[]` / `[E0204]` | ✅ |
| **二阶新探针（维 3，`B2`）** | 非入口子模块 `sub.jn` 中 `a != b`（`R2_H18a` `<Res>` vs `R2_H18b` `<i64>`）与复合赋值 `cur += 1`（`R2_H18c` `<Res>` vs `R2_H18d` `<i64>`）；门面重导出值位 `mid.hold`（`R2_H19`） | `E0204` / `[]` / `E0204` / `[]` / `E0204` | `[E0204]` / `[]` / `[E0204]` / `[]` / `[E0204]` | ✅ |
| **二阶新探针（维 5，`B3`）** | `R2_H20a` 纯包 `tr` 默认体 `fn drop_item(self, own it: Self.Item) {}` + 下游 `impl HasItem for Worker { type Item = Res }`；`<T: Sink>` 调 `x.consume()` 传 `WrapRes`（`R2_H20b`）vs 传 `WrapPure`（`R2_H20c`） | `E0506` / `E0204` / `[]` | `[E0506]` / `[E0204]` / `[]`（`Self → T` 精确进 `dropCalls`，纯实例零误报） | ✅ |
| **二阶新探针（维 3，`B4`）** | `R2_H21a` `mid.VecWrap` 私有字段为 `Vec<lib.Res>` 的 Gate 1b；`R2_H21b` 经第三方纯泛型函数 `util.hold(mid.mk_outer())` 实例化的 Gate 1b | `E0204` / `E0204` | 全部报 `[E0204]`（均精准核对 `app → mid` 依赖边配额） | ✅ |

---

## 4. 第 2 轮独立撤回变异实验（9 / 9 全部精准杀死）

在 `/tmp` 副本上对首轮存活的 `W2`～`W5` 及本轮 `B1`～`B4` 核心分支逐一单点撤回，运行 `dropeff_tests.ts` 与对应规范语料：

| 刀号 | 撤回位置与内容 | 变红证人与失败原因 | 判定 |
| :-: | :--- | :--- | :-: |
| `RW1`（原 `W2`） | `ownership_checker.ts:1870`：禁用句柄写借用 `st.placeCall`（`h.get_mut()?.f = v`）覆写 `noteDrop` | `E0204-N62` 失败（缺 `E0204`） | ✅ 杀死 |
| `RW2`（原 `W3`） | `ownership_checker.ts:1340`：`CatchExpr` 的 `valueFromCond` 转发退回 `tails` | `E0204-P31` 失败（多报 `E0204`） | ✅ 杀死 |
| `RW3`（原 `W4`） | `effect_inferencer.ts:1544`：`dropEdgeGrant` 的 `std` 回退置为 `undefined` | `dropeff_tests.ts` `D133-9` 断言失败 | ✅ 杀死 |
| `RW4`（原 `W5`） | `ownership_checker.ts:2033`：删去解引用写穿 `*g = v` 路径的 `{ kind: "deref" }` | `E0204-N63` 失败（缺 `E0204`） | ✅ 杀死 |
| `RW5`（`B1`） | `ownership_checker.ts:1192`：禁用 `noteTemp` 的 `e.kind === "own"` 分支 | `D133-10` 及 `E0204-N44`～`N50` 失败（缺 `E0204`） | ✅ 杀死 |
| `RW6`（`B2`） | `effect_inferencer.ts:1022`：二元算符调用不传 `x.inst?.opCall` | `E0204-P32` 失败（非入口子模块 `<i64>` 算符多报 `E0204`） | ✅ 杀死 |
| `RW7`（`B2c`） | `effect_inferencer.ts:1138`：禁用 `modTypeAssocIn` 的 `pub import` 重导出边查找 | `E0204-P33` 失败（落回同名方法兜底多报 `E0204`） | ✅ 杀死 |
| `RW8a`（`B3`） | `effect_inferencer.ts:2148`：跳过未覆写默认方法的继承 `E0506` 核对 | `E0506-N2` 失败（缺 `E0506`） | ✅ 杀死 |
| `RW8b`（`B4`） | `effect_inferencer.ts:2085`：Gate 1b 析构边忽略 `info.via` 退回只查 `[hook.package]` | `E0204-N60` 失败（缺 `E0204`） | ✅ 杀死 |

---

## 需留意事项（告知）

1. **范围外基线既有缺陷备忘（非本单引入，不阻塞本单准出）**：复验审查 `recordOpOrMethodOnRecv` 时经 `cfec213f` 基线副本对照实测确认——当跨包用户 `@operator` 的左操作数为轻量局部推导器 `inferExprType` 无法求得静态类型的复合表达式（如 `(if flag { a } else { b }) + c`，即使 `Num.add` 直接调用 `io.println`、不涉及 `DropEff`）时，`effect_inferencer.ts:850`（基线 `:807`）因 `if (recvTy === null) return;` 直接提前返回，缺少与 `CallExpr` 对称的 `inst.opCall.recvTy` / 同名算符兜底，在 `cfec213f` 与 `f4e2daa8` 上同样零诊断漏报 `E0204`。因发号器 `ledger_seq.ts alloc` 涉及写远端分支（按铁律 10 未经用户要求不执行推送），特在此醒目列出供后续领号登记台账排期。
2. **合入 `develop` 冲突提示**：主工作区 `develop`（`c9b816d4`）近期已推进，合入 `DropEff` 时在 `docs/design/specs/tests/regression_catalog.md`（`E16` 语料计数）与 `docs/ledger/compiler.md` 存在纯文档合并点，无编译器源码冲突。

---

## 流程摩擦

无（首轮指出的 `fuzz_seeds.json` 规范领号与日志对齐均已在返工中妥善落实）。
