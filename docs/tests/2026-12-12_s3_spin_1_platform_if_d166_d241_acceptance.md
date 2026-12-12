# 验收报告：T-20261211-s3-spin-1-platform-if-d166-d241（P-30 切片 1：静态/平台 `@spin if` + `R19` 落卷 + 闭环 `D166` / `D241`）

- **验收方**：`claude-acceptance`（独立验收线）
- **日期**：2026-12-12
- **待验提交**：`7df34881`（相对 merge-base `0ff1f5d3`，改动 88 个文件；核心代码提交 `cc2cc39f2` / `8c90a115b` / `9ee879cc2` / `3ba5773ef`）
- **基线对照副本**：`/tmp/jenny_orch_export_1cp16i`（只读，merge-base）
- **留出探针目录**：[`docs/tests/2026-12-12_s3_spin_1_acc_probes/`](./2026-12-12_s3_spin_1_acc_probes/)
- **结论**：**退回返工**（verdict `REWORK`，返工性质 `local_fix`，可由编排器直接交回实施线）

---

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 通过 50/50（复用 PREFLIGHT `31dcfd68`；E16x `--full` 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `100 / 42 / 5 / 214 / 163 / 33 / 13` |
| `impact_scan` | 可比文件 9482 个；预测清单之外的变化 **0** 处 |
| 新种子 fuzz `1008089001` | 退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz `1008089002`（`--gc-fault`） | 退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

无硬红线，无 `impact_scan` 预测外变化。

## 2. 实施方数字核对（验收线在验收 worktree / 临时副本实测）

| 实施方自报 | 验收线复核 | 结论 |
| :--- | :--- | :--- |
| 23 条新增 `spec_corpus` 语料全部通过 | `spec_corpus --only=<23 个 ID>`：run **23/23** 通过 | 属实 |
| `spin_if_tests.ts` 21 项全部通过 | `node tests/sema/spin_if_tests.ts`：**21 个**用例全部通过 | 属实 |
| `regress 50/50`、`E16` 3333/3333、`E50` clang 80+4 | 与主控事实块一致 | 属实 |
| 回撤变异 M1–M4 全部击杀 | 验收线独立 5 刀（见 §4）全部击杀 | 属实 |

## 3. 代码审阅与留出探针

### 3.1 审阅范围

`compiler/src/sema/spin_prune.ts`（全文）、`compiler/src/sema/target_config.ts`（全文）、`module/package.ts` 裁剪落点（`mergePairedAst` / `scanEdges` 之前）、`check_file.ts` / `sema/check.ts` 接线、`verify/gc/gc_policy.ts` 委托、`tools/c99_diff.ts` 32 位 jrt 侧 `TargetConfig` 同源、`R19` / `R14` / `R15` / `R01` / `R05` 规范改动、台账与提案状态行。

### 3.2 五维留出探针（全部通过）

探针包 `a11_five_dim_pkg/`：`prov.jn`（顶层三分支 `@spin if` 产出 `pub const K` / `pub fn plat` / `pub struct S`）、`other.jn`（同名 `plat` 异源，按 `target_pointer_width` 分流）、`bp.jni` + `bp.jn`（蓝图声明、实现按 `spin.profile` 分流）、`pk.jn`（本地值位 `@spin if` + 模块限定 `prov.plat()` / `prov.S` / `prov.K` + 成员导入 `{plat}` / `{compute}` + 同名异源 `other.plat()`）。

| 维度 | 目标 | jrt | C99 |
| :--- | :--- | :---: | :---: |
| 本地 / 模块限定 / 成员导入 / 同名异源 / 配对 | linux x86_64 64 位 debug（期望 10208411） | ✅ | ✅ |
| 同上 | linux 32 位 `--build-profile=release`（期望 20005211） | ✅ | ✅ |
| 同上 | linux 32 位 `--release`（同上） | ✅ | ✅ |
| 同上 | windows 64 位 debug（期望 20207422） | ✅ | ✅ |
| 负对照 | linux 下断言 windows 期望值 | 断言失败 ✅ | `CONTRACT_VIOLATION` ✅ |
| 未覆盖分支 | macos（`prov` 第三分支无 `S` / `K`） | `E0347` 拒绝 ✅ | — |

