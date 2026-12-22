const maxScriptBytes = 128 * 1024
const maxRunMs = 10_000
const maxOutputCharacters = 256 * 1024

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function runJavaScriptInWorker(source: string): Promise<string> {
  if (new Blob([source]).size > maxScriptBytes) {
    return Promise.reject(new Error('JavaScript source must be no larger than 128 KiB.'))
  }
  const workerSource = `
const report = self.postMessage.bind(self);
const lines = [];
const limit = ${maxOutputCharacters};
const render = value => {
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value) ?? String(value); }
  catch { return String(value); }
};
let outputLength = 0;
const write = (...values) => {
  if (outputLength >= limit) return;
  const line = values.map(render).join(' ');
  const retained = line.slice(0, limit - outputLength);
  lines.push(retained);
  outputLength += retained.length + 1;
};
self.fetch = undefined;
self.XMLHttpRequest = undefined;
self.WebSocket = undefined;
self.EventSource = undefined;
self.importScripts = undefined;
self.console = Object.freeze({ log: write, info: write, warn: write, error: write });
const runUserCode = async () => {
${source}
};
runUserCode().then(
  () => report({ type: 'result', ok: true, output: lines.join('\\n').slice(0, limit) }),
  error => report({ type: 'result', ok: false, error: String(error && error.stack || error).slice(0, limit) }),
);
`
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
  const worker = new Worker(url)

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      worker.terminate()
      URL.revokeObjectURL(url)
    }
    const timer = window.setTimeout(() => {
      cleanup()
      reject(new Error('JavaScript stopped after the 10-second execution limit.'))
    }, maxRunMs)

    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (!isRecord(event.data) || event.data.type !== 'result') return
      window.clearTimeout(timer)
      cleanup()
      if (event.data.ok === true && typeof event.data.output === 'string') {
        resolve(event.data.output.slice(0, maxOutputCharacters) || 'The code completed with no output.')
      } else {
        reject(new Error(typeof event.data.error === 'string' ? event.data.error : 'JavaScript execution failed.'))
      }
    }

    worker.onerror = event => {
      window.clearTimeout(timer)
      cleanup()
      reject(new Error(event.message || 'The JavaScript code could not be run.'))
    }
  })
}
