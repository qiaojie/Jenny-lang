# 任务日志：T-20261205-spec-clean-1-foundation

- **任务**：`Spec-Clean-1`——第一篇语言基础与模块表面正式章（`R01`–`R05`）净版誊写与最后 1 处正式章 `G-05` 混写块拆清
- **执行方**：`agy-code`（实施线，编码）
- **状态**：🔎 自检通过，待独立验收
- **工作分支**：`orch/T-20261205-spec-clean-1-foundation`（对照基准：`develop` @ `6e720213`）
- **权威方案与双向链接**：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md)（`SC0-Q1`～`SC0-Q7` 全选 A）↔ 本任务日志 ↔ [`docs/handoff/T-20261205-spec-clean-1-foundation.md`](../../handoff/T-20261205-spec-clean-1-foundation.md)
- **台账**：无需更新台账（本单拆清正式章最后 1 处 `G-05` 混写块 `core/04:348` 并推进 `G-05`，按交接单口径不改台账文件，留第 4 单 `Spec-Clean-Cutover` 统一关闭；誊写补桩期间发现的 2 处基线既有编译器缺陷与既有规范矛盾 `G-57` 见文末“## 需留意事项（告知）”）

```json impact-predict
{"expected_new_reject":[],"expected_new_accept":[],"expected_other_change":[]}
```

---

## 1. 做了什么