其他留出探针：

| 探针 | 结果 | 判定 |
| :--- | :--- | :--- |
| `p02b` / `p15`（D241 原探针） | 零 ICE；`p15` 报 `E0201_USE_AFTER_OWN` | ✅ |
| `p01` / `p02` / `p07` / `p07c` 正例、`p07d` 未选中分支语法错 `E0105`、`p14a` `pub @spin fn` 报 `E0109` | 符合交接单 | ✅ |
| `a06` 死分支内 `@spin fn` / `const fn` / `const {}` | 零诊断（死分支不进门禁） | ✅ |
| `a07` 活分支 `const fn` | `E0109` | ✅ |
| `a09` 值位缺 `else` | `E0345` | ✅ |
| `a10` 未知 `spin.nope`、`"solaris"` | 各报 `E0344` | ✅ |
| `a08` `--target=i686-unknown-linux-gnu` 求值 `spin.target_arch` | `E0344` 失败关闭；不含 `@spin` 的构建不受影响 | ✅ |
| `a12` 依赖模块内 `spin.nope` | 导入方检查时如实报出 `E0344`，run / C99 拒绝执行 | ✅ |
| `a13` `.jni` 的 `jenny_test` 围栏内写 `@spin if` | `E0105_JNI_PARSE_ERROR`（检查 `.jni` 和配对 `.jn` 都报） | ✅ |
| `--target=wasm32-wasi --target-bits=64` | CLI 参数冲突报错 | ✅ |
| **`a01` `spin.target_os == "freestanding"`** | **报 `E0344`（误拒规范合法值）** | ❌ **缺陷 1** |
| **`a02` `spin.target_os == "none"`** | **零诊断放行（集合外取值被接受）** | ❌ **缺陷 1** |
| **`a03` `while e is E.A(v) { @spin if v ... }`** | **`E0347_UNDECLARED_NAME`（R19 §2.3 规定为 `E0344`）** | ❌ **缺陷 2** |
| **`a04` `@safe("probe") val k ...; @spin if k`** | **`E0347`（R19 §2.3 规定为 `E0344`）** | ❌ **缺陷 2** |
| `a05` `while is` 绑定与模块 `const` 同名 | resolver `E0316` 兜底拒绝，不能穿透 | 仅诊断码问题，无健全性影响 |

### 3.3 发现的缺陷（均为本单引入）

**缺陷 1（主要）：`spin.target_os` 封闭值集实现与规范不一致——`"freestanding"` 被写成了 `"none"`。**

- 规范：`R19 §3` 属性表（本单新建）、`P-30 §3.2.1` L122、交接单 §2.2、本单自己登记的 `G-65` 都写的是 `{"linux", "macos", "windows", "wasi", "freestanding"}`。
- 实现：`compiler/src/sema/target_config.ts:10`（`TargetOs` 类型）、`:16-22`（`SPIN_TARGET_OS_SET`）、`:257-258`（三元组 `none` / `elf` / `eabi` / `wasm32-unknown` 映射为 `"none"`），以及 `jenny_cli.ts` 的 `--target-os` 校验和帮助文案（“仅允许 linux、macos、windows、wasi 或 none”）。
- 后果：
  1. 规范合法的 `spin.target_os == "freestanding"` 被 `E0344` 误拒；`--target-os=freestanding` 被 CLI 当作非法参数拒绝；
  2. 规范集合外的 `"none"` 被接受，`spin.target_os == "none"` 零诊断通过，违反 `R19 §3`“与封闭集合之外的字符串字面量比较直接报 `E0344`”；
  3. 对裸机三元组（如 `riscv64-unknown-none-elf`）按规范应得 `"freestanding"`，现在得到的是集合外的值。
