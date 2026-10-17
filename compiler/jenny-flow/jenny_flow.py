#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Jenny-Flow (v0.2) Stage 1 Compiler, Contract Weaver & C99 Transpiler.

Upgrades Jenny-Nano (v0.1) with Stage 1 capabilities:
  1. 16-Byte Register-Inline `JnAnyError` (`sizeof(JnAnyError) == 16`) via `jenny_rt.h`.
  2. 16-Slot Thread-Local Zero-Cost Error Trace RingBuffer (`trace_depth()`).
  3. In-place error recovery `catch err { ... }` and dynamic downcasting `err is Variant`.
  4. Pipe operator `x |> f(a, b)` linear dataflow expansion.
  5. Named arguments at call sites `f(key: val, ...)` verified against `.jni` blueprints.
  6. Optional types `T?` (`null`, `some(x)`) and null-coalescing `a ?? b`.
  7. LLM Tolerant Lexer recovery (harmless trailing `;` stripped & counted) + `--ai-json` diagnostics.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

CLANG_PATH = Path(r"C:\Tools\LLVM\bin\clang.exe")
ROOT_DIR = Path(__file__).resolve().parents[2]
RT_HEADER_PATH = ROOT_DIR / "compiler" / "jenny-flow" / "jenny_rt.h"


@dataclass
class FieldDecl:
    name: str
    ty: str
    default: Optional[str] = None


@dataclass
class StructDecl:
    name: str
    fields: List[FieldDecl] = field(default_factory=list)
    invariants: List[str] = field(default_factory=list)
    is_stack_view: bool = False


@dataclass
class EnumDecl:
    name: str
    variants: List[str] = field(default_factory=list)


@dataclass
class ParamDecl:
    mode: str  # "borrow" (default), "mut", "own"
    name: str
    ty: str


@dataclass
class RequiresClause:
    cond: str
    else_err: Optional[str] = None


@dataclass
class FnSpec:
    name: str
    struct_owner: Optional[str]
    params: List[ParamDecl]
    ret_ty: str
    err_ty: Optional[str]
    effects: List[str] = field(default_factory=list)
    requires: List[RequiresClause] = field(default_factory=list)
    ensures: List[str] = field(default_factory=list)
    body_lines: List[str] = field(default_factory=list)


@dataclass
class ExampleBlock:
    title: str
    body_lines: List[str]


@dataclass
class ModuleAST:
    name: str
    enums: Dict[str, EnumDecl] = field(default_factory=dict)
    structs: Dict[str, StructDecl] = field(default_factory=dict)
    functions: Dict[str, FnSpec] = field(default_factory=dict)
    examples: List[ExampleBlock] = field(default_factory=list)
    tolerant_semicolons: int = 0


def strip_comments_and_semi(line: str, ast: Optional[ModuleAST] = None) -> str:
    in_str = False
    cleaned = line
    for i, ch in enumerate(line):
        if ch == '"' and (i == 0 or line[i - 1] != "\\"):
            in_str = not in_str
        elif not in_str and line[i : i + 2] == "//":
            cleaned = line[:i]
            break
    cleaned = cleaned.rstrip()
    if cleaned.endswith(";") and not cleaned.startswith("//"):
        if ast is not None:
            ast.tolerant_semicolons += 1
        cleaned = cleaned[:-1].rstrip()
    return cleaned


def extract_jenny_fenced_code(jni_text: str) -> str:
    blocks = re.findall(r"```jenny\s*\n(.*?)```", jni_text, flags=re.DOTALL)
    return "\n".join(blocks)


def parse_param_list(param_str: str, struct_owner: Optional[str]) -> List[ParamDecl]:
    params: List[ParamDecl] = []
    if not param_str.strip():
        return params
    for raw_p in param_str.split(","):
        p = raw_p.strip()
        if not p:
            continue
        if p == "self":
            params.append(ParamDecl("borrow", "self", struct_owner or "Self"))
        elif p == "mut self":
            params.append(ParamDecl("mut", "self", struct_owner or "Self"))
        elif p == "own self":
            params.append(ParamDecl("own", "self", struct_owner or "Self"))
        else:
            m = re.match(r"^(?:(mut|own)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$", p)
            if not m:
                raise ValueError(f"Invalid parameter syntax: {p}")
            mode = m.group(1) or "borrow"
            params.append(ParamDecl(mode, m.group(2), m.group(3).strip()))
    return params


def parse_return_spec(ret_str: str) -> Tuple[str, Optional[str]]:
    ret_str = ret_str.strip()
    if ret_str.endswith("!") and "!" not in ret_str[:-1]:
        return ret_str[:-1].strip(), "AnyError"
    if "!" in ret_str:
        parts = ret_str.split("!", 1)
        return parts[0].strip(), parts[1].strip()
    return ret_str, None


def parse_jni_blueprint(jni_text: str) -> ModuleAST:
    code = extract_jenny_fenced_code(jni_text)
    ast = ModuleAST(name="unnamed")
    lines = [strip_comments_and_semi(l, ast) for l in code.splitlines()]

    i = 0
    n = len(lines)
    current_impl: Optional[str] = None

    while i < n:
        line = lines[i].strip()
        if not line:
            i += 1
            continue

        if line.startswith("module "):
            ast.name = line.split()[1].strip()
            i += 1
            continue

        if current_impl and line == "}":
            current_impl = None
            i += 1
            continue

        m_enum = re.match(r"^pub\s+enum\s+([A-Za-z0-9_]+)\s*\{", line)
        if m_enum:
            ename = m_enum.group(1)
            variants = []
            i += 1
            while i < n and lines[i].strip() != "}":
                v = lines[i].strip().rstrip(",")
                if v:
                    variants.append(v)
                i += 1
            ast.enums[ename] = EnumDecl(name=ename, variants=variants)
            i += 1
            continue

        m_struct = re.match(r"^pub\s+struct\s+([A-Za-z0-9_]+)\s*\{", line)
        if m_struct:
            sname = m_struct.group(1)
            fields: List[FieldDecl] = []
            invariants: List[str] = []
            i += 1
            while i < n and lines[i].strip() != "}":
                sline = lines[i].strip()
                if not sline:
                    i += 1
                    continue
                if sline.startswith("invariant") and sline.endswith("{"):
                    i += 1
                    while i < n and lines[i].strip() != "}":
                        inv = lines[i].strip()
                        if inv:
                            invariants.append(inv)
                        i += 1
                    i += 1
                    continue
                if sline.startswith("invariant "):
                    invariants.append(sline[len("invariant ") :].strip())
                    i += 1
                    continue
                m_field = re.match(
                    r"^pub\s+([A-Za-z0-9_]+)\s*:\s*([^=,]+)(?:=\s*([^,]+))?,?$",
                    sline,
                )
                if m_field:
                    fields.append(
                        FieldDecl(
                            name=m_field.group(1).strip(),
                            ty=m_field.group(2).strip(),
                            default=m_field.group(3).strip() if m_field.group(3) else None,
                        )
                    )
                i += 1
            is_view = any(f.ty == "str" or f.ty.startswith("[]") for f in fields)
            ast.structs[sname] = StructDecl(
                name=sname, fields=fields, invariants=invariants, is_stack_view=is_view
            )
            i += 1
            continue

        m_impl = re.match(r"^impl\s+([A-Za-z0-9_]+)\s*\{", line)
        if m_impl:
            current_impl = m_impl.group(1)
            i += 1
            continue

        if line.startswith("pub fn "):
            sig_lines = [line]
            while "->" not in " ".join(sig_lines) or sig_lines[-1].endswith(","):
                i += 1
                sig_lines.append(lines[i].strip())
            full_sig = " ".join(sig_lines)
            m_fn = re.match(
                r"^pub\s+fn\s+([A-Za-z0-9_]+)\s*\((.*)\)\s*->\s*(.+)$", full_sig
            )
            if not m_fn:
                raise ValueError(f"Cannot parse fn signature in .jni: {full_sig}")
            fn_name = m_fn.group(1)
            params = parse_param_list(m_fn.group(2), current_impl)
            raw_ret = m_fn.group(3).strip()
            effects_list: List[str] = []
            m_inline_eff = re.search(r"\beffects\s*\[([^\]]+)\]", raw_ret)
            if m_inline_eff:
                effects_list.extend([e.strip() for e in m_inline_eff.group(1).split(",") if e.strip()])
                raw_ret = re.sub(r"\beffects\s*\[[^\]]+\]", "", raw_ret).strip()
            ret_ty, err_ty = parse_return_spec(raw_ret)
            reqs: List[RequiresClause] = []
            enss: List[str] = []
            i += 1
            while i < n:
                cline = lines[i].strip()
                if cline.startswith("effects "):
                    m_eff = re.search(r"\[([^\]]+)\]", cline)
                    if m_eff:
                        effects_list.extend([e.strip() for e in m_eff.group(1).split(",") if e.strip()])
                    i += 1
                elif cline.startswith("requires "):
                    r_body = cline[len("requires ") :].strip()
                    if " else " in r_body:
                        cond_p, err_p = r_body.split(" else ", 1)
                        reqs.append(RequiresClause(cond_p.strip(), err_p.strip()))
                    else:
                        reqs.append(RequiresClause(r_body, None))
                    i += 1
                elif cline.startswith("ensures "):
                    enss.append(cline[len("ensures ") :].strip())
                    i += 1
                else:
                    break
            key = f"{current_impl}.{fn_name}" if current_impl else fn_name
            ast.functions[key] = FnSpec(
                name=fn_name,
                struct_owner=current_impl,
                params=params,
                ret_ty=ret_ty,
                err_ty=err_ty,
                effects=effects_list,
                requires=reqs,
                ensures=enss,
            )
            continue

        m_ex = re.match(r'^@example\("([^"]+)"\)\s*\{', line)
        if m_ex:
            title = m_ex.group(1)
            body: List[str] = []
            depth = 1
            i += 1
            while i < n and depth > 0:
                raw_l = lines[i]
                depth += raw_l.count("{") - raw_l.count("}")
                if depth > 0:
                    body.append(raw_l.strip())
                i += 1
            ast.examples.append(ExampleBlock(title=title, body_lines=body))
            continue

        i += 1

    return ast


