//! When the overlay closes by itself: the decision alone, on what `overlay::watch_cursor` reads
//! every few milliseconds (cursor, mouse button, window in front, the overlay's place). No window
//! nor game needed, so each way of closing is tested here.

use std::time::Duration;

/// Another window in front for this long: the player left the game. Windows also puts nothing, or a
/// passing window, in front while the focus goes from one window to another.
pub const LEFT_AFTER: Duration = Duration::from_millis(150);
/// Nothing in front at all: a change of focus that is slow to finish, or a locked screen.
pub const NOTHING_AFTER: Duration = Duration::from_millis(1000);
/// A click where the overlay was this long ago was meant for it: it has just been refitted.
pub const REFIT_GRACE: Duration = Duration::from_millis(1000);
/// The cursor hasn't really moved, in logical pixels.
const STILL: f64 = 8.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Area {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Area {
    pub fn contains(&self, (x, y): (i32, i32)) -> bool {
        x >= self.left && x < self.right && y >= self.top && y < self.bottom
    }
}

/// The window in front.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Front {
    Game,
    /// The overlay, or a window that goes with it (a drop-down list, a note, a pinned overlay).
    Ours,
    /// None: Windows is moving the focus.
    Nothing,
    Other,
}

/// What is read at each pass.
#[derive(Clone, Copy, Debug)]
pub struct Sample {
    /// Since the watch began.
    pub now: Duration,
    pub front: Front,
    pub cursor: (i32, i32),
    /// The overlay's place now.
    pub area: Area,
    /// The cursor is over another window that goes with the overlay (its drop-down list may go past its edges).
    pub over_ours: bool,
    /// A mouse button is down.
    pub down: bool,
    /// The keep-open key, or the shortcut that opened the overlay, is held.
    pub held: bool,
    /// The overlay stays wherever the mouse goes.
    pub stays: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Reason {
    LeftGame,
    ClickOutside,
    MovedAway,
}

impl Reason {
    pub fn text(self) -> &'static str {
        match self {
            Reason::LeftGame => "another window came in front of the game",
            Reason::ClickOutside => "click outside",
            Reason::MovedAway => "cursor moved away",
        }
    }
}

fn distance(a: (i32, i32), b: (i32, i32)) -> f64 {
    f64::from(a.0 - b.0).hypot(f64::from(a.1 - b.1))
}

pub struct Watch {
    scale: f64,
    /// "Moved away" is measured from here.
    origin: (i32, i32),
    /// How far "moved away" is, in screen pixels.
    threshold: f64,
    was_down: bool,
    /// The button was pressed on the overlay (moving or resizing it, a slider…): it stays until
    /// released, even when the cursor goes past its edges.
    drag_from_inside: bool,
    /// Where the button was pressed.
    pressed_at: (i32, i32),
    area: Area,
    /// Where the overlay was before the app refitted it, and until when a click there counts as inside.
    before: Vec<(Area, Duration)>,
    /// The overlay was refitted from under the cursor, left there: one click there isn't for the game.
    left_out: Option<(i32, i32)>,
    away_since: Option<Duration>,
    resized: Option<Duration>,
}

impl Watch {
    /// `cursor`: where "moved away" is measured from. `area`: the overlay's place; the one it had, when
    /// it was already on screen. A button already down isn't a click.
    pub fn new(cursor: (i32, i32), area: Area, already_shown: bool, down: bool, threshold: f64, scale: f64) -> Self {
        Self {
            scale,
            origin: cursor,
            threshold,
            was_down: down,
            drag_from_inside: down && already_shown && area.contains(cursor),
            pressed_at: cursor,
            area,
            before: Vec::new(),
            left_out: None,
            away_since: None,
            resized: None,
        }
    }

    /// Pinned: nothing closes it. Once unpinned, everything is measured from then.
    pub fn pinned(&mut self, s: Sample) {
        *self = Self::new(s.cursor, s.area, false, s.down, self.threshold, self.scale);
    }

    /// How long ago the overlay last changed place or size.
    pub fn since_resize(&self, now: Duration) -> Option<Duration> {
        self.resized.map(|at| now.saturating_sub(at))
    }

