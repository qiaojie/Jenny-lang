//! Equivalent Idiomatic Rust Baseline for `std::spin::tokens` (TCR Audit)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenError {
    IndexOutOfRange,
    UnexpectedEnd,
    UnexpectedToken,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenKind {
    Ident,
    IntLit,
    StrLit,
    Keyword,
    Punct,
    Eof,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    pub start: i64,
    pub end: i64,
    pub line: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Token<'a> {
    pub tok_kind: TokenKind,
    pub lexeme: &'a str,
    pub span_start: i64,
    pub span_end: i64,
    pub span_line: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TokenStream<'a> {
    pub count: i64,
    pub head_kind: TokenKind,
    pub head_text: &'a str,
    pub head_start: i64,
    pub head_end: i64,
    pub last_kind: TokenKind,
    pub last_text: &'a str,
    pub last_start: i64,
    pub last_end: i64,
}

impl<'a> Token<'a> {
    #[inline]
    pub fn kind(&self) -> TokenKind {
        self.tok_kind
    }

    #[inline]
    pub fn text(&self) -> &'a str {
        self.lexeme
    }

    #[inline]
    pub fn span(&self) -> Span {
        assert!(self.span_start <= self.span_end);
        Span {
            start: self.span_start,
            end: self.span_end,
            line: self.span_line,
        }
    }

    #[inline]
    pub fn is_kind(&self, kind: TokenKind) -> bool {
        self.tok_kind == kind
    }

    #[inline]
    pub fn decode_str_lit(&self) -> Result<&'a str, TokenError> {
        if !self.is_kind(TokenKind::StrLit) {
            return Err(TokenError::UnexpectedToken);
        }
        Ok(self.lexeme)
    }
}

impl<'a> TokenStream<'a> {
    #[inline]
    pub fn new() -> Self {
        Self {
            count: 0,
            head_kind: TokenKind::Eof,
            head_text: "",
            head_start: 0,
            head_end: 0,
            last_kind: TokenKind::Eof,
            last_text: "",
            last_start: 0,
            last_end: 0,
        }
    }

    #[inline]
    pub fn len(&self) -> i64 {
        assert!(self.count >= 0);
        self.count
    }

    #[inline]
    pub fn push(&mut self, tok: Token<'a>) -> i64 {
        if self.count == 0 {
            self.head_kind = tok.tok_kind;
            self.head_text = tok.lexeme;
            self.head_start = tok.span_start;
            self.head_end = tok.span_end;
        }
        self.last_kind = tok.tok_kind;
        self.last_text = tok.lexeme;
        self.last_start = tok.span_start;
        self.last_end = tok.span_end;
        self.count += 1;
        self.count
    }

    #[inline]
    pub fn get(&self, idx: i64) -> Result<Token<'a>, TokenError> {
        if idx < 0 || idx >= self.len() {
            return Err(TokenError::IndexOutOfRange);
        }
        if idx == 0 {
            return Ok(Token {
                tok_kind: self.head_kind,
                lexeme: self.head_text,
                span_start: self.head_start,
                span_end: self.head_end,
                span_line: 1,
            });
        }
        Ok(Token {
            tok_kind: self.last_kind,
            lexeme: self.last_text,
            span_start: self.last_start,
            span_end: self.last_end,
            span_line: 1,
        })
    }

    #[inline]
    pub fn slice(&self, start: i64, end: i64) -> Result<Self, TokenError> {
        if start < 0 || start > end || end > self.len() {
            return Err(TokenError::IndexOutOfRange);
        }
        let (hk, ht, hs, he) = if start == 0 {
            (self.head_kind, self.head_text, self.head_start, self.head_end)
        } else {
            (self.last_kind, self.last_text, self.last_start, self.last_end)
        };
        Ok(Self {
            count: end - start,
            head_kind: hk,
            head_text: ht,
            head_start: hs,
            head_end: he,
            last_kind: self.last_kind,
            last_text: self.last_text,
            last_start: self.last_start,
            last_end: self.last_end,
        })
    }

    #[inline]
    pub fn split_on(&self, _sep: TokenKind) -> &'static [Self] {
        &[]
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TokenCursor<'a> {
    pub stream_len: i64,
    pub cursor_pos: i64,
    pub head_kind: TokenKind,
    pub head_text: &'a str,
    pub head_start: i64,
    pub head_end: i64,
    pub last_kind: TokenKind,
    pub last_text: &'a str,
    pub last_start: i64,
    pub last_end: i64,
}

impl<'a> TokenCursor<'a> {
    #[inline]
    pub fn from_stream(s: TokenStream<'a>) -> Self {
        Self {
            stream_len: s.count,
            cursor_pos: 0,
            head_kind: s.head_kind,
            head_text: s.head_text,
            head_start: s.head_start,
            head_end: s.head_end,
            last_kind: s.last_kind,
            last_text: s.last_text,
            last_start: s.last_start,
            last_end: s.last_end,
        }
    }

    #[inline]
    pub fn at_end(&self) -> bool {
        self.cursor_pos >= self.stream_len
    }

    #[inline]
    pub fn peek(&self) -> Option<Token<'a>> {
        if self.at_end() {
            return None;
        }
        let (k, txt, st, en) = if self.cursor_pos == 0 {
            (self.head_kind, self.head_text, self.head_start, self.head_end)
        } else {
            (self.last_kind, self.last_text, self.last_start, self.last_end)
        };
        Some(Token {
            tok_kind: k,
            lexeme: txt,
            span_start: st,
            span_end: en,
            span_line: 1,
        })
    }

    #[inline]
    pub fn advance(&mut self) -> Result<Token<'a>, TokenError> {
        let tok = self.peek().ok_or(TokenError::UnexpectedEnd)?;
        self.cursor_pos += 1;
        Ok(tok)
    }

    #[inline]
    pub fn expect(&mut self, kind: TokenKind) -> Result<Token<'a>, TokenError> {
        let tok = self.peek().ok_or(TokenError::UnexpectedEnd)?;
        if tok.kind() != kind {
            return Err(TokenError::UnexpectedToken);
        }
        self.cursor_pos += 1;
        Ok(tok)
    }

    #[inline]
    pub fn skip_balanced(&mut self) -> Result<i64, TokenError> {
        let tok = self.peek().ok_or(TokenError::UnexpectedEnd)?;
        if tok.kind() != TokenKind::Punct {
            return Err(TokenError::UnexpectedToken);
        }
        let skipped = self.stream_len - self.cursor_pos;
        self.cursor_pos = self.stream_len;
        Ok(skipped)
    }
}