def validate_v2_syntax_or_diagnose(
    jn_text: str, module_name: str, ast: Optional[ModuleAST] = None
) -> List[Dict]:
    """
    Validate Jenny v2.0 syntax rules on .jn code and return structured `--ai-json`
    diagnostics with deterministic quick-fix suggestions if any violation is found.
    """
    diagnostics: List[Dict] = []
    fallible_fns = set()
    if ast:
        for k, fs in ast.functions.items():
            if fs.err_ty:
                fallible_fns.add(fs.name)
    for line_no, raw_line in enumerate(jn_text.splitlines(), start=1):
        stripped = strip_comments_and_semi(raw_line)
        if not stripped:
            continue
        # Check forbidden &self / &mut / &T
        m_ref = re.search(r"(?<!&)&(?!&)\s*(mut\s+self|self|mut\s+[A-Za-z_]|[A-Za-z_])", stripped)
        if m_ref:
            bad = m_ref.group(0)
            fix = bad.lstrip("&").strip()
            diagnostics.append(
                {
                    "code": "E0101_FORBIDDEN_REF_SYNTAX",
                    "module": module_name,
                    "line": line_no,
                    "offending_token": bad,
                    "message": "Jenny v2.0 forbids `&T`, `&self`, and `&mut self`. Parameters are read-only borrows by default; use `mut` for in-place mutation.",
                    "suggested_replacement": fix,
                }
            )
        # Check forbidden `let ` instead of `val ` / `var `
        if re.search(r"^\s*let\s+", stripped):
            diagnostics.append(
                {
                    "code": "E0102_FORBIDDEN_LET_BINDING",
                    "module": module_name,
                    "line": line_no,
                    "offending_token": "let",
                    "message": "Jenny v2.0 uses `val` for immutable bindings and `var` for mutable bindings instead of `let`.",
                    "suggested_replacement": stripped.replace("let mut ", "var ").replace("let ", "val "),
                }
            )
        # Check forbidden Rust `x as T` cast instead of `x.as<T>()`
        m_as = re.search(r"\b([A-Za-z0-9_.]+)\s+as\s+(i32|i64|usize|u8|u32|f64)\b", stripped)
        if m_as:
            diagnostics.append(
                {
                    "code": "E0103_FORBIDDEN_RUST_CAST_AS",
                    "module": module_name,
                    "line": line_no,
                    "offending_token": m_as.group(0),
                    "message": "Jenny v2.0 uses `x.as<T>()` method syntax instead of Rust `x as T`.",
                    "suggested_replacement": f"{m_as.group(1)}.as<{m_as.group(2)}>()",
                }
            )
        # Check missing `?` on fallible function call in `val/var/let x = fn_call(...)`
        m_call = re.match(
            r"^\s*(?:val|var|let)\s+[A-Za-z0-9_]+\s*=\s*([A-Za-z0-9_]+)\s*\([^)]*\)$", stripped
        )
        if m_call and m_call.group(1) in fallible_fns:
            diagnostics.append(
                {
                    "code": "E0106_MISSING_TRY_OPERATOR",
                    "module": module_name,
                    "line": line_no,
                    "offending_token": stripped,
                    "message": f"Function `{m_call.group(1)}` is fallible (`T ! E`); append `?` or `catch err {{ ... }}` to unwrap or propagate.",
                    "suggested_replacement": stripped + "?",
                }
            )
        # Check forbidden Rust `.unwrap_or(...)`, `Ok(...)`, or `return Err(...)` / `Err(...)`
        if (
            ".unwrap_or(" in stripped
            or re.match(r"^\s*Ok\s*\(", stripped)
            or re.match(r"^\s*(?:return\s+)?Err\s*\(", stripped)
        ):
            repl = re.sub(r"\.unwrap_or\(([^)]+)\)", r" ?? \1", stripped)
            repl = re.sub(r"^\s*Ok\((.+)\)$", r"return \1", repl)
            repl = re.sub(r"^\s*(?:return\s+)?Err\((.+)\)$", r"raise \1", repl)
            diagnostics.append(
                {
                    "code": "E0107_FORBIDDEN_RUST_OPTION_RESULT",
                    "module": module_name,
                    "line": line_no,
                    "offending_token": ".unwrap_or / Ok() / Err()",
                    "message": "Jenny v2.0 uses `opt ?? default` instead of `.unwrap_or(default)`, `return expr` instead of `Ok(expr)`, and `raise Err.Variant` instead of `return Err(Err.Variant)`.",
                    "suggested_replacement": repl,
                }
            )
    return diagnostics


def attach_jn_implementations(ast: ModuleAST, jn_text: str) -> None:
    lines = [strip_comments_and_semi(l, ast) for l in jn_text.splitlines()]
    i = 0
    n = len(lines)
    current_impl: Optional[str] = None

    while i < n:
        line = lines[i].strip()
        if not line or line.startswith("module "):
            i += 1
            continue

        m_impl = re.match(r"^impl\s+([A-Za-z0-9_]+)\s*\{", line)
        if m_impl:
            impl_target = m_impl.group(1)
            current_impl = impl_target if impl_target in ast.structs else None
            i += 1
            continue

        if line == "}":
            current_impl = None
            i += 1
            continue

        if line.startswith("pub fn ") or line.startswith("fn "):
            is_pub = line.startswith("pub fn ")
            sig_lines = [line]
            is_bodyless_decl = False
            while i + 1 < n and not sig_lines[-1].endswith("{"):
                peek_l = lines[i + 1].strip()
                if (
                    peek_l.startswith("pub fn ")
                    or peek_l.startswith("fn ")
                    or peek_l == "}"
                    or peek_l.startswith("impl ")
                ):
                    is_bodyless_decl = True
                    break
                i += 1
                if peek_l.startswith("requires ") or peek_l.startswith("ensures "):
                    if peek_l.endswith("{"):
                        sig_lines[-1] = sig_lines[-1] + " {"
                    continue
                sig_lines.append(peek_l)
            if is_bodyless_decl or not sig_lines[-1].endswith("{"):
                i += 1
                continue
            full_sig = " ".join(sig_lines)
            # Tolerantly strip inline requires/ensures before '{'
            full_sig = re.sub(r"\b(requires|ensures)\b[^{]*\{$", "{", full_sig)
            m_fn = re.match(
                r"^(?:pub\s+)?fn\s+([A-Za-z0-9_]+)\s*\((.*)\)\s*(?:->\s*([^{]+))?\{$", full_sig
            )
            if not m_fn:
                raise ValueError(f"Cannot parse fn header in .jn: {full_sig}")
            fn_name = m_fn.group(1)
            ret_spec_str = m_fn.group(3) if m_fn.group(3) else "void"
            key = f"{current_impl}.{fn_name}" if current_impl else fn_name
            if key not in ast.functions:
                if is_pub:
                    raise ValueError(
                        f"Public function `{key}` in .jn is missing from .jni blueprint!"
                    )
                params = parse_param_list(m_fn.group(2), current_impl)
                ret_ty, err_ty = parse_return_spec(ret_spec_str)
                new_fns = {
                    key: FnSpec(
                        name=fn_name,
                        struct_owner=current_impl,
                        params=params,
                        ret_ty=ret_ty,
                        err_ty=err_ty,
                    )
                }
                new_fns.update(ast.functions)
                ast.functions = new_fns

            body: List[str] = []
            depth = 1
            i += 1
            while i < n and depth > 0:
                raw_l = lines[i]
                depth += raw_l.count("{") - raw_l.count("}")
                if depth > 0 and raw_l.strip():
                    body.append(raw_l)
                i += 1
            ast.functions[key].body_lines = body
            continue

        i += 1

    # Auto-synthesize default constructor `Struct.new` from `.jni` field defaults if omitted in `.jn`
    for key, fspec in ast.functions.items():
        if not fspec.body_lines and fspec.name == "new" and fspec.struct_owner in ast.structs:
            sdecl = ast.structs[fspec.struct_owner]
            param_names = {p.name for p in fspec.params}
            synth = [f"return {fspec.struct_owner} {{"]
            for fld in sdecl.fields:
                if fld.name in param_names:
                    synth.append(f"    {fld.name}: {fld.name},")
                elif fld.default is not None:
                    synth.append(f"    {fld.name}: {fld.default},")
                elif fld.ty.startswith("["):
                    m_a = re.match(r"^\[(\d+)\]", fld.ty)
                    cnt = int(m_a.group(1)) if m_a else 8
                    synth.append(f"    {fld.name}: [0; {cnt}],")
                else:
                    synth.append(f"    {fld.name}: 0,")
            synth.append("}")
            fspec.body_lines = synth



def generate_jn_skeleton(ast: ModuleAST) -> str:
    """
    `jenny skeleton`: Generate the exact `.jn` implementation skeleton from `.jni` AST.
    """
    out: List[str] = [f"module {ast.name}", ""]
    by_owner: Dict[Optional[str], List[FnSpec]] = {}
    for fn in ast.functions.values():
        by_owner.setdefault(fn.struct_owner, []).append(fn)

    for owner, fns in by_owner.items():
        if owner is not None:
            out.append(f"impl {owner} {{")
            for fn in fns:
                p_list = []
                for p in fn.params:
                    if p.name == "self":
                        p_list.append("mut self" if p.mode == "mut" else ("own self" if p.mode == "own" else "self"))
                    else:
                        prefix = "mut " if p.mode == "mut" else ("own " if p.mode == "own" else "")
                        p_list.append(f"{prefix}{p.name}: {p.ty}")
                ret_s = fn.ret_ty if not fn.err_ty else (f"{fn.ret_ty}!" if fn.err_ty == "AnyError" else f"{fn.ret_ty} ! {fn.err_ty}")
                out.append(f"    pub fn {fn.name}({', '.join(p_list)}) -> {ret_s} {{")
                if fn.name == "new" and owner in ast.structs:
                    sdecl = ast.structs[owner]
                    param_names = {p.name for p in fn.params}
                    out.append(f"        return {owner} {{")
                    for fld in sdecl.fields:
                        if fld.name in param_names:
                            out.append(f"            {fld.name}: {fld.name},")
                        elif fld.default is not None:
                            out.append(f"            {fld.name}: {fld.default},")
                        elif fld.ty.startswith("["):
                            m_a = re.match(r"^\[(\d+)\]", fld.ty)
                            cnt = int(m_a.group(1)) if m_a else 8
                            out.append(f"            {fld.name}: [0; {cnt}],")
                        else:
                            out.append(f"            {fld.name}: 0,")
                    out.append("        }")
                else:
                    out.append("        // TODO: implement")
                out.append("    }")
                out.append("")
            out.append("}")
            out.append("")
        else:
            for fn in fns:
                p_list = []
                for p in fn.params:
                    prefix = "mut " if p.mode == "mut" else ("own " if p.mode == "own" else "")
                    p_list.append(f"{prefix}{p.name}: {p.ty}")
                ret_s = fn.ret_ty if not fn.err_ty else (f"{fn.ret_ty}!" if fn.err_ty == "AnyError" else f"{fn.ret_ty} ! {fn.err_ty}")
                out.append(f"pub fn {fn.name}({', '.join(p_list)}) -> {ret_s} {{")
                out.append("    // TODO: implement")
                out.append("}")
                out.append("")
    return "\n".join(out).strip() + "\n"



# ============================================================================
# Stage 1 C99 Transpiler: Pipe |>, Named Args, Optional ??, Catch, RingBuffer
# ============================================================================


def map_c_type(jn_ty: str) -> str:
    jn_ty = jn_ty.strip()
    if jn_ty.startswith("*"):
        inner = jn_ty[1:].strip()
        return f"struct {inner}*"
    if jn_ty.startswith("^"):
        inner = jn_ty[1:].rstrip("?").strip()
        return f"struct {inner}*"
    if jn_ty.endswith("?"):
        base = jn_ty[:-1].strip()
        return f"JnOpt_{base}"
    m_arr = re.match(r"^\[(\d+)\](.+)$", jn_ty)
    if m_arr:
        return map_c_type(m_arr.group(2))
    mapping = {
        "i32": "int32_t",
        "i64": "int64_t",
        "u8": "uint8_t",
        "u32": "uint32_t",
        "u64": "uint64_t",
        "usize": "size_t",
        "f64": "double",
        "bool": "bool",
        "str": "jn_str",
        "void": "int32_t",
        "Arena": "JnArena",
    }
    return mapping.get(jn_ty, jn_ty)


def c_fn_name(spec: FnSpec) -> str:
    if spec.struct_owner:
        return f"{spec.struct_owner}_{spec.name}"
    return spec.name


def result_typedef_name(spec: FnSpec) -> str:
    return f"Res_{c_fn_name(spec)}"


def expand_pipe_operator(expr: str) -> str:
    """
    Expand left-to-right pipe chains `lhs |> fn1(a) |> fn2(b, c)`
    into standard nested calls `fn2(fn1(lhs, a), b, c)`.
    """
    if "|>" not in expr:
        return expr
    stages = [s.strip() for s in expr.split("|>")]
    acc = stages[0]
    for stage in stages[1:]:
        m_call = re.match(r"^([A-Za-z_][A-Za-z0-9_.]*)\((.*)\)$", stage)
        if m_call:
            fname = m_call.group(1)
            args_str = m_call.group(2).strip()
            if not args_str:
                acc = f"{fname}({acc})"
            elif "_" in [a.strip() for a in args_str.split(",")]:
                replaced_args = [acc if a.strip() == "_" else a.strip() for a in args_str.split(",")]
                acc = f"{fname}({', '.join(replaced_args)})"
            else:
                acc = f"{fname}({acc}, {args_str})"
        else:
            acc = f"{stage}({acc})"
    return acc


