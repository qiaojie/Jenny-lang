// ============================================================================
// core_decl —— 模块结构与类型/契约声明特性（附录 A.1 + A.2）
// module / import / pub / pkg / error / enum / struct / trait / impl
// ============================================================================

import { mergeSpans, type SourceSpan } from "../../frontend/span.ts";
import type { Parser } from "../../frontend/rd_parser.ts";
import type {
  Attribute,
  Expr,
  FieldDecl,
  ImplMember,
  StructMember,
  TopDecl,
  TraitMember,
  TypeExpr,
  TypeName,
  VariantDecl,
  Visibility,
} from "../../frontend/surface_ast.ts";
import type { SyntaxFeature } from "../feature.ts";
import { E0110, E0501, FIX_E0105, FIX_E0110, FIX_E0501 } from "../../frontend/forbid.ts";
import { ATTRIBUTES } from "../../attributes/registry.gen.ts";

/** ModulePath = Ident {"." Ident}（S4）；`::` 报 E0110 后按 `.` 继续 */
function parseModulePath(p: Parser): string[] {
  const path = [p.expectIdent("模块路径段").value];
  while ((p.at(".") || p.at("::")) && p.peek(1).kind === "ident") {
    if (p.at("::")) p.note(E0110, "路径分隔符 `::` 已删除。", FIX_E0110, p.peek().span);
    p.next();
    path.push(p.next().value);
  }
  return path;
}

function parseModuleDecl(p: Parser): TopDecl {
  const kw = p.expect("module");
  const path = parseModulePath(p);
  return { kind: "ModuleDecl", path, span: mergeSpans(kw.span, p.spanOfLast()) };
}

function parseImport(p: Parser, vis: Visibility | null): TopDecl {
  const kw = p.expect("import");
  if (p.peek().kind === "ident" && p.at("c") && p.peek(1).kind === "string") { // `c` 是上下文关键字（next/00 §1.2）
    p.next();
    const target = p.peek();
    if (target.kind !== "string") p.error(`import c 后期望字符串字面量，得到 \`${target.value}\``, target.span);
    else if (target.rawString === true) p.noteParseError("import c 目标路径须使用普通双引号字符串字面量 `\"...\"`（R14 附录 A `ImportDecl`）", "将反引号字符串改写为双引号字符串字面量。", target.span);
    p.next();
    p.expect("as");
    const alias = p.expectIdent("C 导入别名");
    return { kind: "ImportCDecl", target: target.value, alias: alias.value, span: mergeSpans(kw.span, alias.span) };
  }
  const path = parseModulePath(p);
  let names: string[] | null = null;
  let end = p.spanOfLast();
  // F4：`import a.b.*` 通配符导入——识别后报 E0501（原落 E0105 连锁）
  if ((p.at(".") || p.at("::")) && p.peek(1).value === "*") {
    if (p.at("::")) p.note(E0110, "路径分隔符 `::` 已删除。", FIX_E0110, p.peek().span);
    p.next();
    const star = p.next();
    p.note(E0501, "禁通配符导入。", FIX_E0501, mergeSpans(star.span, star.span));
    return { kind: "ImportDecl", isPub: vis === "pub", path, names, span: mergeSpans(kw.span, star.span) };
  }
  if ((p.at(".") || p.at("::")) && p.peek(1).value === "{") {
    if (p.at("::")) p.note(E0110, "路径分隔符 `::` 已删除。", FIX_E0110, p.peek().span);
    p.next();
    p.next();
    names = [p.expectIdent("导入符号名").value];
    while (p.at(",")) {
      p.next();
      names.push(p.expectIdent("导入符号名").value);
    }
    p.expect("}");
    end = p.spanOfLast();
  }
  return { kind: "ImportDecl", isPub: vis === "pub", path, names, span: mergeSpans(kw.span, end) };
}

/** pub/pkg 可见性前缀：消费后经骨架注册表二次分发 */
function parseVisibility(p: Parser): TopDecl {
  const visTok = p.next();
  return p.dispatchDecl(visTok.value as Visibility);
}

