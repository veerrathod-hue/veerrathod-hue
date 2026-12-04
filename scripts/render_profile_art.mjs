import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const ASSETS = join(ROOT, "assets");
const USERNAME = "veerrathod-hue";
const WIDTH = 880;
const BOTTOM = 12;
const COLORS = {
  paper: "#f3f3f1",
  ink: "#111111",
  softInk: "#3a3a3c",
  muted: "#6e6e73",
  rule: "#dcdcd7",
  blue: "#2f55ff",
  red: "#ef3b2d",
  yellow: "#ffc81a",
};

const FONT_FILES = {
  serif: ["Instrument Serif", "normal", "serif-400.woff"],
  serifItalic: ["Instrument Serif", "italic", "serif-italic.woff"],
  sans: ["Geist", "normal", "geist-400.woff"],
  sansBold: ["Geist", "normal", "geist-600.woff"],
  mono: ["Geist Mono", "normal", "geistmono-400.woff"],
};

function esc(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function decodePngRgba(buffer) {
  if (buffer.toString("hex", 0, 8) !== "89504e470d0a1a0a") throw new Error("Avatar must be a PNG image.");
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const bitDepth = buffer[24];
  const colorType = buffer[25];
  if (bitDepth !== 8 || colorType !== 6) throw new Error("Avatar PNG must use 8-bit RGBA pixels.");

  const idat = [];
  for (let offset = 8; offset < buffer.length;) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    if (type === "IDAT") idat.push(buffer.subarray(offset + 8, offset + 8 + length));
    offset += length + 12;
    if (type === "IEND") break;
  }

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const pixels = Buffer.alloc(height * stride);
  let input = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[input++];
    const rowOffset = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const value = raw[input++];
      const left = x >= 4 ? pixels[rowOffset + x - 4] : 0;
      const up = y > 0 ? pixels[rowOffset - stride + x] : 0;
      const upperLeft = y > 0 && x >= 4 ? pixels[rowOffset - stride + x - 4] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = Math.floor((left + up) / 2);
      else if (filter === 4) {
        const p = left + up - upperLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upperLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upperLeft;
      } else if (filter !== 0) throw new Error(`Unsupported avatar PNG filter: ${filter}.`);
      pixels[rowOffset + x] = (value + predictor) & 255;
    }
  }
  return { width, height, pixels };
}

function renderAsciiAvatar() {
  const { width, height, pixels } = decodePngRgba(readFileSync(join(ASSETS, "avatar.png")));
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] < 12) continue;
      minX = Math.min(minX, x); minY = Math.min(minY, y);
      maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  if (maxX < minX || maxY < minY) throw new Error("Avatar PNG has no visible sticker pixels.");

  const cropWidth = maxX - minX + 1;
  const cropHeight = maxY - minY + 1;
  const rowCount = 100;
  const rowAdvance = 7.8;
  const fontSize = 7.1;
  const aspect = cropWidth / cropHeight;
  const textLength = Math.round(aspect * rowCount * rowAdvance);
  const columns = Math.round(textLength / (fontSize * 0.6));
  const ramp = "@%#*+=-:. ";
  const lines = [];
  const colors = [];

  for (let row = 0; row < rowCount; row += 1) {
    const y0 = minY + Math.floor(row * cropHeight / rowCount);
    const y1 = minY + Math.max(Math.floor((row + 1) * cropHeight / rowCount), Math.floor(row * cropHeight / rowCount) + 1);
    let line = "";
    const rowColors = [];
    for (let col = 0; col < columns; col += 1) {
      const x0 = minX + Math.floor(col * cropWidth / columns);
      const x1 = minX + Math.max(Math.floor((col + 1) * cropWidth / columns), Math.floor(col * cropWidth / columns) + 1);
      let alphaTotal = 0, redTotal = 0, greenTotal = 0, blueTotal = 0, luminanceTotal = 0, sampleCount = 0;
      for (let y = y0; y < Math.min(y1, maxY + 1); y += 1) {
        for (let x = x0; x < Math.min(x1, maxX + 1); x += 1) {
          const index = (y * width + x) * 4;
          const alpha = pixels[index + 3] / 255;
          const luminance = 0.2126 * pixels[index] + 0.7152 * pixels[index + 1] + 0.0722 * pixels[index + 2];
          alphaTotal += alpha;
          redTotal += pixels[index] * alpha;
          greenTotal += pixels[index + 1] * alpha;
          blueTotal += pixels[index + 2] * alpha;
          luminanceTotal += luminance * alpha;
          sampleCount += 1;
        }
      }
      const coverage = sampleCount ? alphaTotal / sampleCount : 0;
      if (!alphaTotal || coverage < 0.02) {
        line += " ";
        rowColors.push(COLORS.paper);
      }
      else {
        const luminance = luminanceTotal / alphaTotal;
        const ink = coverage * (0.2 + 0.8 * (1 - luminance / 255));
        const index = Math.min(ramp.length - 1, Math.round((1 - ink) * (ramp.length - 1)));
        line += ramp[index];
        const quantize = (channel) => Math.max(0, Math.min(255, Math.round(Math.round(channel / alphaTotal * 0.82 / 51) * 51)));
        const red = quantize(redTotal), green = quantize(greenTotal), blue = quantize(blueTotal);
        rowColors.push(luminance > 245 ? "#c6c6c3" : `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`);
      }
    }
    lines.push(line);
    colors.push(rowColors);
  }

  // Fill isolated transparent sampling gaps inside the sticker, without changing its outer silhouette.
  const originalChars = lines.map((line) => [...line]);
  const repairedChars = originalChars.map((row) => [...row]);
  for (let row = 1; row < rowCount - 1; row += 1) {
    for (let column = 1; column < columns - 1; column += 1) {
      if (originalChars[row][column] !== " ") continue;
      const neighbors = [[row - 1, column], [row + 1, column], [row, column - 1], [row, column + 1]];
      const neighboringColors = new Map();
      for (const [neighborRow, neighborColumn] of neighbors) {
        if (originalChars[neighborRow][neighborColumn] === " ") continue;
        const color = colors[neighborRow][neighborColumn];
        neighboringColors.set(color, (neighboringColors.get(color) || 0) + 1);
      }
      if ([...neighboringColors.values()].reduce((sum, count) => sum + count, 0) < 3) continue;
      repairedChars[row][column] = ".";
      colors[row][column] = [...neighboringColors.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
  }
  const repairedLines = repairedChars.map((row) => row.join(""));
  writeFileSync(join(ASSETS, "avatar-ascii.txt"), `${repairedLines.map((line) => line.trimEnd()).join("\n")}\n`, "utf8");
  return { lines: repairedLines, colors, textLength, rowAdvance, fontSize };
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, "i"));
  return match?.[2]?.replaceAll("&amp;", "&") ?? "";
}

