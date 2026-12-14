# T-20261126-d267-d268-closure-prop-assert：`D267` 闭包体 `expr?` 语句崩溃 + `D268` 用户 `fn assert` 被 `jrt` 改调内建

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261126-s2-3-3-arena-closeout` 第 1 单，无依赖。与 `B-20261125-s2-wave1b` 第 3 单并行（用户 2026-11-26 确认）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261126-d267-d268-closure-prop-assert`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 本单不走 `STEP0_IMPL`（`step0_required: false`），但两项都要**先在任务日志里写根因定位和正交扫描结果，再写用例跑红，最后改代码**（铁律 4）。
- **规范变更级别：**
  - `D267`：不改规范，按现行条文修编译器。
  - `D268`：**B 级（规则漏写），用户 2026-11-26 已裁定**，按[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步在本单同批落地：surface/02 §2 测试区补充规则补一句（见下文），编译器与语料同批切换。不涉及诊断码与生成物。
- **两项根因无关**，放一单只是因为都小、都挡 `S2.3-3`（`D267` 让 P-35 T12b 的回调写法写不成过检程序；`D268` 牵涉 Arena 检查消除的 `PURE_FREE_FNS` 白名单）。两项各自一次 `fix` 提交。

## 1. `D267`：闭包体内以 `expr?` 作语句时检查器内部崩溃

- **台账：** [`D267`](../ledger/compiler.md#d267)（Minor，内部崩溃，失败关闭；基线既有）。
- **现象：** `val cb = fn() -> void ! ArenaError { may_fail(1)? }` 让 `jenny check` 抛 `TyCoverageError`（“decl_check 未报错，但 1 个值位置的表达式没有类型（`PropagateExpr`）”）；同样的语句写在普通函数体里零诊断。探针：[`s6_closure_propagate.jn`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/s6_closure_propagate.jn)（崩溃）、对照 [`s7_fn_propagate.jn`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/s7_fn_propagate.jn)（零诊断）。
- **要做：**
  1. **根因定位：** 找出闭包体语句位的 `PropagateExpr` 为什么没有定型 / 没回写 `ty`，与函数体的处理差在哪一处。写进日志，附文件与函数名。
  2. **正交扫描（实施 SOP §5 G2，一个分支一个文件）：** 语句位表达式种类（`expr?`、`catch`、调用、`if` / `match` 表达式作语句、块）× 闭包形态（栈闭包 `fn[...]`、`new heap fn`、嵌套闭包、闭包作实参直接传入）× 有无错误域（`! E`、`!`、无）。逐格记“起点崩溃 / 误报 / 正常”。同一根因的格一起修；根因不同的另登台账，不顺手修。
  3. **根本修复：** 闭包体语句位与函数体走同一个定型入口，不在崩溃点补 `ty`。
  4. **语料：** 闭包体 `expr?` 语句正例（`jrt` 真跑，错误经 `?` 传出闭包、再由调用方处理）；扫描里起点崩溃的格各一条。放在 `?` 传播相关码的近邻正例目录，按语料目录约定选。
  5. **连带：** `compiler/tools/arena_elide_diff.ts` 的 `CHECK_EXEMPTIONS` 现在唯一一条例外 `t12b_base_default_same` 就是因 `D267` 豁免的。修好后它会被 `verifyCheckGate` 判为“例外表里已过检的过期条目”，`E41` 转红——这是预期，把这条例外删掉，例外表清空后 `E41` 应全绿。日志写明。
- **撤回变异：** 撤回修复，正例与扫描格转红（`TyCoverageError`），`E41` 的 `t12b_base_default_same` 过检守卫转红。

## 2. `D268`：用户自定义 `fn assert` 被 `jrt` 静默改调内建断言

- **台账：** [`D268`](../ledger/compiler.md#d268)（Minor，参考执行与检查器不一致）。
- **用户裁定（2026-11-26）：** `assert` 不做全局内建，不抢占用户名字。
  - surface/02 §2 已写明 `assert(c)` 只是**测试区内建**，`jenny_decl` 区与 `.jn` 中没有这个名字。所以 `.jn` 里用户定义的 `fn assert` 是普通函数，调用它必须执行用户函数体。
  - **测试区里有用户声明的同名 `assert` 可见时，按用户声明解析，内建让位**（由“不抢占用户名字”推出，用户已确认按此起草）。
- **现象：** [`s5_assert_dispatch.jn`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/s5_assert_dispatch.jn)：用户 `fn assert` 体内越界下标，`run` 却是 `pass`；同体改名后（[`s5b_control.jn`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/s5b_control.jn)）报 `INDEX_OUT_OF_BOUNDS`。原因：`backend/js/gen.ts` 对“非局部绑定、名为 `assert` 的 `IdentExpr`”一律发 `rt.assertTrue`，不看名字决议到谁。`backend/js/arena_elide.ts` 的 `PURE_FREE_FNS` 白名单按同一口径把 `assert` 当纯内建（探针 [`h12_user_assert_cb.jn`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/h12_user_assert_cb.jn)）。
- **要做：**
  1. **规范（同批）：** surface/02 §2“测试区补充规则”的 `assert(c)` 一条末尾补一句，意思是：`assert` 不是保留名，测试区里若有用户声明的同名 `assert` 可见，按用户声明解析，内建让位（用户 2026-11-26 裁定，台账 `D268`）。措辞按规范卷文风写，不新增诊断码。
  2. **单一判定：** “这个调用是否是测试区内建 `assert`”只在一处判定（按名字决议结果：只有在测试区、且该名字没有决议到任何用户声明时才是内建）。生成器与 `arena_elide.ts` 的 `PURE_FREE_FNS` 都读这一处，不各写一份名字比较。判定放在后端可用的中立位置，**后端不得 import `verify/`**（独立性护栏）。
  3. **检查器：** 不对用户定义的 `assert` 报 `E0317`（现状已如此，补正例守住）。核对检查器对测试区 `assert(c)` 的 `bool` 参数检查：用户 `assert` 遮蔽时，按用户函数签名检查实参，不再套内建规则。
  4. **语料与测试：**
     - `.jn` 里用户 `fn assert` 被调用：`run` 级断言用户函数体执行（副作用或故障可见，如 `s5` 应报 `INDEX_OUT_OF_BOUNDS`）；
     - 测试区里用户 `assert` 遮蔽内建（`.jni` 声明 `pub fn assert`、`jenny_test` 区调用）：执行的是用户函数；
     - 测试区没有用户声明时内建 `assert` 照旧（既有语料应已覆盖，核对后在日志写出处）；
     - Arena 检查消除：用户 `assert` 内含回调 / 写操作时不得当纯函数消除（`E41` 补一条开 / 关消除差分用例，参照 `h12`）。
- **撤回变异：** ① 生成器退回按名字发 `rt.assertTrue`，`s5` 同构正例转红；② `PURE_FREE_FNS` 退回按名字白名单，`E41` 新用例转红。

## 必读

- 台账卡片 `D267`、`D268`；[2b 验收报告](../tests/2026-11-25_s2_3_2b_arena_elide_diff_acceptance.md) §6；
- surface/02 §2（测试区补充规则）；next/00 中 `?` 传播与闭包定型的条文；
- [实施 SOP](../rules/implementation_sop.md) §4.1（修法性质）、§4.2、§5（G2 一个分支一个文件）；[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步。

## 不做什么

- 不碰 `S2.3-3` 的范围（矩阵、fuzz、35 号翻转、`gated` 清零）。
- 扫描里发现与 `D267` 根因不同的问题，登记台账，不顺手修。
- 不改诊断码、文法与生成物；不改 `jrt` 的 Arena 运行期语义与消除判定器的两类前提。

## 需要停下来问（`NEED_HUMAN`）

- `D267` 的根本修法需要重构闭包定型的主流程（不只是让闭包体走同一入口）；
- 测试区名字决议现状无法区分“用户声明的 `assert`”与内建（需要改名字解析结构）；
- 规范别处有与本裁定相反的写法。

## 完成标准

1. `s6` 同构正例零诊断且 `jrt` 跑通；正交扫描各格结论写进日志；`E41` 例外表清空且全绿。
2. `s5` 同构正例 `run` 报 `INDEX_OUT_OF_BOUNDS`；测试区遮蔽用例执行用户函数；`E41` 新增差分用例开 / 关一致。
3. 上述撤回变异各自转红，结果写进日志。
4. 门禁：四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261126-d267-d268-closure-prop-assert --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0。
5. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明；`impact_scan` 新增拒绝 0、新增接受只来自 `D267` 同根因的格，逐条说明。
6. 台账：`D267`、`D268` 卡片状态轨迹末尾追加 `→ **已修，待独立验收**`，总览行状态改“待验收”；新发现另登。
7. 文档闭环：任务日志 `docs/log/tasks/T-20261126-d267-d268-closure-prop-assert.md` 含“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261126-d267-d268-closure-prop-assert`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261126-d267-d268-closure-prop-assert` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实现提交**：
  - `D267`：`7d24faf6`（`compiler/src/verify/decl_check/check.ts` 块体闭包改走 `blockLits(dc, e.body, null, cenv)`、清空 `E41` `CHECK_EXEMPTIONS`、补 10 条正交语料 `E0345-P85`～`P93` 与 `W0305-N3`）；
  - `D268`：`67926ef4`（新增中立判定 `compiler/src/core/builtin_assert.ts:isBuiltinAssertCall` 归口 `gen.ts` / `arena_elide.ts` / `call_sig.ts` / `check.ts`，补齐 `resolve/stamp_package.ts` `stampInputs` 同文件 `.jni` 围栏配对，落地 `surface/02 §2` 遮蔽让位条文，补 `E0317-P8`/`P9`、`exec_tests.ts` 3 项、`jrt_tests.ts` 导入守卫与 `E41` `d268_user_assert_cb_kill`）。
- **用户决策落地**：按决策 Q1 选 A，保留 `.jn` 无声明裸 `assert(c)` 的历史驱动测试兼容并新登记清债台账 `D269`；台账 `D267`、`D268` 已推进至“待验收”。
- **提交态验证实测**：导出副本 `regress.ts` 41/41 通过（`E16` 2122 条 `run 2093/2093`，`E18` 94、`E19` `tsc` 0 错误、`E20` 93、`E41` 74 例对抗 52/52 过检例外 0），`regress.ts --catalog` 309/309 一致，4 项 `*-check` 全过，`docs_audit` 失效链接 0，`fuzz.ts` 种子 `202611261`（2382 变异体）健全性缺陷 0/0，`impact_scan` 新增拒绝 0、新增接受 1（仅 `s6_closure_propagate.jn`），`patch_census` 全 7 项增减均为 0，3 刀撤回变异（M1/M2/M3）全部转红。详细实测见 [任务日志](../log/tasks/T-20261126-d267-d268-closure-prop-assert.md)。

---

## 人工决策记录（Q1：D267 已定位单行根本修法，但 D268“仅测试区识别内建 assert”要求与现有 272 个 .jn 语料/测试文）

- **选择：** A（（推荐）单一判定按“非局部且未决议到任何用户声明（declKey === undefined）”识别内建 assert，暂保留 .jn 驱动内建兼容并登记后续清债台账）；动作：resume（→ IMPLEMENTING）
- **说明：** 好的
- **拍板人与时间：** human，2026-11-26 02:18:50 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q1.md`

---

## 验收结论

- **结论：** 退回返工
- **Agent 和时间：** claude-acceptance，2026-11-25（由编排器按回执补写）
- **依据：** 主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断）：主控新种子 775151000 的差分模糊在导出副本上发现健全性缺陷：内存 0 / 类型 1。请先定位根因并自主判断：根因清晰且属本单可修就直接修复并自检重验；若属规范空白、既有缺陷或需调整架构，请返回 NEED_HUMAN 并附完整 human_gate 交用户裁定。
验收对象提交：a8a8d26f（相对 merge-base dc451210，改动 30 个文件）
- regress --full：通过 41/41
- regress --catalog：一致
- patch_census：| 合计 | 51 | 21 | 6 | 301 | 106 | 38 | 9 |
- impact_scan：可比文件 4876 个；预测清单之外的变化 0 处（预测来源：任务日志 impact-predict 代码块）
- 新种子 fuzz：种子 775151000，退出码 1，健全性缺陷 0（内存）/ 1（类型），R5b 不可达语句变多 0
- probes_script：无
- fuzz 缺陷详情（种子 775151000，--show 3，含最小化程序）：
```
❌ 类型健全性缺陷 #1：种子 E0207/E0207-P24，变异「借用类型（borrow(mut)）」：jrt：borrow 位置收到 rec，不是 guard @case.jn:7:5
--- 最小化后 ---
module case

import case.ext

pub fn ok() -> i64 {
    val buf: String = String.from_str("hello")
    val h: borrow(mut) ext.Holder = ext.Holder { s: buf.as_str() }
    val v1: str = ext.ext_dyn(h)
    val v2: str = ext.ext_gen(h)
    return v1.len() + v2.len()
}
```
- regress --full 分项（主控实测，核对实施方单项数字时直接采用）：
  · E1 文法真值源 ✅ grammar-check：四方一致（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物），注册表 covers 校验通过，零漂移。
  · E2 诊断登记 ✅ diag-check：注册表 137 码 / 28 别名 / 24 panic 名，生成物、编译器与规范引用一致。
  · E3 属性登记 ✅ attr-check：登记表 11 个属性，生成物与规范引用一致。
  · E4 C1 门禁 ✅ 8 个准出用例全部通过。
  · E5 文法自检 ✅ 17 个自检用例全部通过。
  · E6 词法 ✅ 28 个自检用例全部通过。
  · E7 命名基线 ✅ 7 个自检用例全部通过。
  · E8 解析 ✅ 33 个自检用例全部通过。
  · E9 语义 ✅ ok 52 - FC-10 Checker 可变成员字段都已归入“回滚点覆盖 / 明确无需回滚”
  · E10 M1 准出门禁 ✅ 6 passed
  · E11 诊断格式 ✅ 21 项全部通过
  · E12 表面基线 ✅ 24 个自检用例全部通过。
  · E13 seed_10 ✅ 20 / 20 退出码 0
  · E14 K0 公理语料 ✅ 共 74 条：run 37/37 通过；gap 3 条（待组件 3，已命中 0，误报 0）；parse 34 条（解析通过 34）。
  · E15 规范审计 ✅ 220 条（D1 22、D2 0、D3 20、D3f 35、D4 68、D5 75）
  · E16 规范语料 ✅ 共 2122 条：run 2093/2093 通过；gap 25 条（待实现 25，已命中 0，误报 0）；known 4 条（未修 4，已修 0）。
  · E17 M2 准出门禁 ✅ 5 passed
  · E18 参考执行运行时 ✅ 94 passed
  · E19 类型检查 ✅ tsc 0 错误
  · E20 参考执行 ✅ 93 passed
  · E21 参考执行·所有权 ✅ 15 passed
  · E22 参考执行·视图与闭包 ✅ 17 passed
  · E23 参考执行·差分 ✅ 差分：接受且干净 450；接受但未验证 187；健全性缺陷 0（内存）/ 0（类型）；已知缺口 0；拒绝且违例 245；拒绝且 illtyped 243（类型层，单列）；疑似误拒 149（内存规则）；内存规则拒绝但未验证 80；非内存规则拒绝 742（不参与差分）。
  · E24 差分模糊 ✅ 差分：接受 152（干净 105，未验证 47，健全性缺陷 0（内存）/ 0（类型））；拒绝 646（违例 80，illtyped 180，内存规则拒绝且无违例 60，内存规则拒绝但未验证 58，非内存规则 268）；疑似误拒率 52.2%（60 / 115）。
  · E25 谓词封闭表 ✅ 22 个测试全部通过
  · E26 内建登记 ✅ builtin-check：真值蓝图 56 类 / 3 错误 / 50 常量 / 352 方法，builtins.gen.ts、builtins_ast.gen.ts 与 next/10 汇总表全部一致。
  · E27 健全性矩阵·视图逃逸 ✅ E27 视图逃逸矩阵：1169 组合（接受 376、拒绝但码不符 0、显式跳过 0）；异常 0，其中已登记 0、新发现 0、名单内已修 0
  · E28 健全性矩阵·类型 ✅ r14/Z7 parse
  · E29 健全性矩阵·规则 ✅ E29 规则矩阵：849 组合（接受 310、拒绝但码不符 0、显式跳过 0）；异常 0，其中已登记 0、新发现 0、名单内已修 0
  · E30 Core 去糖 ✅ 8 passed
  · E31 带类型 Core ✅ 21 passed
  · E32 转换网格 v2 ✅ 3143 格：正向 2483/2483，负向 660/660
  · E33 R15 探针按期望打分 ✅ 探针 14 个文件，计分 1145 条：符合 1145（含豁免 16），不符 0；未计 48 条
  · E34 能力缺口门禁 ✅ 能力缺口门禁：2206 个单元，接受 637；被接受单元里的 capability 跳过 0 次；登记 0 条，新发现 0，名单内已修 0；门禁内跳过按归属切片 S2.3–S4.1 4、S3.4 36，缺归属 0。
  · E35 语法自检（禁用写法与结构良构） ✅ 65 passed
  · E36 typeOf 写入冲突 ✅ typeOf 写入冲突门禁：6707 个单元，typeOf 求值 569318 次；同一节点非空结果互不相同（冲突）0 个；时而推不出、时而推得出 4764 个（只公开不设门禁：IdentExpr 4659、CallExpr 56、FieldExpr 48、IndexExpr 1）。
  · E37 模块级状态登记守卫 ✅ 状态登记守卫：扫描 15 项模块级状态，登记 15 项（复位 12、豁免 3），一致；扫描规则自检通过。
  · E38 检查耗时守卫 ✅ 检查耗时守卫：3 个探针全部在阈值内
  · E39 算符 / 方法成对同构矩阵 ✅ 算符 / 方法成对同构矩阵：71 格（同构 68、预期分歧 3）；已登记差异 0 格；不符 0
  · E40 约束展开唯一入口守卫 ✅ bound_entry_guard：扫描 46 个文件，0 处未登记绕过（豁免 3 项，命中 6 行）。
  · E41 Arena 检查消除差分对抗 ✅ 通过：74 例（对抗 52 [check 过检 52 / 例外 0] + 语料正例 22）分歧 0，访问点 141，消除 ① 30 / ② 12，站点碰撞 0；变异自验 E-M1 抓 8 例、E-M2 抓 17 例、E-M3 抓 13 例、E-M4 抓 4 例；CLI 开关通过
  · E16x 语料交叉校验（--full） ✅ cross-check：2122 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）差异 0，耗时 12.7 秒。不含逐条起进程（加 --with-cli 才跑）。

---

## 人工决策记录（Q2：排查确认主控 fuzz 种子 775151000 报告的类型缺陷为基线既有测试框架假阳性（D253 遗漏 9 个含异茎纯）

- **选择：** A（（推荐，沿用 D253 Q2 先例）随本单补全 fuzz.ts:875 过滤条件为按模块茎去重 > 1（筛掉这 9 个含异茎纯 .jni 兄弟模块的目录种子），登记新台账 D270 后重验种子 775151000 并进验收）；动作：resume（→ IMPLEMENTING）
- **说明：** 好的
- **拍板人与时间：** human，2026-11-26 11:47:53 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q2.md`

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **返工处理**：针对主控 fuzz 种子 `775151000` 在 `E0207/E0207-P24` 上报出的 1 处假类型健全性缺陷，排查确认属 `compiler/tools/fuzz.ts:875`（`D253` 遗漏 9 个含异茎纯 `.jni` 兄弟模块的同包目录种子）导致的基线测试框架假阳性（merge-base `dc451210` 同路径 100% 复现，真实 `jenny check` 正常报 4 错，与 `D267`/`D268` 无关）。经用户决策 Q2 选 A，新增返工提交 `5a6eaabc` 将 `fuzz.ts:875` 过滤条件补全为按模块茎去重 `> 1`（保留同茎 `.jni`+`.jn` 配对种子），并新登记台账 `D270`（状态已推进至“待验收”）。
- **返工提交态验证实测（`git archive HEAD` 导出副本，`5a6eaabc`）**：
  - `node tools/regress.ts`：**41 / 41 项通过**（114.7s）；`node tools/regress.ts --catalog`：309 / 309 一致；`npm run typecheck` 0 错误；
  - `node tools/fuzz.ts --n 3000 --seed 775151000 --show 0`：语料种子 `1960`（相对 `1969` 筛出 9 个异茎纯 `.jni` 兄弟目录），变异体 `2430`（跳过 `570`），**健全性缺陷 0（内存）/ 0（类型）**，`R5b` 不可达语句变多 0；
  - 撤回变异 M4（退回仅判 `.jn` 个数 `> 1`）：种子池回到 `1969`，种子 `775151000` 立刻复现 1 处假阳性类型缺陷（`E0207/E0207-P24`）。
- 详细实测见 [任务日志](../log/tasks/T-20261126-d267-d268-closure-prop-assert.md) §8。

---

## 复核结论

- **结论：** 退回返工
- **Agent 和时间：** claude-acceptance，2026-11-26
- **报告：** [`2026-11-26_d267_d268_closure_prop_assert_acceptance_rework.md`](../tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework.md)
- **依据：** `D267` 合格：撤回后 10 条语料全部转红，留出探针 `b1`/`b2`/`b6` 基线崩溃、当前通过，`b3`/`b4` 基线与当前一致。`D270` 合格。`D268` 五维探针中，本地、成员导入、模块限定、同名异源、`jenny_decl` 公开声明遮蔽都正确。但 `stampInputs` 新加的同文件围栏段配对是双向的，导致 `jenny_test` 区的 `assert` 被写上指向 `.jn` **私有** `fn assert` 的 `declKey`。检查器认定测试区看不到私有项，按内建检查；`jrt` 却执行私有用户函数。探针 `a5e`（私有 `fn assert(x: i64)`，测试区 `assert(true)`）检查零诊断、`run case.jni` 报 `illtyped`，基线是 pass，属本单引入的类型健全性缺陷（1 处）。
- **返工条目：** R1 `stampInputs` 同文件配对改为单向（只让测试段看同文件 `jenny_decl` 段），并补 `a5e` 同构锁；R2 给 `call_sig.ts` 单一判定改动补锁（现在撤回不转红）；返工后重跑门禁。
- **台账：** 新登记 `D271`（基线既有：以 `.jn` 为入口的 `check` / `run` 不检查配对 `.jni` 测试区），不计入本单。`D267`/`D268`/`D270` 不追加已验收。

---

## 人工决策记录（Q3：第 2 轮验收仍有健全性缺陷（1 个））

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ IMPLEMENTING）
- **说明：** 继续
- **拍板人与时间：** human，2026-11-26 12:17:23 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-s2-3-3-arena-closeout/decisions/T-20261126-d267-d268-closure-prop-assert_Q3.md`

---

## 完成情况汇总（返工 2）

- **状态**：🔎 自检通过，待独立验收
- **返工处理（提交 `22813fef`）**：
  - **R1（根本修复）**：将 `compiler/src/resolve/stamp_package.ts` `stampInputs` 同物理文件 `.jni` 围栏配对改为单向（`isBlueprintTestSeg` 仅允许无 `module` 头的 `jenny_test` 段单向以同文件 `jenny_decl` 为蓝图，`jenny_decl` / `.jn` 不再反向纳入测试段），彻底阻断配对 `.jn` 私有 `fn assert` 泄漏到 `.jni` 测试区；并在 `compiler/tests/runtime/exec_tests.ts` 新增 `a5e`/`a5c` 同构锁（测试区走内建 `pass`，`.jn` 内仍调私有函数）。
  - **R2（补齐测试锁）**：新增语料 `compiler/tests/spec_corpus/E0345/E0345-P94.jn`（未装载外部导入 `import extpkg.m.{assert}` 调用 `assert(1)` 与 `assert(1, 2)`），锁死 `call_sig.ts` 与 `check.ts:1179` 经 `isBuiltinAssertCall` 判定外部成员。
  - **台账同步**：`docs/ledger/compiler.md` 在 `D268` 状态轨迹末尾追加返工 2 记录，并按复核验收报告告知 #4 将卷首连号上限由 `D270` 更新为 `D271`（对齐验收新增的 `D271`）。
- **返工 2 提交态验证实测（`git archive HEAD` 导出副本，`22813fef`）**：
  - 验收探针：`a5e_private_sig` / `a5c_paired_private_test` `check` 0 错、`run case.jni` 1/1 **pass**；`a5_paired` 仍 `fault(INDEX_OUT_OF_BOUNDS)`、`a5f_pub_sig` 仍报 `E0345`；
  - `node tools/regress.ts --full`：**41 / 41 项通过 + `E16x` 交叉校验通过**（183.7s；`E16` `run 2094/2094`、`E16x` 2123×5 差异 0、`E20` 94 passed、`E23`/`E24` 健全性缺陷 0/0、`E41` 74 例分歧 0）；
  - `node tools/regress.ts --catalog`：309 / 309 一致；
  - `node tools/fuzz.ts --n 3000 --seed 202611262 --show 0`：种子 `1961`，变异体 `2451`（跳过 `549`），**健全性缺陷 0（内存）/ 0（类型）**，`R5b` 0；
  - `impact_scan`（merge-base `dc451210` → `22813fef`）：可比 4876，相同 4875，**新增拒绝 0**，**新增接受 1**（`s6_closure_propagate.jn`），其他诊断变化 0；
  - `patch_census`（相对 `dc451210`）：全部 7 项零增长（`S=51/+0, F=21/+0, T=6/+0, R=301/+0, W=106/+0, K=38/+0, G=9/+0`）；
  - 撤回变异 **M5**（撤回 R1 退回双向配对）：`exec_tests.ts` 用例 #94 转红（`illtyped !== pass`）；撤回变异 **M6**（撤回 R2 `call_sig.ts` 退回 `c.name === "assert"`）：`spec_corpus --strict --code E0345` `E0345-P94` 转红（多 `E0345`）。
- 详细实测见 [任务日志](../log/tasks/T-20261126-d267-d268-closure-prop-assert.md) §9。

---

## 复核结论

- **结论：** 已验收
- **Agent 和时间：** claude-acceptance，2026-11-26（第 2 次复核，验收对象 `0a47a0da`）
- **报告：** [`2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2.md`](../tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework2.md)
- **依据：** 返工 R1 把 `stampInputs` 改成测试段单向配对，上一轮的 `a5e`（检查放行、`jrt` illtyped）回到 pass，`a5c` 测试区走内建，公开遮蔽（`a5`、`a5f`、`E0317-P9`）保持不变。撤回到双向配对或基线，`exec_tests` 都转红。R2 新增 `E0345-P94`，撤回 `call_sig.ts` 后转红。新增 `d4`、`d4b`、`d5` 探针打单向配对，检查器与 `jrt` 一致。主控事实：`regress` 41/41，`--catalog` 一致，`impact_scan` 预测外 0，fuzz `775151002` 0/0，补丁指标零增长。本单健全性缺陷 0。
- **台账：** `D267`、`D268`、`D270` 已追加“已验收（根本）”；`D269`、`D271` 仍开放（范围外，待排期）。
