# T-20261211-p41-and-fv-mvp-review：`P-41 v1`（用户级渐进形式化验证）与 `Phase 1 MVP` 验证器工程架构联合独立红队评审

- **来自 / 交给：** agy-design（提案与架构草案起草）→ `claude-acceptance`（`opus-high`，独立红队评审，非作者）
- **处理的台账：** 无
- **执行模式：** 手动独立评审单（严守 `AGENTS.md` §3 铁律 3：不改现行规范卷、四大真值源生成物、编译器源码或语料；在两份评审对象文末分别追加独立红队评审附录，并补齐本单末尾“完成情况汇总”）。
- **分支和起点：** 从当前 `develop` 创建独立 worktree 分支 `T-20261211-p41-and-fv-mvp-review`，评审完成后本地提交待用户审阅拍板。
- **评审对象（`v0.3` 穿插新开发线 `P-41` Phase 1 MVP 双文联审）：**
  1. **[`P-41 v1`（用户级渐进形式化验证提案）](../design/specs/proposal/user_formal_verification_proposal.md)**（核验语言表面语法、上下文关键字零污染、`Tier V-Core` 边界、与 `R04 §5.3` / `R05 §2.2` / `R14` / `R15` / `R16` 对齐、B1–B4 基线复测及 `P41-Q1`～`Q8`）；
  2. **[`formal_verifier_mvp_design.md v1`（`P-41` Phase 1 MVP 工程架构与详细设计）](../design/tools/formal_verifier_mvp_design.md)**（核验 `compiler/src/fv/` 分层、VIR 数据模型、`mut` 纯函数化、切片与透明泛型 `Elem_T` 建模、向零截断除法 `jn_tdiv`/`jn_trem`、循环四步剪切与 `break`/`continue`/`return` 健全性、被动化 SSA 线性 VCGen、Z3 驱动与 `BoundsProver` 职责边界、四切片拆分 `FV-1`～`FV-4` 及 `MVP-Q1`～`Q5`）。
- **规范变更 SOP 依据：** [`spec_change_sop.md`](../rules/spec_change_sop.md) §3 第 2 步（按 **Blocker / Major / Minor** 分级，给出每项待裁定问题独立建议并补列任何遗漏的待裁定项）。

---

## 1. 必读