    pub fn step(&mut self, s: Sample) -> Option<Reason> {
        let clicked = s.down && !self.was_down;
        self.was_down = s.down;
        self.before.retain(|(_, until)| *until > s.now);
        if self.left_out.is_some_and(|at| distance(at, s.cursor) > STILL * self.scale) {
            self.left_out = None;
        }
        if s.area != self.area {
            // Refitted under the cursor: "moved away" counts from here, not from the hotkey.
            // Moved or resized by hand, the place it leaves isn't one the user still aims at.
            let by_hand = self.drag_from_inside && distance(self.pressed_at, s.cursor) > STILL * self.scale;
            if !by_hand {
                self.before.push((self.area, s.now + REFIT_GRACE));
                if self.area.contains(s.cursor) && !s.area.contains(s.cursor) {
                    self.left_out = Some(s.cursor);
                }
            }
            self.area = s.area;
            self.origin = s.cursor;
            self.resized = Some(s.now);
        }

        match s.front {
            Front::Game | Front::Ours => self.away_since = None,
            Front::Nothing | Front::Other => {
                let since = *self.away_since.get_or_insert(s.now);
                let limit = if s.front == Front::Other { LEFT_AFTER } else { NOTHING_AFTER };
                if s.now.saturating_sub(since) >= limit {
                    return Some(Reason::LeftGame);
                }
            }
        }

        let inside = s.area.contains(s.cursor) || s.over_ours;
        if clicked {
            let meant_for_it = self.before.iter().any(|(area, _)| area.contains(s.cursor)) || self.left_out.take().is_some();
            if !inside && !meant_for_it {
                return Some(Reason::ClickOutside);
            }
            self.drag_from_inside = true;
            self.pressed_at = s.cursor;
        }
        if !s.down {
            self.drag_from_inside = false;
        }
        if self.drag_from_inside || s.stays || s.front == Front::Ours {
            // Moved away from the item meanwhile: measured from where this ends.
            self.origin = s.cursor;
            return None;
        }
        if inside || s.held {
            return None;
        }
        (distance(s.cursor, self.origin) > self.threshold).then_some(Reason::MovedAway)
    }
}

/// Where the overlay goes when its content changed: where it is, moved only as much as needed to
/// stay in the game window, so that what the user is clicking stays under the cursor.
pub fn keep_place(at: (i32, i32), size: (i32, i32), game: Area) -> (i32, i32) {
    (at.0.clamp(game.left, (game.right - size.0).max(game.left)), at.1.clamp(game.top, (game.bottom - size.1).max(game.top)))
}

#[cfg(test)]
mod tests {
    use super::*;

    const TALL: Area = Area { left: 100, top: 0, right: 1100, bottom: 1000 };
    const SHORT: Area = Area { left: 100, top: 0, right: 1100, bottom: 400 };
    const TICK: u64 = 16;

    /// The user's hands on a watched overlay.
    struct Scene {
        watch: Watch,
        s: Sample,
    }
    impl Scene {
        fn new(stays: bool) -> Self {
            let s = Sample {
                now: Duration::ZERO, front: Front::Game, cursor: (600, 300), area: TALL, over_ours: false, down: false, held: false, stays,
            };
            Self { watch: Watch::new(s.cursor, TALL, false, false, 40.0, 1.0), s }
        }
        fn tick(&mut self) -> Option<Reason> {
            self.s.now += Duration::from_millis(TICK);
            self.watch.step(self.s)
        }
        /// The first reason to close in the time given.
        fn wait(&mut self, ms: u64) -> Option<Reason> {
            (0..ms.div_ceil(TICK)).find_map(|_| self.tick())
        }
        fn click(&mut self, x: i32, y: i32) -> Option<Reason> {
            self.s.cursor = (x, y);
            self.s.down = true;
            let pressed = self.wait(48);
            self.s.down = false;
            pressed.or(self.wait(48))
        }
    }

    #[test]
    fn a_click_in_the_game_closes_it_at_once() {
        for stays in [true, false] {
            let mut scene = Scene::new(stays);
            scene.s.cursor = (1500, 300);
            scene.s.held = true;
            assert_eq!(scene.wait(200), None);
            scene.s.down = true;
            assert_eq!(scene.tick(), Some(Reason::ClickOutside));
        }
    }

