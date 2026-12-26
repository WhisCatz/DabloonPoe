//! Screen reading: one capture of the game window, read with the OCR engine built into
//! Windows (Windows.Media.Ocr: offline, nothing to install). Only on the user's key press;
//! nothing is sent to the game.

use serde::Serialize;
use windows::core::{Interface, HSTRING};
use windows::Globalization::Language;
use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, SoftwareBitmap};
use windows::Media::Ocr::OcrEngine;
use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};
use windows::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, ReleaseDC, SelectObject,
    BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, SRCCOPY,
};
use windows_future::IAsyncOperation;

use crate::win::Rect;

/// One line of text read, its box in screen pixels.
#[derive(Clone, Debug, Serialize)]
pub struct Line {
    pub text: String,
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// An image: BGRA pixels, top row first.
pub struct Image {
    pub width: i32,
    pub height: i32,
    pub pixels: Vec<u8>,
}

/// Copies this part of the screen (what the user sees: the game, under any overlay).
pub fn capture(area: Rect) -> Result<Image, String> {
    let (w, h) = (area.width, area.height);
    if w <= 0 || h <= 0 {
        return Err("Nothing to capture.".into());
    }
    let mut pixels = vec![0u8; (w * h * 4) as usize];
    // SAFETY: plain GDI calls; every handle made here is released before returning, and the
    // pixel buffer is exactly w × h × 4 bytes, as the 32-bit top-down DIB asks.
    unsafe {
        let screen = GetDC(None);
        let memory = CreateCompatibleDC(Some(screen));
        let bitmap = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(memory, bitmap.into());
        let copied = BitBlt(memory, 0, 0, w, h, Some(screen), area.left, area.top, SRCCOPY | CAPTUREBLT);
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w,
                biHeight: -h,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        SelectObject(memory, old);
        let rows = GetDIBits(memory, bitmap, 0, h as u32, Some(pixels.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS);
        let _ = DeleteObject(bitmap.into());
        let _ = DeleteDC(memory);
        ReleaseDC(None, screen);
        copied.map_err(|e| format!("Screen capture failed: {e}"))?;
        if rows != h {
            return Err("Screen capture failed.".into());
        }
    }
    for alpha in pixels.iter_mut().skip(3).step_by(4) {
        *alpha = 255;
    }
    Ok(Image { width: w, height: h, pixels })
}

/// The OCR engine for English, else for the user's languages.
fn engine(_language: &str) -> Result<OcrEngine, String> {
    let tags: &[&str] = &["en-US", "en-GB", "en"];
    for tag in tags {
        if let Ok(lang) = Language::CreateLanguage(&HSTRING::from(*tag))
            && OcrEngine::IsLanguageSupported(&lang).unwrap_or(false)
            && let Ok(engine) = OcrEngine::TryCreateFromLanguage(&lang)
        {
            return Ok(engine);
        }
    }
    OcrEngine::TryCreateFromUserProfileLanguages()
        .map_err(|_| "Windows has no text recognition for your language: add English in Windows' language settings.".to_string())
}

/// Reads the text in the image. `scale`: the image is enlarged this many times first (small
/// game text reads better bigger); the boxes are in the original image's pixels, plus `origin`.
pub fn read(image: &Image, language: &str, scale: u32, origin: (i32, i32)) -> Result<Vec<Line>, String> {
    let max = OcrEngine::MaxImageDimension().unwrap_or(4096) as i32;
    let scale = (scale.max(1) as i32).min((max / image.width.max(image.height)).max(1));
    let big = if scale > 1 { enlarge(image, scale) } else { Image { width: image.width, height: image.height, pixels: image.pixels.clone() } };
    let bitmap = to_bitmap(&big).map_err(|e| format!("Text recognition failed: {e}"))?;
    let result = engine(language)?
        .RecognizeAsync(&bitmap)
        .and_then(|op| op.join())
        .map_err(|e| format!("Text recognition failed: {e}"))?;
    let mut lines = Vec::new();
    for line in result.Lines().map_err(|e| e.to_string())? {
        let text = line.Text().map(|t| t.to_string_lossy()).unwrap_or_default();
        let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for word in line.Words().map_err(|e| e.to_string())? {
            if let Ok(r) = word.BoundingRect() {
                x0 = x0.min(r.X);
                y0 = y0.min(r.Y);
                x1 = x1.max(r.X + r.Width);
                y1 = y1.max(r.Y + r.Height);
            }
        }
        if text.trim().is_empty() || x0 > x1 {
            continue;
        }
        let s = scale as f32;
        lines.push(Line {
            text,
            x: origin.0 + (x0 / s) as i32,
            y: origin.1 + (y0 / s) as i32,
            width: ((x1 - x0) / s) as i32,
            height: ((y1 - y0) / s) as i32,
        });
    }
    Ok(lines)
}

/// Reads the image enlarged, then as it is, plus a high-contrast dark-ink pass when light
/// parchment (Uncharted Waters Island Rumours) is detected, keeping non-overlapping lines.
pub fn read_both(image: &Image, language: &str, scale: u32, origin: (i32, i32)) -> Result<Vec<Line>, String> {
    let mut lines = read(image, language, scale, origin)?;
    if scale > 1 {
        let more = read(image, language, 1, origin).unwrap_or_default();
        let extra: Vec<Line> = more.into_iter().filter(|m| !lines.iter().any(|l| overlap(l, m))).collect();
        lines.extend(extra);
    }
    if should_read_parchment(image, &lines) {
        let ink = binarize_dark_ink(image);
        let parchment = read(&ink, language, scale, origin).unwrap_or_default();
        let extra: Vec<Line> = parchment.into_iter().filter(|m| !lines.iter().any(|l| overlap(l, m))).collect();
        lines.extend(extra);
    }
    lines.sort_by_key(|l| (l.y, l.x));
    Ok(lines)
}

/// True when Pass 1/2 already read an Uncharted Waters / Island Rumours anchor or the frame
/// contains a warm beige parchment patch large enough to hold an Expedition tooltip.
fn should_read_parchment(image: &Image, lines: &[Line]) -> bool {
    has_parchment_anchor(lines) || has_bright_parchment(image)
}

fn has_parchment_anchor(lines: &[Line]) -> bool {
    lines.iter().any(|l| {
        let lower = l.text.to_ascii_lowercase();
        lower.contains("island")
            || lower.contains("rumour")
            || lower.contains("rumor")
            || lower.contains("uncharted")
            || lower.contains("logbook")
    })
}

/// Samples every 4th pixel in x and y looking for a warm beige parchment patch (~120x120 px+).
fn has_bright_parchment(image: &Image) -> bool {
    if image.width < 64 || image.height < 64 {
        return false;
    }
    let (w, h) = (image.width as usize, image.height as usize);
    if image.pixels.len() < w * h * 4 {
        return false;
    }
    let mut hits = 0usize;
    let step = 4usize;
    for y in (0..h).step_by(step) {
        let row = y * w * 4;
        for x in (0..w).step_by(step) {
            let i = row + x * 4;
            let (b, g, r) = (image.pixels[i], image.pixels[i + 1], image.pixels[i + 2]);
            if r >= 145 && g >= 125 && b >= 95 && r >= g && g >= b {
                let spread = r - b;
                if (12..=85).contains(&spread) {
                    hits += 1;
                    if hits >= 900 {
                        return true;
                    }
                }
            }
        }
    }
    false
}

/// Converts dark ink on bright textured parchment into crisp black-on-white so Windows OCR
/// doesn't drop thin cursive lines sitting over parchment grain or horizontal seams.
fn binarize_dark_ink(image: &Image) -> Image {
    let mut pixels = vec![255u8; image.pixels.len()];
    for (src, dst) in image.pixels.chunks_exact(4).zip(pixels.chunks_exact_mut(4)) {
        // BGRA luminance (Rec. 601 approximation); dark cursive ink is < ~115, beige parchment > ~140.
        let lum = (src[2] as u32 * 77 + src[1] as u32 * 150 + src[0] as u32 * 29) >> 8;
        let v = if lum < 115 { 0 } else { 255 };
        dst[0] = v;
        dst[1] = v;
        dst[2] = v;
        dst[3] = 255;
    }
    Image { width: image.width, height: image.height, pixels }
}

/// The two lines share a good part of their height and some of their width.
fn overlap(a: &Line, b: &Line) -> bool {
    let shared_h = (a.y + a.height).min(b.y + b.height) - a.y.max(b.y);
    let shared_w = (a.x + a.width).min(b.x + b.width) - a.x.max(b.x);
    shared_h * 2 > a.height.min(b.height) && shared_w > 0
}

/// Each pixel becomes a `scale` × `scale` square.
fn enlarge(image: &Image, scale: i32) -> Image {
    let (w, h) = (image.width * scale, image.height * scale);
    let mut pixels = vec![0u8; (w * h * 4) as usize];
    for y in 0..h {
        let src_row = ((y / scale) * image.width * 4) as usize;
        let dst_row = (y * w * 4) as usize;
        for x in 0..w {
            let s = src_row + ((x / scale) * 4) as usize;
            let d = dst_row + (x * 4) as usize;
            pixels[d..d + 4].copy_from_slice(&image.pixels[s..s + 4]);
        }
    }
    Image { width: w, height: h, pixels }
}

fn to_bitmap(image: &Image) -> windows::core::Result<SoftwareBitmap> {
    let writer = DataWriter::new()?;
    writer.WriteBytes(&image.pixels)?;
    let buffer = writer.DetachBuffer()?;
    SoftwareBitmap::CreateCopyFromBuffer(&buffer, BitmapPixelFormat::Bgra8, image.width, image.height)
}

/// An image file (PNG, JPEG, WebP…) as BGRA pixels: for tests on saved screenshots.
#[allow(dead_code)]
pub fn load(bytes: &[u8]) -> windows::core::Result<Image> {
    let stream = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&stream)?;
    writer.WriteBytes(bytes)?;
    writer.StoreAsync()?.cast::<IAsyncOperation<u32>>()?.join()?;
    writer.DetachStream()?;
    stream.Seek(0)?;
    let decoder = BitmapDecoder::CreateAsync(&stream)?.join()?;
    let bitmap = decoder.GetSoftwareBitmapConvertedAsync(BitmapPixelFormat::Bgra8, BitmapAlphaMode::Ignore)?.join()?;
    let (width, height) = (bitmap.PixelWidth()?, bitmap.PixelHeight()?);
    let mut pixels = vec![0u8; (width * height * 4) as usize];
    let buffer = windows::Storage::Streams::Buffer::Create(pixels.len() as u32)?;
    bitmap.CopyToBuffer(&buffer)?;
    let reader = windows::Storage::Streams::DataReader::FromBuffer(&buffer)?;
    reader.ReadBytes(&mut pixels)?;
    Ok(Image { width, height, pixels })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gates_parchment_pass_on_anchor_or_beige_pixels() {
        let dark = Image { width: 200, height: 200, pixels: vec![20, 20, 20, 255].repeat(200 * 200) };
        let no_anchor = vec![Line { text: "Runeshape Tome".into(), x: 0, y: 0, width: 100, height: 20 }];
        assert!(!should_read_parchment(&dark, &no_anchor));

        let with_anchor = vec![Line { text: "ISLAND RUMOURS".into(), x: 0, y: 0, width: 100, height: 20 }];
        assert!(should_read_parchment(&dark, &with_anchor));

        // BGRA warm beige parchment patch (R=195, G=178, B=148).
        let parchment = Image { width: 200, height: 200, pixels: vec![148, 178, 195, 255].repeat(200 * 200) };
        assert!(should_read_parchment(&parchment, &no_anchor));
    }

    /// Reads a saved screenshot: `OCR_IMAGE=path cargo test ocr -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn reads_a_screenshot() {
        let path = std::env::var("OCR_IMAGE").expect("OCR_IMAGE");
        let scale: u32 = std::env::var("OCR_SCALE").ok().and_then(|s| s.parse().ok()).unwrap_or(2);
        let image = super::load(&std::fs::read(path).unwrap()).unwrap();
        let start = std::time::Instant::now();
        let lines = super::read_both(&image, "en", scale, (0, 0)).unwrap();
        println!("{}x{}, scale {scale}, {} ms", image.width, image.height, start.elapsed().as_millis());
        for l in lines {
            println!("{:>5},{:<5} {}", l.x, l.y, l.text);
        }
    }
}
