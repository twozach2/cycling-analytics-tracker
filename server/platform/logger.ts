// Structured JSON-lines logger with sensitive-field redaction.
// One line per event on stdout so any JSON log collector (or `npm start | node -e ...`)
// can parse the server and desktop logs without regexes.
type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_WEIGHT: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SENSITIVE_KEY = /(pass(word)?|secret|token|authorization|api_?key|client_?secret|refresh|credential)/i;

function isSensitiveKey(key: string) {
  return key === "code" || SENSITIVE_KEY.test(key);
}

export function redactValue(value: unknown, depth = 0): unknown {
  if (value == null || typeof value !== "object") return value;
  if (depth > 6) return "[truncated]";
  if (Array.isArray(value)) return value.map((entry) => redactValue(entry, depth + 1));
  const redacted: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    redacted[key] = isSensitiveKey(key) ? "[redacted]" : redactValue(entry, depth + 1);
  }
  return redacted;
}

export function scrubUrl(value: string): string {
  try {
    const url = new URL(value);
    for (const key of [...url.searchParams.keys()]) {
      if (isSensitiveKey(key)) url.searchParams.set(key, "[redacted]");
    }
    return url.toString();
  } catch {
    return value;
  }
}

type LogWrite = (line: string) => void;

export type Logger = {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
};

export type LoggerOptions = {
  write?: LogWrite;
  level?: LogLevel;
  now?: () => string;
};

function defaultWrite(line: string) {
  const output = globalThis.process?.stdout;
  if (output?.write) output.write(`${line}\n`);
  else console.log(line);
}

function envLevel(): LogLevel {
  const raw = globalThis.process?.env?.CYCLING_LOG_LEVEL?.trim().toLowerCase();
  return raw === "debug" || raw === "info" || raw === "warn" || raw === "error" ? raw : "info";
}

export function createLogger(bindings: Record<string, unknown> = {}, options: LoggerOptions = {}): Logger {
  const write = options.write ?? defaultWrite;
  const threshold = LEVEL_WEIGHT[options.level ?? envLevel()];
  const now = options.now ?? (() => new Date().toISOString());

  const emit = (level: LogLevel, message: string, fields?: Record<string, unknown>) => {
    if (LEVEL_WEIGHT[level] < threshold) return;
    const entry = {
      ts: now(),
      level,
      msg: message,
      ...(redactValue({ ...bindings, ...fields }) as Record<string, unknown>),
    };
    write(JSON.stringify(entry));
  };

  return {
    debug: (message, fields) => emit("debug", message, fields),
    info: (message, fields) => emit("info", message, fields),
    warn: (message, fields) => emit("warn", message, fields),
    error: (message, fields) => emit("error", message, fields),
    child: (extra) => createLogger({ ...bindings, ...extra }, options),
  };
}

export const logger = createLogger({ service: "cycling-analytics" });
