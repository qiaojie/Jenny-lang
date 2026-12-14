# 验收报告：T-20261202-s2-8-1-audit-next07（`S2.8` 第 1 片）

- **验收线**：claude-acceptance（独立验收，编排批次 `B-20261202-s2-8-prep` 第 1 单）
- **日期**：2026-12-03
- **验收对象**：`c0f9c919`（实现 `15d47bcd`，第 0 步设计卡 `9081691a`；相对 merge-base `6f7b51f4` 改动 18 个文件）
- **交接单**：[`docs/handoff/T-20261202-s2-8-1-audit-next07.md`](../handoff/T-20261202-s2-8-1-audit-next07.md)；任务日志：[`docs/log/tasks/T-20261202-s2-8-1-audit-next07.md`](../log/tasks/T-20261202-s2-8-1-audit-next07.md)
- **报告名**：按编排提示词定为 `2026-12-02_s2_8_1_audit_next07_acceptance.md`（交接单未另指定）。
- **结论**：**已验收**（verdict `PASS_WITH_NOTES`，有告知项，无本单缺陷）

---

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 45/45 通过（42 项复用 PREFLIGHT `0e04a8c1`，`E16x` 实跑通过，2893 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计行 `67 / 27 / 9 / 277 / 125 / 41 / 10` |
| `impact_scan` | 可比文件 7382 个，预测外变化 **0**（预测：三个空清单） |
| 新种子 fuzz | 种子 `622118000`，退出码 0，健全性缺陷 0/0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |
| 分项 | E6 29、E12 31、E14 75（run 46/46）、E15 222 条（D1 22、D2 0、D3 21、D3f 33、D4 68、D5 78）、E20 160、E23 拒绝且违例 283 / 非内存 1069、E24 疑似误拒率 48.7% |

**实施方数字核对（铁律 7）**：任务日志 §4.2 与 `regression_catalog.md` §1 写入的 E6 / E12 / E14 / E15 / E20 / E23 / E24 数字与主控事实块**逐项一致**；`--catalog` 310/310 与事实块“一致”相符；`context_packer_test.ts` 64/64 我在验收 worktree 实跑复现（`总计：64 通过，0 失败`）。

---

## 2. 改动审阅与修法性质判定

