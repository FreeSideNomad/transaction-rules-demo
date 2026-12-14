//! Tokenizer for engine expressions, a port of the `safe-expr` 0.2.1 lexer
//! (`parse.rs`), used only to compute error spans.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TokenKind {
    Number,
    Ident,
    String,
    Op,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token {
    pub kind: TokenKind,
    pub start: usize,
    pub end: usize,
}

const OPS: [&str; 23] = [
    "==", "!=", "<=", ">=", "&&", "||", "+", "-", "*", "/", "%", "^", "(", ")", "[", "]", ".", ",",
    "<", ">", "!", "?", ":",
];

/// Tokens of `source` with byte ranges; lexing stops at the first character it cannot read.
#[allow(dead_code)]
pub fn tokens(source: &str) -> Vec<Token> {
    let b = source.as_bytes();
    let mut i = 0;
    let mut out = Vec::new();
    while i < b.len() {
        let c = b[i];
        if c.is_ascii_whitespace() {
            i += 1;
        } else if c.is_ascii_digit() {
            let s = i;
            while i < b.len() && (b[i].is_ascii_digit() || b[i] == b'_') {
                i += 1;
            }
            // '.' followed by a digit is a decimal point; otherwise member access
            if i + 1 < b.len() && b[i] == b'.' && b[i + 1].is_ascii_digit() {
                i += 1;
                while i < b.len() && (b[i].is_ascii_digit() || b[i] == b'_') {
                    i += 1;
                }
            }
            out.push(Token { kind: TokenKind::Number, start: s, end: i });
        } else if c.is_ascii_alphabetic() || c == b'_' {
            let s = i;
            while i < b.len() && (b[i].is_ascii_alphanumeric() || b[i] == b'_') {
                i += 1;
            }
            out.push(Token { kind: TokenKind::Ident, start: s, end: i });
        } else if c == b'"' || c == b'\'' {
            let s = i;
            i += 1;
            while i < b.len() && b[i] != c {
                i += 1;
            }
            if i >= b.len() {
                break; // unterminated string
            }
            i += 1;
            out.push(Token { kind: TokenKind::String, start: s, end: i });
        } else if let Some(op) = OPS.iter().find(|op| source[i..].starts_with(**op)) {
            out.push(Token { kind: TokenKind::Op, start: i, end: i + op.len() });
            i += op.len();
        } else {
            break;
        }
    }
    out
}

/// The byte range of the token that starts at or covers `offset`, else
/// `offset..offset+1` clamped to the source.
#[allow(dead_code)]
pub fn token_at(source: &str, offset: usize) -> (usize, usize) {
    tokens(source)
        .iter()
        .find(|t| t.start <= offset && offset < t.end)
        .map(|t| (t.start, t.end))
        .unwrap_or_else(|| {
            let len = source.len();
            (offset.min(len), (offset + 1).min(len))
        })
}

/// The range of the first occurrence of the dotted path `path` (e.g. "account.foo"
/// or "f"), allowing whitespace around dots, where the first identifier is not
/// preceded by a `.` token.
#[allow(dead_code)]
pub fn find_path(source: &str, path: &str) -> Option<(usize, usize)> {
    let parts: Vec<&str> = path.split('.').collect();
    let toks = tokens(source);
    let text = |t: &Token| &source[t.start..t.end];
    'outer: for (i, first) in toks.iter().enumerate() {
        if first.kind != TokenKind::Ident || text(first) != parts[0] {
            continue;
        }
        if i > 0 && toks[i - 1].kind == TokenKind::Op && text(&toks[i - 1]) == "." {
            continue;
        }
        let mut j = i;
        for part in &parts[1..] {
            let dot = toks.get(j + 1);
            let id = toks.get(j + 2);
            match (dot, id) {
                (Some(d), Some(n))
                    if d.kind == TokenKind::Op
                        && text(d) == "."
                        && n.kind == TokenKind::Ident
                        && text(n) == *part =>
                {
                    j += 2;
                }
                _ => continue 'outer,
            }
        }
        return Some((first.start, toks[j].end));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lexes_a_formula() {
        let src = "account.principal * accountType.interest.get_rate(value_date, account.principal) / 365";
        let kinds: Vec<_> = tokens(src).iter().map(|t| (t.kind, &src[t.start..t.end])).collect();
        assert_eq!(kinds[..4], [(TokenKind::Ident, "account"), (TokenKind::Op, "."), (TokenKind::Ident, "principal"), (TokenKind::Op, "*")]);
        assert_eq!(kinds.last(), Some(&(TokenKind::Number, "365")));
    }

    #[test]
    fn two_character_operators_and_strings() {
        let src = "a <= 'x y' && b != 1.5";
        let texts: Vec<_> = tokens(src).iter().map(|t| &src[t.start..t.end]).collect();
        assert_eq!(texts, ["a", "<=", "'x y'", "&&", "b", "!=", "1.5"]);
    }

    #[test]
    fn finds_paths_and_tokens() {
        let src = "x.account.foo + account . foo";
        assert_eq!(find_path(src, "account.foo"), Some((16, 29)));
        assert_eq!(token_at("max(1,, 2)", 6), (6, 7));
        assert_eq!(find_path("months(2)", "months"), Some((0, 6)));
        assert_eq!(find_path("a", "b"), None);
    }
}
