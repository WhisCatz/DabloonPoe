//! Pure-Rust PoE 2 specialty stash tab vision scanner.
//!
//! Adapted from `poe2-stash-tracker` by Payton (turlockmike) and
//! `Exiled-Exchange-2-stashvalue` by greesyB, both under the MIT License
//! (see `public/poe2-stash-tracker-LICENSE.txt`).
//!
//! Algorithm:
//! 1. Convert the left stash panel of the game capture (BGRA) to grayscale and
//!    normalize its height to 1440 px (`screen_scale = height / 1440`).
//! 2. Fast path (`read_fixed`): check each specialty tab's known cell origins
//!    with masked frame-ring correlation (interior masked out so item icons
//!    don't interfere) plus a dark-margin check.
//! 3. Fallback (`detect_cells` + `identify_layout`): when tooltips cover cells
//!    or coordinates shifted slightly, search the panel band for frames and fit
//!    the best layout.
//! 4. Read each visible cell's stack count from the original unscaled BGRA
//!    pixels: connected white-with-dark-outline glyph matching at >= 1440p, or
//!    sliding fixed-font template matching (`digits-1080.json`) below 1440p.

use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;
use std::time::Instant;

use serde::{Deserialize, Serialize};

const FRAMES_JSON: &str = include_str!("stash_assets/frames.json");
const LAYOUTS_JSON: &str = include_str!("stash_assets/layouts.json");
const DIGITS_JSON: &str = include_str!("stash_assets/digits.json");
const DIGITS_1080_JSON: &str = include_str!("stash_assets/digits-1080.json");

const RING: usize = 12;
const CELL_THRESHOLD: f64 = 0.85;
const RECHECK_THRESHOLD: f64 = 0.80;
const RECHECK_SLACK: i32 = 3;
const PANEL_WIDTH: f64 = 900.0;
const REF_HEIGHT: usize = 1440;
const FIXED_SLACK: i32 = 1;
const PROBE_CELLS: usize = 8;
const GRID_TOP: usize = 150;
const GRID_BOTTOM: usize = 1110;
const LAYOUT_TOLERANCE: i32 = 6;
const MIN_LAYOUT_SCORE: f64 = 0.80;
const MIN_PARTIAL_SCORE: f64 = 0.40;
const MIN_PARTIAL_PRECISION: f64 = 0.90;
const MIN_PARTIAL_MARGIN: f64 = 0.20;

const DIGIT_W: usize = 14;
const DIGIT_H: usize = 22;
const MAX_TEXT_SCALE: f64 = 1.3;
const MAX_DIGIT_W: f64 = 12.0;
const MAX_DIGIT_H: f64 = 20.0;
const MIN_OUTLINE: f64 = 0.35;
const DARK: u8 = 110;
const MIN_FILL: f64 = 0.20;

const SMALL_MIN_SCORE: f64 = 0.65;
const SMALL_UNREAD_OUTLINE: f64 = 0.45;
const SMALL_MAX_GLYPHS: usize = 7;
const SMALL_DECISIVE_SCORE: f64 = 0.85;
const SMALL_DECISIVE_MARGIN: f64 = 0.10;

/// One slot detected in a scanned specialty stash tab.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StashSlot {
    /// Layout coordinate key ("rx,ry"), stable within a tab layout.
    pub key: String,
    /// Known English item name from the layout, or None if unnamed/new.
    pub name: Option<String>,
    /// Stack count read from the cell: `Some(0)` when empty, `None` when covered or unreadable.
    pub count: Option<u32>,
    /// True when the cell frame was visible, a stack count appeared present, but digits were unclear.
    pub unreadable: bool,
    /// True when the cell frame itself was obscured (e.g. item tooltip over the slot).
    pub covered: bool,
    /// True for abbreviated counts like "21.6K".
    pub approx: bool,
    /// Screen physical pixel X of the slot's top-left corner.
    pub x: i32,
    /// Screen physical pixel Y of the slot's top-left corner.
    pub y: i32,
    /// Screen physical pixel width/height of the slot frame (for on-tab badge placement).
    pub size: i32,
}

/// Complete output of one stash tab scan.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StashScanResult {
    /// Recognized specialty tab id (e.g. "currency", "essence"), or None if no supported tab matched.
    pub tab: Option<String>,
    pub score: f64,
    pub precision: f64,
    pub cells_detected: usize,
    pub method: &'static str,
    pub scale: f64,
    /// Right edge of the stash panel in physical screen pixels (to position the overlay beside it).
    pub stash_right_px: i32,
    pub slots: Vec<StashSlot>,
    pub elapsed_ms: u64,
}

/// A borrowed BGRA top-down image view (matching `ocr::Image`).
pub struct BgraView<'a> {
    pub width: usize,
    pub height: usize,
    pub pixels: &'a [u8],
}

#[derive(Clone)]
struct GrayImage {
    width: usize,
    height: usize,
    data: Vec<u8>,
}

#[derive(Clone, Copy)]
struct Region {
    x: usize,
    y: usize,
    w: usize,
    h: usize,
}

#[derive(Deserialize)]
struct RawFrame {
    width: usize,
    height: usize,
    margin: usize,
    data: String,
}

#[derive(Deserialize)]
struct RawLayout {
    name: String,
    signature: Vec<[i32; 2]>,
    slots: HashMap<String, String>,
    origin: Option<[i32; 2]>,
    sizes: Option<Vec<usize>>,
}

