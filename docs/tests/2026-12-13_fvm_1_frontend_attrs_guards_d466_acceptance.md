# 验收报告：T-20261212-fvm-1-frontend-attrs-guards-d466（`FVM-1`：`P-41` Phase 1 前端语法 / `@verify`·`@trusted` / `E08xx` / 纯度检查 / `E43` 第 9 条 + 闭环 `D466`）

- **验收方**：`claude-acceptance`（编排批次 `B-20261212-fvm-1`，首轮）
- **验收对象**：分支 `orch/T-20261212-fvm-1-frontend-attrs-guards-d466` @ `187630ae`（相对 merge-base `54cb428a` 改动 111 个文件）
- **基线对照**：merge-base 只读导出副本 `/tmp/jenny_orch_export_5GAxef`
- **留出探针**：[`2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/`](./2026-12-13_fvm_1_frontend_attrs_guards_d466_acceptance_probes/README.md)（63 个单元，含 2 个跨包探针、4 个配对 `.jni`/`.jn` 探针）
- **结论**：**退回返工**（`REWORK`；1 处本单引入的 `E0801` 纯度检查漏报路径、1 处解析器与 EBNF 不一致、1 处规范正文漏同步）

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | 50/50 通过（复用 PREFLIGHT `044631cf` 实测；E16x `--full` 本次实跑通过，3401 条 × 5 遍 + CLI 抽检 16 条差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S=100 F=42 T=5 R=214 W=163 K=33 G=13`（与实施方自报一致，增量 0） |
| `impact_scan` | 可比文件 9516 个，预测外变化 0 |
| 新种子 fuzz | 种子 `741214001`：退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计 0，R5b 0 |
| fuzz `--gc-fault` / `formal_check` | 未跑（未触及触发路径；主控判定） |
| 关键分项 | E1 文法四方一致（151 产生式）；E2 158 码；E3 18 属性；E8 解析 35/35；E16 3379/3379；E36 冲突 0；E37 9/9；E38 通过；E43 137 文件 0 违规、自检 47/47；E50 通过 |

**实施方数字核对**：交接单“完成情况汇总”所列 `regress` 50/50、`catalog` 一致、`impact_scan` 预测外 0、`patch_census` 合计、`lower_import_guard` 137 文件 / 47 自检、`state_guard` 9/9 均与事实块一致；`spec_corpus --cross-check` 实施方报 278.9 s、事实块本次实跑 301.7 s（两次独立实跑，差异 0 结论一致）；实施方 fuzz 种子 `741214000` 与主控种子 `741214001` 为两次独立实测，均为 0 缺陷。未发现未实测数字。

## 2. 第 0 步与范围核对

- 第 0 步设计卡（任务日志 §1–§11）答齐交接单 §3 五问；`D466` 全仓实扫后发起的 Q1 已由用户拍板选 **B**（块结尾 `}` 语句自终结免 `;`，非块语句同行无 `;` 报 `E0105`），实现与 `R14 §1.4` / 附录 A `Block` 新文按 B 落地。
- 并发隔离红线：`R03`、`R19`、`library/builtin/*.jni`、`syntax/spin_meta/`、`verify/ownership/`、`backend/lower/`、`backend/c99/`、`runtime/jrt.ts`、`runtime/c99/`、`library/std/`、`formal/` 实查 `git diff 54cb428a 187630ae` 均零改动。
- 交接单 §2.2 写“复用现有 `R05 §2.2` 契约纯度检查路径”；实施方第 0 步实查现行编译器并无该路径，改为新建单源模块 `verify/spec_purity.ts` 并登记唯一新码 `E0801`（在设计卡 §3.2 第 3 条写明依据）。属范围内合理落地，但正是该模块的“自行重解析被调者”导致下文 R1。

## 3. 留出探针结果（五维）

全部探针在待验提交与 merge-base 基线上并列实跑，原始输出见探针目录 README。

| 维度 / 主题 | 探针 | 结果 |
| :-- | :-- | :-- |
| `D466`（本地） | `a01`–`a13` | ✅ 非块语句同行（`val`/赋值/`return`/调用/尾表达式/`drop`/`break`/`continue`/语句级属性/跨行表达式/括号内多行闭包之后）均报 `E0105`；块结尾语句（`if`/`match`/带标签 `while`/`for`/`guard`）同行免 `;` 零诊断；闭包体、`if` 分支块、`match` 臂块内同样生效 |
| 循环头 / 函数头解析 | `b01`–`b05`、`b08`–`b13` | ✅ `decreases` 作变量、字段、行首赋值、条件内比较零歧义；同行 / 多行子句、`{` 另起一行、带标签、`while x is P` 与字段模式后接 `invariant` 正确；重复 / 空 `decreases` 报 `E0105` |
| 子句顺序 | `b06`、`b07` | ❌ **R2**：`while … decreases … invariant … {` 与 `fn … decreases n requires … {` 被接受（附录 A 规定 `invariant` 在前、函数 `decreases` 在全部契约之后） |
| 定型 | `c01`–`c06` | ✅ `invariant` 非 `bool`、`decreases` 为 `f64`/`bool`/结构体、函数 `decreases` 非整型均报 `E0345`；`u8`/`usize`/`i32`/类型别名/泛型 `T: Int` 放行；循环体内局部不可见（`E0347`）；`for` 迭代变量与 `while-is` 绑定可见 |
| 纯度（本地） | `d01`–`d07`、`d11`–`d13`、`d15`–`d17`、`d19`、`d20` | ✅ `mut` 实参 / `mut` 形参、本地 `mut self` 方法、传递 IO 效果、写捕获闭包、函数值间接调用、`old(...)`/`result`、trait 默认 `mut self` 方法、泛型结构体方法、枚举方法、`Vec.pop`、关联函数 `mut` 形参均报 `E0801`；纯函数 / 只读方法 / 用户只读算符放行 |
| 纯度（泛型约束 / `dyn`） | `d14`、`d18` | ❌ **R1**：`fn f<T: Tick>(mut t: T)` 中 `invariant t.tick()`（`tick(mut self)`）与 `heap dyn Tick` 上的 `x.tick()` 零诊断 |
| 纯度（成员导入 / 模块限定 / 跨包 / 配对 `.jni`） | `e01`、`e02` | ⚠️ 自由函数路径全部命中（模块限定 `a.noisy`、成员导入 `noisy`、`a.mutp(mut i)`）；❌ **R1**：跨模块用户类型 `C` 的 `mut self` 方法 `c.tick()` 零诊断（依赖包带或不带 `.jni` 均漏） |
| 同名异源 | `d11` | ✅ 自由函数 `tick(c)`（纯）放行、同名方法 `c.tick()`（`mut self`）报 `E0801`，各自按来源判定 |
| 属性 | `f01`–`f07` | ✅ `@verify` 三档 / 无参 / 空括号；未知档位、空串、非字符串、多参、重复报 `E0112`；挂 trait / enum / error / 语句报 `E0112`；`@trusted` 挂 fn 与 6 类简单语句放行，缺参 / 空串 / 多参 / 挂 struct / 挂 `while` / 挂 `if` 报 `E0112`；`const fn` 与 trait 无体方法带 `decreases` 报 `E0105` |
| 配对 `.jni`/`.jn` | `g01`–`g04` | ✅ 档位不一致报 `E0114`（`@verify` ≡ `@verify("contracts")` 归一化生效）；`.jn` 省略沿用、私有函数 / 结构体直接标注、函数 `decreases` 不参与配对；`.jni` 写 `decreases` 报 `E0105_JNI`、写 `@trusted` 报 `E0112`；`.jni` 未写而 `.jn` 同键新增报 `E0114` |
| 擦除 | `h01` | ✅ 含 `@verify`/`@trusted`/循环与函数规约的程序在 `jrt` 与 C99（`run --backend=c99 --fn check_all`）均通过，剥离规约版本两后端结果一致（`sum_to(10) = 59`） |
| 基线探针 | `2026-12-11_p41_fv_mvp_review_probes/{b2,b3,x1,x2,x17}` | ✅ `b2`/`x1` 仅剩探针自身调用未声明 `print` 的 `E0347`（解析通过）；`b3`、`x2` 零诊断；`x17` 报 `E0105` |
| `jenny verify` 占位 | CLI | ✅ 文本与 `--json` 两种输出均退出码 2 |

## 4. 撤回变异（在 `/tmp` 导出副本上做，测后删除）

| 编号 | 变异 | 结果 |
| :-- | :-- | :-- |
| M1 | 关掉 `parseBlock` 同行缺 `;` 判定 | `E0105-N40` 变红 ✅（仅 1 条语料锁住） |
| M2 | `isBlockEndedStmt` 恒为 false | `E0105-P6` 变红 ✅ |
| M3 | `sema/check.ts` 不汇入 `specPurityDiags` | `E0801` 11 条中 10 条变红 ✅ |
| M4 | 去掉 `@verify` 档位白名单 | `E0112-N26`、`N27` 变红 ✅ |
| M5 | 去掉 `attrText` 的 `@verify` 归一化 | `E0114-P28` 变红 ✅ |
| M6 | `while` 不调用 `checkLoopSpecs` | `E0345-N456`/`N457`（合并 develop 后顺延为 `N460`/`N461`）变红（`ty_coverage` 覆盖不变式同时报内部错误）✅ |
| G1–G4 | `check_file.ts` 反向 `import type` `fv/`；`fv/` 导入 `verify/`；`jenny_cli.ts` 顶层静态导入 `fv/index.ts`；`jenny_cli.ts` 非字面量 `import()` | `lower_import_guard` 均报 1 处违规 ✅ |

关键守卫均非空转。

## 5. 修法性质判定（逐项）

| 修复 / 交付 | 性质 | 说明 |
| :-- | :-- | :-- |
| `D466`：`parseBlock` 同行缺分隔报 `E0105` + 块结尾语句豁免 | **根本** | 按 Q1=B 规则落地，`R14 §1.4` 与附录 A 同批改；`isBlockEndedStmt` 的语句种类表即规范列举的块结尾语句集合，不是按形状特判。`alreadyErrAtStart` 去叠报只影响诊断条数 |
| 循环 `invariant`/`decreases`、函数 `decreases` 解析与换行吸收 | 根本（有 R2 偏差） | 走解析器层 `skipSemis`，`lexer.ts` 零修改；但子句顺序比附录 A 宽（R2） |
| `@verify`/`@trusted` 登记与校验 | 根本 | 走 `R16` → `attr-sync` 真值源；`blueprint_signature.attrText` 对 `@verify` 缺省档位的归一化是按属性名的局部分支，规模小、语义上属该属性定义，可接受 |
| `E0345` 定型 | 根本 | 复用 `check` / `satisfiesCandidateSet(INT_SET)` |
| `E0801` 纯度检查（`verify/spec_purity.ts`） | **有缺陷（R1）** | 新模块自行按名字和本模块 `DeclIndex` 重解析被调方法，查不到就静默放行，与模块头注释“失败关闭”不符 |
| `E43` 第 9 条 + `src/fv/` 懒加载 | 根本 | 规则与自检齐全，变异 G1–G4 全部拦下 |
| `patch_census` | 增量 0 | 未新增补丁 / 临时措施 |

## 6. 返工项

### R1（本单引入 · `E0801` 漏报）：方法调用解析落空时纯度检查静默放行

- **现象**（3 条路径，同一根因）：
  1. 接收者是**其他模块 / 依赖包的用户类型**：`e01`/`e02` 中 `var c: C`（`C` 来自 `lib.a`）的 `invariant c.tick()`（`pub fn tick(mut self)`）零诊断；同一写法放在本模块（`d02`）能报 `E0801`；
  2. 接收者是**带 trait 约束的类型形参**：`d14` `fn f<T: Tick>(mut t: T, …)` 中 `invariant t.tick()`（`trait Tick { fn tick(mut self) -> bool }`）零诊断；
  3. 接收者是 **`dyn` trait 对象**：`d18` `mut x: heap dyn Tick` 的 `invariant x.tick()` 零诊断。
- **根因**：`spec_purity.ts#checkCall` 的点分调用分支先后查 `builtinHostOf` → `userHostKeyOf` + `lookupMethodFn`（只认本模块 `idx.methods` 与按裸名唯一匹配的 `idx.memberAll`），全部落空后只剩 `callNode.inst.callParamModes` 兜底，而 `callParamModes` 不含接收者 `self` 的模式，于是直接 `return`。这等于在检查器之外另做一套方法解析，凡是它不认识的调用形态都放行。`IdentExpr` 分支末尾（既不是已知函数也不是函数类型时）同样静默 `return`。
- **为何算本单缺陷**：`R05 §2.2` 与 `R15` 的 `E0801` 新文写明“调用含 `mut`/`own` 形参的函数”须报错，任务日志 FC 清单和模块头也承诺“失败关闭”。`P-41` 后续 `FVM-2` 的验证健全性以规约纯度为前提。运行期规约被擦除，所以这不会造成内存违例，但它是本单新增静态检查对违例程序的漏报，计入 `soundness_defects = 1`。
- **返工要求**：
  - 被调方法的 `self` 模式与签名应取自检查器已经解析好的结果（例如由 `decl_check` 在调用点 `Inst` 上记录被调声明或接收者模式），不要在 `spec_purity` 里再做一套平行查表。若确实做不到，对“用户方法 / trait 方法 / `dyn` 方法查不到声明”的情况一律失败关闭报 `E0801`，`IdentExpr` 分支同样处理；
  - 补正式语料：跨包用户类型 `mut self` 方法（含 `Tapestry.toml` 依赖）、泛型约束 trait 方法、`dyn` trait 方法各至少 1 条 `E0801-N`，另配同形只读方法（`self`）的 `E0801-P`，防止失败关闭误伤；
  - 做撤回变异，确认上述新语料能锁住修法。

### R2（本单引入 · 解析器与 EBNF 不一致）：规约子句顺序比附录 A 宽

- **现象**：`b06` `while i < n decreases n - i invariant i >= 0 { … }`、`b07` `fn f(n) -> i64 decreases n requires n >= 0 { … }` 零诊断。附录 A 写 `WhileStmt/ForStmt = … Expr , { InvariantClause } , [ DecreasesClause ] , Block`、`FnHeader = … [ MaskClause ] , { ContractClause } , [ DecreasesClause ]`，即 `decreases` 必须在最后。
- **根因**：`parseLoopClauses` 与 `parseFnDecl` 的子句循环对 `invariant` / `requires` / `ensures` / `decreases` 不分先后都接受。
- **返工要求**：按 EBNF 收紧：出现 `decreases` 之后再遇到 `invariant`（循环）或 `requires` / `ensures`（函数），报 `E0105`。补 2 条 `E0105-N` 语料。若实施方认为规范应当改成不限顺序，那是改语言，须先提请用户裁定，不能只改编译器。

### R3（文档 · 规范正文漏同步）

- `R01 §2.3`（`01_declarations_expressions_and_control_flow.md` 第 87 行）“条件位一律抑制构造表达式”列出的契约子句仍只有 `requires` / `ensures` / `invariant`；`R14 §1.4.1` 第 2 条本单已补上 `decreases`。两处须同步。

## 7. 需留意事项（告知）

1. **新登记台账 `D471`**（基线既有，本单范围外，🟡 Minor）：条件位里的圆括号不会复位构造表达式抑制，所以 `while (B { v: n }).v > 0 { … }`、`if (B { v: 1 }).v > 0 { … }` 都报 `E0105`。这与 `R14 §1.4.1` 第 2 条、`R01 §2.3`“确需时外加圆括号”不符。merge-base 基线 1:1 复现，本单新增的 `invariant` / `decreases` 规约位也受影响。已领正式号 `D471` 登记，不计入本单 `soundness_defects`。
2. **`@verify` 挂 trait 方法声明被接受**（`f04`）：附着位置表 `FnDecl` 在语法上也覆盖 trait 内的无体方法声明。`P-41` 只写 Phase 1 是 `FnDecl`、`StructDecl`，Phase 2 扩到 `TraitDecl`，没有专门说 trait 方法声明。现行文字下不算违规，建议 `FVM-2` 定 VC 生成口径时一并明确。
3. **`decreases` 不接受 `i128`**：`INT_SET` 只含 MVP 整型；`i128`/`u128` 按 `R02` 仍处 `E0109` 门禁，暂不影响。
4. **`condEndsWithBlock` 的换行吸收对 `if` 也生效**（`b12`）：`if p is P { x: v }` 换行再写 `{`，基线和本单都拒，只是报错文字变了（现在报“期望块起始 `{`”），没有改变接受 / 拒绝结果。
5. **`invariant` 可调用内部含 `assert` 的函数**（`d13`）：发散 / panic 不在 `E0801` 禁止清单里，符合现行 `R05 §2.2` 文字；`panic_free` 档的语义留给 `FVM-2`。
6. `D466` 的同行缺 `;` 判定目前只有 `E0105-N40` 一条正式语料锁住（变异 M1），返工时可顺手补几条内层块 / 闭包体的反例。

## 8. 流程摩擦

无。

## 9. 台账与提案收尾

结论为退回返工：`D466` 不追加“已验收”，`P-41` 提案状态行与 `docs/plan/todo.md` 不改；只新增 `D471`（开放）。