function parseFieldDecl(p: Parser): FieldDecl {
  const start = p.peek().span;
  let vis: Visibility | null = null;
  if (p.atAny(["pub", "pkg"])) vis = p.next().value as Visibility;
  if (p.at("...")) {
    p.next();
    const name = p.expectIdent("参数包字段名");
    p.expect(":", "参数包字段类型标注 `:`");
    const typeTok = p.expectIdent("参数包类型形参名");
    const type = { kind: "TypeName" as const, path: [typeTok.value], segArgs: [[]] as const, span: typeTok.span };
    let end = typeTok.span;
    if (p.at("=")) {
      const eq = p.next();
      p.noteParseError("参数包字段不允许写默认值", "删去参数包字段上的 `= 默认值`。", eq.span);
      end = p.parseExpr(0).span;
    }
    return { kind: "FieldDecl", vis, name: name.value, type, default: null, isPack: true, span: mergeSpans(start, end) };
  }
  const name = p.expectIdent("字段名");
  p.expect(":", "字段类型标注 `:`");
  const type = p.parseTypeExpr();
  let def = null;
  let end = type.span;
  if (p.at("=")) {
    p.next();
    def = p.parseExpr(0);
    end = def.span;
  }
  return { kind: "FieldDecl", vis, name: name.value, type, default: def, span: mergeSpans(start, end) };
}

/** VariantField：枚举 / 错误记录变体字段不设可见性修饰符（P-26 #2 / FV-10） */
function parseVariantField(p: Parser): FieldDecl {
  let start = p.peek().span;
  if (p.at("pub") || p.at("pkg")) {
    const vTok = p.next();
    start = vTok.span;
    p.error(`变体记录载荷字段不设可见性修饰符 \`${vTok.value}\`（字段随所属变体可见，P-26 FV-10）`, vTok.span);
  }
  const name = p.expectIdent("变体字段名");
  p.expect(":", "字段类型标注 `:`");
  const type = p.parseTypeExpr();
  let def = null;
  let end = type.span;
  if (p.at("=")) {
    p.next();
    def = p.parseExpr(0);
    end = def.span;
  }
  return { kind: "FieldDecl", vis: null, name: name.value, type, default: def, span: mergeSpans(start, end) };
}

function parseDelegateClause(p: Parser): StructMember & { kind: "DelegateClause" } {
  const kw = p.expect("delegate");
  const target = p.parseTypeName();
  p.expect("to"); // 上下文关键字（§1.2 未收录，B.2 待裁定 3）
  p.expect("self");
  p.expect(".");
  const member = p.expectIdent("委托目标字段名");
  return { kind: "DelegateClause", target, member: member.value, span: mergeSpans(kw.span, member.span) };
}

function parseVariant(p: Parser, allowMessage: boolean): VariantDecl {
  const name = p.expectIdent("变体名");
  let tuplePayload: TypeExpr[] | null = null;
  let recordPayload: FieldDecl[] | null = null;
  let end = name.span;
  if (p.at("(")) {
    p.next();
    tuplePayload = [];
    p.skipSemis();
    if (!p.at(")")) {
      for (;;) {
        tuplePayload.push(p.parseTypeExpr());
        if (!p.at(",")) break;
        p.next();
        p.skipSemis();
      }
    }
    p.expect(")");
    end = p.spanOfLast();
  } else if (p.at("{")) {
    p.next();
    recordPayload = [];
    // FieldList：逗号或换行分隔，允许尾逗号（2026-10-25 1C G9）
    for (;;) {
      p.skipSemis();
      if (p.at("}")) break;
      recordPayload.push(parseVariantField(p));
      if (p.at(",")) p.next();
      else if (!p.atKind("semi")) break;
    }
    p.skipSemis();
    p.expect("}");
    end = p.spanOfLast();
  }
  let message: string | null = null;
  if (p.at("=")) {
    // ErrorVariant = … ["=" StringLit]：错误变体文案（2026-10-25 E3）；enum 变体无此后缀
    const eq = p.next();
    if (!allowMessage) p.error("只有 `error` 变体可以声明文案 `= \"…\"`（enum 变体没有显式判别值）", eq.span);
    const lit = p.peek();
    if (lit.kind !== "string") p.error(`变体文案须为字符串字面量，得到 \`${lit.value}\``, lit.span);
    else if (lit.rawString === true) p.noteParseError("错误变体文案须使用普通双引号字符串字面量 `\"...\"`（R14 附录 A `ErrorVariant`）", "将反引号字符串改写为双引号字符串字面量。", lit.span);
    message = p.next().value;
    end = lit.span;
  }
  return { kind: "VariantDecl", name: name.value, tuplePayload, recordPayload, message, span: mergeSpans(name.span, end) };
}