#[derive(Deserialize)]
struct RawSmallGlyph {
    w: usize,
    data: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawSmallSet {
    height: usize,
    start_x: [i32; 2],
    baseline: [i32; 2],
    glyphs: HashMap<String, RawSmallGlyph>,
}

#[derive(Deserialize)]
struct RawSmallSets {
    scale: f64,
    sets: HashMap<String, RawSmallSet>,
}

struct FrameTemplate {
    size: usize,
    margin: usize,
    width: usize,
    ring_dx: Vec<usize>,
    ring_dy: Vec<usize>,
    ring_t: Vec<f64>,
    ring_corner: Vec<bool>,
    /// Subsampled ring (every 2nd pixel) for fast coarse panel search.
    coarse_dx: Vec<usize>,
    coarse_dy: Vec<usize>,
    coarse_t: Vec<f64>,
    coarse_tt: f64,
    ring_tt: f64,
    ring_tt_no_corner: f64,
}

struct StashLayout {
    name: String,
    signature: Vec<[i32; 2]>,
    slots: HashMap<String, String>,
    origin: Option<[i32; 2]>,
    sizes: Option<Vec<usize>>,
}

struct SmallGlyphTemplate {
    glyph: String,
    w: usize,
    t: Vec<f64>,
}

struct PreparedSmallSet {
    name: String,
    height: usize,
    start_x: [i32; 2],
    baseline: [i32; 2],
    templates: Vec<SmallGlyphTemplate>,
}

struct RawPreparedSmallSet {
    name: String,
    height: usize,
    start_x: [i32; 2],
    baseline: [i32; 2],
    glyphs: Vec<(String, usize, Vec<u8>)>,
}

struct StashReader {
    frames: Vec<FrameTemplate>,
    layouts: Vec<StashLayout>,
    digits: Vec<(String, Vec<u8>)>,
    small_scale: f64,
    small_sets: Vec<RawPreparedSmallSet>,
}

static READER: OnceLock<Result<StashReader, String>> = OnceLock::new();

/// Scans one BGRA game capture (`origin` is the game client area's top-left in screen pixels).
pub fn scan(image: &BgraView<'_>, origin: (i32, i32)) -> Result<StashScanResult, String> {
    let reader = READER
        .get_or_init(StashReader::load)
        .as_ref()
        .map_err(Clone::clone)?;
    Ok(reader.read(image, origin))
}

impl StashReader {
    fn load() -> Result<Self, String> {
        let raw_frames: Vec<RawFrame> =
            serde_json::from_str(FRAMES_JSON).map_err(|e| format!("stash frames invalid: {e}"))?;
        let mut frames = Vec::with_capacity(raw_frames.len());
        for f in raw_frames {
            let tpl = decode_base64(&f.data)?;
            if tpl.len() != f.width * f.height {
                return Err(format!("stash frame {}x{} byte length mismatch", f.width, f.height));
            }
            let cw = ((f.width as f64) * 0.4).round() as usize;
            let ch = ((f.height as f64) * 0.4).round() as usize;
            let mut ring_dx = Vec::new();
            let mut ring_dy = Vec::new();
            let mut ring_t = Vec::new();
            let mut ring_corner = Vec::new();
            let mut coarse_dx = Vec::new();
            let mut coarse_dy = Vec::new();
            let mut coarse_t = Vec::new();
            let mut ring_tt = 0.0;
            let mut ring_tt_no_corner = 0.0;
            let mut coarse_tt = 0.0;

            for y in f.margin..f.height.saturating_sub(f.margin) {
                for x in f.margin..f.width.saturating_sub(f.margin) {
                    let inner = x >= RING
                        && x < f.width.saturating_sub(RING)
                        && y >= RING
                        && y < f.height.saturating_sub(RING);
                    if inner {
                        continue;
                    }
                    let tv = f64::from(tpl[y * f.width + x]);
                    let in_corner = x < cw && y < ch;
                    ring_dx.push(x);
                    ring_dy.push(y);
                    ring_t.push(tv);
                    ring_corner.push(in_corner);
                    ring_tt += tv * tv;
                    if !in_corner {
                        ring_tt_no_corner += tv * tv;
                    }
                    if x.is_multiple_of(2) && y.is_multiple_of(2) {
                        coarse_dx.push(x);
                        coarse_dy.push(y);
                        coarse_t.push(tv);
                        coarse_tt += tv * tv;
                    }
                }
            }
            frames.push(FrameTemplate {
                size: f.height,
                margin: f.margin,
                width: f.width,
                ring_dx,
                ring_dy,
                ring_t,
                ring_corner,
                coarse_dx,
                coarse_dy,
                coarse_t,
                coarse_tt,
                ring_tt,
                ring_tt_no_corner,
            });
        }

        let raw_layouts: Vec<RawLayout> =
            serde_json::from_str(LAYOUTS_JSON).map_err(|e| format!("stash layouts invalid: {e}"))?;
        let layouts: Vec<StashLayout> = raw_layouts
            .into_iter()
            .map(|l| StashLayout {
                name: l.name,
                signature: l.signature,
                slots: l.slots,
                origin: l.origin,
                sizes: l.sizes,
            })
            .collect();

        let raw_digits: HashMap<String, String> =
            serde_json::from_str(DIGITS_JSON).map_err(|e| format!("stash digits invalid: {e}"))?;
        let mut digits = Vec::with_capacity(raw_digits.len());
        for (k, b64) in raw_digits {
            let bytes = decode_base64(&b64)?;
            if bytes.len() != DIGIT_W * DIGIT_H {
                return Err(format!("stash digit '{k}' size mismatch"));
            }
            digits.push((k, bytes));
        }
        digits.sort_by(|a, b| a.0.cmp(&b.0));

        let raw_small: RawSmallSets = serde_json::from_str(DIGITS_1080_JSON)
            .map_err(|e| format!("stash small digits invalid: {e}"))?;
        let mut small_sets = Vec::with_capacity(raw_small.sets.len());
        for (name, set) in raw_small.sets {
            let mut glyphs = Vec::with_capacity(set.glyphs.len());
            for (g, raw) in set.glyphs {
                let bytes = decode_base64(&raw.data)?;
                if bytes.len() != raw.w * set.height {
                    return Err(format!("stash small digit '{name}/{g}' size mismatch"));
                }
                glyphs.push((g, raw.w, bytes));
            }
            glyphs.sort_by(|a, b| a.0.cmp(&b.0));
            small_sets.push(RawPreparedSmallSet {
                name,
                height: set.height,
                start_x: set.start_x,
                baseline: set.baseline,
                glyphs,
            });
        }
        small_sets.sort_by(|a, b| a.name.cmp(&b.name));

        Ok(Self {
            frames,
            layouts,
            digits,
            small_scale: raw_small.scale,
            small_sets,
        })
    }

    fn prepare_small_sets(&self, scale: f64) -> Vec<PreparedSmallSet> {
        let f = scale / self.small_scale;
        let r = |v: i32| ((v as f64) * f).round() as i32;
        self.small_sets
            .iter()
            .map(|set| {
                let height = (((set.height as f64) * f).round() as usize).max(4);
                let templates = set
                    .glyphs
                    .iter()
                    .map(|(glyph, w, raw)| {
                        if (f - 1.0).abs() < 1e-6 {
                            SmallGlyphTemplate {
                                glyph: glyph.clone(),
                                w: *w,
                                t: raw.iter().map(|&b| f64::from(b)).collect(),
                            }
                        } else {
                            let nw = (((*w as f64) * f).round() as usize).max(2);
                            let resized = resize_gray_area(raw, *w, set.height, nw, height);
                            SmallGlyphTemplate {
                                glyph: glyph.clone(),
                                w: nw,
                                t: resized.into_iter().map(f64::from).collect(),
                            }
                        }
                    })
                    .collect();
                PreparedSmallSet {
                    name: set.name.clone(),
                    height,
                    start_x: [r(set.start_x[0]), r(set.start_x[1])],
                    baseline: [r(set.baseline[0]), r(set.baseline[1])],
                    templates,
                }
            })
            .collect()
    }

