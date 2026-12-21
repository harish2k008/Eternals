import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Copy,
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
              className="inline-flex h-8 items-center rounded-md bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Upload documents
            </Link>
          }
        />
      </Card>
    );
  }

  return (
    <div className="space-y-3.5">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] text-red-700">
          {error}
        </div>
      )}

      <Card
        title="Cross-document comparison"
        subtitle={`Select 2–4 extracted documents · ${selectedIds.length} selected`}
        actions={
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!result} leftIcon={<Download size={13} />}>
            Export CSV
          </Button>
        }
        bodyClassName="p-4"
      >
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
                  'flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition',
                  selected ? 'border-blue-300 bg-blue-50/60 ring-1 ring-blue-500/10' : 'border-slate-200 bg-white hover:bg-slate-50',
                )}
              >
                <span
                  className={cn(
                    'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                    selected ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white',
                  )}
                >
                  {selected && <Check size={11} strokeWidth={3} />}
                </span>
                <DocumentTypeIcon type={doc?.type ?? 'Other'} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-semibold text-slate-800">{doc?.name ?? id}</p>
                  <p className="truncate text-[10.5px] text-slate-500">
                    {doc?.type ?? 'Document'} · {doc?.vendor ?? 'No vendor'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {comparing ? (
        <Card bodyClassName="flex items-center justify-center py-10 text-[12px] text-slate-500">
          <Loader2 size={15} className="mr-2 animate-spin text-blue-600" />
          Comparing documents…
        </Card>
      ) : result ? (
        <>
          <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4">
            {[
              { label: 'Matching', value: result.summary.match, icon: CheckCircle2, tone: 'text-emerald-700' },
              { label: 'Mismatched', value: result.summary.mismatch, icon: XCircle, tone: 'text-red-700' },
              { label: 'Missing', value: result.summary.missing, icon: HelpCircle, tone: 'text-amber-700' },
              { label: 'Near duplicates', value: result.duplicateSummary.near, icon: Copy, tone: 'text-slate-700' },
            ].map((tile) => (
              <article key={tile.label} className="card p-3.5">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400">{tile.label}</p>
                <p className={cn('mt-1.5 text-[22px] font-bold tabular-nums', tile.tone)}>{tile.value}</p>
              </article>
            ))}
          </div>

          <Card title="Field comparison matrix" bodyClassName="overflow-x-auto p-0">
            <table className="w-full min-w-[680px] border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70">
                  <th className="px-4 py-2.5 font-semibold text-slate-600">Field</th>
                  {selectedIds.map((id) => (
                    <th key={id} className="px-4 py-2.5 font-semibold text-slate-600">
                      {docById.get(id)?.name ?? id}
                    </th>
                  ))}
                  <th className="px-4 py-2.5 font-semibold text-slate-600">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.rows.map((row) => {
                  const meta = resultMeta[row.result];
                  return (
                    <tr key={row.fieldId}>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{row.label}</td>
                      {row.cells.map((cell) => (
                        <td key={cell.docId} className="px-4 py-2.5 text-slate-600">
                          {cell.value ?? <span className="italic text-slate-400">—</span>}
                        </td>
                      ))}
                      <td className="px-4 py-2.5">
                        <Badge className={meta.badge}>{meta.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>

          {result.duplicates.length > 0 && (
            <Card title="Pairwise similarity" bodyClassName="divide-y divide-slate-100 p-0">
              {result.duplicates.map((pair) => (
                <div key={pair.key} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[12px]">
                  <div>
                    <p className="font-semibold text-slate-800">
                      {docById.get(pair.firstId)?.name ?? pair.firstId} ↔{' '}
                      {docById.get(pair.secondId)?.name ?? pair.secondId}
                    </p>
                    <p className="text-[11px] text-slate-500">{pair.note}</p>
                  </div>
                  <Badge className={pair.verdict === 'near' ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}>
                    {pair.similarity}% · {pair.verdict}
                  </Badge>
                </div>
              ))}
            </Card>
          )}
        </>
      ) : null}
    </div>
  );
}
