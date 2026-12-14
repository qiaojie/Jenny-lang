# D301 收口（句柄载荷 / `gc` 对象 `TreeOnly` 按类型位置报 `E0335`，`ThreadLocal<T>` 具体位置补报 `E0713`）独立验收报告

- **任务：** `T-20261128-d301-tree-only-type-position`（批次 `B-20261128-d301-tree-only-type-position`）
- **验收方：** `claude-acceptance`，2026-11-28
- **验收对象：** `016cb9be`（实施提交 `971c8f19`；相对 merge-base `15e8dc6b` 改动 68 个文件），验收 worktree 起点 `1b9bc906`（只多一笔批次种子登记）
- **基线对照：** 只读 merge-base 副本 `/tmp/jenny_orch_export_kRejeS`
- **用户决策：** Q1 选 A——不按 `allowVnext` 抑制 `E0713`，新增 `E0713` 语料都带 `vnext` 标记（已核对落实，见 §4 `a12`）
- **结论：** 已验收

## 1. 门禁实测（主控在导出副本上实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 42/42 通过（`E16` 2780 条 run 2758/2758；`E19` tsc 0 错误；`E23`/`E24` 健全性缺陷 0/0；`E42` predicate 120/120、matrix 198/198；`E16x` 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `54 / 22 / 7 / 282 / 113 / 39 / 9`，与基线持平 |
| `impact_scan` | 可比 6534 个文件，预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `1094274001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达变多 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径，复用 PREFLIGHT `fb1a26dd` 判定） |

## 2. 合并解冲突清单

无（本轮没有合并提交）。

## 3. 实施方数字核对（铁律 7）

| 实施方自报 | 核对 |
| :-- | :-- |
| `regress` 42/42、`E16` 2780 条 run 2758/2758、`E42` 120/120 + 198/198 | 与主控事实块一致 |
| `impact_scan` 可比 6534、预测外 0、`library/` 与 `benchmarks/` 0 变化 | 与事实块一致 |
| `patch_census` 7 项全部 +0 | 与事实块合计行一致 |
| `spec_corpus --only=E0335,E0713,E0109` 76/76 | 我在 `/tmp` 副本上复跑：76/76 通过 |
| 撤回变异 6/6 全红，每刀红的条目 | 我独立复做了其中 5 刀，加上 3 刀新的，红的条目与日志所列一致（见 §5） |
| fuzz 种子 `1094274000` 0/0 | 没有重跑（主控已用新种子 `1094274001` 实测 0/0） |

没有发现把没跑的项写成实测的情况。

## 4. 五维留出探针

探针放在 [`2026-11-28_d301_tree_only_type_position_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-28_d301_tree_only_type_position_acceptance_probes/README.md)，逐条期望与基线对照见该目录 README。摘要：

| 维度 | 探针 | 结果 |
| :-- | :-- | :-- |
| 本地 | `a02` 复合载荷（`gc W`、`handle (i64, G)`、`gc Vec<G>`）、`a03` 表达式类型位（调用类型实参、`heap fn(gc G)`）、`a04` trait 签名、`a05` 枚举载荷、`a07` `ThreadLocal` 嵌套载荷、`a09` 开放泛型 | 全部按期望报 1 条；基线 0 条 |
| 本地·边界 | `a01` `gc G?` / `handle G?`、`a13` 经别名藏 `G?` | 由 `E0304` 拦下，不叠报 `E0335`，与基线同 |
| 成员导入 | `p01_xmod/src/m_member.jn`：`gc G`、`AG`、`GA<G>`、`HG` | 4 条 `E0335`（基线只有 `GA<G>` 1 条） |
| 模块限定 | `p01_xmod/src/m_qual.jn`：`gc a.G`、`a.AG`、`a.GA<a.G>`、`handle a.G` | 4 条（基线 1 条） |
| 同名异源 | `m_samename.jn`（本地 `G` / `b.G` 无 guard，`a.G` 有）、`m_tl_user.jn` / `m_tl_qual.jn`（导入用户自定义 `ThreadLocal`）、`a11`（本地类型别名 `ThreadLocal<T>` 遮蔽） | 只在 `gc a.G` 报 1 条；用户同名 `ThreadLocal` 全部零诊断，内建判别用 `declKey` 有效 |
| 配对 `.jni/.jn` | `m_tl_paired.jni` + `.jn` | 蓝图字段 `ThreadLocal<handle S>` 报 `E0713`、实现里局部 `handle(own)? G` 报 `E0335`，各 1 条（基线 0） |
| 对照正例 | `a08`：`handle(own) T2`、`gc? T2`、`gc(weak) T2`、`Vec<gc T2>`、`ThreadLocal<i64>`、`ThreadLocal<S>` | 零诊断 |
| Q1 口径 | `a12`：不加 `--allow-vnext` 的 `static X: ThreadLocal<handle S>` | `E0109` + `E0713`，与基线相同 |
| 去重边界 | `a10`：同一行两处不同违例 | 只报 1 条（见“需留意事项”第 1 条） |

## 5. 撤回变异（`/tmp` 副本，每刀只动一处；测完已删除副本）

用 `node compiler/tools/spec_corpus.ts --only=E0335,E0713,E0109` 判红。

