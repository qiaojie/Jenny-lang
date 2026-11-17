# 规范特性实现清点（2026-11-17，`S2.2` 准出时点）

- **清点人：** `claude-acceptance`；只读清点，没改代码
- **口径：** 以提交 `ec63740b` 的仓库为准，三类证据交叉：
  - ① 总计划切片状态（[`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) §4）；
  - ② 门禁 `E0109` 规则表（`compiler/src/syntax/*/index.ts` 的 `gate`，即“还没放开”的语法）；
  - ③ 诊断码 × `spec_corpus` 用例模式（`run` = 检查器判定与 `jrt` 运行都进回归，`gap` = 待实现）。

  规范卷成熟度取各卷卷首。

## 1. 结论

**已实现：**
- MVP 现行卷：core/00～05、surface/01～03、next/00 文法、next/08～10 登记表；
- next/01（Trait / 泛型，现行）；
- next/07（栈动态分配）；
- next/05（Handle 与运行期借用，`S2.2` 刚准出，带已知项）。

**未实现：** next/04 Arena（下一片 `S2.3`）、next/03 GC、next/02 并发、next/06 域际边界；`iter fn` / `yield`、`delegate`。C99 后端整体未开工，所有“实现”都指检查器 + `jrt` 参考执行。

**`GRAMMAR_CHECKLIST.md` 的状态列不能当实现清单用**（§4）：
- 生成器把 Parser 之后的 7 列写死为 ⬜，从没回填过；
- 它引用的 next/00 附录 A 的 `deferred` 注释也已过时：`dyn`、`heap fn`、`handle`、`borrow` 早已放开，注释还写着 deferred。

## 2. 按规范卷

| 卷 | 成熟度 | 实现状态 | 证据 / 未做部分 |
| :-- | :-- | :-- | :-- |
| core/00 内存模型 | 现行 | MVP 部分已实现 | 公理语料 35 号 74 条，`run` 37 / 37；涉及 gc / arena / 并发的公理条目随各卷（`gap` 3 条待组件） |
| core/01 类型 | 现行 | 已实现 | 唯一缺口：`i128` / `u128` / `f16` 规范写“移出 MVP”，编译器却没有门禁（`D161`，§5） |
| core/02 所有权与借用 | 现行 | 已实现 | 含本轮的 `own` 模式时序（`D148`、`D155`～`D158`）；`||` / `!` 里的 `own` 绑定待 `D159` |
| core/03 视图与 Origin | 现行 | 已实现 | E27 视图逃逸矩阵 1169 格 0 异常 |
| core/04 错误与 effect | 现行 | 已实现 | effect 推导、`mask`、`uncheck`；`ErrorTrace` 运行期部分随 next/02 |
| core/05 存储类别 | 现行 | 部分 | `heap` / `stack` / handle 已实现；`gc` / `arena` / `shared` / 外来域随 next/02～04、06 |
| surface/01～03 | 现行 | 已实现 | 最小 `std`（io / fs / net / env / process / math / mem）`check` / `run` 全通（`library/std/CHECKLIST.md`） |
| next/00 语法与控制流 | 现行（文法真值源） | 解析全覆盖；语义除门禁项外已实现 | 142 个产生式 Parser 列 135 ✅（另 7 个词法元素由 lexer 持有）。门禁中：`iter fn` / `yield`、`async fn` / `.await`、`delegate`、`new` 的 gc / shared / arena 头、`gc` / `raw` / `arena` / `shared` 构造器、品牌实参 `'a`、vnext 属性 |
| next/01 Trait 与泛型 | 现行（`S1.5` / `S1.6` 升格） | 已实现 | `delegate` 门禁中；`() == ()` 待裁定（`D153`） |
| next/02 并发与 Fiber | 候选 | 未实现（阶段 3） | 已提前落地的只有静态部分：`E0704`（投递入口推导集拦截）、`E0713` 有 `run` 语料；`async` 门禁中 |
| next/03 GC | 候选 | 未实现（`S2.4`～`S2.7`） | 门禁中 |
| next/04 Arena | 候选 | 未实现（`S2.3`，下一片） | 门禁中；`E0321`～`E0334` 全是 `gap` |
| next/05 Handle 与运行期借用 | 候选 | 已实现（`S2.2` 带已知项准出） | 已知项：`D159`、`D160`（`S2.3` 第 0 步）、`D154`、`D153` 等。卷升现行要等阶段 2 复验 `S2.8` |
| next/06 域际边界 | 草案 | 未实现（`S4.1`） | `raw` 门禁中 |
| next/07 栈动态分配 | 候选 | 已实现（`S2.1` / `S2.1b`） | 升现行要等 `S2.8` |
| next/08 诊断登记 | 现行 | 见 §3 | — |
| next/09 属性登记 | 现行 | 现行属性已实现（`@safe`、`@operator`、`@builtin` 等）；5 个 vnext 属性门禁中 | `@tls`、`@dynamic`、`@non_suspendable`、`@repr` 等 |
| next/10 内建登记 | 现行 | 现行条目 194 条已实现（`builtin-check` 双路生成） | vnext 条目 13 条，随各卷 |

## 3. 诊断码（next/08 × `spec_corpus`）

| 类别 | 个数 | 码 |
| :-- | --: | :-- |
| 现行，有 `run` 语料（已实现） | 88 | `E0101`、`E0102`、`E0103`、`E0105`、`E0106`、`E0107`、`E0108`、`E0109`、`E0110`、`E0111`、`E0112`、`E0113`、`E0201`、`E0202`、`E0203`、`E0205`、`E0207`、`E0211`、`E0212`、`E0214`、`E0216`、`E0217`、`E0218`、`E0219`、`E0220`、`E0221`、`E0223`、`E0225`、`E0226`、`E0228`、`E0301`、`E0302`、`E0303`、`E0304`、`E0305`、`E0306`、`E0307`、`E0308`、`E0309`、`E0310`、`E0311`、`E0312`、`E0313`、`E0314`、`E0315`、`E0316`、`E0317`、`E0318`、`E0319`、`E0320`、`E0336`、`E0337`、`E0338`、`E0339`、`E0340`、`E0341`、`E0342`、`E0343`、`E0344`、`E0345`、`E0346`、`E0347`、`E0348`、`E0349`、`E0350`、`E0351`、`E0352`、`E0501`、`E0507`、`E0508`、`E0511`、`E0512`、`E0515`、`E0516`、`E0517`、`E0518`、`E0711`、`W0203`、`W0302`、`W0303`；另有 8 个多文件 / 包形态的码，语料在子目录里：`E0104`、`E0204`、`E0502`、`E0504`、`E0505`、`E0506`、`E0513`、`E0514` |
| 现行，部分 | 1 | `W0202`（`run` 与 `gap` 都有） |
| vnext，已提前实现（有 `run`） | 5 | `E0227`、`E0326`、`E0704`、`E0713`、`W0201`（随 `S2.2` 与 effect 推导落地） |
| vnext，部分 | 1 | `E0335`（`next/05` 宿主行已实现；gc / arena / 并发宿主行待做） |
| vnext，`known`（已知未修） | 1 | `E0224` |
| vnext，待实现（全是 `gap`） | 26 | `E0208`、`E0213`、`E0215`、`E0222`、`E0321`、`E0322`、`E0323`、`E0324`、`E0325`、`E0327`、`E0328`、`E0329`、`E0330`、`E0331`、`E0332`、`E0333`、`E0334`、`E0701`、`E0703`、`E0705`、`E0706`、`E0707`、`E0709`、`E0714`、`W0708`、`W0710`。分布：Arena（`E0321`～`E0334`）、GC（`E0208`、`E0213`、`E0215`）、并发（`E0222`、`E07xx`、`W0708`、`W0710`） |
| 预留 / 退役 | 8 | `E0510`（预留）；`W0301`、`E0209`、`E0503`、`E0509`、`E0708`、`E0712`、`E0905`（退役） |

`spec_corpus` 现有 1335 条：`run` 1279 条全过，`gap` 52 条（M5 33、M6 18、M2 1），`known` 4 条。

## 4. `GRAMMAR_CHECKLIST.md` 为什么没更新

1. **后 7 列从没有数据来源。**
   - `compiler/src/grammar/ebnf_sync.ts` 第 728 行把 Printer / Desugar / TypeCheck / Ownership / Codegen / 正反例 / 验证 7 列写死为 `⬜`。
   - 文件头写着“其余列保持 ⬜，随 C2+ 切片回填”，但从 C2 起各切片都没有、也不能回填：它是生成物，禁止手改，而生成器里没有这些列的证据输入。
   - 真正在更新的只有 Lexer、Parser 两列（Parser 由特性模块的 `covers` 加 `coverage_table` 正例推出）。
2. **“部分 deferred”说明照抄 next/00 附录 A 的 EBNF 注释，而这些注释过时了**（`D162`）：
   - `RefCtor`：“heap 为 MVP，gc/raw/arena/handle/borrow/shared deferred”。实际 `handle` / `borrow` 已在 `S2.2-1` 放开。
   - `BaseType`：“heap 以外的 RefCtor / heap dyn / heap fn / dyn 两态 deferred”。实际 `dyn`、`heap dyn`、`heap fn` 已在 `S1.3` 放开。
   - `NewHead`：“gc / shared / handle / arena deferred”。实际 `new handle` 已放开。
   - 正文也有同类陈述：关键字一节（第 56 行）把 `dyn` 列为 deferred 关键字；§6 闭包表把 `heap fn` / `[own]` 捕获标为 deferred。
3. **tier 列按产生式整体记**，部分放开的产生式（`RefCtor`、`NewHead`）看不出哪些分支已放开。

**建议（待你定）：** 把清单改成按证据生成，不再留手填列。

- **每个产生式的列：**
  - Parser：现状；
  - **门禁**：从 `gate` 规则表读，按分支列出仍门禁的形态；
  - **检查器**：有接受该节点的 `spec_corpus` `run` 正例，且有拒绝反例；
  - **`jrt`**：有该节点的 `run` 正例在 `jrt` 上执行通过；
  - **C99**：暂记“—”。
  - 数据由生成器扫描语料的 AST 节点种类得出。Printer / Desugar 两列没有独立意义，建议删掉。
- **“部分 deferred”说明改为由门禁规则生成**，不再抄 EBNF 注释。next/00 的过时注释与正文另做一次规范文字修订（`D162`）：它是文法真值源，要 `grammar-sync`，并跑四个 `*-check`。
- 两件事可以合成一张小单，排在 `S2.3` 第 0 步之后。

## 5. 清点中发现的问题（已登记台账）

| ID | 级别 | 问题 |
| :-- | :-- | :-- |
| `D161` | Minor | `i128` / `u128` / `f16` 没有门禁：`fn h(a: u128, b: i128)`、`fn g(a: f16)` 零诊断通过；`val x: i128 = 1` 报 `E0345`（“int 字面量不能进入 i128 位置”），文案误导。core/01 §1 写“移出 MVP”，next/00 附录 A 注 deferred。门禁规则表里没有 `ScalarType` 的规则：它是“部分 deferred”的 mvp 产生式，`validateGateRules` 只检查 vnext 产生式，所以漏掉了。建议按 deferred 统一报 `E0109` |
| `D162` | Minor | next/00 的 deferred 状态陈述过时（§4 第 2 条），连带 `GRAMMAR_CHECKLIST` 的“部分 deferred”说明 |
| `D163` | Minor（工具） | `GRAMMAR_CHECKLIST` 后 7 列写死 ⬜，没有证据来源（§4 第 1 条） |