    fn read(&self, image: &BgraView<'_>, origin: (i32, i32)) -> StashScanResult {
        let started = Instant::now();
        if image.width == 0 || image.height == 0 {
            return StashScanResult {
                tab: None,
                score: 0.0,
                precision: 0.0,
                cells_detected: 0,
                method: "fixed",
                scale: 1.0,
                stash_right_px: origin.0,
                slots: Vec::new(),
                elapsed_ms: 0,
            };
        }
        let scale = image.height as f64 / REF_HEIGHT as f64;
        let gray = to_gray(image, scale);
        let px = |v: i32| ((v as f64) * scale).round() as i32;
        let default_right = origin.0 + ((PANEL_WIDTH * scale).round() as i32).min(image.width as i32);

        let prepared_small = if scale < 1.0 {
            Some(self.prepare_small_sets(scale))
        } else {
            None
        };
        let mut small_text_size: Option<String> = None;

        if let Some(fixed) = self.read_fixed(&gray) {
            let layout = &self.layouts[fixed.layout_idx];
            let [dx, dy] = layout.origin.unwrap_or([0, 0]);
            let mut max_right = 0i32;
            let mut slots = Vec::with_capacity(layout.signature.len());
            for (i, &[rx, ry]) in layout.signature.iter().enumerate() {
                let key = format!("{rx},{ry}");
                let x = rx + dx;
                let y = ry + dy;
                let size_ref = layout.sizes.as_ref().and_then(|s| s.get(i).copied()).unwrap_or(92) as i32;
                let size_px = px(size_ref).max(16);
                let sx = origin.0 + px(x);
                let sy = origin.1 + px(y);
                max_right = max_right.max(sx + size_px);
                let (count, unreadable, approx, covered) = if fixed.seen[i] {
                    let read = self.read_count(
                        image,
                        x,
                        y,
                        scale,
                        prepared_small.as_deref(),
                        &mut small_text_size,
                    );
                    (read.count, read.count.is_none(), read.approx, false)
                } else {
                    (None, false, false, true)
                };
                slots.push(StashSlot {
                    name: layout.slots.get(&key).cloned(),
                    key,
                    count,
                    unreadable,
                    covered,
                    approx,
                    x: sx,
                    y: sy,
                    size: size_px,
                });
            }
            let stash_right_px = if max_right > origin.0 {
                (max_right + px(36)).min(origin.0 + image.width as i32)
            } else {
                default_right
            };
            return StashScanResult {
                tab: Some(layout.name.clone()),
                score: fixed.hits as f64 / layout.signature.len().max(1) as f64,
                precision: 1.0,
                cells_detected: fixed.hits,
                method: "fixed",
                scale,
                stash_right_px,
                slots,
                elapsed_ms: started.elapsed().as_millis() as u64,
            };
        }

        let cells = self.detect_cells(&gray);
        let matched = self.identify_layout(&cells);
        let mut slots = Vec::new();
        let mut max_right = 0i32;
        if let Some(m) = &matched {
            let layout = &self.layouts[m.layout_idx];
            for (i, &[rx, ry]) in layout.signature.iter().enumerate() {
                let key = format!("{rx},{ry}");
                let x = rx + m.dx;
                let y = ry + m.dy;
                let size_ref = layout.sizes.as_ref().and_then(|s| s.get(i).copied()).unwrap_or(92) as i32;
                let size_px = px(size_ref).max(16);
                let sx = origin.0 + px(x);
                let sy = origin.1 + px(y);
                max_right = max_right.max(sx + size_px);
                let mut seen = is_detected(&cells, x, y);
                if !seen {
                    seen = self.best_frame_score_at(&gray, x, y, RECHECK_SLACK) >= RECHECK_THRESHOLD
                        && has_dark_margin(&gray, x, y);
                }
                let (count, unreadable, approx, covered) = if seen {
                    let read = self.read_count(
                        image,
                        x,
                        y,
                        scale,
                        prepared_small.as_deref(),
                        &mut small_text_size,
                    );
                    (read.count, read.count.is_none(), read.approx, false)
                } else {
                    (None, false, false, true)
                };
                slots.push(StashSlot {
                    name: layout.slots.get(&key).cloned(),
                    key,
                    count,
                    unreadable,
                    covered,
                    approx,
                    x: sx,
                    y: sy,
                    size: size_px,
                });
            }
        }
        let stash_right_px = if max_right > origin.0 {
            (max_right + px(36)).min(origin.0 + image.width as i32)
        } else {
            default_right
        };
        StashScanResult {
            tab: matched.as_ref().map(|m| self.layouts[m.layout_idx].name.clone()),
            score: matched.as_ref().map_or(0.0, |m| m.recall),
            precision: matched.as_ref().map_or(0.0, |m| m.precision),
            cells_detected: cells.len(),
            method: "search",
            scale,
            stash_right_px,
            slots,
            elapsed_ms: started.elapsed().as_millis() as u64,
        }
    }

    fn read_fixed(&self, gray: &GrayImage) -> Option<FixedHit> {
        let mut results: Vec<FixedHit> = Vec::new();
        for (layout_idx, layout) in self.layouts.iter().enumerate() {
            let (Some(origin), Some(sizes)) = (layout.origin, layout.sizes.as_ref()) else {
                continue;
            };
            let n = layout.signature.len();
            if n == 0 || sizes.len() < n {
                continue;
            }
            let mut seen: Vec<Option<bool>> = vec![None; n];
            let probe = PROBE_CELLS.min(n);
            let mut probe_hits = 0usize;
            for k in 0..probe {
                let i = (k * n) / probe;
                let [rx, ry] = layout.signature[i];
                let x = rx + origin[0];
                let y = ry + origin[1];
                let vis = self.cell_score(gray, x, y, sizes[i], FIXED_SLACK) >= RECHECK_THRESHOLD
                    && has_dark_margin(gray, x, y);
                seen[i] = Some(vis);
                if vis {
                    probe_hits += 1;
                }
            }
            if probe_hits * 2 < probe {
                continue;
            }
            let mut hits = 0usize;
            let mut resolved = Vec::with_capacity(n);
            for (i, &[rx, ry]) in layout.signature.iter().enumerate() {
                let vis = seen[i].unwrap_or_else(|| {
                    let x = rx + origin[0];
                    let y = ry + origin[1];
                    self.cell_score(gray, x, y, sizes[i], FIXED_SLACK) >= RECHECK_THRESHOLD
                        && has_dark_margin(gray, x, y)
                });
                if vis {
                    hits += 1;
                }
                resolved.push(vis);
            }
            if (hits as f64) / (n as f64) >= MIN_LAYOUT_SCORE {
                results.push(FixedHit {
                    layout_idx,
                    seen: resolved,
                    hits,
                    total: n,
                });
            }
        }
        results.sort_by(|a, b| {
            b.hits.cmp(&a.hits).then_with(|| {
                let ra = a.hits as f64 / a.total as f64;
                let rb = b.hits as f64 / b.total as f64;
                rb.total_cmp(&ra)
            })
        });
        results.into_iter().next()
    }

    fn cell_score(&self, gray: &GrayImage, x: i32, y: i32, size: usize, slack: i32) -> f64 {
        let Some(t) = self.frames.iter().find(|f| f.size == size) else {
            return 0.0;
        };
        score_template_in_box(gray, t, x, y, slack)
    }

    fn best_frame_score_at(&self, gray: &GrayImage, x: i32, y: i32, slack: i32) -> f64 {
        let mut best = 0.0_f64;
        for t in &self.frames {
            best = best.max(score_template_in_box(gray, t, x, y, slack));
        }
        best
    }

    /// Fallback panel-wide cell frame detector (coarse stride-2 pass + exact ±1 refinement).
    fn detect_cells(&self, gray: &GrayImage) -> Vec<[i32; 2]> {
        let panel_w = (PANEL_WIDTH as usize).min(gray.width);
        let top = GRID_TOP.min(gray.height);
        let bottom = GRID_BOTTOM.min(gray.height);
        if bottom <= top || panel_w == 0 {
            return Vec::new();
        }
        let mut cands: Vec<(f64, i32, i32, usize)> = Vec::new();
        for t in &self.frames {
            if panel_w < t.width || bottom < top + t.size {
                continue;
            }
            let max_x = panel_w - t.width;
            let max_y = bottom - t.size;
            let coarse_offsets: Vec<usize> = t
                .coarse_dy
                .iter()
                .zip(&t.coarse_dx)
                .map(|(&dy, &dx)| dy * gray.width + dx)
                .collect();
            let mut y = top;
            while y <= max_y {
                let mut x = 0usize;
                while x <= max_x {
                    let base = y * gray.width + x;
                    let mut num = 0.0;
                    let mut ii = 0.0;
                    for (&off, &tv) in coarse_offsets.iter().zip(&t.coarse_t) {
                        let v = f64::from(gray.data[base + off]);
                        num += v * tv;
                        ii += v * v;
                    }
                    let coarse = if ii > 0.0 {
                        num / (ii * t.coarse_tt).sqrt()
                    } else {
                        0.0
                    };
                    if coarse >= 0.76 {
                        let exact = score_template_full_ring(gray, t, x as i32, y as i32, 1);
                        if exact.0 >= CELL_THRESHOLD {
                            cands.push((exact.0, exact.1, exact.2, t.size));
                        }
                    }
                    x += 2;
                }
                y += 2;
            }
        }
        select_cells(gray, cands)
    }

