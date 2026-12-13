const byId = id => document.getElementById(id);

function escapeHTML(value) {
  const node = document.createElement("span");
  node.textContent = String(value ?? "");
  return node.innerHTML;
}

function percentile(sorted, p) {
  return sorted.length ? sorted[Math.ceil(sorted.length * p) - 1] : null;
}

function dayLabel(date) {
  return new Date(date).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

// Both pages use the same inclusive UTC calendar days, including today.
function dateFilter(days, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  const start = new Date(now - (days - 1) * 86400000).toISOString().slice(0, 10);
  return date => date <= today && (!days || date >= start);
}

function commitLink(sha) {
  const info = archive.commits?.[sha];
  const url = info?.pr_url || info?.commit_url;
  if (url?.startsWith("https://github.com/")) return url;
  if (/^[\w.-]+\/[\w.-]+$/.test(archive.repository) && /^[0-9a-f]{7,40}$/.test(sha)) {
    return `https://github.com/${archive.repository}/commit/${sha}`;
  }
  return null;
}

function summary(items) {
  byId("kpis").innerHTML = items.map(([label, value, note, tone = ""]) =>
    `<div class="kpi ${tone}"><div class="kpi-label">${escapeHTML(label)}</div>
      <div class="kpi-val">${escapeHTML(value)}</div>
      <div class="kpi-note">${escapeHTML(note)}</div></div>`
  ).join("");
}

function showResults(first, last, count) {
  byId("results").hidden = !first;
  byId("emptyState").hidden = !!first;
  byId("subtitle").textContent = first
    ? [first === last ? dayLabel(last) : dayLabel(first) + " – " + dayLabel(last), count].join("  ·  ")
    : "No matching data";
}

// Omit metrics without readings. Use the same headings for mobile rows.
function formatTables() {
  for (const table of document.querySelectorAll("table")) {
    const rows = [...table.tBodies[0].rows];
    for (const th of table.tHead.rows[0].cells) {
      const cells = rows.map(row => row.cells[th.cellIndex]);
      th.hidden = cells.every(cell => cell.textContent.trim() === "—");
      for (const cell of cells) {
        cell.dataset.label = th.textContent;
        cell.hidden = th.hidden;
      }
    }
  }
}

function refresh() {
  render();
  formatTables();
  wireAxiomLinks();
}

async function start(file, key) {
  try {
    const response = await fetch(file, { cache: "no-store" });
    if (!response.ok) throw new Error(response.status);
    archive = await response.json();
    if (!Array.isArray(archive[key])) throw new Error("Invalid archive");
    byId("updated").textContent = archive.updated_at
      ? "Updated " + new Date(archive.updated_at).toLocaleString("en-GB", {
          day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
        })
      : "Update time unknown";
    if (archive.updated_at) byId("updated").title = new Date(archive.updated_at).toString();
    init();
    const params = new URLSearchParams(location.search);
    const selects = [...document.querySelectorAll("select")];
    const ranges = [...document.querySelectorAll("[data-days]")];
    const toggle = byId("filterToggle");
    toggle.onclick = () => {
      toggle.setAttribute("aria-expanded", toggle.getAttribute("aria-expanded") !== "true");
    };
    function apply() {
      const query = new URLSearchParams();
      const activeFilters = byId("activeFilters");
      activeFilters.replaceChildren();
      for (const select of selects) {
        if (select.selectedIndex <= 0) continue;
        query.set(select.name, select.value);
        const chip = document.createElement("button");
        const label = select.selectedOptions[0].textContent;
        chip.textContent = label;
        chip.setAttribute("aria-label", "Remove filter " + label);
        chip.onclick = () => {
          select.selectedIndex = 0;
          apply();
          toggle.focus();
        };
        activeFilters.append(chip);
      }
      for (const button of ranges) {
        const active = Number(button.dataset.days) === selectedDays;
        button.setAttribute("aria-pressed", active);
        if (active && selectedDays !== 30) query.set("days", selectedDays);
      }
      byId("reset").hidden = !query.size;
      history.replaceState(null, "", location.pathname + (query.size ? "?" + query : ""));
      refresh();
    }
    for (const select of selects) {
      const value = params.get(select.name);
      if ([...select.options].some(option => option.value === value)) select.value = value;
      select.onchange = apply;
    }
    for (const button of ranges) {
      if (params.get("days") === button.dataset.days) selectedDays = Number(button.dataset.days);
      button.onclick = () => {
        selectedDays = Number(button.dataset.days);
        apply();
      };
    }
    byId("reset").onclick = byId("clear").onclick = () => {
      for (const select of selects) select.selectedIndex = 0;
      selectedDays = 30;
      apply();
    };
    apply();
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", refresh);
  } catch (error) {
    console.error(error);
    byId("results").hidden = true;
    byId("subtitle").textContent = "Could not display " + file;
    byId("emptyState").hidden = false;
    byId("emptyState").innerHTML = 'Check your connection and <a href="">try again</a>.';
  }
}

const AXIOM_ORG_ID = "vicky-chijwani-efhs";
function axiomQueryURL(apl, days = 30) {
  // Clamp to Axiom's 30-day free retention window.
  const clampedDays = Math.min(Math.max(days || 30, 1), 30);
  const end = new Date();
  const start = new Date(end);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - clampedDays + 1);
  const initForm = JSON.stringify({
    apl,
    maxBinAutoGroups: 15,
    queryOptions: {
      startTime: start.toISOString(),
      endTime: end.toISOString(),
    },
  });
  return `https://app.axiom.co/${AXIOM_ORG_ID}/query?initForm=${encodeURIComponent(initForm)}`;
}