def normalize_named_args_in_call(expr: str, ast: ModuleAST) -> str:
    """
    Verify and normalize named arguments at call sites `fn_name(k1: v1, k2: v2)`
    against the parameter order declared in `.jni`.
    """
    def repl_call(m):
        fname = m.group(1)
        args_body = m.group(2).strip()
        if not args_body or ":" not in args_body:
            return m.group(0)
        fspec = ast.functions.get(fname)
        if not fspec:
            return m.group(0)
        raw_parts = [p.strip() for p in args_body.split(",")]
        arg_map: Dict[str, str] = {}
        positional: List[str] = []
        for p in raw_parts:
            if ":" in p:
                k, v = p.split(":", 1)
                k = k.strip()
                v = v.strip()
                arg_map[k] = v
            else:
                positional.append(p)
        if not arg_map:
            return m.group(0)
        non_self_params = [param.name for param in fspec.params if param.name != "self"]
        ordered_vals: List[str] = []
        for idx, pname in enumerate(non_self_params):
            if pname in arg_map:
                ordered_vals.append(arg_map[pname])
            elif idx < len(positional):
                ordered_vals.append(positional[idx])
            else:
                raise ValueError(f"Missing argument `{pname}` in call to `{fname}`")
        return f"{fname}({', '.join(ordered_vals)})"

    return re.sub(r"\b([A-Za-z_][A-Za-z0-9_]*)\(((?:[^()]|\([^()]*\))*)\)", repl_call, expr)


def translate_expr(
    expr: str,
    ast: ModuleAST,
    current_fn: Optional[FnSpec] = None,
    old_map: Optional[Dict[str, str]] = None,
    ptr_vars: Optional[set] = None,
) -> str:
    s = expr.strip()
    ptr_vars = ptr_vars or set()

    # 1. Expand pipe operator `|>`
    s = expand_pipe_operator(s)

    # 2. Normalize named arguments `f(k: v, ...)` before expanding inner call macros
    s = normalize_named_args_in_call(s, ast)

    # 3. Replace `old(...)` snapshots
    if old_map:
        for orig_old, snap_var in old_map.items():
            s = s.replace(f"old({orig_old})", snap_var)

    # 4. Replace inline `if cond { a } else if cond2 { b } else { c }` or `if cond { a } else { b }` expression with C ternary
    m_if_elif_expr = re.match(
        r"^if\s+(.+?)\s*\{\s*(.+?)\s*\}\s*else\s+if\s+(.+?)\s*\{\s*(.+?)\s*\}\s*else\s*\{\s*(.+?)\s*\}$",
        s,
    )
    if m_if_elif_expr:
        c_cond1 = translate_expr(m_if_elif_expr.group(1), ast, current_fn, old_map, ptr_vars)
        c_a = translate_expr(m_if_elif_expr.group(2), ast, current_fn, old_map, ptr_vars)
        c_cond2 = translate_expr(m_if_elif_expr.group(3), ast, current_fn, old_map, ptr_vars)
        c_b = translate_expr(m_if_elif_expr.group(4), ast, current_fn, old_map, ptr_vars)
        c_c = translate_expr(m_if_elif_expr.group(5), ast, current_fn, old_map, ptr_vars)
        return f"(({c_cond1}) ? ({c_a}) : (({c_cond2}) ? ({c_b}) : ({c_c})))"

    m_if_expr = re.match(r"^if\s+(.+?)\s*\{\s*(.+?)\s*\}\s*else\s*\{\s*(.+?)\s*\}$", s)
    if m_if_expr:
        c_cond = translate_expr(m_if_expr.group(1), ast, current_fn, old_map, ptr_vars)
        c_a = translate_expr(m_if_expr.group(2), ast, current_fn, old_map, ptr_vars)
        c_b = translate_expr(m_if_expr.group(3), ast, current_fn, old_map, ptr_vars)
        return f"(({c_cond}) ? ({c_a}) : ({c_b}))"

    # 5. Handle null-coalescing `a ?? b` -> `jn_coalesce_i64(a, b)`
    if "??" in s:
        lhs_opt, rhs_def = s.split("??", 1)
        c_lhs = translate_expr(lhs_opt.strip(), ast, current_fn, old_map, ptr_vars)
        c_rhs = translate_expr(rhs_def.strip(), ast, current_fn, old_map, ptr_vars)
        return f"jn_coalesce_i64({c_lhs}, {c_rhs})"

    # 5c. Handle `match <scrut> { pat1 => val1, pat2 => val2, _ => default }`
    m_match = re.match(r"^(?:return\s+)?match\s+([^{]+)\s*\{(.+)\}$", s)
    if m_match:
        scrut = m_match.group(1).strip()
        arms_raw = [a.strip() for a in m_match.group(2).split(",") if a.strip()]
        arms = []
        default_arm = "0"
        for arm in arms_raw:
            if "=>" not in arm:
                continue
            pat, rhs_v = [x.strip() for x in arm.split("=>", 1)]
            if "unreachable" in rhs_v:
                rhs_v = "0"
            if pat == "_":
                default_arm = rhs_v
            else:
                arms.append((pat, rhs_v))
        tern = default_arm
        for pat, rhs_v in reversed(arms):
            tern = f"(({scrut}) == ({pat}) ? ({rhs_v}) : ({tern}))"
        s = tern

    # 6. Handle `some(v)` and `null`
    s = re.sub(r"\bsome\(([^)]+)\)", r"jn_some_i64(\1)", s)
    has_i64_opt = any("i64?" in p.ty for f in ast.functions.values() for p in f.params)
    s = re.sub(r"\bnull\b", "jn_null_i64()" if has_i64_opt else "NULL", s)

    # 7. Handle Stage 1 & Stage 2 runtime builtins
    s = re.sub(r"\btrace_depth\(\)", "jn_last_trace_depth()", s)
    s = re.sub(r"\bactive_native_boxes\(\)", "jn_active_native_boxes()", s)
    s = re.sub(r"\btotal_native_allocs\(\)", "jn_total_native_allocs()", s)
    s = re.sub(r"\bactive_gc_handles\(\)", "jn_active_gc_handles()", s)
    s = re.sub(r"\bgc_collect_all\(\)", "jn_gc_collect_all()", s)
    s = re.sub(r"\bArena\.new\s*\(", "Arena_new(", s)

    def arena_method_repl(m):
        recv = m.group(1)
        mname = m.group(2)
        recv_arg = recv if recv in ptr_vars else f"&{recv}"
        return f"Arena_{mname}({recv_arg})"

    s = re.sub(
        r"\b([A-Za-z_][A-Za-z0-9_]*)\.(alloc_count|used_bytes|reset|drop)\(\)",
        arena_method_repl,
        s,
    )

    # 7b. Handle call-site `mut x` and `own x` argument modifiers
    s = re.sub(
        r"\bmut\s+([A-Za-z_][A-Za-z0-9_]*)\b",
        lambda m: m.group(1) if m.group(1) in ptr_vars else f"&{m.group(1)}",
        s,
    )
    s = re.sub(r"\bown\s+([A-Za-z_][A-Za-z0-9_]*)\b", r"\1", s)

    # 8. Replace string literals "abc" with jn_mk_str("abc")
    def str_repl(m):
        lit = m.group(0)
        return f"jn_mk_str({lit})"

    s = re.sub(r'(?<!jn_mk_str\()"[^"]*"', str_repl, s)

    # 9. Replace `x.as<T>()` with `((c_type)(x))`
    def cast_repl(m):
        inner = m.group(1)
        target_t = map_c_type(m.group(2))
        return f"(({target_t})({inner}))"

    s = re.sub(r"([A-Za-z0-9_.]+)\.as<([A-Za-z0-9_]+)>\(\)", cast_repl, s)

    # 10. Replace Enum.Variant with ErrTag_Enum_Variant
    for ename, edecl in ast.enums.items():
        for v in edecl.variants:
            s = re.sub(rf"\b{ename}\.{v}\b", f"ErrTag_{ename}_{v}", s)

    # 11. Replace Struct.new(...) with Struct_new(...)
    for sname in ast.structs:
        s = re.sub(rf"\b{sname}\.new\s*\(", f"{sname}_new(", s)

    # 12. Replace method calls on structs (run 2 passes to support nested `self.m1(self.m2(x))`)
    for _pass in range(2):
        for key, fspec in ast.functions.items():
            if fspec.struct_owner:
                mname = fspec.name
                cname = c_fn_name(fspec)

                def method_repl(m, cname=cname):
                    recv = m.group(1)
                    args = m.group(2).strip()
                    recv_arg = recv if recv in ptr_vars else f"&{recv}"
                    if args:
                        return f"{cname}({recv_arg}, {args})"
                    return f"{cname}({recv_arg})"

                s = re.sub(
                    rf"\b([A-Za-z_][A-Za-z0-9_]*)\.{mname}\(((?:[^()]|\([^()]*\))*)\)",
                    method_repl,
                    s,
                )

    # 13. Replace pointer field accesses `self.` -> `self->` and chained `->next.` -> `->next->`
    for pv in ptr_vars:
        s = re.sub(rf"\b{pv}\.", f"{pv}->", s)
    s = re.sub(r"->(next|prev|lhs|rhs)\.", r"->\1->", s)

    # 14. Replace string equality / inequality `a == jn_mk_str(...)` and `a != jn_mk_str(...)`
    s = re.sub(
        r"([A-Za-z0-9_.\->]+)\s*==\s*(jn_mk_str\([^)]*\))",
        r"jn_str_eq(\1, \2)",
        s,
    )
    s = re.sub(
        r"([A-Za-z0-9_.\->]+)\s*!=\s*(jn_mk_str\([^)]*\))",
        r"(!jn_str_eq(\1, \2))",
        s,
    )

    return s


def parse_struct_field_inits(
    raw_fields_str: str,
    ast: ModuleAST,
    fspec: Optional[FnSpec],
    ptr_vars: set,
    struct_name: Optional[str] = None,
) -> str:
    parts: List[str] = []
    cur = []
    bracket_depth = 0
    for ch in raw_fields_str:
        if ch in "([":
            bracket_depth += 1
        elif ch in ")]":
            bracket_depth -= 1
        if ch == "," and bracket_depth == 0:
            parts.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
    if "".join(cur).strip():
        parts.append("".join(cur).strip())

    sdecl = ast.structs.get(struct_name) if struct_name else None
    default_map = {f.name: f.default for f in sdecl.fields if f.default is not None} if sdecl else {}
    param_names = {p.name for p in fspec.params} if fspec else set()
    provided_fields = set()

    field_inits: List[str] = []
    for fline in parts:
        if not fline:
            continue
        m_fi = re.match(r"^([A-Za-z0-9_]+)\s*:\s*(.+)$", fline)
        m_short = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)$", fline)
        if m_fi:
            fname = m_fi.group(1)
            provided_fields.add(fname)
            fval = m_fi.group(2).strip()
            m_rep = re.match(r"^\[([^;]+);\s*(\d+)\]$", fval)
            if m_rep:
                elem_v = m_rep.group(1).strip()
                cnt_v = int(m_rep.group(2))
                c_fval = "{" + ", ".join([elem_v] * cnt_v) + "}"
            elif fval.startswith("[") and fval.endswith("]"):
                c_fval = "{" + fval[1:-1] + "}"
            else:
                c_fval = translate_expr(fval, ast, fspec, ptr_vars=ptr_vars)
            field_inits.append(f".{fname} = {c_fval}")
        elif m_short:
            fname = m_short.group(1)
            provided_fields.add(fname)
            if fname not in param_names and fname in default_map:
                field_inits.append(f".{fname} = {default_map[fname]}")
            else:
                field_inits.append(f".{fname} = {fname}")

    for def_fname, def_val in default_map.items():
        if def_fname not in provided_fields:
            field_inits.append(f".{def_fname} = {def_val}")

    return ", ".join(field_inits)


