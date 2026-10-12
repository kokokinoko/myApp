---
name: officecli
description: Reference for the officecli CLI tool — creating, analyzing, and modifying Office documents (.docx/.xlsx/.pptx) without requiring Office installation. Load when the user asks to read, edit, or generate Word/Excel/PowerPoint files via officecli.
---

# officecli Documentation Summary

**officecli** is an AI-friendly command-line tool for creating, analyzing, and modifying Office documents (.docx, .xlsx, .pptx) without requiring Office installation.

## Key Features

The tool operates across three abstraction levels:
- **L1 (Read)**: Create, view, inspect, and query documents
- **L2 (DOM Edit)**: Modify properties, add/remove elements, format text
- **L3 (Raw XML)**: Direct XML manipulation when L2 is insufficient

## Installation

officecli is a third-party binary, not bundled with this project. It is not installed in this environment. Before installing, confirm with the user — the installer downloads a prebuilt binary from an external source and writes to the PATH:

```bash
# macOS / Linux
curl -fsSL https://d.officecli.ai/install.sh | bash

# Windows (PowerShell)
irm https://d.officecli.ai/install.ps1 | iex
```

If `officecli` is not found on PATH, do not silently fall back to manual Office-file manipulation — tell the user it isn't installed and ask before running the installer.

## Core Commands

**Reading**: `create`, `view`, `get`, `query`, `validate`

**Editing**: `set`, `add`, `remove`, `move`, `swap`, `batch`

**Advanced**: `raw`, `raw-set`, `watch`, `mark`, `dump`, `refresh`

## Performance

The tool auto-starts a resident mode (60-second idle timeout) to avoid file-lock conflicts. Explicit `open`/`close` is recommended for longer sessions. Files auto-flush within seconds; use `save` or `close` before external programs read them.

## Help System

When unsure about property names, value formats, or command syntax, ALWAYS run help instead of guessing.

```bash
officecli help                          # All commands
officecli help docx paragraph           # Full schema for element
officecli help docx set paragraph       # Properties for specific verb
```

## Specialized Skills

Load domain-specific rules before working on specialized documents:
- **Word**: `academic-paper` for journals/theses
- **PowerPoint**: `pitch-deck` for fundraising, `morph-ppt` for animations
- **Excel**: `financial-model` for projections, `data-dashboard` for analytics

## Common Paths

- Word: `/body/p[N]` (paragraphs), `/body/tbl[N]` (tables)
- PowerPoint: `/slide[N]/shape[M]` (shapes on slides)
- Excel: `/Sheet1/A1` (cells), `/Sheet1` (sheets)

All paths use **1-based indexing** except `--index` flag, which uses 0-based.