/** 变体列表：EBNF 分隔符为 ( "," | "\n" )，换行已被 ASI 译为 semi */
function parseVariantBlock(p: Parser, allowMessage = false): VariantDecl[] {
  p.expect("{");
  const variants: VariantDecl[] = [];
  for (;;) {
    p.skipSemis();
    if (p.at("}")) break;
    variants.push(parseVariant(p, allowMessage));
    if (p.at(",")) p.next();
  }
  p.expect("}");
  return variants;
}

function parseErrorDecl(p: Parser, vis: Visibility | null, attrs: readonly Attribute[] = []): TopDecl {
  const kw = p.expect("error");
  const name = p.expectTypeDeclName("错误类型名");
  const variants = parseVariantBlock(p, true);
  return { kind: "ErrorDecl", attrs, vis, name: name.value, variants, span: mergeSpans(attrs[0]?.span ?? kw.span, p.spanOfLast()) };
}

function parseEnumDecl(p: Parser, vis: Visibility | null, attrs: readonly Attribute[] = []): TopDecl {
  const kw = p.expect("enum");
  const name = p.expectTypeDeclName("枚举名");
  const typeParams = p.at("<") ? p.parseTypeParams() : [];
  const variants = parseVariantBlock(p);
  return { kind: "EnumDecl", attrs, vis, name: name.value, typeParams, variants, span: mergeSpans(attrs[0]?.span ?? kw.span, p.spanOfLast()) };
}

/** 递归检查常量初值子树是否出现插值字符串字面量（P-06 v2.2 §3.1.2、R01 §2.3、R14 §1.6：禁入 const 初值，统一报 E0105） */
function findInterpStringSpan(node: unknown): SourceSpan | null {
  if (node === null || node === undefined || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findInterpStringSpan(item);
      if (hit !== null) return hit;
    }
    return null;
  }
  const rec = node as Record<string, unknown>;
  if (rec["kind"] === "InterpStringExpr" && rec["span"] !== undefined) {
    return rec["span"] as SourceSpan;
  }
  for (const [k, v] of Object.entries(rec)) {
    if (k === "span") continue;
    const hit = findInterpStringSpan(v);
    if (hit !== null) return hit;
  }
  return null;
}

/** ConstDecl = [AttributeList] [Visibility] "const" Ident ":" TypeExpr "=" Expr（P-17 §4.1） */
function parseConstDecl(p: Parser, vis: Visibility | null, attrs: readonly Attribute[] = []): TopDecl & { kind: "ConstDecl" } {
  const kw = p.expect("const");
  const name = p.expectIdent("const 常量名");
  p.expect(":", "const 类型标注 `:`（常量声明禁止省略类型，next/00 §2.4）");
  const type = p.parseTypeExpr();
  p.expect("=", "const 初值 `=`（编译期常量必须写出 `= Expr`，next/00 §2.4）");
  const value = p.parseExpr(0);
  const interpSpan = findInterpStringSpan(value);
  if (interpSpan !== null) {
    p.noteParseError("插值字符串字面量禁止出现在 const 常量初值中（R01 §2.3、R14 §1.6）。", FIX_E0105, interpSpan);
  }
  return { kind: "ConstDecl", attrs, vis, name: name.value, type, value, span: mergeSpans(attrs[0]?.span ?? kw.span, value.span) };
}