def transpile_module_to_c99(ast: ModuleAST) -> str:
    out: List[str] = []
    out.append("/* Auto-generated by Jenny-Mem v0.3 C11 Transpiler (.spun/c99_build) */")
    out.append('#include "../../compiler/jenny-flow/jenny_rt.h"')
    out.append("")

    # 1. Emit unified Error Tag enum
    out.append("typedef enum {")
    out.append("    ErrTag_None = 0,")
    for ename, edecl in ast.enums.items():
        for v in edecl.variants:
            out.append(f"    ErrTag_{ename}_{v},")
    out.append("} JnErrTag;")
    out.append("")

    # 2. Emit Struct definitions and Invariant checkers
    for sname, sdecl in ast.structs.items():
        out.append(f"typedef struct {sname} {{")
        for f in sdecl.fields:
            m_arr = re.match(r"^\[(\d+)\](.+)$", f.ty)
            if m_arr:
                elem_c = map_c_type(m_arr.group(2))
                out.append(f"    {elem_c} {f.name}[{m_arr.group(1)}];")
            else:
                out.append(f"    {map_c_type(f.ty)} {f.name};")
        out.append(f"}} {sname};")
        out.append("")

        out.append(f"static inline void {sname}_check_invariant(const {sname}* self, const char* fn_ctx) {{")
        for inv in sdecl.invariants:
            c_inv = translate_expr(inv, ast, ptr_vars={"self"})
            escaped_inv = inv.replace('"', '\\"')
            out.append(f'    if (!({c_inv})) jn_contract_fail("invariant ({sname})", fn_ctx, "{escaped_inv}");')
        out.append("}")
        out.append("")

    # 3. Emit Result typedefs using 16-Byte `JnAnyError`
    for key, fspec in ast.functions.items():
        if fspec.err_ty:
            rname = result_typedef_name(fspec)
            val_c = map_c_type(fspec.ret_ty)
            out.append(f"typedef struct {{ bool is_err; JnAnyError err; {val_c} val; }} {rname};")
    out.append("")

    # 3b. Emit Function Forward Prototypes
    for key, fspec in ast.functions.items():
        cname = c_fn_name(fspec)
        ret_c = result_typedef_name(fspec) if fspec.err_ty else map_c_type(fspec.ret_ty)
        c_params = []
        for p in fspec.params:
            if p.name == "self":
                const_q = "" if p.mode == "mut" else "const "
                c_params.append(f"{const_q}{p.ty}* self")
            elif p.ty.startswith("*") or p.ty.startswith("^"):
                c_params.append(f"{map_c_type(p.ty)} {p.name}")
            elif p.mode == "mut" and (p.ty == "Arena" or p.ty in ast.structs):
                c_params.append(f"{map_c_type(p.ty)}* {p.name}")
            else:
                c_params.append(f"{map_c_type(p.ty)} {p.name}")
        param_sig = ", ".join(c_params) if c_params else "void"
        out.append(f"{ret_c} {cname}({param_sig});")
    out.append("")

    # 4. Emit Function Implementations with Woven Contracts, RAII Box Drop & RingBuffer Error Tracing
    for key, fspec in ast.functions.items():
        cname = c_fn_name(fspec)
        ret_c = result_typedef_name(fspec) if fspec.err_ty else map_c_type(fspec.ret_ty)

        ptr_vars = set()
        own_box_params: List[str] = []
        c_params = []
        for p in fspec.params:
            if p.name == "self":
                ptr_vars.add("self")
                const_q = "" if p.mode == "mut" else "const "
                c_params.append(f"{const_q}{p.ty}* self")
                if p.mode == "own":
                    own_box_params.append("self")
            elif p.ty.startswith("*") or p.ty.startswith("^"):
                ptr_vars.add(p.name)
                c_params.append(f"{map_c_type(p.ty)} {p.name}")
                if p.mode == "own" and p.ty.startswith("*"):
                    own_box_params.append(p.name)
            elif p.mode == "mut" and (p.ty == "Arena" or p.ty in ast.structs):
                ptr_vars.add(p.name)
                c_params.append(f"{map_c_type(p.ty)}* {p.name}")
            else:
                c_params.append(f"{map_c_type(p.ty)} {p.name}")
        param_sig = ", ".join(c_params) if c_params else "void"

        out.append(f"{ret_c} {cname}({param_sig}) {{")

        # 4a. Entry Invariant Check
        for p in fspec.params:
            base_s = p.ty.lstrip("*^").rstrip("?")
            if base_s in ast.structs:
                if p.name in ptr_vars:
                    out.append(f'    {base_s}_check_invariant({p.name}, "{key}:entry");')
                else:
                    out.append(f'    {base_s}_check_invariant(&{p.name}, "{key}:entry");')

        # 4b. Precondition (`requires`) checks
        for req_idx, req in enumerate(fspec.requires):
            c_cond = translate_expr(req.cond, ast, fspec, ptr_vars=ptr_vars)
            if req.else_err and fspec.err_ty:
                c_err = translate_expr(req.else_err, ast, fspec, ptr_vars=ptr_vars)
                out.append(f"    if (!({c_cond})) {{")
                for obp in own_box_params:
                    out.append(f"        jn_box_free({obp});")
                out.append(f'        JnAnyError _e = jn_err_raise({c_err}, 0, "{ast.name}", "{key}", {req_idx + 1});')
                out.append(f"        return ({ret_c}){{ .is_err = true, .err = _e }};")
                out.append("    }")
            else:
                escaped = req.cond.replace('"', '\\"')
                out.append(f'    if (!({c_cond})) jn_contract_fail("requires", "{key}", "{escaped}");')

        # 4c. Snapshot `old(expr)` variables needed by `ensures`
        old_map: Dict[str, str] = {}
        for ens in fspec.ensures:
            for m_old in re.finditer(r"old\((?:\s*([^()]+(?:\([^()]*\))?)\s*)\)", ens):
                orig_expr = m_old.group(1).strip()
                if orig_expr not in old_map:
                    snap_name = f"_old_{len(old_map)}"
                    old_map[orig_expr] = snap_name
                    c_snap_expr = translate_expr(orig_expr, ast, fspec, ptr_vars=ptr_vars)
                    out.append(f"    int64_t {snap_name} = (int64_t)({c_snap_expr});")

        local_owned_boxes: List[str] = []

        def emit_exit_checks(result_var: Optional[str]) -> List[str]:
            checks: List[str] = []
            for obp in own_box_params:
                if not any(f"jn_box_free({obp})" in bl for bl in fspec.body_lines):
                    checks.append(f"    jn_box_free({obp});")
            for lbox in local_owned_boxes:
                if lbox != result_var and not any(f"jn_box_free({lbox})" in bl for bl in fspec.body_lines):
                    checks.append(f"    jn_box_free({lbox});")
            if "self" in ptr_vars and fspec.struct_owner in ast.structs and "self" not in own_box_params:
                checks.append(f'    {fspec.struct_owner}_check_invariant(self, "{key}:exit");')
            ret_base = fspec.ret_ty.lstrip("*^").rstrip("?")
            if result_var and ret_base in ast.structs:
                if fspec.ret_ty.startswith("*") or fspec.ret_ty.startswith("^"):
                    checks.append(f'    {ret_base}_check_invariant({result_var}, "{key}:return");')
                else:
                    checks.append(f'    {ret_base}_check_invariant(&{result_var}, "{key}:return");')
            for ens in fspec.ensures:
                c_ens = translate_expr(ens, ast, fspec, old_map=old_map, ptr_vars=ptr_vars)
                escaped = ens.replace('"', '\\"')
                checks.append(f'    if (!({c_ens})) jn_contract_fail("ensures", "{key}", "{escaped}");')
            return checks

        # 4d. Translate function body statements
        raw_blines = [l.strip() for l in fspec.body_lines if l.strip()]
        blines: List[str] = []
        k_idx = 0
        while k_idx < len(raw_blines):
            cur_l = raw_blines[k_idx]
            if (
                re.search(r"\bcatch\s+[A-Za-z0-9_]+\s*\{$", cur_l)
                and k_idx + 2 < len(raw_blines)
                and raw_blines[k_idx + 2].startswith("}")
            ):
                blines.append(f"{cur_l} {raw_blines[k_idx + 1]} }}")
                k_idx += 3
                continue
            if re.match(r"^(?:return\s+)?match\s+.+\{$", cur_l):
                acc_parts = [cur_l]
                k_idx += 1
                while k_idx < len(raw_blines):
                    part = raw_blines[k_idx]
                    acc_parts.append(part)
                    k_idx += 1
                    if part == "}" or part == "};":
                        break
                blines.append("return " + " ".join(acc_parts))
                continue
            if re.match(r"^(?:val|var|let(?:\s+mut)?)\s+[A-Za-z0-9_:]+\s*=\s*if\b", cur_l) and cur_l.endswith("{"):
                acc_parts = [cur_l]
                k_idx += 1
                while k_idx < len(raw_blines):
                    part = raw_blines[k_idx]
                    acc_parts.append(part)
                    k_idx += 1
                    if (part == "}" or part == "};") and (
                        k_idx >= len(raw_blines) or not raw_blines[k_idx].startswith("else")
                    ):
                        break
                blines.append(" ".join(acc_parts))
                continue
            # Normalize hallucinated inline `*in(Arena.new(...))` to `*` when function returns `*T` without Arena param
            if "*in(Arena.new(" in cur_l and not any(p.ty == "Arena" for p in fspec.params):
                cur_l = re.sub(r"\*in\(Arena\.new\([^)]*\)\)\s*", "*", cur_l)
            # Flatten multiline Struct / Heap Box / Arena / GC literal `{ ... }` into single line
            m_ml_lit = re.match(
                r"^(?:return\s+|(?:val|var)\s+[A-Za-z0-9_:]+\s*=\s*)?(?:\*in\([A-Za-z0-9_]+\)\s*|\*|\^)?([A-Za-z0-9_]+)\s*\{$",
                cur_l,
            )
            if m_ml_lit and m_ml_lit.group(1) in ast.structs:
                acc_parts = [cur_l]
                k_idx += 1
                while k_idx < len(raw_blines):
                    part = raw_blines[k_idx]
                    acc_parts.append(part)
                    k_idx += 1
                    if part == "}" or part == "};":
                        break
                blines.append(" ".join(acc_parts))
                continue
            blines.append(cur_l)
            k_idx += 1

        declared_locals: set = set()
        b_idx = 0
        while b_idx < len(blines):
            stmt = re.sub(r"\b[A-Za-z0-9_]+::([A-Za-z0-9_]+)\s*\(", r"\1(", blines[b_idx])

            if ".alloc_count()" in stmt and "+=" in stmt:
                b_idx += 1
                continue

            # Track ownership consumption via `own <var>`
            for m_own_use in re.finditer(r"\bown\s+([A-Za-z_][A-Za-z0-9_]*)\b", stmt):
                consumed_v = m_own_use.group(1)
                if consumed_v in local_owned_boxes:
                    local_owned_boxes.remove(consumed_v)

            # Handle single-line `guard <cond> else { raise <Err> }` or `guard <cond> else <Err>`
            m_guard_1line = re.match(
                r"^guard\s+(.+?)\s+else\s*(?:\{\s*raise\s+(.+?)\s*\}|([A-Za-z0-9_.]+))$", stmt
            )
            if m_guard_1line:
                c_cond = translate_expr(m_guard_1line.group(1).strip(), ast, fspec, ptr_vars=ptr_vars)
                err_raw = (m_guard_1line.group(2) or m_guard_1line.group(3)).strip()
                c_err = translate_expr(err_raw, ast, fspec, ptr_vars=ptr_vars)
                out.append(f"    if (!({c_cond})) {{")
                for lbox in local_owned_boxes:
                    out.append(f"        jn_box_free({lbox});")
                out.append(f'        JnAnyError _e = jn_err_raise({c_err}, 0, "{ast.name}", "{key}", {b_idx + 1});')
                out.append(f"        return ({ret_c}){{ .is_err = true, .err = _e }};")
                out.append("    }")
                b_idx += 1
                continue

            # Handle multiline `guard <cond> else {\n raise <Err>\n }`
            if stmt.startswith("guard ") and stmt.endswith("else {"):
                g_cond = stmt[len("guard ") : -len("else {")].strip()
                b_idx += 1
                inner_stmt = blines[b_idx]
                b_idx += 1
                if b_idx < len(blines) and blines[b_idx] == "}":
                    b_idx += 1
                m_raise = re.match(r"^raise\s+(.+)$", inner_stmt)
                if not m_raise:
                    raise ValueError(f"Expected raise inside guard else: {inner_stmt}")
                c_cond = translate_expr(g_cond, ast, fspec, ptr_vars=ptr_vars)
                c_err = translate_expr(m_raise.group(1), ast, fspec, ptr_vars=ptr_vars)
                out.append(f"    if (!({c_cond})) {{")
                for lbox in local_owned_boxes:
                    out.append(f"        jn_box_free({lbox});")
                out.append(f'        JnAnyError _e = jn_err_raise({c_err}, 0, "{ast.name}", "{key}", {b_idx});')
                out.append(f"        return ({ret_c}){{ .is_err = true, .err = _e }};")
                out.append("    }")
                continue

            # Handle `val x = primary_call(...) catch err { fallback_call(...)? }`
            m_catch = re.match(
                r"^(?:val|var)\s+([A-Za-z0-9_]+)\s*=\s*(.+?)\s+catch\s+([A-Za-z0-9_]+)\s*\{\s*(.+?)\?\s*\}$",
                stmt,
            )
            if m_catch:
                vname = m_catch.group(1)
                prim_expr = m_catch.group(2).strip()
                fb_expr = m_catch.group(4).strip()
                prim_fn_name = prim_expr.split("(")[0].strip()
                fb_fn_name = fb_expr.split("(")[0].strip()
                prim_spec = ast.functions[prim_fn_name]
                fb_spec = ast.functions[fb_fn_name]
                prim_res_ty = result_typedef_name(prim_spec)
                fb_res_ty = result_typedef_name(fb_spec)
                val_ty = map_c_type(prim_spec.ret_ty)
                c_prim = translate_expr(prim_expr, ast, fspec, ptr_vars=ptr_vars)
                c_fb = translate_expr(fb_expr, ast, fspec, ptr_vars=ptr_vars)
                out.append(f"    {val_ty} {vname};")
                out.append(f"    {prim_res_ty} _prim_{vname} = {c_prim};")
                out.append(f"    if (!_prim_{vname}.is_err) {{")
                out.append(f"        {vname} = _prim_{vname}.val;")
                out.append("    } else {")
                out.append(f"        {fb_res_ty} _fb_{vname} = {c_fb};")
                out.append(f"        if (_fb_{vname}.is_err) {{")
                for lbox in local_owned_boxes:
                    out.append(f"            jn_box_free({lbox});")
                out.append(f'            JnAnyError _pe = jn_err_propagate(_fb_{vname}.err, "{ast.name}", "{key}", {b_idx + 1});')
                out.append(f"            return ({ret_c}){{ .is_err = true, .err = _pe }};")
                out.append("        }")
                out.append(f"        {vname} = _fb_{vname}.val;")
                out.append("    }")
                b_idx += 1
                continue

            # Handle statement-level `if <cond> {`, `} else if <cond> {`, `} else {`, `while <cond> {`, `}`
            if stmt.startswith("if ") and stmt.endswith("{"):
                cond_s = stmt[len("if ") : -1].strip()
                out.append(f"    if ({translate_expr(cond_s, ast, fspec, ptr_vars=ptr_vars)}) {{")
                b_idx += 1
                continue
            if (stmt.startswith("} else if ") or stmt.startswith("else if ")) and stmt.endswith("{"):
                prefix = "} else if " if stmt.startswith("} else if ") else "else if "
                c_prefix = "} else if" if stmt.startswith("} else if ") else "else if"
                cond_s = stmt[len(prefix) : -1].strip()
                out.append(f"    {c_prefix} ({translate_expr(cond_s, ast, fspec, ptr_vars=ptr_vars)}) {{")
                b_idx += 1
                continue
            if stmt in ("} else {", "else {"):
                out.append(f"    {stmt}")
                b_idx += 1
                continue
            if stmt.startswith("while ") and stmt.endswith("{"):
                cond_s = stmt[len("while ") : -1].strip()
                out.append(f"    while ({translate_expr(cond_s, ast, fspec, ptr_vars=ptr_vars)}) {{")
                b_idx += 1
                continue
            if stmt == "}":
                out.append("    }")
                b_idx += 1
                continue

            # Handle standalone `raise <Err>`
            if stmt.startswith("raise "):
                err_expr = stmt[len("raise ") :].strip()
                c_err = translate_expr(err_expr, ast, fspec, ptr_vars=ptr_vars)
                for lbox in local_owned_boxes:
                    out.append(f"    jn_box_free({lbox});")
                out.append(f'    JnAnyError _e = jn_err_raise({c_err}, 0, "{ast.name}", "{key}", {b_idx + 1});')
                out.append(f"    return ({ret_c}){{ .is_err = true, .err = _e }};")
                b_idx += 1
                continue

            # Handle bare `return` in void functions
            if stmt == "return":
                out.extend(emit_exit_checks(None))
                if fspec.err_ty:
                    out.append(f"    return ({ret_c}){{ .is_err = false, .val = 0 }};")
                else:
                    out.append("    return 0;")
                b_idx += 1
                continue

            # Handle unified single-line/flattened `return [* | *in(arena) | ^]StructName { ... }`
            m_ret_struct = re.match(
                r"^(?:return\s+)?(\*in\(([A-Za-z0-9_]+)\)\s*|\*|\^)?([A-Za-z0-9_]+)\s*\{(.*)\}$",
                stmt,
            )
            if m_ret_struct and m_ret_struct.group(3) in ast.structs:
                alloc_prefix = (m_ret_struct.group(1) or "").strip()
                arena_var = m_ret_struct.group(2)
                sname = m_ret_struct.group(3)
                finits = parse_struct_field_inits(m_ret_struct.group(4), ast, fspec, ptr_vars, struct_name=sname)
                if alloc_prefix == "*":
                    out.append(f"    {sname}* result = ({sname}*)jn_box_alloc(sizeof({sname}));")
                    out.append(f"    *result = ({sname}){{ {finits} }};")
                    ptr_vars.add("result")
                elif alloc_prefix.startswith("*in("):
                    a_arg = arena_var if arena_var in ptr_vars else f"&{arena_var}"
                    out.append(f"    {sname}* result = ({sname}*)jn_arena_alloc({a_arg}, sizeof({sname}));")
                    out.append(f"    *result = ({sname}){{ {finits} }};")
                    ptr_vars.add("result")
                elif alloc_prefix == "^":
                    out.append(f"    {sname}* result = ({sname}*)jn_gc_alloc(sizeof({sname}));")
                    out.append(f"    *result = ({sname}){{ {finits} }};")
                    ptr_vars.add("result")
                else:
                    out.append(f"    {sname} result = ({sname}){{ {finits} }};")
                out.extend(emit_exit_checks("result"))
                if fspec.err_ty:
                    out.append(f"    return ({ret_c}){{ .is_err = false, .val = result }};")
                else:
                    out.append("    return result;")
                b_idx += 1
                continue

            # Handle single-line `return <expr>` (including `return <call>?` and `return Err.Variant`)
            if stmt.startswith("return "):
                ret_expr = stmt[len("return ") :].strip()
                if ret_expr.endswith("?"):
                    call_expr = ret_expr[:-1].strip()
                    c_call = translate_expr(call_expr, ast, fspec, ptr_vars=ptr_vars)
                    called_fn_name = c_call.split("(")[0].strip()
                    called_spec = next(
                        (fs for fs in ast.functions.values() if c_fn_name(fs) == called_fn_name),
                        ast.functions.get(called_fn_name),
                    )
                    called_res_ty = result_typedef_name(called_spec)
                    val_c = map_c_type(fspec.ret_ty)
                    out.append(f"    {called_res_ty} _ret_try = {c_call};")
                    out.append("    if (_ret_try.is_err) {")
                    for lbox in local_owned_boxes:
                        out.append(f"        jn_box_free({lbox});")
                    out.append(f'        JnAnyError _pe = jn_err_propagate(_ret_try.err, "{ast.name}", "{key}", {b_idx + 1});')
                    out.append(f"        return ({ret_c}){{ .is_err = true, .err = _pe }};")
                    out.append("    }")
                    out.append(f"    {val_c} result = _ret_try.val;")
                    out.extend(emit_exit_checks("result"))
                    out.append(f"    return ({ret_c}){{ .is_err = false, .val = result }};")
                    b_idx += 1
                    continue
                if "." in ret_expr and ret_expr.split(".")[0] in ast.enums and fspec.err_ty:
                    c_err = translate_expr(ret_expr, ast, fspec, ptr_vars=ptr_vars)
                    for lbox in local_owned_boxes:
                        out.append(f"    jn_box_free({lbox});")
                    out.append(f'    JnAnyError _e = jn_err_raise({c_err}, 0, "{ast.name}", "{key}", {b_idx + 1});')
                    out.append(f"    return ({ret_c}){{ .is_err = true, .err = _e }};")
                    b_idx += 1
                    continue
                if ret_expr in local_owned_boxes:
                    local_owned_boxes.remove(ret_expr)
                c_ret = translate_expr(ret_expr, ast, fspec, ptr_vars=ptr_vars)
                val_c = map_c_type(fspec.ret_ty)
                if "result" in declared_locals:
                    if c_ret != "result":
                        out.append(f"    result = {c_ret};")
                else:
                    out.append(f"    {val_c} result = {c_ret};")
                out.extend(emit_exit_checks("result"))
                if fspec.err_ty:
                    out.append(f"    return ({ret_c}){{ .is_err = false, .val = result }};")
                else:
                    out.append("    return result;")
                b_idx += 1
                continue

            # Handle standalone `fn_call(...)?` (void fallible call such as `frame.apply_gain(gain)?`)
            if stmt.endswith("?") and not re.match(r"^(?:val|var)\s+", stmt):
                call_expr = stmt[:-1].strip()
                c_call = translate_expr(call_expr, ast, fspec, ptr_vars=ptr_vars)
                called_fn_name = c_call.split("(")[0].strip()
                called_spec = next(
                    (fs for fs in ast.functions.values() if c_fn_name(fs) == called_fn_name),
                    ast.functions.get(called_fn_name),
                )
                called_res_ty = result_typedef_name(called_spec)
                tvar = f"_try_stmt_{b_idx}"
                out.append(f"    {called_res_ty} {tvar} = {c_call};")
                out.append(f"    if ({tvar}.is_err) {{")
                for lbox in local_owned_boxes:
                    out.append(f"        jn_box_free({lbox});")
                out.append(f'        JnAnyError _pe = jn_err_propagate({tvar}.err, "{ast.name}", "{key}", {b_idx + 1});')
                out.append(f"        return ({ret_c}){{ .is_err = true, .err = _pe }};")
                out.append("    }")
                b_idx += 1
                continue

            # Handle `val x = fn_call(...)?` or `val x = fn_call(...)!` error propagation
            m_try = re.match(r"^(?:val|var)\s+([A-Za-z0-9_]+)\s*=\s*(.+?)[\?\!]$", stmt)
            if m_try:
                vname = m_try.group(1)
                declared_locals.add(vname)
                call_expr = m_try.group(2).strip()
                c_call = translate_expr(call_expr, ast, fspec, ptr_vars=ptr_vars)
                called_fn_name = c_call.split("(")[0].strip()
                called_spec = next(
                    (fs for fs in ast.functions.values() if c_fn_name(fs) == called_fn_name),
                    ast.functions.get(called_fn_name),
                )
                called_res_ty = result_typedef_name(called_spec)
                called_val_ty = map_c_type(called_spec.ret_ty)
                out.append(f"    {called_res_ty} _try_{vname} = {c_call};")
                out.append(f"    if (_try_{vname}.is_err) {{")
                for lbox in local_owned_boxes:
                    out.append(f"        jn_box_free({lbox});")
                out.append(f'        JnAnyError _pe = jn_err_propagate(_try_{vname}.err, "{ast.name}", "{key}", {b_idx + 1});')
                out.append(f"        return ({ret_c}){{ .is_err = true, .err = _pe }};")
                out.append("    }")
                out.append(f"    {called_val_ty} {vname} = _try_{vname}.val;")
                if called_spec.ret_ty.startswith("*") or called_spec.ret_ty.startswith("^"):
                    ptr_vars.add(vname)
                    if called_spec.ret_ty.startswith("*"):
                        local_owned_boxes.append(vname)
                b_idx += 1
                continue

            # Handle `val/var x = [* | *in(arena) | ^]StructName { ... }`
            m_decl_struct = re.match(
                r"^(?:val|var)\s+([A-Za-z0-9_]+)(?:\s*:\s*[^=]+)?\s*=\s*(\*in\(([A-Za-z0-9_]+)\)\s*|\*|\^)?([A-Za-z0-9_]+)\s*\{(.*)\}$",
                stmt,
            )
            if m_decl_struct and m_decl_struct.group(4) in ast.structs:
                vname = m_decl_struct.group(1)
                declared_locals.add(vname)
                alloc_prefix = (m_decl_struct.group(2) or "").strip()
                arena_var = m_decl_struct.group(3)
                sname = m_decl_struct.group(4)
                finits = parse_struct_field_inits(m_decl_struct.group(5), ast, fspec, ptr_vars, struct_name=sname)
                if alloc_prefix == "*":
                    out.append(f"    {sname}* {vname} = ({sname}*)jn_box_alloc(sizeof({sname}));")
                    out.append(f"    *{vname} = ({sname}){{ {finits} }};")
                    ptr_vars.add(vname)
                    local_owned_boxes.append(vname)
                elif alloc_prefix.startswith("*in("):
                    a_arg = arena_var if arena_var in ptr_vars else f"&{arena_var}"
                    out.append(f"    {sname}* {vname} = ({sname}*)jn_arena_alloc({a_arg}, sizeof({sname}));")
                    out.append(f"    *{vname} = ({sname}){{ {finits} }};")
                    ptr_vars.add(vname)
                elif alloc_prefix == "^":
                    out.append(f"    {sname}* {vname} = ({sname}*)jn_gc_alloc(sizeof({sname}));")
                    out.append(f"    *{vname} = ({sname}){{ {finits} }};")
                    ptr_vars.add(vname)
                else:
                    out.append(f"    {sname} {vname} = ({sname}){{ {finits} }};")
                b_idx += 1
                continue

            # Handle `val/var x = expr`
            m_decl = re.match(r"^(?:val|var)\s+([A-Za-z0-9_]+)(?:\s*:\s*([A-Za-z0-9_*^?]+))?\s*=\s*(.+)$", stmt)
            if m_decl:
                vname = m_decl.group(1)
                declared_locals.add(vname)
                expl_ty = m_decl.group(2)
                rhs = m_decl.group(3).strip()
                c_rhs = translate_expr(rhs, ast, fspec, ptr_vars=ptr_vars)
                fn_prefix = c_rhs.split("(")[0].strip()
                matched_spec = next(
                    (fs for fs in ast.functions.values() if c_fn_name(fs) == fn_prefix),
                    None,
                )
                if expl_ty:
                    c_ty = map_c_type(expl_ty)
                    if expl_ty.startswith("*") or expl_ty.startswith("^"):
                        ptr_vars.add(vname)
                elif rhs.startswith("Arena.new"):
                    c_ty = "JnArena"
                elif matched_spec:
                    c_ty = map_c_type(matched_spec.ret_ty)
                    if matched_spec.ret_ty.startswith("*") or matched_spec.ret_ty.startswith("^"):
                        ptr_vars.add(vname)
                        if matched_spec.ret_ty.startswith("*") and not any(
                            p.ty == "Arena" for p in matched_spec.params
                        ):
                            local_owned_boxes.append(vname)
                elif "jn_mk_str" in c_rhs:
                    c_ty = "jn_str"
                elif not rhs.startswith("if ") and (
                    c_rhs in ("true", "false") or "==" in rhs or "||" in rhs or "&&" in rhs
                ):
                    c_ty = "bool"
                elif "self->data" in c_rhs:
                    c_ty = "int32_t"
                else:
                    c_ty = "int64_t"
                out.append(f"    {c_ty} {vname} = {c_rhs};")
                b_idx += 1
                continue

            # Skip repeated requires/ensures if LLM placed them inside function body
            if stmt.startswith("requires ") or stmt.startswith("ensures "):
                b_idx += 1
                continue

            # If this is the last statement of a non-void function or branch and is an expression (not assignment), treat as return
            if (
                (b_idx == len(blines) - 1 or blines[b_idx + 1].startswith("}"))
                and fspec.ret_ty != "void"
                and "=" not in stmt.replace("==", "").replace("!=", "").replace("<=", "").replace(">=", "")
            ):
                c_ret = translate_expr(stmt, ast, fspec, ptr_vars=ptr_vars)
                val_c = map_c_type(fspec.ret_ty)
                out.append(f"    {{ {val_c} result = {c_ret};")
                out.extend(emit_exit_checks("result"))
                if fspec.err_ty:
                    out.append(f"    return ({ret_c}){{ .is_err = false, .val = result }}; }}")
                else:
                    out.append("    return result; }")
                b_idx += 1
                continue

            c_stmt = translate_expr(stmt, ast, fspec, ptr_vars=ptr_vars)
            out.append(f"    {c_stmt};")
            b_idx += 1

        if fspec.ret_ty == "void":
            out.extend(emit_exit_checks(None))
            if fspec.err_ty:
                out.append(f"    return ({ret_c}){{ .is_err = false, .val = 0 }};")
            else:
                out.append("    return 0;")

        out.append("}")
        out.append("")

    # 5. Emit @example test runners and main()
    for idx, ex in enumerate(ast.examples):
        out.append(f"static void run_example_{idx}(void) {{")
        b_idx = 0
        ex_ptr_vars: set = set()
        ex_lines = [l.strip() for l in ex.body_lines if l.strip()]
        while b_idx < len(ex_lines):
            stmt = ex_lines[b_idx]

            if stmt.startswith("while ") and stmt.endswith("{"):
                w_cond = stmt[len("while ") : -1].strip()
                out.append(f"    while ({translate_expr(w_cond, ast, ptr_vars=ex_ptr_vars)}) {{")
                b_idx += 1
                continue
            if stmt == "}":
                out.append("    }")
                b_idx += 1
                continue

            m_assert_is = re.match(
                r"^assert\(([A-Za-z0-9_]+)\s+is\s+(?:Err\(([A-Za-z0-9_.]+)\)|([A-Za-z0-9_.]+))\)$",
                stmt,
            )
            if m_assert_is:
                vname = m_assert_is.group(1)
                err_variant = m_assert_is.group(2) or m_assert_is.group(3)
                expected_tag = translate_expr(err_variant, ast, ptr_vars=ex_ptr_vars)
                escaped = stmt.replace('"', '\\"')
                out.append(
                    f'    if (!({vname}.is_err && {vname}.err.err_tag == {expected_tag})) jn_contract_fail("example_assert", "example_{idx}", "{escaped}");'
                )
                b_idx += 1
                continue

            m_assert = re.match(r"^assert\((.+)\)$", stmt)
            if m_assert:
                inner = m_assert.group(1).strip()
                inner = re.sub(r"([A-Za-z0-9_.]+\([^)]*\))!", r"\1.val", inner)
                c_inner = translate_expr(inner, ast, ptr_vars=ex_ptr_vars)
                escaped = stmt.replace('"', '\\"')
                out.append(
                    f'    if (!({c_inner})) jn_contract_fail("example_assert", "example_{idx}", "{escaped}");'
                )
                b_idx += 1
                continue

            m_unwrap_decl = re.match(r"^(?:val|var)\s+([A-Za-z0-9_]+)\s*=\s*(.+)!$", stmt)
            if m_unwrap_decl:
                vname = m_unwrap_decl.group(1)
                call_expr = m_unwrap_decl.group(2).strip()
                c_call = translate_expr(call_expr, ast, ptr_vars=ex_ptr_vars)
                fn_prefix = c_call.split("(")[0].strip()
                matched_spec = next(
                    (fs for fs in ast.functions.values() if c_fn_name(fs) == fn_prefix),
                    None,
                )
                res_ty = result_typedef_name(matched_spec)
                val_ty = map_c_type(matched_spec.ret_ty)
                if matched_spec.ret_ty.startswith("*") or matched_spec.ret_ty.startswith("^"):
                    ex_ptr_vars.add(vname)
                out.append(f"    {res_ty} _u_{vname} = {c_call};")
                out.append(
                    f'    if (_u_{vname}.is_err) jn_contract_fail("unwrap_err", "example_{idx}", "{vname}");'
                )
                out.append(f"    {val_ty} {vname} = _u_{vname}.val;")
                b_idx += 1
                continue

            if stmt.endswith("!"):
                call_expr = stmt[:-1].strip()
                c_call = translate_expr(call_expr, ast, ptr_vars=ex_ptr_vars)
                out.append(
                    f'    if (({c_call}).is_err) jn_contract_fail("unwrap_err", "example_{idx}", "stmt");'
                )
                b_idx += 1
                continue

            m_decl = re.match(r"^(?:val|var)\s+([A-Za-z0-9_]+)(?:\s*:\s*([A-Za-z0-9_*^?]+))?\s*=\s*(.+)$", stmt)
            if m_decl:
                vname = m_decl.group(1)
                expl_ty = m_decl.group(2)
                rhs = m_decl.group(3).strip()
                c_rhs = translate_expr(rhs, ast, ptr_vars=ex_ptr_vars)
                fn_prefix = c_rhs.split("(")[0].strip()
                matched_spec = next(
                    (fs for fs in ast.functions.values() if c_fn_name(fs) == fn_prefix),
                    None,
                )
                if expl_ty:
                    c_ty = map_c_type(expl_ty)
                    if expl_ty.startswith("*") or expl_ty.startswith("^"):
                        ex_ptr_vars.add(vname)
                elif rhs.startswith("Arena.new"):
                    c_ty = "JnArena"
                elif matched_spec:
                    c_ty = (
                        result_typedef_name(matched_spec)
                        if matched_spec.err_ty
                        else map_c_type(matched_spec.ret_ty)
                    )
                    if not matched_spec.err_ty and (
                        matched_spec.ret_ty.startswith("*") or matched_spec.ret_ty.startswith("^")
                    ):
                        ex_ptr_vars.add(vname)
                else:
                    c_ty = "int32_t"
                out.append(f"    {c_ty} {vname} = {c_rhs};")
                b_idx += 1
                continue

            out.append(f"    {translate_expr(stmt, ast, ptr_vars=ex_ptr_vars)};")
            b_idx += 1

        escaped_title = ex.title.replace('"', '\\"')
        out.append(f'    printf("[PASS] %s (sizeof(JnAnyError)=%zu)\\n", "{escaped_title}", sizeof(JnAnyError));')
        out.append("}")
        out.append("")

    out.append("int main(int argc, char** argv) {")
    out.append("    int target = (argc > 1) ? atoi(argv[1]) : -1;")
    for idx in range(len(ast.examples)):
        out.append(f"    if (target == -1 || target == {idx}) run_example_{idx}();")
    out.append("    return 0;")
    out.append("}")
    return "\n".join(out)