function plainText(html) {
  return html
    .replace(/<[^>]*>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&#39;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ")
    .trim();
}

function readCount(text) {
  if (/no contributions/i.test(text)) return 0;
  const match = text.match(/([\d,]+)\s+contributions?/i);
  return match ? Number(match[1].replaceAll(",", "")) : undefined;
}

function parseContributionHtml(html) {
  const cells = new Map();
  const idToDate = new Map();
  const cellPattern = /<td\b(?=[^>]*\bContributionCalendar-day\b)([^>]*)>/gi;
  for (const match of html.matchAll(cellPattern)) {
    const tag = match[0];
    const date = attr(tag, "data-date");
    if (!date) continue;
    const id = attr(tag, "id");
    const countFromAttrs = readCount(`${attr(tag, "aria-label")} ${attr(tag, "title")} ${attr(tag, "data-count")}`);
    cells.set(date, {
      date,
      count: countFromAttrs,
      level: Number(attr(tag, "data-level") || 0),
    });
    if (id) idToDate.set(id, date);
  }

  const tooltipPattern = /<tool-tip\b([^>]*)>([\s\S]*?)<\/tool-tip\s*>/gi;
  for (const match of html.matchAll(tooltipPattern)) {
    const date = idToDate.get(attr(match[0], "for"));
    if (!date || !cells.has(date)) continue;
    const count = readCount(plainText(match[2]));
    if (count !== undefined) cells.get(date).count = count;
  }

  const days = [...cells.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (days.length < 300) {
    throw new Error(`Expected a full GitHub contribution calendar; found ${days.length} days.`);
  }
  const missing = days.filter((day) => day.level > 0 && day.count === undefined);
  if (missing.length) {
    throw new Error(`Could not read exact counts for ${missing.length} active contribution days.`);
  }
  return days.map((day) => ({ ...day, count: day.count ?? 0 }));
}

async function fetchContributionDays() {
  const response = await fetch(`https://github.com/users/${USERNAME}/contributions`, {
    headers: { "user-agent": "profile-readme-art/2.0" },
  });
  if (!response.ok) throw new Error(`GitHub contributions returned HTTP ${response.status}.`);
  return parseContributionHtml(await response.text());
}

function contributionStats(days) {
  const last = new Date(`${days.at(-1).date}T00:00:00Z`);
  const cutoff = new Date(last.getTime() - 364 * 86_400_000);
  const year = days.filter((day) => new Date(`${day.date}T00:00:00Z`) >= cutoff);
  const total = year.reduce((sum, day) => sum + day.count, 0);
  const activeDays = year.filter((day) => day.count > 0).length;
  const bestDay = year.reduce((best, day) => (day.count > best.count ? day : best), year[0]);

  let longest = 0;
  let run = 0;
  for (const day of year) {
    run = day.count > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }

  let current = 0;
  let cursor = year.length - 1;
  if (cursor >= 0 && year[cursor].count === 0) cursor -= 1;
  while (cursor >= 0 && year[cursor].count > 0) {
    current += 1;
    cursor -= 1;
  }

  const end = last;
  const monthStart = new Date(Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth(), 1));
  const monthCount = (end.getUTCFullYear() - monthStart.getUTCFullYear()) * 12
    + end.getUTCMonth() - monthStart.getUTCMonth() + 1;
  const months = [];
  for (let i = 0; i < monthCount; i += 1) {
    const date = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + i, 1));
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    const monthLabel = i === 0 || i === monthCount - 1
      ? `${new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(date)} ’${String(date.getUTCFullYear()).slice(-2)}`
      : new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(date);
    months.push({
      key,
      label: monthLabel,
      total: year.filter((day) => day.date.startsWith(key)).reduce((sum, day) => sum + day.count, 0),
    });
  }

  return { days: year, total, activeDays, longest, current, bestDay, months };
}