function wireAxiomLinks() {
  const days = selectedDays > 0 ? Math.min(selectedDays, 30) : 30;
  document.querySelectorAll("a[data-axiom]").forEach((el) => {
    const apl = AXIOM_QUERIES[el.dataset.axiom];
    if (!apl) return;
    el.href = axiomQueryURL(apl, days);
    el.title = `Open in Axiom (last ${days}d): ${apl}`;
  });
}

// Input is chronological. Pool samples across builds and devices before taking percentiles.
function aggregateSeries(points, group = p => p.date) {
  const map = new Map();
  for (const p of points) {
    const key = group(p);
    if (!map.has(key)) {
      map.set(key, {
        date: p.date,
        commits: new Set(),
        lastDate: p.date,
        launchSources: 0,
        hitchSources: 0,
        launchSamples: [],
        hasMissingSamples: false,
        legacyLaunchP50: null,
        legacyLaunchP95: null,
        launchCount: 0,
        peakMem: [],
        avgSuspMem: [],
        fgCPUMS: 0,
        fgWallMS: 0,
        bgCPUMS: 0,
        bgWallMS: 0,
        totalHitchMS: 0,
        totalAnimationS: 0,
        hasHitchTotals: false,
        hasMissingHitchTotals: false,
        legacyHitch: null,
        hangs: 0,
        crashes: 0,
        exits: 0,
        backups: 0,
        backupErrors: 0,
        syncErrors: 0,
        dataMB: [],
      });
    }
    const b = map.get(key);
    b.commits.add(p.commit);
    b.lastDate = p.date;
    if (p.launch_samples_ms?.length || p.launch_count || p.launch_p50_ms != null || p.launch_p95_ms != null) {
      b.launchSources++;
    }
    if (p.launch_samples_ms?.length) {
      for (const sample of p.launch_samples_ms) {
        if (typeof sample === "number" && Number.isFinite(sample)) {
          b.launchSamples.push(sample);
          b.launchCount++;
        }
      }
    } else if ((p.launch_count || 0) > 0 || p.launch_p50_ms != null || p.launch_p95_ms != null) {
      b.hasMissingSamples = true;
      b.legacyLaunchP50 = p.launch_p50_ms ?? null;
      b.legacyLaunchP95 = p.launch_p95_ms ?? null;
      b.launchCount += p.launch_count || 0;
    }
    if (p.peak_memory_mb != null) b.peakMem.push(p.peak_memory_mb);
    if (p.avg_suspended_memory_mb != null) b.avgSuspMem.push(p.avg_suspended_memory_mb);
    b.fgCPUMS += p.fg_cpu_ms || 0;
    b.fgWallMS += p.fg_wall_ms || 0;
    b.bgCPUMS += p.bg_cpu_ms || 0;
    b.bgWallMS += p.bg_wall_ms || 0;
    if (p.total_hitch_ms != null && p.total_animation_s != null && p.total_animation_s > 0) {
      b.totalHitchMS += p.total_hitch_ms;
      b.totalAnimationS += p.total_animation_s;
      b.hasHitchTotals = true;
      b.hitchSources++;
    } else if (p.scroll_hitch_ms_per_s != null) {
      b.hasMissingHitchTotals = true;
      b.hitchSources++;
      b.legacyHitch = p.scroll_hitch_ms_per_s;
    }
    b.hangs += Math.max(p.hang_diagnostics || 0, p.mk_hang_count || 0);
    b.crashes += p.crash_diagnostics || 0;
    b.exits +=
      (p.abnormal_exits || 0) + (p.oom_exits || 0) +
      (p.watchdog_exits || 0) +
      (p.bg_cpu_limit_exits || 0) +
      (p.bg_task_timeout_exits || 0) +
      (p.locked_file_exits || 0);
    b.backups += p.backup_success_count || 0;
    b.backupErrors += p.backup_error_count || 0;
    b.syncErrors += p.sync_error_count || 0;
    if (p.data_file_mb != null) b.dataMB.push(p.data_file_mb);
  }

  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  const max = (arr) => (arr.length ? Math.max(...arr) : null);

  return Array.from(map.values())
    .map((b) => {
      const sortedSamples = b.launchSamples.sort((x, y) => x - y);
      let launchP50 = null;
      let launchP95 = null;
      if (!b.hasMissingSamples) {
        launchP50 = percentile(sortedSamples, 0.50);
        launchP95 = percentile(sortedSamples, 0.95);
      } else if (b.launchSources === 1) {
        launchP50 = b.legacyLaunchP50;
        launchP95 = b.legacyLaunchP95;
      }
      let hitch = null;
      if (b.hasHitchTotals && !b.hasMissingHitchTotals && b.totalAnimationS > 0) {
        hitch = b.totalHitchMS / b.totalAnimationS;
      } else if (b.hitchSources === 1 && b.legacyHitch != null) {
        hitch = b.legacyHitch;
      }
      return {
        date: b.date,
        lastDate: b.lastDate,
        commit: [...b.commits].sort().join(", "),
        launchSamples: sortedSamples,
        hasMissingSamples: b.hasMissingSamples,
        launchP50,
        launchP95,
        launchCount: b.launchCount,
        peakMem: max(b.peakMem),
        avgSuspMem: avg(b.avgSuspMem),
        fgCPUMS: b.fgWallMS || b.fgCPUMS ? b.fgCPUMS : null,
        bgCPUMS: b.bgWallMS || b.bgCPUMS ? b.bgCPUMS : null,



        hitch,
        hangs: b.hangs,
        crashes: b.crashes,
        exits: b.exits,
        backups: b.backups,
        errors: b.backupErrors + b.syncErrors,
        backupErrors: b.backupErrors,
        syncErrors: b.syncErrors,
        dataMB: max(b.dataMB),
      };
    });
}

function fmtDur(ms) {
  if (ms == null || Number.isNaN(ms)) return "—";
  const s = ms / 1000;
  if (s < 59.95) return s.toFixed(1) + "s";
  const seconds = Math.round(s);
  return Math.floor(seconds / 60) + "m " + String(seconds % 60).padStart(2, "0") + "s";
}

function rollingMedian(values, windowSize = 5) {
  return values.map((_, idx) => {
    const slice = values
      .slice(Math.max(0, idx - windowSize + 1), idx + 1)
      .filter((v) => v != null && Number.isFinite(v))
      .sort((a, b) => a - b);
    return slice.length >= 2 ? percentile(slice, 0.5) : null;
  });
}
