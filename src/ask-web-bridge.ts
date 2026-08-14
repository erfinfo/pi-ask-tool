/**
 * Bridge web (pi-studio) pour l'outil ask.
 *
 * Protocole sur le bus partagé pi.events :
 *   - ask → "pi-studio:ask-question" { askId, questions }
 *   - web → "pi-studio:ask-answer"   { askId, selections: AskSelection[] }
 *
 * Pi Studio accuse réception avec "pi-studio:ask-presented". Dans ce cas,
 * seul le formulaire Web est affiché; sinon le TUI prend le relais rapidement.
 */

import { randomUUID } from "node:crypto";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

export interface AskSelection {
	selectedOptions: string[];
	customInput?: string;
}

export interface AskAnswerPayload {
	askId: string;
	selections: AskSelection[];
	cancelled?: boolean;
}

export interface WebAskRequest {
	presented: boolean;
	answer: Promise<AskAnswerPayload>;
}

const CHANNEL_QUESTION = "pi-studio:ask-question";
const CHANNEL_PRESENTED = "pi-studio:ask-presented";
const CHANNEL_ANSWER = "pi-studio:ask-answer";
const PRESENTATION_TIMEOUT_MS = 750;
const ANSWER_TIMEOUT_MS = 2 * 60_000;

export async function requestWebAnswer(
	pi: ExtensionAPI,
	questions: unknown,
	signal?: AbortSignal,
	presentationTimeoutMs = PRESENTATION_TIMEOUT_MS,
): Promise<WebAskRequest> {
	const askId = randomUUID();
	const events = (pi as ExtensionAPI & { events?: ExtensionAPI["events"] }).events;
	if (!events?.on || !events?.emit) {
		return { presented: false, answer: new Promise<AskAnswerPayload>(() => {}) };
	}

	let resolveAnswer!: (answer: AskAnswerPayload) => void;
	const answer = new Promise<AskAnswerPayload>((resolve) => {
		resolveAnswer = resolve;
	});
	let presented = false;
	let answerTimer: ReturnType<typeof setTimeout> | undefined;
	const cleanup = () => {
		offPresented();
		offAnswer();
		signal?.removeEventListener("abort", onAbort);
		if (answerTimer) clearTimeout(answerTimer);
	};
	const finish = (payload: AskAnswerPayload) => {
		cleanup();
		resolveAnswer(payload);
	};
	const onAbort = () => finish({ askId, selections: [], cancelled: true });
	const offPresented = events.on(CHANNEL_PRESENTED, (data: unknown) => {
		if ((data as { askId?: string } | null)?.askId !== askId || presented) return;
		presented = true;
		answerTimer = setTimeout(onAbort, ANSWER_TIMEOUT_MS);
	});
	const offAnswer = events.on(CHANNEL_ANSWER, (data: unknown) => {
		const payload = data as AskAnswerPayload | undefined;
		if (payload?.askId === askId) finish(payload);
	});
	signal?.addEventListener("abort", onAbort, { once: true });
	events.emit(CHANNEL_QUESTION, { askId, questions });

	await new Promise((resolve) => setTimeout(resolve, presentationTimeoutMs));
	if (!presented) cleanup();
	return { presented, answer };
}
