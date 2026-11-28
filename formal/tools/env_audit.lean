/-
  formal/tools/env_audit.lean — X4 Lean 环境全量列举（T-20261127-formal-a2-pipeline-gates 返工 1）

  由 `node tools/formal_check.ts check --mode lean|all` 的 X4 以 `lake env lean tools/env_audit.lean` 调用，
  不再靠正则从源码猜声明（`open … in theorem` 等 `<命令> in <声明>` 组合、宏生成的声明都会被正则漏掉）。
  遍历导入环境里模块名以 `JennyCore` 开头的全部常量，逐行输出（formal_check.ts 的 parseEnvAudit 解析）：

    JENNY_X4 MOD <模块>               JennyCore.* 模块（formal_check 核对 formal/JennyCore 下每个 .lean 都已被导入）
    JENNY_X4 THM <名>                 源码声明的公开定理：thmInfo、非 private、非内部名、非结构投影、有声明位置
                                      ——这一集合必须与 audit_axioms.lean 的 #print axioms 登记表一一对应
    JENNY_X4 AXIOM <名><TAB><模块>    JennyCore.* 中的公理常量（含 run_cmd / addDecl 注入、native_decide 生成的
                                      *._native.native_decide.ax_*）——出现即失败
    JENNY_X4 DEP <名><TAB><公理, …>   任一常量（不论种类、是否 private、是否登记）的公理闭包非空时输出
                                      ——每个公理都必须在白名单 {propext, Classical.choice, Quot.sound} 内
    JENNY_X4 END total=<常量数> thms=<THM 行数>    结束标记；缺失即判失败（脚本中途报错或输出被截断）

  白名单只在 tools/formal_check.ts 的 ALLOWED_AXIOMS 定义一处，本脚本只列举、不判定。
-/
import Lean
import JennyCore

open Lean Elab Command

#eval show CommandElabM Unit from do
  let env ← getEnv
  for m in env.header.moduleNames do
    if (`JennyCore).isPrefixOf m then
      IO.println s!"JENNY_X4 MOD {m}"
  let mut total := 0
  let mut thms := 0
  for (n, ci) in env.constants.map₁.toList do
    let some idx := env.getModuleIdxFor? n | continue
    let some mod := env.header.moduleNames[idx.toNat]? | continue
    unless (`JennyCore).isPrefixOf mod do continue
    total := total + 1
    if ci matches .axiomInfo _ then
      IO.println s!"JENNY_X4 AXIOM {n}\t{mod}"
    if ci matches .thmInfo _ then
      if !isPrivateName n && !n.isInternal && !env.isProjectionFn n && (← findDeclarationRanges? n).isSome then
        thms := thms + 1
        IO.println s!"JENNY_X4 THM {n}"
    let axs ← collectAxioms n
    unless axs.isEmpty do
      IO.println s!"JENNY_X4 DEP {n}\t{", ".intercalate (axs.toList.map toString)}"
  IO.println s!"JENNY_X4 END total={total} thms={thms}"
