use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{Connection, OpenFlags, params_from_iter};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::sync::Mutex;

pub struct DbState(pub Mutex<Option<Connection>>);

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExecResult {
    pub rows_affected: u64,
    pub last_insert_id: i64,
}

#[derive(Deserialize, Debug)]
pub struct Statement {
    pub sql: String,
    pub params: Vec<Value>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMeta {
    pub save_counter: i64,
    pub last_saved_by: Option<String>,
    pub last_saved_at: Option<String>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DocumentInfo {
    pub application_id: i64,
    pub user_version: i64,
    pub meta: Option<DocumentMeta>,
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn to_sql(value: &Value) -> SqlValue {
    match value {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(i64::from(*b)),
        Value::Number(n) => match n.as_i64() {
            Some(i) => SqlValue::Integer(i),
            None => SqlValue::Real(n.as_f64().unwrap_or(0.0)),
        },
        Value::String(s) => SqlValue::Text(s.clone()),
        other => SqlValue::Text(other.to_string()),
    }
}

fn from_sql(value: ValueRef) -> Value {
    match value {
        ValueRef::Null | ValueRef::Blob(_) => Value::Null,
        ValueRef::Integer(i) => Value::from(i),
        ValueRef::Real(f) => Value::from(f),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
    }
}

pub fn open(path: &str, read_only: bool) -> Result<Connection, String> {
    let access = if read_only {
        OpenFlags::SQLITE_OPEN_READ_ONLY
    } else {
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE
    };
    let conn = Connection::open_with_flags(path, access).map_err(err)?;
    conn.execute_batch("PRAGMA foreign_keys = ON")
        .map_err(err)?;
    Ok(conn)
}

pub fn select(
    conn: &Connection,
    sql: &str,
    params: &[Value],
) -> Result<Vec<Map<String, Value>>, String> {
    let mut stmt = conn.prepare(sql).map_err(err)?;
    let names: Vec<String> = stmt.column_names().iter().map(|n| n.to_string()).collect();
    let bound: Vec<SqlValue> = params.iter().map(to_sql).collect();
    let mut rows = stmt.query(params_from_iter(bound)).map_err(err)?;
    let mut out = Vec::new();
    while let Some(row) = rows.next().map_err(err)? {
        let mut map = Map::new();
        for (i, name) in names.iter().enumerate() {
            map.insert(name.clone(), from_sql(row.get_ref(i).map_err(err)?));
        }
        out.push(map);
    }
    Ok(out)
}

pub fn execute(conn: &Connection, sql: &str, params: &[Value]) -> Result<ExecResult, String> {
    let bound: Vec<SqlValue> = params.iter().map(to_sql).collect();
    let rows_affected = conn.execute(sql, params_from_iter(bound)).map_err(err)?;
    Ok(ExecResult {
        rows_affected: rows_affected as u64,
        last_insert_id: conn.last_insert_rowid(),
    })
}

pub fn transaction(
    conn: &mut Connection,
    statements: &[Statement],
) -> Result<Vec<ExecResult>, String> {
    let tx = conn.transaction().map_err(err)?;
    let mut results = Vec::with_capacity(statements.len());
    for statement in statements {
        let bound: Vec<SqlValue> = statement.params.iter().map(to_sql).collect();
        let rows_affected = tx
            .execute(&statement.sql, params_from_iter(bound))
            .map_err(err)?;
        results.push(ExecResult {
            rows_affected: rows_affected as u64,
            last_insert_id: tx.last_insert_rowid(),
        });
    }
    tx.commit().map_err(err)?;
    Ok(results)
}

pub fn inspect(path: &str) -> Result<DocumentInfo, String> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(err)?;
    let check: String = conn
        .query_row("PRAGMA quick_check", [], |r| r.get(0))
        .map_err(err)?;
    if check != "ok" {
        return Err(format!("Integrity check failed: {check}"));
    }
    let application_id: i64 = conn
        .query_row("PRAGMA application_id", [], |r| r.get(0))
        .map_err(err)?;
    let user_version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(err)?;
    let has_meta: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'document_meta'",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    let meta = if has_meta > 0 {
        conn.query_row(
            "SELECT save_counter, last_saved_by, last_saved_at FROM document_meta LIMIT 1",
            [],
            |r| {
                Ok(DocumentMeta {
                    save_counter: r.get(0)?,
                    last_saved_by: r.get(1)?,
                    last_saved_at: r.get(2)?,
                })
            },
        )
        .ok()
    } else {
        None
    };
    Ok(DocumentInfo {
        application_id,
        user_version,
        meta,
    })
}

pub fn vacuum_into(conn: &Connection, path: &str) -> Result<(), String> {
    let _ = std::fs::remove_file(path);
    conn.execute("VACUUM INTO ?", [path]).map_err(err)?;
    Ok(())
}

fn with_conn<T>(
    state: &tauri::State<DbState>,
    f: impl FnOnce(&mut Connection) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state.0.lock().map_err(err)?;
    let conn = guard
        .as_mut()
        .ok_or_else(|| "Database is not open".to_string())?;
    f(conn)
}

#[tauri::command(async)]
pub fn db_open(state: tauri::State<DbState>, path: String, read_only: bool) -> Result<(), String> {
    let conn = open(&path, read_only)?;
    *state.0.lock().map_err(err)? = Some(conn);
    Ok(())
}

#[tauri::command(async)]
pub fn db_close(state: tauri::State<DbState>) -> Result<(), String> {
    *state.0.lock().map_err(err)? = None;
    Ok(())
}

#[tauri::command(async)]
pub fn db_select(
    state: tauri::State<DbState>,
    sql: String,
    params: Vec<Value>,
) -> Result<Vec<Map<String, Value>>, String> {
    with_conn(&state, |c| select(c, &sql, &params))
}

#[tauri::command(async)]
pub fn db_execute(
    state: tauri::State<DbState>,
    sql: String,
    params: Vec<Value>,
) -> Result<ExecResult, String> {
    with_conn(&state, |c| execute(c, &sql, &params))
}

#[tauri::command(async)]
pub fn db_transaction(
    state: tauri::State<DbState>,
    statements: Vec<Statement>,
) -> Result<Vec<ExecResult>, String> {
    with_conn(&state, |c| transaction(c, &statements))
}

#[tauri::command(async)]
pub fn db_vacuum_into(state: tauri::State<DbState>, path: String) -> Result<(), String> {
    with_conn(&state, |c| vacuum_into(c, &path))
}

#[tauri::command(async)]
pub fn db_inspect(path: String) -> Result<DocumentInfo, String> {
    inspect(&path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_db() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.astute").to_string_lossy().into_owned();
        (dir, path)
    }

    #[test]
    fn select_maps_types() {
        let (_d, path) = temp_db();
        let conn = open(&path, false).unwrap();
        execute(
            &conn,
            "CREATE TABLE t (i INTEGER, r REAL, s TEXT, n TEXT, b INTEGER)",
            &[],
        )
        .unwrap();
        let res = execute(
            &conn,
            "INSERT INTO t VALUES (?, ?, ?, ?, ?)",
            &[json!(7), json!(1.5), json!("hi"), Value::Null, json!(true)],
        )
        .unwrap();
        assert_eq!(
            res,
            ExecResult {
                rows_affected: 1,
                last_insert_id: 1
            }
        );
        let rows = select(&conn, "SELECT * FROM t WHERE s = ?", &[json!("hi")]).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(
            Value::Object(rows[0].clone()),
            json!({"i": 7, "r": 1.5, "s": "hi", "n": null, "b": 1})
        );
    }

    #[test]
    fn foreign_keys_are_enforced() {
        let (_d, path) = temp_db();
        let conn = open(&path, false).unwrap();
        execute(&conn, "CREATE TABLE p (id INTEGER PRIMARY KEY)", &[]).unwrap();
        execute(&conn, "CREATE TABLE c (pid INTEGER REFERENCES p(id))", &[]).unwrap();
        assert!(execute(&conn, "INSERT INTO c VALUES (?)", &[json!(99)]).is_err());
    }

    #[test]
    fn transaction_rolls_back_on_error() {
        let (_d, path) = temp_db();
        let mut conn = open(&path, false).unwrap();
        execute(&conn, "CREATE TABLE t (id INTEGER PRIMARY KEY)", &[]).unwrap();
        let statements = vec![
            Statement {
                sql: "INSERT INTO t VALUES (?)".into(),
                params: vec![json!(1)],
            },
            Statement {
                sql: "INSERT INTO t VALUES (?)".into(),
                params: vec![json!(1)],
            },
        ];
        assert!(transaction(&mut conn, &statements).is_err());
        let rows = select(&conn, "SELECT COUNT(*) AS n FROM t", &[]).unwrap();
        assert_eq!(rows[0]["n"], json!(0));
    }

    #[test]
    fn transaction_returns_each_statements_result() {
        let (_d, path) = temp_db();
        let mut conn = open(&path, false).unwrap();
        execute(
            &conn,
            "CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)",
            &[],
        )
        .unwrap();
        let sql = |s: &str| Statement {
            sql: s.into(),
            params: vec![],
        };
        let results = transaction(
            &mut conn,
            &[
                sql("INSERT INTO t (v) VALUES ('a')"),
                sql("INSERT INTO t (v) VALUES ('b')"),
                sql("UPDATE t SET v = 'c'"),
            ],
        )
        .unwrap();
        assert_eq!(
            results
                .iter()
                .map(|r| (r.rows_affected, r.last_insert_id))
                .collect::<Vec<_>>(),
            vec![(1, 1), (1, 2), (2, 2)]
        );
    }

    #[test]
    fn inspect_reads_ids_and_meta() {
        let (_d, path) = temp_db();
        let conn = open(&path, false).unwrap();
        conn.execute_batch(
            "PRAGMA application_id = 1095587924; PRAGMA user_version = 3;
             CREATE TABLE document_meta (save_counter INTEGER, last_saved_by TEXT, last_saved_at TEXT);
             INSERT INTO document_meta VALUES (5, 'Mac', '2026-01-01T00:00:00Z');",
        )
        .unwrap();
        drop(conn);
        let info = inspect(&path).unwrap();
        assert_eq!(info.application_id, 1095587924);
        assert_eq!(info.user_version, 3);
        assert_eq!(
            info.meta,
            Some(DocumentMeta {
                save_counter: 5,
                last_saved_by: Some("Mac".into()),
                last_saved_at: Some("2026-01-01T00:00:00Z".into()),
            })
        );
    }

    #[test]
    fn inspect_without_meta_table_has_none() {
        let (_d, path) = temp_db();
        let conn = open(&path, false).unwrap();
        conn.execute_batch("PRAGMA user_version = 1; CREATE TABLE x (a)")
            .unwrap();
        drop(conn);
        assert_eq!(inspect(&path).unwrap().meta, None);
    }

    #[test]
    fn inspect_rejects_non_sqlite() {
        let (_d, path) = temp_db();
        std::fs::write(&path, "this is just text, not a database at all").unwrap();
        assert!(inspect(&path).is_err());
    }

    #[test]
    fn inspect_rejects_truncated_file() {
        let (d, path) = temp_db();
        let conn = open(&path, false).unwrap();
        conn.execute_batch(
            "PRAGMA application_id = 1095587924; CREATE TABLE x (a); INSERT INTO x VALUES (1)",
        )
        .unwrap();
        drop(conn);
        let bytes = std::fs::read(&path).unwrap();
        let truncated = d.path().join("trunc.astute");
        std::fs::write(&truncated, &bytes[..100]).unwrap();
        assert!(inspect(truncated.to_str().unwrap()).is_err());
    }

    #[test]
    fn vacuum_into_writes_readable_snapshot() {
        let (d, path) = temp_db();
        let conn = open(&path, false).unwrap();
        execute(&conn, "CREATE TABLE t (a)", &[]).unwrap();
        let snap = d.path().join("snap.db");
        vacuum_into(&conn, snap.to_str().unwrap()).unwrap();
        assert!(inspect(snap.to_str().unwrap()).is_ok());
    }
}