/** TypeAliasDecl = [AttributeList] [Visibility] "type" Ident [TypeParams] "=" (TypeParamConstraint | TypeExpr)（P-17 §2.4 / P-32 #2B） */
function parseTypeAliasDecl(p: Parser, vis: Visibility | null, attrs: readonly Attribute[] = []): TopDecl & { kind: "TypeAliasDecl" } {
  const kw = p.expect("type");
  const name = p.expectTypeDeclName("类型别名名");
  const typeParams = p.at("<") ? p.parseTypeParams() : [];
  p.expect("=", "类型别名 `=`");
  const first = p.parseTypeExpr(true);
  let targets: TypeExpr[] = [];
  let boundTargets: TypeName[] | null = null;
  if (p.at("|")) {
    targets = [first];
    while (p.at("|")) {
      p.next();
      targets.push(p.parseTypeExpr(true));
    }
    if (p.at("+")) {
      // P-32 #2B：允许 TypeUnionBound + TraitBounds（| 紧于 +）
      boundTargets = [];
      while (p.at("+")) {
        p.next();
        boundTargets.push(p.parseTypeName());
      }
      if (p.at("|")) {
        p.error("`+` 约束组合后不能再接 `|`；请将类型并集写在 `+` 之前，如 `i32 | i64 + Hash`", p.peek().span);
      }
    }
  } else if (p.at("+")) {
    if (first.kind !== "TypeName") {
      p.error("`+` 约束组合的每一项必须是 trait、类型集别名或约束别名名", first.span);
    }
    boundTargets = [first];
    while (p.at("+")) {
      p.next();
      boundTargets.push(p.parseTypeName());
    }
    if (p.at("|")) {
      p.error("`+` 约束组合后不能再接 `|`；请将类型并集写在 `+` 之前，如 `i32 | i64 + Hash`", p.peek().span);
    }
  } else {
    targets = [first];
  }
  const lastSpan =
    boundTargets !== null && boundTargets.length > 0
      ? boundTargets[boundTargets.length - 1]!.span
      : targets[targets.length - 1]!.span;
  return {
    kind: "TypeAliasDecl",
    attrs,
    vis,
    name: name.value,
    typeParams,
    targets,
    ...(boundTargets !== null ? { boundTargets } : {}),
    span: mergeSpans(attrs[0]?.span ?? kw.span, lastSpan),
  };
}

function parseStructDecl(p: Parser, vis: Visibility | null, attrs: readonly Attribute[] = []): TopDecl {
  const kw = p.expect("struct");
  const name = p.expectTypeDeclName("结构体名");
  const typeParams = p.at("<") ? p.parseTypeParams() : [];
  p.skipSemis();
  p.expect("{");
  const members: StructMember[] = [];
  for (;;) {
    p.skipSemis();
    if (p.at("}")) break;
    if (p.at("invariant")) {
      const inv = p.next();
      if (p.at("{")) {
        // InvariantBlock：invariant { expr ... }（各表达式之合取，C1.4 裁定）
        p.next();
        const exprs: Expr[] = [];
        for (;;) {
          p.skipSemis();
          if (p.at("}")) break;
          exprs.push(p.parseExpr(0));
        }
        const close = p.expect("}");
        members.push({ kind: "InvariantBlock", exprs, span: mergeSpans(inv.span, close.span) });
      } else {
        const expr = p.parseExpr(0);
        members.push({ kind: "InvariantClause", expr, span: mergeSpans(inv.span, expr.span) });
      }
    } else if (p.at("delegate")) {
      members.push(parseDelegateClause(p));
    } else if (p.at("@") || p.at("const") || (p.atAny(["pub", "pkg"]) && p.peek(1).value === "const")) {
      const mAttrs = p.parseAttributeList();
      let mVis: Visibility | null = null;
      if (p.atAny(["pub", "pkg"])) mVis = p.next().value as Visibility;
      p.checkAttributes(mAttrs, "ConstDecl");
      members.push(parseConstDecl(p, mVis, mAttrs));
    } else {
      members.push(parseFieldDecl(p));
    }
    if (p.at(",")) p.next(); // 成员以换行或逗号分隔，允许尾逗号（2026-10-25 1C G9）
  }
  p.expect("}");
  return { kind: "StructDecl", attrs, vis, name: name.value, typeParams, members, span: mergeSpans(attrs[0]?.span ?? kw.span, p.spanOfLast()) };
}

