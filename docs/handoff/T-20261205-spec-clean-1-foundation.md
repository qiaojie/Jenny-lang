# T-20261205-spec-clean-1-foundation：`Spec-Clean-1`——第一篇语言基础与模块表面正式章（`R01`–`R05`）净版誊写

- **来自 / 交给：** agy-acceptance（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261205-spec-clean-rewrite`](../orchestrator/batches/B-20261205-spec-clean-rewrite/plan.md) **第 3 单**（依赖 `T-20261205-spec-clean-2-memory` 合入后启动，届时 `R06`–`R09`、`R14`–`R17`、`C01`–`C02` 均已落盘），**不跑第 0 步（`step0_required: false`）**。
- **所属方案：** [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §2.2、§3.3、§3.6、§3.8–§3.12（`next/00` §2–§9 & `§1.7`）、§4、§5.1、§7（2026-12-05 用户拍板 `SC0-Q1`～`SC0-Q7` 全选 A）。
- **分支和起点：** 编排器从最新 `origin/develop`（含 `Spec-Clean-4` 与 `Spec-Clean-2`）创建 `orch/T-20261205-spec-clean-1-foundation`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **结构设计卡：** 不适用（共用已验收并拍板的 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)；任务日志须放双向链接与空 `impact-predict` 清单）。
- **规范变更级别：** 纯重排誊写 + 1 处正式章剩余 `G-05` 混写块拆清 + `D3`/`D3f` 示例清零（仅新建 `docs/design/specs/reference/01`～`05_*.md` 5 份文档；旧目录、`archive/`、编译器源码、生成物、台账、`library/` 均严格零改动）。
- **落地的提案：** 无。
- **台账：** 推进 `G-05`（拆清正式章最后 1 处混写块 `core/04:348`；本单不修改台账，留第 4 单统一关闭）。

## 用户已定（已拍板约束，勿重复列为待裁定）

1. **`SC0-Q1 = A` & `SC0-Q4 = A`**：彻底合并去重 `surface/01` 与 `next/00` §2–§9 入 **`R01`**；将 `next/00 §1.7` 并入 **`R02 §8`**；合并 `surface/02` 与 `surface/03` 入 **`R05`**（内建签名清单 100% 委托已落地的 `[R17](./17_builtins_registry.md)`）。
2. **`SC0-Q5 = A`**：彻底拆分 `core/04:348`（§6 正反例语料）混写块为独立 `jenny` 正例与逐码 `jenny expect=CODE` 反例，并补桩正式化 `core/01`、`surface/01`、`surface/03`、`next/00`、`next/01` 的全部 `D3`/`D3f` 代码块（或将非 Jenny 伪代码改标 `text`），达成 `R01`–`R05` 全部 5 章 `D1=D3=D3f=D5=0`。
3. **并存期跨章链接口径**：引用本单内 `R01`–`R05` 及已落地的 `R06`–`R09`、`R14`–`R17`、`C01`–`C02` 使用标准相对 Markdown 链接；引用尚未落盘的 `R10`–`R13` 时**一律写纯短代号文本**（如 `` `R11 §6` ``、`` `R13 §8` ``），严禁写出尚不存在的 `./10_*.md`～`./13_*.md` 相对文件路径。
4. **验收防漏补记（必查）**：
   - 核实并扶正 `next/00 附录 B.2 第 7 条`（L843）全部 4 项生效解析消歧规则：① 条件位（`if`/`while`/`guard`/`for`/`match`/`@spin if`/契约子句）一律抑制构造表达式；② 裸 `Ident` 模式按绑定消歧；③ 块尾值 × ASI 按“显式 `;` 才贬为语句”解读（与 `R14 §1.4` 对齐）；④ `is TypePath {` 字段模式消歧（S1-1）——全部写入 `R01 §2`/`§4` 正文；
   - `surface/01 §1` 按映射备忘逐子节核对（`§1.1` 并入 `R01 §1.1`，`§1.2`/`§1.3` 已归 `R14`），`surface/01 §2.1` 显式 `return` 终止性六条（含 `mask`/`uncheck`/`rcheck` 透明块与 `iter fn` 豁免）完整保留在 `R01 §1.2`。

## 1. 必读

- 权威蓝图与体例卡：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)（§2.2、§3.3、§3.6、§3.8–§3.12、§4、§5.1、§7）
- 本单对应源卷（只读参照，严禁修改）：
  - `docs/design/specs/surface/01_syntax_control_flow.md`（全卷）
  - `docs/design/specs/next/00_syntax_and_control_flow.md`（`§1.7`、§2–§9 及核查 `附录 B.2 第 7 条`）
  - `docs/design/specs/core/01_types.md`（全卷）
  - `docs/design/specs/next/01_traits_and_generics.md`（全卷）
  - `docs/design/specs/core/04_errors_and_effects.md`（全卷）
  - `docs/design/specs/surface/02_modules_and_blueprint.md`（全卷）
  - `docs/design/specs/surface/03_stdlib_surface.md`（全卷）

## 2. 要做什么

严格按 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §3 映射表与 §4 体例卡，新建以下 **5 份正式章**：

1. **`docs/design/specs/reference/01_declarations_expressions_and_control_flow.md`（`R01`：声明、表达式、控制流、模式与闭包）**：
   - 合并去重 `next/00 §2–§9` 与 `surface/01 §1–§5`：§1 声明与函数（`val`/`var`、声明处类型可见、`G-41`、`P-29` `val` 解构、三态参数、具名/默认参数与裸布尔具名规则、显式 `return` 终止性六条、`const`/`type`/`static`/属性）；§2 表达式体系（含 `§3.8` 分组括号透明、构造抑制消歧与块尾值 ASI）；§3 控制流（`for`/`while`/`guard`/无 `defer`）；§4 模式匹配（`E0337` 穷尽性、`G-40`、`is TypePath {` 消歧与裸 `Ident` 绑定消歧）；§5 闭包三轨（零隐式捕获 `E0212`、嵌套捕获公理、三轨 ABI 含 `P-17`、`E0205`、`F5` 与 `surface/01 §4.3` 正例）；§6 管道 `|>` 与 `iter fn`/`yield` 门禁边界（区分 `P-23` 现行 `iterate`/`enumerate` 与受 `E0109` 门禁的用户 `iter fn`）；§7 语言铁律速查；
   - 清理全部 `D3`/`D3f`（含原 `next/00` L494 `E0515` 示例与 L391/L411/L459/L541 及 `surface/01` L129 片段）。
2. **`docs/design/specs/reference/02_type_system.md`（`R02`：类型系统、字面量定型与 ABI 布局）**：
   - 承接 `core/01` 全卷（§1 标量/字面量 `G-41`/`T { v }`/故障/兼容/32-64 位数据模型 + 保留 `i128`/`u128`/`f16` 受 `E0109` 门禁一句；§2 序列 `[N]T`/`[]T`/`mut []T`/`Vec<T>`；§3 字符串三态去 `0b11` 删除线；§4 `struct`；§5 `enum`；§6 可空 `T?` 含 `P-27`/`G-40`/`E0304`/`E0305`；§7 元组 `P-29`；§9 `builtin` 底座映射指回 `[R17](./17_builtins_registry.md)`）；
   - **完整承接 `next/00 §1.7` 及 `§1.7.1` 引用构造器良构与组合矩阵至 `R02 §8`**（含 `G-45` `E0327`/`E0305`、`E0353`、`E0304`、`W0304`）；清理原 `core/01` 的 `D3`/`D3f` 与列表项深层引用。
3. **`docs/design/specs/reference/03_traits_and_generics.md`（`R03`：Trait、运算符重载、动态分发与泛型）**：
   - 承接 `next/01` §1–§5（剥离历史附录 A/B）：§1 Trait 契约、`@operator` 14 算符、`delegate` 门禁标注、里氏法则与 `P-24` 不相交特化；§2 三态 `dyn` 胖指针（含 `P-25`/`P-38`/`G-43` `gc` 路径全禁栈 `dyn` `E0215`）、`VTable`、向下转型；§3 三位一体泛型、`JnTypeDict` 十元组、`JnWitnessDict`（含 `P-32` 约束别名、`G-46` 类型集字段投影）、泛型函数作值、推断优先级（保留全部 L2“目标值（待实测）”）；
   - **修正原 `next/01 §4` 编号倒挂**：统一为 §4.1 五特征自动推导表 → §4.2 擦除载体谓词封闭表 → §4.3 容器值语义与 `GcTrace`；
   - 补桩清理原 `next/01` 全部 `D3=5`/`D3f=4` 示例块（含 §5 正反例拆为独立可机检块）。
4. **`docs/design/specs/reference/04_errors_and_effects.md`（`R04`：错误处理、故障分级与 Effect 能力体系）**：
   - 承接 `core/04` §1–§7（剥离历史附录 A/B）：§1 三层错误截断与 `pub error`（64 位复合码、合成 `message()`/`format()`）；§2 16B ABI、Tier-1 载荷与 `parent` 链（§2.5 `ErrorTrace` 保留核心定义并标明“随 `v0.4` 生效”，跨纤程传播指向 `[C01 §1.5](../candidate/01_concurrency_and_fiber.md)`）；§3 向下还原；§4 `raise`/`?`/`??`/`catch`；§5 Effect 推导、6 标签集（`Lock` 指 `C01`）、`uncheck` + `BoundsProver` `K1`–`K5`、`DropEff`；§6 故障三级分级与内建故障名（`G-37`）；
   - **清零正式章最后 1 处 `G-05` 混写块（原 `core/04:348`）**与段#1 `D3f` 片段，落于 `R04 §7`。
5. **`docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md`（`R05`：模块、蓝图契约、包管理与内建/标准库表面）**：
   - 合并 `surface/02` §1–§7 与 `surface/03` §1–§6（剥离历史附录）：§1 双文件配对、三级可见性与 `P-26` 字段可见性 `FV-1`–`FV-6`；§2 `.jni` 双区结构与两阶段契约验证；§3 包管理、`Tapestry.toml` 双重门禁、`.jni`/`.jn`/`.jnsum` 三平面、`builtin`/`std` 分层；§4 `.` 唯一路径与名字解析（`E0110`/`E0316`–`E0318`/`E0347`）；§5 零信任盲测隔离（去退役 `E0905` 删注）与完整可编译双文件范例；§6 `new` 表达式统一入口与 `drop`/取出语义；§7 内建核心语义表面（`Vec`/`[]T`/`mut []T`/`SlotBuf`/`String`/`T?`/`T ! E`）；§8 最小标准库模块表、`E0339` 与 `std.mem` 受控白盒原语（`swap`/`replace`/`take`）；
   - 补桩清理原 `surface/03` 3 处 `D3f` 片段。

## 3. 不做什么

- **严禁修改**任何旧规范卷（`core/`、`surface/`、`next/`、`specs/README.md`）、`archive/`、已落地的 `R06`–`R09`/`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、台账或 `library/`；
- 不新建 `R10`–`R13`。

## 4. 完成标准

1. **单章零债机检（5 章全过）**：对 `R01`–`R05` 逐章运行：
   ```bash
   cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/<章>.md --zero-debt
   ```
   每章退出码均为 `0`（`D1=D3=D3f=D5=0`），且不存在任何 `✅`/`❌` 混写块或 `~~...~~` 删除线。
2. **诊断码与 `@属性` 补盲扫检**：用只读 Node 命令调用 `scanSpecDocs` / `scanSpecAttributes` 扫检 `R01`–`R05`，确认 0 未登记诊断码、0 错全名、0 未登记 `@属性`。
3. **文档链接与编排预检**：
   - 任务日志含与 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) 双向链接及空 `impact-predict` 代码块；
   - `node compiler/tools/docs_audit.ts --all` 退出码 `0`（0 新增失效链接）；
   - `node tools/preflight.ts --task T-20261205-spec-clean-1-foundation --base origin/develop` 退出码 `0`（`impact_scan` 0 变化）；
   - `cd compiler && node tools/regress.ts` 与 `--catalog` 全部通过。
4. **闭环**：补齐任务日志（含逐节勾单、`## 需留意事项（告知）`、`## 流程摩擦`）并在文末追加 `## 完成情况汇总`。

## 验收线核查要点（给独立验收）

- **1:1 防漏核查**：逐行对照 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §3.3、§3.6、§3.8–§3.12，重点核查：`next/00 附录 B.2 第 7 条` 4 项解析消歧规则全部入正文、`surface/01 §2.1` 终止性六条零丢失、`R02 §8` 引用构造器矩阵、`R03 §4` 修正编号倒挂与 L2“目标值（待实测）”保留、`R04` `K1`–`K5` 与 `core/04:348` 混写块拆清、`R05` `FV-1`–`FV-6` 与 `std.mem` 白盒原语；
- **零债机检复测**：在导出副本对 `R01`–`R05` 逐章重跑 `--check-file --zero-debt` 与诊断/属性扫检，确认 5 章全部 `D1=D3=D3f=D5=0`。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **执行方**：`agy-code`（实施线，编码）
- **核心提交**：`6ee6cd2f`（新建 `docs/design/specs/reference/01`–`05_*.md` 5 份正式章，共 2,754 行 / 296,655 字节；旧规范卷、`archive/`、已落地 `R06`–`R09`/`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 与台账严格零改动）
- **任务日志**：[`docs/log/tasks/T-20261205-spec-clean-1-foundation.md`](../log/tasks/T-20261205-spec-clean-1-foundation.md)
- **自检实测**：
  - 5 章单章零债机检（`spec_audit.ts --check-file <章> --zero-debt`）：**5 / 5 退出码 `0`**，全部 `D1=D2=D3=D3f=D4=D5=0`，0 删除线，0 `✅`/`❌` 代码混写块（正式章最后 1 处 `G-05` 混写块 `core/04:348` 已拆清为 2 正例 + 8 独立 `expect=` 反例 + 跨包 `E0204` 示意）；
  - `scanSpecDocs` / `scanSpecAttributes` 补盲扫检（对照 `R15`/`R16` 与 `next/08`/`next/09`）：0 未登记码、0 错全名、0 未登记 `@属性`；
  - 跨章节号校验（296 处带链接跨章引用）：失效 0；14 个 `expect=` 反例逐块实测精确命中声称规则；`R05 §5.2` 双文件 `ring_buffer.jni`/`.jn` 实测 `jenny check` 0 诊断、`jenny run` 2/2 通过；
  - `node compiler/tools/docs_audit.ts --all`：退出码 `0`（核心文档 228 个文件 0 失效链接，本单 5 章 0 失效链接）；
  - `cd compiler && node tools/regress.ts`：**`46 / 46` 项通过**（447.6s）；`--catalog`：`314 / 314` 一致；
  - `node tools/preflight.ts --task T-20261205-spec-clean-1-foundation --base develop`：将在日志提交后于干净工作树复跑核实退出码 `0`。
- **需留意与交接**：详见任务日志 `## 需留意事项（告知）`（含誊写示例实测中暴露的 2 处基线既有编译器缺陷：`catch err` 捕获错误联合 `T ! (E1 | AnyError)` 触发 `TyCoverageError`、`bounds_prover.ts:794` 漏检 `uncheck` 块尾 `tail` 冻结；以及全部源示例补桩改写披露与既有 `G-57` 保留原义说明）。

---

## 验收结论

- **结论：** 已验收
- **验收方**：`claude-acceptance`（独立验收线），验收对象 `86c01731`
- **报告**：[`docs/tests/2026-12-05_spec_clean_1_foundation_acceptance.md`](../tests/2026-12-05_spec_clean_1_foundation_acceptance.md)
- **要点**：5 章 `--zero-debt` 复测全 0；诊断 / 属性扫检 0 问题；38 个代码块逐块复测与声称一致，14 个 `expect=` 反例撤回变异后全部零诊断（都不空洞）；`R05 §5.2` 双文件 `check` 零诊断、`run` 2/2；跨章引用 517 处失效 0；交接单列的 6 项防漏要点全部核对通过；修法性质根本，无临时措施。
- **台账**：`G-05` 状态列追加 `Spec-Clean-1` 阶段已验收（整条仍待第 4 单关闭）；新登记 `D382`、`D383`（基线既有编译器缺陷，实施方报告、验收复现）与 `G-58`（`R14`/`R15`/`C02` 共 4 处把类型查询三算符出处写成 `R03 §3.2`，实际在 `R03 §2.2`，建议第 4 单统一改正）。
- **留给第 4 单**：处理 `G-58` 的 4 处出处；`G-57` 仍待用户裁定。
