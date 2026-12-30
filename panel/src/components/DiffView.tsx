import { diffLines } from 'diff';

export function DiffView({ before, after }: { before: string; after: string }) {
  return (
    <pre className="max-h-96 overflow-auto text-xs leading-5">
      {diffLines(before, after).map((part, i) => (
        <div key={i} className={part.added ? 'bg-emerald-500/20' : part.removed ? 'bg-red-500/20' : ''}>
          {part.value.replace(/\n$/, '').split('\n')
            .map((line) => `${part.added ? '+' : part.removed ? '-' : ' '} ${line}`).join('\n')}
        </div>
      ))}
    </pre>
  );
}