function fontCss(fontKeys) {
  return fontKeys.map((key) => {
    const [family, style, file] = FONT_FILES[key];
    const data = readFileSync(join(ASSETS, "fonts", file)).toString("base64");
    return `@font-face{font-family:'${family}';font-style:${style};font-weight:${key === "sansBold" ? 600 : 400};src:url(data:font/woff;base64,${data}) format('woff')}`;
  }).join("");
}

const BASE_CSS = `
@keyframes rise{from{opacity:0;filter:blur(2px);transform:translateY(7px)}to{opacity:1;filter:blur(0);transform:translateY(0)}}
@keyframes fade{from{opacity:0}to{opacity:1}}
@keyframes print{from{opacity:0}to{opacity:1}}
@keyframes grow{from{opacity:0;transform:scaleY(0)}to{opacity:1;transform:scaleY(1)}}
@keyframes cardIn{from{opacity:0;filter:blur(3px);transform:translateY(7px) scale(.995)}to{opacity:1;filter:blur(0);transform:translateY(0) scale(1)}}
@keyframes sheen{0%{transform:translateX(-260px) skewX(-20deg)}22%,100%{transform:translateX(420px) skewX(-20deg)}}
.r{opacity:0;animation:rise .62s cubic-bezier(.2,.7,.2,1) both;transform-box:fill-box}
.f{opacity:0;animation:fade .48s ease-out both}
.p{opacity:0;animation:cardIn .68s cubic-bezier(.2,.78,.2,1) both;transform-box:fill-box;transform-origin:center}
.bar{transform-box:fill-box;transform-origin:bottom;transform:scaleY(0);animation:grow .62s cubic-bezier(.2,.7,.2,1) both}
.ascii-row{opacity:0;animation:print .3s ease-out both}
.sh{animation:sheen 5s ease-in-out infinite}
@media(prefers-reduced-motion:reduce){.r,.f,.p,.bar,.ascii-row,.sh{animation:none!important;opacity:1!important;filter:none!important;transform:none!important}}
`;

function shimmer(id, base = COLORS.ink, shine = COLORS.blue, begin = "1.6s") {
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="600" y2="0"><stop offset="0" stop-color="${base}"/><stop offset=".42" stop-color="${base}"/><stop offset=".5" stop-color="${shine}"/><stop offset=".58" stop-color="${base}"/><stop offset="1" stop-color="${base}"/><animateTransform attributeName="gradientTransform" type="translate" values="-600 0;600 0;600 0" keyTimes="0;.45;1" dur="7s" begin="${begin}" repeatCount="indefinite"/></linearGradient>`;
}

function softSheen(id) {
  return `<linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
}

