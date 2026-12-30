import { useState } from 'react';
import { api } from '../lib/api';

export function CopyKey({ onError }: { onError: (e: Error) => void }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      const { token } = await api<{ token: string }>('/token');
      await navigator.clipboard.writeText(token);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      onError(e as Error);
    }
  };

  return (
    <button className="justify-self-start md:col-span-2" onClick={copy}>
      {copied ? 'API key copied' : 'Copy API key'}
    </button>
  );
}
