import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Download,
  GitCompare,
  HelpCircle,
  Loader2,
  XCircle,
} from 'lucide-react';
import type { ComparisonCandidatesPayload, ComparisonResult, ComparisonRow } from '../types';
import { useApp } from '../hooks/useApp';
import { documentsService } from '../services/documentsService';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { EmptyState } from '../components/common/EmptyState';
import { DocumentTypeIcon } from '../components/common/DocumentTypeIcon';
import { cn } from '../utils/cn';
import { downloadCsv } from '../utils/download';

const resultMeta: Record<
  ComparisonRow['result'],
  { label: string; badge: string; icon: typeof CheckCircle2 }
> = {
  match: { label: 'Match', badge: 'border-emerald-200 bg-emerald-50 text-emerald-700', icon: CheckCircle2 },
  mismatch: { label: 'Mismatch', badge: 'border-red-200 bg-red-50 text-red-700', icon: XCircle },
  missing: { label: 'Missing', badge: 'border-amber-200 bg-amber-50 text-amber-700', icon: HelpCircle },
};

export default function ValidationPage() {
  const { toast } = useApp();
  const [candidates, setCandidates] = useState<ComparisonCandidatesPayload | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [result, setResult] = useState<ComparisonResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCandidates = useCallback(async () => {
    setLoading(true);
    try {
      const data = await documentsService.getComparisonCandidates();
      setCandidates(data);
      setSelectedIds((prev) => {
        const valid = prev.filter((id) => data.candidateIds.includes(id));
        if (valid.length >= 2) return valid;
        return data.candidateIds.slice(0, Math.min(2, data.candidateIds.length));
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load comparison candidates.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  useEffect(() => {
    if (selectedIds.length < 2) {
      setResult(null);
      return;
    }
    let active = true;
    setComparing(true);
    documentsService
      .compare(selectedIds)
      .then((res) => {
        if (!active) return;
        setResult(res);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to compare documents.');
      })
      .finally(() => {
        if (active) setComparing(false);
      });
    return () => {
      active = false;
    };
  }, [selectedIds]);

  const docById = new Map((candidates?.documents ?? []).map((d) => [d.id, d]));

  const toggleDoc = (id: string) => {
    if (selectedIds.includes(id)) {
      if (selectedIds.length <= 2) {
        toast('Select at least two documents to compare.', 'info');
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

  const exportCsv = () => {
    if (!result) return;
    const header = ['Field', ...selectedIds.map((id) => docById.get(id)?.name ?? id), 'Result'];
    const rows = [
      header,
      ...result.rows.map((row) => [
        row.label,
        ...row.cells.map((cell) => cell.value ?? 'Not found'),
        resultMeta[row.result].label,
      ]),
    ];
    downloadCsv(`eternals-comparison-${new Date().toISOString().slice(0, 10)}.csv`, rows);
    toast('Comparison exported to CSV.', 'success');
  };

  if (loading) {
    return (
      <Card bodyClassName="flex items-center justify-center py-12 text-[12px] text-slate-500">
        <Loader2 size={16} className="mr-2 animate-spin text-blue-600" />
        Loading comparable documents…
      </Card>
    );
  }

  const candidateIds = candidates?.candidateIds ?? [];
  if (candidateIds.length < 2) {
    return (
      <Card title="Cross-document comparison">
        <EmptyState
          icon={GitCompare}
          title="Need at least two extracted documents"
          description="Upload and finish processing at least two documents to compare shared fields and check for duplicates."
          action={
            <Link
              to="/upload"
              className="inline-flex h-8 items-center rounded border border-ink bg-ink px-3 text-[12px] font-medium text-white hover:bg-slate-800"
            >
              Upload documents
            </Link>
          }
        />
      </Card>
    );
  }

  return (
    <div className="min-w-0">
      <header className="flex flex-col justify-between gap-4 border-b border-zinc-200 px-5 pb-4 pt-6 sm:flex-row sm:items-end sm:px-7">
        <div>
          <h2 className="page-heading">Document comparison</h2>
          <p className="mt-1 text-[12.5px] text-zinc-500">
            Select 2–4 extracted documents · <span className="font-mono text-zinc-800">{selectedIds.length}</span> selected
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={!result} leftIcon={<Download size={13} />}>
          Export CSV
        </Button>
      </header>

      {error && (
        <div className="mx-5 mt-4 rounded-[4px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-800 sm:mx-7">
          {error}
        </div>
      )}

      <section className="border-b border-zinc-200 bg-surface px-5 py-4 sm:px-7">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {candidateIds.map((id) => {
            const doc = docById.get(id);
            const selected = selectedIds.includes(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => toggleDoc(id)}
                className={cn(
                  'flex items-center gap-2.5 rounded-[4px] border px-3 py-2.5 text-left transition-colors',
                  selected
                    ? 'border-zinc-900 bg-white shadow-[inset_2px_0_0_#16a34a]'
                    : 'border-zinc-200 bg-white/75 hover:border-zinc-300 hover:bg-white',
                )}
              >
                <span
                  className={cn(
                    'flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border',
                    selected ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300 bg-white',
                  )}
                >
                  {selected && <Check size={11} strokeWidth={3} />}
                </span>
                <DocumentTypeIcon type={doc?.type ?? 'Other'} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium text-zinc-900">{doc?.name ?? id}</p>
                  <p className="truncate text-[11px] text-zinc-500">
                    {doc?.type ?? 'Document'} · {doc?.vendor ?? 'No vendor'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {comparing ? (
        <div className="flex items-center justify-center py-14 text-[12.5px] text-zinc-500">
          <Loader2 size={15} className="mr-2 animate-spin text-zinc-700" />
          Comparing documents…
        </div>
      ) : result ? (
        <div className="divide-y divide-zinc-200">
          <div className="grid grid-cols-2 divide-x divide-y divide-zinc-200 xl:grid-cols-4 xl:divide-y-0">
            {[
              { label: 'Matching', value: result.summary.match, tone: 'text-emerald-700' },
              { label: 'Mismatched', value: result.summary.mismatch, tone: 'text-red-700' },
              { label: 'Missing', value: result.summary.missing, tone: 'text-amber-700' },
              { label: 'Near duplicates', value: result.duplicateSummary.near, tone: 'text-zinc-900' },
            ].map((tile) => (
              <article key={tile.label} className="px-5 py-4 sm:px-7">
                <p className="text-[11.5px] font-medium text-zinc-500">{tile.label}</p>
                <p className={cn('mt-1.5 font-mono text-[22px] font-semibold leading-none tabular-nums', tile.tone)}>{tile.value}</p>
              </article>
            ))}
          </div>

          <section className="min-w-0">
            <header className="px-5 pb-3 pt-5 sm:px-7">
              <h3 className="section-heading">Field comparison matrix</h3>
            </header>
            <div className="overflow-x-auto border-t border-zinc-200/80">
              <table className="w-full min-w-[680px] border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-zinc-200/80 bg-surface text-[11px] font-medium text-zinc-500">
                    <th className="py-2 pl-5 pr-4 sm:pl-7">Field</th>
                    {selectedIds.map((id) => (
                      <th key={id} className="px-4 py-2">
                        {docById.get(id)?.name ?? id}
                      </th>
                    ))}
                    <th className="py-2 pl-4 pr-5 sm:pr-7">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {result.rows.map((row) => {
                    const meta = resultMeta[row.result];
                    return (
                      <tr key={row.fieldId} className="hover:bg-surface/60">
                        <td className="py-2.5 pl-5 pr-4 font-medium text-zinc-900 sm:pl-7">{row.label}</td>
                        {row.cells.map((cell) => (
                          <td key={cell.docId} className="px-4 py-2.5 text-zinc-700">
                            {cell.value ?? <span className="italic text-zinc-400">—</span>}
                          </td>
                        ))}
                        <td className="py-2.5 pl-4 pr-5 sm:pr-7">
                          <Badge className={meta.badge}>{meta.label}</Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {result.duplicates.length > 0 && (
            <section className="min-w-0">
              <header className="border-b border-zinc-200/80 px-5 pb-3 pt-5 sm:px-7">
                <h3 className="section-heading">Pairwise similarity</h3>
              </header>
              <div className="divide-y divide-zinc-100">
                {result.duplicates.map((pair) => (
                  <div key={pair.key} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-[12px] sm:px-7">
                    <div>
                      <p className="font-medium text-zinc-900">
                        {docById.get(pair.firstId)?.name ?? pair.firstId} ↔{' '}
                        {docById.get(pair.secondId)?.name ?? pair.secondId}
                      </p>
                      <p className="text-[11.5px] text-zinc-500">{pair.note}</p>
                    </div>
                    <Badge className={pair.verdict === 'near' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}>
                      {pair.similarity}% · {pair.verdict}
                    </Badge>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : null}
    </div>
  );
}