/** trait / impl 共用的成员函数头（FnHeader [Block]，含 [Visibility] ["iter"]） */
function parseMemberFn(p: Parser, inTrait = false): TopDecl {
  const attrs = p.parseAttributeList();
  let vis: Visibility | null = null;
  if (p.atAny(["pub", "pkg"])) vis = p.next().value as Visibility;
  if (p.at("@") && p.peek(1).value === "spin") {
    const at = p.next();
    p.next(); // spin
    if (inTrait) {
      p.noteParseError(
        "`trait` 中不允许声明 `@spin fn`（仅模块顶层与固有 `impl` 允许，R19 §5.1）",
        "请去掉 `@spin` 修饰符，或将该方法移至固有 `impl` / 模块顶层。",
        at.span,
      );
    }
    p.checkAttributes(attrs, "FnDecl");
    return p.parseFnDecl(vis, false, false, attrs, false, true, at.span);
  }
  if (p.at("const") && p.peek(1).value === "fn") {
    const cTok = p.next();
    if (inTrait) {
      p.noteParseError(
        "`trait` 中不允许声明 `const fn`（仅模块顶层与固有 `impl` 允许，R19 §3）",
        "请去掉 `const` 修饰符，或改为固有 `impl` / 模块顶层 `const fn`。",
        cTok.span,
      );
    }
    p.checkAttributes(attrs, "FnDecl");
    return p.parseFnDecl(vis, false, false, attrs, true);
  }
  let isIter = false;
  let isAsync = false;
  if (p.at("iter")) {
    const iterTok = p.next();
    isIter = true;
    if (inTrait) {
      p.noteParseError(
        "`trait` 中不允许声明 `iter fn`（仅模块顶层与固有 `impl` 允许，R01 §6.2 / R14 IterFnDecl）",
        "请去掉 `iter` 修饰符，或改为固有 `impl` / 模块顶层 `iter fn`。",
        iterTok.span,
      );
    }
  } else if (p.at("async") && p.peek(1).value === "fn") {
    p.next(); // async：上下文关键字（2026-10-25 1C G1）
    isAsync = true;
  }
  p.checkAttributes(attrs, "FnDecl");
  return p.parseFnDecl(vis, isIter, isAsync, attrs);
}

/** StaticDecl = [AttributeList] [Visibility] "static" Ident ":" TypeExpr "=" Expr（2026-10-25 1C G3） */
function parseStaticDecl(p: Parser, vis: Visibility | null, attrs: readonly Attribute[] = []): TopDecl {
  const kw = p.next(); // static（上下文关键字）
  const name = p.expectIdent("static 名");
  p.expect(":", "static 类型标注 `:`（模块级声明禁止省略类型，next/00 §2.4）");
  const type = p.parseTypeExpr();
  p.expect("=", "static 初始化式 `=`（初始化式必写，next/00 §2.4）");
  const value = p.parseExpr(0);
  return { kind: "StaticDecl", attrs, vis, name: name.value, type, value, span: mergeSpans(attrs[0]?.span ?? kw.span, value.span) };
}

const USER_ALLOWED_SUPERTRAIT_MARKERS: ReadonlySet<string> = new Set(["NonView", "Boxable", "ArenaStorable"]);

function parseTraitDecl(p: Parser, vis: Visibility | null, attrs: readonly Attribute[] = []): TopDecl {
  const kw = p.expect("trait");
  const name = p.expectTypeDeclName("trait 名");
  const typeParams = p.at("<") ? p.parseTypeParams() : [];
  let supertraits: import("../../frontend/surface_ast.ts").TypeName[] | undefined;
  if (p.at(":")) {
    const colon = p.next();
    const bounds = [p.parseTypeName()];
    while (p.at("+")) {
      p.next();
      bounds.push(p.parseTypeName());
    }
    if (p.allowBuiltinAttr) {
      supertraits = bounds;
    } else {
      const invalid = bounds.filter(
        (b) =>
          b.path.length !== 1 ||
          (b.segArgs[0]?.length ?? 0) !== 0 ||
          !USER_ALLOWED_SUPERTRAIT_MARKERS.has(b.path[0]!),
      );
      if (invalid.length === 0) {
        supertraits = bounds;
      } else {
        const boundNames = bounds.map((b) => b.path.join(".")).join(" + ");
        const badNames = invalid.map((b) => b.path.join(".")).join("、");
        p.noteParseError(
          `用户 trait 仅允许声明内建标记 \`NonView\` / \`Boxable\` / \`ArenaStorable\` 作为超 trait（\`trait ${name.value}: ${boundNames}\` 中的 \`${badNames}\` 不在白名单内，P-31 #18 / P-33 Q7-B′ / §9）`,
          `去掉不允许的超 trait \`${badNames}\`；一般约束组合请在泛型约束位写 \`T: ${name.value} + ${boundNames}\` 或使用约束别名`,
          mergeSpans(colon.span, p.spanOfLast()),
        );
      }
    }
  }
  p.skipSemis();
  p.expect("{");
  const members: TraitMember[] = [];
  for (;;) {
    p.skipSemis();
    if (p.at("}")) break;
    if (p.at("type")) {
      const typeKw = p.next();
      const assoc = p.expectTypeDeclName("关联类型名");
      let bounds = null;
      let end = assoc.span;
      if (p.at(":")) {
        p.next();
        bounds = [p.parseTypeName()];
        while (p.at("+")) {
          p.next();
          bounds.push(p.parseTypeName());
        }
        end = p.spanOfLast();
      }
      members.push({ kind: "AssocTypeDecl", name: assoc.value, bounds, span: mergeSpans(typeKw.span, end) });
    } else {
      members.push(parseMemberFn(p, true) as TraitMember);
    }
  }
  p.expect("}");
  return {
    kind: "TraitDecl",
    attrs,
    vis,
    name: name.value,
    typeParams,
    ...(supertraits !== undefined ? { supertraits } : {}),
    members,
    span: mergeSpans(attrs[0]?.span ?? kw.span, p.spanOfLast()),
  };
}