- 评审对象两份文档：
  - [`docs/design/specs/proposal/user_formal_verification_proposal.md`](../design/specs/proposal/user_formal_verification_proposal.md)（`P-41 v1`）
  - [`docs/design/tools/formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md)（`Phase 1 MVP` 架构设计 `v1`）
- 同级工具链设计与参考规范：
  - [`docs/design/tools/formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md)
  - [`docs/design/tools/compiler_query_and_audit_design.md`](../design/tools/compiler_query_and_audit_design.md)
  - [`R01`](../design/specs/reference/01_declarations_expressions_and_control_flow.md)、[`R02`](../design/specs/reference/02_type_system.md)、[`R04 §5.3`](../design/specs/reference/04_errors_and_effects.md#53-uncheck-免检围栏mask-unsafe-与朴素-boundsprover)、[`R05 §2.2`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证)、[`R08`](../design/specs/reference/08_ownership_and_borrowing.md)、[`R09`](../design/specs/reference/09_views_and_origin.md)、[`R14`](../design/specs/reference/14_grammar_reference.md)–[`R16`](../design/specs/reference/16_attributes_registry.md)
- 现行编译器只读对照：
  - `compiler/src/verify/bounds_prover.ts`、`compiler/src/core/ast.ts`、`compiler/src/frontend/{lexer,rd_parser,surface_ast,ast_printer}.ts`、`compiler/tools/lower_import_guard.ts`、`tools/formal_check.ts`

---

## 2. 重点红队攻击面（请逐项挑刺、绝不放水）

### 2.1 健全性（Soundness）攻击面（最优先！）

1. **向零截断除法 `jn_tdiv` / `jn_trem` 与整数溢出边界**：
   - 核验 `formal_verifier_mvp_design.md` §5.2 给出的 `jn_tdiv` / `jn_trem` SMT-LIB2 公式对四象限（`a>0/b>0`, `a<0/b>0`, `a>0/b<0`, `a<0/b<0`, `a==0`, 整除 vs 非整除）与 Jenny 现行 `jrt` / C99 `/`、`%` 是否 100% 等价；
   - 核验有符号整数 `MIN / -1`、`MIN % -1`、`-MIN`、窄化 `as<U>` 截断语义（特别是 `i64` 转 `u8`、负数转无符号）与现行 `R02` / `jrt` / C99 是否一致，有无遗漏溢出点或误报点；
   - 核验 `P-42` 硬件算术原语（`wrapping_*`/`saturating_*`/`checked_*`/`overflowing_*`/`unsigned_abs`）在 `Int` 档与 `BitVec` 档的数学建模是否健全。
2. **循环剪切（`loop_cut.ts`）与 `for` / `break` / `continue` / `return` / 嵌套循环**：
   - 核验 §4.1 `for i in lo..=hi` 当 `hi == i64.MAX` / `isize.MAX` 时的去糖建模，是否会误报 `i + 1` 溢出或漏检死循环；
   - 核验循环条件 `cond` 本身含短路 `&&`/`||` 及潜在越界（如 `while i < s.len() && s[i] != target`）时，循环入口与循环体末尾两处的检查顺序与短路路径条件是否精确；
   - 核验嵌套循环中内层循环的 `Modifies(inner)` 是否正确并入外层 `Modifies(outer)`，以及带标签 `break`/`continue`（若 Jenny 支持）的处置（未支持则是否失败关闭）。
3. **切片视图、`split_at_mut` 与 `mut` 别名/回写建模**：
   - 核验 §3.3 对 `s.slice(start, count)` / `s.split_at_mut(mid)` 的模型：当函数内先 `val (h, t) = s.split_at_mut(mid)`、通过 `h[0] = v` 修改 `h`、之后又读 `s[0]` 或传给下一条语句时，保长度 `havoc` 是否真正 Sound 且不误伤常见标准库写法（如 `rotate_left` 的 `reverse_halves`）？
   - 核验 `s.slice(0, -1)` 这种 `R-Std-1` 主动制造越界故障的写法在 `@verify` 下如何判定（若它在不可达分支 `if chunk_size <= 0` 且函数有 `requires chunk_size > 0`，`verify` 应证毕该分支不可达！请核验被动化 SSA 路径可达性 `reach_g` 确实能证毕 `std.slice.ops.chunks_mut`！）。
4. **递归函数 `decreases` 与 `struct invariant` 边界**：
   - 核验互递归（`f` 调 `g`、`g` 调 `f`）与递归中经方法/高阶函数间接递归的检测是否失败关闭（绝不静默跳过停机检查）；
   - 核验 `struct` 字段在 `pub fn(mut self)` 中间状态暂时打破 `invariant`、中途调用 `self` 私有方法或另一 `pub` 方法时，入口 `assume(S.invariant)` 会不会制造循环论证（Unsound！）——必须明确私有方法与 `pub` 方法的 `invariant` 假设边界（对齐 `R05` 现行规则）！

### 2.2 前端文法、ASI 与现行编译器兼容性攻击面

1. **基线实测复核**：在当前最新 `develop` 上复跑 `P-41` §1.2 的 B1–B4 探针，核查现状结论是否仍准确（特别是 `develop` 自 `996afaff` 以来历经 `Ref-0`～`Ref-4b`、`Std-Found-1`～`5`、`FFI-1` 后的最新行号与诊断行为）。
2. **`invariant` / `decreases` 文法与 ASI 消歧**：
   - 核查 `while cond invariant ... { ... }`、`for x in lo..hi invariant ... { ... }`、`fn f(...) -> T requires ... ensures ... decreases ... { ... }` 在单行与多行下的 LL(1)/回溯歧义；
   - 核查 `decreases` 作上下文关键字时，表达式 `while a < decreases { ... }` 或变量 `val decreases = 1` 是否会产生解析歧义！
   - 核查 `R14 §1.4.1` 条件位抑制结构体字面量规则在 `invariant S { ... }` / `decreases ... { ... }` 与循环体 `{` 之间是否无歧义。
3. **`@verify` / `@trusted` 与 `.jni`/`.jn` 配对**：
   - 核查 `@verify` 写在 `.jni` 声明侧 vs `.jn` 实现侧（尤其是私有助手函数只存在于 `.jn` 时如何标 `@verify`！`P-41` §3.1 写了“声明属性写在 `.jni` 中、`.jn` 可省略沿用”，那 `.jn` 私有函数能不能写 `@verify`？请明确指出并给建议！）。
4. **与 `bounds_prover.ts`（`E0711`）和 `P41-Q5`/`MVP-Q3` 的真实交互**：
   - 核查 `compiler/src/verify/bounds_prover.ts` 现有结构：如果 `MVP-Q3` 选 A（`jenny check` 仍报 `E0711`，`jenny verify` 传 `deferUncheckToFv` 放行给 Z3），那包含二分中点 `uncheck(haystack)` 的真实程序用 `jenny build --backend=c99` 编译时怎么通过？是不是缺了一个“由 `jenny verify` 签发证明或 `jenny build --verified` 入口”的闭环？**这是极关键的架构闭环问题，请红队重点审查！**

### 2.3 `P41-Q1`～`Q8` 与 `MVP-Q1`～`Q5` 逐项审定

- 对 `P41-Q1`～`Q8` 与 `MVP-Q1`～`Q5` 全部 13 个待裁定项逐一给出独立评审意见（同意推荐 / 推荐另一选项 / 须先补清细则再拍板），并补列任何遗漏的待裁定项；
- 核查 `FV-1`～`FV-4` 四切片的体量拆分、依赖顺序以及与当前 `v0.3` 并发线（`P39-1`、`S3-Spin-1`、`std-bugfix-2`、`std_factory`）的零冲突边界是否可靠。

---

## 3. 交付要求

1. 在 [`docs/design/specs/proposal/user_formal_verification_proposal.md`](../design/specs/proposal/user_formal_verification_proposal.md) 文末追加 `## 附录 A：独立红队评审（claude-acceptance，2026-12-11）`；
2. 在 [`docs/design/tools/formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md) 文末追加 `## 附录 A：独立红队评审（claude-acceptance，2026-12-11）`；
3. 若复测基线探针产生只读探针脚本，放于 `docs/tests/2026-12-11_p41_fv_mvp_review_probes/` 并在评审附录中链接；
4. 运行 `node compiler/tools/docs_audit.ts` 与 `node compiler/tools/spec_audit.ts` 确认零失效链接；
5. 在本文末补齐“完成情况汇总”，并在独立评审分支本地提交（不推送，等用户审阅与拍板）。

---

## 完成情况汇总

- **执行方**：`claude-acceptance`（2026-12-11，独立 worktree 分支 `T-20261211-p41-and-fv-mvp-review`，基线 `develop` @ `f1aef1080`）
- **交付**：
  1. [`P-41` 附录 A](../design/specs/proposal/user_formal_verification_proposal.md)：**需修订后再拍板**，Blocker 1 / Major 6 / Minor 6（2026-12-12 修订后），`P41-Q1`～`Q8` 逐项意见，补列 `P41-Q9`～`Q13`；
  2. [`formal_verifier_mvp_design.md` 附录 A](../design/tools/formal_verifier_mvp_design.md)：**需修订后再拍板**，Blocker 3 / Major 10 / Minor 9，`MVP-Q1`～`Q5` 逐项意见，补列 `MVP-Q6`～`Q10`，附切片拆分意见；
  3. 只读探针 [`docs/tests/2026-12-11_p41_fv_mvp_review_probes/`](../tests/2026-12-11_p41_fv_mvp_review_probes/README.md)：`run_probes.sh` 实测 22/22 PASS；
  4. 任务日志 [`docs/log/tasks/T-20261211-p41-and-fv-mvp-review.md`](../log/tasks/T-20261211-p41-and-fv-mvp-review.md)。
- **最关键的四条**：
  - **运行期检查档位（2026-12-12 修订，原 Blocker PB1 降为 Major PM6）**：用户意见——Release 关闭用户断言可以接受，内建检查是否执行交给用户在构建选项中配置。附录据此建议三档 `--runtime-checks=all|unproven|none`（默认 `all`），列为 `P41-Q13`，`P41-Q8` 意见同步改写；这是对现行 L0“内建检查始终执行”承诺的修改，须走提案；
  - **`uncheck` 闭环**：`P41-Q5` / `MVP-Q3` 下 `uncheck` 版二分查找永远无法构建 → Phase 1 不移交 `uncheck`，Phase 2 定义证明凭证（`P41-Q9`）；
  - **视图别名**：经 `slice_mut` 子视图写入对父切片可见（`x10` 实测）→ VIR 须用“根 + 偏移”视图描述符；
  - **struct invariant**：私有方法入口不能假设 invariant（`x13` 实测中途调用返回 -4）。
- **范围内未做**：本机没有 z3，所有求解器行为（判定性、耗时、`rlimit`）都是推导，没有实测。
- **审计**：`node compiler/tools/docs_audit.ts` 失效链接 0 个（288 个文件），退出码 `0`；`node compiler/tools/spec_audit.ts` 退出码 `0`，`D1` / `D2` 为 0，列出项只在 `candidate/` 两卷（既有，与本单无关）。
- **2026-12-12 修订（提交见下一次 `claude-acceptance` 提交）**：按用户意见把 P-41 PB1 降为 Major 并改写为 PM6，新增 `P41-Q13`；MVP 附录 MB2 / MB3 / MM10 的相关引用同步改写，MVP 严重度计数不变。
- **待用户决定**：
  - 两文按附录修订后是否安排定点复核；
  - 既有偏差“解析器接受同一行无 `;` 的两条语句”（`x17`）：2026-12-12 经用户同意登记为 [`D466`](../ledger/compiler.md#d466)，待裁定口径（A 严格报错 / B 放宽正文；`R14` 附录 A `Block` 不含分隔记号，正文与 EBNF 自相矛盾）。

---

## v2 修订闭环汇总（agy-design，2026-12-12）

- **执行方**：`agy-design`（在评审分支 `T-20261211-p41-and-fv-mvp-review` 上逐项闭环附录 A 全部发现，**原样逐字保留两份文档附录 A，零字节修改**）。
- **修订交付**：
  1. [`docs/design/specs/proposal/user_formal_verification_proposal.md`](../design/specs/proposal/user_formal_verification_proposal.md) 升版至 **`v2`**：全部关闭 `PB2`、`PM1`～`PM6`、`PMi1`～`PMi6`（补齐 `P41-Q9`～`Q13`、`==>` 优先级落第 14 级且赋值移至第 15 级、三档验证级别与组合原理、`--runtime-checks=all|unproven|none`、`FVM-1`～`FVM-4` 切片编号），文末追加 **附录 B：v2 修订对账表**；
  2. [`docs/design/tools/formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md) 升版至 **`v2`**：全部关闭 `MB1`～`MB3`、`MM1`～`MM10`、`Minor 1`～`9`（视图别名描述符 `(root, off, len)` 与 `S9`、`struct invariant` 仅在 `pub fn` 入口假设且 Phase 1 禁 `pub` 字段、Phase 1 脱钩 `uncheck`/`E0711`、`for` `continue` 先步进再检查与 `S10`、带标签跳出与 `??` fail-closed、短路 CFG 展开、SCC 互递归与 trait TCB、32/64 位双目标核查、`E51`/`E52` 分离、有界内联深度 4 与 `FVM-3b` 逐函数清单、`MVP-Q6`～`Q10`），文末追加 **附录 B：v2 修订对账表**。
- **审计验证**：两份文档附录 A 经脚本校验与 `HEAD` 逐字节一致；`node compiler/tools/docs_audit.ts` 失效链接 0 个（退出码 `0`）；`node compiler/tools/spec_audit.ts` `D1=0` / `D2=0`（退出码 `0`）。
- **下一步**：待用户审阅/推送后，可交由 `claude-acceptance` 做第二轮定点复核，随后请用户对 `P41-Q1`～`Q13` 与 `MVP-Q1`～`Q10` 整案拍板。

---

## 第二轮定点复核汇总（claude-acceptance，2026-12-12）

- **结论**：两文 `v2` 已闭环附录 A 的全部 Blocker 与 Major，**可提交用户拍板** `P41-Q1`～`Q13` 与 `MVP-Q1`～`Q10`。
- **交付**：
  1. P-41 [附录 C](../design/specs/proposal/user_formal_verification_proposal.md#附录-c第二轮定点复核claude-acceptance2026-12-12)：残留 Minor 5 条（PC1～PC5：§6 ASI 行与解析器方案矛盾、§4.2 “绝不内联”与 `MVP-Q8` 矛盾、§4.5 缓存键漏字长 `P`、`==>` 与 `catch` 相对位置、§5 基线号）；
  2. MVP [附录 C](../design/tools/formal_verifier_mvp_design.md#附录-c第二轮定点复核claude-acceptance2026-12-12)：残留 Minor 4 条与笔误 1 条（MC1～MC5）；其中 **MC1 切片故障归类**（`start + len` 越界应报 `INDEX_OUT_OF_BOUNDS`，`x19` 实测）与 **MC4 `FVM-2` 标尺用到后续切片能力**须在 `FVM-2` 开工前改；
  3. 探针新增 `x18`（`mut` 与只读同根实参被 `E0106` 拒）、`x19`（切片故障分类）；`develop` @ `0422c8b2d` 与 `f1aef1080` 均 24/24 PASS。
- **两文附录 A 未改动**（与 `1be9dfc83` 逐字比对一致）；正文未改，只追加附录 C。
- **待用户决定**：对两文待裁定项拍板；残留 Minor 是否由 `agy-design` 在定稿时一并修（建议是，不需要再复核）。

---

## 整案拍板与定稿收口汇总（agy-design，2026-12-12）

- **用户拍板结论（2026-12-12）**：
  1. [`P-41 v2.1`](../design/specs/proposal/user_formal_verification_proposal.md) `P41-Q1`～`Q13` 整案按推荐 **A** 拍板，并明确两项补充细化：
     - **`P41-Q13`**：三档 `--runtime-checks=all|unproven|none`（默认 `all`）按推荐拍板，**域内存安全检查（Arena / Handle 存活与代际校验）另设独立配置档位**，与 `--runtime-checks` 解耦，绝不随 `none` 档隐式关闭；
     - **`P41-Q9`**：Phase 2 离线消检凭证采用双轨合法来源——① 本地 `jenny verify` 凭证（`.jenny-cache/fv/`）；② **官方仓库（或 `Tapestry.toml` 显式配置公钥的受信私有仓库）入库时丢弃作者上传凭证、独立重跑 32/64 位双字长 `jenny verify` 并数字签名后随包分发的离线凭证**（下游验签+指纹匹配即可免装 Z3、免重验直接复用，并透传 `@trusted` 清单至 `--tcb-report`）；无签名随包 JSON 失败关闭；声明性审计报告可选随包但不作消检信任根；
  2. [`formal_verifier_mvp_design.md v2.1`](../design/tools/formal_verifier_mvp_design.md) `MVP-Q1`～`Q10` 全部按推荐 **A** 整案拍板；
  3. 既有偏差 [`D466`](../ledger/compiler.md#d466) 裁定选 **A（严格报 `E0105`）**，台账状态已更新为“开放（已裁定选 A）”。
- **Minor 定稿修清（10/10）**：按复核方附录 C 建议，一次性修清 `PC1`～`PC5` 与 `MC1`～`MC5`（含 `FVM-2` 开工前必改项 `MC1` 切片故障归类与 `MC4` 切片验收标尺拆分），两文均追加 **附录 D：整案拍板与定稿修订记录**，**附录 A、B、C 原样逐字零改动**。
- **审计**：`node compiler/tools/docs_audit.ts` 失效链接 0 个（退出码 `0`）；`node compiler/tools/spec_audit.ts` `D1=0`/`D2=0`（退出码 `0`）。本评审单完整闭环，可合入 `develop` 并按车道 B 队列排期起草 `FVM-1`。
