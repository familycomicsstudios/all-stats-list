const DEFAULT_USER_ID = "1d7e233b-9a0c-44fa-aa40-3080d0d510b2";
const CORS_PROXY = "https://cloudflare-cors-anywhere.themadpunter10.workers.dev";
const PLAYER_ENDPOINT = (userId) => `https://aml-api-eta.vercel.app/player/${userId}/records/skillValue`;
const LEVELS_ENDPOINT = "https://aml-api-eta.vercel.app/levels/ml/page/all/";
const proxiedUrl = (targetUrl) => `${CORS_PROXY.replace(/\/$/, "")}/?${encodeURIComponent(targetUrl)}`;

const app = document.querySelector("#app");
const statusCard = document.querySelector("#statusCard");
const summaryGrid = document.querySelector("#summaryGrid");
const chartCard = document.querySelector("#chartCard");
const tableCard = document.querySelector("#tableCard");
const chart = document.querySelector("#chart");
const chartMeta = document.querySelector("#chartMeta");
const legend = document.querySelector("#legend");
const chartWrap = document.querySelector(".chart-wrap");
const chartTooltip = document.querySelector("#chartTooltip");
const recentList = document.querySelector("#recentList");
const userIdInput = document.querySelector("#userId");
const reloadButton = document.querySelector("#reloadBtn");
const toggleRng = document.querySelector("#toggleRng");
const toggleSkill = document.querySelector("#toggleSkill");
const toggleTotal = document.querySelector("#toggleTotal");
const rangeStart = document.querySelector("#rangeStart");
const rangeEnd = document.querySelector("#rangeEnd");
const rangeLabel = document.querySelector("#rangeLabel");
const initialUserId = new URLSearchParams(window.location.search).get("user")?.trim() || DEFAULT_USER_ID;

const palette = {
  rng: getComputedStyle(document.documentElement).getPropertyValue("--accent-rng").trim() || "#4de1c1",
  skill: getComputedStyle(document.documentElement).getPropertyValue("--accent-skill").trim() || "#79a6ff",
  total: getComputedStyle(document.documentElement).getPropertyValue("--accent-total").trim() || "#ffd166",
};

userIdInput.value = initialUserId;
reloadButton.addEventListener("click", () => loadProfile(userIdInput.value.trim() || DEFAULT_USER_ID));
userIdInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    loadProfile(userIdInput.value.trim() || DEFAULT_USER_ID);
  }
});

[toggleRng, toggleSkill, toggleTotal].forEach((input) => {
  input.addEventListener("change", () => {
    if (window.__currentProfile) {
      renderChart(window.__currentProfile);
    }
  });
});

[rangeStart, rangeEnd].forEach((input) => {
  input.addEventListener("input", () => {
    if (window.__currentProfile) {
      syncRangeControls(window.__currentProfile.records.length);
      renderChart(window.__currentProfile);
    }
  });
});

window.addEventListener("resize", () => {
  if (chart.dataset.rendered === "true" && window.__currentProfile) {
    renderChart(window.__currentProfile);
  }
});

loadProfile(initialUserId);

async function loadProfile(userId) {
  setLoadingState();

  try {
    const [recordsResponse, levelsResponse] = await Promise.all([
      fetch(proxiedUrl(PLAYER_ENDPOINT(userId))),
      fetch(proxiedUrl(LEVELS_ENDPOINT)),
    ]);

    if (!recordsResponse.ok) {
      throw new Error(`Player records request failed (${recordsResponse.status})`);
    }

    if (!levelsResponse.ok) {
      throw new Error(`Level catalog request failed (${levelsResponse.status})`);
    }

    const [recordsData, levelsData] = await Promise.all([
      recordsResponse.json(),
      levelsResponse.json(),
    ]);

    const profile = buildProfile(recordsData, levelsData, userId);
    window.__currentProfile = profile;
    renderProfile(profile);
  } catch (error) {
    renderError(error);
  }
}