    #[test]
    fn a_click_where_the_overlay_just_was_is_not_a_click_in_the_game() {
        let mut scene = Scene::new(true);
        assert_eq!(scene.click(600, 800), None); // Picks an item low in the list…
        scene.s.area = SHORT; // …the list goes away, and the window shrinks.
        assert_eq!(scene.wait(300), None);
        assert_eq!(scene.click(640, 780), None);
        assert_eq!(scene.wait(1000), None);
        // Later, or elsewhere, it is one.
        assert_eq!(scene.click(640, 780), Some(Reason::ClickOutside));
    }

    #[test]
    fn a_click_elsewhere_closes_it_even_just_after_a_resize() {
        let mut scene = Scene::new(true);
        scene.s.area = SHORT;
        assert_eq!(scene.wait(50), None);
        assert_eq!(scene.click(1500, 300), Some(Reason::ClickOutside));
    }

    #[test]
    fn the_window_shrinks_in_the_same_pass_as_the_click() {
        let mut scene = Scene::new(true);
        scene.s.cursor = (600, 800);
        assert_eq!(scene.wait(50), None);
        scene.s.area = SHORT;
        scene.s.down = true;
        assert_eq!(scene.tick(), None);
    }

    #[test]
    fn two_resizes_in_a_row_keep_both_places() {
        let mut scene = Scene::new(true);
        scene.s.area = Area { bottom: 700, ..TALL };
        scene.tick();
        scene.s.area = SHORT;
        scene.tick();
        assert_eq!(scene.click(600, 900), None);
        assert_eq!(scene.click(600, 600), None);
    }

    #[test]
    fn a_cursor_left_out_by_a_resize_has_one_click_however_late() {
        let mut scene = Scene::new(true);
        scene.s.cursor = (600, 800);
        scene.tick();
        scene.s.area = SHORT; // A search answered while the user was reading.
        assert_eq!(scene.wait(5000), None);
        assert_eq!(scene.click(602, 801), None);
        assert_eq!(scene.click(602, 801), Some(Reason::ClickOutside));
    }

    #[test]
    fn a_drop_down_list_past_the_edge_belongs_to_the_overlay() {
        let mut scene = Scene::new(true);
        scene.s.area = SHORT;
        assert_eq!(scene.wait(2000), None);
        scene.s.over_ours = true;
        assert_eq!(scene.click(300, 700), None);
        scene.s.over_ours = false;
        assert_eq!(scene.click(300, 700), Some(Reason::ClickOutside));
    }

    #[test]
    fn a_change_of_focus_that_passes_does_not_close_it() {
        for passing in [Front::Nothing, Front::Other] {
            let mut scene = Scene::new(true);
            for _ in 0..20 {
                scene.s.front = Front::Ours;
                assert_eq!(scene.wait(200), None);
                scene.s.front = passing;
                assert_eq!(scene.wait(100), None);
                scene.s.front = Front::Game;
                assert_eq!(scene.wait(200), None);
            }
        }
    }

    #[test]
    fn alt_tab_closes_it() {
        for from in [Front::Game, Front::Ours] {
            for stays in [true, false] {
                let mut scene = Scene::new(stays);
                scene.s.front = from;
                assert_eq!(scene.wait(100), None);
                scene.s.front = Front::Other;
                assert_eq!(scene.wait(200), Some(Reason::LeftGame));
            }
        }
        let mut locked = Scene::new(true);
        locked.s.front = Front::Nothing;
        assert_eq!(locked.wait(1100), Some(Reason::LeftGame));
    }

    #[test]
    fn moving_away_closes_only_the_ones_that_do_not_stay() {
        let mut check = Scene::new(false);
        check.s.cursor = (600, 990);
        assert_eq!(check.wait(100), None);
        check.s.cursor = (1500, 300);
        assert_eq!(check.wait(100), Some(Reason::MovedAway));
        // Advanced Trading or Crafting, opened from it.
        let mut advanced = Scene::new(true);
        advanced.s.cursor = (1500, 300);
        assert_eq!(advanced.wait(5000), None);
        // Back to the item: from where the cursor is then, not at once.
        advanced.s.stays = false;
        advanced.s.cursor = (1520, 300);
        assert_eq!(advanced.wait(200), None);
        advanced.s.cursor = (1600, 300);
        assert_eq!(advanced.tick(), Some(Reason::MovedAway));
    }

