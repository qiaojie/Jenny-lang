# T-20261118-d178-blueprint-signature：配对的 `.jni` 与 `.jn` 签名不一致报新码 `E0114`（D178）——任务日志

- **执行：** `claude-code`。分支 `fix-1118`（三单共用，第三单），起点 `0695b53d`（`D189` 单的日志提交）。
- **交接单：** [`T-20261118-d178-blueprint-signature`](../../handoff/T-20261118-d178-blueprint-signature.md)。
- **提交：** 代码、规范、语料、台账一个提交；日志与汇总在其后的提交（哈希见 `git log`）。
- **状态：** 自检通过，待独立验收。台账 `D178` 已改为“已修，待独立验收”；同类扫描新登记 `D194`～`D198`。
- **修法性质：** 根本。配对签名比较只有一个定义处（`frontend/blueprint_signature.ts`），由配对装载点 `parsePairedModule` 一处调用；没有第二份比较逻辑。

## 1. 先定位（任务单第 1 条）

配对检查有两条路径，实测都经 `module/package.ts` 的 `parsePairedModule`：

- 单文件 `check x.jn`：`frontendRun` → `loadPackage(file)` → `parsePairedModule`；
- 包加载：同一函数。

诊断走 `ctx.diags`（包级诊断，`manifestDiags` → `checkModuleGraph`），所以比较放在 `mergePairedAst` 之前、两侧都解析干净之后。`checkMissingImpls`（`E0104`，“蓝图有而 `.jn` 缺实现”）是另一件事，不重复。

## 2. 做了什么

1. **规范与登记（先改真值源，再 sync）：**
   - `surface/02_modules_and_blueprint.md` §1 新增“签名一致”条，附录 A 登记 `E0114`；
   - `next/08_diagnostics_registry.md` 新增 `E0114` / `E0114_BLUEPRINT_SIGNATURE_MISMATCH`（E、现行）；
   - `diag-sync` 生成 `registry.gen.ts`（+1 行）；`frontend/forbid.ts` 导出 `E0114`；
   - `tests/diagnostics/run_tests.ts` 的硬编码计数 130 → 131、已用名 97 → 98（E11 起初因此红，已改），回测清单 E11 行同步。
2. **实现：** `frontend/blueprint_signature.ts`（新）导出 `blueprintSignatureMismatches(bp, im)` 与 `FIX_E0114`。比较成分按用户裁定全部都比：函数名（配对键）、类型形参与常量形参（个数、顺序、约束）、接收者模态、形参个数与顺序及每个形参的名字 / 模态 / 类型、可变参数、返回类型、错误域。类型走 `ser`：展开别名、impl 形参与方法类型形参按位置归一（改名不算不一致）；`! AnyError` 与省略目标的 `!` 等同；联合错误域无序。配对口径与 `E0104` 一致：自由函数按名字，impl 方法按 `implEntityKey` 加名字，trait 里的方法不参与。诊断落在 `.jn` 的函数声明上，消息列出差异的每个成分。
3. **装载点：** `package.ts` 的 `parseRawModuleFile` 返回 `{file, clean}`；`parsePairedModule` 在两侧都存在且都解析干净时调用比较。

## 3. 语料与先红

语料 `compiler/tests/spec_corpus/E0114/` 共 17 条，都是包形态（同目录 `case.jn` + `case.jni`）：

| 类别 | 用例 |
| :-- | :-- |
| B04 `get` 的七种改法 | N1 形参类型、N2 形参模态、N3 形参名、N4 错误域、N5 返回类型、N6 形参个数、N7 接收者模态 |
| 其余签名成分 | N8 类型形参约束、N9 类型形参个数、N10 常量形参、N11 自由函数形参类型、N12 泛型 impl 的方法形参实例 |
| 反例（解析错） | N13 `.jn` 有语法错且签名不一致：只报 `E0105` |
| 正例 | P1 完全一致（`good()` 里断言值）、P2 别名两个方向、P3 `.jn` 省略可见性、P4 impl / 方法类型形参按位置改名 |

**先红（起点 `0695b53d` 的 `src`，新语料原样）：** N1～N12 共 12 条红（缺 `E0114`）；N13、P3、P4 绿；P1、P2 在 `spec_corpus` 里是“驱动豁免”（带参 / 泛型函数驱动合成不出实参），标了 `exec: driver` 原因，值断言由 `good()` 的真执行承担。

## 4. 门禁（工作树实测，未提交状态；提交后代码不再变）

