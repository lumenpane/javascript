import { safeJson } from './exception.js';
import type { Breadcrumb, CapturedEvent, Level } from './types.js';

/** The ingest keeps up to 32 KB (UTF-8) of breadcrumbs JSON; stay under it, dropping the oldest. */
const MAX_BREADCRUMBS_JSON = 30 * 1024;

function breadcrumbsJson(crumbs: readonly Breadcrumb[]): string | null {
  let from = 0;
  while (from < crumbs.length) {
    const json = JSON.stringify(crumbs.slice(from));
    if (new TextEncoder().encode(json).length <= MAX_BREADCRUMBS_JSON) return json;
    from += Math.max(1, Math.ceil((crumbs.length - from) / 4));
  }
  return null;
}

/** OTLP JSON `AnyValue`, the subset the SDK writes. */
type AnyValue = { stringValue: string } | { arrayValue: { values: { stringValue: string }[] } };
interface KeyValue {
  key: string;
  value: AnyValue;
}

const SEVERITY: Record<Level, { number: number; text: string }> = {
  fatal: { number: 21, text: 'FATAL' },
  error: { number: 17, text: 'ERROR' },
  warning: { number: 13, text: 'WARN' },
  info: { number: 9, text: 'INFO' },
};

const str = (key: string, value: string): KeyValue => ({ key, value: { stringValue: value } });

/** Attributes for one event, per the wire contract (CONTRACT.md). */
function attributes(event: CapturedEvent): KeyValue[] {
  const attrs = [str('exception.type', event.type), str('exception.message', event.message)];
  if (event.stacktrace) attrs.push(str('exception.stacktrace', event.stacktrace));
  if (event.user?.id) attrs.push(str('user.id', event.user.id));
  if (event.user?.email) attrs.push(str('user.email', event.user.email));
  if (event.user?.username) attrs.push(str('user.name', event.user.username));
  for (const [k, v] of Object.entries(event.tags)) {
    // Reserved prefixes would collide with the contract's own attributes.
    if (!k.startsWith('exception.') && !k.startsWith('lumenpane.')) attrs.push(str(k, v));
  }
  for (const [k, v] of Object.entries(event.extra)) {
    attrs.push(str(`lumenpane.extra.${k}`, typeof v === 'string' ? v : safeJson(v)));
  }
  if (event.fingerprint?.length) {
    attrs.push({
      key: 'lumenpane.fingerprint',
      value: { arrayValue: { values: event.fingerprint.map((stringValue) => ({ stringValue })) } },
    });
  }
  const crumbs = event.breadcrumbs?.length ? breadcrumbsJson(event.breadcrumbs) : null;
  if (crumbs) attrs.push(str('lumenpane.breadcrumbs', crumbs));
  attrs.push(str('lumenpane.event_id', event.eventId));
  return attrs;
}

/** An OTLP/HTTP JSON `ExportLogsServiceRequest` carrying the events as exception log records. */
export function toLogsRequest(
  resource: Record<string, string>,
  scope: { name: string; version: string },
  events: readonly CapturedEvent[],
): unknown {
  return {
    resourceLogs: [
      {
        resource: { attributes: Object.entries(resource).map(([k, v]) => str(k, v)) },
        scopeLogs: [
          {
            scope,
            logRecords: events.map((e) => ({
              timeUnixNano: (BigInt(e.timestamp) * 1_000_000n).toString(),
              severityNumber: SEVERITY[e.level].number,
              severityText: SEVERITY[e.level].text,
              body: { stringValue: e.message },
              attributes: attributes(e),
            })),
          },
        ],
      },
    ],
  };
}