function svgDoc({ width = WIDTH, height, bottom = BOTTOM, fonts, defs = "", body, title, description }) {
  const h = height + bottom;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${h}" viewBox="0 0 ${width} ${h}" role="img" aria-labelledby="title desc">
<title id="title">${esc(title)}</title><desc id="desc">${esc(description)}</desc>
<style>${fontCss(fonts)}${BASE_CSS}</style>
<defs>${defs}</defs>
${body}
</svg>`;
}

function save(name, svg) {
  writeFileSync(join(ASSETS, name), svg, "utf8");
}

function renderHero() {
  const avatar = renderAsciiAvatar();
  const avatarScale = .46;
  const avatarX = 690 - avatar.textLength * avatarScale / 2;
  const portrait = avatar.lines.map((line, row) => {
    let color = "";
    let run = "";
    const spans = [];
    for (let column = 0; column < line.length; column += 1) {
      const nextColor = avatar.colors[row][column];
      if (color && nextColor !== color) {
        spans.push(`<tspan fill="${color}">${esc(run)}</tspan>`);
        run = "";
      }
      color = nextColor;
      run += line[column];
    }
    if (run) spans.push(`<tspan fill="${color}">${esc(run)}</tspan>`);
    return `<text class="ascii-row" x="20" y="${(43.2 + row * avatar.rowAdvance).toFixed(2)}" font-size="${avatar.fontSize}" textLength="${avatar.textLength}" lengthAdjust="spacing" xml:space="preserve" style="animation-delay:${(0.45 + row * 0.006).toFixed(3)}s">${spans.join("")}</text>`;
  }).join("");
  const defs = shimmer("heroShimmer", COLORS.ink, COLORS.blue, "1.6s");
  const body = `
<rect width="880" height="420" rx="14" fill="${COLORS.paper}"/>
<g class="f" style="animation-delay:.08s"><rect x="48" y="49" width="8" height="8" rx="2" fill="${COLORS.blue}"/><text x="66" y="57" font-family="'Geist Mono',monospace" font-size="12" letter-spacing="1" fill="${COLORS.muted}">B.TECH COMPUTER SCIENCE</text></g>
<text class="r" x="44" y="190" font-family="'Instrument Serif',serif" font-size="116" letter-spacing="-2.5" fill="${COLORS.ink}" style="animation-delay:.16s">Veer</text>
<text class="r" x="44" y="290" font-family="'Instrument Serif',serif" font-style="italic" font-size="116" letter-spacing="-2.5" fill="url(#heroShimmer)" style="animation-delay:.28s">Rathod</text>
<g class="r" style="animation-delay:.42s"><text x="48" y="338" font-family="Geist,sans-serif" font-size="18" fill="${COLORS.softInk}">I build the MyHomeSalon management portal.</text><text x="48" y="365" font-family="Geist,sans-serif" font-size="18" fill="${COLORS.softInk}">n8n WhatsApp workflows · Plivo call masking.</text></g>
<g transform="translate(${avatarX.toFixed(2)} 54) scale(${avatarScale}) translate(-20 -37)" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">${portrait}</g>`;
  save("hero.svg", svgDoc({ height: 420, fonts: ["serif", "serifItalic", "sans", "mono"], defs, body, title: "Veer Rathod", description: "Veer Rathod, computer science student building the MyHomeSalon management portal and n8n WhatsApp workflows, with Plivo call masking. The hero includes a color ASCII portrait of Veer’s waving avatar." }));
}

function renderHeatmap(days) {
  const start = new Date(`${days[0].date}T00:00:00Z`);
  const end = new Date(`${days.at(-1).date}T00:00:00Z`);
  const firstSunday = new Date(start.getTime() - start.getUTCDay() * 86_400_000);
  const nWeeks = Math.ceil((end.getTime() - firstSunday.getTime()) / (7 * 86_400_000)) + 1;
  const dataByDate = new Map(days.map((day) => [day.date, day]));
  const palette = ["#e2e2de", "#c8d3ff", "#94a8ff", "#6280ff", COLORS.blue, "#1a3be0"];
  const gx = 44, gy = 96, cell = 12, step = 15;
  const cells = [];
  const monthLabels = [];
  const seenMonths = new Set();
  for (let col = 0; col < nWeeks; col += 1) {
    for (let row = 0; row < 7; row += 1) {
      const date = new Date(firstSunday.getTime() + (col * 7 + row) * 86_400_000);
      const key = date.toISOString().slice(0, 10);
      const day = dataByDate.get(key);
      if (day && date.getUTCDate() <= 7 && col < nWeeks - 12 && !seenMonths.has(key.slice(0, 7))) {
        seenMonths.add(key.slice(0, 7));
        monthLabels.push(`<text x="${gx + col * step}" y="${gy + 7 * step + 16}" font-family="'Geist Mono',monospace" font-size="11" fill="${COLORS.muted}">${new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(date)}</text>`);
      }
      if (date < start || date > end) continue;
      const count = day?.count ?? 0;
      const level = count === 0 ? 0 : count <= 5 ? 1 : count <= 15 ? 2 : count <= 30 ? 3 : count <= 50 ? 4 : 5;
      const delay = Math.min(0.8, col * 0.012 + row * 0.004);
      cells.push(`<rect class="f" x="${gx + col * step}" y="${gy + row * step}" width="${cell}" height="${cell}" rx="3" fill="${palette[level]}" style="animation-delay:${delay.toFixed(3)}s"><title>${count} contribution${count === 1 ? "" : "s"} on ${key}</title></rect>`);
    }
  }
  const legendX = WIDTH - 164;
  const legend = palette.map((color, i) => `<rect x="${legendX + i * 14}" y="${gy + 7 * step + 6}" width="11" height="11" rx="2.5" fill="${color}"/>`).join("");
  const defs = shimmer("heatmapBlueShimmer", COLORS.blue, "#9eb2ff", "1.6s");
  const body = `
<rect width="880" height="${gy + 7 * step + 34}" rx="14" fill="${COLORS.paper}"/>
<text class="r" x="42" y="62" font-family="'Instrument Serif',serif" font-size="34" fill="${COLORS.ink}" style="animation-delay:.18s">Every day, <tspan font-style="italic" fill="url(#heatmapBlueShimmer)">in blue</tspan></text>
<text class="f" x="840" y="57" text-anchor="end" font-family="'Geist Mono',monospace" font-size="12" letter-spacing="1" fill="${COLORS.muted}" style="animation-delay:.32s">REFRESHED DAILY</text>
${cells.join("")}
<g class="f" style="animation-delay:.84s">${monthLabels.join("")}<text x="${legendX - 8}" y="${gy + 7 * step + 16}" text-anchor="end" font-family="'Geist Mono',monospace" font-size="11" fill="${COLORS.muted}">less</text>${legend}<text x="${legendX + palette.length * 14 + 2}" y="${gy + 7 * step + 16}" font-family="'Geist Mono',monospace" font-size="11" fill="${COLORS.muted}">more</text></g>`;
  const height = gy + 7 * step + 34;
  save("heatmap.svg", svgDoc({ height, fonts: ["serif", "serifItalic", "mono"], defs, body, title: "Every day, in blue", description: `Daily GitHub contribution calendar for ${USERNAME}, refreshed from the public contribution graph.` }));
}

