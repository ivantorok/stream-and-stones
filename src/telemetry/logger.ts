// Simple telemetry logger emitting JSON lines to stdout or a file.

export interface TelemetryPayload {
  [key: string]: unknown;
}

/**
 * Emit a telemetry event as a JSON line.
 * Users can redirect stdout to a file and ship it to Elasticsearch/Logstash.
 */
export const logEvent = (event: string, payload: TelemetryPayload = {}): void => {
  const entry = {
    timestamp: new Date().toISOString(),
    event,
    ...payload,
  };
  // Write to stdout – can be piped to a file.
  console.log(JSON.stringify(entry));
};
