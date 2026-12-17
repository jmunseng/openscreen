// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTimelineSkim } from "./useTimelineSkim";

const WIDTH_PX = 1000;
const TOTAL_SEC = 100;

function move(clientX: number, extra: Partial<ReactPointerEvent> = {}) {
	return { clientX, buttons: 0, pointerType: "mouse", ...extra } as ReactPointerEvent;
}

function setup(overrides: Partial<Parameters<typeof useTimelineSkim>[0]> = {}) {
	const canvas = document.createElement("div");
	canvas.getBoundingClientRect = () => ({ left: 0, width: WIDTH_PX }) as DOMRect;
	const skimmer = document.createElement("div");
	const seek = vi.fn();
	let playhead = 20;
	const props = {
		enabled: true,
		playing: false,
		totalSec: TOTAL_SEC,
		canvasRef: { current: canvas },
		skimmerRef: { current: skimmer },
		seek,
		getPlayheadSec: () => playhead,
		...overrides,
	};
	const hook = renderHook((p: typeof props) => useTimelineSkim(p), { initialProps: props });
	return {
		hook,
		props,
		seek,
		skimmer,
		setPlayhead: (sec: number) => {
			playhead = sec;
		},
	};
}

describe("useTimelineSkim", () => {
	let frames: FrameRequestCallback[];
	beforeEach(() => {
		frames = [];
		vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
			frames.push(cb);
			return frames.length;
		});
		vi.stubGlobal("cancelAnimationFrame", () => {
			frames = [];
		});
	});
	afterEach(() => vi.unstubAllGlobals());

	const flush = () => {
		const pending = frames;
		frames = [];
		for (const cb of pending) cb(0);
	};

	it("seeks to the hovered frame once per animation frame, keeping the playhead as anchor", () => {
		const { hook, seek, skimmer } = setup();
		act(() => {
			hook.result.current.onPointerMove(move(300));
			hook.result.current.onPointerMove(move(450));
		});
		expect(hook.result.current.anchorSec).toBe(20);
		expect(skimmer.dataset.active).toBe("");
		expect(skimmer.style.left).toBe("45%");
		expect(seek).not.toHaveBeenCalled();
		act(flush);
		expect(seek).toHaveBeenCalledTimes(1);
		expect(seek).toHaveBeenCalledWith(45);
	});

	it("returns the preview to the playhead when the pointer leaves", () => {
		const { hook, seek, skimmer } = setup();
		act(() => hook.result.current.onPointerMove(move(700)));
		act(flush);
		act(() => hook.result.current.onPointerLeave());
		expect(seek).toHaveBeenLastCalledWith(20);
		expect(hook.result.current.anchorSec).toBeNull();
		expect(skimmer.dataset.active).toBeUndefined();
	});

	it("keeps the clicked frame when a click commits the skim", () => {
		const { hook, seek } = setup();
		act(() => hook.result.current.onPointerMove(move(700)));
		act(flush);
		act(() => hook.result.current.commit());
		act(() => hook.result.current.onPointerLeave());
		expect(seek).toHaveBeenCalledTimes(1);
		expect(seek).toHaveBeenCalledWith(70);
	});

	it("does not skim while disabled, playing, dragging or on touch", () => {
		const { hook, props, seek } = setup({ enabled: false });
		act(() => hook.result.current.onPointerMove(move(500)));
		hook.rerender({ ...props, enabled: true, playing: true });
		act(() => hook.result.current.onPointerMove(move(500)));
		hook.rerender({ ...props, enabled: true });
		act(() => {
			hook.result.current.onPointerMove(move(500, { buttons: 1 }));
			hook.result.current.onPointerMove(move(500, { pointerType: "touch" }));
		});
		act(flush);
		expect(seek).not.toHaveBeenCalled();
		expect(hook.result.current.anchorSec).toBeNull();
	});

	it("lets playback start from the skimmed frame instead of jumping back", () => {
		const { hook, props, seek } = setup();
		act(() => hook.result.current.onPointerMove(move(800)));
		act(flush);
		hook.rerender({ ...props, playing: true });
		act(() => hook.result.current.onPointerLeave());
		expect(seek).toHaveBeenCalledTimes(1);
		expect(hook.result.current.anchorSec).toBeNull();
	});

	it("returns to the playhead when skimming is switched off mid-skim", () => {
		const { hook, props, seek } = setup();
		act(() => hook.result.current.onPointerMove(move(800)));
		act(flush);
		hook.rerender({ ...props, enabled: false });
		expect(seek).toHaveBeenLastCalledWith(20);
	});

	it("anchors each new skim on wherever the playhead is when it starts", () => {
		const { hook, seek, setPlayhead } = setup();
		act(() => hook.result.current.onPointerMove(move(100)));
		act(() => hook.result.current.commit());
		setPlayhead(10);
		act(() => hook.result.current.onPointerMove(move(900)));
		expect(hook.result.current.anchorSec).toBe(10);
		act(() => hook.result.current.onPointerLeave());
		expect(seek).toHaveBeenLastCalledWith(10);
	});

	it("ends the skim without seeking when the seek guard refuses", () => {
		let allowed = true;
		const { hook, seek } = setup({ canSeek: () => allowed });
		act(() => hook.result.current.onPointerMove(move(500)));
		allowed = false;
		act(() => hook.result.current.onPointerMove(move(600)));
		act(flush);
		expect(seek).not.toHaveBeenCalled();
		expect(hook.result.current.anchorSec).toBeNull();
	});
});
