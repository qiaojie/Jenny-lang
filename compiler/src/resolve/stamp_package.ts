// ============================================================================
// resolve/stamp_package —— 给包里每个已装载模块写类型身份（S2.1b-4 D56，设计 §4.4）
//
// 类型身份（`TypeName.declKey`）由名字解析写在 Core 节点上。被检文件在 `resolveModule` 里写；索引范围里其余模块
// （依赖、同包模块；效果推导遍历 `pkg.modules`，孤儿规则读各模块的 impl 目标）在各自的视角下静默写一遍。
// 键只取决于声明所在模块，与从哪个单元看它无关，所以同一个包只需要写一次；`inferEffects`、`checkOrphanImpls` 的直接调用方
// （测试、工具）也经这里，不依赖谁先跑了检查。
// ============================================================================

import { coreOf } from "../core/lower.ts";
import { moduleKeyOf } from "../core/ast.ts";
import type { ModuleFile, TypeName } from "../core/ast.ts";
import { packageOf, type LoadedPackage } from "../module/package.ts";
import { resolveModule, stampTypes } from "./resolver.ts";

const stamped = new WeakMap<LoadedPackage, readonly TypeName[]>();

/** 对 `pkg.modules` 的每个模块写类型身份；返回仍没有身份的用户类型名（应为空，非空是内部错误）。同一个包只做一次 */
export function stampPackage(pkg: LoadedPackage): readonly TypeName[] {
  const done = stamped.get(pkg);
  if (done !== undefined) return done;
  const allMods = pkg.modules.map((m) => coreOf(m.file));
  const modPkgs = new Map<ModuleFile, string>(pkg.modules.map((m, i): [ModuleFile, string] => [allMods[i]!, packageOf(m)]));
  const unstamped: TypeName[] = [];
  for (let i = 0; i < pkg.modules.length; i++) {
    unstamped.push(...stampTypes(allMods[i]!, allMods.filter((_, j) => j !== i), { current: packageOf(pkg.modules[i]!), of: modPkgs }));
  }
  stamped.set(pkg, unstamped);
  return unstamped;
}

/**
 * 生成用：给一次 `generateJs` 的全部输入（同一个 VM 里装载的模块，`jenny run` 不经检查器）写类型身份。视角是各输入自己的导入；
 * 输入彼此都算同一个包（运行期不判可见性）；模块键相同的输入（`.jni` 蓝图与它配对的 `.jn`）互为蓝图
 */
export function stampInputs(files: readonly ModuleFile[]): readonly TypeName[] {
  const same = new Map<ModuleFile, string>(files.map((f): [ModuleFile, string] => [f, "<gen>"]));
  const unstamped: TypeName[] = [];
  for (const f of files) {
    const key = moduleKeyOf(f);
    const pair = files.filter((g) => g !== f && f.module !== null && g.module !== null && moduleKeyOf(g) === key);
    const rest = files.filter((g) => g !== f && !pair.includes(g));
    unstamped.push(...resolveModule(f, pair, rest, { current: "<gen>", of: same }, true).unstamped);
  }
  return unstamped;
}
