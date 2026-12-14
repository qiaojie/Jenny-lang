# next/00 §1.7.1 构造器组合矩阵回填（D126 ①、G-45）与 FM01 清零：独立验收报告

- **任务**：`T-20261128-next00-matrix-sync`（批次 `B-20261128-next00-matrix-sync`）
- **验收线**：`claude-acceptance`，2026-11-28
- **验收对象**：`c93285cf`（实施提交 `7a7789ca`，日志与汇总 `e39f192c`）；对照基线 merge-base `324684f8`（只读副本 `/tmp/jenny_orch_export_VKsC3d`）
- **结论**：**退回返工**（小修：next/08 `E0327` 判定新措辞越出 `G-45` 裁定范围，与 next/00 §1.7.1 第 3 条、`P-33 §9.3` 及编译器现行行为不一致；另补两条语料锁边界。编译器零改动，本单健全性缺陷 0）

## 1. 门禁实测（主控在导出副本上实测，照录）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | **42 / 42 通过**（E16 规范语料 2577 条，run `2548/2548`、gap 25 误报 0、known 4；E42 `predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=0)`；E19 `tsc` 0 错误；E23 / E24 健全性缺陷 `0 / 0`；E16x 6 遍交叉校验差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计行 `54 / 22 / 7 / 283 / 113 / 38 / 9` |
| `impact_scan` | 可比文件 6118 个，预测外变化 **0** 处（无预测清单，按全空比对） |
| 新种子 `fuzz` | 种子 `484658000`，退出码 0，健全性缺陷 `0（内存）/ 0（类型）`，R5b 不可达语句变多 0 |
| `formal_check`（X1–X5） | 复用 PREFLIGHT 同提交 `5e84f2f7` 实测：`--mode lean` X1–X5 全部通过 |

**核对实施方的数字**：regress 42/42、E16 `2548/2548`、E42 `formal_lags=0` / `compiler_lags=20`、`impact_scan` 6118 可比文件零变化、X1–X5 全过，均与主控实测一致。日志 §4 表末行 `preflight` 写的是“将于日志提交后执行并核验退出码 0”，不是实测值（铁律 7）；主控 PREFLIGHT 阶段已实测通过，返工时请把该行改成实测结论或删去。

## 2. 留出探针（五维；输入与脚本见 [`2026-11-28_next00_matrix_sync_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/)，在仓根执行 `bash docs/design/archive/v0.2-acceptance-probes/2026-11-28_next00_matrix_sync_acceptance_probes/run_probes.sh <仓根>` 可逐格复现）

每格跑 `check` 与 `check --allow-vnext` 两遍；基线副本与待验两侧输出**逐字相同**（编译器零改动的预期），下表只列一份。

| 探针 | 维度 | 写法 | 期望（规范） | 实测（两遍同） | 判定 |
| :--- | :--- | :--- | :--- | :--- | :-: |
| L01 | 本地·字段位 | `struct H { h: handle dyn P }` | `E0203` | `E0203` | ✅ |
| L02 | 本地·返回位 | `-> handle(own) dyn P` | `E0203` | `E0203`（另有 `E0345` 来自探针体 `return null`，与矩阵无关） | ✅ |
| L03 | 本地·分组 | `borrow (dyn P)` | `E0203` | `E0203` | ✅ |
| L04 | 本地·单目标非泛型别名 | `type D = dyn P` → `handle D`；`type F = fn(i64) -> void` → `borrow(mut) F` | `E0203` ×2 | `E0203,E0203` | ✅ |
| L05 | 本地·零参 fn | `borrow fn() -> i64`、`handle(own)? fn() -> void` | `E0203` ×2 | `E0203,E0203` | ✅ |
| L06 | 本地·G-45 | `arena(mut) (i64, str)`、`arena Outer`（嵌套含 `str` 结构体） | `E0327` ×2 | `E0327,E0327` | ✅ |
| L07 | 本地·第 3 条新措辞 | `arena []ViewS`、`arena(mut) []ViewS` | `E0327` ×2 | `E0327,E0327` | ✅ |
| L08 | 本地·`arena(mut)` 行 `T?` 列新注 | `arena(mut)? i64`、`arena(mut)? []i64` | `E0331` ×2 | `E0331,E0331` | ✅ |
| L09 | 本地·第 3 条新措辞 | `arena(mut) str` | `E0323` | `E0323` | ✅ |
| L10 | 本地·实例化期不改 | `H<dyn P>`（`type H<T> = handle T`）、`B<fn(i64) -> void>`（`type B<T> = borrow T`） | `E0305` | `E0305,E0335,E0305` | ✅（`E0335` 为 next/05 §5.3 `TreeOnly` 禁入句柄载荷的既有并报，基线相同） |
| L11 | 正例对照 | `heap dyn P`、`heap fn`、`handle S`、`arena S`、`arena str`、`arena []S` | 0 诊断 | 0 诊断 | ✅ |
| L12 | 同列他行不受牵连 | `arena dyn P`、`arena(mut) fn(i64) -> void` | `E0304` ×2 | `E0304,E0304` | ✅ |
| M1 | 成员导入 | `import ext.{P, ViewS}`；`handle dyn P`、`arena ViewS` | `E0203`、`E0327` | `E0203,E0327` | ✅ |
| M2 | 模块限定 | `borrow(mut) dyn ext.P`、`arena(mut) ext.ViewS` | `E0203`、`E0327` | `E0203,E0327` | ✅ |
| M3 | 同名异源 | 本地 `ViewS { n: i64 }` 与 `ext.ViewS { s: str }`：`arena ViewS`、`arena ext.ViewS` | 仅后者 `E0327` | `E0327`（1 条） | ✅ |
| P1 | 配对 .jni/.jn·字段 | 蓝图 `pub h: handle(own) fn(i64) -> void`、`pub a: arena ViewS` | `E0203`、`E0327` | `E0203,E0327` | ✅ |
| P2 | 配对 .jni/.jn·签名 | 蓝图与实现都写 `borrow dyn P` | `E0203`（不漏报） | `E0203,E0203`（蓝图、实现各报一条） | ✅ |