const PRIMITIVE_IMPL_TARGETS: ReadonlySet<string> = new Set([
  "i8", "i16", "i32", "i64", "isize",
  "u8", "u16", "u32", "u64", "usize",
  "f16", "bf16", "f32", "f64",
  "bool", "char", "str", "literal", "void", "never",
]);

function parseImplDecl(p: Parser): TopDecl {
  const kw = p.expect("impl");
  const typeParams = p.at("<") ? p.parseTypeParams() : [];
  const target = p.parseTypeName();
  let forType = null;
  if (p.at("for")) {
    p.next();
    forType = p.parseTypeExpr();
  } else if (!p.allowBuiltinAttr && target.path.length === 1 && PRIMITIVE_IMPL_TARGETS.has(target.path[0])) {
    p.noteParseError(
      `原语类型 \`${target.path[0]}\` 不允许编写固有 \`impl\` 块（仅允许 \`impl UserTrait for ${target.path[0]}\`）`,
      `删除固有 impl，或改为为该原语实现自定义 trait（impl MyTrait for ${target.path[0]}）。`,
      target.span,
    );
  }
  p.skipSemis();
  p.expect("{");
  const members: ImplMember[] = [];
  for (;;) {
    p.skipSemis();
    if (p.at("}")) break;
    if (p.at("delegate")) {
      members.push(parseDelegateClause(p));
    } else if (p.at("type")) {
      const typeKw = p.next();
      const assoc = p.expectTypeDeclName("关联类型名");
      p.expect("=");
      const bound = p.parseTypeExpr();
      members.push({ kind: "AssocTypeBinding", name: assoc.value, bound, span: mergeSpans(typeKw.span, p.spanOfLast()) });
    } else if (p.at("const") || (p.atAny(["pub", "pkg"]) && p.peek(1).value === "const")) {
      let mVis: Visibility | null = null;
      if (p.atAny(["pub", "pkg"])) mVis = p.next().value as Visibility;
      if (p.peek(1).value === "fn") {
        const cTok = p.next(); // const
        if (forType !== null) {
          p.noteParseError(
            "`impl Trait` 中不允许声明 `const fn`（仅模块顶层与固有 `impl` 允许，R19 §3）",
            "请去掉 `const` 修饰符，或将该方法移至固有 `impl`。",
            cTok.span,
          );
        }
        members.push(p.parseFnDecl(mVis, false, false, [], true) as ImplMember);
      } else {
        members.push(parseConstDecl(p, mVis, []));
      }
    } else {
      const mAttrs = p.parseAttributeList();
      let mVis: Visibility | null = null;
      if (p.atAny(["pub", "pkg"])) mVis = p.next().value as Visibility;
      if (p.at("@") && p.peek(1).value === "spin") {
        const at = p.next();
        p.next(); // spin
        if (forType !== null) {
          p.noteParseError(
            "`impl Trait` 中不允许声明 `@spin fn`（仅模块顶层与固有 `impl` 允许，R19 §5.1）",
            "请去掉 `@spin` 修饰符，或将该方法移至固有 `impl`。",
            at.span,
          );
        }
        p.checkAttributes(mAttrs, "FnDecl");
        members.push(p.parseFnDecl(mVis, false, false, mAttrs, false, true, at.span) as ImplMember);
      } else if (p.at("const")) {
        if (p.peek(1).value === "fn") {
          const cTok = p.next(); // const
          if (forType !== null) {
            p.noteParseError(
              "`impl Trait` 中不允许声明 `const fn`（仅模块顶层与固有 `impl` 允许，R19 §3）",
              "请去掉 `const` 修饰符，或将该方法移至固有 `impl`。",
              cTok.span,
            );
          }
          p.checkAttributes(mAttrs, "FnDecl");
          members.push(p.parseFnDecl(mVis, false, false, mAttrs, true) as ImplMember);
        } else {
          p.checkAttributes(mAttrs, "ConstDecl");
          members.push(parseConstDecl(p, mVis, mAttrs));
        }
      } else {
        let isIter = false;
        let isAsync = false;
        if (p.at("iter")) {
          const iterTok = p.next();
          isIter = true;
          if (forType !== null) {
            p.noteParseError(
              "`impl Trait` 中不允许声明 `iter fn`（仅模块顶层与固有 `impl` 允许，R01 §6.2 / R14 IterFnDecl）",
              "请将 `iter fn` 移至固有 `impl` 块。",
              iterTok.span,
            );
          }
        } else if (p.at("async") && p.peek(1).value === "fn") {
          p.next();
          isAsync = true;
        }
        p.checkAttributes(mAttrs, "FnDecl");
        members.push(p.parseFnDecl(mVis, isIter, isAsync, mAttrs) as ImplMember);
      }
    }
  }
  p.expect("}");
  return { kind: "ImplDecl", typeParams, target, forType, members, span: mergeSpans(kw.span, p.spanOfLast()) };
}