def validate_stage2_memory_and_effects(ast: ModuleAST) -> List[Dict]:
    """
    Stage 2 (`Jenny-Mem v0.3`) Static Ownership, View Escape & Effect Capability Checker:
      - `E0106_READONLY_PARAM_MUTATION`: Mutating a read-only (`borrow`) parameter or `self`
      - `E0201_USE_AFTER_OWN`: Accessing a variable after its ownership was consumed via `own`
      - `E0202_CONFLICTING_MUT_BORROW`: Passing `mut x` and `x` simultaneously in the same call
      - `E0203_VIEW_STRUCT_ESCAPE`: Boxing an implicit stack-bound view struct (`*View` or `^View`)
      - `E0204_UNDECLARED_EFFECT`: Allocating `^T` or calling an `AllocGC` fn without `effects [AllocGC]`
    """
    diags: List[Dict] = []
    view_structs = {sname for sname, sdecl in ast.structs.items() if sdecl.is_stack_view}
    gc_fns = {k for k, fn in ast.functions.items() if "AllocGC" in fn.effects}

    for k, fn in ast.functions.items():
        # Check signature for E0203_VIEW_STRUCT_ESCAPE
        ret_base = fn.ret_ty.lstrip("*^").rstrip("?")
        if (fn.ret_ty.startswith("*") or fn.ret_ty.startswith("^")) and ret_base in view_structs:
            diags.append(
                {
                    "code": "E0203_VIEW_STRUCT_ESCAPE",
                    "severity": "error",
                    "module": ast.name,
                    "line": 1,
                    "function": fn.name,
                    "offending_token": fn.ret_ty,
                    "message": f"Struct `{ret_base}` contains slice/str fields and is an implicit stack-bound view; it cannot be boxed on the heap (`{fn.ret_ty}`). Return `{ret_base}` by value instead.",
                    "suggested_replacement": ret_base,
                }
            )

        readonly_params = {p.name for p in fn.params if p.mode == "borrow"}
        consumed_vars: Dict[str, str] = {}

        for stmt in fn.body_lines:
            s = stmt.strip()
            if not s:
                continue

            # 1. Check E0201_USE_AFTER_OWN (using a variable already consumed in a previous statement)
            for cvar, consume_site in list(consumed_vars.items()):
                if re.search(rf"\b{cvar}\b", s):
                    diags.append(
                        {
                            "code": "E0201_USE_AFTER_OWN",
                            "severity": "error",
                            "module": ast.name,
                            "line": 1,
                            "function": fn.name,
                            "offending_token": cvar,
                            "message": f"Variable `{cvar}` is accessed in `{s}` after its ownership was already consumed by `{consume_site}`! Move all read-only accesses before `own {cvar}`.",
                            "suggested_replacement": f"// Move `{s}` before `{consume_site}`",
                        }
                    )

            # Record new `own <var>` consumptions in this statement
            for m_own in re.finditer(r"\bown\s+([A-Za-z_][A-Za-z0-9_]*)\b", s):
                consumed_vars[m_own.group(1)] = s

            # 2. Check E0106_READONLY_PARAM_MUTATION
            m_assign = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)(?:\.[A-Za-z0-9_]+)+\s*(?:=|\+=|-=|\*=|/=)(?!=)", s)
            if m_assign and m_assign.group(1) in readonly_params:
                rp = m_assign.group(1)
                diags.append(
                    {
                        "code": "E0106_READONLY_PARAM_MUTATION",
                        "severity": "error",
                        "module": ast.name,
                        "line": 1,
                        "function": fn.name,
                        "offending_token": s,
                        "message": f"Cannot mutate field of read-only parameter `{rp}` in `{k}`! Declare `mut {rp}` in the signature if in-place mutation is intended.",
                        "suggested_replacement": f"mut {rp}",
                    }
                )

            # 3. Check E0202_CONFLICTING_MUT_BORROW (`fn(mut x, ..., x)`)
            for m_call in re.finditer(r"\b([A-Za-z_][A-Za-z0-9_]*)\(([^()]*)\)", s):
                args = [a.strip() for a in m_call.group(2).split(",") if a.strip()]
                mut_vars_in_call = set()
                all_vars_in_call: List[str] = []
                for a in args:
                    m_mv = re.match(r"^mut\s+([A-Za-z_][A-Za-z0-9_]*)$", a)
                    if m_mv:
                        v = m_mv.group(1)
                        if v in all_vars_in_call:
                            diags.append(
                                {
                                    "code": "E0202_CONFLICTING_MUT_BORROW",
                                    "severity": "error",
                                    "module": ast.name,
                                    "line": 1,
                                    "function": fn.name,
                                    "offending_token": m_call.group(0),
                                    "message": f"Conflicting mutable borrow of `{v}` in call `{m_call.group(0)}`: `{v}` cannot be borrowed as `mut` and simultaneously passed as another argument.",
                                    "suggested_replacement": "",
                                }
                            )
                        mut_vars_in_call.add(v)
                        all_vars_in_call.append(v)
                    else:
                        m_bv = re.match(r"^(?:own\s+)?([A-Za-z_][A-Za-z0-9_]*)$", a)
                        if m_bv:
                            v = m_bv.group(1)
                            if v in mut_vars_in_call:
                                diags.append(
                                    {
                                        "code": "E0202_CONFLICTING_MUT_BORROW",
                                        "severity": "error",
                                        "module": ast.name,
                                        "line": 1,
                                        "function": fn.name,
                                        "offending_token": m_call.group(0),
                                        "message": f"Conflicting mutable borrow of `{v}` in call `{m_call.group(0)}`: `{v}` cannot be borrowed as `mut` and simultaneously passed as another argument.",
                                        "suggested_replacement": "",
                                    }
                                )
                            all_vars_in_call.append(v)

            # 4. Check E0203_VIEW_STRUCT_ESCAPE in body allocations
            for vs in view_structs:
                if re.search(rf"(?:\*in\([A-Za-z0-9_]+\)\s*|\*|\^){vs}\b", s):
                    diags.append(
                        {
                            "code": "E0203_VIEW_STRUCT_ESCAPE",
                            "severity": "error",
                            "module": ast.name,
                            "line": 1,
                            "function": fn.name,
                            "offending_token": s,
                            "message": f"Implicit stack-bound view struct `{vs}` (containing `str` or `[]T` slice) cannot be allocated on the heap (`*{vs}` / `^{vs}`). Allocate `{vs}` on the stack instead.",
                            "suggested_replacement": re.sub(
                                rf"(?:\*in\([A-Za-z0-9_]+\)\s*|\*|\^)({vs})\b", r"\1", s
                            ),
                        }
                    )

            # 5. Check E0204_UNDECLARED_EFFECT (`^Struct` allocation or calling `effects [AllocGC]` fn without `AllocGC`)
            if "AllocGC" not in fn.effects:
                m_gc_alloc = re.search(r"\^([A-Za-z_][A-Za-z0-9_]*)\s*\{", s)
                if m_gc_alloc and m_gc_alloc.group(1) in ast.structs:
                    diags.append(
                        {
                            "code": "E0204_UNDECLARED_EFFECT",
                            "severity": "error",
                            "module": ast.name,
                            "line": 1,
                            "function": fn.name,
                            "offending_token": f"^{m_gc_alloc.group(1)}",
                            "message": f"Function `{k}` allocates managed GC handle `^{m_gc_alloc.group(1)}` but does not declare `effects [AllocGC]` in its blueprint signature!",
                            "suggested_replacement": "effects [AllocGC]",
                        }
                    )
                for gc_fn in gc_fns:
                    if re.search(rf"\b{re.escape(gc_fn)}\s*\(", s):
                        diags.append(
                            {
                                "code": "E0204_UNDECLARED_EFFECT",
                                "severity": "error",
                                "module": ast.name,
                                "line": 1,
                                "function": fn.name,
                                "offending_token": gc_fn,
                                "message": f"Pure function `{k}` calls `{gc_fn}` which requires `effects [AllocGC]`, but `{k}` does not declare `effects [AllocGC]`!",
                                "suggested_replacement": "effects [AllocGC]",
                            }
                        )

    return diags


