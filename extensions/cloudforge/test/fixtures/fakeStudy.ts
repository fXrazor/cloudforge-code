/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// A stand-in for the `study` requests of the CloudForge service, with the same shapes and the same rule: a key goes out
// only once its question is shown. The real one is tested in service/tests/study.rs of the service repository.

import type { StudyAnswer, StudyKey, StudyMode, StudyQuestion, StudySession } from '../../src/learning/study.ts';

interface Saved { question: StudyQuestion; key?: StudyKey }
type Item = { bank: string; id: string; answer: StudyAnswer | null; sure: number | null; flagged: boolean; hints: number; ruledOut: string[]; shown: boolean };
type Request = { op: string } & Record<string, unknown>;

export function fakeStudy() {
	const banks = new Map<string, { id: string; name: string; certification: string | null; questions: Map<string, Saved> }>();
	const imports = new Map<string, { document: string; list: Saved[]; passages?: string[] }>();
	const sessions = new Map<string, { id: string; mode: StudyMode; title: string; certification: string | null; finishedAt: string | null; items: Item[] }>();
	const mine = new Map<string, { note: string; bookmarked: boolean; lab: string | null }>();
	let next = 0;
	const at = '2026-12-23T12:00:00Z';
	const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
	const view = (id: string): StudySession => {
		const session = sessions.get(id)!;
		const items = session.items.map(item => {
			const saved = banks.get(item.bank)?.questions.get(item.id);
			const open = item.shown || !!session.finishedAt;
			return {
				bankId: item.bank, question: saved?.question ?? null, answer: item.answer, sure: item.sure, flagged: item.flagged, hints: item.hints, ruledOut: item.ruledOut, shown: open,
				mark: open && saved?.key ? same(saved.key.answer, item.answer) ? 1 : 0 : null, key: open ? saved?.key ?? null : null, hasKey: !!saved?.key,
				mine: { note: '', bookmarked: false, lab: null, ...mine.get(item.id), seen: 0, right: 0 }
			};
		});
		const marked = items.filter(item => item.mark !== null);
		const right = marked.filter(item => item.mark === 1).length;
		return {
			id, mode: session.mode, title: session.title, certification: session.certification, startedAt: at, minutes: null, secondsLeft: null, finishedAt: session.finishedAt, items,
			result: session.finishedAt ? { right, marked: marked.length, answered: items.filter(item => item.answer).length, helped: 0, certainButWrong: marked.filter(item => item.mark === 0 && item.sure === 3).length, questions: items.length, percent: marked.length ? right / marked.length * 100 : null, domains: [] } : null
		};
	};
	return (request: Request): unknown => {
		const { op } = request;
		const session = sessions.get(String(request.sessionId));
		const item = session?.items[Number(request.index)];
		const bank = banks.get(String(request.bankId));
		switch (op) {
			case 'certifications': return [{ id: 'az-104', provider: 'azure', code: 'AZ-104', name: 'Microsoft Azure Administrator', url: '', objectives: at, domains: [{ name: 'Networking', min: 20, max: 25, topics: ['subnet', 'nat gateway'] }] }];
			case 'banks': return { banks: [...banks.values()].map(({ id, name, certification, questions }) => ({ id, name, certification, documents: [...new Set([...questions.values()].map(({ question }) => question.source.document))], questions: questions.size, seen: 0, known: 0, due: 0, flagged: 0, bookmarked: 0, labs: 0, domains: {}, noKey: 0, verified: 0, disputed: 0 })) };
			case 'sessions': return { sessions: [...sessions.keys()].map(id => { const { items, ...rest } = view(id); return { ...rest, questions: items.length, answered: items.filter(i => i.answer).length }; }) };
			case 'progress': return { certifications: [] };
			case 'importText': {
				const id = `i-${++next}`;
				if (!String(request.text).startsWith('{')) {
					imports.set(id, { document: String(request.name), list: [], passages: String(request.text).split('\n\n') });
					return { importId: id };
				}
				const raw = JSON.parse(String(request.text)) as { questions: ({ question: string; options: string[]; answer?: string; explanation?: string } & Partial<StudyQuestion>)[] };
				imports.set(id, {
					document: String(request.name), list: raw.questions.map(({ question, options, answer, explanation, ...rest }, i) => ({
						question: { id: `d-${i + 1}`, kind: 'singleChoice', scenario: '', tables: [], prompt: question, options: options.map((text, n) => ({ id: String.fromCharCode(65 + n), text })), statements: [], figures: [], source: { document: String(request.name), importedAt: at }, confidence: 100, problems: [], ...rest } as StudyQuestion,
						...(answer ? { key: { answer: { type: 'options', ids: answer.split(', ') }, imported: { type: 'options', ids: answer.split(', ') }, checked: null, explanation: explanation ?? '', status: request.byModel ? 'inferred' : 'imported', note: '', evidence: [] } as StudyKey } : {})
					}))
				});
				return { importId: id };
			}
			case 'readImport': {
				const read = imports.get(String(request.importId))!;
				return { state: 'ready', document: read.document, total: read.list.length, questions: read.list.map(saved => saved.question), withKey: read.list.filter(saved => saved.key).map(saved => saved.question.id), passages: read.passages?.length ?? 0, alreadySaved: {}, certification: { id: 'az-104', confidence: 95 } };
			}
			case 'importPassages': {
				const read = imports.get(String(request.importId))!;
				return { document: read.document, passages: (request.places as number[]).map(place => ({ page: place + 1, text: read.passages![place] })) };
			}
			case 'questions': return { bankId: bank!.id, name: bank!.name, certification: bank!.certification, questions: [...bank!.questions.values()].map(({ question, key }) => ({ id: question.id, kind: question.kind, text: question.prompt, scenario: question.scenario, number: null, page: null, document: question.source.document, domain: null, caseStudy: null, problems: [], hasKey: !!key, status: key?.status, seen: 0, lastRight: false, flagged: false, bookmarked: false, note: false })) };
			case 'deleteBank': banks.delete(String(request.bankId)); return {};
			case 'importKeys': return { keys: Object.fromEntries(imports.get(String(request.importId))!.list.map(({ question, key }) => [question.id, { imported: key?.answer ?? null, note: '' }])) };
			case 'cancelImport': return {};
			case 'saveImport': {
				const into = bank ?? { id: `b-${++next}`, name: String(request.name), certification: request.certification as string ?? null, questions: new Map<string, Saved>() };
				banks.set(into.id, into);
				const questionIds: Record<string, string> = {};
				const changes = (request.changes ?? []) as { id: string; skip?: boolean; question?: StudyQuestion; key?: StudyAnswer }[];
				for (const { question, key } of imports.get(String(request.importId))!.list) {
					const change = changes.find(change => change.id === question.id);
					if (change?.skip) { continue; }
					const id = questionIds[question.id] = `q-${++next}`;
					into.questions.set(id, { question: { ...(change?.question ?? question), id }, key });
				}
				return { bankId: into.id, saved: Object.keys(questionIds).length, duplicates: 0, notSaved: [], questionIds };
			}
			case 'check': {
				const saved = bank!.questions.get(String(request.questionId))!;
				saved.key = { imported: null, explanation: '', ...saved.key, answer: request.answer as StudyAnswer, checked: request.answer as StudyAnswer, status: 'verified', note: String(request.note), evidence: request.evidence as StudyKey['evidence'] };
				return { status: 'verified' };
			}
			case 'startSession': {
				const id = `s-${++next}`;
				const wanted = request.questions as string[] | undefined;
				const items = (request.banks as string[]).flatMap(name => [...banks.get(name)!.questions.keys()].map(question => ({ bank: name, id: question }))).filter(({ id }) => !wanted || wanted.includes(id));
				sessions.set(id, { id, mode: request.mode as StudyMode, title: banks.get((request.banks as string[])[0])!.name, certification: banks.get((request.banks as string[])[0])!.certification, finishedAt: null, items: items.map(place => ({ ...place, answer: null, sure: null, flagged: false, hints: 0, ruledOut: [], shown: false })) });
				return view(id);
			}
			case 'session': break;
			case 'answer': item!.answer = request.answer as StudyAnswer ?? item!.answer; item!.sure = request.sure as number ?? item!.sure; item!.shown = session!.mode !== 'exam' && !!request.answer; break;
			case 'hint': item!.hints++; if (request.ruleOut) { item!.ruledOut.push('A'); } break;
			case 'reveal': item!.shown = true; break;
			case 'flag': item!.flagged = !!request.flagged; break;
			case 'finish': session!.finishedAt = at; break;
			case 'remember': mine.set(String(request.questionId), { note: '', bookmarked: false, lab: null, ...mine.get(String(request.questionId)), ...Object.fromEntries(Object.entries(request).filter(([key]) => ['note', 'bookmarked', 'lab'].includes(key))) }); return {};
			default: throw new Error(`unknown request ${op}`);
		}
		return view(session!.id);
	};
}
