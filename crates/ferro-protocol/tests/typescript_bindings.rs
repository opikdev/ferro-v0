//! Writes the app's TypeScript bindings; CI fails if the committed copy differs.

use ts_rs::Config;

#[test]
fn exports_typescript_bindings() {
    ferro_protocol::export_typescript(&Config::from_env()).expect("bindings are written");
}
