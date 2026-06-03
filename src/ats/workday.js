// Workday fetcher — best-effort.
//
// Workday hosts vary per company by "datacenter" number (wd1..wd5) and by
// career-site path, so there is no single canonical URL. We probe the common
// datacenter numbers and use the first that responds. Most boards also require
// a career-site path segment. Pin the values in companies.json to make the
// fetch reliable and skip probing:
//
//   {
//     "name": "Red Hat", "ats": "workday", "slug": "redhat",
//     "workdayId": "redhat",   // tenant (path segment); defaults to slug
//     "site": "Jobs",          // career-site path segment (usually required)
//     "wdNum": 5                // datacenter number; skips wd1..wd5 probing
//   }
//
// API: POST https://{tenant}.wd{n}.myworkdayjobs.com/wday/cxs/{tenant}[/{site}]/jobs
import { fetchJson, str } from "../http.js";

const MAX_WD = 5;
const PAGE_SIZE = 20;
const MAX_JOBS = 1000; // safety cap so we never paginate forever

export async function fetchJobs(slug, options = {}) {
  const tenant = options.workdayId || slug;
  const site = options.site ? String(options.site) : "";
  const sitePart = site ? `/${encodeURIComponent(site)}` : "";

  // If wdNum is pinned, only try that one; otherwise probe wd1..wd5.
  const candidates = options.wdNum
    ? [Number(options.wdNum)]
    : Array.from({ length: MAX_WD }, (_, i) => i + 1);

  const errors = [];
  for (const n of candidates) {
    const host = `${tenant}.wd${n}.myworkdayjobs.com`;
    const url = `https://${host}/wday/cxs/${encodeURIComponent(tenant)}${sitePart}/jobs`;
    try {
      return await fetchAllPages(url, host, site);
    } catch (err) {
      errors.push(`wd${n}: ${err.message}`);
    }
  }

  const tried = options.wdNum ? `wd${options.wdNum}` : `wd1..wd${MAX_WD}`;
  throw new Error(
    `Workday fetch failed for "${slug}" (tried ${tried}). ` +
      `Set "wdNum" and/or "site" in companies.json. Details: ${errors.join("; ")}`
  );
}

async function fetchAllPages(url, host, site) {
  const out = [];
  let offset = 0;
  let total = Infinity;

  while (offset < total && out.length < MAX_JOBS) {
    const data = await fetchJson(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appliedFacets: {}, limit: PAGE_SIZE, offset, searchText: "" }),
    });
    const postings = Array.isArray(data?.jobPostings) ? data.jobPostings : [];
    total = Number.isFinite(data?.total) ? data.total : postings.length;
    if (postings.length === 0) break;
    for (const p of postings) out.push(normalize(p, host, site));
    offset += PAGE_SIZE;
  }
  return out;
}

function normalize(p, host, site) {
  const externalPath = str(p.externalPath);
  const sitePrefix = site ? `/${encodeURIComponent(site)}` : "";
  const url = externalPath
    ? `https://${host}/en-US${sitePrefix}${externalPath}`
    : "";
  return {
    id: str(p.bulletFields?.[0] || externalPath),
    title: str(p.title),
    location: str(p.locationsText),
    url,
    department: "", // Workday CXS list view does not expose department reliably.
    postedAt: str(p.postedOn || ""),
  };
}
