# 验收报告：T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig（标准库清障包 2：`D458` / `D460`+`AF6` / `D453` / `D463` / `D464` + `h05_inv_pub` 回归锁）

- **验收方**：`claude-acceptance`（编排模式 `ACCEPTING`，2026-12-12）
- **验收对象**：`orch/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig` @ `1ef8781c`（验收 worktree 起点 `0433f065`，仅多一条主控登记 fuzz 种子的文档提交）；merge-base `f2290d27`
- **交接单**：[`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md`](../handoff/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md)；任务日志：[`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md`](../log/tasks/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md)
- **留出探针**：[`2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance_probes/`](./2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance_probes/)（重放：`bash run_probes.sh <仓库根>`，待验树与基线副本各跑一遍对照）
- **结论**：**已验收**（`PASS_WITH_NOTES`：本单 5 项修复与回归锁合格；留出探针另发现 1 条基线既有、根因独立的类型层误拒，已登记 [`D467`](../ledger/compiler.md#d467)）

---

## 1. 门禁事实（主控在导出副本上实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --fast` | 50 / 50 通过（复用 PREFLIGHT `71232836` 实测，其后改动都不在回归输入范围）；`E16x` 语料交叉校验本次实跑：3307 条 × 2 遍 + CLI 抽检 16 条差异 0 |
| `regress --catalog` | 一致 |
| `impact_scan` | 可比文件 9297 个，预测外变化 **0** |
| `patch_census` 合计 | `S=100(+2) F=42(+1) T=5 R=214 W=163(+2) K=32 G=13` |
| 新种子 fuzz | `998320001`：退出 0，健全性缺陷 0（内存）/ 0（类型），GC 审计 0，R5b 0；`998320002`（`--gc-fault`）：同上全 0 |
| `formal_check` | 未触及 `formal/`，复用 PREFLIGHT 判定 |
| 关键分项 | `E16` run 3285/3285、gap 18 误报 0；`E23` 健全性缺陷 0/0；`E37` 状态登记一致；`E49` 18/18；`E50` clang 76 + compile-only 4、GCC 常驻档通过 |

实施方自报数字核对：日志 §8.3 的 `regress` 50/50、`--catalog` 一致、`impact_scan` 0 预测外、`patch_census` 增量与事实块一致；实施方自跑的 fuzz 种子 `998320000` 与先红后绿计数验收线未重放，不作为验收依据（以事实块两颗新种子为准）。

## 2. 修复逐项核对与修法性质

| 台账 | 修法 | 核对要点 | 性质 |
| :-- | :-- | :-- | :-- |
| `D458` | `module/package.ts` 新增唯一入口 `checkImportEdgeVisibility`，无清单与有清单、`std` 与普通包边全部走它；删除 `e.stdTag !== null` 跳过；`visMap` 增 `${pkgName}.` 剥前缀与仅限 `mod`/`pkg` 门面的目录短键；`effectiveMemberVis` 为整模块 `pub import` 登记末段；成员判定收窄为“存在且非 pub” | 同包判定由按 `pkgDir` 比改为 `src.pkgId !== "" && 同 pkgId`（无清单入口 `pkgId` 为空，正确落入跨包分支）；整模块 `pub import` 登记子模块名不新开封装缺口（基线 `facadeExports` 已把被 pub 模块整模块重导出的子模块视为导出，见探针 `d458/h02`） | **根本** |
| `D460` / `AF6` | `verify/ownership/flow.ts` 建模块内调用图 → Tarjan SCC 逆拓扑序 → 单函数 SCC 直接检查，含环 SCC 从 ⊥ 对 `FlowImpl` 四项边集做单调并集迭代至不动点（干跑完整回滚诊断 / 账本 / skip_audit），触顶未收敛清除本 SCC 的 `FlowImpl` 回退签名契约；诊断按声明序归集；`E0203` 签名契约回退补修法文案 | 最小不动点对“可能流向”分析是健全的；调用图漏边只会让调用方先于被调方检查、查不到 `FlowImpl` 而回退契约（保守方向）；`calleeKey` 改按 `declKey` 唯一名、局部绑定一律返回 `null`、删除路径末段回退，均为收紧 | **根本**（R09 §4.1 原文算法） |
| `D453` | `borrow_cfg/{ir,build,types}.ts`、`ownership/{call,origin}.ts` 签名查找统一按 `declKey`；`std.mem` 原语按三个声明键精确匹配；删除裸名 / 末段回退 | 限定调用 `mem.take(o)`、`std.mem.take(o)`、成员导入 `take(o)` 漏写 `mut` 仍报 `E0106`；本地同名 `mut` 形参函数漏写 `mut` 仍报 | **根本** |
| `D463` | `backend/js/gen.ts` 函数值按 `unameOfKey(declKey)` 查 `this.fns`、契约表按 `FnInfo.key` 查，删除 `declKey` 非空时的裸名回退 | 本地函数值与用户包私有同名函数、`std.slice` 私有助手、`.jni` 测试助手同名时 jrt 与 C99 结果一致 | **根本** |
| `D464` | 中立层 `sema/type_subst.ts` 新增 `resolveEffectiveFnContracts`（唯一入口）、`rebindTraitContractExpr`（按位置重绑定形参、`Self`/类型形参代换、词法遮蔽剔除）、`mergeTraitDeclContracts`（配对 `.jni`/`.jn` Trait 契约合并）；jrt `emitFn` 由 `emitMethodAndOp` 直传 `traitDecl`/`traitMember`；C99 入口一次求 `fnState.contracts` 供 `requires`/`old`/`ensures` 共用；`mono.ts` 扫描有效契约并登记跨 TU 被调私有助手 | 三端共用同一入口，未再造平行裸名查找；Trait 查表 `nomName` 优先 `declKey` 唯一名，同名异源 Trait 不串（探针 `d464x`） | **根本** |
| `D464` 连带 | `decl_rules.ts` `E0507` / `E0508` 两处比较先按位置重绑定 Trait 形参名 | 形参互换改名时按位置判定（探针 `e0507/*`） | **根本**（SOP §4.3 连带小修，第 0 步已核准） |
| `h05_inv_pub` | `std_bugfix_2_tests.ts` 用例 9（接入 `E49`），锁 `backend/c99/context.ts` `|| m.vis === "pub"` | 实施方 M6 撤回变异击杀 | 回归锁 |

**`patch_census` 增量说明**：`S+2 / F+1 / W+2` 全部来自 `flow.ts` 新增的 `buildIntraModuleCallGraph`（`walkExpr` / `walkStmt` 两个 `switch (x.kind)` 与其中 `"branch"` / `"coalesce"` 两个分支，位于同一函数）。这是建调用图所需的完整遍历，不是按语法形状特判；但它与 `checkFn` 是两套并行遍历，新增 `BcExpr` 种类时须同步（漏改的后果是回退签名契约、误报而非漏报）。`T`/`R`/`K`/`G` 净增 0，临时补丁 0。

## 3. 撤回变异（验收线独立 6 刀，临时副本，测完已删）

| 编号 | 变异 | 结果 |
| :-- | :-- | :-- |
| MA | `flow.ts` 含环 SCC 默认迭代上限改为 0（递归 / 互递归一律回退签名契约） | **击杀**：`flow_summary_tests` T65、T66 失败；留出探针 `d460/rec_noswap_pos` 变回 `E0203` |
| MB | `flow.ts` 不动点只迭代一轮即视为收敛（不健全方向） | **击杀**：`spec_corpus --only=E0203,E0207,E0202` 408/409，`E0203-N87` 缺 `E0203`；留出探针 `rec_swap_neg`、`rec_ret_neg`、`mutual3_neg` 全部漏报 |
| MC | `type_subst.ts` 只继承 Trait `requires`，丢弃 Trait `ensures` 合取 | **击杀**：`std_bugfix_2_tests` 4/9（5 条 `D464` 用例失败） |
| MD | `buildTraitContractRebindOptions` 形参改名表置空 | **击杀**：`std_bugfix_2_tests` 6/9；`E0507-P8`（多 `E0507`）、`E0508-N2`（缺 `E0508`） |
| ME | `package.ts` 目录短键不限门面文件（兄弟文件继承目录 `vis`） | **击杀**：`E0504-N10` 缺 `E0504` |
| MF | `c99/context.ts` 删除 `crossModCalledFnKeys` 跨 TU 外部链接放行 | **击杀**：`D464_cross_module_trait_private_helper_in_contract` C99 编译失败 |

实施方另报 7 刀（M1–M6，含 M3a/M3b）全部击杀，与上表不重叠部分（`e.stdTag` 跳过、`memIntrinsicKind` 裸名、`resolveIdentSig`、jrt 函数值裸名、`|| m.vis === "pub"`）未重放。

## 4. 五维留出探针（待验树 vs merge-base 基线实测）

| 编号 | 维度 | 探针 | 待验树 | 基线 | 判定 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| H01 | 模块限定 | `d458/h01_member_ops/deep.jn`：无清单 `import std.slice.ops.{first}` | `E0504` | 零诊断 | ✅ 修复 |
| H02 | 成员导入 | `d458/h01_member_ops/{ops,search}.jn`：`import std.slice.{ops}` / `{search}` | `E0347` | `E0347` | ✅ 不绕过封装 |
| H03 | 同名异源 | `d458/h01_member_ops/sort*.jn`：`import std.slice.{sort}` 绑定门面重导出的**函数** `sort`；当函数调零诊断、当模块用 `sort.is_sorted` 报 `E0339` | 同左 | 同左 | ✅ 正确（`sort` 是 `pub import std.slice.sort.{…, sort, …}` 的函数名，非子模块） |
| H04 | 本地 | `d458/h01_member_ops/{facade_ok,stdio_ok}.jn`：`import std.slice` 门面、`import std.{io}` | 零诊断 | 零诊断 | ✅ |
| H05 | 配对 `.jni`/`.jn` | `d458/h02`、`h02b`：依赖包 pub 模块 `pub import std.slice.ops`（整模块 / 成员） | `E0504` | `E0504` | ✅ 跨包重导出 `std` pkg 子模块仍拦 |
| H06 | 本地 | `d458/h03`：有清单包入口导入本包 pkg 子模块 | 零诊断 | 零诊断 | ✅ 同包判定改写无回归 |
| H07 | 成员导入 | `d458/h04`：`import lib.a.{b}`（b 为 pkg 子模块）| 仅 `E0347` | `E0347`+`E0504` | ✅ 去叠报 |
| H08 | 本地 | `d460/rec_swap_neg`、`rec_ret_neg`、`mutual3_neg`：自递归交换实参 / 递归返回 / 三函数环真实逃逸 | `E0203` | `E0203` | ✅ 不漏报 |
| H09 | 本地 | `d460/rec_noswap_pos`：自递归不交换 | 零诊断 | `E0203` | ✅ 不动点精确化 |
| H10 | 本地 | `d460/method_fwd_{pos,neg}`：impl 方法前向调用后一 impl 块方法 | 零诊断 / `E0203` | `E0203` / `E0203` | ✅ |
| H11 | 本地 | `d460/closure_fwd_{pos,neg}`：显式捕获闭包体内前向调用 | 零诊断 / `E0203` | `E0203` / `E0203` | ✅ |
| H12 | 配对 `.jni`/`.jn` | `d460/test_block_fwd.{jni,jn}`：`jenny_test` 测试块助手前向调用 + 生产 `.jn` 前向调用 | 零诊断；jrt 1/1、C99 1/1 通过 | `E0106`+2×`E0203`，拒绝执行 | ✅ |
| H13 | 模块限定 | `d453/qual_neg`、`qual_full_neg`：本地 `take(dest: i64)` 共存时 `mem.take(o)` / `std.mem.take(o)` 漏写 `mut` | `E0106` | `E0106`（`qual_neg` 基线 2 条） | ✅ 限定调用不被放过 |
| H14 | 成员导入 | `d453/member_{neg,pos}`：`import std.mem.{take}` 后漏写 / 写 `mut` | `E0106` / 零诊断 | 同左 | ✅ |
| H15 | 同名异源 | `d453/local_mut_neg`：本地 `take(mut dest)` 漏写 `mut` | `E0106` | `E0106` | ✅ |
| H16 | 同名异源 / 局部遮蔽 | `d453/d467_*`：局部闭包绑定名 `take` / `swap` / `replace` vs 改名 `tk` | `E0348` / `E0345`+`E0346` / `E0346` vs 零诊断 | 同左另叠 `E0106` | ⚠️ 成对不同构：所有权层（本单）已对齐，类型层 `decl_check` 既有误拒 → 新登记 **`D467`** |
| H17 | 同名异源 + 成员导入 + 模块限定 | `d463/`：本地 `tri`/`apply`/`heapsort_range`/`cmp_desc` 与 `case.util` 私有同名函数、`std.slice` 私有助手、`sort.jni` 测试助手同名；`import case.util.{dbl}` 与 `util.dbl` 作函数值 | jrt 断言通过、C99 `101223091` | jrt `unrunnable`（未定义的名字 `tri`） | ✅ 双后端一致 |
| H18 | 本地 | `d464/single.jn` 14 个函数：形参**互换**改名、`impl<T> Conv<T> for W<T>` 泛型 Trait、关联函数（直接 / `<T: Mk>`）、自有较弱 `requires` + Trait `ensures` 合取、`dyn Pick`、Trait 默认方法 | 违例 10 条 jrt/C99 同报 `CONTRACT_VIOLATION`（`requires`/`ensures` 种类一致），正例 4 条同值 | 误报 `E0507`，无法运行 | ✅ |
| H19 | 同名异源 + 模块限定 | `d464x/`：模块 `a`、`b` 各有同名 `trait Pick`（契约不同），`b.SB` / `a.SA` 调用 | 各自只查本 Trait 契约，双后端一致 | 违例全部放过 | ✅ 不串契约 |
| H20 | 配对 `.jni`/`.jn` + 成员导入 | `d464p/`：Trait 契约只写在 `iface/mod.jni`（含 `old(self.level())` 与跨模块助手 `ok_key`），`.jn` 重述 Trait 无契约，impl 在另一模块，经 `<G: Gauge>` 泛型与直接点调用 | 违例双后端同报，正例 `4` | 违例全部放过 | ✅ |
| H21 | 本地 | `e0507/*`：形参互换改名下 `E0507` / `E0508` 按位置比较 | 更强报 `E0507`、更弱前置零诊断、位置 0 后置更弱报 `E0508`、改名后无关后置不报 | 按名字比较：误报 / 漏报各 1 | ✅ |

## 5. 健全性判断

- 本单引入或范围内健全性缺陷：**0**（事实块两颗新种子 fuzz、`E23`/`E24` 均 0；`D460` 改动方向唯一可能放宽的是不动点，撤回变异 MB 证明 `E0203-N87` 与留出探针能抓到“提前收敛”）。
- `D460` 的调用图遍历与 `checkFn` 并行，漏边只导致回退签名契约（误报方向），不会漏报。

## 需留意事项（告知）

- **新登记 [`D467`](../ledger/compiler.md#d467)（基线既有，不计入本单）**：`decl_check` 的 `memCallKind` 按裸名把局部闭包绑定 `take` / `swap` / `replace` 当作 `std.mem` 原语，误报 `E0348` / `E0345` / `E0346`；与是否导入 `std.mem` 无关，基线 `f2290d27` 1:1 复现。本单已消除同场景下所有权层的 `E0106`，类型层属另一检查器、根因独立。
- **`D465` 仍开放**：空块盖章 `impl Trait for Type {}` 的契约口径待用户裁定（实施方按第 0 步核对补充登记），本单不关闭。
- **泛型 Trait 覆盖面提醒**：`impl Conv<i64> for S`（具体实参）与 `impl<U> Conv<U> for W<U>`（impl 形参改名）均报 `E0511`，基线同样，属已登记的 `D223`（`sigCompat` 未代入 Trait 级类型实参）；本单 `D464` 的泛型 Trait 维度因此只能覆盖 `impl<T> Conv<T> for W<T>` 同名写法。
- **`E0108` 与继承 Trait `ensures`**：impl 方法 `mut self` 改字段而只有 Trait 侧 `ensures` 时仍报 `E0108`（要求自带 `ensures`），基线相同；继承的 Trait `ensures` 是否算“写明了字段怎么变”规范未明说，可与 `D465` 裁定一并考虑。另：入口 `check` 不报依赖模块诊断（同一程序 `run` 才报 `E0108`），为既有口径。
- **契约违例位置口径**：`ensures` 违例时 jrt 报返回语句位置、C99 报 `ensures` 子句位置；普通函数基线即如此，本单织入的 Trait `ensures` 沿用同一口径。
- **C99 / mono 的 Trait 裸名别名**：`c99/context.ts`、`lower/mono.ts` 仍保留按裸名 `it.name` 登记的 Trait 别名，本单把不同模块同名 Trait 的契约也合并进该别名；当前契约查找经 `nomName` 走 `declKey` 唯一名（探针 H19 证实不串），裸名别名只在缺 `declKey` 时会被读到，后续清理裸名别名时宜一并删除。
- **`std.slice` 扩展 Trait 契约开始在运行期生效**：违例报告位置移到 `library/std/slice/mod.jni`（实施方日志已写明）；`docs/plan/todo.md` 中 `T-20261211-s0-slice-mod` 遗留项 ① 的旧探针转回归锁仍待该条目自身收口（本单新增 `E0504-N4`～`N10` 已覆盖同类场景）。

## 流程摩擦

无
