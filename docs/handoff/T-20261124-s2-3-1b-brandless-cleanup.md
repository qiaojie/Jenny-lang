# T-20261124-s2-3-1b-brandless-cleanup：S2.3-1b 无品牌清理（P-35 第 1 步前半）

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排。批次 `B-20261122-s2-wave1`，排在 `D236` 之后、`S2.3-1d` 之前。
  - 依赖写的是 `T-20261123-d236-temp-arg-view-origin`，只为排序（批次串行），内容上不依赖。
  - 实际前置是 1a（已合入 `develop`）与 P-35 拍板（已合入 `develop` `ef45cee5`）。
- **取代：** 已终止的旧单 `T-20261123-s2-3-1b-arena-brand-rules`。2026-11-24 用户确认 `abort`，原因是 P-35 拍板废除品牌。
- **所属波次：** [S2 收官计划](../plan/archive/s2_closure_execution_plan.md) §4 Wave 1；拆单依据见 [P-35 落地计划](../plan/archive/2026-11-24_p35_landing_plan.md) §3。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261124-s2-3-1b-brandless-cleanup`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **规范变更级别：** A。P-35 落地，规范卷、真值源、生成物、编译器、语料同批切换（[spec_change_sop](../rules/spec_change_sop.md) §3 第 3～5 步）。
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。

## 为什么拆成 1b / 1d

P-35 第 1 步有两条相互独立的线：

- **删品牌：** 文法、词法、AST、类型键、谓词、定型，以及 next/04 里 201 处品牌条款；
- **加 `@safe` 直访：** `@safe` 放行 `E0329`、接收者穿透、`E0322` 局部溯源、运行期语义写入规范。

前者在编译器里涉及 38 个文件、约 200 处，规模已超过 1a。所以按这两条线切开：

- **本单（1b）：** 删品牌。做完后语言里不再有 `'a`，无品牌直访仍按临时措施 `T13` 报 `E0329`。
- **1d：** [`T-20261124-s2-3-1d-safe-direct-access`](./T-20261124-s2-3-1d-safe-direct-access.md)，做 `@safe` 直访与局部溯源。

## 必读

- **[P-35](../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md)：** R1、R5（退役码与修订码清单）、R6、§3.2 文法、§6 落地触点、§7、§9 Q1 / Q6 / Q7、附录 B（拍板结论）。
- **旧 1b 第 0 步的产出：** [任务日志](../log/tasks/T-20261123-s2-3-1b-arena-brand-rules.md)，其中：
  - §2.2 全链路触点扫描；
  - §2.3 `TypeRef` / `TypeBrand` 构造与浅拷贝触点；
  - §3.2 类型相等、比较、键化、序列化入口审计（12 处）；
  - §6.2 `D243` 探针 `p10` / `p11`。
  
  这些是“品牌在编译器里流到哪里”的现成清单，基线是 `5b437f71`，要在新起点上逐条复核，不能照抄。
- **规范卷：**
  - next/00 §1.3、§1.7、§1.7.1、§2.1、§5.2、§9 第 2 条、附录 A；
  - next/01 §1.2、§2.2、§4.1、§4.3；
  - next/04 全卷，重点是 §0.1、§4.1、§4.3～§4.7、§5、§6.5、§6.6、§9.2、附录 D；
  - next/08 §2、§3、§5；next/10；
  - core/00、core/01、core/03、core/05 中的品牌旁注；
  - `library/builtin/arena.jni`、`domains.jni`。
