import {
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";

/**
 * Skimming, as in Final Cut Pro: with it on, the preview shows the frame under the mouse
 * while the pointer hovers the timeline, without a click. The playhead stays where it was
 * (drawn at `anchorSec`) and a thin skimmer line follows the pointer instead; leaving the
 * timeline puts the preview back on the playhead.
 *
 * The skim position goes through the same seek as a scrub, so the preview, the transport's
 * timecode and anything else reading `currentTimeSec` follow it. That is also what makes a
 * shortcut pressed mid-skim act at the skimmed frame, as Final Cut does.
 *
 * Three things end a skim without putting the playhead back: a click that seeks (the user
 * chose this frame), playback starting (Space plays from the skimmed frame), and a seek
 * guard refusing (a paused voiceover take owns the time).
 *
 * The skimmer line is moved by writing its style directly, never through React state: it
 * moves on every pointer move, and a state write there would re-render the whole timeline
 * at mouse rate. The only state is the anchor, set once when a skim starts and once when it
 * ends.
 */
export function useTimelineSkim({
	enabled,
	playing,
	totalSec,
	canvasRef,
	skimmerRef,
	seek,
	canSeek,
	getPlayheadSec,
}: {
	enabled: boolean;
	playing: boolean;
	totalSec: number;
	/** The zoomed timeline frame: the pointer's fraction across it is the fraction of `totalSec`. */
	canvasRef: RefObject<HTMLElement | null>;
	/** The skimmer line, shown with `data-active` and positioned by `left`. */
	skimmerRef: RefObject<HTMLElement | null>;
	seek: (sec: number) => void;
	canSeek?: () => boolean;
	/** Where the playhead is right now, read once as a skim starts. */
	getPlayheadSec: () => number;
}) {
	const [anchorSec, setAnchorSec] = useState<number | null>(null);
	const anchorRef = useRef<number | null>(null);
	const rafRef = useRef(0);
	const pendingRef = useRef<number | null>(null);

	const hideSkimmer = useCallback(() => {
		const line = skimmerRef.current;
		if (line) delete line.dataset.active;
	}, [skimmerRef]);

	const cancelPending = useCallback(() => {
		if (rafRef.current !== 0) {
			cancelAnimationFrame(rafRef.current);
			rafRef.current = 0;
		}
		pendingRef.current = null;
	}, []);

	/** Stop skimming. `restore` puts the playhead (and so the preview) back on the anchor. */
	const end = useCallback(
		(restore: boolean) => {
			cancelPending();
			hideSkimmer();
			const anchor = anchorRef.current;
			if (anchor === null) return;
			anchorRef.current = null;
			setAnchorSec(null);
			if (restore && canSeek?.() !== false) seek(anchor);
		},
		[cancelPending, hideSkimmer, canSeek, seek],
	);

	const onPointerMove = useCallback(
		(e: ReactPointerEvent) => {
			// A pressed button is a drag (scrub, pill, clip) that owns the pointer, and a touch
			// has no hover to skim with.
			if (!enabled || playing || e.buttons !== 0 || e.pointerType === "touch") return;
			if (canSeek?.() === false) {
				end(false);
				return;
			}
			const canvas = canvasRef.current;
			if (!canvas || totalSec <= 0) return;
			const r = canvas.getBoundingClientRect();
			if (r.width <= 0) return;
			const pct = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));

			if (anchorRef.current === null) {
				anchorRef.current = getPlayheadSec();
				setAnchorSec(anchorRef.current);
			}
			const line = skimmerRef.current;
			if (line) {
				line.style.left = `${pct * 100}%`;
				line.dataset.active = "";
			}

			// One seek per frame at most: a mouse reports faster than the preview can decode.
			pendingRef.current = pct * totalSec;
			if (rafRef.current === 0) {
				rafRef.current = requestAnimationFrame(() => {
					rafRef.current = 0;
					const sec = pendingRef.current;
					pendingRef.current = null;
					if (sec !== null && anchorRef.current !== null && canSeek?.() !== false) seek(sec);
				});
			}
		},
		[enabled, playing, canSeek, end, canvasRef, totalSec, getPlayheadSec, skimmerRef, seek],
	);

	const onPointerLeave = useCallback(() => end(true), [end]);
	/** A click seeked: keep the frame it chose rather than going back to the anchor. */
	const commit = useCallback(() => end(false), [end]);

	// Playback starts from the skimmed frame; switching skimming off returns to the playhead.
	useEffect(() => {
		if (playing) end(false);
	}, [playing, end]);
	useEffect(() => {
		if (!enabled) end(true);
	}, [enabled, end]);
	useEffect(() => () => cancelPending(), [cancelPending]);

	return { anchorSec, onPointerMove, onPointerLeave, commit };
}