function buildProfile(recordsData, levelsData, userId) {
  const records = Array.isArray(recordsData) ? recordsData.slice() : [];
  const levelsArray = Array.isArray(levelsData) ? levelsData : levelsData?.data ?? [];
  const levelsById = new Map(levelsArray.map((level) => [Number(level.id), level]));

  const completedRecords = records
    .filter((record) => Number(record?.progress) >= 100)
    .map((record) => {
      const levelId = Number(record.levelid);
      const level = levelsById.get(levelId) ?? record.levels ?? null;
      return {
        userId: record.userid ?? userId,
        levelId,
        timestamp: Number(record.timestamp) || 0,
        date: new Date(Number(record.timestamp) || 0),
        rngValue: Number(record.rngValue) || 0,
        skillValue: Number(record.skillValue) || 0,
        totalValue: (Number(record.rngValue) || 0) + (Number(record.skillValue) || 0),
        videoLink: record.videoLink ?? "",
        comment: record.comment ?? "",
        isChecked: Boolean(record.isChecked),
        modeName: level?.name ?? record.levels?.name ?? `Level ${levelId}`,
        gameName: level?.game ?? record.levels?.game ?? "Unknown game",
        top: level?.top ?? record.levels?.top ?? null,
      };
    })
    .filter((record) => record.timestamp > 0)
    .sort((left, right) => left.timestamp - right.timestamp || left.levelId - right.levelId);

  const enriched = completedRecords.reduce((accumulator, record, index) => {
    const previous = accumulator.at(-1);
    accumulator.push({
      ...record,
      index,
      step: index + 1,
      cumulativeRng: (previous?.cumulativeRng ?? 0) + record.rngValue,
      cumulativeSkill: (previous?.cumulativeSkill ?? 0) + record.skillValue,
      cumulativeTotal: (previous?.cumulativeTotal ?? 0) + record.totalValue,
    });
    return accumulator;
  }, []);

  return {
    userId,
    records: enriched,
    totals: {
      count: enriched.length,
      cumulativeRng: lastValue(enriched, "cumulativeRng"),
      cumulativeSkill: lastValue(enriched, "cumulativeSkill"),
      cumulativeTotal: lastValue(enriched, "cumulativeTotal"),
      bestRng: maxValue(enriched, "rngValue"),
      bestSkill: maxValue(enriched, "skillValue"),
      firstDate: enriched[0]?.date ?? null,
      lastDate: enriched.at(-1)?.date ?? null,
    },
  };
}

function lastValue(records, key) {
  return records.length ? Number(records.at(-1)?.[key]) || 0 : 0;
}

function maxValue(records, key) {
  return records.reduce((max, record) => Math.max(max, Number(record[key]) || 0), 0);
}

function setLoadingState() {
  statusCard.classList.remove("hidden");
  chartCard.classList.add("hidden");
  tableCard.classList.add("hidden");
  summaryGrid.innerHTML = "";
  statusCard.innerHTML = `
    <div class="skeleton-line long"></div>
    <div class="skeleton-line medium"></div>
    <div class="skeleton-line short"></div>
  `;
}

function renderError(error) {
  summaryGrid.innerHTML = "";
  chartCard.classList.add("hidden");
  tableCard.classList.add("hidden");
  statusCard.classList.remove("hidden");
  statusCard.innerHTML = `
    <p class="state-message error">Unable to load profile data.</p>
    <p class="state-message">${escapeHtml(error?.message || "Unknown error")}</p>
  `;
}