    fn rank_layouts(&self, cells: &[[i32; 2]]) -> Vec<LayoutMatch> {
        if cells.is_empty() {
            return Vec::new();
        }
        let tol = LAYOUT_TOLERANCE;
        let pad = tol + 1;
        let max_x = cells.iter().map(|c| c[0]).max().unwrap_or(0).max(0);
        let max_y = cells.iter().map(|c| c[1]).max().unwrap_or(0).max(0);
        let w = (max_x + pad * 2 + 1) as usize;
        let h = (max_y + pad * 2 + 1) as usize;
        let mut present = vec![0u8; w * h];
        for &[x, y] in cells {
            let y0 = (y + pad - tol).max(0) as usize;
            let y1 = ((y + pad + tol).min(h as i32 - 1)).max(0) as usize;
            let x0 = (x + pad - tol).max(0) as usize;
            let x1 = ((x + pad + tol).min(w as i32 - 1)).max(0) as usize;
            for yy in y0..=y1 {
                for xx in x0..=x1 {
                    present[yy * w + xx] = 1;
                }
            }
        }
        let mut ranked = Vec::with_capacity(self.layouts.len());
        for (layout_idx, layout) in self.layouts.iter().enumerate() {
            let sig = &layout.signature;
            if sig.is_empty() {
                continue;
            }
            let mut best_hit: i32 = -1;
            let mut best_dx: i32 = 0;
            let mut best_dy: i32 = 0;
            let mut tried = HashSet::new();
            for &[ax, ay] in cells {
                for &[ox, oy] in sig {
                    let dx = ax - ox;
                    let dy = ay - oy;
                    if !tried.insert((dx, dy)) {
                        continue;
                    }
                    let mut hit = 0i32;
                    for &[rx, ry] in sig {
                        let sx = rx + dx + pad;
                        let sy = ry + dy + pad;
                        if sx >= 0 && (sx as usize) < w && sy >= 0 && (sy as usize) < h {
                            hit += i32::from(present[sy as usize * w + sx as usize]);
                        }
                    }
                    if hit > best_hit {
                        best_hit = hit;
                        best_dx = dx;
                        best_dy = dy;
                    }
                }
            }
            let mut rdx = Vec::new();
            let mut rdy = Vec::new();
            for &[rx, ry] in sig {
                if let Some(&[cx, cy]) = cells
                    .iter()
                    .find(|&&[cx, cy]| (rx + best_dx - cx).abs() <= tol && (ry + best_dy - cy).abs() <= tol)
                {
                    rdx.push(cx - rx - best_dx);
                    rdy.push(cy - ry - best_dy);
                }
            }
            best_dx += median_i32(&mut rdx);
            best_dy += median_i32(&mut rdy);
            let explained = cells
                .iter()
                .filter(|&&[cx, cy]| {
                    sig.iter()
                        .any(|&[rx, ry]| (rx + best_dx - cx).abs() <= tol && (ry + best_dy - cy).abs() <= tol)
                })
                .count();
            ranked.push(LayoutMatch {
                layout_idx,
                recall: best_hit.max(0) as f64 / sig.len() as f64,
                precision: explained as f64 / cells.len() as f64,
                dx: best_dx,
                dy: best_dy,
            });
        }
        ranked.sort_by(|a, b| b.recall.total_cmp(&a.recall));
        ranked
    }

    fn identify_layout(&self, cells: &[[i32; 2]]) -> Option<LayoutMatch> {
        let ranked = self.rank_layouts(cells);
        let best = ranked.first()?;
        if best.recall >= MIN_LAYOUT_SCORE {
            return Some(best.clone());
        }
        let second_recall = ranked.get(1).map_or(0.0, |m| m.recall);
        let margin = best.recall - second_recall;
        if best.recall >= MIN_PARTIAL_SCORE
            && best.precision >= MIN_PARTIAL_PRECISION
            && margin >= MIN_PARTIAL_MARGIN
        {
            return Some(best.clone());
        }
        None
    }

    fn read_count(
        &self,
        image: &BgraView<'_>,
        x: i32,
        y: i32,
        scale: f64,
        small_sets: Option<&[PreparedSmallSet]>,
        small_text_size: &mut Option<String>,
    ) -> CountRead {
        let rx = (((x + 8) as f64) * scale).round().max(0.0) as usize;
        let ry = (((y + 8) as f64) * scale).round().max(0.0) as usize;
        let rw = (64.0 * scale).round().max(1.0) as usize;
        let rh = (34.0 * MAX_TEXT_SCALE * scale).round().max(1.0) as usize;
        let region = Region { x: rx, y: ry, w: rw, h: rh };

        if scale < 1.0 && let Some(sets) = small_sets {
            return match read_small_count(image, region, scale, sets, small_text_size) {
                Some(text) => parse_count(&text),
                None => CountRead { count: None, approx: false },
            };
        }
        let glyphs = extract_glyphs(image, region, scale, None);
        if glyphs.is_empty() {
            return CountRead { count: Some(0), approx: false };
        }
        let mut text = String::new();
        for g in glyphs {
            match g {
                Glyph::DecimalPoint => text.push('.'),
                Glyph::Bitmap(bmp) => {
                    let Some((digit, score)) = match_digit(&bmp, &self.digits) else {
                        return CountRead { count: None, approx: false };
                    };
                    if score < 0.5 {
                        return CountRead { count: None, approx: false };
                    }
                    text.push_str(digit);
                }
            }
        }
        parse_count(&text)
    }
}

struct FixedHit {
    layout_idx: usize,
    seen: Vec<bool>,
    hits: usize,
    total: usize,
}

#[derive(Clone)]
struct LayoutMatch {
    layout_idx: usize,
    recall: f64,
    precision: f64,
    dx: i32,
    dy: i32,
}

#[derive(Debug, PartialEq, Eq)]
struct CountRead {
    count: Option<u32>,
    approx: bool,
}

fn score_template_in_box(gray: &GrayImage, t: &FrameTemplate, x: i32, y: i32, slack: i32) -> f64 {
    let mut best = 0.0_f64;
    if x - slack < 0
        || y - slack < 0
        || (x + slack) as usize + t.width > gray.width
        || (y + slack) as usize + t.size > gray.height
    {
        return best;
    }
    let offsets: Vec<usize> = t
        .ring_dy
        .iter()
        .zip(&t.ring_dx)
        .map(|(&dy, &dx)| dy * gray.width + dx)
        .collect();
    for py in (y - slack)..=(y + slack) {
        for px in (x - slack)..=(x + slack) {
            let base = py as usize * gray.width + px as usize;
            let mut num = 0.0;
            let mut ii = 0.0;
            let mut num_c = 0.0;
            let mut ii_c = 0.0;
            for ((&off, &tv), &in_corner) in offsets.iter().zip(&t.ring_t).zip(&t.ring_corner) {
                let v = f64::from(gray.data[base + off]);
                num += v * tv;
                ii += v * v;
                if in_corner {
                    num_c += v * tv;
                    ii_c += v * v;
                }
            }
            if ii > 0.0 {
                best = best.max(num / (ii * t.ring_tt).sqrt());
            }
            let ii_n = ii - ii_c;
            if ii_n > 0.0 && t.ring_tt_no_corner > 0.0 {
                best = best.max((num - num_c) / (ii_n * t.ring_tt_no_corner).sqrt());
            }
        }
    }
    best
}

fn score_template_full_ring(gray: &GrayImage, t: &FrameTemplate, x: i32, y: i32, slack: i32) -> (f64, i32, i32) {
    let mut best = (0.0_f64, x, y);
    let x0 = (x - slack).max(0);
    let y0 = (y - slack).max(0);
    let x1 = (x + slack).min(gray.width.saturating_sub(t.width) as i32);
    let y1 = (y + slack).min(gray.height.saturating_sub(t.size) as i32);
    let offsets: Vec<usize> = t
        .ring_dy
        .iter()
        .zip(&t.ring_dx)
        .map(|(&dy, &dx)| dy * gray.width + dx)
        .collect();
    for py in y0..=y1 {
        for px in x0..=x1 {
            let base = py as usize * gray.width + px as usize;
            let mut num = 0.0;
            let mut ii = 0.0;
            for (&off, &tv) in offsets.iter().zip(&t.ring_t) {
                let v = f64::from(gray.data[base + off]);
                num += v * tv;
                ii += v * v;
            }
            if ii > 0.0 {
                let v = num / (ii * t.ring_tt).sqrt();
                if v > best.0 {
                    best = (v, px, py);
                }
            }
        }
    }
    best
}

fn select_cells(gray: &GrayImage, mut cands: Vec<(f64, i32, i32, usize)>) -> Vec<[i32; 2]> {
    cands.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| b.1.cmp(&a.1)).then_with(|| b.2.cmp(&a.2)));
    let mut keep: Vec<(i32, i32, usize)> = Vec::new();
    for &(_, x, y, s) in &cands {
        let clear = keep.iter().all(|&(kx, ky, ks)| {
            (x - kx).abs().max((y - ky).abs()) > ((s.min(ks) as f64) * 0.6).floor() as i32
        });
        if clear && has_dark_margin(gray, x, y) {
            keep.push((x, y, s));
        }
    }
    keep.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
    keep.into_iter().map(|(x, y, _)| [x, y]).collect()
}

