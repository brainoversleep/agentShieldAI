/** Minimal, bounded Server-Sent Events reader and a partial-JSON string peeker. */

export interface SseEvent {
  event: string;
  data: string;
}

/**
 * Parses an SSE byte stream. Total bytes are capped so a misbehaving or
 * hostile endpoint can't grow memory without bound.
 */
export async function* readSse(body: ReadableStream<Uint8Array>, maxBytes = 1_000_000): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let pendingCR = false; // a \r at a chunk end may be the first half of \r\n
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) throw new Error('Response stream exceeded the size limit');
      let text: string = (pendingCR ? '\r' : '') + decoder.decode(value, { stream: true });
      pendingCR = text.endsWith('\r');
      if (pendingCR) text = text.slice(0, -1);
      buf += text.replace(/\r\n?/g, '\n');
      let idx: number;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const ev = parseBlock(block);
        if (ev) yield ev;
      }
    }
    buf += ((pendingCR ? '\r' : '') + decoder.decode()).replace(/\r\n?/g, '\n');
    const ev = parseBlock(buf.trim());
    if (ev) yield ev;
  } finally {
    reader.releaseLock();
  }
}

function parseBlock(block: string): SseEvent | null {
  if (!block) return null;
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue;
    const i = line.indexOf(':');
    const field = i < 0 ? line : line.slice(0, i);
    const val = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '');
    if (field === 'event') event = val;
    else if (field === 'data') data.push(val);
  }
  return data.length ? { event, data: data.join('\n') } : null;
}

/**
 * Reads the (possibly incomplete) value of a top-level string property from a
 * partial JSON document, so the UI can show `summary` while it streams.
 * Returns null until the property's opening quote has arrived.
 */
export function peekJsonString(partial: string, key: string): string | null {
  const m = new RegExp(`"${key}"\\s*:\\s*"`).exec(partial);
  if (!m) return null;
  let out = '';
  for (let i = m.index + m[0].length; i < partial.length; i++) {
    const ch = partial[i]!;
    if (ch === '"') return out;
    if (ch !== '\\') { out += ch; continue; }
    const nx = partial[i + 1];
    if (nx === undefined) return out;
    if (nx === 'u') {
      const hex = partial.slice(i + 2, i + 6);
      if (hex.length < 4) return out;
      const code = Number.parseInt(hex, 16);
      if (Number.isFinite(code)) out += String.fromCharCode(code);
      i += 5;
      continue;
    }
    out += ({ n: '\n', t: '\t', r: '', b: '', f: '' } as Record<string, string>)[nx] ?? nx;
    i += 1;
  }
  return out;
}