function renderProfile(profile) {
  const { records, totals, userId } = profile;

  statusCard.classList.add("hidden");
  chartCard.classList.toggle("hidden", records.length === 0);
  tableCard.classList.toggle("hidden", records.length === 0);
  syncRangeControls(records.length);

  summaryGrid.innerHTML = [
    summaryCard("Completed modes", formatNumber(totals.count), `User ${escapeHtml(userId)}`),
    summaryCard("Cumulative RNG", formatNumber(totals.cumulativeRng), `Best single completion: ${formatNumber(totals.bestRng)}`),
    summaryCard("Cumulative Skill", formatNumber(totals.cumulativeSkill), `Best single completion: ${formatNumber(totals.bestSkill)}`),
    summaryCard("Cumulative Total", formatNumber(totals.cumulativeTotal), `${formatDate(totals.firstDate)} → ${formatDate(totals.lastDate)}`),
  ].join("");

  if (records.length === 0) {
    statusCard.classList.remove("hidden");
    statusCard.innerHTML = `
      <p class="state-message">No completed records were returned for this player ID.</p>
      <p class="state-message">The graph needs at least one completion to render.</p>
    `;
    return;
  }

  chartMeta.textContent = `${records.length} completions sorted by timestamp ascending`;
  renderLegend();
  renderChart(profile);
  renderCompletionList(records);
}

function syncRangeControls(recordCount) {
  const maxIndex = Math.max(recordCount - 1, 0);
  rangeStart.max = String(maxIndex);
  rangeEnd.max = String(maxIndex);

  if (!rangeStart.value || Number(rangeStart.value) > maxIndex) {
    rangeStart.value = "0";
  }

  if (!rangeEnd.value || Number(rangeEnd.value) > maxIndex) {
    rangeEnd.value = String(maxIndex);
  }

  const startValue = Number(rangeStart.value) || 0;
  const endValue = Number(rangeEnd.value) || maxIndex;

  if (startValue > endValue) {
    rangeStart.value = String(endValue);
  }

  updateRangeLabel(recordCount);
}

function updateRangeLabel(recordCount) {
  const maxIndex = Math.max(recordCount - 1, 0);
  const startValue = Math.min(Number(rangeStart.value) || 0, maxIndex);
  const endValue = Math.min(Number(rangeEnd.value) || maxIndex, maxIndex);
  const normalizedStart = Math.min(startValue, endValue);
  const normalizedEnd = Math.max(startValue, endValue);

  rangeLabel.textContent = normalizedStart === 0 && normalizedEnd === maxIndex
    ? "All completions"
    : `${normalizedStart + 1} to ${normalizedEnd + 1}`;
}

function summaryCard(label, value, sub) {
  return `
    <article class="summary-card card">
      <div class="label">${escapeHtml(label)}</div>
      <div class="value">${escapeHtml(value)}</div>
      <div class="sub">${escapeHtml(sub)}</div>
    </article>
  `;
}

function renderLegend() {
  legend.innerHTML = [
    legendItem("RNG", palette.rng),
    legendItem("Skill", palette.skill),
    legendItem("Total", palette.total),
  ].join("");
}

function legendItem(label, color) {
  return `
    <div class="legend-item">
      <span class="swatch" style="background:${color}"></span>
      <span>${escapeHtml(label)}</span>
    </div>
  `;
}

