// Portfolio demo. The flips below were generated in advance by the shipped model
// (sampled, then kept only if roberta-large-mnli judged them contradictions), so the
// page works instantly with no 275 MB download. The extension runs the model live.
const FLIPS = {
  "Stock Market Hits All-Time High as Tech Rally Continues": [
    "Stock Market Slides Into All-Time Low as Tech Pulls Out",
    "Stock Market Falls to All-Time Low as Tech Slump Stalls",
    "Stock Market Falls Far Short as Tech Surplus Stalls",
  ],
  "City Council Approves Plan to Build New Library": [
    "City Council Scraps Plans for New Library",
    "City Council Approves Plans to Burn Books in Library",
    "City Council Paves Over Plans to Build New Library",
  ],
  "Unemployment Rate Falls to Lowest Level in Two Decades": [
    "Unemployment Rate Soars to Highest Level in Two Decades",
    "Unemployment Rate Climbs to Highest Level in Two Decades",
    "Unemployment Rate Rises to Highest Level in Two Decades",
  ],
  "Local Hero Saves Family From Fire": [
    "Local Hero Throws Family Into Fire",
    "Family Left in Fire as Firefighters Fail to Stop It",
    "Family Fire Spreads as Local Hero Remains Homeless",
  ],
  "Senate Passes Bill to Lower Insulin Costs": [
    "Insulin Costs Soar as Senate Fails to Pass Bill",
    "Senate Repeals Bill to Lower Insulin Costs",
    "Senate Passes Bill to Increase Insulin Costs",
  ],
  "Scientists Discover Massive Underground Lake on Mars": [
    "Scientists Find Mars’ Underground Lake Is Empty",
    "Underground Lake on Mars Remains Undiscovered, Scientists Say",
    "Scientists Find No Underground Lake on Mars",
  ],
  "National Team Advances to World Cup Semifinal": [
    "National Team Fails to Advance to World Cup Semifinal",
    "National Team Destroyed in World Cup Semifinal",
    "National Team Loses World Cup Semifinal",
  ],
};
const GLITCH_MS = 700;

const $ = (id) => document.getElementById(id);
const headlines = [...document.querySelectorAll(".headline")];
for (const el of headlines) el.dataset.source = el.textContent;
let round = -1;

$("dateline").textContent = new Date().toLocaleDateString("en-GB", {
  weekday: "long", day: "numeric", month: "long", year: "numeric",
});

// The extension's glitch effect: scramble a few characters, then settle on the text.
function glitchTo(el, text) {
  return new Promise((resolve) => {
    const start = performance.now();
    el.classList.add("glitching");
    function frame(now) {
      const t = (now - start) / GLITCH_MS;
      if (t >= 1) {
        el.textContent = text;
        el.classList.remove("glitching");
        return resolve();
      }
      const source = t < 0.5 ? el.dataset.source : text;
      el.textContent = [...source]
        .map((ch) => (ch !== " " && Math.random() < 0.25 ? String.fromCharCode(33 + Math.floor(Math.random() * 94)) : ch))
        .join("");
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  });
}

async function invert() {
  round = (round + 1) % 3;
  $("invert").disabled = true;
  await Promise.all(
    headlines.map((el, i) =>
      new Promise((r) => setTimeout(r, i * 90)).then(async () => {
        await glitchTo(el, FLIPS[el.dataset.source][round]);
        el.dataset.original = el.dataset.source;
        el.classList.add("flipped");
      }),
    ),
  );
  $("invert").disabled = false;
  $("invert").textContent = "Invert again";
  $("restore").hidden = false;
}

function restore() {
  for (const el of headlines) {
    el.textContent = el.dataset.source;
    el.classList.remove("flipped", "show-original");
    delete el.dataset.original;
  }
  $("restore").hidden = true;
  $("invert").textContent = "Invert this page";
}

$("invert").addEventListener("click", invert);
$("restore").addEventListener("click", restore);

// Touch screens have no hover: tap a flipped headline to toggle the original.
for (const el of headlines) {
  el.addEventListener("click", () => el.dataset.original && el.classList.toggle("show-original"));
}
