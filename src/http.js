// Small fetch helpers shared by the ATS fetchers.
// Uses the global fetch (Node >= 18). No external dependencies.

const DEFAULT_TIMEOUT_MS = 15000;
const USER_AGENT =
  "job-tracker/1.0 (+https://github.com/Mackintac/jobTracker)";

/**
 * Fetch a URL and parse the JSON body. Throws a clear Error on network
 * failure, timeout, or non-2xx status.
 */
export async function fetchJson(url, { method = "GET", body, headers = {}, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method,
      body,
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
        ...headers,
      },
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Request timed out after ${timeoutMs}ms: ${url}`);
    }
    throw new Error(`Network error fetching ${url}: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText} from ${url}`);
  }

  try {
    return await res.json();
  } catch (err) {
    throw new Error(`Invalid JSON from ${url}: ${err.message}`);
  }
}

/** Convert any value to a non-empty trimmed string, or "" when missing. */
export function str(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}
