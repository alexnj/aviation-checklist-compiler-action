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
| `create_release`               | Whether to make the `latest` GitHub release, made again on each build of `main` | `boolean` | `true`                 |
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
| `comment_on_pr`                | Whether to post a comment with build links on pull requests. A pull request from a fork gets no comment, since its token can't write one: the build log and the artifact are on the run | `boolean` | `true`                 |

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
| `4col`                    | Layout for the 4-column PDF (`4col` format).                                     |
| `4col.blocks`             | Maps a checklist title prefix to its layout. The longest matching prefix wins.   |
| `4col.blocks.<p>.style`   | `table`: the checklist is drawn as a reference table (below).                    |
| `4col.logo`               | An image for the header, left of the title and aircraft lines: a PNG or JPEG, from the sidecar's folder. |
| `cards`                   | The checklist's cards, for the `card` format ([Cards](#cards)).                  |
| `memory`                  | The memory checklists, by title: each format marks them ([Memory checklists](#memory-checklists)). |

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

The 4-column PDF's header prints the checklist's `copyrightInfo` in small
type, across the header's width, under the title, the aircraft line and the
logo. A note that begins with the copyright, such as
one a build stamps at the top of a checklist for the formats with no header,
is left out of the 4-column PDF. The other formats keep it.

The build fails, naming the sidecar, when a sidecar isn't valid JSON, has a
key or a style the compiler doesn't know, has a block that matches no
checklist in its file, has a logo that isn't there or isn't a PNG or JPEG, has
a memory checklist that names no checklist or is listed twice, or
has no checklist file next to it. So a typo or a
renamed checklist doesn't pass unnoticed.

### Memory checklists

efis-editor's format has no field to mark a checklist as one to fly from
memory, so the sidecar lists them:

```json
{ "memory": ["Engine Fire In Flight", "Engine Failure After Takeoff"] }
```

Each name is a checklist's whole title, without a trailing ` #`. Each format
puts a mark before those titles:

| Format                                       | Mark | |
| -------------------------------------------- | ---- | --- |
| `4col`, `card`                               | `★`  | Drawn in a bundled font, since the PDFs' Helvetica has no ★: a subset of DejaVu Sans Bold, in `fonts/` with its license. Any other ★ in the text, such as a note that explains the mark, is drawn in it too. |
| `fmd`, `gplt`, `csv`                         | `★`  | These apps show text in the device's fonts, which have it. |
| `ace`, `dynon*`, `afd`, `grt`                | `*`  | Avionics show only Western European characters (Garmin's `.ace` is Latin-1). Every ★ in their text becomes `*` too, so a note that explains the mark still matches. |

The card's sections have titles of their own, so the card marks none: it
boxes memory items, as its lines say (`*` before a line). It draws a ★ in its
text, such as its subtitle, in the bundled font.

A title written `*** Title ***`, the older way, builds as before.

## Cards

A card is a short checklist printed on both sides of a half-letter page:
the normal procedures on the front, with a band of speeds and boxes at the
foot, and the emergency procedures on the back.

The `card` format builds a checklist's card from the checklist itself, by
the `cards` key of its sidecar, as the `4col` format reads `4col`: which of
its items each section of the card keeps, with short text where the card
words an item differently, and where each section goes on the page. You edit
the full checklist in efis-editor, and the card follows it. With `card` in
`formats`, `<name>.json` builds `<name>.card.pdf`, beside `<name>.4col.pdf`.
A checklist with more than one card builds one PDF for each, named by its
card: `<name>.<card>.card.pdf`. A checklist without `cards` builds no card.
The release table links a checklist's cards in its row.

```json
{
  "cards": {
    "N1080M": {
      "front": {
        "title": "Cessna 182Q  N1080M",
        "subtitle": "Memory aid. Not a substitute for the POH.",
        "speeds": "V Speeds (KIAS)",
        "boxes": ["SHORT / SOFT FIELD", "POWER SETTINGS"]
      },
      "back": {
        "title": "N1080M  EMERGENCY AND ABNORMAL",
        "columns": [["ENGINE FAILURE"], ["ENGINE FIRE"], ["GO AROUND"]],
        "data": "N1080M DATA"
      },
      "sections": {
        "COCKPIT": {
          "from": "Preflight Inspection",
          "color": "blue",
          "lines": [
            "Control Lock",
            "Fuel Quantity~1 => Fuel Qty – Check, Cap",
            "!Stay Off Brakes (Placard)"
          ]
        },
        "V Speeds (KIAS)": { "from": "V Speeds" },
        "ENGINE FAILURE": {
          "from": "Engine Failure After Takeoff",
          "color": "red",
          "lines": ["*Airspeed => Airspeed – 70", "*Mixture"]
        }
      }
    }
  }
}
```

A page's sections are in columns: four on the front, and three on the back.
The front above has no `columns`, so it takes every section the card places
nowhere else, in the order of `sections`, and the build balances them: it
spreads them across the page's columns, in order, so the columns' heights are
as even as whole sections allow. The build prints each split it makes, as
`columns`:

```
checklist.sidecar.json: card "N1080M": the front's columns, balanced: [["COCKPIT","START"],["BEFORE TAXI"],["TAKEOFF"],["LANDING"]]
```

A page's `columns` override that: each is a list of section titles, and the
page has as many columns as the list. To move a section from the balanced
split, copy the split into `columns` and edit it. One page of a card needs
its `columns`, which say which sections are on it; the other takes the rest.

A section's lines, each one of:

| Line                                   | Prints                                                                                                   |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `Control Lock`                         | The item of the section's `from` checklist with that prompt, as the full checklist has it, its response in title case: `Control Lock – REMOVE` prints `Control Lock – Remove`. |
| `Fuel Quantity~1`                      | The item's first occurrence (`~2` for the second), for a prompt the checklist has more than once.       |
| `Fuel Quantity~1 => Fuel Qty – Check, Cap` | The text after `=>`, for that item. Every number in it must be in the item.                         |
| `Climb\|Power => Climb: 23 In, 2400 RPM` | An item of another checklist than the section's `from`.                                                |
| `Preflight\|Oil + Cruise\|Oil Temp => Oil: 6-8 QT, 245 F max` | The text after `=>`, for two or more items, joined by ` + `. Every number in it must be in one of them. |
| `*Airspeed`                            | A memory item: each run of them is boxed in red.                                                         |
| `!Stay Off Brakes (Placard)`           | A line with no item in the full checklist.                                                               |

A line that cites more than one item, such as a line of the data strip
that takes its numbers from two checklists, joins them with ` + `, each as a
line cites one: `<item>` from the section's `from`, `<checklist>|<item>`, or
either with `~2`. It needs its text, after `=>`. A prompt may hold ` + `
itself: each item is the longest run of the line's parts that names one.

A line prints as `Prompt – Response`. In the speeds band and the data strip,
an item prints its prompt as it is. A section with a `from` and no `lines`
keeps every item of that checklist, as it is: for the speeds band, its title
items start groups, and its plain-text items are its lines.

Title case capitalizes each word of a response, keeps `a`, `and`, `as`, `at`,
`for`, `of`, `on`, `or`, `the`, `to` and `vs` lower case after the first, and
leaves acronyms as they are: `ADI`, `ADS-B`, `ALT`, `AP`, `ASAP`, `ATC`,
`ATIS`, `CDI`, `CHT`, `COM`, `EGT`, `EIS`, `ELT`, `FPI`, `GPS`, `HSI`, `IFR`,
`KIAS`, `NAV`, `PFT`, `QT`, `RPM` and `VFR`. A card's `acronyms` adds to them.

| Key                                  | Description                                                                                  |
| ------------------------------------ | -------------------------------------------------------------------------------------------- |
| `cards.<card>`                       | A card, by its name, such as the airplane's tail number. A checklist may have more than one: each builds as `<name>.<card>.card.pdf`. |
| `….front.title`, `.subtitle`         | The front's title, in the band at the top, and the line under it. The subtitle is optional. |
| `….front.columns`                    | The front's columns, left to right, each a list of section titles. Optional: without them, the front's sections are balanced across four columns. |
| `….front.speeds`                     | The section printed in the speeds band, in three columns.                                    |
| `….front.bandHeight`                 | The height of the band at the foot of the front, in points. Optional: without it, the band is sized to fit its speeds and boxes, and the front's columns take the rest. |
| `….front.boxes`                      | The sections boxed side by side under the speeds. Optional.                                  |
| `….back.title`, `.subtitle`          | As on the front.                                                                             |
| `….back.columns`                     | The back's columns. Optional: without them, the back's sections are balanced across three columns. |
| `….back.data`                        | The section printed across the foot of the back.                                             |
| `….acronyms`                         | More words that title case leaves as they are. Optional.                                     |
| `….sections.<title>.from`            | The checklist the section's lines come from: the start of its title, as in `4col.blocks`.    |
| `….sections.<title>.color`           | The color of the section's head: `blue`, `green`, `orange`, `red`, `purple` or `yellow`.     |
| `….sections.<title>.lines`           | The section's lines, in order, as above. Without it, every item of `from`.                   |

With `card` in `formats`, the build fails, naming the sidecar, when:

- a line names no checklist or item in the full checklist;
- a number in a line's short text isn't in its item, such as `Oil – 8 Min`
  for `Oil Level – 9 QT MIN`, or in any of its items, for a line that cites
  more than one;
- a line that cites more than one item has no text after `=>`;
- a section isn't on the card, a title on the card names no section, or a
  title is on the card twice;
- neither the front nor the back has `columns`;
- a section doesn't fit in its space on the page.

So the card stays in step with the full checklist.

The card's header prints the full checklist's revision: its number of
commits and the date of its last one, from git. Two environment variables
set the rest of the stamp:

- `BUILD_STAMP`: the build, printed at the foot of each page. Default:
  `Local build <time>`.
- `CHECKLIST_DRAFT`: the card is marked DRAFT, not for operational use,
  unless it's `0`.

## Versions

Each change to the action that reaches `main` is released: its commit is
tagged `vX.Y.Z`, the major tag (`v1`) moves to it, and a
[GitHub release](https://github.com/alexnj/aviation-checklist-compiler-action/releases) lists its PRs. So a workflow can use the
action at one of three levels:

```yaml
# The release's commit, which can't move: the steadiest. Dependabot reads the
# version in the comment, and opens a PR to move both to each new release.
- uses: alexnj/aviation-checklist-compiler-action@<commit SHA> # v1.2.0
# The latest v1 release: fixes and features, nothing that breaks.
- uses: alexnj/aviation-checklist-compiler-action@v1
# Whatever is on main, released or not.
- uses: alexnj/aviation-checklist-compiler-action@main
```

The [release workflow](.github/workflows/release.yml) runs once CI passes on
`main`, and after the nightly canary moves the efis-editor pin. It reads the
version from the commits since the last release, as
[Conventional Commits](https://www.conventionalcommits.org/) does:

- `feat!:` (any type with `!`), or a `BREAKING CHANGE:` footer, raises the
  major: `v1.4.2` → `v2.0.0`.
- `feat:` raises the minor: `v1.4.2` → `v1.5.0`.
- Anything else raises the patch: `v1.4.2` → `v1.4.3`.

A change only to the workflows, the tests or the docs makes no release. To
raise a given part, run the workflow by hand with `bump` set.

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
- uses: alexnj/aviation-checklist-compiler-action@v1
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
