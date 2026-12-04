# Aviation Checklist Compiler

This is an action that compiles an aviation checklist template repository,
such as the [aviation-checklists](https://github.com/alexnj/aviation-checklists)
repository.

## Inputs

| Input                          | Description                                                        | Type      | Default                |
| ------------------------------ | ------------------------------------------------------------------ | --------- | ---------------------- |
| `checklists_directory`         | The directory containing the checklist JSON files                  | `string`  | `checklists`           |
| `compiler_output_directory`    | The directory where the compiled checklists will be saved          | `string`  | `artifacts`            |
| `release_directory`            | The directory where the final release artifacts will be saved      | `string`  | `output-release`       |
| `create_release`               | Whether to create a GitHub release                                 | `boolean` | `true`                 |
| `efis_editor_repository`       | The repository containing the efis-editor                          | `string`  | `rdamazio/efis-editor` |
| `efis_editor_ref`              | The branch, tag or SHA to checkout from the efis-editor repository. Leave unset to use the verified pin, or set to `main` to track upstream (see [Upstream compatibility](#upstream-compatibility)) | `string`  | SHA in `efis-editor.ref` |
| `efis_editor_patch`            | Path, relative to your repository root, to an extra patch applied to efis-editor after the built-in one | `string`  |                        |
| `formats`                      | A comma-separated list of FormatIds to compile.                    | `string`  |                        |
| `pdf_output_group_heading`     | PDF: Whether to output group headings                              | `boolean` | `false`                |
| `pdf_max_indented_text_height` | PDF: Maximum height for indented text items                        | `number`  | `40`                   |
| `pdf_color_heading`            | PDF: Color for headings                                            | `string`  | `#0000FF`              |
| `pdf_color_emergency`          | PDF: Color for emergency items                                     | `string`  | `#FF0000`              |
| `pdf_color_abnormal`           | PDF: Color for abnormal items                                      | `string`  | `#CF3400`              |
| `pdf_font_size`                | PDF: Font size for text                                            | `number`  | `9`                    |
| `comment_on_pr`                | Whether to post a comment with build links on pull requests        | `boolean` | `true`                 |

## Sidecar files

The checklist JSON follows efis-editor's file format, which has no field for
layout, and rejects a key it doesn't know. So a checklist's layout goes in a
file of its own, next to it: `<name>.sidecar.json` beside `<name>.json`. The
compiler doesn't build sidecars as checklists. A checklist without a sidecar
builds as before.

```json
{ "4col": { "blocks": { "V Speeds": { "style": "table" } } } }
```

| Key                       | Description                                                                      |
| ------------------------- | -------------------------------------------------------------------------------- |
| `4col`                    | Layout for the 4-column PDF (`4col` format). No other format reads the sidecar.  |
| `4col.blocks`             | Maps a checklist title prefix to its layout. The longest matching prefix wins.   |
| `4col.blocks.<p>.style`   | `table`: the checklist is drawn as a reference table (below).                    |

A prefix matches the start of a checklist's title, after a trailing ` #` and
`***` around the title are taken off. So `V Speeds` matches
`V Speeds (KIAS) MGW 2,950 lb #`.

The `table` style draws the checklist in a box in its group's color, with the
title in a filled band at the top. Each line is a row, split at its first
word that starts with a digit: the label (`VNE`) in bold on the left, and the
rest (`179 (red line)`) from a shared column edge, so the numbers line up. A
challenge/response item splits into its challenge and response. A line with
no number, a note or a warning spans the row. Rows are tighter than in a
checklist, and have no rule under each.

The build fails, naming the sidecar, when a sidecar isn't valid JSON, has a
key or a style the compiler doesn't know, has a block that matches no
checklist in its file, or has no checklist file next to it. So a typo or a
renamed checklist doesn't pass unnoticed.

## Upstream compatibility

The action builds on [efis-editor](https://github.com/rdamazio/efis-editor).
To keep upstream changes from breaking your builds, it uses an efis-editor
commit that has been verified to work. That commit's SHA is stored in
[`efis-editor.ref`](efis-editor.ref).

- Every night, the [upstream canary](.github/workflows/upstream-canary.yml)
  builds and tests the action against efis-editor `main`. If the build passes,
  `efis-editor.ref` moves to that commit. If it fails, the canary opens an
  `upstream-break` issue and the pin stays on the last good commit.
- The compiler exits with an error when any checklist fails to convert to any
  format, so your workflow fails instead of publishing an incomplete release.

### Tracking upstream `main`

Versions before the pin always built against efis-editor `main`. To get that
behavior back, for example to pick up a new upstream format before the canary
pins it, set `efis_editor_ref: main`:

```yaml
- uses: alexnj/aviation-checklist-compiler-action@main
  with:
    efis_editor_ref: main
```

If you do this, a breaking upstream change will fail your build until it is
fixed here. To use a specific upstream commit, set `efis_editor_ref` to its SHA.

### Local testing

To test locally, run `./verify_action_local.sh`. To test a different
efis-editor ref, set `EFIS_REF`, for example
`EFIS_REF=main ./verify_action_local.sh`.

### Automatic fixes with Copilot (optional)

If the `COPILOT_ASSIGN_TOKEN` repository secret is set, new `upstream-break`
issues are assigned to the
[Copilot coding agent](https://docs.github.com/en/copilot/using-github-copilot/coding-agent/using-copilot-to-work-on-an-issue),
which opens a PR with a proposed fix. The secret must be a fine-grained
personal access token from a user who has Copilot coding agent access, with
read/write access to Actions, Contents, Issues and Pull requests.