fn is_detected(cells: &[[i32; 2]], x: i32, y: i32) -> bool {
    cells
        .iter()
        .any(|&[cx, cy]| (cx - x).abs() <= LAYOUT_TOLERANCE && (cy - y).abs() <= LAYOUT_TOLERANCE)
}

fn to_gray(image: &BgraView<'_>, scale: f64) -> GrayImage {
    let width = ((PANEL_WIDTH * scale).round() as usize).min(image.width);
    let mut out = vec![0u8; width * image.height];
    for y in 0..image.height {
        let dst_row = y * width;
        let src_row = y * image.width * 4;
        for x in 0..width {
            let j = src_row + x * 4;
            let b = f64::from(image.pixels[j]);
            let g = f64::from(image.pixels[j + 1]);
            let r = f64::from(image.pixels[j + 2]);
            out[dst_row + x] = (0.114 * b + 0.587 * g + 0.299 * r).round().clamp(0.0, 255.0) as u8;
        }
    }
    if (scale - 1.0).abs() < 1e-6 {
        return GrayImage {
            width,
            height: image.height,
            data: out,
        };
    }
    let dst_w = ((width as f64) / scale).round().max(1.0) as usize;
    let data = if scale < 1.0 {
        resize_gray_linear(&out, width, image.height, dst_w, REF_HEIGHT)
    } else {
        resize_gray_area(&out, width, image.height, dst_w, REF_HEIGHT)
    };
    GrayImage {
        width: dst_w,
        height: REF_HEIGHT,
        data,
    }
}

fn resize_gray_linear(src: &[u8], sw: usize, sh: usize, dw: usize, dh: usize) -> Vec<u8> {
    let mut dst = vec![0u8; dw * dh];
    if sw == 0 || sh == 0 || dw == 0 || dh == 0 {
        return dst;
    }
    let sx_scale = sw as f64 / dw as f64;
    let sy_scale = sh as f64 / dh as f64;
    for y in 0..dh {
        let fy = ((y as f64 + 0.5) * sy_scale - 0.5).clamp(0.0, (sh - 1) as f64);
        let y0 = fy.floor() as usize;
        let y1 = (y0 + 1).min(sh - 1);
        let wy = fy - y0 as f64;
        for x in 0..dw {
            let fx = ((x as f64 + 0.5) * sx_scale - 0.5).clamp(0.0, (sw - 1) as f64);
            let x0 = fx.floor() as usize;
            let x1 = (x0 + 1).min(sw - 1);
            let wx = fx - x0 as f64;
            let p00 = f64::from(src[y0 * sw + x0]);
            let p10 = f64::from(src[y0 * sw + x1]);
            let p01 = f64::from(src[y1 * sw + x0]);
            let p11 = f64::from(src[y1 * sw + x1]);
            let top = p00 + (p10 - p00) * wx;
            let bot = p01 + (p11 - p01) * wx;
            dst[y * dw + x] = (top + (bot - top) * wy).round().clamp(0.0, 255.0) as u8;
        }
    }
    dst
}

fn resize_gray_area(src: &[u8], sw: usize, sh: usize, dw: usize, dh: usize) -> Vec<u8> {
    if dw >= sw && dh >= sh {
        return resize_gray_linear(src, sw, sh, dw, dh);
    }
    let mut dst = vec![0u8; dw * dh];
    if sw == 0 || sh == 0 || dw == 0 || dh == 0 {
        return dst;
    }
    let sx_scale = sw as f64 / dw as f64;
    let sy_scale = sh as f64 / dh as f64;
    for y in 0..dh {
        let y_start = y as f64 * sy_scale;
        let y_end = ((y + 1) as f64 * sy_scale).min(sh as f64);
        let iy0 = y_start.floor() as usize;
        let iy1 = (y_end.ceil() as usize).min(sh);
        for x in 0..dw {
            let x_start = x as f64 * sx_scale;
            let x_end = ((x + 1) as f64 * sx_scale).min(sw as f64);
            let ix0 = x_start.floor() as usize;
            let ix1 = (x_end.ceil() as usize).min(sw);
            let mut sum = 0.0;
            let mut wsum = 0.0;
            for sy in iy0..iy1 {
                let wy = (y_end.min((sy + 1) as f64) - y_start.max(sy as f64)).max(0.0);
                if wy <= 0.0 {
                    continue;
                }
                let row = sy * sw;
                for sx in ix0..ix1 {
                    let wx = (x_end.min((sx + 1) as f64) - x_start.max(sx as f64)).max(0.0);
                    let weight = wx * wy;
                    sum += f64::from(src[row + sx]) * weight;
                    wsum += weight;
                }
            }
            dst[y * dw + x] = if wsum > 0.0 {
                (sum / wsum).round().clamp(0.0, 255.0) as u8
            } else {
                0
            };
        }
    }
    dst
}

fn has_dark_margin(gray: &GrayImage, x: i32, y: i32) -> bool {
    let x0 = x + RING as i32;
    let y0 = y + RING as i32;
    if x0 < 0 || y0 < 0 {
        return false;
    }
    let x0 = x0 as usize;
    let y0 = y0 as usize;
    let x1 = ((x + 73).max(0) as usize).min(gray.width);
    let y1 = ((y + 73).max(0) as usize).min(gray.height);
    if x1 <= x0 || y1 <= y0 {
        return false;
    }
    let w = x1 - x0;
    let h = y1 - y0;
    if w < 20 || h < 20 {
        return false;
    }
    let mut hist = [0u32; 256];
    let mut n = 0usize;
    for cy in 0..h {
        let row = (y0 + cy) * gray.width + x0;
        if cy < 5 || cy >= h - 5 {
            for cx in 0..w {
                hist[gray.data[row + cx] as usize] += 1;
            }
            n += w;
        }
        for cx in 0..5 {
            hist[gray.data[row + cx] as usize] += 1;
        }
        for cx in (w - 5)..w {
            hist[gray.data[row + cx] as usize] += 1;
        }
        n += 10;
    }
    let idx = ((n - 1) as f64) * 0.25;
    let lo = value_at_rank(&hist, idx.floor() as usize) as f64;
    let hi = value_at_rank(&hist, idx.ceil() as usize) as f64;
    lo + (hi - lo) * (idx - idx.floor()) <= 20.0
}

fn value_at_rank(hist: &[u32; 256], rank: usize) -> u8 {
    let mut seen = 0usize;
    for (v, &count) in hist.iter().enumerate() {
        seen += count as usize;
        if seen > rank {
            return v as u8;
        }
    }
    255
}

fn median_i32(values: &mut [i32]) -> i32 {
    if values.is_empty() {
        return 0;
    }
    values.sort_unstable();
    values[values.len() / 2]
}

// ---- Digit glyph extraction (>= 1440p) & small-digit template matching (< 1440p) ----

enum Glyph {
    DecimalPoint,
    Bitmap(Vec<u8>),
}

#[derive(Clone, Copy)]
struct CBox {
    id: i32,
    x: usize,
    y: usize,
    w: usize,
    h: usize,
    area: usize,
    outline: f64,
}