function renderActivity(stats) {
  const peak = Math.max(1, ...stats.months.map((month) => month.total));
  const baseline = 286, maxHeight = 102, barWidth = 32, step = 45, startX = 40;
  const peakIndex = stats.months.reduce((best, month, i, all) => month.total > all[best].total ? i : best, 0);
  const bars = stats.months.map((month, i) => {
    const h = month.total ? Math.max(8, maxHeight * month.total / peak) : 7;
    const x = startX + i * step;
    const y = baseline - h;
    const color = month.total === 0 ? "#c9c9c5" : i === peakIndex ? COLORS.blue : COLORS.ink;
    const delay = 1.1 + i * 0.055;
    const peakLabel = i === peakIndex && month.total > 0
      ? `<text class="f" x="${x + barWidth / 2}" y="${y - 10}" text-anchor="middle" font-family="'Geist Mono',monospace" font-size="12" fill="${COLORS.blue}" style="animation-delay:${(delay + .25).toFixed(2)}s">${month.total.toLocaleString("en-US")}</text>` : "";
    return `<rect class="bar" x="${x}" y="${y.toFixed(1)}" width="${barWidth}" height="${h.toFixed(1)}" rx="4" fill="${color}" style="animation-delay:${delay.toFixed(2)}s"><title>${month.label}: ${month.total.toLocaleString("en-US")} contributions</title></rect>${peakLabel}<text class="f" x="${x + barWidth / 2}" y="313" text-anchor="middle" font-family="'Geist Mono',monospace" font-size="9" fill="${COLORS.muted}" style="animation-delay:${(delay + .3).toFixed(2)}s">${month.label}</text>`;
  }).join("");

  const currentNote = stats.current === stats.longest
    ? "current streak · tied for longest"
    : `current streak · longest ${stats.longest} days`;
  const statRows = [
    { big: `${stats.current} <tspan font-style="italic">${stats.current === 1 ? "day" : "days"}</tspan>`, small: currentNote, y: 104 },
    { big: `${stats.activeDays}<tspan fill="#8e8e93"> / ${stats.days.length}</tspan>`, small: "days with a contribution", y: 196 },
    { big: stats.bestDay.count.toLocaleString("en-US"), small: "on the busiest day", y: 288 },
  ];
  const side = statRows.map((row, index) => `<g class="r" style="animation-delay:${(1.55 + index * .13).toFixed(2)}s"><text x="650" y="${row.y}" font-family="'Instrument Serif',serif" font-size="40" fill="${COLORS.ink}">${row.big}</text><text x="650" y="${row.y + 24}" font-family="Geist,sans-serif" font-size="13" fill="${COLORS.muted}">${esc(row.small)}</text></g>${index < 2 ? `<line class="f" x1="650" y1="${row.y + 45}" x2="840" y2="${row.y + 45}" stroke="${COLORS.rule}" style="animation-delay:1.65s"/>` : ""}`).join("");
  const total = stats.total.toLocaleString("en-US");
  const body = `
<rect width="880" height="340" rx="14" fill="${COLORS.paper}"/>
<text class="f" x="40" y="58" font-family="'Geist Mono',monospace" font-size="12" letter-spacing="1" fill="${COLORS.muted}" style="animation-delay:.12s">THE LAST 12 MONTHS ON GITHUB</text>
<text class="f" x="840" y="58" text-anchor="end" font-family="'Geist Mono',monospace" font-size="11" letter-spacing=".5" fill="${COLORS.muted}" style="animation-delay:.24s">MYHOMESALON · CURRENT FOCUS</text>
<text class="r" x="38" y="114" font-family="'Instrument Serif',serif" font-size="52" fill="${COLORS.ink}" style="animation-delay:.2s">${total} <tspan font-style="italic">contributions</tspan></text>
<text class="f" x="40" y="140" font-family="Geist,sans-serif" font-size="13" fill="${COLORS.muted}" style="animation-delay:.38s">Monthly public totals across all repositories, including MyHomeSalon work.</text>
${bars}${side}`;
  save("activity.svg", svgDoc({ height: 340, fonts: ["serif", "serifItalic", "sans", "mono"], body, title: "The last 12 months on GitHub", description: `${stats.total.toLocaleString("en-US")} public GitHub contributions across all repositories in the last year. MyHomeSalon is Veer’s current focus. The chart also shows active days, streaks, and busiest day.` }));
}

