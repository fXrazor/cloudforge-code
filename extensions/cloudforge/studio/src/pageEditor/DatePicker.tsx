/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { calendarMatrix, formatDateResult, isoDate, parseYmd, type DatePick, type DatePickerResult } from './pagePlugins.ts';

export { formatDateResult, parseYmd, type DatePick, type DatePickerResult };

const MONTHS = Array.from({ length: 12 }, (_, month) => new Date(2026, month, 1).toLocaleDateString(undefined, { month: 'long' }));
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

const dayKey = (d: DatePick) => d.year * 10000 + d.month * 100 + d.day;
const sameDay = (a: DatePick, b: DatePick) => a.year === b.year && a.month === b.month && a.day === b.day;
const offsetDay = (days: number): DatePick => {
	const d = new Date(); d.setDate(d.getDate() + days);
	return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate() };
};

/** Two-column Capacities-style calendar date picker with month/year jumps, quick presets, optional time and End Date range. */
export function DatePicker({ initial, allowRange = true, allowTime = true, allowClear = false, style, boxRef, onConfirm, onClear, onCancel }: {
	initial?: DatePick;
	allowRange?: boolean;
	allowTime?: boolean;
	allowClear?: boolean;
	style?: React.CSSProperties;
	boxRef?: (el: HTMLDivElement | null) => void;
	onConfirm: (result: DatePickerResult) => void;
	onClear?: () => void;
	onCancel: () => void;
}) {
	const today = offsetDay(0);
	const first = initial ?? today;
	const [viewYear, setViewYear] = useState(first.year);
	const [viewMonth, setViewMonth] = useState(first.month);
	const [start, setStart] = useState<DatePick>(first);
	const [useEnd, setUseEnd] = useState(false);
	const [end, setEnd] = useState<DatePick | undefined>(undefined);
	const [pickingEnd, setPickingEnd] = useState(false);
	const [time, setTime] = useState('');
	const root = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel(); }
		};
		window.addEventListener('keydown', onKey, true);
		return () => window.removeEventListener('keydown', onKey, true);
	}, [onCancel]);

	const stepMonth = (by: -1 | 1) => {
		const nextMonth = (viewMonth + by + 12) % 12;
		const nextYear = viewYear + (viewMonth + by < 0 ? -1 : viewMonth + by > 11 ? 1 : 0);
		setViewMonth(nextMonth); setViewYear(nextYear);
	};

	const selectDay = (cell: DatePick) => {
		setViewYear(cell.year); setViewMonth(cell.month);
		if (useEnd && pickingEnd) {
			if (dayKey(cell) < dayKey(start)) { setEnd(start); setStart(cell); } else { setEnd(cell); }
			setPickingEnd(false);
		} else {
			setStart(cell);
			if (useEnd) {
				if (end && dayKey(end) < dayKey(cell)) { setEnd(undefined); }
				setPickingEnd(true);
			}
		}
	};

	const applyPreset = (days: number) => {
		const target = offsetDay(days);
		setViewYear(target.year); setViewMonth(target.month);
		if (useEnd && pickingEnd) {
			if (dayKey(target) < dayKey(start)) { setEnd(start); setStart(target); } else { setEnd(target); }
			setPickingEnd(false);
		} else {
			setStart(target);
			if (!useEnd) { setEnd(undefined); }
		}
	};

	const toggleEnd = () => {
		const next = !useEnd;
		setUseEnd(next);
		if (next) {
			const nextWeek = new Date(start.year, start.month, start.day + 6);
			setEnd({ year: nextWeek.getFullYear(), month: nextWeek.getMonth(), day: nextWeek.getDate() });
			setPickingEnd(true);
		} else {
			setEnd(undefined);
			setPickingEnd(false);
		}
	};

	const cells = calendarMatrix(viewYear, viewMonth);
	const years = Array.from({ length: 15 }, (_, i) => viewYear - 5 + i);
	const startKey = dayKey(start);
	const endKey = useEnd && end ? dayKey(end) : undefined;
	const presets: readonly [string, number][] = [['Yesterday', -1], ['Today', 0], ['Tomorrow', 1], ['In 1 week', 7], ['In 2 weeks', 14]];

	return <div
		className="page-date"
		role="dialog"
		aria-label="Choose a date"
		style={style}
		ref={el => { root.current = el; boxRef?.(el); }}
		onMouseDown={event => { if (!(event.target as HTMLElement).closest('input, select')) { event.preventDefault(); } }}
	>
		<div className="page-date-main">
			<div className="page-date-input-bar">
				<span className="page-date-pill">
					<Calendar size={13} aria-hidden="true"/>
					<span>{isoDate(start.year, start.month, start.day)}</span>
				</span>
				{allowTime && !useEnd && <label className="page-date-time" title="Optional time">
					<Clock size={12} aria-hidden="true"/>
					<input type="time" aria-label="Time" value={time} onChange={event => setTime(event.target.value)}/>
				</label>}
			</div>
			{useEnd && <div className="page-date-range-bar">
				<button type="button" className={!pickingEnd ? 'is-active' : undefined} onClick={() => setPickingEnd(false)}>Start: {isoDate(start.year, start.month, start.day)}</button>
				<span>→</span>
				<button type="button" className={pickingEnd ? 'is-active' : undefined} onClick={() => setPickingEnd(true)}>End: {end ? isoDate(end.year, end.month, end.day) : 'Pick day'}</button>
			</div>}
			<div className="page-date-head">
				<button type="button" aria-label="Previous month" onClick={() => stepMonth(-1)}><ChevronLeft size={14}/></button>
				<div className="page-date-selects">
					<select aria-label="Month" value={viewMonth} onChange={event => setViewMonth(Number(event.target.value))}>
						{MONTHS.map((name, idx) => <option key={name} value={idx}>{name}</option>)}
					</select>
					<select aria-label="Year" value={viewYear} onChange={event => setViewYear(Number(event.target.value))}>
						{years.map(year => <option key={year} value={year}>{year}</option>)}
					</select>
				</div>
				<button type="button" aria-label="Next month" onClick={() => stepMonth(1)}><ChevronRight size={14}/></button>
			</div>
			<div className="page-date-days">
				{WEEKDAYS.map(day => <div key={day} className="page-date-weekday" aria-hidden="true">{day}</div>)}
				{cells.map((cell, index) => {
					const k = dayKey(cell);
					const isStart = k === startKey;
					const isEnd = endKey !== undefined && k === endKey;
					const inRange = endKey !== undefined && k > startKey && k < endKey;
					const isToday = sameDay(cell, today);
					const cls = [
						cell.outside && 'is-outside',
						isToday && 'is-today',
						(isStart || isEnd) && 'is-selected',
						inRange && 'is-in-range'
					].filter(Boolean).join(' ') || undefined;
					return <button
						key={index}
						type="button"
						className={cls}
						aria-label={isoDate(cell.year, cell.month, cell.day)}
						aria-pressed={isStart || isEnd}
						aria-current={isToday ? 'date' : undefined}
						onClick={() => selectDay(cell)}
					>{cell.day}</button>;
				})}
			</div>
		</div>
		<div className="page-date-side">
			<div className="page-date-presets" role="group" aria-label="Quick dates">
				{presets.map(([label, days]) => <button key={label} type="button" onClick={() => applyPreset(days)}>{label}</button>)}
			</div>
			{allowRange && <button type="button" className="page-date-switch" role="switch" aria-checked={useEnd} onClick={toggleEnd}>
				<Calendar size={13} aria-hidden="true"/>
				<span>End Date</span>
				<i className="page-date-knob" aria-hidden="true"/>
			</button>}
			<div className="page-date-actions">
				{allowClear && onClear && <button type="button" className="is-clear" onClick={onClear}>Clear</button>}
				<button type="button" onClick={onCancel}>Cancel</button>
				<button type="button" className="is-confirm" onClick={() => onConfirm(formatDateResult(start, useEnd ? end : undefined, allowTime && !useEnd ? time : undefined))}>Confirm</button>
			</div>
		</div>
	</div>;
}