| 触点 | 改动 | 判定 |
| :--- | :--- | :--- |
| `compiler/src/frontend/fence_extractor.ts` | 开围栏正则放宽为 `([^`]+?)` 余串；仅对 Jenny 围栏解析 `fragment` / `expect=` / `skip=m6`，其余令牌、重复、非法格式一律进 `unknownAttrs`；导出 `matchFenceOpen` / `matchFenceClose` | **根本**（围栏属性唯一定义处） |
| `tools/orchestrator/context_packer.ts` | 删除本地复制的围栏正则与两函数，改为 import | **根本**（消除平行副本，第 0 步核对补充授权的连带修复） |
| `compiler/tools/spec_audit.ts` | `expect=` 严格集合比对（采集顺序与 `k0_axiom_examples.ts:codesOf` 一致）、`skip=m6` 复用 `moduleGateDiags`、未闭合围栏与非法/冲突属性报 D3、每段前 `resetCompilerState()`、D5 扩口、`ZERO_DEBT_VOLUMES` 默认开启硬门禁（stderr `[ZERO_DEBT] ` 前缀、退出码 1）、CLI 严格解析（退出码 2） | **根本**；无平行表（`ZERO_DEBT_VOLUMES` 是交接单要求的受控清单本体） |
| `compiler/src/backend/js/corpus.ts` | `MEMORY_CODES` 加 `E0310` | 根本（单一集合加一项） |
| `next/07` | 6 处类 ① 陈旧标记清理、L4 `G-37` 修订注记、L2 措辞统一、M6 门禁加注、段#0 补桩升格 | 文书清理，**无新增语义** |
| 35 号 / `regression_catalog.md` / `spec_gap_ledger.md` | `A6-N4`、依据行、§5/§6 计数；catalog §1/§3；`G-05` 进展注记（未关闭） | 同步登记 |
| `s2_8_bypass_tests.ts` / `spec_audit_tests.ts` / lexer #29 | 新增测试并挂载（`exec_tests.ts`、`surface/run_tests.ts` 各仅末尾挂载） | 测试 |

**规范改动逐条核对（铁律 1、3）**：

- L4 修订注记“超上限与 `n < 0` 为可恢复级 `BAD_LENGTH`、仅 `OUT_OF_MEMORY` 致命”与 §2 第 4 条现行明文逐字对齐；附录第 3 条同步改写也只是指回 §2 第 4 条。
- §3.2 改写“非平凡或含视图元素在编译期报 `E0310` 拒绝、帧出口零逐元素析构”与 §2 第 5 条现行明文一致，删除的是与之冲突的旧口径“允许 `NeedsDrop`，机制待定”（交接单点名清理项）。
- 层级行列出 `S2.1` 已实现的条款范围（§0–§2、§3.1 第 1–3 条、§3.2、§4、§5 同步部分、§6），与原 2026-11-02 例外注记的授权范围一致；“W1/W2 全量推演”出处见 `s2_8_promotion_plan.md` §2.1 第 53 行“08 号推演 + W1/W2 + `S2.1` 已验收”。
- 段#0 补桩按第 0 步核对补充写成 `var scratch` + `fill_scratch(mut scratch, req.body)?`，与 §2 第 6 条“`var scratch` / `mut` 传参独占可写”一致；桩签名 `-> void ! ProcessError`（核对线示例为 `-> i64`，不影响语义）。
- 卷首成熟度仍为“候选”，`specs/README.md` 未动——符合“不做什么”。
- 未改 `next/05`、`next/04`、`next/03`、`next/08`。

**全仓围栏提取对照（判断放宽正则的影响面）**：我用基线与待验两版 `extractSegments` 对仓库内全部 2571 个已跟踪 `.md` / `.jni` 文件逐一比对（段的行号、种类、`fragment`、代码长度与围栏诊断），**仅 `docs/design/specs/tests/35_k0_axiom_examples.md` 一处不同**：基线 0 段 + 1 条“未闭合围栏”诊断（旧正则不认 ```` ```jenny k0 A1-P1 mode=run expect=- ```` 这种多词信息串，导致后续闭合行被错认成开启行），待验 75 段且每段带 `unknownAttrs`（`k0`、`A1-P1`、`mode=run`）。该文件不在 `spec_audit` 扫描目录，35 号由 `k0_axiom_examples.ts` 与 `corpus.ts` 自带解析器读取，不经过 `extractSegments`；`impact_scan` 预测外 0、E14 / E16 全绿也印证无外溢。见告知第 1 条。

**`spec_audit` 全量结果对照**：基线与待验两版 `--json` 逐条比对，**移除**的 6 条全在 `next/07`（1 条 D3f + 5 条 D5），**新增**的 8 条全是 D5 扩口在未清理卷（`core/02` 1、`core/05` 1、`next/03` 5、`next/05` 1）上的命中；除 `next/07` 外各卷 D1 / D2 / D3 / D3f / D4 条目逐条一致，`resetCompilerState()` 未引起任何计数或内容漂移。

**`MEMORY_CODES` 加 `E0310` 的实际效果**：`classifyRefExecUnit` 先按运行结论 `bad` 归 `rejectedBad`，再看 `MEMORY_CODES`，所以既有 `E0310-N1`（运行即 `LEAK`）原本就在“拒绝且违例”。加入 `E0310` 只影响“检查器以 `E0310` 拒绝而运行干净 / 未验证”的单元（从“非内存规则拒绝”改入差分），现有语料中没有这种单元，故 E23 / E24 各桶零变化——与实施方解释一致。

---

## 3. 留出探针（工具任务按环境与边界映射，经真实 CLI 入口）

脚本：[`2026-12-02_s2_8_1_audit_next07_probes/run_probes.sh`](../design/archive/v0.2-acceptance-probes/2026-12-02_s2_8_1_audit_next07_probes/run_probes.sh)（传入 `/tmp` 临时副本根目录；第二组会临时改写副本里的 `next/07`，每格后恢复）。全部经 `node tools/spec_audit.ts` 真实子进程入口，**23 格全部符合期望**。