function renderMyHomeSalon() {
  const defs = shimmer("opsShimmer", COLORS.ink, COLORS.blue, "1.6s");
  const rows = [
    ["01 / MANAGEMENT PORTAL", "Salon operations interface"],
    ["02 / N8N WHATSAPP WORKFLOWS", "Beautician approvals + customer updates"],
    ["03 / PLIVO CALL MASKING", "Masked calls help protect customer numbers"],
  ];
  const right = rows.map(([label, heading], i) => {
    const y = 76 + i * 59;
    return `<g class="r" style="animation-delay:${(.32 + i * .12).toFixed(2)}s"><circle cx="462" cy="${y - 4}" r="4" fill="${[COLORS.blue, COLORS.red, "#c29500"][i]}"/><text x="478" y="${y}" font-family="'Geist Mono',monospace" font-size="11" letter-spacing=".7" fill="${COLORS.muted}">${esc(label)}</text><text x="462" y="${y + 26}" font-family="Geist,sans-serif" font-size="17" font-weight="600" fill="${COLORS.ink}">${esc(heading)}</text></g>${i < 2 ? `<line x1="462" y1="${y + 39}" x2="840" y2="${y + 39}" stroke="${COLORS.rule}"/>` : ""}`;
  }).join("");
  const body = `
<rect width="880" height="252" rx="14" fill="${COLORS.paper}"/>
<text class="f" x="40" y="43" font-family="'Geist Mono',monospace" font-size="12" letter-spacing="1" fill="${COLORS.muted}" style="animation-delay:.08s">MYHOMESALON · PRODUCT WORK</text>
<text class="r" x="40" y="108" font-family="'Instrument Serif',serif" font-size="34" fill="url(#opsShimmer)" style="animation-delay:.18s">Where product</text>
<text class="r" x="40" y="145" font-family="'Instrument Serif',serif" font-style="italic" font-size="34" fill="url(#opsShimmer)" style="animation-delay:.3s">meets operations.</text>
<text class="r" x="40" y="184" font-family="Geist,sans-serif" font-size="16" fill="${COLORS.softInk}" style="animation-delay:.42s">I build the portal and automate the work</text>
<text class="r" x="40" y="208" font-family="Geist,sans-serif" font-size="16" fill="${COLORS.softInk}" style="animation-delay:.5s">behind beautician and customer journeys.</text>
<line x1="430" y1="56" x2="430" y2="224" stroke="${COLORS.rule}"/>${right}`;
  save("myhomesalon.svg", svgDoc({ height: 252, fonts: ["serif", "serifItalic", "sans", "sansBold", "mono"], defs, body, title: "Where product meets operations", description: "Veer works on the MyHomeSalon management portal, n8n WhatsApp workflows for beautician approvals and customer messages, and Plivo call masking." }));
}

function renderHighlight({ name, label, titleLines, copyLines, bg, textColor, highlight, index }) {
  const width = WIDTH / 3;
  const cardWidth = width - 8;
  const left = 4 * index;
  const defs = `<clipPath id="${name}Clip"><rect x="${left}" y="0" width="${cardWidth}" height="210" rx="14"/></clipPath>${softSheen(`${name}Sheen`)}${shimmer(`${name}Text`, textColor, highlight)}`;
  const title = titleLines.map((line, i) => `<text class="r" x="24" y="${92 + i * 36}" font-family="'Instrument Serif',serif" font-size="${titleLines.length > 1 ? 32 : 44}" font-style="${titleLines.length > 1 || name === "build" ? "italic" : "normal"}" fill="url(#${name}Text)" style="animation-delay:${(.62 + i * .1).toFixed(2)}s">${esc(line)}</text>`).join("");
  const copy = copyLines.map((line, i) => `<text class="f" x="24" y="${titleLines.length > 1 ? 157 + i * 20 : 137 + i * 20}" font-family="Geist,sans-serif" font-size="14" fill="${textColor}" style="animation-delay:${(1.55 + index * .24 + i * .07).toFixed(2)}s">${esc(line)}</text>`).join("");
  const body = `
<rect class="p" x="${left}" y="0" width="${cardWidth}" height="210" rx="14" fill="${bg}" style="animation-delay:${(.22 + index * .14).toFixed(2)}s"/>
<g clip-path="url(#${name}Clip)"><rect class="sh" x="${left}" y="-20" width="90" height="250" fill="url(#${name}Sheen)" style="animation-delay:${(1.1 + index * .55).toFixed(2)}s"/></g>
<text class="f" x="${left + 24}" y="40" font-family="'Geist Mono',monospace" font-size="12" letter-spacing="1" fill="${textColor}" style="animation-delay:${(.42 + index * .14).toFixed(2)}s">${esc(label)}</text>
<path d="M${left + cardWidth - 39} 33h12m-5-5 5 5-5 5" fill="none" stroke="${textColor}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
<g transform="translate(${left} 0)">${title}${copy}</g>`;
  return svgDoc({ width, height: 210, fonts: ["serif", "serifItalic", "sans", "mono"], defs, body, title: label, description: [...titleLines, ...copyLines].join(". ") });
}

