/**
 * Bridge web (pi-studio) pour l'outil ask.
 *
 * Protocole sur le bus partagé pi.events :
 *   - ask → "pi-studio:ask-question" { askId, questions }
 *   - web → "pi-studio:ask-answer"   { askId, selections: AskSelection[] }
 *
 * Le dialog TUI et la réponse web sont en compétition (race) : le premier qui
 * répond gagne. Si le web gagne, le dialog TUI reste affiché — l'utilisateur
 * peut simplement l'ignorer (Échap).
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
}

const CHANNEL_QUESTION = "pi-studio:ask-question";
const CHANNEL_ANSWER = "pi-studio:ask-answer";

export function publishQuestion(pi: ExtensionAPI, questions: unknown): { askId: string; webAnswer: Promise<AskAnswerPayload> } {
	const askId = randomUUID();
	const webAnswer = new Promise<AskAnswerPayload>((resolve) => {
		const off = pi.events.on(CHANNEL_ANSWER, (data: unknown) => {
			const d = data as AskAnswerPayload | undefined;
			if (d?.askId === askId) {
				off();
				resolve(d);
			}
		});
	});
	pi.events.emit(CHANNEL_QUESTION, { askId, questions });
	return { askId, webAnswer };
}

/** Race entre le dialog TUI et la réponse web ; mappe la réponse web vers la forme TUI. */
export async function raceTuiWithWeb<T>(
	tuiPromise: Promise<T>,
	webAnswer: Promise<AskAnswerPayload>,
	fromWeb: (answer: AskAnswerPayload) => T,
): Promise<T> {
	return Promise.race([tuiPromise, webAnswer.then(fromWeb)]);
}
