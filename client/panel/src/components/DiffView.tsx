import { diffLines } from 'diff';

export function DiffView({ before, after, compact = false }: { before: string; after: string; compact?: boolean }) {
  const parts = diffLines(before, after);
  const rows: { oldLine: number | null; newLine: number | null; value: string; type: 'added' | 'removed' | 'same' }[] = [];
  let oldLine = 1;
  let newLine = 1;

  for (const part of parts) {
    const lines = part.value.replace(/\n$/, '').split('\n');
    for (const value of lines) {
      if (part.added) rows.push({ oldLine: null, newLine: newLine++, value, type: 'added' });
      else if (part.removed) rows.push({ oldLine: oldLine++, newLine: null, value, type: 'removed' });
      else rows.push({ oldLine: oldLine++, newLine: newLine++, value, type: 'same' });
    }
  }

  const visible = compact
    ? rows.filter((row, i) => row.type !== 'same' || rows.slice(Math.max(0, i - 3), Math.min(rows.length, i + 4)).some((near) => near.type !== 'same'))
    : rows;

  return (
    <pre className="max-h-96 overflow-auto rounded-lg border border-white/[0.10] bg-[#090909] py-2 font-mono text-[11px] leading-6 text-[#bdbdbd]">
      <div className="min-w-max">
        {visible.map((row, i) => (
        <div key={i} className={`w-full min-w-max ${row.type === 'added'
          ? 'border-l-2 border-emerald-400 bg-emerald-400/[0.14] text-emerald-100'
          : row.type === 'removed'
            ? 'border-l-2 border-red-400 bg-red-400/[0.14] text-red-100'
            : 'border-l-2 border-transparent text-[#a5a5a5]'}`}>
          <span className="inline-block w-12 select-none pr-2 text-right text-[#666]">{row.oldLine ?? ''}</span>
          <span className="inline-block w-12 select-none pr-2 text-right text-[#666]">{row.newLine ?? ''}</span>
          <span className="inline-block w-4 select-none">{row.type === 'added' ? '+' : row.type === 'removed' ? '-' : ' '}</span>
          <span>{row.value}</span>
        </div>
        ))}
      </div>
    </pre>
  );
}