function renderHighlights() {
  save("build.svg", renderHighlight({ name: "build", label: "BUILD", titleLines: ["MyHomeSalon"], copyLines: ["Management portal, n8n WhatsApp", "approvals and customer updates,", "plus Plivo call masking."], bg: COLORS.blue, highlight: "#b5c6ff", textColor: "#ffffff", index: 0 }));
  save("brand.svg", renderHighlight({ name: "team", label: "TEAM WIN", titleLines: ["SIH internal", "hackathon"], copyLines: ["Our team won with InternYojna,", "an internship-matching project."], bg: COLORS.red, highlight: "#ffb8ad", textColor: "#ffffff", index: 1 }));
  save("learn.svg", renderHighlight({ name: "community", label: "COMMUNITY", titleLines: ["ACM council", "representative"], copyLines: ["Computer science student at K. J.", "Somaiya School of Engineering."], bg: COLORS.yellow, highlight: COLORS.red, textColor: COLORS.ink, index: 2 }));
}

function renderSectionTitle() {
  const defs = shimmer("titleShimmer", "#e6edf3", "#6f8aff", "1.6s");
  const body = `<text class="r" x="0" y="46" font-family="'Instrument Serif',serif" font-size="34" fill="url(#titleShimmer)" style="animation-delay:.12s">What I’m <tspan font-style="italic">building</tspan></text><text class="f" x="840" y="40" text-anchor="end" font-family="'Geist Mono',monospace" font-size="11" letter-spacing="1" fill="#8f929b" style="animation-delay:.22s">SELECTED WORK</text>`;
  save("title-building-dark.svg", svgDoc({ height: 64, bottom: 0, fonts: ["serif", "serifItalic", "mono"], defs, body, title: "What I’m building", description: "Selected work by Veer Rathod." }));
}

function renderProject({ name, title, descriptionLines, meta, color, href, index }) {
  const imageWidth = WIDTH / 3;
  const cardWidth = imageWidth - 8;
  const left = 4 * index;
  const defs = shimmer(`${name}Title`, COLORS.ink, color);
  const description = descriptionLines.map((line, i) => `<text x="${left + 24}" y="${74 + i * 20}" font-family="Geist,sans-serif" font-size="14" fill="${COLORS.softInk}">${esc(line)}</text>`).join("");
  const body = `
<g class="p" style="animation-delay:${(3.15 + index * .13).toFixed(2)}s"><rect x="${left}" y="0" width="${cardWidth}" height="176" rx="14" fill="${COLORS.paper}"/>
<rect x="${left + 24}" y="25" width="8" height="8" rx="2" fill="${color}"/>
<text x="${left + 40}" y="33" font-family="Geist,sans-serif" font-size="18" font-weight="600" fill="url(#${name}Title)">${esc(title)}</text>
<path d="M${left + cardWidth - 38} 26h12m-5-5 5 5-5 5" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
${description}
<text x="${left + 24}" y="153" font-family="'Geist Mono',monospace" font-size="11" fill="${COLORS.muted}">${esc(meta)}</text></g>`;
  const svg = svgDoc({ width: imageWidth, height: 176, fonts: ["sans", "sansBold", "mono"], defs, body, title, description: descriptionLines.join(" ") });
  return { svg, href };
}

function renderProjects() {
  const projects = [
    renderProject({ name: "salon", title: "MyHomeSalon", descriptionLines: ["Salon portal and n8n WhatsApp", "approvals, customer updates, and", "Plivo call masking."], meta: "PRODUCT · N8N · PLIVO", color: COLORS.blue, href: "https://app.myhomesalon.in/", index: 0 }),
    renderProject({ name: "internyojna", title: "InternYojna", descriptionLines: ["Internship matching project our", "team built for the SIH internal", "hackathon. We won."], meta: "TEAM PROJECT · SIH WIN", color: COLORS.red, href: "https://github.com/veerrathod-hue/Innov8her-hims", index: 1 }),
    renderProject({ name: "dsa", title: "DSA Journey", descriptionLines: ["C++ solutions and notes", "Building DSA and algorithm skills", "one problem at a time."], meta: "C++ · DSA · LEARNING IN PUBLIC", color: "#c29500", href: "https://github.com/veerrathod-hue/dsa-journey", index: 2 }),
  ];
  projects.forEach((project, index) => save(["repo-myhomesalon.svg", "repo-internyojna.svg", "repo-dsa-journey.svg"][index], project.svg));
  return projects;
}

