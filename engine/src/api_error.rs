use crate::presentation::Diagnostic;
use crate::repo::{Missing, RepoError};
use axum::Json;
use axum::response::{IntoResponse, Response};
use http::{StatusCode, header};
use serde_json::json;

/// A failure as the REST API reports it.
#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub code: &'static str,
    pub detail: String,
    /// What is wrong with a submitted document or form, field by field.
    pub diagnostics: Vec<Diagnostic>,
}
pub type ApiResult<T> = Result<T, ApiError>;

impl ApiError {
    pub fn new(status: StatusCode, code: &'static str, detail: impl Into<String>) -> Self {
        Self {
            status,
            code,
            detail: detail.into(),
            diagnostics: Vec::new(),
        }
    }

    /// A 422 that names each problem.
    pub fn invalid(
        code: &'static str,
        detail: impl Into<String>,
        diagnostics: Vec<Diagnostic>,
    ) -> Self {
        Self {
            diagnostics,
            ..Self::new(StatusCode::UNPROCESSABLE_ENTITY, code, detail)
        }
    }

    /// The cause is deliberately left out of the response.
    pub(crate) fn internal() -> Self {
        Self::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "internal_error",
            "The account service could not complete the request.",
        )
    }
}

impl From<RepoError> for ApiError {
    fn from(error: RepoError) -> Self {
        let missing = |code, detail| Self::new(StatusCode::NOT_FOUND, code, detail);
        match error {
            RepoError::NotFound(Missing::AccountType) => missing(
                "account_type_not_found",
                "This Account Type revision is unavailable.",
            ),
            RepoError::NotFound(Missing::Account) => {
                missing("account_not_found", "This account is unavailable.")
            }
            RepoError::NotFound(Missing::Preview) => {
                missing("preview_not_found", "The requested preview is unavailable.")
            }
            RepoError::NotFound(Missing::Calendar) => missing(
                "calendar_not_found",
                "This calendar revision is unavailable.",
            ),
            RepoError::Conflict => Self::new(
                StatusCode::PRECONDITION_FAILED,
                "revision_conflict",
                "This account changed in another tab. Review a fresh preview before applying.",
            ),
            RepoError::Stale => Self::new(
                StatusCode::CONFLICT,
                "revision_conflict",
                "Another revision of this Account Type was published first. Start again from the latest revision.",
            ),
            RepoError::Invalid(detail) => Self::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_workspace",
                detail,
            ),
            RepoError::Storage(_) => Self::internal(),
        }
    }
}

impl ApiError {
    /// The `Error` object of the API.
    pub fn body(&self) -> serde_json::Value {
        let mut body = json!({ "code": self.code, "detail": self.detail });
        if !self.diagnostics.is_empty() {
            body["diagnostics"] = json!(self.diagnostics);
        }
        body
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = self.body();
        (
            self.status,
            [(header::CACHE_CONTROL, "no-store")],
            Json(body),
        )
            .into_response()
    }
}
