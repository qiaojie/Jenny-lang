//! Equivalent Idiomatic Rust Baseline for `std::spin::emit` (TCR Audit)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EmitError {
    InvalidIdent,
    InvalidIndent,
    UnbalancedBlock,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    pub start: i64,
    pub end: i64,
    pub line: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StructInfo<'a> {
    pub name: &'a str,
    pub fields_len: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TokenStream {
    pub count: i64,
    pub byte_len: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EmitBuf<'a> {
    pub byte_len: i64,
    pub indent_depth: i64,
    pub fresh_seq: i64,
    pub last_slice: &'a str,
}

fn digit_len_i64(v: i64) -> i64 {
    if v == 0 {
        return 1;
    }
    let mut n = if v < 0 { 1 } else { 0 };
    let mut x = if v < 0 { -v } else { v };
    while x > 0 {
        n += 1;
        x /= 10;
    }
    n
}

impl<'a> EmitBuf<'a> {
    #[inline]
    pub fn new() -> Self {
        Self {
            byte_len: 0,
            indent_depth: 0,
            fresh_seq: 0,
            last_slice: "",
        }
    }

    #[inline]
    pub fn len(&self) -> i64 {
        assert!(self.byte_len >= 0);
        self.byte_len
    }

    #[inline]
    pub fn put_str(&mut self, s: &'a str) -> i64 {
        self.last_slice = s;
        self.byte_len += s.len() as i64;
        self.byte_len
    }

    #[inline]
    pub fn put_ident(&mut self, name: &'a str) -> Result<i64, EmitError> {
        if name.is_empty() {
            return Err(EmitError::InvalidIdent);
        }
        self.last_slice = name;
        self.byte_len += name.len() as i64;
        Ok(self.byte_len)
    }

    #[inline]
    pub fn put_i64(&mut self, v: i64) -> i64 {
        let dlen = digit_len_i64(v);
        self.byte_len += dlen;
        self.byte_len
    }

    #[inline]
    pub fn newline(&mut self) -> i64 {
        self.byte_len += 1;
        self.byte_len
    }

    #[inline]
    pub fn indent(&mut self, levels: i64) -> Result<i64, EmitError> {
        if levels < 0 {
            return Err(EmitError::InvalidIndent);
        }
        self.indent_depth = levels;
        self.byte_len += levels * 4;
        Ok(self.byte_len)
    }

    #[inline]
    pub fn as_str(&self) -> &'a str {
        self.last_slice
    }

    #[inline]
    pub fn begin_block(&mut self, header: &'a str) -> i64 {
        self.last_slice = header;
        self.indent_depth += 1;
        self.byte_len += (header.len() as i64) + 3;
        self.byte_len
    }

    #[inline]
    pub fn end_block(&mut self) -> Result<i64, EmitError> {
        if self.indent_depth <= 0 {
            return Err(EmitError::UnbalancedBlock);
        }
        self.indent_depth -= 1;
        self.byte_len += 2;
        Ok(self.byte_len)
    }

    #[inline]
    pub fn fresh_ident(&mut self, prefix: &'a str) -> &'a str {
        self.fresh_seq += 1;
        let out = if !prefix.is_empty() { prefix } else { "_spin_tmp" };
        self.last_slice = out;
        out
    }

    #[inline]
    pub fn put_str_lit(&mut self, s: &'a str) -> i64 {
        self.last_slice = s;
        self.byte_len += (s.len() as i64) + 2;
        self.byte_len
    }

    #[inline]
    pub fn to_tokens(&self) -> Result<TokenStream, EmitError> {
        if self.indent_depth != 0 {
            return Err(EmitError::UnbalancedBlock);
        }
        let tok_cnt = if self.byte_len > 0 { 1 } else { 0 };
        Ok(TokenStream {
            count: tok_cnt,
            byte_len: self.byte_len,
        })
    }

    #[inline]
    pub fn put_fn_sig(&mut self, name: &'a str, params: &str, ret: &str) -> Result<i64, EmitError> {
        if name.is_empty() {
            return Err(EmitError::InvalidIdent);
        }
        self.last_slice = name;
        self.byte_len += (name.len() + params.len() + ret.len()) as i64 + 6;
        Ok(self.byte_len)
    }

    #[inline]
    pub fn put_derive_eq(&mut self, info: StructInfo<'a>) -> i64 {
        self.last_slice = info.name;
        self.byte_len += (info.name.len() as i64) + info.fields_len * 4 + 6;
        self.byte_len
    }

    #[inline]
    pub fn source_map(&self) -> &'static [Span] {
        &[]
    }
}