fn extract_glyphs(
    image: &BgraView<'_>,
    region: Region,
    scale: f64,
    mut debug_boxes: Option<&mut Vec<CBox>>,
) -> Vec<Glyph> {
    if region.x >= image.width || region.y >= image.height {
        return Vec::new();
    }
    let w = region.w.min(image.width - region.x);
    let h = region.h.min(image.height - region.y);
    if w == 0 || h == 0 {
        return Vec::new();
    }
    let mut white = vec![0u8; w * h];
    for y in 0..h {
        let src_row = (region.y + y) * image.width;
        let dst_row = y * w;
        for x in 0..w {
            let j = (src_row + region.x + x) * 4;
            let b = image.pixels[j];
            let g = image.pixels[j + 1];
            let r = image.pixels[j + 2];
            if r > 190 && g > 190 && b > 190 {
                white[dst_row + x] = 255;
            }
        }
    }
    let big = scale * MAX_TEXT_SCALE;
    let mut label = vec![0i32; w * h];
    let all = connected_boxes(&white, w, h, &mut label);
    let mut boxes: Vec<CBox> = all
        .iter()
        .copied()
        .filter(|b| {
            (b.h as f64) >= 12.0 * scale
                && (b.h as f64) <= 32.0 * big
                && (b.area as f64) >= 20.0 * scale * scale
        })
        .collect();
    let dots: Vec<CBox> = all
        .iter()
        .copied()
        .filter(|b| {
            (b.w as f64) <= 5.0 * big
                && (b.h as f64) <= 5.0 * big
                && (b.area as f64) >= 3.0 * scale * scale
        })
        .collect();
    for b in &mut boxes {
        b.outline = outline_ratio(image, region.x, region.y, w, h, &label, *b);
    }
    boxes.sort_by(|a, b| a.x.cmp(&b.x).then_with(|| a.y.cmp(&b.y)));
    if let Some(out) = debug_boxes.as_deref_mut() {
        out.extend_from_slice(&boxes);
    }

    let near: Vec<CBox> = boxes
        .iter()
        .copied()
        .filter(|b| (b.x as f64) <= 22.0 * big && b.outline >= MIN_OUTLINE && digit_shaped(*b, big))
        .collect();
    let Some(top) = near.iter().min_by_key(|b| b.y).copied() else {
        return Vec::new();
    };
    let Some(start) = near
        .iter()
        .copied()
        .find(|b| (b.y as f64) <= (top.y as f64) + 3.0 * big)
    else {
        return Vec::new();
    };

    let hidden = boxes.iter().any(|b| {
        b.x < start.x
            && (b.y as f64) <= (start.y as f64) + 3.0 * big
            && b.y + b.h > start.y
            && b.outline >= MIN_OUTLINE
            && !digit_shaped(*b, big)
    });
    if hidden {
        return vec![Glyph::Bitmap(vec![0u8; DIGIT_W * DIGIT_H])];
    }

    let mut run = vec![start];
    let mut point: Option<usize> = None;
    for &b in &boxes {
        if b.id == start.id || b.x < start.x {
            continue;
        }
        if b.y >= start.y + start.h || b.y + b.h <= start.y {
            continue;
        }
        if !digit_shaped(b, big) {
            continue;
        }
        let last = *run.last().unwrap();
        let end = last.x + last.w;
        let fits = b.outline >= MIN_OUTLINE
            && ((b.y as f64) - (run[0].y as f64)).abs() <= 3.0 * big
            && ((b.h as f64) - (run[0].h as f64)).abs() <= 3.0 * big;
        if !fits {
            break;
        }
        let adjacent = (b.x as f64) <= (end as f64) + 6.0 * big;
        let clear = if adjacent { 1.0 } else { -1.0 };
        let baseline = (run[0].y + run[0].h) as f64;
        let dot = if point.is_none() {
            dots.iter().copied().find(|d| {
                let dx = d.x as f64;
                let dx_end = (d.x + d.w) as f64;
                let dy_end = (d.y + d.h) as f64;
                dx >= (end as f64) + clear
                    && dx <= (end as f64) + 6.0 * big
                    && dx_end <= (b.x as f64) - clear
                    && (b.x as f64) <= dx_end + 6.0 * big
                    && (dy_end - baseline).abs() <= 2.0 * big
                    && outline_ratio(image, region.x, region.y, w, h, &label, *d) >= MIN_OUTLINE
            })
        } else {
            None
        };
        if dot.is_some() {
            point = Some(run.len());
        } else if !adjacent {
            break;
        }
        run.push(b);
    }

    let mut glyphs: Vec<Glyph> = run
        .into_iter()
        .map(|b| {
            let mut crop = vec![0u8; b.w * b.h];
            for y in 0..b.h {
                let src_off = (b.y + y) * w + b.x;
                crop[y * b.w..(y + 1) * b.w].copy_from_slice(&white[src_off..src_off + b.w]);
            }
            Glyph::Bitmap(resize_gray_area(&crop, b.w, b.h, DIGIT_W, DIGIT_H))
        })
        .collect();
    if let Some(idx) = point {
        glyphs.insert(idx, Glyph::DecimalPoint);
    }
    glyphs
}

fn digit_shaped(b: CBox, big: f64) -> bool {
    (b.w as f64) <= MAX_DIGIT_W * big
        && (b.h as f64) <= MAX_DIGIT_H * big
        && (b.area as f64) >= MIN_FILL * (b.w * b.h) as f64
}

fn outline_ratio(
    image: &BgraView<'_>,
    rx: usize,
    ry: usize,
    w: usize,
    h: usize,
    label: &[i32],
    b: CBox,
) -> f64 {
    let mut dark = 0u32;
    let mut total = 0u32;
    let y0 = b.y.saturating_sub(1);
    let y1 = (b.y + b.h).min(h - 1);
    let x0 = b.x.saturating_sub(1);
    let x1 = (b.x + b.w).min(w - 1);
    for y in y0..=y1 {
        for x in x0..=x1 {
            if label[y * w + x] != 0 {
                continue;
            }
            let mut touches = false;
            let ny0 = y.saturating_sub(1);
            let ny1 = (y + 1).min(h - 1);
            let nx0 = x.saturating_sub(1);
            let nx1 = (x + 1).min(w - 1);
            'touch: for ny in ny0..=ny1 {
                for nx in nx0..=nx1 {
                    if label[ny * w + nx] == b.id {
                        touches = true;
                        break 'touch;
                    }
                }
            }
            if !touches {
                continue;
            }
            let j = ((ry + y) * image.width + rx + x) * 4;
            total += 1;
            let max_c = image.pixels[j].max(image.pixels[j + 1]).max(image.pixels[j + 2]);
            if max_c < DARK {
                dark += 1;
            }
        }
    }
    if total > 0 {
        f64::from(dark) / f64::from(total)
    } else {
        0.0
    }
}

fn connected_boxes(mask: &[u8], w: usize, h: usize, label: &mut [i32]) -> Vec<CBox> {
    let mut boxes = Vec::new();
    let mut stack = Vec::new();
    for start in 0..mask.len() {
        if mask[start] == 0 || label[start] != 0 {
            continue;
        }
        let id = boxes.len() as i32 + 1;
        let mut x0 = w;
        let mut y0 = h;
        let mut x1 = 0usize;
        let mut y1 = 0usize;
        let mut area = 0usize;
        label[start] = id;
        stack.push(start);
        while let Some(p) = stack.pop() {
            let px = p % w;
            let py = p / w;
            area += 1;
            x0 = x0.min(px);
            x1 = x1.max(px);
            y0 = y0.min(py);
            y1 = y1.max(py);
            let ny0 = py.saturating_sub(1);
            let ny1 = (py + 1).min(h - 1);
            let nx0 = px.saturating_sub(1);
            let nx1 = (px + 1).min(w - 1);
            for ny in ny0..=ny1 {
                for nx in nx0..=nx1 {
                    let q = ny * w + nx;
                    if mask[q] != 0 && label[q] == 0 {
                        label[q] = id;
                        stack.push(q);
                    }
                }
            }
        }
        boxes.push(CBox {
            id,
            x: x0,
            y: y0,
            w: x1 - x0 + 1,
            h: y1 - y0 + 1,
            area,
            outline: 0.0,
        });
    }
    boxes
}