| 编号 | 维度 / 构造 | 期望 | 实测 |
| :--- | :--- | :--- | :--- |
| H04 | CRLF 行尾 + `expect=E0345` | 0 | 0 |
| H05 | 重复码 `expect=E0345,E0345`（集合语义） | 0 | 0 |
| H07 | 列表项内缩进围栏 | 0 | 0 |
| H08 | 大写 `JENNY` + 制表符分隔属性 | 0 | 0 |
| H09 | 警告码 `expect=W0303`（`checkModule` 警告计入实得） | 0 | 0 |
| H09b | `expect=-` 但实得 `W0303` | 1 | 1（报“多=[W0303…]”） |
| H10 | `skip=m6` 含 `.await` 的多函数 M6 段 | 0 | 0 |
| H11 | 小写码 `expect=e0345`（失败关闭） | 1 | 1（非法属性） |
| H12 | `jenny_decl` 围栏带 `expect=-` | 0 | 0 |
| H13 | 尾逗号 `expect=E0345,` | 1 | 1（非法属性） |
| H14 | `skip=M6` 大写规范化 | 0 | 0 |
| H15 | 阻断码 `expect=E0105`（不跑语义） | 0 | 0 |
| H16 | 属性顺序反转 `expect=- fragment` 冲突 | 1 | 1（属性冲突） |
| H17 | 非 Jenny 围栏带任意属性（不解析、不报） | 0 | 0 |
| H20 | 从仓库根目录（非 `compiler/`）运行 | 0 | 0 |
| H21 | 未知参数 `--bogus` | 2 | 2 |
| H23 | 单独 `--zero-debt`（不得成为真实仓库开关） | 2 | 2 |
| H24 | `next/07` 加失效相对链接（D1） | 1 | 1 |
| H25 | `next/07` 加未登记码 `E0999`（D2，夹具模式不跑 D2，此格专测真实入口） | 1 | 1 |
| H26 | `next/07` 文件缺失（`--json` 入口） | 1 | 1（“缺失受控零债卷”） |
| H28 | 段#0 去掉 `mut` 实参（语义诊断 `E0106`） | 1 | 1 |
| H29 | 卷首写回“待 dry-run” | 1 | 1 |
| H30 | 恢复后 | 0 | 0 |

**`E0310` 静态侧对照（检查器本单未改，基线与待验同口径）**：类型别名 `type S = String`、泛型 `T` 元素、含 `heap` 载荷的枚举三形态两侧都报 `E0310_NEW_STACK_ELEMENT_NOT_PLAIN`；局部绑定名遮蔽 `String` 的平凡元素例两侧结论一致（`E0316` 遮蔽规则，与 `E0310` 无关）。

**真实 CLI 复核（完成标准第 1 条）**：`node src/jenny.ts check ../docs/design/specs/next/07_stack_dynamic_alloc.md` → `check：零诊断通过。`（6 个顶层声明）；`async fn probe() -> i64` 报 `E0109_DEFERRED_FEATURE_NOT_IN_MVP`；`node tools/spec_audit.ts --json` 退出码 0，全库 222 条，`next/07` 仅剩 L11 / L22 两条 D4 史证行。

---

## 4. 撤回变异（`/tmp/acc_s281/wt` 副本，每刀只动一处，测完恢复）

| 刀 | 撤回内容 | 运行 | 结果 |
| :--- | :--- | :--- | :--- |
| W1 | `spec_audit.ts` 零债违例分支去掉 `process.exit(1)` | `tests/surface/run_tests.ts`（E12） | **红**：`缺码应退出 1` |
| W2 | `expect=` 比对只查缺码、不查多码（删 `extra.length > 0`） | 同上 | **红**：`多码应退出 1` |
| W3 | `fence_extractor.ts` 未识别令牌静默丢弃（删末尾 `unknownAttrs.push`） | `tests/lexer/run_tests.ts`（E6）与 E12 | **两处均红**：lexer #29 deepEqual 失败；E12 `未知属性 应退出 1` |
| W4 | `skip=m6` 去掉“未命中 E0109 报 D3” | E12 | **红**：`skip=m6 误标同步代码应退出 1` |