严格按照 [`spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md) §2.2、§3.3、§3.6、§3.8–§3.12（`next/00` §1.7、§2–§9 及附录 B.2 第 7 条）、§4 体例卡与 §7 拍板结论，在 `docs/design/specs/reference/` 新建第一篇全部 **5 份正式章**（旧 `core/`、`surface/`、`next/`、`specs/README.md`、`archive/`、已落地的 `R06`–`R09`/`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 与台账严格零改动）：

| 短代号 | 新建文件路径 | 行数 | 字节数 | 承接来源与核心要点 |
| :---: | :--- | ---: | ---: | :--- |
| **`R01`** | [`docs/design/specs/reference/01_declarations_expressions_and_control_flow.md`](../../design/specs/reference/01_declarations_expressions_and_control_flow.md) | 428 | 47,573 | 合并去重 `next/00 §2–§9` 与 `surface/01 §1–§5`：§1 声明与函数（`val`/`var`/声明处类型可见/六种名义构造/`G-41`/`P-29` 解构与不可反驳模式 `E0320`、三态参数与裸布尔强制具名、完整保留 `surface/01 §2.1` 显式 `return` 终止性六条含 `mask`/`uncheck`/`rcheck` 透明块与 `iter fn` 豁免、静态不可达代码、`const`/`type` 三分类/`static`/属性）；§2 表达式体系（`if`/`match` 值表达式、块尾值 × ASI 消歧、条件位一律抑制构造表达式消歧、`?`/`??`/`catch`/`?.` 分派与 `E0351`、`@spin`/`.await` 门禁、分组括号透明与三例外）；§3 控制流（`for`/`while`/`P-23` `iterate`/`enumerate` 脱糖、`while true` MIR 等价性保留“目标值（待实测）”、`guard` `E0338`、无 `defer`）；§4 模式匹配（裸 `Ident` 绑定消歧、`G-40`、`E0337`、`is TypePath { ... }` 字段模式消歧）；§5 三轨闭包（`E0212`、四公理、三轨 ABI 保留 L2“目标值（待实测）”、`E0205` 与 `F5` 形参口径）；§6 管道 `\|>` 与 `iter fn`/`yield` 门禁边界（区分现行内建与 `E0109` 门禁用户生成器）；§7 语言铁律速查。清零原 `next/00` L391/L411/L459/L494/L541 及 `surface/01` L129 全部 `D3`/`D3f`（5 正例 + 1 `skip=m6`） |
| **`R02`** | [`docs/design/specs/reference/02_type_system.md`](../../design/specs/reference/02_type_system.md) | 386 | 61,410 | 完整承接 `core/01` 全卷（§1 标量/字面量 `G-41` 13 约束源与求解规则/`T { v }`/算术与 29 个 IEEE-754 数学原语故障语义/类型兼容/32–64 位数据模型 + 保留 `i128`/`u128`/`f16` 受 `E0109` 门禁一句；§2 序列 `[N]T`/`[]T`/`mut []T`/`Vec<T>`、下标三级与 `fill:` `E0352`；§3 字符串三态清除 `0b11` 删除线、保留 L2“目标值（待实测）”；§4 `struct` 布局与默认值；§5 `enum` 补齐 `Buffer` 声明清 `D3`；§6 可空 `T?` 含 `G-40`/`P-27`/`W0304` 与原样保留 `core/01 §6` 第 4 条空位特例；§7 元组 `P-29`；§9 内建底座映射指回 [`R17`](../../design/specs/reference/17_builtins_registry.md)）+ **完整承接 `next/00 §1.7` 及 `§1.7.1` 存储/引用构造器良构与 11×7 组合矩阵至 `R02 §8`**（含 `E0301`/`E0302`/`E0331`/`E0353`/`W0302`/`W0304`/`E0304`/`E0305`/`E0327`/`E0515`）；补桩清理原 `core/01` 全部 `D1`/`D3`/`D3f`（2 正例） |
| **`R03`** | [`docs/design/specs/reference/03_traits_and_generics.md`](../../design/specs/reference/03_traits_and_generics.md) | 876 | 87,891 | 承接 `next/01` §1–§5（剥离历史附录 A/B）：§1 Trait 契约、`BoundAlias`、`@operator` 14 算符、`delegate`（标 `E0109` 门禁与 `skip=m6`）、空块盖章与里氏法则、`P-24` 不相交特化 `IT-1`–`IT-9`；§2 三态 `dyn` 胖指针（`P-25`/`P-38`/`G-43` `E0215`）、`VTable`、`sizeof`/`alignof`/`typeid`/`CanonicalTypeKey`、安全向下转型；§3 三位一体泛型（保留全部 L2“目标值（待实测）”）、`JnTypeDict` 十元组、`JnWitnessDict`、`G-46` 类型集字段投影、常量泛型、泛型函数名作值、推断优先级；**修正原 `next/01 §4` 编号倒挂**：统一为 §4.1 五特征自动推导表 → §4.2 擦除载体谓词封闭表（单一出处）→ §4.3 容器值语义与 `GcTrace`（同步已废止的 arena 冻结 `Vec` 口径指向 `arena []T`）；§5 规范性正反例拆清为 1 正例 + 3 个独立 `expect=` 反例（`E0211`/`E0512`/`E0507`）+ 跨包 `E0506` 示意，全章合计 6 正例 + 6 独立 `expect=` 反例 + 1 `skip=m6`（清零原 `D3=5`/`D3f=4`/`D5=1`） |
| **`R04`** | [`docs/design/specs/reference/04_errors_and_effects.md`](../../design/specs/reference/04_errors_and_effects.md) | 619 | 49,657 | 承接 `core/04` §1–§7（剥离历史附录 A/B）：§1 三层错误截断与 `pub error`（64 位复合码、合成 `message()`/`declared_message()`/`format()`、`E0218`）；§2 16B ABI（保留 L2“目标值（待实测）”）、Tier-1 载荷与 `parent` 链、§2.5 `ErrorTrace`（标明随 `v0.4` [`C01 §1.5`](../../design/specs/candidate/01_concurrency_and_fiber.md) 生效）；§3 向下还原补桩清 `D3f`；§4 `raise`/`?`/`??`/`catch` 与通道相容；§5 Effect 推导、6 标签集、`std`/`[ffi]` `E0505`/`E0514`、`uncheck` + `BoundsProver` 完整 `K1`–`K5`、`DropEff`；§6 故障三级分级、12 行核心故障表与 `FaultCode` 17 枚举值、故障路径析构；**§7 彻底拆清正式章最后 1 处 `G-05` 混写块（原 `core/04:348`）**为 2 个完整 `jenny` 正例 + 8 个独立 `expect=` 反例（`E0217`×3/`E0203`/`E0711`/`E0202`/`E0211`/`E0218`）+ 跨包 `E0204` 示意，全章合计 5 正例 + 8 独立 `expect=` 反例 |
| **`R05`** | [`docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md`](../../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md) | 445 | 50,124 | 合并 `surface/02` §1–§7 与 `surface/03` §1–§6（剥离历史附录）：§1 双文件配对、三级可见性、`E0114`/`E0115`/`E0118` 与 §1.1 结构体字段可见性 `FV-1`–`FV-6`（`E0519`）；§2 `.jni` 双区结构与两阶段契约验证（含 `G-37` 内建故障例外）；§3 包管理、`Tapestry.toml` 双重门禁、`[ffi]`、`[build]` `gc_policy`、跨包 `Trait impl` 可见性隔离、`.jni`/`.jn`/`.jnsum` 三平面、`builtin`/`std` 正交分层（对齐 `R17 §0` 单源双出）；§4 `.` 唯一路径与名字解析（`E0110`/`E0316`–`E0318`/`E0347`/`E0350`）；§5 零信任盲测隔离（去除退役 `E0905` 删注）与经 `jenny check` 0 诊断 + `jenny run` 2/2 通过的 `ring_buffer.jni`/`.jn` 双文件范例；§6 `new` 家族统一入口与 `drop`/取出语义；§7 内建核心语义表面（签名 100% 委托 [`R17`](../../design/specs/reference/17_builtins_registry.md)）；§8 最小标准库模块表、`E0339` 与 `std.mem` 受控白盒原语（`swap`/`replace`/`take`）；补桩清理原 `surface/03` 全部 3 处 `D3f`（3 正例） |

### 逐节 1:1 覆盖防漏勾单

- [x] `surface/01 §1`–`§5` → 合并去重入 `R01 §1`–`§6`（`§1.2`/`§1.3` 已归 `R14`；`§2.1` 显式 `return` 终止性六条零丢失、`§4.3` 正例与 `F5` 口径保留），剥离 `附录 A`/`B`
- [x] `next/00 §2`–`§9` & `附录 B.2 第 7 条` 4 项解析消歧规则 → 完整入 `R01 §1`–`§7`（条件位抑制构造、裸 `Ident` 绑定消歧、块尾值 × ASI 显式 `;` 才贬为语句、`is TypePath { ... }` 字段模式消歧全部扶正入正文），剥离 `附录 B`
- [x] `core/01 §1`–`§8` + `next/00 §1.7`/`§1.7.1` → `R02 §1`–`§9`（`§1.7`/`§1.7.1` 组合矩阵完整落 `R02 §8`，`i128`/`u128`/`f16` 门禁一句并入 `R02 §1`，剥离 `附录 A`）
- [x] `next/01 §1`–`§5` → `R03 §1`–`§5`（修正 `§4` 编号倒挂为 `§4.1` 五特征 → `§4.2` 擦除载体谓词封闭表 → `§4.3` 容器值语义与 `GcTrace`，保留全部 L2“目标值（待实测）”，剥离 `附录 A`/`B`）
- [x] `core/04 §1`–`§7` → `R04 §1`–`§7`（`§6`/`§7` 调序使故障分级为 `§6`、正反例语料为 `§7`；完整保留 `K1`–`K5` 与 `DropEff`；拆清最后 1 处正式章 `G-05` 混写块 `core/04:348`；剥离 `附录 A`/`B`）
- [x] `surface/02 §1`–`§7` + `surface/03 §1`–`§6` → `R05 §1`–`§8`（完整保留 `FV-1`–`FV-6`、双文件范例、`std.mem` 白盒原语、内建签名委托 `R17`；剥离两卷历史附录）
- [x] 卫生红线：5 份文档共 2,754 行 / 296,655 字节；`0` 删除线、`0` 处 `✅`/`❌` 代码混写块、`0` 处回链 `archive/` 或 `memory/draft/`、`0` 处旧 `core/`/`surface/`/`next/` 引用、`0` 处指向未落盘 `./10`–`13` 的相对路径链接；未触及任何旧规范卷、`R06`–`R09`/`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 或台账。

---

## 2. 提交

- `6ee6cd2f`：`[agy-code] docs(spec): Spec-Clean-1 净版誊写——新建第一篇正式章（R01–R05）并拆清最后 1 处正式章 G-05 混写块，5 章零债 D1/D3/D3f/D4/D5 全 0、regress 46/46`（新建 5 份正式章，2,754 行 / 296,655 字节）
- 后续 `docs(tasks)` 提交：本任务日志与交接单 `## 完成情况汇总`

---

## 3. 验证（全部为实测结果）

1. **单章零债机检（5 章全过，连信息级 `D4` 均为 `0`）**：
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/01_declarations_expressions_and_control_flow.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`；5 正例 + 1 `skip=m6`）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/02_type_system.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`；2 正例）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/03_traits_and_generics.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`；6 正例 + 6 独立 `expect=` 反例 + 1 `skip=m6`）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/04_errors_and_effects.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`；5 正例 + 8 独立 `expect=` 反例）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`；3 正例；另 §5.2 `ring_buffer.jni` + `.jn` 双文件独立送 `jenny check` 0 诊断、`jenny run` 2/2 通过）。
2. **诊断码与 `@属性` 补盲扫检**：
   - `scanSpecDocs` 扫检 `R01`–`R05`（分别对照新 `R15` 与旧 `next/08`）：`0` 未登记码、`0` 错全名；
   - `scanSpecAttributes` 扫检 `R01`–`R05`（分别对照新 `R16` 与旧 `next/09`）：`0` 未登记 `@属性`。
3. **跨章节号与反例非空洞自检**：
   - 脚本核验 `R01`–`R05` 全部 **296** 处带相对链接的跨章 `§y.z` 引用与全量 `R01`–`R09`/`R14`–`R17`/`C01`–`C02 §y` 引用：命中目标章真实标题，失效 `0`；
   - 逐块回放全 5 章 **14 个** `expect=` 反例块实际诊断消息，确认每块均精确且唯一命中声称的诊断码与规则（无空洞反例）。
4. **文档链接、实施期回归与编排预检**：
   - `node compiler/tools/docs_audit.ts --all`：退出码 `0`（核心文档 228 个文件 `0` 失效链接，本单 5 份新章 `0` 失效链接）；
   - `cd compiler && node tools/regress.ts`：退出码 `0`，**`46 / 46` 项通过**（总耗时 447.6 秒；`E1`–`E3`、`E15`、`E26` 均 0 漂移）；
   - `cd compiler && node tools/regress.ts --catalog`：退出码 `0`，出处 `314` 个 ID 与清单 `314` 个 ID 一致；
   - `node tools/preflight.ts --task T-20261205-spec-clean-1-foundation --base develop`：将在 `docs(tasks)` 提交后的干净提交态执行并核实退出码 `0`。

---

## 4. 没做 / 交接

- 按交接单范围，本单不新建 `R10`–`R13`（留同批下一单 `Spec-Clean-3`），不修改任何旧规范卷、`R06`–`R09`/`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 或台账。
- 至此全部 3 处正式章 `G-05` 混写块（`core/02:430`、`core/03:247`、`core/04:348`）均已在新正式章中拆清，留待第 4 单 `Spec-Clean-Cutover` 切流并将 `R01`–`R17` 纳入 `ZERO_DEBT_VOLUMES` 后统一关闭 `G-05`。

---

## 需留意事项（告知）

1. **誊写示例验证中暴露的 2 处基线既有编译器缺陷（本单按范围不改编译器与台账，提请后续开单登记并修复）**：
   - **`catch err` 捕获错误联合 `T ! (E1 | AnyError)` 触发 `TyCoverageError`**：当被捕获函数返回联合错误（如 `authenticate(...) -> i64 ! (AuthError | AnyError)`）并在 `catch err { ... }` 内使用 `err` 时，现行编译器 `decl_check` 未给 `IdentExpr` `err` 写入类型，触发 `ty_coverage.ts:59` 内部错误 `TyCoverageError`（单错误 `! E` 与全擦除 `!` 正常）。为保持 `R04 §3` 示例零债过检且保留领域层 `T ! (AuthError | AnyError)` 签名，示例增加了一层经 `?` 截断为 `i64!` 的 `authenticate_any` 包装供 `login_handler` 捕获；
   - **`bounds_prover.ts:794` 漏检 `uncheck` 块尾表达式 `s.body.tail` 的序列冻结**：`scanTop` 处理 `UncheckStmt` 时只遍历 `s.body.stmts` 而未调用 `walkFreezeBlock(ctx, s.body, listed)`，导致 `uncheck(v) { v.push(1) }` 中单条无分号表达式落入 `tail` 时漏报 `E0202`。`R04 §7.9` 示例在 `v.push(1)` 后加了 `total = v.len()` 使 `v.push(1)` 位于 `stmts` 中以真实触发 `E0202`。
2. **源示例补桩与改写透明披露（清零 `D3`/`D3f` 与拆分 `core/04:348`）**：
   - `R01 §6.1`（原 `next/00:541` / `surface/01:129` 管道片段）：原片段使用了未声明的 `raw_text`/`trim`/`split`/`map`/`filter` 且在 `|>` 后接无参数类型闭包 `fn(e) => ...` 时现行检查器报 `E0348`（管道重排后的闭包参数省略推断能力缺口），已补桩为自包含可编译的 `Entry`/`boost`/`add_bonus`/`apply_step` 管道示例（同时展示第一参数注入与 `_` 占位符），并显式标注 `fn(e: Entry) => ...`；
   - `R01 §6.2.1`（原 `next/00:494` `iter fn`）：按 `Vec<T: NonView>` 约束给 `Seq<T: NonView>` 补齐 `NonView` 并将围栏标为 `jenny skip=m6`（实测精准命中 `E0109`）；
   - `R02 §4` / `§5`（原 `core/01:209`/`238`）：分别为 `HttpClientConfig` 包一层 `make_config` 函数、为 `NetEvent` 补 `pub struct Buffer { pub len: i64 }`；
   - `R03 §1.1`/`§1.3`/`§2.1`/`§2.3`/`§3.3`/`§4.3`/`§5`：为 `Codec` / `Drawable` / `inspect_widget` 补齐辅助声明；`to_managed` 改为 `own my_gc_btn: gc Button` 消除借用形参直接返回 `E0211`；`InstrumentedStore` 补桩并标 `skip=m6`（`delegate` 命中 `E0109`）；`bad_param`/`bad_self` 拆为两个独立 `expect=E0345` 块；白盒 `push` 伪代码（含 `...`）改标 `text`；`§5.1` 补桩为完整可编译正例（含 `heap dyn` 消费向下转型）；`§5.2` 拆清为 `expect=E0211`（`Button` 含 `heap i64` 使其成为真 `UniqueMove` 借用绑定）、`expect=E0512`、`expect=E0507`，跨包 `Tapestry.toml` 的 `E0506` 以 `text` 示意；
   - `R04 §7`（拆清原 `core/04:348` 混写块）：正例 `persist` 返回 `i64!` 以便 `catch err` 拿到 `AnyError` 演示 `parent: own err` 与 `into_parent()`；跨包 `Tapestry.toml` 才能触发的 `E0204`（`spec_audit.ts` 仅跑单模块 `checkModule` 不跑包清单校验）改标 `text` 示意，其余 8 个单模块反例均拆为独立非空洞 `jenny expect=CODE` 块；
   - `R05 §5.2`/`§6.1`/`§6.3`/`§8.1`：双文件 `ring_buffer.jni` + `.jn` 改用现行 `SlotBuf<T>` 替换旧占位 `buf: heap T` 并经 `jenny check` 0 诊断 + `jenny run` 2/2 实测通过；`alloc_demo` 给 `Packet` 加 `String` 字段使 `new heap own p0` 合法无 `W0203`；`std.mem` 原无体蓝图签名改标 `text` 并补充可编译 `swap_and_replace_demo` 正例。
3. **两处已对齐的既有规范同步与既有台账说明**：
   - `R03 §4.3`（原 `next/01:637`）与 `R05 §3.5`（原 `surface/02:168`）：源卷分别残留已废止的“Arena 冻结 `Vec`（`next/04 §8.2`）”与 `P-31` 前的“`next/10` 生成 `library/builtin/*.jni`”旧表述；净版已按已拍板并落地的 `P-07 §3.3.3`（`arena []T`）与 `P-31` / `R17 §0`（`library/builtin/*.jni` 为唯一手改真值源）同步；
   - `R02 §6` 第 5 条：忠实保留 `core/01 §6` 第 4 条关于 `heap? T` 与 `handle(own)? T` 解包空位特例的原义，未擅自替待裁定台账 [`G-57`](../../ledger/spec_gap_ledger.md) 拍板；
   - `R01 §6.1`：删去原 `next/00 §8.1` 末尾滞后于 `next/00 §3.4`（`E0351`）的一句过时 `?.` 报 `E0348` 附注，`?.` 规则统一归口于 `R01 §2.4`。
4. **并存期未落盘章引用形式**：按交接单要求，本单对尚未落盘的 `R10`–`R13` 一律书写纯短代号文本（如 `` `R11 §6` ``），未写入尚不存在的 `./10_*.md`–`./13_*.md` 相对路径链接。

---

## 流程摩擦

1. **交接单 §4.3 与编排基准 `--base` 不一致**：交接单 §4.3 要求运行 `preflight.ts --base origin/develop`，而本批前序单（`Spec-Clean-4`、`Spec-Clean-2`）按编排授权合入本地 `develop`（`6e720213`）未推送远端（`origin/develop` 仍在 `20575544`），用 `--base origin/develop` 会把前序单文件算入本单改动；本单按提示词口径使用 `--base develop` 运行 `preflight.ts`。