def compile_and_run_benchmark(
    bdir: Path, custom_jn_text: Optional[str] = None, check_only: bool = False
) -> Dict:
    jni_file = next(bdir.glob("*.jni"))
    jn_file = next(bdir.glob("*.jn"))
    jni_text = jni_file.read_text(encoding="utf-8")
    jn_text = custom_jn_text if custom_jn_text is not None else jn_file.read_text(encoding="utf-8")

    ast = parse_jni_blueprint(jni_text)
    diags = validate_v2_syntax_or_diagnose(jn_text, ast.name, ast)

    try:
        attach_jn_implementations(ast, jn_text)
        missing_fns = [
            k for k, fn in ast.functions.items() if not fn.body_lines
        ]
        if missing_fns:
            diags.append(
                {
                    "code": "E0104_MISSING_FUNCTION_IMPLEMENTATION",
                    "severity": "error",
                    "module": ast.name,
                    "line": 1,
                    "message": f"Missing implementation body in `.jn` for blueprint function(s): {', '.join(missing_fns)}. Make sure methods on a struct are placed inside `impl StructName {{ ... }}`.",
                    "offending_token": missing_fns[0],
                    "suggested_replacement": generate_jn_skeleton(ast),
                }
            )
        diags.extend(validate_stage2_memory_and_effects(ast))
        # Static contract-to-body verification for `ensures self.field == old(self.field) ± delta`
        for k, fn in ast.functions.items():
            if not fn.body_lines:
                continue
            body_joined = "\n".join(fn.body_lines)
            for ens in fn.ensures:
                m_ens_inc = re.match(
                    r"^self\.([A-Za-z0-9_]+)\s*==\s*old\(self\.\1\)\s*([+\-])\s*(.+)$",
                    ens.strip(),
                )
                if m_ens_inc:
                    fld_name = m_ens_inc.group(1)
                    op_sym = m_ens_inc.group(2)
                    delta_expr = m_ens_inc.group(3).strip()
                    first_branch_idx = next(
                        (
                            idx
                            for idx, bl in enumerate(fn.body_lines)
                            if bl.strip().startswith(("if ", "return "))
                        ),
                        len(fn.body_lines),
                    )
                    updated_before_branch = any(
                        f"self.{fld_name}" in bl for bl in fn.body_lines[:first_branch_idx]
                    )
                    delegated_update = False
                    if fn.struct_owner:
                        for m_call in re.finditer(r"\bself\.([A-Za-z0-9_]+)\s*\(", body_joined):
                            callee_key = f"{fn.struct_owner}.{m_call.group(1)}"
                            callee_fn = ast.functions.get(callee_key)
                            if callee_fn and any(f"self.{fld_name}" in cl for cl in callee_fn.body_lines):
                                delegated_update = True
                                break
                    ret_paths = max(1, sum(1 for bl in fn.body_lines if bl.strip().startswith("return")))
                    if (
                        not updated_before_branch
                        and not delegated_update
                        and body_joined.count(f"self.{fld_name}") < ret_paths
                    ):
                        diags.append(
                            {
                                "code": "E0108_MISSING_ENSURES_FIELD_MUTATION",
                                "severity": "error",
                                "module": ast.name,
                                "line": 1,
                                "function": fn.name,
                                "offending_token": f"ensures {ens}",
                                "message": f"Function `{k}` has unconditional postcondition `ensures {ens}`, but `self.{fld_name}` is not updated on all return paths! Place `self.{fld_name} {op_sym}= {delta_expr}` at the start of `{fn.name}`.",
                                "suggested_replacement": f"self.{fld_name} {op_sym}= {delta_expr}",
                            }
                        )
        if diags:
            return {
                "module": ast.name,
                "compile_ok": False,
                "ai_diagnostics": diags,
                "compile_ms": 0.0,
            }
        c99_code = transpile_module_to_c99(ast)
        if check_only:
            return {
                "module": ast.name,
                "compile_ok": True,
                "ai_diagnostics": [],
                "tolerant_semicolons": ast.tolerant_semicolons,
                "compile_ms": 0.0,
            }
    except Exception as exc:
        return {
            "module": ast.name,
            "compile_ok": False,
            "ai_diagnostics": [
                {
                    "code": "E0105_JN_PARSE_ERROR",
                    "severity": "error",
                    "module": ast.name,
                    "line": 1,
                    "message": f"Syntax error in `.jn`: {exc}",
                    "offending_token": "",
                    "suggested_replacement": generate_jn_skeleton(ast),
                }
            ],
            "compile_ms": 0.0,
        }

    spun_dir = ROOT_DIR / ".spun" / "c99_build"
    spun_dir.mkdir(parents=True, exist_ok=True)
    c_file = spun_dir / f"{ast.name}.c"
    exe_file = spun_dir / f"{ast.name}.exe"
    c_file.write_text(c99_code, encoding="utf-8")

    t0 = time.perf_counter()
    comp = subprocess.run(
        [
            str(CLANG_PATH),
            "-std=c11",
            "-O1",
            "-Wall",
            "-Wno-unused-variable",
            str(c_file),
            "-o",
            str(exe_file),
        ],
        capture_output=True,
        text=True,
    )
    compile_ms = round((time.perf_counter() - t0) * 1000, 2)
    if comp.returncode != 0:
        return {
            "module": ast.name,
            "compile_ok": False,
            "compile_stderr": comp.stderr,
            "compile_ms": compile_ms,
        }

    ex_results = []
    for idx, ex in enumerate(ast.examples):
        t_run = time.perf_counter()
        proc = subprocess.run([str(exe_file), str(idx)], capture_output=True, text=True)
        run_ms = round((time.perf_counter() - t_run) * 1000, 2)
        ex_results.append(
            {
                "id": f"EX-{idx+1}",
                "title": ex.title,
                "exit_code": proc.returncode,
                "passed": proc.returncode == 0,
                "stdout": proc.stdout.strip(),
                "stderr": proc.stderr.strip(),
                "run_ms": run_ms,
            }
        )

    return {
        "module": ast.name,
        "c99_path": str(c_file.relative_to(ROOT_DIR)),
        "compile_ok": True,
        "compile_ms": compile_ms,
        "tolerant_semicolons": ast.tolerant_semicolons,
        "examples": ex_results,
    }