function renderChart(profile) {
  const { records } = profile;
  chart.innerHTML = "";
  chart.dataset.rendered = "true";

  const [startIndex, endIndex] = getSelectedRange(records.length);
  const displayRecords = records.slice(startIndex, endIndex + 1);
  updateRangeLabel(records.length);

  const showRng = toggleRng.checked;
  const showSkill = toggleSkill.checked;
  const showTotal = toggleTotal.checked;
  const visibleSeries = [showRng, showSkill, showTotal].filter(Boolean).length;

  if (visibleSeries === 0) {
    chart.appendChild(makeSvgElement("text", {
      x: 600,
      y: 310,
      textAnchor: "middle",
      fill: "#dbe7ff",
      fontSize: 20,
    }, [document.createTextNode("Enable at least one series") ]));
    return;
  }

  const width = 1200;
  const height = 620;
  const padding = { top: 54, right: 54, bottom: 72, left: 78 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const maxValue = Math.max(
    ...displayRecords.map((record) => Math.max(
      showRng ? record.cumulativeRng : 0,
      showSkill ? record.cumulativeSkill : 0,
      showTotal ? record.cumulativeTotal : 0,
    )),
    1,
  );

  const xForIndex = (index) => {
    if (displayRecords.length === 1) {
      return padding.left + plotWidth / 2;
    }

    return padding.left + (index / (displayRecords.length - 1)) * plotWidth;
  };

  const yForValue = (value) => padding.top + (1 - value / maxValue) * plotHeight;

  const series = {
    rng: showRng ? displayRecords.map((record, index) => [xForIndex(index), yForValue(record.cumulativeRng)]) : [],
    skill: showSkill ? displayRecords.map((record, index) => [xForIndex(index), yForValue(record.cumulativeSkill)]) : [],
    total: showTotal ? displayRecords.map((record, index) => [xForIndex(index), yForValue(record.cumulativeTotal)]) : [],
  };

  chart.appendChild(makeSvgElement("defs", {}, [
    gradientDef("rngGlow", palette.rng),
    gradientDef("skillGlow", palette.skill),
    gradientDef("totalGlow", palette.total),
  ]));

  chart.appendChild(svgLine({ x1: padding.left, y1: padding.top, x2: padding.left, y2: height - padding.bottom, stroke: "rgba(255,255,255,0.16)", width: 1.6 }));
  chart.appendChild(svgLine({ x1: padding.left, y1: height - padding.bottom, x2: width - padding.right, y2: height - padding.bottom, stroke: "rgba(255,255,255,0.16)", width: 1.6 }));

  [0, 0.25, 0.5, 0.75, 1].forEach((tick) => {
    const y = padding.top + tick * plotHeight;
    chart.appendChild(svgLine({ x1: padding.left, y1: y, x2: width - padding.right, y2: y, stroke: "rgba(255,255,255,0.08)", width: 1 }));
    chart.appendChild(svgText({ x: padding.left - 16, y: y + 5, textAnchor: "end", fill: "#9fb0d4", fontSize: 16 }, formatNumber(Math.round((1 - tick) * maxValue))));
  });

  const milestoneTicks = buildMilestones(displayRecords.length);
  milestoneTicks.forEach((index) => {
    const x = xForIndex(index);
    chart.appendChild(svgLine({ x1: x, y1: padding.top, x2: x, y2: height - padding.bottom, stroke: "rgba(255,255,255,0.06)", width: 1 }));
    chart.appendChild(svgText({ x, y: height - padding.bottom + 28, textAnchor: "middle", fill: "#9fb0d4", fontSize: 15 }, String(index + 1)));
  });

  if (showTotal) {
    chart.appendChild(pathForSeries(series.total, palette.total, "url(#totalGlow)", 5));
  }

  if (showSkill) {
    chart.appendChild(pathForSeries(series.skill, palette.skill, "url(#skillGlow)", 4));
  }

  if (showRng) {
    chart.appendChild(pathForSeries(series.rng, palette.rng, "url(#rngGlow)", 4));
  }

  [
    showTotal ? [series.total, palette.total] : null,
    showSkill ? [series.skill, palette.skill] : null,
    showRng ? [series.rng, palette.rng] : null,
  ].filter(Boolean).forEach(([points, color]) => {
    points.forEach(([x, y], index) => {
      const circle = svgCircle({ cx: x, cy: y, r: index === points.length - 1 ? 6.5 : 4.5, fill: color, stroke: "#08111f", strokeWidth: 2 });
      circle.style.cursor = "pointer";
      circle.addEventListener("pointerenter", (event) => showPointTooltip(event, displayRecords[index]));
      circle.addEventListener("pointermove", (event) => movePointTooltip(event));
      circle.addEventListener("pointerleave", hidePointTooltip);
      chart.appendChild(circle);
    });
  });

  const first = displayRecords[0];
  const last = displayRecords.at(-1);
  chart.appendChild(svgText({ x: padding.left, y: 24, textAnchor: "start", fill: "#dbe7ff", fontSize: 16 }, `Start: ${formatShortDate(first.date)}`));
  chart.appendChild(svgText({ x: width - padding.right, y: 24, textAnchor: "end", fill: "#dbe7ff", fontSize: 16 }, `Latest: ${formatShortDate(last.date)}`));
}

function getSelectedRange(recordCount) {
  const maxIndex = Math.max(recordCount - 1, 0);
  const startValue = clamp(Number(rangeStart.value) || 0, 0, maxIndex);
  const endValue = clamp(Number(rangeEnd.value) || maxIndex, 0, maxIndex);
  return startValue <= endValue ? [startValue, endValue] : [endValue, startValue];
}

function showPointTooltip(event, record) {
  if (!chartTooltip || !chartWrap || !record) {
    return;
  }

  chartTooltip.innerHTML = `
    <div class="title">${escapeHtml(record.modeName)}</div>
    <div class="game">${escapeHtml(record.gameName)}</div>
    <div class="meta-line">Skill: ${formatNumber(record.cumulativeSkill)}</div>
    <div class="meta-line">RNG: ${formatNumber(record.cumulativeRng)}</div>
    <div class="meta-line">Total: ${formatNumber(record.cumulativeTotal)}</div>
  `;
  chartTooltip.classList.remove("hidden");
  movePointTooltip(event);
}

function movePointTooltip(event) {
  if (!chartTooltip || chartTooltip.classList.contains("hidden")) {
    return;
  }

  const rect = chartWrap.getBoundingClientRect();
  const tooltipRect = chartTooltip.getBoundingClientRect();
  const x = clamp(event.clientX - rect.left + 16, 8, rect.width - tooltipRect.width - 8);
  const y = clamp(event.clientY - rect.top + 16, 8, rect.height - tooltipRect.height - 8);

  chartTooltip.style.left = `${x}px`;
  chartTooltip.style.top = `${y}px`;
}

function hidePointTooltip() {
  if (!chartTooltip) {
    return;
  }

  chartTooltip.classList.add("hidden");
}

function renderCompletionList(records) {
  recentList.innerHTML = records
    .slice()
    .reverse()
    .map((record) => {
      return `
        <article class="recent-row">
          <div class="date">${escapeHtml(formatShortDate(record.date))}</div>
          <div>
            <div class="mode">${escapeHtml(record.modeName)}</div>
            <div class="game">${escapeHtml(record.gameName)}</div>
          </div>
          <div class="points">RNG +${formatNumber(record.rngValue)}</div>
          <div class="points">Skill +${formatNumber(record.skillValue)}</div>
          <div class="total">Total +${formatNumber(record.totalValue)}</div>
        </article>
      `;
    })
    .join("");
}

function buildMilestones(length) {
  if (length <= 6) {
    return Array.from({ length }, (_, index) => index);
  }

  const candidates = [0, Math.floor(length * 0.25), Math.floor(length * 0.5), Math.floor(length * 0.75), length - 1];
  return [...new Set(candidates)].sort((a, b) => a - b);
}

function pathForSeries(points, stroke, glowUrl, width) {
  const d = points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const path = makeSvgElement("path", {
    d,
    fill: "none",
    stroke,
    "stroke-width": width,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    filter: glowUrl,
  });
  return path;
}

function gradientDef(id, color) {
  return makeSvgElement("filter", { id, x: "-50%", y: "-50%", width: "200%", height: "200%" }, [
    makeSvgElement("feDropShadow", {
      dx: 0,
      dy: 0,
      stdDeviation: 6,
      "flood-color": color,
      "flood-opacity": 0.45,
    }),
  ]);
}

function svgLine({ x1, y1, x2, y2, stroke, width }) {
  return makeSvgElement("line", { x1, y1, x2, y2, stroke, "stroke-width": width, "shape-rendering": "geometricPrecision" });
}

function svgText(attrs, text) {
  return makeSvgElement("text", attrs, [document.createTextNode(text)]);
}

function svgCircle(attrs) {
  return makeSvgElement("circle", attrs);
}

function makeSvgElement(tag, attrs = {}, children = []) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value)));
  children.forEach((child) => node.appendChild(child));
  return node;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatNumber(value) {
  return new Intl.NumberFormat("en-US").format(Number(value) || 0);
}

function formatDate(date) {
  return date instanceof Date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date)
    : "Unknown date";
}

function formatShortDate(date) {
  return date instanceof Date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date)
    : "Unknown";
}

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}
