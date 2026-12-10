use serde_json::json;

use super::questions;

#[test]
fn an_option_keeps_its_preview_unless_it_is_blank() {
    let input = json!({ "questions": [{
        "question": "Which button?",
        "header": "Button",
        "multiSelect": false,
        "options": [
            { "label": "Rounded (Recommended)", "description": "Soft", "preview": "╭──╮\n╰──╯" },
            { "label": "Sharp", "description": "Square", "preview": "  " },
        ],
    }]});

    let [question] = &questions(&input)[..] else {
        panic!("one question");
    };
    let [rounded, sharp] = &question.options[..] else {
        panic!("two options");
    };

    assert_eq!(question.header.as_deref(), Some("Button"));
    assert_eq!(rounded.label, "Rounded (Recommended)");
    assert_eq!(rounded.preview.as_deref(), Some("╭──╮\n╰──╯"));
    assert_eq!(sharp.preview, None);
}