fn correlation_u8(a: &[u8], b: &[u8]) -> f64 {
    let n = a.len().min(b.len());
    if n == 0 {
        return 0.0;
    }
    let nf = n as f64;
    let mut ma = 0.0;
    let mut mb = 0.0;
    for (&av, &bv) in a[..n].iter().zip(&b[..n]) {
        ma += f64::from(av);
        mb += f64::from(bv);
    }
    ma /= nf;
    mb /= nf;
    let mut sab = 0.0;
    let mut saa = 0.0;
    let mut sbb = 0.0;
    for (&av, &bv) in a[..n].iter().zip(&b[..n]) {
        let da = f64::from(av) - ma;
        let db = f64::from(bv) - mb;
        sab += da * db;
        saa += da * da;
        sbb += db * db;
    }
    let den = (saa * sbb).sqrt();
    if den > 0.0 { sab / den } else { 0.0 }
}

fn correlation_f64(a: &[f64], b: &[f64], n: usize) -> f64 {
    if n == 0 {
        return 0.0;
    }
    let nf = n as f64;
    let mut ma = 0.0;
    let mut mb = 0.0;
    for (&av, &bv) in a[..n].iter().zip(&b[..n]) {
        ma += av;
        mb += bv;
    }
    ma /= nf;
    mb /= nf;
    let mut ab = 0.0;
    let mut aa = 0.0;
    let mut bb = 0.0;
    for (&av, &bv) in a[..n].iter().zip(&b[..n]) {
        let x = av - ma;
        let y = bv - mb;
        ab += x * y;
        aa += x * x;
        bb += y * y;
    }
    if aa > 0.0 && bb > 0.0 {
        ab / (aa * bb).sqrt()
    } else {
        0.0
    }
}

fn match_digit<'a>(glyph: &[u8], templates: &'a [(String, Vec<u8>)]) -> Option<(&'a str, f64)> {
    let mut best: Option<(&'a str, f64)> = None;
    for (digit, tpl) in templates {
        let score = correlation_u8(glyph, tpl);
        if best.is_none_or(|(_, s)| score > s) {
            best = Some((digit.as_str(), score));
        }
    }
    best
}

struct SmallCandidate<'a> {
    glyph: &'a str,
    x: i32,
    b: i32,
    w: usize,
    score: f64,
}

#[derive(Clone, Copy)]
struct SearchBounds {
    x0: i32,
    x1: i32,
    b0: i32,
    b1: i32,
}

fn best_small_match<'a>(
    image: &BgraView<'_>,
    region: Region,
    set: &'a PreparedSmallSet,
    bounds: SearchBounds,
    patch: &mut [f64],
) -> SmallCandidate<'a> {
    let h = set.height;
    let mut best = SmallCandidate {
        glyph: "",
        x: 0,
        b: 0,
        w: 0,
        score: -1.0,
    };
    let rx = region.x as i32;
    let ry = region.y as i32;
    let img_w = image.width as i32;
    let img_h = image.height as i32;

    for b in bounds.b0..=bounds.b1 {
        let top = b - h as i32 + 1;
        if ry + top < 0 || ry + b >= img_h {
            continue;
        }
        for x in bounds.x0..=bounds.x1 {
            for t in &set.templates {
                if rx + x < 0 || rx + x + t.w as i32 > img_w {
                    continue;
                }
                let n = t.w * h;
                if n > patch.len() {
                    continue;
                }
                for y in 0..h {
                    let img_row = (ry + top + y as i32) as usize * image.width;
                    let p_row = y * t.w;
                    for k in 0..t.w {
                        let j = (img_row + (rx + x + k as i32) as usize) * 4;
                        let lo = image.pixels[j]
                            .min(image.pixels[j + 1])
                            .min(image.pixels[j + 2]);
                        patch[p_row + k] = f64::from(lo);
                    }
                }
                let score = correlation_f64(patch, &t.t, n);
                if score > best.score {
                    best = SmallCandidate {
                        glyph: t.glyph.as_str(),
                        x,
                        b,
                        w: t.w,
                        score,
                    };
                }
            }
        }
    }
    best
}