恢复后 E12 `31 个自检用例全部通过`、E6 `29 个自检用例全部通过`。实施方报的 M1a / M1b（真实仓库 `next/07` 违例退出码 1）由我的 H24–H29 独立复现；M3（`s2_8_bypass_tests` 断言）为测试本身的断言自证，未重做。

**运行期夹具前置校验（SOP §5 第 5 条）**：`s2_8_bypass_tests.ts` 的近邻正例先断言 `featureGate` + `checkModule` 零诊断，再断言 `pass` 与返回值 `14`；8 条绕检反例逐条先断言静态确报 `E0310_NEW_STACK_ELEMENT_NOT_PLAIN`，绕检理由在文件头注明（验证 `E0310` 拦下的是真实 LEAK / UAF），合格。

---

## 5. 台账核对

- `spec_gap_ledger.md` `G-05`：实施方只在状态列末尾追加了进展注记，没有删改既有内容，没有提前关闭。本报告在其后追加“`S2.8-1` 阶段已验收”，**不改为已关闭**（`G-05` 要等 `S2.8-2/3/4` 四卷清零后关闭）。
- 本单无新增 `Dxxx` / `Txx` / `TEMP`；验收未发现需要新登记的缺陷。

---

## 需留意事项（告知）

1. **围栏正则放宽后，35 号文件第一次能被 `extractSegments` 正常切段**：基线下 35 号整卷被误判为 1 个未闭合围栏（0 段），现在切出 75 段，每段都带 `unknownAttrs`（`k0`、编号、`mode=`）。35 号目前不在 `spec_audit` 扫描范围，也不经 `extractSegments` 读取，所以没有影响；以后如果把 `docs/design/specs/tests/` 纳入 `spec_audit`，或者用 `jenny check` 直接检查 35 号，需要先给 `k0` 系属性加白名单，否则 75 段会全部报 D3。
2. **`MEMORY_CODES` 加入 `E0310` 目前对 E23 / E24 零影响，也没有测试锁住**：现有 `E0310` 反例运行就泄漏，本来就在“拒绝且违例”；这一项只给将来“`E0310` 拒绝但运行干净”的语料兜底（防止其悄悄进入非内存规则桶）。撤掉它不会让任何门禁变红。
3. **零债门禁不拦“给干净代码段加 `fragment` 标记”**：`fragment` 段只有在有诊断时才计 D3f，代码干净时标不标都是 0 条，所以把 `next/07` 段#0 改回 `jenny fragment` 不会触发门禁（代码本身仍干净，无实害）。
4. **绕检到 `handle(own)` / `gc` 元素时 `jrt` 的表现（实施方日志 §需留意 2，经核对属实）**：这两类元素检查器都用 `E0310` 拒绝；绕检执行时，`handle(own)` 在域结束拆除时被兜底回收、函数出口看不到泄漏，`gc` 元素会引发内部断言 `GC_AUDIT_TRUTH_INCONSISTENT`。只在绕过检查器时出现，对被接受的程序没有健全性影响；但以后如果往规范语料里加 `gc` 元素的 `E0310` 反例，`ref_exec` 会优先把它判成“审计缺陷”，需要那时另行处理。本单不登记台账。
5. **`next/07` L4 可选连带修复已落地**：卷首批量裁定摘要已补 `G-37` 修订注记，与 §2 第 4 条（`BAD_LENGTH` / `OUT_OF_MEMORY` 分级）一致，原留给 `S2.8-Z` 的这一处已消除。
6. **`G-05` 只做了阶段验收**：台账追加的是“`S2.8-1` 阶段已验收”，`G-05` 仍是待落地状态，要等 `S2.8-2/3/4` 把 `next/05`、`next/04`、`next/03` 清零后关闭；那三单只需把卷路径追加进 `ZERO_DEBT_VOLUMES` 即可接入硬门禁。

## 流程摩擦

1. **编排提示词的台账收尾口径默认“点名条目由本单关闭”**：提示词要求在交接单点名的台账条目末尾追加“→ 已验收（根本，报告 …）”，但本单点名的 `G-05` 写明“只推进、不关闭”。照写会让人误以为 `G-05` 已关闭。处理：在 `G-05` 状态列末尾追加“`S2.8-1` 阶段已验收（根本，报告 …）；`G-05` 整体仍待落地”，不改成已关闭。
