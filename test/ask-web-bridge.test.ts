import { describe, expect, it } from "bun:test";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { requestWebAnswer } from "../src/ask-web-bridge";

function createBus() {
	const handlers = new Map<string, Set<(data: unknown) => void>>();
	return {
		emit(channel: string, data: unknown) {
			for (const handler of handlers.get(channel) ?? []) handler(data);
		},
		on(channel: string, handler: (data: unknown) => void) {
			const set = handlers.get(channel) ?? new Set();
			set.add(handler);
			handlers.set(channel, set);
			return () => set.delete(handler);
		},
	};
}

describe("ask web bridge", () => {
	it("falls back when no browser acknowledges presentation", async () => {
		const events = createBus();
		const result = await requestWebAnswer({ events } as unknown as ExtensionAPI, [], undefined, 1);
		expect(result.presented).toBe(false);
	});

	it("waits for the HTML answer after presentation acknowledgement", async () => {
		const events = createBus();
		events.on("pi-studio:ask-question", (data) => {
			const { askId } = data as { askId: string };
			events.emit("pi-studio:ask-presented", { askId });
			queueMicrotask(() => events.emit("pi-studio:ask-answer", {
				askId,
				selections: [{ selectedOptions: ["Web"] }],
			}));
		});
		const result = await requestWebAnswer({ events } as unknown as ExtensionAPI, [], undefined, 1);
		expect(result.presented).toBe(true);
		expect((await result.answer).selections[0]?.selectedOptions).toEqual(["Web"]);
	});

	it("propagates HTML cancellation", async () => {
		const events = createBus();
		events.on("pi-studio:ask-question", (data) => {
			const { askId } = data as { askId: string };
			events.emit("pi-studio:ask-presented", { askId });
			queueMicrotask(() => events.emit("pi-studio:ask-answer", { askId, selections: [], cancelled: true }));
		});
		const result = await requestWebAnswer({ events } as unknown as ExtensionAPI, [], undefined, 1);
		expect((await result.answer).cancelled).toBe(true);
	});
});
