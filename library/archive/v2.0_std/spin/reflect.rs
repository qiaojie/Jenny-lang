//! Equivalent Idiomatic Rust Baseline for `std::spin::reflect` (TCR Audit)

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReflectError {
    IndexOutOfRange,
    InvalidNodeKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AstKind {
    Module,
    StructDecl,
    EnumDecl,
    TraitDecl,
    FnDecl,
    FieldDecl,
    ParamDecl,
    ContractClause,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    pub start: i64,
    pub end: i64,
    pub line: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AstNode<'a> {
    pub node_kind: AstKind,
    pub ident: &'a str,
    pub has_name: bool,
    pub span_start: i64,
    pub span_end: i64,
    pub span_line: i64,
    pub children_len: i64,
    pub pub_vis: bool,
    pub attr_key: &'a str,
    pub attr_val: &'a str,
    pub has_parent: bool,
    pub parent_kind: AstKind,
}

impl<'a> AstNode<'a> {
    #[inline]
    pub fn kind(&self) -> AstKind {
        self.node_kind
    }

    #[inline]
    pub fn name(&self) -> Option<&'a str> {
        if self.has_name {
            Some(self.ident)
        } else {
            None
        }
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
    pub fn child_count(&self) -> i64 {
        assert!(self.children_len >= 0);
        self.children_len
    }

    #[inline]
    pub fn child_at(&self, idx: i64) -> Result<AstNode<'a>, ReflectError> {
        if idx < 0 || idx >= self.child_count() {
            return Err(ReflectError::IndexOutOfRange);
        }
        Ok(AstNode {
            node_kind: AstKind::FieldDecl,
            ident: self.ident,
            has_name: true,
            span_start: self.span_start + idx,
            span_end: self.span_end,
            span_line: self.span_line,
            children_len: 0,
            pub_vis: self.pub_vis,
            attr_key: "",
            attr_val: "",
            has_parent: true,
            parent_kind: self.node_kind,
        })
    }

    #[inline]
    pub fn is_pub(&self) -> bool {
        self.pub_vis
    }

    #[inline]
    pub fn attr(&self, key: &str) -> Option<&'a str> {
        if self.attr_key == key {
            Some(self.attr_val)
        } else {
            None
        }
    }

    #[inline]
    pub fn parent(&self) -> Option<AstNode<'a>> {
        if self.has_parent {
            Some(AstNode {
                node_kind: self.parent_kind,
                ident: self.ident,
                has_name: true,
                span_start: 0,
                span_end: self.span_end,
                span_line: 1,
                children_len: 1,
                pub_vis: true,
                attr_key: "",
                attr_val: "",
                has_parent: false,
                parent_kind: AstKind::Module,
            })
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TypeRef<'a> {
    pub type_name: &'a str,
    pub is_primitive: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StructInfo<'a> {
    pub name: &'a str,
    pub fields_len: i64,
    pub first_field_name: &'a str,
    pub first_field_type: &'a str,
    pub second_field_name: &'a str,
    pub second_field_type: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EnumInfo<'a> {
    pub name: &'a str,
    pub variants_len: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FnInfo<'a> {
    pub name: &'a str,
    pub params_len: i64,
}

impl<'a> StructInfo<'a> {
    #[inline]
    pub fn field_count(&self) -> i64 {
        assert!(self.fields_len >= 0);
        self.fields_len
    }

    #[inline]
    pub fn field_name(&self, idx: i64) -> Result<&'a str, ReflectError> {
        if idx < 0 || idx >= self.field_count() {
            return Err(ReflectError::IndexOutOfRange);
        }
        Ok(if idx == 0 {
            self.first_field_name
        } else {
            self.second_field_name
        })
    }

    #[inline]
    pub fn field_type(&self, idx: i64) -> Result<TypeRef<'a>, ReflectError> {
        if idx < 0 || idx >= self.field_count() {
            return Err(ReflectError::IndexOutOfRange);
        }
        let tname = if idx == 0 {
            self.first_field_type
        } else {
            self.second_field_type
        };
        Ok(TypeRef {
            type_name: tname,
            is_primitive: true,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ParamMode {
    ReadOnly,
    Mut,
    Own,
}

impl<'a> TypeRef<'a> {
    #[inline]
    pub fn implements(&self, trait_name: &str) -> bool {
        self.is_primitive && !trait_name.is_empty()
    }
}

impl<'a> EnumInfo<'a> {
    #[inline]
    pub fn variant_count(&self) -> i64 {
        assert!(self.variants_len >= 0);
        self.variants_len
    }
}

impl<'a> FnInfo<'a> {
    #[inline]
    pub fn param_count(&self) -> i64 {
        assert!(self.params_len >= 0);
        self.params_len
    }

    #[inline]
    pub fn param_mode(&self, idx: i64) -> Result<ParamMode, ReflectError> {
        if idx < 0 || idx >= self.param_count() {
            return Err(ReflectError::IndexOutOfRange);
        }
        Ok(if idx == 0 {
            ParamMode::ReadOnly
        } else {
            ParamMode::Mut
        })
    }

    #[inline]
    pub fn effects(&self) -> &'static [&'static str] {
        &[]
    }

    #[inline]
    pub fn requires_count(&self) -> i64 {
        assert!(self.params_len >= 0);
        self.params_len
    }
}
