import { diffLines } from 'diff';

export function DiffView({ before, after }: { before: string; after: string }) {
  return (
    <pre className="max-h-96 overflow-auto rounded-lg border border-white/[0.10] bg-[#090909] py-2 font-mono text-[11px] leading-6 text-[#bdbdbd]">
      {diffLines(before, after).map((part, i) => (
        <div key={i} className={part.added
          ? 'border-l-2 border-emerald-400 bg-emerald-400/[0.14] px-3 text-emerald-100'
          : part.removed
            ? 'border-l-2 border-red-400 bg-red-400/[0.14] px-3 text-red-100'
            : 'border-l-2 border-transparent px-3 text-[#a5a5a5]'}>
          {part.value.replace(/\n$/, '').split('\n')
            .map((line) => `${part.added ? '+' : part.removed ? '-' : ' '} ${line}`).join('\n')}
        </div>
      ))}
    </pre>
  );
}
