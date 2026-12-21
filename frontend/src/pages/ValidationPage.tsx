import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  HelpCircle,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type { ComparisonRow } from '../types';
import {
  buildComparison,
  COMPARABLE_DOCS,
  CURATED_DOC_IDS,
  DEFAULT_COMPARISON_IDS,
} from '../data/comparison';
import { useApp } from '../hooks/useApp';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { cn } from '../utils/cn';
import { downloadCsv } from '../utils/download';
import { formatNumber } from '../utils/format';

const resultMeta: Record<
  ComparisonRow['result'],
  { label: string; badge: string; icon: typeof CheckCircle2 }
> = {
  match: {
    label: 'Match',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    icon: CheckCircle2,
  },
  mismatch: {
    label: 'Mismatch',
    badge: 'border-red-200 bg-red-50 text-red-700',
    icon: XCircle,
  },
  missing: {
    label: 'Missing',
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
    icon: HelpCircle,
  },
};

export default function ValidationPage() {
  const { documents, toast } = useApp();
  const [selectedIds, setSelectedIds] = useState<string[]>([...DEFAULT_COMPARISON_IDS]);

  const orderedIds = useMemo(
    () => CURATED_DOC_IDS.filter((id) => selectedIds.includes(id)),
    [selectedIds],
  );
  const result = useMemo(() => buildComparison(orderedIds), [orderedIds]);
  const docById = useMemo(
    () => new Map(documents.map((doc) => [doc.id, doc])),
    [documents],
  );

  const docName = (id: string) => docById.get(id)?.name ?? `${id}.pdf`;
  const docRole = (id: string) => COMPARABLE_DOCS[id]?.role ?? 'Related document';

  const toggleDocument = (id: string) => {
    if (selectedIds.includes(id)) {
      if (selectedIds.length <= 2) {
        toast('Select at least two documents to run a comparison.', 'info');
        return;
      }
      setSelectedIds((prev) => prev.filter((item) => item !== id));
      return;
    }
    if (selectedIds.length >= 4) {
      toast('You can compare up to four documents at once.', 'info');
      return;
    }
    setSelectedIds((prev) => [...prev, id]);
  };

  const resetSelection = () => {
    setSelectedIds(DEFAULT_COMPARISON_IDS);
    toast('Comparison reset to the default Northwind vendor file.', 'info');
  };

  const exportCsv = () => {
    const header = [
      'Field',
      ...orderedIds.map((id) => docName(id)),
      'Result',
    ];
    const rows = [
      header,
      ...result.rows.map((row) => [
        row.label,
        ...row.cells.map((cell) => cell.value ?? 'Not found'),
        resultMeta[row.result].label,
      ]),
    ];
    downloadCsv(
      `eternals-comparison-${new Date().toISOString().slice(0, 10)}.csv`,
      rows,
    );
    toast('Comparison report exported as a CSV file.', 'success');
  };

  const summaryTiles = [
    {
      label: 'Matching fields',
      value: result.summary.match,
      hint: `of ${result.summary.total} compared fields`,
      icon: CheckCircle2,
      tile: 'border-emerald-100 bg-emerald-50 text-emerald-600',
      valueTone: 'text-emerald-700',
    },
    {
      label: 'Mismatched fields',
      value: result.summary.mismatch,
      hint: result.summary.mismatch > 0 ? 'Conflicting values highlighted' : 'No conflicts found',
      icon: XCircle,
      tile:
        result.summary.mismatch > 0
          ? 'border-red-100 bg-red-50 text-red-600'
          : 'border-slate-200 bg-slate-50 text-slate-500',
      valueTone: result.summary.mismatch > 0 ? 'text-red-700' : 'text-slate-700',
    },
    {
      label: 'Missing fields',
      value: result.summary.missing,
      hint: result.summary.missing > 0 ? 'Not found in every source' : 'Every source has all values',
      icon: HelpCircle,
      tile:
        result.summary.missing > 0
          ? 'border-amber-100 bg-amber-50 text-amber-600'
          : 'border-slate-200 bg-slate-50 text-slate-500',
      valueTone: result.summary.missing > 0 ? 'text-amber-700' : 'text-slate-700',
    },
    {
      label: 'Near duplicates',
      value: result.duplicateSummary.near,
      hint: `${result.duplicateSummary.exact} exact · ${result.duplicateSummary.cleared} cleared`,
      icon: Copy,
      tile:
        result.duplicateSummary.near > 0
          ? 'border-amber-100 bg-amber-50 text-amber-600'
          : 'border-slate-200 bg-slate-50 text-slate-500',
      valueTone: result.duplicateSummary.near > 0 ? 'text-amber-700' : 'text-slate-700',
    },
  ];

  const needsAttention = result.summary.mismatch > 0 || result.summary.missing > 0;
  const reviewDoc =
    orderedIds
      .map((id) => docById.get(id))
      .find((doc) => doc?.status === 'pending_review') ?? docById.get(orderedIds[0]);
  const tableMinWidth = 190 + orderedIds.length * 240 + 110;

  return (
    <div className="space-y-3.5">
      <Card
        title="Cross-document comparison"
        subtitle={`Northwind Supply Co. vendor file · ${orderedIds.length} documents · ${result.summary.total} compared fields`}
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={resetSelection}
              leftIcon={<RotateCcw size={13} />}
            >
              Reset
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={exportCsv}
              leftIcon={<Download size={13} />}
            >
              Export CSV
            </Button>
          </>
        }
        bodyClassName="p-0"
        footer={
          <>
            <span>Comparison results and duplicate checks use synthetic demo records.</span>
            <span className="font-medium text-slate-400">Duplicate threshold: 85% similarity</span>
          </>
        }
      >
        <div className="border-b border-slate-100 px-4 py-3.5">
          <div className="mb-2.5 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-slate-500">
              Source documents
            </p>
            <p className="text-[10.5px] text-slate-400">
              Select 2–4 documents. Documents from the same vendor compare best.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {CURATED_DOC_IDS.map((id) => {
              const selected = selectedIds.includes(id);
              const doc = docById.get(id);
              const type = doc?.type ?? 'Other';
              const atLimit = !selected && selectedIds.length >= 4;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => toggleDocument(id)}
                  aria-pressed={selected}
                  className={cn(
                    'flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition',
                    selected
                      ? 'border-blue-300 bg-blue-50/60 shadow-[0_1px_2px_rgba(37,99,235,0.08)] ring-1 ring-blue-500/10'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50',
                    atLimit && 'opacity-55',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded border transition',
                      selected
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-300 bg-white',
                    )}
                  >
                    {selected && <Check size={11} strokeWidth={3} />}
                  </span>
                  <DocumentTypeIcon type={type} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-semibold text-slate-800">
                      {doc?.name ?? id}
                    </span>
                    <span className="mt-0.5 block truncate text-[10.5px] text-slate-500">
                      {docRole(id)} · {type}
                    </span>
                  </span>
                  {doc?.status === 'pending_review' && (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                      title="Needs review"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-px border-b border-slate-100 bg-slate-100 lg:grid-cols-4">
          {summaryTiles.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="flex items-start gap-2.5 bg-white px-4 py-3">
                <span
                  className={cn(
                    'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
                    item.tile,
                  )}
                >
                  <Icon size={14} />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-slate-400">
                    {item.label}
                  </p>
                  <p
                    className={cn(
                      'mt-0.5 text-[19px] font-bold leading-none tabular-nums',
                      item.valueTone,
                    )}
                  >
                    {formatNumber(item.value)}
                  </p>
                  <p className="mt-1 truncate text-[10.5px] text-slate-500">{item.hint}</p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left" style={{ minWidth: tableMinWidth }}>
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70">
                <th className="table-th pl-4">Field</th>
                {orderedIds.map((id) => {
                  const doc = docById.get(id);
                  return (
                    <th key={id} className="min-w-[220px] px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <DocumentTypeIcon type={doc?.type ?? 'Other'} size="sm" />
                        <div className="min-w-0">
                          <p className="max-w-[190px] truncate text-[11.5px] font-semibold text-slate-800">
                            {docName(id)}
                          </p>
                          <p className="mt-0.5 text-[10px] font-medium normal-case tracking-normal text-slate-400">
                            {docRole(id)}
                          </p>
                        </div>
                      </div>
                    </th>
                  );
                })}
                <th className="table-th pr-4">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {result.rows.map((row) => {
                const meta = resultMeta[row.result];
                return (
                  <tr key={row.fieldId} className="transition-colors hover:bg-slate-50/40">
                    <td className="px-4 py-2.5 align-top">
                      <p className="text-[12px] font-semibold text-slate-800">{row.label}</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        {row.group} · {row.reference}
                      </p>
                    </td>
                    {row.cells.map((cell) => {
                      const missing = cell.status === 'missing';
                      const mismatch = cell.status === 'mismatch';
                      return (
                        <td key={cell.docId} className="px-3 py-2.5 align-top">
                          <div
                            className={cn(
                              'rounded-md border px-2.5 py-1.5 transition',
                              mismatch
                                ? 'border-red-300 bg-red-50/80 shadow-[inset_2px_0_0_#ef4444]'
                                : missing
                                  ? 'border-dashed border-amber-300 bg-amber-50/60'
                                  : 'border-emerald-200/80 bg-emerald-50/40',
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span
                                className={cn(
                                  'truncate text-[12px]',
                                  missing
                                    ? 'font-medium italic text-amber-700'
                                    : mismatch
                                      ? 'font-semibold text-red-800'
                                      : 'font-semibold text-slate-800',
                                )}
                                title={cell.value ?? 'Not found'}
                              >
                                {cell.value ?? 'Not found'}
                              </span>
                              {mismatch ? (
                                <AlertTriangle size={13} className="mt-0.5 shrink-0 text-red-500" />
                              ) : missing ? (
                                <HelpCircle size={13} className="mt-0.5 shrink-0 text-amber-500" />
                              ) : (
                                <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-500" />
                              )}
                            </div>
                            <p
                              className="mt-0.5 truncate text-[9.5px] text-slate-400"
                              title={`${docName(cell.docId)} · ${row.reference}`}
                            >
                              {docName(cell.docId)} · {row.reference}
                            </p>
                          </div>
                        </td>
                      );
                    })}
                    <td className="px-4 py-2.5 align-top">
                      <Badge className={meta.badge}>{meta.label}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div
          className={cn(
            'flex flex-col gap-2.5 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between',
            needsAttention ? 'bg-amber-50/40' : 'bg-emerald-50/40',
          )}
        >
          <div className="flex items-start gap-2.5">
            <span
              className={cn(
                'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border',
                needsAttention
                  ? 'border-amber-200 bg-amber-50 text-amber-600'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-600',
              )}
            >
              {needsAttention ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}
            </span>
            <div>
              <p className="text-[11.5px] font-semibold text-slate-800">
                {needsAttention
                  ? `${result.summary.mismatch} field conflict${result.summary.mismatch === 1 ? '' : 's'} and ${result.summary.missing} missing field${result.summary.missing === 1 ? '' : 's'} need attention before approval.`
                  : 'All selected documents agree on every compared field.'}
              </p>
              <p className="mt-0.5 text-[10.5px] leading-snug text-slate-500">
                {needsAttention
                  ? 'Red cells conflict across sources. Dashed amber cells are missing from that source document.'
                  : 'No conflicting or missing values were found in this comparison set.'}
              </p>
            </div>
          </div>
          {needsAttention && reviewDoc && (
            <Link
              to={`/review?doc=${reviewDoc.id}`}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md bg-ink px-3 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              Open in Review Center
              <ArrowRight size={13} />
            </Link>
          )}
        </div>
      </Card>

      <Card
        title="Duplicate detection"
        subtitle="Text, layout and field-fingerprint similarity across the selected documents"
        actions={
          <Badge
            className={
              result.duplicateSummary.near > 0
                ? 'border-amber-200 bg-amber-50 text-amber-700'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            }
            dotClassName={result.duplicateSummary.near > 0 ? 'bg-amber-500' : 'bg-emerald-500'}
          >
            {result.duplicateSummary.near > 0
              ? `${result.duplicateSummary.near} near duplicate${result.duplicateSummary.near === 1 ? '' : 's'}`
              : 'No duplicate signal'}
          </Badge>
        }
        bodyClassName="p-4"
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="grid grid-cols-3 gap-2 md:grid-cols-3 lg:col-span-3 lg:grid-cols-1">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Exact duplicates
              </p>
              <p className="mt-1 text-[19px] font-bold leading-none text-slate-800 tabular-nums">
                {result.duplicateSummary.exact}
              </p>
              <p className="mt-1 text-[10px] text-slate-500">Blocked from release</p>
            </div>
            <div
              className={cn(
                'rounded-lg border px-3 py-2.5',
                result.duplicateSummary.near > 0
                  ? 'border-amber-200 bg-amber-50/70'
                  : 'border-slate-200 bg-slate-50/70',
              )}
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Near duplicates
              </p>
              <p
                className={cn(
                  'mt-1 text-[19px] font-bold leading-none tabular-nums',
                  result.duplicateSummary.near > 0 ? 'text-amber-700' : 'text-slate-800',
                )}
              >
                {result.duplicateSummary.near}
              </p>
              <p className="mt-1 text-[10px] text-slate-500">Similarity ≥ 85%</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Cleared pairs
              </p>
              <p className="mt-1 text-[19px] font-bold leading-none text-emerald-700 tabular-nums">
                {result.duplicateSummary.cleared}
              </p>
              <p className="mt-1 text-[10px] text-slate-500">Below the threshold</p>
            </div>
          </div>

          <div className="lg:col-span-9">
            <ul className="space-y-2">
              {result.duplicates.map((pair) => {
                const near = pair.verdict === 'near';
                return (
                  <li
                    key={pair.key}
                    className={cn(
                      'rounded-lg border p-3',
                      near ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200 bg-white',
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 text-[12px] font-semibold text-slate-800">
                          <FileText size={13} className="shrink-0 text-slate-400" />
                          <span className="truncate">{docName(pair.firstId)}</span>
                          <span className="font-normal text-slate-400">↔</span>
                          <span className="truncate">{docName(pair.secondId)}</span>
                        </p>
                        <p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-slate-500">
                          {pair.note}
                        </p>
                      </div>
                      <Badge
                        className={
                          near
                            ? 'border-amber-200 bg-amber-50 text-amber-700'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        }
                        dotClassName={near ? 'bg-amber-500' : 'bg-emerald-500'}
                      >
                        {near ? 'Near duplicate' : 'Not a duplicate'}
                      </Badge>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={cn('h-full rounded-full', near ? 'bg-amber-500' : 'bg-emerald-500')}
                          style={{ width: `${pair.similarity}%` }}
                        />
                      </div>
                      <span className="w-9 text-right text-[11px] font-semibold tabular-nums text-slate-700">
                        {pair.similarity}%
                      </span>
                      <span className="hidden whitespace-nowrap text-[9.5px] text-slate-400 sm:inline">
                        similarity · 85% threshold
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </Card>
    </div>
  );
}