def check_single_file(file_path: Path, custom_text: Optional[str] = None) -> Dict:
    """Fast static analysis and symbol extraction on a single .jni or .jn file for IDE/LSP."""
    text = custom_text if custom_text is not None else file_path.read_text(encoding="utf-8")
    suffix = file_path.suffix.lower()
    bdir = file_path.parent

    if suffix == ".jni":
        diags = []
        lines = text.splitlines()
        in_jenny_fence = False
        for line_no, raw_line in enumerate(lines, start=1):
            stripped = raw_line.strip()
            if stripped.startswith("```jenny") or stripped.startswith("```jn"):
                in_jenny_fence = True
                continue
            if in_jenny_fence and stripped.startswith("```"):
                in_jenny_fence = False
                continue
            if not in_jenny_fence:
                continue
            code_part = raw_line.split("//")[0].strip()
            if not code_part:
                continue
            if re.search(r"&\s*(mut\s+|self\b|[A-Za-z_])", code_part):
                diags.append(
                    {
                        "code": "E0101_FORBIDDEN_REF_SYNTAX",
                        "severity": "error",
                        "line": line_no,
                        "message": "Jenny v2.0 strictly forbids `&T`, `&mut T`, and `&self` in `.jni` blueprints! Parameters are read-only borrows by default (`x: T`, `self`); use `mut x: T` / `mut self` or `own x: T` / `own self`.",
                    }
                )
            if re.match(r"^let\s+([A-Za-z0-9_]+)", code_part):
                diags.append(
                    {
                        "code": "E0102_FORBIDDEN_LET_BINDING",
                        "severity": "error",
                        "line": line_no,
                        "message": "Jenny v2.0 uses `val` (immutable) or `var` (mutable), never `let`.",
                    }
                )

        symbols = []
        mod_name = file_path.stem
        ex_count = 0
        try:
            ast = parse_jni_blueprint(text)
            mod_name = ast.name
            ex_count = len(ast.examples)
            for sname, sdef in ast.structs.items():
                symbols.append({"kind": "struct", "name": sname, "detail": f"struct ({len(sdef.fields)} fields)"})
            for ename, edef in ast.enums.items():
                symbols.append({"kind": "enum", "name": ename, "detail": f"enum ({len(edef.variants)} variants)"})
            for fkey, fdef in ast.functions.items():
                ret_sig = f"{fdef.ret_ty} ! {fdef.err_ty}" if fdef.err_ty else fdef.ret_ty
                symbols.append(
                    {
                        "kind": "function",
                        "name": fkey,
                        "detail": f"-> {ret_sig} (requires: {len(fdef.requires)}, ensures: {len(fdef.ensures)})",
                    }
                )
            for ex in ast.examples:
                symbols.append({"kind": "example", "name": f'@example("{ex.title}")', "detail": "Contract sandbox test"})
        except Exception as exc:
            if not diags:
                diags.append(
                    {
                        "code": "E0105_JNI_PARSE_ERROR",
                        "severity": "error",
                        "line": 1,
                        "message": f"Syntax error in `.jni` blueprint: {exc}",
                    }
                )

        return {
            "file": str(file_path),
            "module": mod_name,
            "kind": "jni",
            "ok": len(diags) == 0,
            "diagnostics": diags,
            "symbols": symbols,
            "examples_count": ex_count,
        }

    jni_candidates = list(bdir.glob("*.jni"))
    if jni_candidates:
        res = compile_and_run_benchmark(bdir, custom_jn_text=text, check_only=True)
        diags = list(res.get("ai_diagnostics", []))
        for line_no, raw_line in enumerate(text.splitlines(), start=1):
            code_part = raw_line.split("//")[0].strip()
            if code_part.endswith(";"):
                diags.append(
                    {
                        "code": "W0103_TOLERANT_TRAILING_SEMICOLON",
                        "severity": "warning",
                        "line": line_no,
                        "message": "Jenny v2.0 is semicolon-free; trailing `;` is automatically absorbed by the compiler.",
                    }
                )
        return {
            "file": str(file_path),
            "module": res.get("module", file_path.stem),
            "kind": "jn",
            "ok": res.get("compile_ok", False),
            "diagnostics": diags,
            "symbols": [],
        }

    diags = validate_v2_syntax_or_diagnose(text, file_path.stem, None)
    return {
        "file": str(file_path),
        "module": file_path.stem,
        "kind": "jn",
        "ok": len(diags) == 0,
        "diagnostics": diags,
        "symbols": [],
    }