- `regress` **39 / 39**（E16 **1580 条**：run 1524 / 1524、gap 52、known 4，覆盖 123 / 123 码；E11 19 项全过；E23 差分健全性缺陷 0（内存）/ 0（类型）；E24 0 / 0；E39 71 格不符 0）。`--catalog` 出处 309 个 ID、清单 309 个 ID，一致。
- 四项 `*-check`：`grammar-check` 零漂移；`diag-check` 131 码 / 20 别名 / 23 panic 名一致；`attr-check` 11 个属性一致；`builtin-check` 27 类 / 352 方法一致。
- `fuzz --n 3000 --seed 20261122`（`D178` 最初抽到它的种子）：健全性缺陷 0（内存）/ 0（类型）。新种子 `--seed 20261123`：0 / 0。
- `impact_scan`（起点树对工作树，3282 个文件）：**零变化**——`library/`、`benchmarks/`、既有语料没有一处新报 `E0114`，没有改它们去迁就。该扫描在补 N13 之前跑，之后只增了一个语料目录。
- `patch_census`（对 `0695b53d` 的 `compiler/src` + `runtime`）：S / F / T / R / W / K / G 各列合计与起点完全相同（51 / 21 / 6 / 267 / 103 / 36 / 9）；本单没有碰这些文件。

## 5. 撤回变异（工作树的导出副本，每刀改一处，跑 `spec_corpus --verbose`，每刀后恢复；基线无红格，恢复后无红格）

| 刀 | 改动 | 变红 |
| :-- | :-- | :-- |
| 1 | 去掉形参名比较（`p.name !== q.name` → `false`） | `E0114-N3`（仅此一条） |
| 2 | 类型比较不展开别名（`alias` 恒为 `undefined`） | `E0114-P2`（仅此一条；别名正例误报） |
| 3 | 去掉形参模态比较 | `E0114-N2`（仅此一条） |
| 4 | impl 形参不按位置归一（保留原名） | `E0114-P4`（仅此一条） |
| 5 | `parsePairedModule` 里不调用比较 | `E0114-N1`～`N12` 共 12 条（只有这 12 条） |
| 6 | 去掉 `clean` 守卫（`bpRaw.clean && implRaw.clean` → `true`） | **没有任何语料变红**（见 §6） |

任务单要求的两刀（形参名、别名展开）都在内且都变红。

## 6. 与任务单的出入、已知局限

- **`clean` 守卫不可区分：** 第 6 刀没有语料变红；另外手工试了“语法错在函数体内”和“语法错在别的函数”两种 `.jn`，去掉守卫输出完全一致（只有 `E0105`）。解析出错时本来就走不到 `E0114`，守卫是防御性的，现在没有可观察的行为差别。`E0114-N13` 固定的是可见行为“解析错时不叠加签名差异”，不区分守卫，注释里已写明。
- **别名只认这一对文件里声明的 `type`：** 跨模块导入的别名在 `blueprint_signature.ts` 里不可见，两侧写法不同（一边写导入的别名、一边写原类型）会按不一致报。当前 `library/` 与 `benchmarks/` 无此写法（`impact_scan` 零变化），但这是已知的误报面，没有登记成条目（还没有出现实例）；需要时由验收线决定是否登记。
- **可见性、属性不在比较成分里：** 任务单列的成分不含它们；`.jn` 省略可见性是允许的（`E0114-P3`）。这两项与其他三类扫描发现一起登记，见 §7。
- 台账 `D178` 条目里“`E0317` 没有覆盖方法形参类型”的说法，验收线已纠正（`E0317` 是重名），本单用新码，没有借用。

## 7. 同类扫描与新登记（任务单第 4 条；都只登记，本单不修）

在临时目录做配对探针，`check` 与 `run --fn main` 实测：

| 台账 | 探针 | 实测 |
| :-- | :-- | :-- |
| `D194` | `.jni` `pkg fn g`，`.jn` `pub fn g` | `check` 零诊断，`run` 通过 |
| `D195` | `.jni` 有 `@operator("+")`，`.jn` 没写 | `check` 零诊断，`run` 报 `illtyped`（不支持的运算 rec + rec）；**这一条是接受后执行失败，Major**。反过来（`.jni` 无、`.jn` 有）`check` 零诊断、`run` 通过 |
| `D196` | `.jni` `enum E { A, B }`，`.jn` `enum E { A, B, C }` 并 `match` 到 `C` | `check` 零诊断，`run` 通过（以 `.jn` 为准；跨模块 `match` 的后果未测） |
| `D197` | `.jni` `struct S { n: i64 }`，`.jn` 多字段或字段类型不同 | 构造 / 使用时报 `E0314` / `E0339` / `E0345`（以 `.jni` 为准，报的是用法错误）；不构造、不用时 `check` 零诊断、`run` 通过 |
| `D198` | `.jn` 多一个 `pub fn extra`，`.jni` 没声明 | `check` 零诊断 |

`D196` 与 `D197` 对照：枚举以 `.jn` 为准、结构体以 `.jni` 为准，类型体的合并方向不统一，需要用户裁定“`.jn` 能否重述类型体”。

## 8. 复现命令

```
node compiler/tools/spec_corpus.ts --verbose | grep E0114
node compiler/tools/regress.ts && node compiler/tools/regress.ts --catalog
node compiler/src/jenny.ts check compiler/tests/spec_corpus/E0114/E0114-N3/case.jn
```
