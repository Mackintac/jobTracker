#!/usr/bin/env node
// job-tracker CLI entry point.
// Fetches listings, diffs against the snapshot, prints changes, writes
// report.json for the web UI, and optionally POSTs the diff to a webhook.
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { writeFile } from "node:fs/promises";
import { runTracker } from "./src/tracker.js";

const ROOT = dirname(fileURLToPath(import.meta.url));
const COMPANIES_PATH = join(ROOT, "companies.json");
const SNAPSHOT_PATH = join(ROOT, "snapshot.json");
const REPORT_PATH = join(ROOT, "report.json");
// A copy lives next to the UI so `fetch('./report.json')` works when the page
// is opened directly via file:// (browsers block parent-directory fetches).
const UI_REPORT_PATH = join(ROOT, "ui", "report.json");

// --- tiny ANSI helpers (no dependency) -------------------------------------
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = (s) => c("1", s);
const dim = (s) => c("2", s);
const green = (s) => c("32", s);
const red = (s) => c("31", s);
const yellow = (s) => c("33", s);
const strike = (s) => (useColor ? `\x1b[9m\x1b[2m${s}\x1b[0m` : `~${s}~`);

function parseArgs(argv) {
  const args = { webhook: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--webhook") {
      args.webhook = argv[++i];
      if (!args.webhook) {
        console.error("Error: --webhook requires a URL argument.");
        process.exit(1);
      }
    }
  }
  return args;
}

function printResult(result) {
  const { companies, summary } = result;

  for (const co of companies) {
    if (co.error) {
      console.log(`\n${bold(co.name)} ${dim(`(${co.ats})`)}  ${yellow("⚠ fetch failed")}`);
      console.log(`  ${yellow(co.error)}`);
      continue;
    }

    const hasChanges = co.new.length > 0 || co.removed.length > 0;
    if (!hasChanges) continue;

    console.log(`\n${bold(co.name)} ${dim(`(${co.ats}, ${co.totalListings} listings)`)}`);
    for (const j of co.new) {
      console.log(`  ${green("+ NEW")}  ${j.title}`);
      console.log(`         ${dim([j.location, j.department].filter(Boolean).join(" · "))}`);
      if (j.url) console.log(`         ${dim(j.url)}`);
    }
    for (const j of co.removed) {
      console.log(`  ${red("- GONE")} ${strike(j.title)}`);
      if (j.location) console.log(`         ${dim(strike(j.location))}`);
    }
  }

  console.log("");
  if (summary.new === 0 && summary.removed === 0) {
    console.log(dim("No new listings found."));
  } else {
    console.log(
      bold(
        `${green(summary.new + " new")}, ${red(summary.removed + " removed")} across ${summary.companies} companies.`
      )
    );
  }
}

function buildReport(result) {
  return {
    generatedAt: new Date().toISOString(),
    summary: result.summary,
    companies: result.companies.map((co) => ({
      name: co.name,
      ats: co.ats,
      totalListings: co.totalListings,
      error: co.error || null,
      new: co.new,
      removed: co.removed,
      all: co.all,
    })),
  };
}

async function postWebhook(url, report) {
  const lines = [];
  for (const co of report.companies) {
    if (co.new.length === 0 && co.removed.length === 0) continue;
    lines.push(`*${co.name}* (${co.ats})`);
    for (const j of co.new) lines.push(`  🟢 NEW: ${j.title} — ${j.location || "?"}${j.url ? ` <${j.url}>` : ""}`);
    for (const j of co.removed) lines.push(`  🔴 GONE: ${j.title}`);
  }
  const headline =
    `job-tracker: ${report.summary.new} new, ${report.summary.removed} removed ` +
    `across ${report.summary.companies} companies`;
  const text = [headline, ...lines].join("\n");

  // Slack uses "text", Discord uses "content" — send both for compatibility.
  const body = JSON.stringify({ text, content: text, summary: report.summary });
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (!res.ok) {
      console.error(yellow(`Webhook POST failed: HTTP ${res.status} ${res.statusText}`));
    } else {
      console.log(dim("Webhook notified."));
    }
  } catch (err) {
    console.error(yellow(`Webhook POST error: ${err.message}`));
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  let result;
  try {
    result = await runTracker({
      companiesPath: COMPANIES_PATH,
      snapshotPath: SNAPSHOT_PATH,
    });
  } catch (err) {
    console.error(red(`Fatal: ${err.message}`));
    process.exit(1);
  }

  printResult(result);

  const report = buildReport(result);
  const reportJson = JSON.stringify(report, null, 2);
  await Promise.all([
    writeFile(REPORT_PATH, reportJson),
    writeFile(UI_REPORT_PATH, reportJson),
  ]);
  console.log(dim(`\nReport written to report.json — open ui/index.html to browse.`));

  const hasChanges = result.summary.new > 0 || result.summary.removed > 0;
  if (args.webhook && hasChanges) {
    await postWebhook(args.webhook, report);
  } else if (args.webhook) {
    console.log(dim("No changes — webhook not sent."));
  }
}

main();