function readmeMarkup(date, projects) {
  const daily = `?v=${date}-profile-v9`;
  return `<div align="center">
<a href="https://veerrathod-hue.github.io/veer-portfolio/"><img src="./assets/hero.svg?v=profile-v9" width="100%" alt="Veer Rathod — B.Tech CSE student building the MyHomeSalon portal and automation workflows" /></a><br>
<a href="https://github.com/${USERNAME}"><img src="./assets/heatmap.svg${daily}" width="100%" alt="Veer’s daily GitHub contributions" /></a><br>
<a href="https://github.com/${USERNAME}?tab=overview"><img src="./assets/activity.svg${daily}" width="100%" alt="GitHub contribution totals across all repositories, with MyHomeSalon marked as Veer’s current focus" /></a><br>
<a href="https://app.myhomesalon.in/"><img src="./assets/myhomesalon.svg?v=profile-v9" width="100%" alt="Where product meets operations: the MyHomeSalon portal, n8n WhatsApp workflows, and Plivo call masking" /></a><br>
<a href="https://app.myhomesalon.in/"><img src="./assets/build.svg?v=profile-v9" width="33.333%" alt="Build: MyHomeSalon management portal and automations" /></a><a href="https://github.com/veerrathod-hue/Innov8her-hims"><img src="./assets/brand.svg?v=profile-v9" width="33.333%" alt="Team win: SIH internal hackathon with InternYojna" /></a><a href="https://in.linkedin.com/company/kjsce-acm-student-chapter"><img src="./assets/learn.svg?v=profile-v9" width="33.333%" alt="Community: ACM council representative" /></a><br>
<img src="./assets/title-building-dark.svg?v=profile-v9" width="100%" alt="What I’m building" /><br>
${projects.map((project, index) => `<a href="${project.href}"><img src="./assets/${["repo-myhomesalon.svg", "repo-internyojna.svg", "repo-dsa-journey.svg"][index]}?v=profile-v9" width="33.333%" alt="${esc(["MyHomeSalon", "InternYojna", "DSA Journey"][index])}" /></a>`).join("")}
<br>
<a href="https://veerrathod-hue.github.io/veer-portfolio/">Portfolio</a> &nbsp;·&nbsp; <a href="https://www.linkedin.com/in/veer-rathod-9a8991313/">LinkedIn</a> &nbsp;·&nbsp; <a href="https://app.myhomesalon.in/">MyHomeSalon</a> &nbsp;·&nbsp; <a href="https://github.com/veerrathod-hue/Innov8her-hims">InternYojna · SIH</a> &nbsp;·&nbsp; <a href="https://github.com/veerrathod-hue/dsa-journey">DSA Journey</a> &nbsp;·&nbsp; <a href="https://github.com/ACM-KJSCE">ACM KJSCE</a>
</div>
`;
}

function updateReadme(date, projects) {
  const path = join(ROOT, "README.md");
  writeFileSync(path, readmeMarkup(date, projects), "utf8");
}

async function main() {
  const cachePath = join(ASSETS, "contribution-data.json");
  let days;
  let range;
  try {
    days = await fetchContributionDays();
  } catch (error) {
    if (!existsSync(cachePath)) throw error;
    const cache = JSON.parse(readFileSync(cachePath, "utf8"));
    days = cache.days;
    range = cache.range;
    console.warn(`Using cached public contribution data: ${error.message}`);
  }
  const dayMap = new Map(days.map((day) => [day.date, day]));
  const firstDate = range?.start || days[0].date;
  const lastDate = range?.end || days.at(-1).date;
  const startTime = Date.parse(`${firstDate}T00:00:00Z`);
  const endTime = Date.parse(`${lastDate}T00:00:00Z`);
  days = [];
  for (let time = startTime; time <= endTime; time += 86_400_000) {
    const date = new Date(time).toISOString().slice(0, 10);
    days.push(dayMap.get(date) || { date, count: 0, level: 0 });
  }
  const stats = contributionStats(days);
  writeFileSync(cachePath, JSON.stringify({ username: USERNAME, updated: new Date().toISOString(), days }, null, 2) + "\n", "utf8");
  renderHero();
  renderHeatmap(days);
  renderActivity(stats);
  renderMyHomeSalon();
  renderHighlights();
  renderSectionTitle();
  const projects = renderProjects();
  updateReadme(new Date().toISOString().slice(0, 10), projects);
  console.log(`Rendered profile cards from ${days.length} public contribution days (${stats.total} contributions in the last 12 months).`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