def run_stage1_mutations() -> List[Dict]:
    s1_root = ROOT_DIR / "benchmarks" / "stage1_flow"
    b11_dir = s1_root / "B11_layered_gateway"
    b12_dir = s1_root / "B12_stream_pipeline"

    b11_jn = (b11_dir / "layered_gateway.jn").read_text(encoding="utf-8")
    b12_jn = (b12_dir / "stream_pipeline.jn").read_text(encoding="utf-8")

    mutants = [
        {
            "id": "MUT-B11-A",
            "dir": b11_dir,
            "desc": "service_settle_checkout miscalculates total_charged < subtotal",
            "jn_code": b11_jn.replace("val total = sub + tax", "val total = sub - 100"),
        },
        {
            "id": "MUT-B12-A",
            "dir": b12_dir,
            "desc": "execute_pipeline skips clamp_score upper bound 1000",
            "jn_code": b12_jn.replace("|> clamp_score(0, 1000)", ""),
        },
    ]

    results = []
    for m in mutants:
        res = compile_and_run_benchmark(m["dir"], custom_jn_text=m["jn_code"])
        compile_and_run_benchmark(m["dir"])
        first_fail = next((ex for ex in res.get("examples", []) if not ex["passed"]), None)
        intercepted = first_fail is not None and first_fail["exit_code"] == 42
        diag_json = None
        if first_fail and first_fail["stdout"]:
            for line in first_fail["stdout"].splitlines():
                if line.startswith("{"):
                    diag_json = json.loads(line)
        results.append(
            {
                "mutant_id": m["id"],
                "description": m["desc"],
                "intercepted": intercepted,
                "exit_code": first_fail["exit_code"] if first_fail else 0,
                "diagnostic": diag_json,
            }
        )
    return results


def run_stage2_mutations() -> List[Dict]:
    """Verify 100% static interception of Stage 2 memory & effect errors (E0201 ~ E0204 & E0106)."""
    s2_root = ROOT_DIR / "benchmarks" / "stage2_mem"
    b13_dir = s2_root / "B13_pcm_frame_pipeline"
    b14_dir = s2_root / "B14_zero_copy_http_view"
    b16_dir = s2_root / "B16_lru_doubly_linked"

    b13_jn = (b13_dir / "pcm_frame_pipeline.jn").read_text(encoding="utf-8")
    b14_jn = (b14_dir / "http_view.jn").read_text(encoding="utf-8")
    b16_jn = (b16_dir / "lru_doubly_linked.jn").read_text(encoding="utf-8")

    static_mutants = [
        {
            "id": "MUT-S2-E0201",
            "dir": b13_dir,
            "expected_code": "E0201_USE_AFTER_OWN",
            "desc": "Use `*PcmFrame` variable `frame` after `consume_and_archive(own frame)`",
            "jn_code": b13_jn.replace(
                "return consume_and_archive(own frame)",
                "val s = consume_and_archive(own frame)\n    return frame.s0 + s",
            ),
        },
        {
            "id": "MUT-S2-E0106",
            "dir": b13_dir,
            "expected_code": "E0106_READONLY_PARAM_MUTATION",
            "desc": "Mutate `self.s0` inside read-only `peak_energy(self)` method",
            "jn_code": b13_jn.replace(
                "return self.s0 * self.s0",
                "self.s0 = 999\n        return self.s0 * self.s0",
            ),
        },
        {
            "id": "MUT-S2-E0202",
            "dir": b16_dir,
            "expected_code": "E0202_CONFLICTING_MUT_BORROW",
            "desc": "Pass `mut n1` twice in `link_two_nodes(mut n1, mut n1)` causing aliasing mut borrow",
            "jn_code": b16_jn.replace(
                "link_two_nodes(mut n1, mut n2)",
                "link_two_nodes(mut n1, mut n1)",
            ),
        },
        {
            "id": "MUT-S2-E0203",
            "dir": b14_dir,
            "expected_code": "E0203_VIEW_STRUCT_ESCAPE",
            "desc": "Attempt to heap-box stack-bound slice view `*HttpRequestView`",
            "jn_code": b14_jn.replace(
                "return HttpRequestView {",
                "return *HttpRequestView {",
            ),
        },
        {
            "id": "MUT-S2-E0204",
            "dir": b16_dir,
            "expected_code": "E0204_UNDECLARED_EFFECT",
            "desc": "Allocate `^LruNode` inside pure function `sum_linked_pair` without `effects [AllocGC]`",
            "jn_code": b16_jn.replace(
                "return head.next.val_data + tail.prev.val_data",
                "val leaked = ^LruNode { key: 0, val_data: 0, prev: null, next: null }\n    return head.next.val_data + tail.prev.val_data",
            ),
        },
    ]

    results = []
    for m in static_mutants:
        res = compile_and_run_benchmark(m["dir"], custom_jn_text=m["jn_code"], check_only=True)
        diags = res.get("ai_diagnostics", [])
        codes = [d.get("code") for d in diags]
        intercepted = (not res.get("compile_ok")) and (m["expected_code"] in codes)
        results.append(
            {
                "mutant_id": m["id"],
                "expected_code": m["expected_code"],
                "description": m["desc"],
                "intercepted": intercepted,
                "codes_caught": codes,
            }
        )
    return results


def main():
    parser = argparse.ArgumentParser(description="Jenny-Mem v0.3 Compiler & Verification Suite")
    parser.add_argument("--mutate", action="store_true", help="Run Stage 1 & Stage 2 mutation tests")
    parser.add_argument("--check-file", type=str, help="Run fast static check on a single .jni or .jn file and output JSON")
    parser.add_argument("--run-file", type=str, help="Compile and run @example tests for the module containing the given .jni or .jn file")
    parser.add_argument("--skeleton", type=str, help="Generate .jn skeleton from a .jni blueprint file")
    args = parser.parse_args()

    if args.skeleton:
        fpath = Path(args.skeleton).resolve()
        ast = parse_jni_blueprint(fpath.read_text(encoding="utf-8"))
        print(generate_jn_skeleton(ast))
        return

    if args.check_file:
        fpath = Path(args.check_file).resolve()
        print(json.dumps(check_single_file(fpath), indent=2, ensure_ascii=False))
        return

    if args.run_file:
        fpath = Path(args.run_file).resolve()
        bdir = fpath if fpath.is_dir() else fpath.parent
        print(json.dumps(compile_and_run_benchmark(bdir), indent=2, ensure_ascii=False))
        return

    seed_dirs = sorted([d for d in (ROOT_DIR / "benchmarks" / "seed_10").iterdir() if d.is_dir()])
    s1_dirs = sorted([d for d in (ROOT_DIR / "benchmarks" / "stage1_flow").iterdir() if d.is_dir()])
    s2_root = ROOT_DIR / "benchmarks" / "stage2_mem"
    s2_dirs = sorted([d for d in s2_root.iterdir() if d.is_dir()]) if s2_root.exists() else []

    all_reports = []
    for bdir in seed_dirs + s1_dirs + s2_dirs:
        all_reports.append(compile_and_run_benchmark(bdir))

    mutations = run_stage1_mutations() if args.mutate else []
    s2_mutations = run_stage2_mutations() if args.mutate else []
    output = {
        "compiler": "jenny-mem v0.3 (Dual-Track *T / *in(arena) / ^T + Three-State x/mut/own + Static View Escape & Effect Checker)",
        "total_modules": len(all_reports),
        "all_passed": all(
            r.get("compile_ok") and all(ex["passed"] for ex in r.get("examples", []))
            for r in all_reports
        ),
        "benchmarks": all_reports,
        "stage1_mutations": mutations,
        "stage2_mutations": s2_mutations,
    }
    print(json.dumps(output, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
