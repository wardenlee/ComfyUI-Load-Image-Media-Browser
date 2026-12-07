# Changelog

## 1.0.9

### Changed

- card meta line: the folder path is replaced by the **upload / generation time** — `YYYY-MM-DD HH:mm` from the file's `st_mtime_ns` — still followed by the size; a missing timestamp renders as `—`
- the sort dropdown now reads **时间 ↓ / 时间 ↑** (`Time ↓` / `Time ↑`) instead of 日期 / Date. The ordering was always by `mtime`, only the wording was wrong
- card meta spans ellipsize instead of overflowing on narrow columns
- version 1.0.9

## 1.0.8

### Added

- **Copy every folder path**: the sidebar-footer *Copy path* button is now a split button — the left half still copies the folder you are browsing, the small `▾` opens an **upward** menu with *Copy current folder path* and *Copy every folder path under 输入 / output*. The latter returns every subfolder of the current root — all levels, absolute paths, one per line, sorted — so the whole list can be pasted into a text box in one go
- new read-only route `GET /thumbnails-modern/folder_paths?root=`: walks the tree live instead of reusing the listing cache (so folders created after the last scan are included), does not follow symlinks, caps at 20000 entries and reports `truncated` to the UI
- version 1.0.8

## 1.0.7

### Changed

- panel width `88vw → 80vw`: the panel covered too much of the canvas on both sides; height stays `94vh` and it is still bottom-aligned
- default **Grid columns** 6 → 5, so the narrower panel keeps a comfortable thumbnail width (~236px at 1920×1080)
- version 1.0.7

## 1.0.6

### Changed

- the media-root dropdown is now **two buttons side by side** in the sidebar header — 输入 / 输出 (or `input` / `output` in English) — with the active root highlighted; clicking the already-active one does nothing. Only the roots the backend actually reports are rendered, so a single-root setup shows a single button
- switching roots keeps the old semantics: the current folder resets to the root, file and folder selections are cleared, the choice is remembered per node
- version 1.0.6

## 1.0.5

### Changed

- **panel size**: `88vw × 94vh`, bottom-aligned and sitting flush against the viewport edge (was `min(1180px, 94vw) × min(82vh, 900px)`, centred) — the browsing area and the single-image preview both get roughly 60% more space on a 1920×1080 screen
- bottom corners squared off (`16px 16px 0 0`) so the flush-bottom panel does not show a shadow gap
- default **Grid columns** 4 → 6 (setting range widened to 2–10), so one row holds more thumbnails instead of stretching 4 of them across a wider panel
- the single-image preview loses 28px of gutter per side (`84px → 56px`), so the image fills more of the panel
- version 1.0.5

## 1.0.4

### Added

- **append to a running batch**: the toolbar dropdown (`＋ Append checked…`) and a card's right-click menu (*Append to batch queue* / *custom count*) push the checked images — or a single image — to the tail of the running queue. Every appended image carries its own run count (1–99), the progress denominator grows with the queue, and the status line shows `queue N / M runs`
- appending while nothing is running starts a new batch with that run count
- duplicates are allowed: the same image can be queued more than once
- the run-count box stays editable during a batch; it then sets the count for the **next appended** batch only and leaves the running one untouched

### Changed

- the batch queue is now a growing list of `{ item, repeat }` entries instead of a fixed array with one shared repeat count
- version 1.0.4

## 1.0.3

### Removed

- the hardcoded extra **输入** root (`/tmp/code/input`). The native `input` directory is now the only input root: when `/tmp/code/input` is passed as `--input-directory`, the extra root pointed at the same folder and only duplicated the tree, making upload / drop / delete targets ambiguous
- no compatibility shim for the old `"<file> [code_input]"` annotation values (pre-1.0.3 workflows that reference them are not migrated)

### Changed

- `WRITABLE_ROOTS` / `WRITE_ROOTS` → `input` only; `DELETE_ROOTS` / `DOWNLOAD_ROOTS` → `input` + `output`
- `DEFAULT_ROOT_ID` → `input` (the browser used to open on the removed root and silently fall back to another one)
- tooltips, the read-only-root hint, comments and the README no longer mention the `输入` root
- version 1.0.3

## 1.0.2

### Added

- **output root** in the media root dropdown: browse ComfyUI's `output` folder next to `input` and pick a rendered image as the input again (the node value becomes `"<file> [output]"`, which the native Load Image node understands)
- per-card **View** button (left of Delete) opening a **panel-sized preview**: the image fills the browser dialog and `‹` / `›` page through the current batch; arrows sit in the gutters next to the panel edges, `←` / `→` and `Esc` work too
- **Copy path** button in the sidebar footer between *Upload folder* and *Delete folder*: copies the absolute path of the folder selected in the sidebar

### Changed

- write actions (Upload, Upload folder, Delete, Delete folder) are limited to the `input` root; the `output` root is browse/select only
- version 1.0.2

## 1.0.1

### Changed

- **Multi** now only toggles multi-select mode; the selected files are deleted with a separate **Delete** button that is always visible in the top row (greyed out while nothing is selected)
- moved **Upload folder** from the top row to the bottom of the folders sidebar
- added **Delete folder** next to it: deletes the folder selected in the sidebar together with everything inside it (the input root itself cannot be deleted)

### Fixed

- after saving a mask / brush edit in the **Mask Editor** or the **Painter**, the node kept loading the original image and the edited file had to be picked again manually:
  - the widget value annotated by ComfyUI (`"<file> [input]"`) was overwritten by the first file of the folder
  - the backend did not resolve the annotation suffix (`folder_paths.get_annotated_filepath` semantics)
  - thumbnails / node preview URLs no longer include the annotation suffix

## 1.0.0

Initial public GitHub-ready release of **ComfyUI Load Image Media Browser**.

### Included in 1.0.0

- renamed package to **ComfyUI Load Image Media Browser**
- added **Browse Media** integration for **Load Image**
- added **Browse Media** integration for **Load Video**
- both nodes can display images and videos in the browser
- only compatible media types are selectable per node
- added media visibility toggles for **Images** and **Videos**
- remembers the last opened folder
- keeps selection behavior inside the current folder
- added sorting by date and file name
- added direct delete action in the browser
- improved preview handling for portrait and landscape media
- added automatic node resizing for previews
- added aspect-ratio presets for 16:9, 9:16, 1:1, 4:3, and 3:4