**next/08 `E0327` 新措辞的边界对照**（临时脚本实测，基线与待验两侧相同，未入探针目录；返工补语料后由 E16 锁定）：

| 写法 | 编译器实测 | next/00 §1.7.1 第 3 条第 3 款 / `P-33 §9.3` | 本单改后 next/08 `E0327` 字面 |
| :--- | :-: | :-: | :-: |
| `type AP<T> = arena T`：`AP<str>`、`AP<(i64, str)>` | `E0305` | `E0305` | `E0305` ✅ |
| `type AS<T> = arena []T`：`AS<str>` | `E0327` | `E0327`（原文点名 `AS<str>`） | 泛型别名子类限“非视图类型”，`str` 是视图——**读不出 `E0327`** ❌ |
| `AS<ViewS>`、`type AM<T> = arena(mut) []T`：`AM<ViewS>` | `E0327` | `E0327`（具体非 `ArenaStorable` 切片元素） | 末句“无约束泛型别名代入含视图字段的类型……按 `E0305`”未限对象位——**读成 `E0305`** ❌ |
| `AS<String>`、`AP<String>` | `E0327` | `E0327` | `E0327` ✅ |

结论：`G-45` 裁定只涉及 `arena T` 对象位的 `AliasArena1<ViewS>` 保持 `E0305`；实施方把它写成了对全部“无约束泛型别名代入含视图字段的类型”的例外，又给泛型别名子类加了“非视图”限定，使注册表在 `arena []T` / `arena(mut) []T` 元素位与 next/00 §1.7.1 第 3 条（未改的“展开为具体非 `ArenaStorable` 类型（如 `AP<String>`、`AS<String>`、`AS<str>`）报 `E0327`”）和编译器现行行为不一致。这是本单新引入的跨卷口径冲突（正是 `G-45` 要消除的那一类），属铁律 1 范围，须改正后再放行。现有语料只有 `E0327-N3`（`AS<String>`）锁元素位，`AS<str>` / `AS<ViewS>` 没有语料。

## 3. 撤回变异（在 `/tmp` 临时副本上做，做完已删除）

| # | 变异 | 结果 |
| :-: | :--- | :--- |
| ① | `compiler/src/verify/decl_check/bounds.ts` 的 `handle` / `borrow` 视图载荷分支：内层为 `dyn` / `fn` 时改报 `E0304`（模拟编译器回到书面旧矩阵） | `spec_corpus --only=E0203`：新增 `E0203-N50`～`N59` **10/10 变红**（缺 `E0203`、多 `E0304`）；`formal_diff` 变红：`matrix 183/198`，除 10 格本体外另有 5 格组合格失配（如 `mat.borrow.opt.dyn`、`mat.borrowMut.opt.dyn`：`expected=["E0203","E0302"], actual=["E0302","E0304"]`） |
| ② | `formal/vectors/f1_predicates.json` 中 `mat.handleOwn.fn` 的 `expectedDiags` 改回 `["E0304"]`（模拟 Lean 侧回退） | `formal_diff` 退出码 1：`mat.handleOwn.fn` 失配（`expected=["E0304"], actual=["E0203"]`），`matrix 197/198` |
| ③ | `formal_diff.gaps.json` 恢复一条 `FM01` 豁免（`mat.borrowMut.fn`） | `formal_diff` 退出码 1：报 `FC-9 棘轮过期（matrix mat.borrowMut.fn）……owner=FM01` |
| ④ | `compiler/src/verify/arena/arena_typing.ts` `checkArenaStorableArg`：对象位（非切片）具体视图类型改报 `E0203`（模拟 `G-45` 回退到旧措辞） | `spec_corpus --only=E0327,E0305-N40`：新增 `E0327-N4`～`N6` **3/3 变红**（该变异同时触发检查器内部异常“`E0203` 没有修复建议”，属变异本身不完整，不影响变红判定）；留出探针 L06 / M1 / M2 / M3 / P1 的 `E0327` 均消失 |