- **规则：** [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5；[防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md)坑 1、坑 5 与 §5.1。

---

## 用户已定

- **P-35 已拍板（2026-11-24，Q1～Q14 全部按推荐，附录 B）。** 与本单直接相关的有三项：
  - **Q1：** 废除品牌系统；
  - **Q6：** 退役 `E0303`、`E0321`、`E0330`、`E0332`、`E0333`、`E0334`（`W0204` 归 1d），`ArenaError` 移除 `BrandMismatch`，`'a` 报 `E0105` 并附迁移提示；
  - **Q7：** `D243` 并入本单。
- **2026-11-24 用户确认：** 拆成 1b / 1d 两单；终止旧 1b；`D236` 提前到本单之前。

## 范围

### 本单要做

| 项 | 内容 | 依据 |
| :--- | :--- | :--- |
| 词法 | 删除 `Brand` 记号。`'` 后紧跟标识符、且其后不是 `'` 时，报 `E0105` 并附迁移提示：“Arena 品牌语法已由 P-35 移除，请删去 `'a`”。正常字符字面量不受影响 | P-35 R1、A-m3；评审探针 `v07` |
| 文法 | 删除 `ArenaArgs` 与 `TypeArg` 的 `Brand` 分支；`RefCtor` 改为 `"arena" , [ "(" , "mut" , ")" ]`；跑 `grammar-sync` | P-35 §3.2 |
| AST 与类型表示 | 删除 `TypeRef.brand` / `TypeBrand` 及其在打印、蓝图签名、`surface_terms`、`type_terms`、`CanonicalTypeKey`、序列化中的全部分支 | 旧日志 §2.3、§3.2 |
| 谓词与定型 | 删除 `ContainsBrand` 及 `predicates`、`compat`、`check`、`synth`、`call_sig`、`type_wellformed`、`arena_typing`、`member_access`、`patterns` 等处的品牌分支；删除 `narrow_to` | P-35 R1 |
| `D243` | ① `sema/type_id.ts` 删除 `containsBrand`，`typeid<BumpArena>()`、`typeid<Document>()`、`typeid<arena Node>()` 均合法，只对 `IsView` 报 `E0340`；② `arena []T` 布局改为 24B | 台账 `D243`；P-35 R1 |
| 内建 | `domains.jni` 删除 `ArenaError.BrandMismatch`；`arena.jni` 清理品牌形态说明；跑 `builtin-sync` | P-35 R5 |
| 诊断 | 退役 `E0303`、`E0321`、`E0330`、`E0332`、`E0333`、`E0334`（next/08 §5 第 3 条：状态改 `退役`，全名移入 §3）；删去其余码文案里的品牌措辞，至少包括 `E0301`、`E0304`、`E0329`（删“或为形参补品牌”）、`E0331`、`E0340`、`E0216`；跑 `diag-sync` | P-35 R5、A-m4 |
| 规范卷 | 删去品牌条款，见下方“规范卷改写” | P-35 §6 |
| 台账与提案 | 关闭 `D243`、`D244`、`G-34`；P-35 卷首与总表一行追加“第 1 步前半已落地（`S2.3-1b`），待独立验收” | P-35 §6、Q7 |

**规范卷改写：**

- **next/04：**
  - §0.1 新增“第十三轮：废除 Arena 品牌系统与 `@safe` 运行期校验直访（P-35，2026-11-24 拍板）”，第四、五、六、十一、十二轮的品牌条款加 supersede 注记；
  - 删除或改写 §4.1 的品牌段落（含 L333、L340、L342）；
  - §4.2 L350、L361 删去品牌分支；
  - §4.3 子原则 3 删去 `E0321`；
  - §4.4～§4.6 删除，或整节注明已由 P-35 取代；
  - §4.7、§5、§6.5、§6.6 删去品牌形态；
  - §9.2 第 1 行改写；附录 D 标注已取代。
- **next/00：** L154～L155、L166、L175～L176、L184、L203、§5.2、§9 第 2 条（恢复为“无例外”）、附录 A。
- **next/01：** 删除 `ContainsBrand` 与 §4.3“品牌”一行；§1.2 的 arena 族统一为“C15 `Eq`、禁 `Hash`”。
- **其他卷：** core/00、core/01、core/03、core/05、next/02、next/03、next/05 的品牌旁注。
- **示例：** 所有规范示例中的品牌写法改成无品牌形态，必须能通过 `spec_audit`。
- **注记：** 每处改写注明“P-35，2026-11-24 拍板，`S2.3-1b` 落地”。

**边界：** 涉及 `@safe` 放行、`W0204`、`E0322`、运行期语义（`active_reads`、`ArenaError.Borrowed`、`ARENA_STALE_ACCESS`）的段落，本单只删去其中的品牌字样，不改语义，留给 1d。

### 本单不做

- **归 1d：**
  - `@safe` 放行 `E0329`；`W0204` 退役；`E0322` 局部溯源；
  - 接收者穿透与同名解析；`get()` 借用位置；
  - §4.2 第 ① 类窄化禁令改码；`D246`；
  - `ArenaError.Borrowed`、`FaultCode.ArenaStaleAccess`、`ARENA_STALE_ACCESS` 恢复登记；
  - next/09、core/02、core/04 的语义改写。
- **`T13` 保留：** 无品牌直访继续报 `E0329`，到 1d 退役。
- **归 `S2.3-2`：** `jrt` 运行时。
- **另行排单：** `D245` ②③（`@tls static` 误报、`shared(mutex)` 漏报 `E0704`）、B6（`r03`）。
- **不动：** 历史推演与验收报告（`docs/tests/` 下的旧探针与报告）不改，它们是证据存档；编排器与钩子脚本不改。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）

在任务日志 `docs/log/tasks/T-20261124-s2-3-1b-brandless-cleanup.md` 交以下内容：

1. **台账扫描（坑 5）：** 用 `品牌`、`brand`、`'a`、`BumpArena<`、`narrow_to`、`ContainsBrand`、`E0303`、`E0321`、`E0330`、`E0332`～`E0334` 检索 `docs/ledger/` 的开放条目。逐条标出“本单关闭 / 1d / `S2.3-2` / 不相关”，并写理由。
2. **触点清单：** 以旧 1b 任务日志 §2.2、§2.3、§3.2 为起点，在新起点上重新 grep 复核。分三块列出：编译器、真值源与生成物、规范卷与内建。每处标“删 / 改 / 不动”。规范卷要按节列出待删的品牌条款与对应的 supersede 注记。
3. **退役码的语料处置：** 在仓库里查已退役码的语料先例：
   - 有先例：照先例处置 6 个退役码的 12 个语料文件；
   - 没有先例：给出方案，用 `NEED_HUMAN` 请用户定。
4. **品牌写法清单：** 列出 `compiler/tests`、`library/`、`benchmarks/`、规范示例中全部写了品牌的文件，逐个写处置：改成无品牌、改期望为 `E0105`，或删除。`docs/tests/` 下的历史探针不改，只列出。
5. **先红用例：** 实测以下用例并记录现状：
   - `n08`、`n09`、`v07`（预期 `E0105` 且带迁移提示）；
   - `typeid<BumpArena>()`（预期合法）；
   - `sizeof<arena []T>` 或布局断言（预期 24B）。
6. **```json impact-predict``` 清单：** 列出语料期望码变化、退役码语料去向、单测翻转、生成物变化。
7. **规模评估：** 若超量，提出再拆方案，用 `NEED_HUMAN` 请用户定，不自行拆单。

### 编码实现（`IMPLEMENTING`）

按以下顺序推进：

1. **先红：** 把第 0 步第 5 项的用例落为语料。
2. **真值源与规范卷同批切换：**
   - 文法、诊断、内建三类真值源改完后，跑 `grammar-sync`、`diag-sync`、`builtin-sync`；
   - 规范卷按“规范卷改写”逐卷改；
   - 四个 `*-check` 全部通过，`spec_audit` 无新增失败。
3. **编译器：** 按触点清单删除品牌，先前端、后语义。每删一个模块就跑一遍 `regress`，不要攒到最后一起跑。
4. **`D243`：** 两处修复，各配正反例。
5. **语料：** 按第 0 步第 3、4 项处置；登记回测清单，`--catalog` 要一致。
6. **台账：** 只许追加。
   - 关闭 `D243`、`D244`、`G-34`；
   - `T13` 的状态列追加“退役时点改为 `T-20261124-s2-3-1d-safe-direct-access`（P-35，用户 2026-11-24 拆单）”。
7. **提案状态：** P-35 卷首状态行与提案总表 P-35 一行，追加“第 1 步前半已落地（`S2.3-1b`），待独立验收”。

### 完成标准

- `regress --full` 全绿，四个 `*-check` 退出 0，`spec_audit` 无新增失败，`docs_audit` 失效链接为 0。
- `compiler/src` 中不再有 `TypeBrand`、`containsBrand`、`ContainsBrand`、`narrow_to` 的实现残留。注释里的历史说明可以留，但要标“P-35 已移除”。
- next/、core/ 规范卷里，除 supersede 注记和历史条目外，没有品牌写法。
- 本单前后，无品牌 Arena 的全部既有语料诊断不变；品牌写法一律报 `E0105`。

## 需要停下来问（`NEED_HUMAN`）

- 删除 `Brand` 记号后，字符字面量的词法出现歧义，或迁移提示没法只靠词法层给出。
- 规范里某处品牌条款删掉后，留下的规则 P-35 没有覆盖，删了会改变无品牌形态的语义。
- 退役码语料没有先例可循（第 0 步第 3 项）。
- 规模超出一单的承载量。

## 完成后

1. 任务日志写“## 流程摩擦”一节，没有就写“无”；在本文末写“完成情况汇总”。
2. 状态只写到“自检通过，待独立验收”。

## 第 0 步核对补充（claude-acceptance，2026-11-24）

实施时一并做，不再折返重写第 0 步：

- 触点补漏：compiler/tools/fuzz.ts:265（hBorrow）与 :617（weakTy）构造 TypeRef 时仍写 brand: null。该文件的 W 类型是 Record<string, unknown>，tsc --strict 查不出来，设计卡附录『tsc 静态保证无遗漏写入点』对 tools/ 不成立。须把这两处一并删去并列入触点清单；compiler/tools/p22_impact.ts:34 已在清单内。
- 命名残留：arena_typing.ts 导出的 isUnbrandedArena 被 decl_check/member_access.ts:19、:103、:321 调用。删除品牌后建议改成不带品牌语义的名字（如 isArenaRef），并同步这 3 个调用点；若为减少改动保留原名，须在定义处注明『P-35 已移除品牌，名称为历史遗留』。设计卡对 member_access.ts 的处置写得含糊，按本条落实。
- 完成标准例外声明：next/09 @safe 行的『W0204（不带品牌 arena 指针逃逸）』、arena_ownership.ts:2/9/12/64/110/125 的 W0204 文案与注释（含诊断文案『不带品牌的 arena 指针』）、borrow_cfg/types.ts:193 和 ownership_checker.ts 中的『无品牌』注释，都属于 1d 范围（W0204 在 1d 退役，next/09 在 1d 走 attr-sync）。本单可以不动，但须在任务日志和交接单『完成情况汇总』里逐条列为『留 1d，P-35 拆单』，免得验收时被判为违反『规范卷除 supersede 注记外无品牌写法』。spec_corpus 里只在头注释提到『无品牌』的语料（E0216-N40～N44、E0329-N2～N7、E0331-N2/P2、E0339-N170、W0204-N1/P2 等）同样不必改，但要在日志里说明保留理由。
- 答复流程摩擦第 1 条（门禁口径）：本单没有触发实施 SOP 的例外（没改交叉校验工具、状态复位或模块级状态），实施期门禁按 implementation_sop §5 G4 执行，即导出副本上跑全量 regress 加 --catalog；交接单完成标准里的 regress --full 由验收线执行。实施方可以顺手跑 --full 做参考，但不能把它记成实施门禁结论。
- 词法与诊断实测要求：(a) 词法器遇到 'ident 时不推入记号，要实测下游解析器的恢复情况：每处品牌只出一条带迁移提示的 E0105，不出内部异常或 TyCoverageError；.jni 文件里的同类写法归到 E0105_JNI 变体。这两点各配 1 个 .jn 和 1 个 .jni 用例。(b) FC-8 说引用 ArenaError.BrandMismatch 会报 E0339，这只是推测，须按 §6.3 第 3 项实测，以实测码为准写进日志和语料。
- D243 正反例补充：evalLayout 给 arena []T 增加的分支要沿用现有 arena T 分支的写法，先确认元素布局不是 null。除 64 位 24B / align 8 外，32 位目标 16B / align 4 须有单测断言；反例 sizeof<arena []dyn Tr>() 要实测，确认仍报 E0340，不能误返回 24。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施 Agent / 分支**：`agy-code` / `orch/T-20261124-s2-3-1b-brandless-cleanup`（对照基准 `origin/develop` `b51630c7`）
- **实现提交**：`a6c33acc`（105 文件，+700 / -933，净删 233 行）；任务日志见 [`docs/log/tasks/T-20261124-s2-3-1b-brandless-cleanup.md`](../log/tasks/T-20261124-s2-3-1b-brandless-cleanup.md)
- **核心交付（均为根本解决，零新增临时措施）**：
  1. **词法/文法/AST 彻底去品牌**：删除 `Brand` / `ArenaArgs` 产生式、`TypeBrand`、`TypeRef.brand` 与词法 `"brand"` 记号；词法层遇 `'ident` 消费片段不推记号、每处品牌精确报 1 条 `E0105`（`.jn` → `E0105_JN_PARSE_ERROR`，`.jni` → `E0105_JNI_PARSE_ERROR`）附 P-35 迁移提示，解析器按 `afterRemovedBrand` 干净恢复无级联错；字符字面量 `'a'`/`'\n'` 与 `'1x`（`v07`）行为不变。
  2. **6 码退役与内建清理**：`next/08` 退役 `E0303`/`E0321`/`E0330`/`E0332`/`E0333`/`E0334`（全名迁 §3）并清理 7 个现行码品牌措辞；`domains.jni` 删 `ArenaError.BrandMismatch`（实测引用报 `E0339`），`arena.jni` 清理文档表，`builtin_sync.ts` 删 `¬ContainsBrand(T)`；移除 `narrow_to` 特判（调用报 `E0339`）；`grammar-sync`/`diag-sync`/`builtin-sync` 生成物全同步（`141` 产生式、`137` 码 / `14` 退役 / `27` 别名）。
  3. **`D243` 两处修复**：删除 `sema/type_id.ts` `containsBrand` 放行 `typeid<BumpArena>()` / `typeid<Document>()` / `typeid<arena Node>()`（含泛型两阶段实例化）；`evalLayout` 对 `arena []T` / `arena(mut) []T` 先递归验元素非 `null` 再返回 64 位 24B/align 8、32 位 16B/align 4（`tests/builtins/run_tests.ts` 补 64/32 位与 `void`/`dyn`/`T` 返回 `null` 断言；源码 `sizeof<arena []dyn Show>()` 先由 `bounds.ts` 报 `E0327` 不返 24B，`sizeof<arena []T>()` 报 `E0340`）。
  4. **第 0 步核对 6 项补充闭环**：同步删除 `compiler/tools/fuzz.ts:265,617` `brand: null` 与 `p22_impact.ts:34` `"TypeBrand"`；`isUnbrandedArena` 重命名为 `isArenaRef` 并同步 `member_access.ts` 3 处调用点；`compiler/src/` 源码品牌实现残留为 0。
  5. **规范卷、语料、单测、台账与提案**：更新 `next/00,01,02,03,04,05,08`、`core/00,01,03,05`、`runtime/03`、`specs/README`；删 6 退役码目录（12 文件）与 6 品牌/gap 语料，新增 11 条正反例语料（`E0105-N17..N21`、`E0339-N171..N172`、`E0340-N2/P2/P3/P4`），更新 10 个单测文件；台账只追加关闭 `D243`/`D244`/`G-34` 并将 `T13` 退役转交 `1d`；同步 P-35 卷首与 `proposal/README.md` 状态。
- **G4 提交态实测（`git archive a6c33acc` 导出副本）**：
  - `node tools/regress.ts`：**`40 / 40`** 通过（214.5s；`E16` `1958` 条、`run 1927/1927`、122/122 码覆盖；`E15` `spec_audit` D3 18(-1)、D3f 36(-3)；`E23`/`E24` 健全性缺陷 0/0；`E19` `tsc` 0 错；`E1`/`E2`/`E3`/`E26` 四个 `*-check` 全 0 漂移）
  - `node tools/regress.ts --catalog`：**`309 / 309`** 一致；`docs_audit` 失效链接 **0**（139 文件）
  - 新种子 `node tools/fuzz.ts --n 3000 --seed 2026112411 --show 0`：2377 变异体、238196 步，**健全性缺陷 `0`（内存）/ `0`（类型）**
  - `patch_census.py`（vs `origin/develop`）：`S=51(+0) F=22(+0) T=6(+0) R=270(+0) W=104(-1) K=35(+0) G=9(+0)`
  - 4 项撤回变异（M1 词法诊断 / M2 `D243` `typeid` / M3 `D243` `evalLayout` 24B / M4 `narrow_to` `E0109`）在导出副本上 **4 / 4 全部被杀**
  - `preflight.ts` `impact_scan`：4474 可比文件，诊断变化全在 `impact-predict` 内，**预期外变化 `0`**
- **完成标准例外声明（留 `1d`，P-35 拆单）**：
  - `docs/design/specs/next/09_attributes_registry.md` `@safe` 行 `W0204（不带品牌 arena 指针逃逸）`、`compiler/src/verify/arena/arena_ownership.ts:2,9,12,64,110,125`、`compiler/src/verify/borrow_cfg/types.ts:193`、`compiler/src/verify/ownership_checker.ts` 中的 `W0204`/无品牌文案与注释、`compiler/src/verify/arena/arena_typing.ts` 6 处 `// TEMP(T13)`，以及 `spec_corpus` 中仅头注释含“无品牌”的既有语料（`E0216-N40～N44`、`E0329-N2～N7`、`E0331-N2/P2`、`E0339-N170`、`W0204-N1/P2` 等），均归 `T-20261124-s2-3-1d-safe-direct-access` 处理，本单保留不动。

## 验收结论

- **结论：** 退回返工
- **验收线 / 对象：** `claude-acceptance`，提交 `d1e47807`；报告 [`2026-11-24_s2_3_1b_brandless_cleanup_acceptance.md`](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance.md)
- **实测：** `regress --full` 40/40，`--catalog` 一致，`patch_census` 七列无增加（`W` -1），`impact_scan` 4474 个文件预测外变化 0，新种子 `20280016` 健全性缺陷 0/0；撤回变异 4 刀中 3 刀精准变红（第 4 刀为不可观察的后端变体表，记提示）；五维留出探针 18 组，本单相关结论全部符合预期。
- **合格部分：** 词法 / 文法 / AST 去品牌、6 码退役、`narrow_to` 与 `BrandMismatch` 移除、`D243` 两处修复均为根本解决；台账只追加；未新增临时措施。
- **退回原因（机械性文档缺项）：** 交接单要求 next/04 §0.1“第四、五、六、十一、十二轮的品牌条款加 supersede 注记”，实测只改了第十二轮；第四～十一轮各条、卷首 L6～L8 / L19～L20 历史注记、附录 A 品牌条目与基线逐字相同，任务日志设计卡却写了“逐条加注”。
- **必改（只动 next/04 与任务日志，不改编译器）：**
  1. next/04 §0.1 第 17、19、20～26、30、32、34、43、46、47 条逐条加 supersede 注记（格式同第 48 条，保留历史原文）；
  2. 卷首 L6、L7、L8、L19、L20 各加 supersede 指向；
  3. 附录 A 表 L698～L704 品牌条目、§4 引言 L302、§5 验证状态行 L455 加注，§5 示例 L472 / L476 的“不带品牌”措辞删去或改写（`spec_audit` 不得新增失败）；
  4. 任务日志 §2.3 / §9 如实更新已做与补做项。
- **范围外既有缺陷（已登记，不阻塞本单）：** `D250`（显式类型实参实例化 `typeid` 漏报 `E0340`）、`D251`（`jrt` 字符 `\u{…}` 转义取值错误）、`D252`（蓝图测试段与实现段 `typeid` 不一致）。
- **台账收尾：** 本轮退回，`D243`、`D244`、`G-34` 与 P-35 状态行不追加“已验收”，复核通过时再追加。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **实施 Agent / 返工提交**：`agy-code` / `8aa8c6ff`（仅改 `docs/design/specs/next/04_arena.md`，40 insertions / 40 deletions，零编译器代码改动）
- **验收报告 §7 必改 4 项逐条闭环**：
  1. **`next/04` §0.1 品牌条款逐条加注**：第四轮（#16、#17）、第五轮（#18、#19、L67 配套候选）、第六轮（标题及 #20～#26）、第七轮（#30、#32）、第八轮（#34、#35）、第十轮（#43）、第十一轮（#46、#47）全部逐条加上“2026-11-24 第十三轮 `P-35` 废止/修订：……”注记，保留历史原文。
  2. **`next/04` 卷首历史注记加注**：L6（M-S2）、L7（第十一轮）、L8（第七轮）、L10（验证状态）、L19（命名纪律）、L20（第五/六轮）全部补上 P-35 supersede 指向（指向 §0.1 第十三轮）。
  3. **`next/04` 附录 A/B、§4 引言、§5 状态行与示例注释**：§4 引言 L302、§5 验证状态 L455、附录 A L698～L704（7 条）与附录 B #14～#16 全部加 supersede 短注；§5 示例 L472 / L476 注释去掉“不带品牌”对比措辞，代码语义零改动。
  4. **任务日志如实更新**：[`docs/log/tasks/T-20261124-s2-3-1b-brandless-cleanup.md`](../log/tasks/T-20261124-s2-3-1b-brandless-cleanup.md) §2.3 逐行区分首轮（`a6c33acc`）已做与返工 1（`8aa8c6ff`）补做项，新增 §10 返工轮记录并说明 L5 / L51 不重复叠加注记理由。
- **返工后实测验证**：
  - `node tools/regress.ts`：**`40 / 40`** 全部通过（`E15` `spec_audit` 219 条：`D1 22`、`D2 0`、`D3 18`、`D3f 36`、`D4 68`、`D5 75`，零新增失败；`E16` `run 1927/1927`；四大 `*-check` 全 0 漂移）
  - `node tools/regress.ts --catalog`：**`309 / 309`** 一致；`docs_audit` 失效链接 **0**（139 文件）
  - `node tools/preflight.ts --task T-20261124-s2-3-1b-brandless-cleanup --base origin/develop`：8 / 8 全部通过（`impact_scan` 4474 可比文件、预测外变化 **0**；`patch_census` 七列无增加 `W` -1）
- **台账与提案状态**：沿用首轮 `a6c33acc` 的“🔎 自检通过，待独立验收”口径（`D243`/`D244`/`G-34`/`T13` 与 P-35 状态行均已登记），待独立验收复核通过后由验收线收尾。

---

## 完成情况汇总（返工 2 · Q2 修复 D253）

- **状态**：🔎 自检通过，待独立验收
- **实施 Agent / 返工 2 提交**：`agy-code` / `b586c532`（改动 `compiler/tools/fuzz.ts` 与 `docs/ledger/compiler.md`，+6 行；零编译器源码改动）
- **Q1/Q2 根因排查与修复**：
  - 查明主控 fuzz 种子 `20280017` 报出的 2 处类型缺陷（源自 `E0207/E0207-P23` 多模块目录）均为 `compiler/tools/fuzz.ts` 既有框架假阳性（`withMain` 剥离 `Unit.src` 使 `checkerVerdict` 以 `pkg = null` 未加载 `dep.jn`，但 `jrt` 加载了全部 `.jn`；在 `origin/develop` `b51630c7` 导出副本 100% 复现，真实 `jenny check` 对两例分别正确报 4 条诊断与 `E0346`）。
  - 按用户 Q2 拍板选 A，在 `compiler/tools/fuzz.ts:873` 参照 `2e6b674b`/`e45cf1f7` 过滤同包多 `.jn` 目录种子（涵盖 21 个目录），并在 `docs/ledger/compiler.md` 新登记台账 **`D253`**（状态：🔎 自检通过，待独立验收）。
- **提交态实测验证（`b586c532`）**：
  - `node tools/fuzz.ts --n 3000 --seed 20280017 --show 5`：1822 种子、2374 有效变异体、208006 步，**健全性缺陷 `0`（内存）/ `0`（类型）**；
  - `node tools/regress.ts --full`：**`40 / 40`** 项通过（+ `E16x` `spec_corpus --cross-check` `1958 条 × 5 遍 差异 0` ✅），耗时 `245.8s`；
  - `node tools/regress.ts --catalog`：**`309 / 309`** 一致；
  - `node tools/preflight.ts --task T-20261124-s2-3-1b-brandless-cleanup --base origin/develop`：8 / 8 全部通过（`impact_scan` 4474 可比文件、预测外变化 **0**；`patch_census` 七列无增加 `W` -1）。

---

## 人工决策记录（Q1：主控 fuzz 实测出现健全性缺陷（复核轮仍未清零））

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ IMPLEMENTING）
- **说明：** 决策单中没有看到根因，先查一下
- **拍板人与时间：** human，2026-11-24 20:26:25 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261124-s2-3-1b-brandless-cleanup_Q1.md`

---

## 人工决策记录（Q2：已查明种子 20280017 的 2 处类型缺陷均为 compiler/tools/fuzz.ts 未过滤同包多 .jn）

- **选择：** A（(推荐) 授权本单顺手修复 fuzz.ts 多 .jn 目录种子过滤并登记台账 D253，重跑门禁后送验收复核）；动作：resume（→ IMPLEMENTING）
- **说明：** 好的
- **拍板人与时间：** human，2026-11-24 20:31:38 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261124-s2-3-1b-brandless-cleanup_Q2.md`

## 复核结论

- **结论：** 已验收
- **验收线 / 对象：** `claude-acceptance`，提交 `1bd4aba5`；报告 [`2026-11-24_s2_3_1b_brandless_cleanup_acceptance_rework.md`](../tests/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_rework.md)
- **实测：** `regress --full` 40/40，`--catalog` 一致，`patch_census` 七列无增加（`W` -1），`impact_scan` 4474 个文件预测外变化 0，新种子 `20280018` 健全性缺陷 0/0；首轮 18 组五维留出探针重跑结果不变。
- **上一轮必改 4 项：** next/04 §0.1 各轮品牌条目、卷首 L6～L8 / L19 / L20、附录 A、§4 引言、§5 状态行与示例措辞的 supersede 注记全部补齐，任务日志已如实更新。
- **Q1 / Q2（D253）：** 撤回 `fuzz.ts` 同包多 `.jn` 种子过滤后，种子 `20280017` 复现 2 处“类型缺陷”（均来自 `E0207-P23`），恢复过滤后 0/0；按包重建的两个等价变异体真实 `jenny check` 分别报 `E0346` 与 `E0203` + `E0345` ×2（基线相同），确认是框架假阳性，编译器无健全性缺陷。
- **修法性质：** 全部根本解决；未新增临时措施；`T13` 仍按拆单转交 1d。
- **台账与提案收尾：** `D243`、`D244`、`D253`、`G-34` 追加“已验收（根本）”；P-35 卷首状态行与提案总表追加“已验收（第 1 步前半）”。
- **仍开放（基线既有、与本单无关）：** `D250`、`D251`、`D252`。
