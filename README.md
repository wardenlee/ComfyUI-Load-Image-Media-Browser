# ComfyUI Load Image Media Browser

**ComfyUI Load Image Media Browser** is an independently published derivative project based on `audioscavenger/ComfyUI-Thumbnails`.

## Screenshots

### Demo Media Browser
![Demo](images/PixPin_2026-09-19_23-46-33.png)

### Node Overview
![Nodes](images/Nodes_1.jpg)

## Features

It adds a media browser to the native **Load Image** and **Load Video** nodes in ComfyUI, making it easier to browse, preview, sort, and select files from the ComfyUI `input` and `output` directories.

## Features

- adds a **Browse Media** button to **Load Image** and **Load Video**
- shows **images and videos in both nodes**
- only compatible media can be selected in each node
  - **Load Image** selects image files
  - **Load Video** selects video files
- **Images** / **Videos** toggle buttons to show or hide media types
- remembers the last opened folder
- keeps next / previous selection inside the current folder
- sorting by:
  - date descending
  - date ascending
  - name A–Z
  - name Z–A
- direct file deletion from the browser (single file, multi-select delete button, and whole-folder delete)
- uploads: **Upload** (files), **Upload folder** (whole tree, subfolders preserved) and **drag & drop** of files *or folders* onto the panel — a dropped folder keeps its own name as the top-level directory under the current root, single files land in the folder you are browsing; **dropping onto a folder row in the sidebar** uploads straight into that folder (the dropped folder keeps its name underneath it)
- **sidebar folders are selectable**: a plain click selects one folder (clicking it again deselects, clicking another one replaces it), and several can be picked only when **Multi** is on or **Ctrl**/`⌘` is held (`Shift` selects a range). The selection feeds **Download** (all of it in one zip; in a read-only root the toolbar button reads `Download (n)`), **Delete** (removes the selected folders with everything inside) and **Cut** + **Paste** (a real server-side directory move; moving a folder into itself or into its own subfolder is refused). Folder selection and card selection are mutually exclusive, and switching the media root clears it
- thumbnails are generated on demand and cached on disk (see *Thumbnail behavior*); the grid renders in batches with lazy images, so a folder with thousands of files opens immediately
- keyboard: `Esc` close, `Enter` pick the highlighted file and close, `Ctrl+A` select every match in the current folder (including files that are not rendered yet), `Delete` / `Backspace` delete the selection, `←` `→` `↑` `↓` move the highlight, `Space` open the large preview, `R` random, `C` cut, `V` paste (move), `/` focus the search box
- **right-click a card** for a context menu (pick into node, preview, copy file name / relative path / absolute path, cut, delete)
- keyboard `←` `→` move the highlight and `R` picks a random file into the node without closing the panel; paging through images is also available in the large preview (the separate `‹` `›` `🎲` toolbar buttons were removed as redundant)
- the panel chrome (buttons, context menu, status line, prompts and the node's **Browse Media** button) is bilingual and follows ComfyUI's language setting — Chinese when ComfyUI runs in Chinese, English otherwise
- **Shift+click** selects the whole range between the anchor card and the clicked one (switches multi-select on automatically)
- **▶ Batch run** button: takes the checked files (or, when nothing is checked, everything currently shown) and runs them through the current workflow **one at a time** — each image is filled into the node, queued, and the *next* one is submitted only after the previous job has actually finished, so a large set never piles up in the queue and cannot blow up VRAM. Progress and a **stop** button appear in the status line under the grid. The `−` / `+` box next to the button sets how many times **each** image runs (1–99, per-image consecutive runs); the workflow's own batch size still applies, so the total is images × runs × the workflow's internal batch; while a batch is running, the **＋ Append checked…** dropdown (or a card's right-click menu → *Append to batch queue*) pushes more images to the tail of the queue, each with its own run count, and the progress denominator grows with it
- the sidebar starts with two **aggregated views** across all folders of the current root: **🕒 Recently uploaded** (sorted by file time) and **⭐ Recently used** (images you most recently picked into the node, remembered per root in the browser). They are virtual folders — preview, multi-select, batch run and search all work; only "Delete folder" is disabled
- **Multi** only toggles multi-select mode; the **Delete** button next to it deletes the selected files (stays visible, greyed out when nothing is selected)
- **Folder** dropdown can browse both the `input` and the `output` root, so a rendered image can be picked as input again (the node value becomes `"<file> [output]"`)
- per-card **View** button (left of Delete) opens a **panel-sized preview**: the image fills the browser dialog and `‹` / `›` page through the current batch; the arrows sit outside the image, next to the panel edges, and `←` / `→` / `Esc` work too
- **Upload folder**, **Copy path** and **Delete folder** sit at the bottom of the folders sidebar; *Copy path* copies the absolute path of the selected folder, and **Delete folder** deletes **all folders selected in the sidebar** when there are any (showing `Delete folder (n)`), otherwise just the one you are browsing
- **downloads**: in a read-only root (the `output` browser) the **Upload** and **Upload folder** buttons turn into **Download** / **Download folder** instead of being greyed out — **both** act on the current selection first (checked files *and* the folders selected in the sidebar go into one zip; a single file comes as-is) and only fall back to "the node's current image" (toolbar) or "the folder you are browsing" (sidebar) when nothing is selected. Zip building happens in the backend, is capped (5000 files / 4 GB per request) and lands in ComfyUI's temp directory with a 1-hour TTL
- uploading is limited to the `input` root; **file deletion now also works under `output`** (next to the existing whole-folder delete), and **Paste** can move files in there as well — so `output` is only read-only for *uploads* (the media root itself is always protected)
- each card shows two info lines only — file name, then folder · size (no date, media type or "Selectable" line); the freed height goes to the preview image
- after saving an edit in the **Mask Editor** or the **Painter**, the node keeps loading the edited image (annotated `"<file> [input]"` widget values are resolved the same way as the native Load Image node)
- mixed aspect ratio thumbnail support
- automatic node resizing for media previews
- aspect-ratio presets for:
  - `16:9`
  - `9:16`
  - `1:1`
  - `4:3`
  - `3:4`

## Supported media

### Images
`png`, `jpg`, `jpeg`, `webp`, `gif`, `bmp`, `tif`, `tiff`, `avif`, `jxl`, `apng`, `ico`

### Videos
`mp4`, `webm`, `mov`, `m4v`, `mkv`, `avi`

## How it works

This extension enhances the native ComfyUI file-loading workflow.

- **Load Image** and **Load Video** get an additional **Browse Media** button
- the browser opens in the current or last used folder
- both media types remain visible for context
- only valid media for the active node can be selected
- selected media is written back into the native node widget, so the workflow still behaves like a normal ComfyUI workflow

## Installation

### Manual Download

1. Open a terminal inside your `custom_nodes` folder in your ComfyUI installation.
2. Clone this repository into `ComfyUI/custom_nodes/`:

```bash
git clone https://github.com/wardenlee/ComfyUI-Load-Image-Media-Browser.git
```

Then:

1. restart ComfyUI
2. hard refresh the browser once

## Updating

Replace the old folder, restart ComfyUI, and hard refresh the web UI.

## Notes

- videos are previewed in the browser UI and can be selected through **Load Video**
- images are previewed in the browser UI and can be selected through **Load Image**
- this extension works inside the ComfyUI `input` directory structure
- file deletion is limited to files inside the allowed input tree
  
## Thumbnail behavior

- card previews come from `GET /thumbnails-modern/thumb?root=&relpath=&w=` — the browser scales the original down to a max edge of `w` (256 / 384 / 512 / 768 / 1024, pick your grid size)
- the scaled copy is cached on disk at `<ComfyUI temp>/_tm_thumbs/<sha1(root|path|size|mtime|w)>.<webp|jpg>`; the cache key includes size + mtime, so a changed source file always produces a new thumbnail
- responses carry `ETag` + `Cache-Control: public, max-age=0, must-revalidate`; the browser revalidates and a matching `If-None-Match` gets a cheap `304`, so an in-place overwrite is picked up immediately
- videos and undecodable files return `404` and the browser falls back to the original file, so nothing is ever hidden
- the cache is capped (oldest files are pruned past ~20000 entries) and lives in ComfyUI's **temp** directory, so it disappears with your normal temp cleanup
- the file list is served from a per-directory mtime memo: a change inside **any** subfolder invalidates only the directories it touches, so `Refresh` stays fast on large trees

## Release

Current version: **1.0.2**

## Suggested GitHub topics

`comfyui`, `custom-node`, `media-browser`, `thumbnail-browser`, `load-image`, `load-video`

## Credits

Original upstream project: `audioscavenger/ComfyUI-Thumbnails`

This repository is an independently published derivative work with additional changes, behavior updates, and packaging.

## License

This repository uses **AGPL-3.0-or-later**.

Keep the included `LICENSE` file when redistributing or publishing modified versions.

## Publisher metadata

Suggested `pyproject.toml` values:

```toml
[tool.comfy]
PublisherId = "puk77"
DisplayName = "ComfyUI Load Image Media Browser"
```