新增 14 条语料与 E42 双向棘轮都能抓住回退，实施方自报的两刀变异（日志 §4）与本表 ②③ 同构，结果一致。

## 4. 修法性质（独立判定）

| 改动 | 判定 | 唯一定义处 |
| :--- | :--- | :--- |
| next/00 §1.7.1 矩阵 10 格 `E0304 → E0203`、第 2 条例外句、节标题补注 | **根本**（规范回到与编译器、`D126` ① 裁定一致） | next/00 §1.7.1 矩阵 |
| next/00 §1.7.1 `arena` / `arena(mut)` 视图列与第 3 条源码款（`G-45`） | **根本**；`arena(mut)` 行 `T?` 列补注 `E0331`、第 3 条补 `arena(mut) str` 报 `E0323`，与 next/04 §4.1、§6.6 及矩阵同行既有写法一致（L08、L09 实测吻合），属交接单 §2.3 授权的同列核对 | next/00 §1.7.1 |
| next/08 `E0203` 判定补 `D126` ① | **根本** | next/08 `E0203` |
| next/08 `E0327` 判定改写 | **措辞有误，须返工**（见 §2 边界对照） | next/08 `E0327` |
| `Predicates.lean`：新增 `dynFnAsViewCtor`，`cell` 的 `.dyn` / `.fn` 分支与 `ForbiddenAt` 10 条构造子改 `viewDiag`；3 条定理只补 `simp` 引理，**陈述零改动**；`f1Probes` 两条同步 | **根本**（单一定义处 `cell` / `ForbiddenAt` 同步；实例化期 `viewDiag` 仍为 `E0305`，与规范一致） | `formal/JennyCore/Predicates.lean` |
| `f1_predicates.json` 重导、`formal_diff.gaps.json` 删 10 条 `FM01` | **根本**（向量由 `sync` 生成，X5 逐字节一致；豁免清零） | 派生物 |
| 新增语料 14 条 | 锁现行行为（两侧实测同码） | `compiler/tests/spec_corpus/` |

## 5. 台账核对

- `D126`：总览行“下一步”由“① 待排期”更新为“① 待验收（…）”，状态保持“部分关闭”；状态轨迹末尾追加一项。只追加 / 短状态更新，合规。
- `G-45`：状态列末尾追加“→ **已回填，待独立验收**”，合规。
- `FM01`：总览状态“开放 → 已修，待独立验收”，状态轨迹末尾追加一项，合规。
- 本轮结论为退回返工，验收线**未追加**“已验收”。没有新登台账。

## 6. 需留意事项（告知）

1. **退回原因**：next/08 `E0327` 判定新措辞（“泛型别名展开后的具体非 `ArenaStorable` **非视图**类型”+ 末句“无约束泛型别名代入含视图字段的类型如 `AliasArena1<ViewS>` 按 `E0305`”）把 `G-45` 对 `arena T` 对象位的例外推广到了 `arena []T` / `arena(mut) []T` 元素位，与 next/00 §1.7.1 第 3 条点名的 `AS<str>` → `E0327` 以及编译器对 `AS<str>` / `AS<ViewS>` / `AM<ViewS>` 报 `E0327` 的现行行为不一致。属本单新引入的文字口径问题，编译器无需改。
2. `H<dyn P>` 一类泛型别名实例化，编译器在 `E0305` 之外还并报 `E0335`（next/05 §5.3 `TreeOnly` 禁入句柄载荷），基线相同，本单不改实例化期，仅告知。
3. 实施日志 §4 `preflight` 行不是实测值（写的是“将于日志提交后执行”），返工时改正。

## 7. 流程摩擦

无。

## 8. 结论

**退回返工**（`MINOR_FIX`，`doc_fix`；本单健全性缺陷 0）。必改清单：

1. 改写 next/08 `E0327` 判定：去掉泛型别名子类的“非视图”限定（或明确拆成两种位置），把 `E0305` 例外限定在**无约束泛型别名于 `arena T` / `arena(mut) T` 对象位代入视图或含视图字段的类型**（如 `AP<str>`、`AliasArena1<ViewS>`）；写明 `arena []T` / `arena(mut) []T` 元素位代入（如 `AS<str>`、`AS<ViewS>`）仍报本码，与 next/00 §1.7.1 第 3 条第 3 款、`P-33 §9.3` 一致。改后跑 `diag-sync`，四个 `*-check` 零漂移。
2. 补语料锁边界（只锁现行行为，两侧实测均 `E0327`），一例一文件：`type AS<T> = arena []T` 配 `AS<str>` 期望 `E0327`；配 `AS<ViewS>`（`struct ViewS { s: str }`）期望 `E0327`。同步 `regression_catalog.md` E16 条数。
3. 任务日志 §4 `preflight` 行改为实测结论（或删去），并在“需留意事项”记一笔本次返工改动。
