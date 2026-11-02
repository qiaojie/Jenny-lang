#!/usr/bin/env python3
"""
Spinning Jenny Standard JSON-RPC 2.0 Language Server (`jenny-lsp`).

Zero external dependencies (uses Python 3 standard library + `node compiler/src/jenny.ts`).
Supports:
- `initialize` / `initialized` / `shutdown` / `exit`
- `textDocument/didOpen`, `textDocument/didChange`, `textDocument/didSave`
- `textDocument/publishDiagnostics` (bridges `node compiler/src/jenny.ts check <file> --ai-json --allow-vnext`)
- `textDocument/hover` (Jenny contract, storage domain & built-in documentation)
- `textDocument/documentSymbol` (Outline symbols for `.jni` and `.jn` files)
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT_DIR = Path(__file__).resolve().parents[3]
COMPILER_DIR = ROOT_DIR / "compiler"
COMPILER_CLI = COMPILER_DIR / "src" / "jenny.ts"

HOVER_DOCS: Dict[str, str] = {
    "requires": "**`requires <cond> [else <ErrVariant>]`**\n\nFirst-class precondition contract verified at function entry.",
    "ensures": "**`ensures <cond>`**\n\nFirst-class postcondition contract verified at every `return` path. Supports `result` and `old(expr)`.",
    "invariant": "**`invariant <cond>` / `invariant { ... }`**\n\nStruct data invariant verified after construction and every `mut self` method.",
    "old": "**`old(<expr>)`**\n\nCaptures entry-state snapshot for `ensures` postcondition verification.",
    "result": "**`result`**\n\nBinds the return value inside `ensures` contract clauses.",
    "mut": "**`mut`**\n\nIn-place mutable borrow parameter/receiver modifier (`mut x: T`, `mut self`). Jenny abolishes `&mut T`.",
    "own": "**`own`**\n\nOwnership transfer modifier (`own x: T`, `own self`).",
    "val": "**`val`**\n\nImmutable local binding (`val x: i64 = 42`).",
    "var": "**`var`**\n\nMutable local binding (`var x: i64 = 0`).",
    "const": "**`const`**\n\nCompile-time constant evaluated by CTFE (`const MAX: isize = 64`).",
    "type": "**`type`**\n\nType alias or union type-set constraint (`type Numeric = Int | Float`).",
    "isize": "**`isize`**\n\nSigned pointer-width integer alias (`i64` on 64-bit, `i32` on 32-bit); standard type for `.len()`, `.cap()`, and indexing.",
    "usize": "**`usize`**\n\nUnsigned pointer-width integer alias (`u64` on 64-bit, `u32` on 32-bit); returned by `sizeof<T>()` and `alignof<T>()`.",
    "guard": "**`guard <cond> else { ... }`**\n\nLinear precondition/pattern guard that enforces early exit (`return`/`raise`/`break`/`continue`) on failure.",
    "new": "**`new <domain> <ConstructExpr>`**\n\nUnified domain allocation (`new heap`, `new gc`, `new arena(a)`, `new handle(pool)`, `new shared(mutex)`, `new stack [n]T`).",
    "drop": "**`drop <binding>`**\n\nExplicitly runs scope-exit destruction and transitions binding state to `Moved`.",
    "heap": "**`heap T` / `heap? T`**\n\nUnique ownership heap box (`UniqueMove`, 8B null-niche optimized).",
    "gc": "**`gc T` / `gc(weak) T`**\n\nManaged heap reference with non-moving reference counting and cycle collection.",
    "arena": "**`arena T` / `arena('a) T`**\n\nRegion arena reference (`ArenaStorable`) with `KR` reader guard or brand `'a`.",
    "handle": "**`handle T`**\n\n64-bit generational pool handle (`{ index: u32, gen: u32 }`).",
    "borrow": "**`borrow T` / `borrow(mut) T`**\n\nRuntime borrow guard acquired inside `rcheck(pool) { ... }`.",
    "shared": "**`shared(readonly|mutex|rwlock|atomic) T`**\n\nCross-thread synchronized carrier.",
    "raw": "**`raw T` / `raw(mut) T` / `raw? T`**\n\nForeign C pointer (`TrivialCopy`, requires `uncheck(ffi)` to dereference).",
    "AnyError": "**`AnyError`**\n\n16-byte type-erased error root (`UniqueMove ∧ NeedsDrop`).",
    "FaultCode": "**`FaultCode`**\n\n1-byte built-in enum of the 14 runtime fault codes (`IntegerOverflow` .. `GcHandleExhausted`), supporting `.name() -> str`.",
    "sizeof": "**`sizeof<T>() -> usize`**\n\nCompile-time ABI byte size query.",
    "alignof": "**`alignof<T>() -> usize`**\n\nCompile-time ABI byte alignment query.",
    "typeid": "**`typeid<T>() -> u64`**\n\nCompile-time 64-bit FNV-1a nominal type fingerprint.",
    "@operator": "**`@operator(\"<op>\")`**\n\nBinds an `impl` method to one of the 14 whitelisted operators.",
    "@builtin": "**`@builtin(<kind>, ...)`**\n\nTrusted built-in semantic descriptor restricted to `library/builtin/*.jni`.",
    "@repr": "**`@repr(C)`**\n\nC11 ABI layout contract (`FfiSafe` trivial fields, implicit `pub` fields, bitfields, and `union`).",
    "@spin": "**`@spin`**\n\nWhite-box compile-time metaprogramming (`@spin if`, `@spin fn`, `@spin expr`).",
}

DECL_RE = re.compile(
    r"^(?:pub\s+|pkg\s+)?(struct|union|enum|error|trait|impl|type|const|static|fn)\s+([A-Za-z0-9_]+)"
)


def uri_to_path(uri: str) -> Path:
    parsed = urllib.parse.urlparse(uri)
    raw_path = urllib.parse.unquote(parsed.path)
    if raw_path.startswith("/") and len(raw_path) > 2 and raw_path[2] == ":":
        raw_path = raw_path[1:]
    return Path(raw_path)


def run_compiler_check(fpath: Path) -> Dict[str, Any]:
    if not COMPILER_CLI.exists() or not fpath.exists():
        return {}
    try:
        proc = subprocess.run(
            ["node", str(COMPILER_CLI), "check", str(fpath), "--ai-json", "--allow-vnext"],
            cwd=str(COMPILER_DIR),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=10,
        )
        if proc.stdout:
            return json.loads(proc.stdout)
    except Exception:
        pass
    return {}


class JennyLanguageServer:
    def __init__(self) -> None:
        self.documents: Dict[str, str] = {}
        self.running = True

    def send_message(self, payload: Dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        header = f"Content-Length: {len(body)}\r\n\r\n".encode("ascii")
        sys.stdout.buffer.write(header + body)
        sys.stdout.buffer.flush()

    def send_response(self, msg_id: Any, result: Any) -> None:
        self.send_message({"jsonrpc": "2.0", "id": msg_id, "result": result})

    def send_notification(self, method: str, params: Dict[str, Any]) -> None:
        self.send_message({"jsonrpc": "2.0", "method": method, "params": params})

    def publish_diagnostics(self, uri: str) -> None:
        fpath = uri_to_path(uri)
        report = run_compiler_check(fpath)
        lsp_diags: List[Dict[str, Any]] = []

        for fd in report.get("fenceDiagnostics", []):
            line_idx = max(0, int(fd.get("line", 1)) - 1)
            lsp_diags.append(
                {
                    "range": {
                        "start": {"line": line_idx, "character": 0},
                        "end": {"line": line_idx, "character": 20},
                    },
                    "severity": 1,
                    "code": "E0105",
                    "source": "jenny-lsp",
                    "message": f"[围栏] {fd.get('message', '')}",
                }
            )

        for seg in report.get("segments", []):
            for d in seg.get("diagnostics", []):
                span = d.get("span") or {}
                s_line = max(0, int(span.get("startLine", 1)) - 1)
                s_col = max(0, int(span.get("startCol", 1)) - 1)
                e_line = max(s_line, int(span.get("endLine", s_line + 1)) - 1)
                e_col = max(s_col + 1, int(span.get("endCol", s_col + 2)) - 1)
                code = d.get("code") or "E0105"
                sev = 2 if str(code).startswith("W") else 1
                msg = d.get("message", "")
                if d.get("fixRecipe"):
                    msg += f"\n💡 修复建议：{d['fixRecipe']}"
                lsp_diags.append(
                    {
                        "range": {
                            "start": {"line": s_line, "character": s_col},
                            "end": {"line": e_line, "character": e_col},
                        },
                        "severity": sev,
                        "code": code,
                        "source": "jenny-lsp",
                        "message": msg,
                    }
                )

        self.send_notification(
            "textDocument/publishDiagnostics",
            {"uri": uri, "diagnostics": lsp_diags},
        )

    def handle_request(self, msg: Dict[str, Any]) -> None:
        method = msg.get("method", "")
        msg_id = msg.get("id")
        params = msg.get("params", {})

        if method == "initialize":
            self.send_response(
                msg_id,
                {
                    "capabilities": {
                        "textDocumentSync": 1,
                        "hoverProvider": True,
                        "documentSymbolProvider": True,
                    },
                    "serverInfo": {"name": "jenny-lsp", "version": "0.3.0"},
                },
            )
        elif method == "initialized":
            return
        elif method == "shutdown":
            self.send_response(msg_id, None)
        elif method == "exit":
            self.running = False
        elif method == "textDocument/didOpen":
            td = params.get("textDocument", {})
            uri = td.get("uri", "")
            self.documents[uri] = td.get("text", "")
            self.publish_diagnostics(uri)
        elif method == "textDocument/didChange":
            td = params.get("textDocument", {})
            uri = td.get("uri", "")
            changes = params.get("contentChanges", [])
            if changes:
                self.documents[uri] = changes[-1].get("text", "")
        elif method == "textDocument/didSave":
            td = params.get("textDocument", {})
            uri = td.get("uri", "")
            self.publish_diagnostics(uri)
        elif method == "textDocument/hover":
            td = params.get("textDocument", {})
            pos = params.get("position", {})
            uri = td.get("uri", "")
            text = self.documents.get(uri)
            if text is None:
                fpath = uri_to_path(uri)
                if fpath.exists():
                    text = fpath.read_text(encoding="utf-8")
            word = self._word_at(text or "", pos.get("line", 0), pos.get("character", 0))
            if word in HOVER_DOCS:
                self.send_response(
                    msg_id,
                    {"contents": {"kind": "markdown", "value": HOVER_DOCS[word]}},
                )
            else:
                self.send_response(msg_id, None)
        elif method == "textDocument/documentSymbol":
            td = params.get("textDocument", {})
            uri = td.get("uri", "")
            text = self.documents.get(uri)
            if text is None:
                fpath = uri_to_path(uri)
                if fpath.exists():
                    text = fpath.read_text(encoding="utf-8")
            symbols = []
            kind_map = {
                "struct": 23,
                "union": 23,
                "enum": 10,
                "error": 10,
                "trait": 11,
                "impl": 5,
                "type": 26,
                "const": 14,
                "static": 13,
                "fn": 12,
            }
            for idx, raw_line in enumerate((text or "").splitlines()):
                m = DECL_RE.match(raw_line.strip())
                if m:
                    kw, name = m.group(1), m.group(2)
                    symbols.append(
                        {
                            "name": name,
                            "detail": kw,
                            "kind": kind_map.get(kw, 13),
                            "range": {
                                "start": {"line": idx, "character": 0},
                                "end": {"line": idx, "character": len(raw_line)},
                            },
                            "selectionRange": {
                                "start": {"line": idx, "character": 0},
                                "end": {"line": idx, "character": len(raw_line)},
                            },
                        }
                    )
            self.send_response(msg_id, symbols)
        elif msg_id is not None:
            self.send_response(msg_id, None)

    @staticmethod
    def _word_at(text: str, line: int, col: int) -> str:
        lines = text.splitlines()
        if line < 0 or line >= len(lines):
            return ""
        row = lines[line]
        if col < 0 or col > len(row):
            return ""
        start = col
        while start > 0 and (row[start - 1].isalnum() or row[start - 1] in "_@"):
            start -= 1
        end = col
        while end < len(row) and (row[end].isalnum() or row[end] == "_"):
            end += 1
        return row[start:end]

    def run_stdio(self) -> None:
        while self.running:
            headers: Dict[str, str] = {}
            while True:
                line = sys.stdin.buffer.readline()
                if not line:
                    return
                decoded = line.decode("ascii", errors="ignore").strip()
                if not decoded:
                    break
                if ":" in decoded:
                    k, v = decoded.split(":", 1)
                    headers[k.strip().lower()] = v.strip()
            content_len = int(headers.get("content-length", "0"))
            if content_len <= 0:
                continue
            body = sys.stdin.buffer.read(content_len)
            if not body:
                return
            msg = json.loads(body.decode("utf-8"))
            self.handle_request(msg)


if __name__ == "__main__":
    JennyLanguageServer().run_stdio()
