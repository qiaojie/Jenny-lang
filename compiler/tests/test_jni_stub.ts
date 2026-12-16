// ============================================================================
// tests/test_jni_stub —— 测试夹具辅助：按 R05 §1 Q4/Q6 为无 .jni 的临时包 .jn 自动拆分 .jni 蓝图存根
// 仅限 compiler/tests/** 测试夹具使用，不进入编译器主干。
// ============================================================================

import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
import { printModule } from "../src/frontend/ast_printer.ts";
import type { ImplDecl, ImplMember, ModuleFile, TopDecl } from "../src/frontend/surface_ast.ts";

const NON_BODY_KINDS = new Set([
  "StructDecl",
  "EnumDecl",
  "ErrorDecl",
  "TraitDecl",
  "TypeAliasDecl",
  "ConstDecl",
  "StaticDecl",
]);

function stripFnBody(fn: Extract<TopDecl, { kind: "FnDecl" }>): Extract<TopDecl, { kind: "FnDecl" }> {
  return {
    ...fn,
    attrs: fn.attrs.filter((a) => a.name !== "safe" && a.name !== "trusted"),
    mask: null,
    decreases: undefined,
    body: null,
  };
}

/**
 * 将一段临时测试用的 `.jn` 源码拆分为配对 `{ jni, jn }`：
 * - `.jni` 承接全部 `module`、`import`、`pub`/`pkg` 无体声明、函数签名与 `impl` 签名；
 * - `.jn` 剥离已移入 `.jni` 的无体声明（符合 Q4=4A）与 `impl` 关联常量（符合 D264），保留函数体与私有定义。
 * 若源码存在解析错误则返回 `{ jni: null, jn: src }` 原样透传。
 */
export function splitPairedFixture(src: string, filePath = "fixture.jn", forceStub = false): {
  readonly jni: string | null;
  readonly jn: string;
} {
  const lx = lex(src, filePath);
  if (lx.diagnostics.some((d) => !d.code?.startsWith("W"))) return { jni: null, jn: src };
  const pr = parseTokens(lx.tokens, filePath);
  if (pr.diagnostics.some((d) => !d.code?.startsWith("W"))) return { jni: null, jn: src };

  const bpItems: TopDecl[] = [];
  const jnItems: TopDecl[] = [];
  let hasExport = false;

  for (const it of pr.file.items) {
    if (it.kind === "ModuleDecl") {
      bpItems.push(it);
      jnItems.push(it);
    } else if (it.kind === "ImportDecl") {
      bpItems.push(it);
      jnItems.push(it);
      if (it.isPub) hasExport = true;
    } else if (it.kind === "ImportCDecl") {
      jnItems.push(it);
    } else if (NON_BODY_KINDS.has(it.kind)) {
      const vis = (it as { readonly vis: "pub" | "pkg" | null }).vis;
      if (vis === "pub" || vis === "pkg") {
        bpItems.push(it);
        hasExport = true;
      } else {
        jnItems.push(it);
      }
    } else if (it.kind === "FnDecl") {
      if (it.vis === "pub" || it.vis === "pkg") {
        bpItems.push(stripFnBody(it));
        jnItems.push({ ...it, contracts: [] });
        hasExport = true;
      } else {
        jnItems.push(it);
      }
    } else if (it.kind === "ImplDecl") {
      const bpMembers: ImplMember[] = [];
      const jnMembers: ImplMember[] = [];
      for (const m of it.members) {
        if (m.kind === "FnDecl") {
          if (it.forType !== null || m.vis === "pub" || m.vis === "pkg") {
            bpMembers.push(stripFnBody(m));
            jnMembers.push({ ...m, contracts: [] });
            hasExport = true;
          } else {
            jnMembers.push(m);
          }
        } else if (m.kind === "ConstDecl") {
          if (m.vis === "pub" || m.vis === "pkg") {
            bpMembers.push(m);
            hasExport = true;
          } else {
            jnMembers.push(m);
          }
        } else {
          bpMembers.push(m);
          jnMembers.push(m);
        }
      }
      if (bpMembers.length > 0) {
        const bpImpl: ImplDecl = { ...it, members: bpMembers };
        bpItems.push(bpImpl);
      }
      if (jnMembers.length > 0) {
        jnItems.push({ ...it, members: jnMembers });
      }
    } else {
      jnItems.push(it);
    }
  }

  if (!hasExport && !forceStub) {
    return { jni: null, jn: src };
  }

  const bpMod: ModuleFile = { ...pr.file, items: bpItems };
  const jnMod: ModuleFile = { ...pr.file, items: jnItems };
  const jni = `\`\`\`jenny_decl\n${printModule(bpMod).trimEnd()}\n\`\`\`\n`;
  const jn = `${printModule(jnMod).trimEnd()}\n`;
  return { jni, jn };
}
