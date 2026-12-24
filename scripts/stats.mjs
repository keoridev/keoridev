// Draws dist/stats.svg from the GitHub API. No dependencies.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const glyphs = JSON.parse(readFileSync(new URL("./glyphs.json", import.meta.url)));
const INK = "#2a0f6b";
const CAPS = [["#ff6b5e", "#c42a48"], ["#ffd93b", "#e08a00"], ["#25d9c8", "#0b8a9e"], ["#ff5fa8", "#b81f7e"]];
const LANG_COLORS = ["#25d9c8", "#6a3cf2", "#ffd93b", "#ff5fa8", "#ff9a2e"];
// Platform files that flutter create and similar tools generate, not hand-written code.
const GENERATED = new Set(["C++", "C", "CMake", "Swift", "Objective-C", "Ruby", "HTML", "Makefile", "Batchfile", "Shell", "Dockerfile"]);

const query = `query($login:String!){user(login:$login){
  contributionsCollection{totalCommitContributions contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}
  repositories(first:100,ownerAffiliations:OWNER,isFork:false){nodes{languages(first:20,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}}}
}}`;

async function load() {
  if (process.env.STATS_FIXTURE) return JSON.parse(readFileSync(process.env.STATS_FIXTURE));
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `bearer ${process.env.GITHUB_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ query, variables: { login: process.env.LOGIN } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors || !json.data?.user) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(json.errors ?? json)}`);
  return json.data.user;
}

function streaks(days) {
  let longest = 0, run = 0;
  for (const d of days) { run = d.contributionCount ? run + 1 : 0; longest = Math.max(longest, run); }
  // Today may still be empty: that does not break the streak yet.
  let i = days.length - 1, current = 0;
  if (i >= 0 && !days[i].contributionCount) i--;
  while (i >= 0 && days[i].contributionCount) { current++; i--; }
  return { longest, current };
}

function text(value, x, y, size, weight = 800, anchor = "start", fill = INK) {
  let advance = 0, body = "";
  for (const ch of String(value)) {
    const [d, w] = glyphs[weight][ch] ?? glyphs[weight]["?"];
    if (d) body += `<path transform="translate(${advance.toFixed(1)} 0)" d="${d}"/>`;
    advance += w;
  }
  const k = size / 100, left = anchor === "middle" ? x - (advance * k) / 2 : x;
  return { width: advance * k, svg: `<g fill="${fill}" transform="translate(${left.toFixed(1)} ${y}) scale(${k})">${body}</g>` };
}

const cap = (x, y, w, h, depth, top, side, inner) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="24" fill="${side}"/><rect x="${x}" y="${y - depth}" width="${w}" height="${h}" rx="24" fill="${top}"/>` +
  `<rect x="${x + 7}" y="${y - depth + 5}" width="${w - 14}" height="${h - 16}" rx="19" fill="#fff" opacity=".13"/>${inner}`;

const user = await load();
const { totalCommitContributions: commits, contributionCalendar: cal } = user.contributionsCollection;
const { longest, current } = streaks(cal.weeks.flatMap((w) => w.contributionDays));

const sizes = {};
for (const repo of user.repositories.nodes)
  for (const { size, node } of repo.languages.edges)
    if (!GENERATED.has(node.name)) sizes[node.name] = (sizes[node.name] ?? 0) + size;
const top = Object.entries(sizes).sort((a, b) => b[1] - a[1]).slice(0, 5);
const total = top.reduce((sum, [, size]) => sum + size, 0) || 1;

let out = "";
[[cal.totalContributions, "contributions, last year"], [commits, "public commits, last year"], [current, "day streak now"], [longest, "longest streak, days"]].forEach(([n, label], i) => {
  const x = 4 + i * 320, [face, side] = CAPS[i];
  out += cap(x, 22, 312, 150, 18, face, side, text(n, x + 156, 90, 60, 800, "middle").svg + text(label, x + 156, 128, 17, 600, "middle").svg);
});

let bar = "", legend = "", x = 44, lx = 44;
top.forEach(([name, size], i) => {
  const w = (size / total) * 1192;
  bar += `<rect x="${x.toFixed(1)}" y="214" width="${w.toFixed(1)}" height="26" fill="${LANG_COLORS[i]}"/>`;
  x += w;
  const label = text(`${name} ${((size / total) * 100).toFixed(1)}%`, lx + 28, 278, 19, 600);
  legend += `<circle cx="${lx + 10}" cy="271" r="10" fill="${LANG_COLORS[i]}"/>${label.svg}`;
  lx += label.width + 62;
});
out += cap(4, 206, 1272, 110, 14, "#f4efff", "#a98fe8", `<clipPath id="bar"><rect x="44" y="214" width="1192" height="26" rx="13"/></clipPath><g clip-path="url(#bar)">${bar}</g>${legend}`);

const alt = `${cal.totalContributions} contributions and ${commits} public commits in the last year, current streak ${current} days, longest ${longest}. Languages: ${top.map(([n]) => n).join(", ")}`;
mkdirSync("dist", { recursive: true });
writeFileSync("dist/stats.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 320" role="img" aria-label="${alt}"><title>${alt}</title>${out}</svg>`);
console.log(alt);
