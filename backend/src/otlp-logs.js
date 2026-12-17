const severity = { info: 9, warn: 13, error: 17 };
const batchSize = 32;
const queueCapacity = 256;

function logRecord(event) {
  return {
    timeUnixNano: String(BigInt(Date.parse(event.timestamp)) * 1_000_000n),
    severityNumber: severity[event.level] ?? severity.info,
    severityText: event.level.toUpperCase(),
    body: { stringValue: JSON.stringify(event) },
  };
}

export function createOtlpLogExporter(endpoint = 'http://127.0.0.1:14318/v1/logs') {
  const queue = [];
  let sending = false;
  let unavailable = false;

  async function flush() {
    if (sending || queue.length === 0) return;
    sending = true;
    const batch = queue.slice(0, batchSize);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(2000),
        body: JSON.stringify({ resourceLogs: [{
          resource: { attributes: [{ key: 'service.name', value: { stringValue: 'videoteca-api' } }] },
          scopeLogs: [{ scope: { name: 'videoteca-api' }, logRecords: batch }],
        }] }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('OTLP HTTP ' + response.status);
      }
      const result = await response.json();
      queue.splice(0, batch.length);
      if (Number(result?.partialSuccess?.rejectedLogRecords ?? 0) > 0) {
        console.warn('El colector OTLP rechazó parte del lote de logs.');
      }
      unavailable = false;
    } catch {
      if (!unavailable) console.warn('Colector OTLP no disponible. Los eventos siguen en la consola.');
      unavailable = true;
    } finally {
      sending = false;
    }
  }

  setInterval(flush, 750).unref();

  return (event) => {
    if (queue.length < queueCapacity) queue.push(logRecord(event));
  };
}
