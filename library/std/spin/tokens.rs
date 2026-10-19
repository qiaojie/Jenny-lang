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
}