fn read_small_count(
    image: &BgraView<'_>,
    region: Region,
    scale: f64,
    all_sets: &[PreparedSmallSet],
    known_text_size: &mut Option<String>,
) -> Option<String> {
    if all_sets.is_empty() {
        return Some(String::new());
    }
    let known_idx = known_text_size
        .as_deref()
        .and_then(|name| all_sets.iter().position(|s| s.name == name));
    let candidate_indices: Vec<usize> = match known_idx {
        Some(idx) => vec![idx],
        None => (0..all_sets.len()).collect(),
    };
    let mut patch = vec![0.0_f64; 64 * 64];

    let mut firsts: Vec<(usize, SmallCandidate<'_>)> = candidate_indices
        .iter()
        .map(|&idx| {
            let p = &all_sets[idx];
            let c = best_small_match(
                image,
                region,
                p,
                SearchBounds {
                    x0: p.start_x[0] - 1,
                    x1: p.start_x[1] + 1,
                    b0: p.baseline[0] - 1,
                    b1: p.baseline[1] + 1,
                },
                &mut patch,
            );
            (idx, c)
        })
        .collect();
    firsts.sort_by(|a, b| b.1.score.total_cmp(&a.1.score));

    let set_idx = firsts[0].0;
    let set = &all_sets[set_idx];
    let mut cur = SmallCandidate {
        glyph: firsts[0].1.glyph,
        x: firsts[0].1.x,
        b: firsts[0].1.b,
        w: firsts[0].1.w,
        score: firsts[0].1.score,
    };
    let second_score = firsts.get(1).map_or(0.0, |x| x.1.score);
    if known_idx.is_none()
        && cur.score >= SMALL_DECISIVE_SCORE
        && cur.score - second_score >= SMALL_DECISIVE_MARGIN
    {
        *known_text_size = Some(set.name.clone());
    }

    let gap_slack = ((set.height as f64) / 4.0).round().max(3.0) as i32;
    let mut text = String::new();
    let mut spans: Vec<(i32, usize, i32)> = Vec::new();
    let start_x = candidate_indices
        .iter()
        .map(|&i| all_sets[i].start_x[0])
        .min()
        .unwrap_or(0)
        - 1;
    let mut next_x = start_x;
    let mut baseline = set.baseline[1];

    while cur.score >= SMALL_MIN_SCORE && text.len() < SMALL_MAX_GLYPHS {
        text.push_str(cur.glyph);
        spans.push((cur.x, cur.w, cur.b));
        next_x = cur.x + cur.w as i32 - 2;
        baseline = cur.b;
        cur = best_small_match(
            image,
            region,
            set,
            SearchBounds {
                x0: next_x,
                x1: next_x + gap_slack,
                b0: baseline - 1,
                b1: baseline + 1,
            },
            &mut patch,
        );
    }

    let size_indices: &[usize] = if text.is_empty() {
        &candidate_indices
    } else {
        std::slice::from_ref(&set_idx)
    };
    let digit_h = size_indices
        .iter()
        .map(|&i| all_sets[i].height.saturating_sub(2))
        .max()
        .unwrap_or(8) as f64;
    let min_h = (size_indices
        .iter()
        .map(|&i| all_sets[i].height.saturating_sub(2))
        .min()
        .unwrap_or(8) as f64)
        * 0.5;
    let mut boxes = Vec::new();
    let _ = extract_glyphs(image, region, scale, Some(&mut boxes));
    let span_start_x = spans.first().map_or(start_x, |s| s.0);
    let max_x_bound = if text.is_empty() {
        (next_x as f64) + digit_h
    } else {
        (next_x + gap_slack + 3) as f64
    };
    let unread = boxes.iter().any(|b| {
        let bx = b.x as f64;
        let by = b.y as f64;
        let bw = b.w as f64;
        let bh = b.h as f64;
        let in_x = (b.x as i32) >= span_start_x - 1 && bx <= max_x_bound;
        let in_y = text.is_empty()
            || ((by + bh / 2.0) - ((baseline as f64) - (set.height as f64) / 2.0)).abs()
                <= (set.height as f64) / 2.0;
        let sized = bh >= min_h && bh <= digit_h * 1.4 && bw <= digit_h && b.outline >= SMALL_UNREAD_OUTLINE;
        if !(in_x && in_y && sized) {
            return false;
        }
        !spans.iter().any(|&(sx, sw, sb)| {
            (b.x as i32) >= sx - 1
                && (b.x + b.w) as i32 <= sx + sw as i32 + 1
                && (b.y as i32) >= sb - set.height as i32
                && (b.y + b.h) as i32 - 1 <= sb + 1
                && b.h <= set.height.saturating_sub(2)
        })
    });
    if unread { None } else { Some(text) }
}

fn parse_count(text: &str) -> CountRead {
    if text.is_empty() {
        return CountRead { count: Some(0), approx: false };
    }
    if text.starts_with('0') {
        return CountRead { count: None, approx: false };
    }
    if let Some(prefix) = text.strip_suffix('K') {
        let valid = match prefix.split_once('.') {
            Some((whole, frac)) => {
                !whole.is_empty()
                    && whole.bytes().all(|b| b.is_ascii_digit())
                    && frac.len() == 1
                    && frac.bytes().all(|b| b.is_ascii_digit())
            }
            None => !prefix.is_empty() && prefix.bytes().all(|b| b.is_ascii_digit()),
        };
        if valid && let Ok(v) = prefix.parse::<f64>() {
            return CountRead {
                count: Some((v * 1000.0).round() as u32),
                approx: true,
            };
        }
        return CountRead { count: None, approx: false };
    }
    if text.bytes().all(|b| b.is_ascii_digit()) && let Ok(v) = text.parse::<u32>() {
        return CountRead { count: Some(v), approx: false };
    }
    CountRead { count: None, approx: false }
}

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity((input.len() * 3) / 4);
    let mut buf = 0u32;
    let mut bits = 0u8;
    for byte in input.bytes() {
        let val = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' | b'\n' | b'\r' | b' ' | b'\t' => continue,
            _ => return Err(format!("invalid base64 byte {byte}")),
        };
        buf = (buf << 6) | u32::from(val);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xFF) as u8);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_all_bundled_assets() {
        let reader = StashReader::load().expect("bundled MIT stash assets must load");
        assert_eq!(reader.frames.len(), 3);
        assert_eq!(reader.layouts.len(), 13);
        assert_eq!(reader.digits.len(), 11);
        assert_eq!(reader.small_sets.len(), 3);
        let names: HashSet<&str> = reader.layouts.iter().map(|l| l.name.as_str()).collect();
        for expected in [
            "currency", "fragments", "abyss", "ritual", "essence", "breach", "expedition",
            "delirium", "socketables_runes", "socketables_kalguuran", "socketables_augments",
            "socketables_soulcores", "socketables_idols",
        ] {
            assert!(names.contains(expected), "missing layout {expected}");
        }
    }

    #[test]
    fn parses_exact_and_k_abbreviated_counts() {
        assert_eq!(parse_count(""), CountRead { count: Some(0), approx: false });
        assert_eq!(parse_count("249"), CountRead { count: Some(249), approx: false });
        assert_eq!(parse_count("0"), CountRead { count: None, approx: false });
        assert_eq!(parse_count("05"), CountRead { count: None, approx: false });
        assert_eq!(parse_count("21.6K"), CountRead { count: Some(21600), approx: true });
        assert_eq!(parse_count("19K"), CountRead { count: Some(19000), approx: true });
        assert_eq!(parse_count("1.23K"), CountRead { count: None, approx: false });
        assert_eq!(parse_count("1.2"), CountRead { count: None, approx: false });
    }

    #[test]
    fn decodes_base64_and_correlates_identically() {
        assert_eq!(decode_base64("SGVsbG8=").unwrap(), b"Hello");
        let a = vec![10u8, 20, 40, 80, 160];
        assert!((correlation_u8(&a, &a) - 1.0).abs() < 1e-9);
    }

    #[test]
    fn empty_black_screen_detects_no_tab() {
        let pixels = vec![0u8; 320 * 180 * 4];
        let view = BgraView { width: 320, height: 180, pixels: &pixels };
        let res = scan(&view, (0, 0)).unwrap();
        assert!(res.tab.is_none());
        assert!(res.slots.is_empty());
    }

    #[test]
    fn synthetic_currency_layout_matches_fixed_and_reads_digits() {
        let reader = StashReader::load().unwrap();
        let currency = reader.layouts.iter().find(|l| l.name == "currency").unwrap();
        let origin = currency.origin.unwrap();
        let sizes = currency.sizes.as_ref().unwrap();
        let raw_frames: Vec<RawFrame> = serde_json::from_str(FRAMES_JSON).unwrap();
        let frame_bytes: HashMap<usize, (usize, usize, Vec<u8>)> = raw_frames
            .into_iter()
            .map(|f| (f.height, (f.width, f.height, decode_base64(&f.data).unwrap())))
            .collect();

        // Build a synthetic 2560x1440 panel (900x1440 is enough width for the left stash panel).
        let w = 960usize;
        let h = 1440usize;
        let mut pixels = vec![255u8; w * h * 4];
        for px in pixels.chunks_exact_mut(4) {
            px[0] = 8;
            px[1] = 8;
            px[2] = 8;
            px[3] = 255;
        }
        for (&[rx, ry], &sz) in currency.signature.iter().zip(sizes.iter()) {
            let (fw, fh, bytes) = &frame_bytes[&sz];
            let ox = (rx + origin[0]) as usize;
            let oy = (ry + origin[1]) as usize;
            for fy in 0..*fh {
                for fx in 0..*fw {
                    let v = bytes[fy * fw + fx];
                    let j = ((oy + fy) * w + ox + fx) * 4;
                    pixels[j] = v;
                    pixels[j + 1] = v;
                    pixels[j + 2] = v;
                }
            }
            // Darken interior margin just like a real cell.
            for fy in RING..fh.saturating_sub(RING) {
                for fx in RING..fw.saturating_sub(RING) {
                    let j = ((oy + fy) * w + ox + fx) * 4;
                    pixels[j] = 4;
                    pixels[j + 1] = 4;
                    pixels[j + 2] = 4;
                }
            }
        }
        // Paint digit "5" from digits.json into the first slot's top-left count region.
        let five = &reader.digits.iter().find(|(d, _)| d == "5").unwrap().1;
        let [rx0, ry0] = currency.signature[0];
        let cx = (rx0 + origin[0] + 10) as usize;
        let cy = (ry0 + origin[1] + 10) as usize;
        let glyph_w = 11usize;
        let glyph_h = 18usize;
        let resized_five = resize_gray_area(five, DIGIT_W, DIGIT_H, glyph_w, glyph_h);
        for gy in 0..glyph_h {
            for gx in 0..glyph_w {
                if resized_five[gy * glyph_w + gx] > 128 {
                    let j = ((cy + gy) * w + cx + gx) * 4;
                    pixels[j] = 245;
                    pixels[j + 1] = 245;
                    pixels[j + 2] = 245;
                }
            }
        }

        let view = BgraView { width: w, height: h, pixels: &pixels };
        let res = scan(&view, (100, 50)).unwrap();
        assert_eq!(res.tab.as_deref(), Some("currency"));
        assert_eq!(res.method, "fixed");
        assert!(res.score >= 0.99);
        assert_eq!(res.slots[0].count, Some(5));
        assert_eq!(res.slots[0].x, 100 + rx0 + origin[0]);
        assert_eq!(res.slots[0].y, 50 + ry0 + origin[1]);
    }
}