| 刀 | 变异 | 变红条目 |
| :-- | :-- | :-- |
| K1 | 撤回 `bounds.ts:walkTypes` 中 `TypeRef` 的 `E0335` 报告 | 15 条：`E0335-N21`～`N33`、`N37`、`N38` |
| K2 | 撤回 `walkTypes` 中 `TypeName` 的 `E0713` 报告 | 11 条：`E0713-N1`～`N3`、`N5`～`N12` |
| K3 | `checkRefCtorTreeOnlyHost` 只认 `handle`、不认 `gc` | 11 条：`E0335-N18`、`N27`～`N33`、`N37`～`N39` |
| K4（新增） | `isBuiltinThreadLocalTypeName` 去掉 `declKey === undefined` 判别 | 1 条：`E0713-P3`（多报 `E0713`） |
| K5（新增） | 撤回跨模块非泛型别名补查 `checkExpandedHostTree` | 1 条：`E0335-N39` |
| K6（新增） | 撤回 `TypeArray.lenExpr` 中 `TypeQueryExpr` 的 `walkTypes` | 1 条：`E0335-N38` |
| K7 | 撤回 `check.ts` 构造点 `new handle` 的 `E0335` | 1 条：`E0335-N34` |
| K8 | 撤回 `gc_typing.ts` 非闭包 `new gc` 的 `E0335` | 1 条：`E0335-N35` |
| 复原 | — | 76/76 通过 |

交接单要求的三刀（K1～K3）和第 0 步核对补充要求的构造点两刀（K7、K8）都变红；新增的三刀说明 `declKey` 判别、跨模块别名补查、数组长度类型查询三处新路径都有用例锁住。

## 6. 发现

没有发现本单引入的缺陷，也没有发现需要登记的范围外既有缺陷。

## 7. 修法性质独立判定

| 修复 | 判定 | 依据 |
| :-- | :-- | :-- |
| `handle` / `handle(own)` / `gc` / `gc(weak)` 载荷 `TreeOnly` 按类型位置报 `E0335` | **根本** | 规则唯一定义在 `post_inst.ts:checkRefCtorTreeOnlyHost`，`bounds.ts:walkTypes`（具体类型位置）与 `POST_INST_TYPE_RULES`（泛型实例化）调用同一个函数，谓词仍是 `treeOnlyType`，没有平行表，也没有按语法形状特判 |
| `ThreadLocal<T>` 具体类型位置补报 `E0713` | **根本** | 唯一定义在 `post_inst.ts:checkThreadLocalDomainBound`，同样两处共用；原来 `decl_rules.ts` 里 `StaticDecl` 单独的一份 `E0713` 判断已删除，收口到一个入口 |
| `check.ts` / `gc_typing.ts` 构造点同行去重 | 根本（诊断去重，不影响拒绝与否） | 沿用 `arena_typing.ts` 已有的 `dedupSameLine` 口径 |

没有新增 `TEMP` 标记，没有新增模块级状态（`E37` 15/15），约束展开没有绕过（`E40` 0）。

规范只按裁定改了措辞：next/05 §5.3 两条括注、补一句“按类型位置判”、刷新实现归属段；next/08 `E0335` 行补“按类型位置判（`D301`）”。四个 `*-check` 零漂移（`E1`～`E3`、`E26`）。

改写的 4 条既有夹具：`E0106-N63` 改用 `borrow(mut) Holder`，仍守“经写 guard 投影穿过只读 guard 禁调 `mut self`”；`E0227-N35`～`N37` 改用 `own g: borrow(mut) Hold` 传入，仍走同一条围栏外判定路径（`N36` 仍带 `W0307`）。均保住了原检验目标。

## 8. 台账与提案收尾

- `docs/ledger/compiler.md` `D301`：总览表状态改为“已验收”，状态轨迹末尾追加“→ **已验收（根本，报告 2026-11-28_d301_tree_only_type_position_acceptance.md）**”。实施方对台账的改动只追加，没有删改既有轨迹。
- 本单不落地提案，提案状态不动。

## 需留意事项（告知）

1. **同行去重会吞掉同一行里另一处不同的违例**：`check.ts` / `gc_typing.ts` 的构造点检查只要同一行已有任何 `E0335` 就不再报（探针 `a10`：一行里既有 `val x: gc? G = null` 又有无标注 `new handle G`，只报 1 条）。程序仍然被拒，不影响健全性，只是少报一条诊断；这是沿用 `arena` 既有的 `dedupSameLine` 口径，不另登台账。
2. **`ownership_checker.ts:3572/3587` 现在是防御分支**：`handle Holder` 本身已报 `E0335`，原来经 `h.get_mut()?` 投影穿过只读 guard 的场景在良型程序里写不出来，`E0106-N63` 已改写为不经句柄的写法。这两处分支没有正向用例覆盖。
3. **next/05 §5.3 实现归属段删去了“今天含 guard 的载荷先被 `E0713` 拦下”这句关于 `@tls static` 的旧括注**：按台账 D245 ② B2，`E0713` 只约束 `ThreadLocal<T>`，`@tls static` 允许持域绑定值，这句话本来就已过时；删去属于“按现状刷新”，没有改语义。
4. **Q1 选 A 已落实**：不加 `--allow-vnext` 时 `ThreadLocal<DomainBound>` 仍同时报 `E0109` 和 `E0713`，与基线和 `run_tests.ts` 断言一致；`E0109-N17` 用不含 `DomainBound` 的 `ThreadLocal<i64>` 锁住只报 `E0109` 的对照。

## 流程摩擦

无