- 测试覆盖：`spin_if_tests.ts`、23 条语料和 `c99_diff` G8 都没有出现过 `freestanding` 或 `none`，所以门禁全绿也没测出来。
- 性质：规范一致性缺陷（静态规则的接受/拒绝边界错误），不涉及内存或类型健全性，`metrics.soundness_defects` 不计入。根因清晰，属局部修复。

**缺陷 2（次要）：局部绑定收集漏了两种形态，诊断码与 `R19 §2.3` 不符。**

- `R19 §2.3` 规定：引用运行期局部变量或形参报 `E0344`；`E0347` 只用于“既非局部绑定、亦非本模块常量、亦非已导入符号”的名字。第 0 步核对补充也要求局部绑定收集“覆盖全部绑定形态”。
- 漏掉的形态：
  1. `while <expr> is <Pattern>` 引入的绑定（`spin_prune.ts` `pruneStmt` 的 `WhileStmt` 分支没有对 `cond` 调用 `collectCondIsBindings`）；
  2. 带语句级属性的 `val` / `var`（`AnnotatedStmt`，如 `@safe("…") val k = …`）：`pruneBlock` 只认裸 `ValStmt` / `VarStmt` / `GuardStmt`，没有拆开 `AnnotatedStmt.stmt`。
- 后果：两种情形都报 `E0347`“未声明的标识符”，而不是 `E0344`。程序照样被拒绝；与模块 `const` 同名时由 resolver 的 `E0316` 兜底，**不会**穿透到模块常量（探针 `a05` 实测），所以没有健全性影响。

### 3.4 已核对且合格的要点

- **裁剪时机**：`module/package.ts:823-826` 在 `mergePairedAst` / `scanEdges` 之前裁剪；撤回变异 MC（§4）会让活分支的 `import` 边丢失，说明这一步确实生效。
- **零残留断言**：`sema/check.ts:124` `assertNoUnprunedSpinIf`；撤回变异 MD 让 `p02b` 在断言处带位置报内部错误，失败关闭有效，D241 不会再静默流到 `synth`。
- **值位判定**：只有块尾继承外层值位，非块尾 `ExprStmt` 一律按语句位（`pruneBlock`）；函数体块尾按返回类型是否为 `void` 决定。
- **短路**：`&&` / `||` 两侧各一刀撤回变异都被 `E0109-P6` 抓住。
- **单源**：`verify/gc/gc_policy.ts:resolveEffectiveGcPolicy` 改为委托 `sema/target_config.ts:resolveEffectiveGcPolicyCore`；`c99_diff.ts:1448-1475` 的 jrt 侧 `parseSource` / `load` 与 C99 侧使用同一个 `effTarget.targetPtrBytes`。
- **CLI 撞名**：新参数为 `--build-profile`，`run --profile` 保留原义。
- **规范同步**：`R14` 照抄拍板文法（`MetaIdent`、独立 `ConstFnDecl` 且 `-> TypeExpr` 必填）；`R15` 只扩充 `E0344` 说明，没有预占新码；`R01` / `R03` / `R05` / `R16` 同步。

## 4. 撤回变异（临时副本 `/tmp/acc_spin1_mut`，测完已删除）

| 刀 | 变异 | 变红用例 | 恢复后 |
| :--- | :--- | :--- | :--- |
| MA | 去掉值位缺 `else` 检查（`pruneSpinIfExpr` 首个判断） | `E0345-N453`、`E0345-N454`（缺 `E0345`） | 23/23 绿 |
| MB | 去掉 `&&` 左假短路 | `E0109-P6`（多 `E0109`） | 绿 |
| MOR | 去掉 `\|\|` 左真短路 | `E0109-P6`；`spin_if_tests` 短路用例断言失败 | 绿 |
| MC | `package.ts` 不采用裁剪结果（模拟裁剪晚于 `scanEdges`） | `spin_if_tests` #2（`reachableModules` 为空）；留出探针 `a11` 报 5 条 `E0347` | 绿 |
| MD | 非块尾语句位 `@spin if` 原样保留（D241 路径） | `p02b` 与 `spin_if_tests` 在 `assertNoUnprunedSpinIf` 处抛带位置内部错误 | 绿 |