export const feature: SyntaxFeature = {
  name: "core_decl",
  tier: "mvp",
  covers: [
    "ModuleFile", "ModuleDecl", "ModulePath", "ImportDecl", "IdentList", "TopLevelDecl",
    "Visibility", "ErrorDecl", "ErrorVariant", "EnumDecl", "EnumVariant", "StructDecl",
    "FieldDecl", "VariantField", "FieldList", "InvariantClause", "InvariantBlock", "DelegateClause", "TraitDecl",
    "AssocTypeDecl", "AssocTypeBinding", "TraitMethodDecl", "ImplDecl", "ConstFnDecl", "ConstDecl", "TypeAliasDecl", "StaticDecl", "AttributeList", "Attribute", "AttrArg",
  ],
  declParser: {
    module: (p) => parseModuleDecl(p),
    import: (p, vis) => parseImport(p, vis),
    pub: (p) => parseVisibility(p),
    pkg: (p) => parseVisibility(p),
    error: (p, vis) => parseErrorDecl(p, vis),
    enum: (p, vis) => parseEnumDecl(p, vis),
    struct: (p, vis) => parseStructDecl(p, vis),
    const: (p, vis) => {
      if (p.peek(1).value === "fn") {
        p.next(); // const
        return p.parseFnDecl(vis, false, false, [], true);
      }
      return parseConstDecl(p, vis);
    },
    type: (p, vis) => parseTypeAliasDecl(p, vis),
    static: (p, vis) => parseStaticDecl(p, vis),
    trait: (p, vis) => parseTraitDecl(p, vis),
    impl: (p) => parseImplDecl(p),
  },
  gate: [
    {
      nodeKind: "Attribute",
      // 登记状态为 vnext 的属性（next/09）；未登记 / 退役 / 预留由解析阶段报 E0112
      matches: (n) => ATTRIBUTES.find((a) => a.name === (n as { name: string }).name)?.status === "vnext",
      production: "Attribute",
      reason: "该属性随 vNext 特性回归（状态见 next/09 属性登记表）",
      fixRecipe: "MVP 中去掉该属性",
    },
    {
      nodeKind: "DelegateClause",
      production: "DelegateClause",
      reason: "`delegate T to self.x` 委托 deferred（随 next/01 卷回归，附录 B.3）",
      fixRecipe: "MVP 替代：在 impl 块中手写转发方法",
    },
  ],
  corpusDir: "tests/parser/corpus",
};