    #[test]
    fn keep_open_key_and_typing_keep_it() {
        let mut scene = Scene::new(false);
        scene.s.cursor = (1500, 300);
        scene.s.held = true;
        assert_eq!(scene.wait(500), None);
        scene.s.held = false;
        scene.s.front = Front::Ours;
        assert_eq!(scene.wait(500), None);
        // The keyboard goes back to the game, the cursor outside: not "moved away" by itself.
        scene.s.front = Front::Game;
        assert_eq!(scene.wait(500), None);
    }

    #[test]
    fn a_drag_begun_inside_ends_anywhere() {
        for stays in [true, false] {
            let mut scene = Scene::new(stays);
            scene.s.down = true;
            assert_eq!(scene.wait(50), None);
            for x in (600..3000).step_by(200) {
                scene.s.cursor = (x, 300);
                assert_eq!(scene.wait(32), None);
            }
            scene.s.down = false;
            assert_eq!(scene.wait(500), None);
            assert_eq!(scene.click(2900, 300), Some(Reason::ClickOutside));
        }
    }

    #[test]
    fn moved_by_hand_its_old_place_is_the_games_again() {
        let mut scene = Scene::new(true);
        scene.s.down = true;
        scene.tick();
        scene.s.area = Area { left: 2000, right: 3000, ..TALL };
        scene.s.cursor = (2500, 300);
        scene.tick();
        scene.s.down = false;
        scene.tick();
        assert_eq!(scene.click(600, 300), Some(Reason::ClickOutside));
    }

    #[test]
    fn opened_again_over_itself_it_remembers_its_place() {
        // The hammer: the window takes another width while the button is still down or just released.
        let mut watch = Watch::new((600, 800), TALL, true, true, 40.0, 1.0);
        let s = Sample {
            now: Duration::from_millis(16), front: Front::Game, cursor: (600, 800), area: SHORT, over_ours: false, down: true, held: false, stays: true,
        };
        assert_eq!(watch.step(s), None);
        assert_eq!(watch.step(Sample { now: Duration::from_millis(32), down: false, ..s }), None);
        assert_eq!(watch.step(Sample { now: Duration::from_millis(200), down: true, ..s }), None);
    }

    #[test]
    fn resized_by_the_app_while_the_button_is_down() {
        // Pressing the button leaves the number typed: a filter appears or goes away at once.
        let mut scene = Scene::new(true);
        scene.s.cursor = (600, 800);
        scene.s.down = true;
        scene.tick();
        scene.s.area = SHORT;
        assert_eq!(scene.wait(100), None);
        scene.s.down = false;
        assert_eq!(scene.wait(50), None);
        assert_eq!(scene.click(610, 790), None);
    }

    #[test]
    fn unpinned_starts_from_now() {
        let mut scene = Scene::new(false);
        scene.s.cursor = (1500, 300);
        scene.s.down = true;
        scene.watch.pinned(scene.s);
        assert_eq!(scene.wait(100), None);
        scene.s.down = false;
        scene.s.cursor = (1600, 300);
        assert_eq!(scene.wait(100), Some(Reason::MovedAway));
    }

    #[test]
    fn a_refit_keeps_the_top_of_the_window_where_it_is() {
        let game = Area { left: 0, top: 0, right: 1920, bottom: 1080 };
        assert_eq!(keep_place((560, 500), (500, 400), game), (560, 500));
        // Taller: up, as far as needed; shorter again: it stays there, under the cursor.
        assert_eq!(keep_place((560, 500), (500, 1000), game), (560, 80));
        assert_eq!(keep_place((560, 80), (500, 400), game), (560, 80));
        // A second screen, on the left.
        let left = Area { left: -1920, top: -200, right: 0, bottom: 880 };
        assert_eq!(keep_place((-300, -200), (500, 400), left), (-500, -200));
    }
}
