// Tracker core: load config, fetch all companies concurrently, filter to
// software roles, diff against the saved snapshot, persist, and return a
// structured result.
import { readFile, writeFile } from "node:fs/promises";
import { fetchJobs as greenhouse } from "./ats/greenhouse.js";
import { fetchJobs as lever } from "./ats/lever.js";
import { fetchJobs as ashby } from "./ats/ashby.js";
import { fetchJobs as workday } from "./ats/workday.js";

// Dispatch fetcher by ATS name.
const FETCHERS = { greenhouse, lever, ashby, workday };

// Default keyword list used to decide whether a role is "software-related".
// Matched (case-insensitive substring) against both title and department.
// Overridable via a top-level "keywords" array in companies.json.
export const DEFAULT_SOFTWARE_KEYWORDS = [
  "software",
  "engineer",
  "developer",
  "backend",
  "back end",
  "back-end",
  "frontend",
  "front end",
  "front-end",
  "full stack",
  "fullstack",
  "full-stack",
  "sde",
  "swe",
  "programmer",
  "mobile",
  "ios",
  "android",
  "devops",
  "platform",
  "infrastructure",
  "systems",
  "embedded",
  "cloud",
  "sre",
  "site reliability",
  "web developer",
  "api",
  "qa engineer",
  "test engineer",
];

/**
 * Load companies.json. Accepts either:
 *   - a plain array of company objects, or
 *   - an object { keywords?: string[], companies: [...] }
 * Returns { companies, keywords } with keywords defaulting to the built-in list.
 */
export async function loadConfig(path) {
  let raw;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    throw new Error(`Could not read config file "${path}": ${err.message}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in "${path}": ${err.message}`);
  }

  let companies;
  let keywords;
  if (Array.isArray(parsed)) {
    companies = parsed;
    keywords = DEFAULT_SOFTWARE_KEYWORDS;
  } else if (parsed && Array.isArray(parsed.companies)) {
    companies = parsed.companies;
    keywords =
      Array.isArray(parsed.keywords) && parsed.keywords.length > 0
        ? parsed.keywords
        : DEFAULT_SOFTWARE_KEYWORDS;
  } else {
    throw new Error(
      `Config "${path}" must be an array of companies or an object with a "companies" array.`
    );
  }

  if (companies.length === 0) {
    throw new Error(`Config "${path}" contains no companies.`);
  }
  return { companies, keywords: keywords.map((k) => String(k).toLowerCase()) };
}

/**
 * Build a single case-insensitive regex that matches any keyword on word
 * boundaries. Word boundaries avoid substring false positives such as "api"
 * inside "therapist" or "systems" inside "ecosystems", while still allowing
 * multi-word phrases like "full stack".
 */
export function compileKeywordMatcher(keywords) {
  const escaped = keywords
    .map((kw) => String(kw).trim())
    .filter(Boolean)
    .map((kw) => kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`\\b(?:${escaped.join("|")})\\b`, "i");
}

/** True if any keyword appears (on a word boundary) in the title or department. */
export function isSoftwareRole(job, matcher) {
  const haystack = `${job.title || ""} ${job.department || ""}`;
  return matcher.test(haystack);
}

/** Load the previous snapshot, or an empty object if none exists yet. */
export async function loadSnapshot(path) {
  try {
    const raw = await readFile(path, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === "ENOENT") return {};
    throw new Error(`Invalid snapshot "${path}": ${err.message}`);
  }
}

/**
 * Run the tracker end-to-end.
 * @returns {Promise<{companies: Array, summary: {new:number, removed:number, companies:number}}>}
 */
export async function runTracker({ companiesPath, snapshotPath }) {
  const { companies, keywords } = await loadConfig(companiesPath);
  const snapshot = await loadSnapshot(snapshotPath);
  const matcher = compileKeywordMatcher(keywords);

  // Fetch every company concurrently; never let one failure abort the run.
  const settled = await Promise.allSettled(
    companies.map((c) => fetchCompany(c, matcher))
  );

  const results = [];
  const nextSnapshot = { ...snapshot };
  let totalNew = 0;
  let totalRemoved = 0;

  settled.forEach((outcome, i) => {
    const company = companies[i];
    if (outcome.status === "rejected") {
      // Keep the company's previous snapshot untouched on failure.
      results.push({
        name: company.name,
        ats: company.ats,
        all: [],
        new: [],
        removed: [],
        totalListings: 0,
        error: outcome.reason?.message || String(outcome.reason),
      });
      return;
    }

    const jobs = outcome.value; // already filtered to software roles
    const prevJobs = Array.isArray(snapshot[company.name]?.jobs)
      ? snapshot[company.name].jobs
      : [];
    const prevIds = new Set(prevJobs.map((j) => j.id));
    const currIds = new Set(jobs.map((j) => j.id));

    const newJobs = jobs.filter((j) => !prevIds.has(j.id));
    const removedJobs = prevJobs.filter((j) => !currIds.has(j.id));

    totalNew += newJobs.length;
    totalRemoved += removedJobs.length;

    nextSnapshot[company.name] = { ats: company.ats, jobs };

    results.push({
      name: company.name,
      ats: company.ats,
      all: jobs,
      new: newJobs,
      removed: removedJobs,
      totalListings: jobs.length,
    });
  });

  await writeFile(snapshotPath, JSON.stringify(nextSnapshot, null, 2));

  return {
    companies: results,
    summary: { new: totalNew, removed: totalRemoved, companies: companies.length },
  };
}

async function fetchCompany(company, matcher) {
  const { name, ats, slug } = company;
  if (!name) throw new Error(`Company entry missing "name".`);
  const fetcher = FETCHERS[String(ats).toLowerCase()];
  if (!fetcher) {
    throw new Error(
      `Unknown ATS "${ats}" for "${name}". Use one of: ${Object.keys(FETCHERS).join(", ")}.`
    );
  }
  if (!slug) throw new Error(`Company "${name}" missing "slug".`);

  const jobs = await fetcher(slug, company);
  return jobs.filter((j) => isSoftwareRole(j, matcher));
}
