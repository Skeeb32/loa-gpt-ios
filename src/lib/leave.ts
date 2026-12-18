type DateRange = { start_date: string; end_date: string; day_part: string; status: string };

export function localDay(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

// Requests are inclusive local calendar days. Elapsed local time can be 23 or 25 hours.
export function approvedDays(requests: DateRange[], year: number) {
  const first = Date.UTC(year, 0, 1);
  const last = Date.UTC(year, 11, 31);
  return requests.reduce((total, item) => {
    if (item.status !== 'APPROVED') return total;
    const start = Math.max(first, Date.parse(item.start_date));
    const end = Math.min(last, Date.parse(item.end_date));
    if (!(start <= end)) return total;
    return total + (item.day_part === 'FULL_DAY' ? (end - start) / 86_400_000 + 1 : 0.5);
  }, 0);
}

type Case = { employee_id: string; start_date: string; approved_leave_days: number | null };

export function directoryTotals(cases: Case[], year: number) {
  const totals = new Map<string, number>();
  for (const item of cases) {
    if (!item.start_date.startsWith(year + '-')) continue;
    totals.set(item.employee_id, (totals.get(item.employee_id) ?? 0) + Number(item.approved_leave_days ?? 0));
  }
  return totals;
}

export type Draft = {
  p_leave_type: string;
  p_other_details: string | null;
  p_start_date: string;
  p_end_date: string;
  p_day_part: 'FULL_DAY' | 'MORNING' | 'AFTERNOON';
  p_notes: string | null;
};

export function draftIssue(draft: Draft) {
  if (!draft.p_leave_type) return 'Choose a request type.';
  if (draft.p_leave_type === 'Other' && !draft.p_other_details?.trim()) return 'Describe the request type.';
  if ((draft.p_other_details?.length ?? 0) > 200) return 'Use up to 200 characters for the request type.';
  if ((draft.p_notes?.length ?? 0) > 2000) return 'Use up to 2,000 characters for notes.';
  if (draft.p_end_date < draft.p_start_date) return 'The last day away must be on or after the first day.';
  if (draft.p_day_part !== 'FULL_DAY' && draft.p_start_date !== draft.p_end_date) return 'A partial day must start and end on the same day.';
  return '';
}

// Retain the key only in this employee's mounted form. Never persist a draft to device storage.
export function createSubmission(newKey: () => string) {
  let previous: { details: string; key: string } | undefined;
  let pending = false;
  return {
    start(draft: Draft) {
      if (pending) return;
      const details = JSON.stringify(draft);
      if (previous?.details !== details) previous = { details, key: newKey() };
      pending = true;
      return { ...draft, p_idempotency_key: previous.key };
    },
    finish(confirmed: boolean) {
      pending = false;
      if (confirmed) previous = undefined;
    },
  };
}

export function receipt(status: string) {
  switch (status) {
    case 'SUBMITTED': return 'Request received. HR will review it before deciding.';
    case 'APPROVED': return 'HR has already approved this request.';
    case 'DECLINED': return 'HR has already declined this request.';
    case 'CANCELLED': return 'This request has already been cancelled.';
    default: return '';
  }
}

type Page<T> = { data: T[] | null; count: number | null; error: unknown };

// The server can cap responses below our requested size, so use the actual page length.
export async function allRows<T>(read: (start: number, end: number) => PromiseLike<Page<T>>) {
  const rows: T[] = [];
  let total: number | undefined;
  do {
    const { data, count, error } = await read(rows.length, rows.length + 499);
    if (error || !data || count == null || (total !== undefined && total !== count)
      || (!data.length && rows.length < count)) throw new Error('Refresh required');
    total = count;
    rows.push(...data);
  } while (rows.length < total);
  return rows;
}