5/5 全部击杀，关键修复不是空转。

## 5. 修法性质判定

| 修复 / 实现项 | 验收线判定 | 依据 |
| :--- | :--- | :--- |
| `sema/spin_prune.ts` 名字解析前裁剪 + 零残留断言（D241 / D166） | **根本解决** | 唯一裁剪遍，按 `NON_CHILD_KEYS` 通用遍历，没有按语法形状特判 |
| `sema/target_config.ts` 单源 `TargetConfig` + `resolveEffectiveGcPolicyCore` | **根本解决**（但封闭值集取值有误，见缺陷 1） | `gc_policy` 优先级只留一份；指针位宽承接既有参数 |
| `parseAtDecl` 保留 `vis`、`@spin expr` 退役、未放开形态 `E0109` | **根本解决** | 走登记文法 + `feature_gate`，没有绕路 |
| `backend/js/gen.ts` `targetPtrBytes` 透传 | **根本解决** | 消除 jrt 32 位硬编码 8 |
| 临时补丁 | 0 项 | 与实施方自报一致；`patch_census` 合计 `100/42/5/214/163/33/13`，preflight 第 8 项通过 |

## 6. 返工清单

1. **【缺陷 1】`spin.target_os` 封闭值集改回规范值 `"freestanding"`**：把 `compiler/src/sema/target_config.ts` 的 `TargetOs` 类型、`SPIN_TARGET_OS_SET` 和 `parseTargetTriple` 中 `none` / `elf` / `eabi` / `wasm32-unknown` 的映射目标从 `"none"` 改为 `"freestanding"`；同步修改 `jenny_cli.ts` 的 `--target-os` 取值校验与帮助文案。补回归：
   - (a) `--target-os=freestanding` 下 `spin.target_os == "freestanding"` 选中分支（正例）；
   - (b) `spin.target_os == "none"` 报 `E0344`（反例）；
   - (c) `--target=riscv64-unknown-none-elf` 推导出 `"freestanding"`；
   - (d) 对 5 个字符串属性的每个封闭值各做一次“合法比较不报错”的扫描（防止同类笔误再出现）。
2. **【缺陷 2】局部绑定收集补齐 `while … is` 与 `AnnotatedStmt`**：`pruneStmt` 的 `WhileStmt` 分支对 `cond` 调用 `collectCondIsBindings`，把绑定加入循环体的局部集合；`pruneBlock` 遇到 `AnnotatedStmt` 时按内层 `ValStmt` / `VarStmt` 收集绑定。两种形态各补 1 条“引用局部名报 `E0344`”回归（参照留出探针 `a03` / `a04`），并纳入局部绑定撤回变异 M4。
3. 修完后更新任务日志与交接单汇总（实测数字、变异结果），重跑 `regress --full`。

## 需留意事项（告知）

- 本轮发现的两项缺陷都是本单引入，已列入返工清单，未新登记台账。
- `D166` / `D241` 维持“待独立验收”，本轮不追加“已验收”状态；`P-30` 提案状态行和 `docs/plan/todo.md` 也不动。
- 门禁覆盖面提醒：`spin.*` 封闭值集目前没有“每个合法值都能比较”的穷举测试，因此 `regress` 全绿也没测出缺陷 1；返工项 1(d) 补上。
- `G-65`（封闭值集未覆盖 32 位 x86/ARM、BSD）仍待用户裁定，与本轮缺陷无关。

## 流程摩擦

- 无。
